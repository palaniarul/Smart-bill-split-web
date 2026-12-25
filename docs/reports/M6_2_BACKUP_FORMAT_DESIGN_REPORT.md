# M6.2 Detailed Technical Design Report — Backup Format & Atomic Restore

**Date:** 2026-12-25  
**Milestone:** **M6.2 — Technical Design Proposed (Awaiting Owner Review & Approval)**  
**M6.1 Status:** Formally approved and closed (2026-12-24).  
**M6.3 Status:** **NOT STARTED** *(blocked until explicit owner approval of M6.2 design)*.  
**Task Type:** Technical design and documentation only.

---

## 1. Files Inspected

- `docs/BACKUP_RESTORE.md`
- `docs/ROADMAP.md`
- `docs/DECISIONS_AND_ASSUMPTIONS.md`
- `docs/CHANGELOG.md`
- `docs/schemas/backup-format-v1.schema.json` *(frozen — inspected only, unchanged)*
- `src/data/database/schema.ts` *(7 Dexie v2 stores & indexes)*
- `src/domain/entities/types.ts` *(entity interfaces, length/amount constants, `BackupEnvelopeV1`)*
- `src/data/repositories/interfaces.ts` *(repository contracts including legacy `BackupRepository` stub)*
- `src/data/repositories/dexieRepositories.ts` *(transaction patterns)*
- `src/domain/validation/guards.ts` *(date, currency, minor-unit, trip/friend guards)*
- `src/domain/expenses/moneyAndSplits.ts` *(`compareFriendIds`, `computeEqualSplitShares`, `validateCustomSplitShares`, `validateExpenseInput`)*
- `src/domain/balances/balanceEngine.ts` *(`calculateTripBalances` invariants)*
- `src/domain/settlements/settlementEngine.ts` *(settlement lengths & validation)*
- `src/domain/reports/tripReports.ts`
- `src/app/App.tsx`, `src/app/AppShell.tsx`, `src/app/routes.ts`, `src/main.tsx`
- `package.json` *(`"version": "0.0.0"`)* & `capacitor.config.ts` *(`androidScheme: 'https'`)*

---

## 2. Documentation Files Modified / Created

| File | Action | Summary |
|---|---|---|
| `docs/BACKUP_RESTORE.md` | Modified | Kept M6.1 approved requirements intact (Part I) and added complete proposed M6.2 technical design (Part II, clearly marked `PROPOSED / NOT APPROVED / NOT IMPLEMENTED`). |
| `docs/ROADMAP.md` | Modified | Updated status to reflect M6.2 design drafted & awaiting approval; M6.3 explicitly not started. |
| `docs/DECISIONS_AND_ASSUMPTIONS.md` | Modified | Kept `CD-17`–`CD-21` intact and added Section 5 with pending owner decision table (`M6.2-OD-01`–`M6.2-OD-08`). |
| `docs/CHANGELOG.md` | Modified | Appended M6.2 proposed design entry. |
| `docs/reports/M6_2_BACKUP_FORMAT_DESIGN_REPORT.md` | Created | This M6.2 design report. |

*Note: No `.schema.json` file was created so nothing can be mistaken for an approved production artifact. Frozen `docs/schemas/backup-format-v1.schema.json` remains untouched.*

---

## 3. Proposed Backup JSON Example *(PROPOSED / NOT APPROVED / NOT IMPLEMENTED)*

- **Format identifier:** `"smart-split-bills-backup"`
- **Backup schema version:** `2` *(independent from Dexie `CURRENT_SCHEMA_VERSION = 2`)*
- **Suggested filename:** `smart-split-bills-backup-YYYY-MM-DD.json`

```json
{
  "formatId": "smart-split-bills-backup",
  "backupSchemaVersion": 2,
  "appVersion": "0.6.0",
  "exportedAt": "2026-12-24T19:00:00.000Z",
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

## 4. Proposed JSON Schema Design *(PROPOSED / NOT APPROVED / NOT IMPLEMENTED)*

- **Dialect:** Draft 2020-12 (`https://json-schema.org/draft/2020-12/schema`).
- **Strictness:** `additionalProperties: false` at top level, `recordCounts`, `data`, `integrity`, and every entity definition.
- **Exact field alignment with Dexie v2:** Verified against `src/domain/entities/types.ts` and `src/domain/settlements/settlementEngine.ts`, including `Trip.description` (≤ 500 | `null`), `Trip.currencyExponent` (`0|2|3|4`), nullable `Trip.startDate`, optional legacy `Friend.tripId`, `tripFriends` join store, `expense.notes` (≤ 500 | `null`), `settlement.reference` (≤ 80 | `null`), and `settlement.notes` (≤ 500 | `null`).
- **Safeguards (proposed):** Max file size **25 MB**, max **100,000 total records** (**50,000 per store**).
- Full proposed outline is documented in [docs/BACKUP_RESTORE.md](../BACKUP_RESTORE.md) Section 6.

---

## 5. Integrity Algorithm Recommendation

- **Algorithm:** **SHA-256** using the built-in **Web Crypto API** (`crypto.subtle.digest('SHA-256', utf8Bytes)`), zero new dependencies, lowercase 64-char hex encoding.
- **Canonicalization (`sorted-keys-utf8-no-ws-v1`):** Recursively sort object keys by UTF-16 code-unit ascending, preserve array order during verification (sort each store by `id` ascending on export for reproducibility), omit top-level `integrity`, emit compact JSON with no whitespace, reject non-finite numbers/`undefined`, UTF-8 encode.
- **Verification failure:** Hard reject before any DB write (`M6.2-OD-01`).
- **Security distinction:** Detects accidental corruption, truncation, or casual edits. **Does NOT prove authenticity, origin, or trustworthiness** — anyone modifying the JSON can recompute SHA-256.
- **Secure-context check:** Works on HTTPS, `localhost`, and Capacitor Android WebView (`androidScheme: 'https'` already configured in `capacitor.config.ts`).

---

## 6. Legacy Schema Compatibility Assessment (`docs/schemas/backup-format-v1.schema.json`)

- **Frozen M0 artifact — NOT compatible** with current Dexie v2 or M6.1 requirements:
  1. Only 6 stores (**missing `tripFriends`**).
  2. Includes `scope: "ALL_DATA" | "SINGLE_TRIP"` (M6.1 approves full backup & full replacement only).
  3. Missing `Trip.description` and `Trip.currencyExponent`; requires non-null `Trip.startDate`.
  4. Requires non-null `Friend.tripId` (now optional legacy only).
  5. Length mismatches (`expense.notes` 1000 vs 500, `settlement.reference` 100 vs 80, `settlement.notes` 1000 vs 500).
  6. Missing `recordCounts` and `integrity`.
- **Policy recommendation (`M6.2-OD-02`):** Leave `backup-format-v1.schema.json` permanently frozen as a historical artifact. Introduce a new Draft 2020-12 schema for `backupSchemaVersion: 2` only after M6.2 approval. Explicitly reject legacy `schemaVersion: 1` files with a clear message (no guesswork auto-migration).
- **Existing stub note:** `src/data/repositories/interfaces.ts` still declares the M0/M1 `BackupRepository` interface referencing `BackupEnvelopeV1` and `exportTrip()`. Updating that contract is scoped to M6.3 implementation (not changed here).

---

## 7. Atomic Restore Feasibility Assessment

- **Feasibility:** **Supported natively by Dexie `4.4.7` / IndexedDB.**
- **Transaction scope:** One `readwrite` transaction covering all 7 stores: `[trips, friends, tripFriends, categories, expenses, expenseParticipants, settlements]`.
- **Sequence:** Clear all 7 stores (child-to-parent) → insert all 7 stores via **`bulkAdd`** (parent-to-child, enforcing unique PKs and compound indexes `&[tripId+friendId]` & `&[expenseId+friendId]`) → verify `.count()` on all 7 stores inside the *same* transaction before commit.
- **Rollback:** Any validation error, constraint error, or count mismatch thrown inside the transaction aborts and rolls back all 7 stores automatically.
- **Post-commit verification:** Re-read counts and run `calculateTripBalances` invariants; if post-commit check ever fails unexpectedly, display a critical recovery alert referencing the user's backup and pre-restore export.
- **Cross-tab limitation:** IndexedDB serializes overlapping transactions so no partial write can interleave, *but* other open browser tabs will keep stale React state in memory. Mitigate with a pre-restore advisory warning and optional `BroadcastChannel` reload notice (`M6.2-OD-08`).
- **Refresh strategy:** Full page reload (`window.location.reload()`) is strictly safer than manual React state sync because `src/app/App.tsx` holds module-level singleton repositories and views keep local `useState` caches (`M6.2-OD-07`).

---

## 8. Pending Owner Decisions (`docs/DECISIONS_AND_ASSUMPTIONS.md` §5)

Already approved in **M6.1** (locked, unchanged): `CD-17`–`CD-21` (7-store backup, independent backup schema version, full replacement only, offline-only atomic safety, Dexie stays v2).

Awaiting owner approval for **M6.2** before **M6.3** begins:
- **`M6.2-OD-01`:** Hard reject missing/invalid SHA-256 checksum (recommended).
- **`M6.2-OD-02`:** Explicitly reject legacy `backup-format-v1` files (recommended).
- **`M6.2-OD-03`:** Define build-time `APP_VERSION` constant & bump `package.json` from `"0.0.0"` to `"0.6.0"` in M6.3.
- **`M6.2-OD-04`:** Strictly reject unknown extra JSON fields (`additionalProperties: false`).
- **`M6.2-OD-05`:** Cap imports at **25 MB** / **100,000 total records** (50,000 per store).
- **`M6.2-OD-06`:** Require typing **`REPLACE`** for destructive confirmation.
- **`M6.2-OD-07`:** Use `window.location.reload()` after successful restore.
- **`M6.2-OD-08`:** Warn about other open tabs + optional `BroadcastChannel` reload notice.

---

## 9. Risks and Limitations

1. **Memory spikes on large backups:** Parsing + canonicalizing + cloning a 25 MB backup uses ~3–5× RAM in mobile WebViews (mitigated by 25 MB / 100k-record limits).
2. **Stale open tabs:** Another tab open during restore won't auto-refresh unless `BroadcastChannel` notification is implemented.
3. **Checksum ≠ authenticity:** Unkeyed SHA-256 detects corruption only, not malicious modification.
4. **Plaintext financial data:** Backups are unencrypted JSON containing trip records and optional UPI VPAs — UI must remind managers to store files safely.
5. **Web Crypto secure context:** Requires HTTPS / `localhost` / Capacitor `androidScheme: 'https'`.
6. **Legacy `BackupRepository` stub & `appVersion: "0.0.0"`:** Must be aligned cleanly during M6.3 once M6.2 is approved.
7. **Post-commit failure cannot auto-rollback:** Only pre-commit failures roll back automatically; post-commit invariant failure relies on the retained backup/pre-restore export.

---

## 10. Verification of Restrictions

- **Zero application code modified** (`src/`, `public/`, root configs untouched).
- **Zero React components or UI modified.**
- **Zero Dexie schema or migrations modified** (remains **`v2`**).
- **Frozen `docs/schemas/backup-format-v1.schema.json` untouched.**
- **Zero export/import or checksum code implemented.**
- **Zero dependencies installed or updated** (`package.json` and `bun.lock` untouched).
- **Zero tests or test infrastructure modified.**
- **Zero Android workspace modified.**
- **Zero M3–M5 financial logic modified.**
- **No tests or builds run** (design/documentation-only task).

---

## 11. Git Status & Commit Information

- **NOT AVAILABLE** — `/app/applet` contains no `.git` directory. No commit or push was attempted or claimed.

---

## 12. M6.3 Scope Confirmation

- **M6.3 (Backup & Restore Implementation) has NOT started.** Waiting for explicit owner review and approval of the M6.2 technical design and pending decisions (`M6.2-OD-01`–`M6.2-OD-08`).
