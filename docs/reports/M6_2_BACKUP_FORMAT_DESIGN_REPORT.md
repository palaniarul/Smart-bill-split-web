# M6.2 Detailed Technical Design Report (Rev 2) — Backup Format & Atomic Restore

**Date:** 2026-12-25  
**Revision:** **Rev 2** *(incorporates owner approvals `OD-05`, `OD-09` and four requested technical corrections)*  
**Milestone Status:** **M6.2 — OPEN (Ready for Final Owner Approval)**  
**M6.1 Status:** Formally approved and closed (2026-12-24).  
**M6.3 Status:** **NOT STARTED — BLOCKED** *(design approvals do not authorize implementation)*.  
**Task Type:** Documentation-only.

### Revision History
- **Rev 1 (2026-12-25):** Initial M6.2 Detailed Technical Design proposal (`backupSchemaVersion: 2`, SHA-256 canonicalization, legacy v1 assessment, validation pipeline, atomic replacement, UX flow, compatibility, test plan, `M6.2-OD-01`–`08`).
- **Rev 2 (2026-12-25):** Recorded owner-approved `OD-05` (25 MB / 100k total / 50k per store) and `OD-09` (Option A: automatic temporary local pre-restore recovery snapshot); added dedicated recovery DB architecture & lifecycle (Correction A); strengthened 3-phase atomic restore transaction & post-commit recovery (Correction B); replaced arbitrary `0.6.0` version bump with build-time `APP_VERSION` release policy (Correction C); strengthened cross-tab stale-state safety (Correction D).

---

## 1. Files Inspected

- `docs/BACKUP_RESTORE.md`
- `docs/DECISIONS_AND_ASSUMPTIONS.md`
- `docs/ROADMAP.md`
- `docs/CHANGELOG.md`
- `docs/schemas/backup-format-v1.schema.json` *(frozen — unchanged)*
- `docs/reports/M6_2_BACKUP_FORMAT_DESIGN_REPORT.md` *(Rev 1)*
- Previously inspected code sources retained unchanged: `src/data/database/schema.ts`, `src/domain/entities/types.ts`, `src/data/repositories/interfaces.ts`, `src/data/repositories/dexieRepositories.ts`, `src/domain/validation/guards.ts`, `src/domain/expenses/moneyAndSplits.ts`, `src/domain/balances/balanceEngine.ts`, `src/domain/settlements/settlementEngine.ts`, `src/app/App.tsx`, `src/app/AppShell.tsx`, `src/app/routes.ts`, `package.json`, `vite.config.ts`, `capacitor.config.ts`.

---

## 2. Files Modified

| File | Action | Summary |
|---|---|---|
| `docs/BACKUP_RESTORE.md` | Modified (Rev 2) | Added Revision History, `OD-05` independent limits & memory notes, `OD-09` pre-restore recovery snapshot architecture & retention lifecycle, 3-phase atomic transaction design, revised `APP_VERSION` policy, and strengthened cross-tab stale-state safety. |
| `docs/DECISIONS_AND_ASSUMPTIONS.md` | Modified | Updated status banner and Section 5 (`OD-01`–`OD-09`), clearly marking `OD-05` & `OD-09` **OWNER APPROVED (design only)** and separating approved policies from M6.3 implementation details. |
| `docs/ROADMAP.md` | Modified | Updated M6.2 status to Rev 2 awaiting final approval; M6.3 remains NOT STARTED (blocked). |
| `docs/CHANGELOG.md` | Modified | Appended M6.2 Rev 2 revision entry. |
| `docs/reports/M6_2_BACKUP_FORMAT_DESIGN_REPORT.md` | Modified (Rev 2) | This revised final report. |

---

## 3. Final Proposed Backup Envelope *(PROPOSED / NOT APPROVED / NOT IMPLEMENTED)*

- **Format identifier:** `"smart-split-bills-backup"`
- **Backup schema version:** `2` *(independent from Dexie `v2` and `APP_VERSION`)*
- **Suggested filename:** `smart-split-bills-backup-YYYY-MM-DD.json`

```json
{
  "formatId": "smart-split-bills-backup",
  "backupSchemaVersion": 2,
  "appVersion": "<build-time APP_VERSION>",
  "exportedAt": "2026-12-25T01:30:00.000Z",
  "sourcePlatform": "WEB",
  "recordCounts": {
    "categories": 1,
    "trips": 1,
    "friends": 2,
    "tripFriends": 2,
    "expenses": 1,
    "expenseParticipants": 2,
    "settlements": 0
  },
  "data": {
    "categories": [
      { "id": "cat_food", "name": "Food & Dining", "iconKey": "utensils", "sortOrder": 0, "isDefault": true }
    ],
    "trips": [
      {
        "id": "trip-1",
        "name": "Munnar Trip",
        "description": null,
        "currencyCode": "INR",
        "currencyExponent": 2,
        "startDate": "2026-12-01",
        "endDate": "2026-12-05",
        "createdAt": "2026-12-01T08:00:00.000Z",
        "updatedAt": "2026-12-01T08:00:00.000Z",
        "archivedAt": null
      }
    ],
    "friends": [
      { "id": "f-a", "displayName": "Asha", "paymentHandle": "asha@upi", "createdAt": "2026-12-01T08:01:00.000Z", "updatedAt": "2026-12-01T08:01:00.000Z", "archivedAt": null },
      { "id": "f-b", "displayName": "Bala", "paymentHandle": null, "createdAt": "2026-12-01T08:02:00.000Z", "updatedAt": "2026-12-01T08:02:00.000Z", "archivedAt": null }
    ],
    "tripFriends": [
      { "id": "tf-1", "tripId": "trip-1", "friendId": "f-a", "createdAt": "2026-12-01T08:01:00.000Z", "updatedAt": "2026-12-01T08:01:00.000Z", "archivedAt": null },
      { "id": "tf-2", "tripId": "trip-1", "friendId": "f-b", "createdAt": "2026-12-01T08:02:00.000Z", "updatedAt": "2026-12-01T08:02:00.000Z", "archivedAt": null }
    ],
    "expenses": [
      {
        "id": "exp-1",
        "tripId": "trip-1",
        "description": "Dinner",
        "totalAmountMinor": 1001,
        "currencyCode": "INR",
        "payerFriendId": "f-a",
        "expenseDate": "2026-12-01",
        "splitMethod": "EQUAL",
        "categoryId": "cat_food",
        "notes": null,
        "createdAt": "2026-12-01T20:00:00.000Z",
        "updatedAt": "2026-12-01T20:00:00.000Z",
        "deletedAt": null
      }
    ],
    "expenseParticipants": [
      { "id": "ep-1", "expenseId": "exp-1", "friendId": "f-a", "shareAmountMinor": 501 },
      { "id": "ep-2", "expenseId": "exp-1", "friendId": "f-b", "shareAmountMinor": 500 }
    ],
    "settlements": []
  },
  "integrity": {
    "algorithm": "SHA-256",
    "canonicalization": "sorted-keys-utf8-no-ws-v1",
    "sha256": "<64 lowercase hex characters — computed over envelope without integrity field>"
  }
}
```

---

## 4. JSON Schema Design *(PROPOSED / NOT APPROVED / NOT IMPLEMENTED)*

- **Dialect:** Draft 2020-12.
- **Strict validation:** `additionalProperties: false` at all object levels (`OD-04`).
- **Approved `OD-05` limits (independent checks):** Max file size **25 MB** (`26,214,400` bytes); max **100,000 total records**; max **50,000 records per individual store** (`maxItems` / `recordCounts` max). Full proposed outline is in `docs/BACKUP_RESTORE.md` §6.
- No production `.schema.json` file was created.

---

## 5. SHA-256 & Canonicalization Design

- **Algorithm:** Native Web Crypto **SHA-256** (`crypto.subtle.digest('SHA-256', utf8Bytes)`), lowercase 64-char hex.
- **Canonicalization (`sorted-keys-utf8-no-ws-v1`):** Omit `integrity`, recursively sort object keys by UTF-16 code-unit ascending, preserve array order during verification (export sorts each store by `id` ascending), compact JSON with no whitespace, reject non-finite numbers/`undefined`, UTF-8 encode.
- **Policy (`OD-01`):** Missing, malformed, or mismatched checksum → **hard reject** before any DB write.
- **Security boundary:** Corruption detection only — **does NOT prove authenticity or origin**.

---

## 6. Legacy `backup-format-v1` Policy (`OD-02`)

- `docs/schemas/backup-format-v1.schema.json` remains **permanently frozen** as a historical M0 artifact (6 stores, missing `tripFriends`, `description`, `currencyExponent`, `recordCounts`, `integrity`, nullable `startDate`, optional `Friend.tripId`, length drift).
- Legacy `schemaVersion: 1` files are **explicitly rejected** with a clear message. **No silent auto-migration.**

---

## 7. Pre-Restore Recovery Snapshot Architecture (`OD-09` = Option A — **OWNER APPROVED**)

- **Contents:** All 7 Dexie v2 stores including archived friends and soft-deleted expenses/settlements, serialized with exact IDs/relationships/timestamps, record counts, and SHA-256 digest.
- **Recommended storage:** **Separate dedicated recovery IndexedDB database** (`smart-split-bills-recovery-db`, 1 object store `snapshots`) — keeps production Dexie schema **strictly `v2`**, supports 25 MB+ (unlike `localStorage` ~5 MB cap), survives tab reload/crash (unlike memory-only), and isolates recovery data from the 7-store `.clear()`.
- **Creation & gate:** Captured in Phase 1 Step 12 inside a read-only (`r`) transaction *after* backup validation, normalized plan creation, and explicit `REPLACE` confirmation. Re-read and verified by count + SHA-256. Any failure cancels restore with zero production DB mutation.
- **Retention & lifecycle:** `CREATING` → `READY` → `RESTORE_IN_PROGRESS` → `POST_COMMIT_VERIFIED` or `RESTORE_FAILED`. Never delete the only known-good snapshot before Phase 3 verification succeeds. On startup, detect abandoned `RESTORE_IN_PROGRESS` / `RESTORE_FAILED` snapshots and offer a non-destructive recovery banner.
- **Three distinct recovery layers:** (1) Automatic IndexedDB rollback (pre-commit only), (2) Temporary local pre-restore snapshot (post-commit / interrupted session), (3) Manual externally exported backup (device loss / origin storage wipe / quota loss).

---

## 8. Atomic Transaction Sequence (3-Phase)

- **Phase 1 — Pre-Transaction (12 steps, zero DB mutation):** File size (≤ 25 MB) & JSON parse → `formatId` & `backupSchemaVersion === 2` → Draft 2020-12 schema → all 7 stores field/type/date/currency checks → duplicate IDs & referential integrity → financial invariants (`ASSUMP-001`–`004` + `calculateTripBalances`) → record counts & independent `OD-05` caps → SHA-256 verification → immutable `ValidatedRestorePlan` → impact summary, other-tab warning & typed **`REPLACE`** confirmation → create & validate pre-restore recovery snapshot (`OD-09`).
- **Phase 2 — Single Atomic Transaction (`smart-split-bills-db`):** One `rw` transaction over all 7 stores `[trips, friends, tripFriends, categories, expenses, expenseParticipants, settlements]`. Clear child-to-parent → `bulkAdd` parent-to-child → verify all 7 `.count()` values inside the same tx → lightweight in-tx sanity checks only (no slow hashing/serialization inside tx) → abort on any error → commit only when all mandatory checks pass.
- **Phase 3 — Post-Commit Verification:** Re-read restored stores → verify all 7 counts → run independent `calculateTripBalances` checks per trip → verify overall consistency → only then mark snapshot `POST_COMMIT_VERIFIED`, write restore generation token, emit best-effort `BroadcastChannel` message, and trigger `window.location.reload()`.

---

## 9. Post-Commit Recovery

- A committed IndexedDB transaction **cannot** automatically roll back.
- On Phase 3 failure: mark snapshot `RESTORE_FAILED`, display critical recovery alert, and offer one-click **"Restore Pre-Restore Snapshot"**.
- Recovery validates the retained snapshot (Phase 1) and replays it through **the exact same 7-store single atomic Dexie transaction (Phase 2)** and Phase 3 verification.

---

## 10. `APP_VERSION` Policy (`OD-03` — Revised)

- **Current state (verified):** `package.json` is `"version": "0.0.0"`; `vite.config.ts` defines no build-time version global; no `APP_VERSION` exists in `src/`.
- **Revised policy:** The prior `"0.6.0"` bump suggestion is **withdrawn**. Exported backups must read a single build-time `APP_VERSION` representing the **actual application release version** — never invent or arbitrarily bump `package.json` solely for backup metadata. `APP_VERSION`, `backupSchemaVersion`, and Dexie schema version remain strictly independent.
- **Before M6.3:** Owner confirms whether `"0.0.0"` remains verbatim during pre-release or is replaced by a true release version tag. No changes made to `package.json` in M6.2.

---

## 11. Cross-Tab Safety (`OD-08` — Strengthened)

1. Pre-restore warning instructing the manager to close other tabs before confirming `REPLACE`.
2. Best-effort `BroadcastChannel('smart-split-bills-restore')` notification post-commit instructing other tabs to reload (recognizing suspended, bfcache-restored, or closed tabs may miss messages).
3. **Stale-state detection:** Tiny non-financial restore generation token (`{ restoreId, completedAt }`) saved in `localStorage` on Phase 3 completion; tabs compare on `visibilitychange`, `focus`, and `pageshow` and block/reload stale sessions before allowing writes.
4. Optional **Web Locks API** (`navigator.locks`) evaluation in M6.3 for preventing simultaneous restores across tabs, with IndexedDB `rw` serialization remaining the primary guarantee.

---

## 12. `OD-01` Through `OD-09` Decision Status

| ID | Status | Summary |
|---|---|---|
| `M6.2-OD-01` | Retained Policy | Hard reject missing/invalid SHA-256 checksum. |
| `M6.2-OD-02` | Retained Policy | Explicitly reject legacy `backup-format-v1` (no silent migration). |
| `M6.2-OD-03` | Revised Policy (Owner Review) | Build-time `APP_VERSION` from actual release; **no arbitrary version bump**. |
| `M6.2-OD-04` | Retained Policy | Strict rejection of unknown additional JSON fields (`additionalProperties: false`). |
| `M6.2-OD-05` | **OWNER APPROVED (Option A)** | **25 MB** max file size / **100,000** total records / **50,000** per store (independent). |
| `M6.2-OD-06` | Retained Policy | Require typing **`REPLACE`** before destructive restore. |
| `M6.2-OD-07` | Retained Policy | Full page reload (`window.location.reload()`) after Phase 3 verification. |
| `M6.2-OD-08` | Strengthened Policy | Close-other-tabs warning + best-effort `BroadcastChannel` + visibility/focus stale-state detection. |
| `M6.2-OD-09` | **OWNER APPROVED (Option A)** | Automatic temporary local pre-restore recovery snapshot (all 7 stores) before Phase 2. |

---

## 13. Remaining Technical Limitations & Future Refinements

- **Shared origin quota:** `smart-split-bills-recovery-db` shares quota with `smart-split-bills-db`; clearing site data or device loss wipes both.
- **Memory overhead:** Parsing/canonicalizing/cloning 25 MB backups temporarily uses ~3–5× RAM in mobile WebViews.
- **Checksum ≠ authenticity:** Unkeyed SHA-256 protects against corruption only.
- **Plaintext exports:** Unencrypted financial records; warn managers to store safely.
- **Post-commit anomaly:** Cannot auto-rollback; relies on retained recovery snapshot or external backup.
- **Refinements for M6.3 planning:** Exact retention grace window for `'POST_COMMIT_VERIFIED'` snapshots, actual `APP_VERSION` release value, `navigator.locks` inclusion, and updating legacy `BackupRepository` stub in `src/data/repositories/interfaces.ts`.

---

## 14. Verification of Restrictions

- Zero application source code, React components, UI, Dexie schema (`v2`), migrations, frozen `docs/schemas/backup-format-v1.schema.json`, `package.json`, `bun.lock`, dependencies, tests, test infrastructure, M3–M5 logic, or Android workspace modified.
- Zero export/import, recovery snapshot, SHA-256, `APP_VERSION`, or `BroadcastChannel` code implemented.
- No production `.schema.json` file created. No tests or builds run (documentation-only).

---

## 15. Git Status & Commit Information

- **NOT AVAILABLE** — `/app/applet` contains no `.git` directory. No commit or push was attempted or claimed.

---

## Milestone Gate

**M6.2 Rev 2 is READY FOR FINAL OWNER APPROVAL.**  
M6.2 remains **OPEN** until explicitly approved by the owner. **M6.3 remains NOT STARTED — BLOCKED.**
