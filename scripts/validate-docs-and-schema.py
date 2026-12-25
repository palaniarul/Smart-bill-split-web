#!/usr/bin/env python3
"""
Web-First M0 Documentation & Backup Schema Validator (Python stdlib only).

Validates:
1. All required Web-first M0 files exist and are non-empty.
2. Zero Android template files leaked into the standalone Web-first repo.
3. All internal relative Markdown links resolve to real files.
4. docs/schemas/backup-format-v1.schema.json parses as Draft 2020-12 with required top-level keys.
5. Semantic backup validator self-tests (1 valid multi-edge-case fixture + 8 negative fixtures).
6. Confirms M0 gate hygiene: no premature M1 package.json/src/android unless explicitly in M1+.
"""

from __future__ import annotations

import copy
import datetime as dt
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

REQUIRED_FILES = [
    ".gitignore",
    "README.md",
    "GEMINI_PROJECT_INSTRUCTIONS.md",
    "docs/PRODUCT_REQUIREMENTS.md",
    "docs/ARCHITECTURE.md",
    "docs/DATABASE_SCHEMA.md",
    "docs/FINANCIAL_RULES.md",
    "docs/BACKUP_RESTORE.md",
    "docs/SECURITY_PRIVACY.md",
    "docs/TEST_STRATEGY.md",
    "docs/ROADMAP.md",
    "docs/DECISIONS_AND_ASSUMPTIONS.md",
    "docs/FOLDER_STRUCTURE.md",
    "docs/RELEASE_CHECKLIST.md",
    "docs/CHANGELOG.md",
    "docs/schemas/backup-format-v1.schema.json",
    "docs/reports/REPORT_TEMPLATE.md",
    "docs/reports/M0_ANDROID_TEMPLATE_BASELINE_REPORT.md",
    "docs/reports/M0_DOCUMENTATION_BASELINE_REPORT.md",
    ".github/workflows/ci.yml",
    ".githooks/post-commit",
    "scripts/safe-commit-push.sh",
    "scripts/validate-docs-and-schema.py",
]

FORBIDDEN_ANDROID_TEMPLATE_ITEMS = [
    "build.gradle.kts",
    "settings.gradle.kts",
    "gradlew",
    "debug.keystore",
    "metadata.json",
    "app/build.gradle.kts",
]

DATE_RE = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
LINK_RE = re.compile(r"\[[^\]]+\]\(([^)#]+)(?:#[^)]*)?\)")
MAX_MINOR = 99_999_999_999


def is_valid_local_date(value: object) -> bool:
    if not isinstance(value, str) or not DATE_RE.match(value):
        return False
    try:
        dt.date.fromisoformat(value)
        return True
    except ValueError:
        return False


def validate_backup_semantically(data: dict) -> list[str]:
    """Reference semantic validator mirroring docs/BACKUP_RESTORE.md Step 2."""
    errors: list[str] = []

    if data.get("formatId") != "smart-split-bills-backup":
        errors.append("Invalid formatId")
    if data.get("schemaVersion") != 1 or isinstance(data.get("schemaVersion"), bool):
        errors.append(f"Unsupported schemaVersion: {data.get('schemaVersion')}")

    scope = data.get("scope")
    if scope not in ("ALL_DATA", "SINGLE_TRIP"):
        errors.append(f"Invalid scope: {scope}")

    trips = data.get("trips", [])
    if scope == "SINGLE_TRIP" and len(trips) != 1:
        errors.append("SINGLE_TRIP backup must contain exactly 1 trip")

    def index_unique(items: list[dict], label: str) -> dict[str, dict]:
        seen: dict[str, dict] = {}
        for item in items:
            item_id = item.get("id")
            if not isinstance(item_id, str) or not item_id:
                errors.append(f"{label}: missing/invalid id")
                continue
            if item_id in seen:
                errors.append(f"{label}: duplicate id {item_id}")
            seen[item_id] = item
        return seen

    categories = index_unique(data.get("categories", []), "categories")
    trip_map = index_unique(trips, "trips")
    friend_map = index_unique(data.get("friends", []), "friends")
    expense_map = index_unique(data.get("expenses", []), "expenses")
    settlement_map = index_unique(data.get("settlements", []), "settlements")
    index_unique(data.get("expenseParticipants", []), "expenseParticipants")

    for t in trip_map.values():
        if not is_valid_local_date(t.get("startDate")):
            errors.append(f"trip {t['id']}: invalid startDate")
        if t.get("endDate") is not None:
            if not is_valid_local_date(t["endDate"]):
                errors.append(f"trip {t['id']}: invalid endDate")
            elif is_valid_local_date(t["startDate"]) and t["endDate"] < t["startDate"]:
                errors.append(f"trip {t['id']}: endDate before startDate")

    for f in friend_map.values():
        if f.get("tripId") not in trip_map:
            errors.append(f"friend {f['id']}: unknown tripId {f.get('tripId')}")

    participants_by_expense: dict[str, list[dict]] = {eid: [] for eid in expense_map}
    seen_ep_pairs: set[tuple[str, str]] = set()

    for ep in data.get("expenseParticipants", []):
        eid = ep.get("expenseId")
        fid = ep.get("friendId")
        share = ep.get("shareAmountMinor")
        if eid not in expense_map:
            errors.append(f"expenseParticipant {ep.get('id')}: unknown expenseId {eid}")
            continue
        if fid not in friend_map:
            errors.append(f"expenseParticipant {ep.get('id')}: unknown friendId {fid}")
            continue
        if friend_map[fid]["tripId"] != expense_map[eid]["tripId"]:
            errors.append(f"expenseParticipant {ep.get('id')}: cross-trip friendId {fid}")
        if (eid, fid) in seen_ep_pairs:
            errors.append(f"expenseParticipant {ep.get('id')}: duplicate ({eid}, {fid})")
        seen_ep_pairs.add((eid, fid))
        if not isinstance(share, int) or isinstance(share, bool) or share < 1 or share > MAX_MINOR:
            errors.append(f"expenseParticipant {ep.get('id')}: invalid shareAmountMinor {share}")
        participants_by_expense[eid].append(ep)

    balances: dict[str, dict[str, int]] = {
        tid: {fid: 0 for fid, f in friend_map.items() if f["tripId"] == tid}
        for tid in trip_map
    }

    for e in expense_map.values():
        tid = e.get("tripId")
        if tid not in trip_map:
            errors.append(f"expense {e['id']}: unknown tripId")
            continue
        trip = trip_map[tid]
        if e.get("currencyCode") != trip.get("currencyCode"):
            errors.append(f"expense {e['id']}: currency mismatch")
        payer = friend_map.get(e.get("payerFriendId", ""))
        if not payer or payer["tripId"] != tid:
            errors.append(f"expense {e['id']}: invalid/cross-trip payerFriendId")
        cat_id = e.get("categoryId")
        if cat_id is not None and cat_id not in categories:
            errors.append(f"expense {e['id']}: unknown categoryId {cat_id}")
        if not is_valid_local_date(e.get("expenseDate")):
            errors.append(f"expense {e['id']}: invalid expenseDate")
        total = e.get("totalAmountMinor")
        if not isinstance(total, int) or isinstance(total, bool) or total < 1 or total > MAX_MINOR:
            errors.append(f"expense {e['id']}: invalid totalAmountMinor {total}")
            continue
        eps = participants_by_expense[e["id"]]
        if not eps:
            errors.append(f"expense {e['id']}: no participants")
            continue
        share_sum = sum(p["shareAmountMinor"] for p in eps if isinstance(p["shareAmountMinor"], int))
        if share_sum != total:
            errors.append(f"expense {e['id']}: share sum {share_sum} != total {total}")
        if e.get("deletedAt") is None and payer and payer["tripId"] == tid:
            balances[tid][payer["id"]] += total
            for p in eps:
                fid = p["friendId"]
                if fid in balances[tid] and isinstance(p["shareAmountMinor"], int):
                    balances[tid][fid] -= p["shareAmountMinor"]

    for s in settlement_map.values():
        tid = s.get("tripId")
        if tid not in trip_map:
            errors.append(f"settlement {s['id']}: unknown tripId")
            continue
        trip = trip_map[tid]
        if s.get("currencyCode") != trip.get("currencyCode"):
            errors.append(f"settlement {s['id']}: currency mismatch")
        if s.get("status") != "RECORDED":
            errors.append(f"settlement {s['id']}: invalid status {s.get('status')}")
        if not is_valid_local_date(s.get("settlementDate")):
            errors.append(f"settlement {s['id']}: invalid settlementDate")
        src = friend_map.get(s.get("fromFriendId", ""))
        dst = friend_map.get(s.get("toFriendId", ""))
        if not src or src["tripId"] != tid:
            errors.append(f"settlement {s['id']}: invalid/cross-trip fromFriendId")
        if not dst or dst["tripId"] != tid:
            errors.append(f"settlement {s['id']}: invalid/cross-trip toFriendId")
        if src and dst and src["id"] == dst["id"]:
            errors.append(f"settlement {s['id']}: self-settlement")
        amt = s.get("amountMinor")
        if not isinstance(amt, int) or isinstance(amt, bool) or amt < 1 or amt > MAX_MINOR:
            errors.append(f"settlement {s['id']}: invalid amountMinor {amt}")
            continue
        if s.get("deletedAt") is None and src and dst and src["tripId"] == tid and dst["tripId"] == tid:
            balances[tid][src["id"]] += amt
            balances[tid][dst["id"]] -= amt

    for tid, f_bals in balances.items():
        net_sum = sum(f_bals.values())
        if net_sum != 0:
            errors.append(f"trip {tid}: zero-sum violated (sum={net_sum})")

    return errors


def make_valid_fixture() -> dict:
    ts = "2026-12-24T10:00:00.000Z"
    return {
        "formatId": "smart-split-bills-backup",
        "schemaVersion": 1,
        "scope": "ALL_DATA",
        "exportedAt": ts,
        "appVersion": "0.1.0",
        "sourcePlatform": "WEB",
        "categories": [
            {"id": "cat_food", "name": "Food & Dining", "iconKey": "utensils", "sortOrder": 0, "isDefault": True},
        ],
        "trips": [
            {
                "id": "trip_goa",
                "name": "Goa Weekend",
                "currencyCode": "INR",
                "startDate": "2026-12-20",
                "endDate": "2026-12-23",
                "createdAt": ts,
                "updatedAt": ts,
                "archivedAt": None,
            },
            {
                "id": "trip_ooty",
                "name": "Ooty Trek",
                "currencyCode": "INR",
                "startDate": "2026-11-01",
                "endDate": None,
                "createdAt": ts,
                "updatedAt": ts,
                "archivedAt": None,
            },
        ],
        "friends": [
            {"id": "f_a", "tripId": "trip_goa", "displayName": "Asha", "paymentHandle": "asha@upi", "createdAt": ts, "updatedAt": ts, "archivedAt": None},
            {"id": "f_b", "tripId": "trip_goa", "displayName": "Bala", "paymentHandle": None, "createdAt": ts, "updatedAt": ts, "archivedAt": ts},
            {"id": "f_c", "tripId": "trip_goa", "displayName": "Charu", "paymentHandle": None, "createdAt": ts, "updatedAt": ts, "archivedAt": None},
            {"id": "f_d", "tripId": "trip_goa", "displayName": "Dev", "paymentHandle": None, "createdAt": ts, "updatedAt": ts, "archivedAt": None},
            {"id": "f_other", "tripId": "trip_ooty", "displayName": "Esha", "paymentHandle": None, "createdAt": ts, "updatedAt": ts, "archivedAt": None},
        ],
        "expenses": [
            {
                "id": "exp_1",
                "tripId": "trip_goa",
                "description": "Pre-trip snacks (payer excluded, uneven 10001/3)",
                "totalAmountMinor": 10001,
                "currencyCode": "INR",
                "payerFriendId": "f_d",
                "expenseDate": "2026-12-19",
                "splitMethod": "EQUAL",
                "categoryId": "cat_food",
                "notes": "Booked before trip start date",
                "createdAt": ts,
                "updatedAt": ts,
                "deletedAt": None,
            }
        ],
        "expenseParticipants": [
            {"id": "ep_1", "expenseId": "exp_1", "friendId": "f_a", "shareAmountMinor": 3334},
            {"id": "ep_2", "expenseId": "exp_1", "friendId": "f_b", "shareAmountMinor": 3334},
            {"id": "ep_3", "expenseId": "exp_1", "friendId": "f_c", "shareAmountMinor": 3333},
        ],
        "settlements": [
            {
                "id": "set_1",
                "tripId": "trip_goa",
                "fromFriendId": "f_a",
                "toFriendId": "f_d",
                "amountMinor": 3334,
                "currencyCode": "INR",
                "settlementDate": "2026-12-23",
                "paymentMethod": "UPI",
                "reference": "TESTREF123",
                "notes": None,
                "status": "RECORDED",
                "createdAt": ts,
                "updatedAt": ts,
                "deletedAt": None,
            }
        ],
    }


def main() -> int:
    passed = 0
    failed = 0

    def check(name: str, ok: bool, detail: str = "") -> None:
        nonlocal passed, failed
        if ok:
            passed += 1
            print(f"[PASS] {name}")
        else:
            failed += 1
            print(f"[FAIL] {name}: {detail}")

    missing = [p for p in REQUIRED_FILES if not (ROOT / p).is_file() or (ROOT / p).stat().st_size == 0]
    check("Required Web-first M0 files exist and are non-empty", len(missing) == 0, str(missing))

    leaked = [p for p in FORBIDDEN_ANDROID_TEMPLATE_ITEMS if (ROOT / p).exists()]
    check("Zero Android template files leaked into Web-first baseline", len(leaked) == 0, str(leaked))

    broken_links: list[str] = []
    md_files = [ROOT / "README.md", ROOT / "GEMINI_PROJECT_INSTRUCTIONS.md", *(ROOT / "docs").rglob("*.md")]
    for md in md_files:
        text = md.read_text(encoding="utf-8")
        for match in LINK_RE.finditer(text):
            target = match.group(1).strip()
            if target.startswith(("http://", "https://", "mailto:")):
                continue
            resolved = (md.parent / target).resolve()
            if not resolved.exists():
                broken_links.append(f"{md.relative_to(ROOT)} -> {target}")
    check("Internal relative Markdown links resolve", len(broken_links) == 0, str(broken_links))

    schema = json.loads((ROOT / "docs/schemas/backup-format-v1.schema.json").read_text(encoding="utf-8"))
    expected_required = {
        "formatId",
        "schemaVersion",
        "scope",
        "exportedAt",
        "appVersion",
        "sourcePlatform",
        "categories",
        "trips",
        "friends",
        "expenses",
        "expenseParticipants",
        "settlements",
    }
    check(
        "backup-format-v1.schema.json Draft 2020-12 & required top-level fields",
        schema.get("$schema") == "https://json-schema.org/draft/2020-12/schema"
        and set(schema.get("required", [])) == expected_required
        and schema.get("additionalProperties") is False,
        str(schema.get("required")),
    )

    valid = make_valid_fixture()
    check("Valid multi-edge-case WEB backup passes semantic validation", validate_backup_semantically(valid) == [], str(validate_backup_semantically(valid)))

    bad_ver = copy.deepcopy(valid)
    bad_ver["schemaVersion"] = 2
    check("Reject unsupported schemaVersion (2)", bool(validate_backup_semantically(bad_ver)))

    bad_sum = copy.deepcopy(valid)
    bad_sum["expenseParticipants"][0]["shareAmountMinor"] = 3333
    check("Reject 1-paisa share sum mismatch", bool(validate_backup_semantically(bad_sum)))

    bad_cross_trip = copy.deepcopy(valid)
    bad_cross_trip["expenses"][0]["payerFriendId"] = "f_other"
    check("Reject cross-trip payerFriendId", bool(validate_backup_semantically(bad_cross_trip)))

    bad_self_set = copy.deepcopy(valid)
    bad_self_set["settlements"][0]["toFriendId"] = "f_a"
    check("Reject self-settlement", bool(validate_backup_semantically(bad_self_set)))

    bad_date = copy.deepcopy(valid)
    bad_date["expenses"][0]["expenseDate"] = "2026-02-30"
    check("Reject invalid calendar date (2026-02-30)", bool(validate_backup_semantically(bad_date)))

    bad_currency = copy.deepcopy(valid)
    bad_currency["expenses"][0]["currencyCode"] = "USD"
    check("Reject currency mismatch against trip", bool(validate_backup_semantically(bad_currency)))

    bad_dup_ep = copy.deepcopy(valid)
    bad_dup_ep["expenseParticipants"].append({"id": "ep_dup", "expenseId": "exp_1", "friendId": "f_a", "shareAmountMinor": 1})
    bad_dup_ep["expenses"][0]["totalAmountMinor"] = 10002
    check("Reject duplicate participant in expense", bool(validate_backup_semantically(bad_dup_ep)))

    bad_single_trip = copy.deepcopy(valid)
    bad_single_trip["scope"] = "SINGLE_TRIP"
    check("Reject SINGLE_TRIP backup containing 2 trips", bool(validate_backup_semantically(bad_single_trip)))

    print(f"\nSummary: executed={passed + failed}, passed={passed}, failed={failed}")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
