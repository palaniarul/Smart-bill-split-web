# Smart Split Bills — M6.3.1 Owner Review Correction Report

**Date:** 2026-12-25  
**Milestone:** M6.3.1 — Core Backup & Validation (Owner Review Correction)  
**Status:** Corrected & Re-verified — Awaiting Owner Review  
**M6.3.2 Status:** NOT started

---

## 1. Root Cause Finding

The previous M6.3.1 completion report (`docs/reports/M6_3_1_CORE_BACKUP_AND_VALIDATION_REPORT.md`, line 53) erroneously listed `settings` instead of `categories`.

Auditing the actual codebase confirmed:
- The **M6.3.1 implementation code** (`backupV2Types.ts`, `backupV2Validator.ts`, `backupExporter.ts`, `backupImporter.ts`, `checksum.ts`) **already exported, validated, checksummed, and froze the exact seven production Dexie v2 stores including `categories`**, and did **not** define, export, validate, or reference any `settings` store.
- The error was strictly a **documentation reporting inaccuracy** in line 53 of `M6_3_1_CORE_BACKUP_AND_VALIDATION_REPORT.md` (with `tests/integration/backupExportImport.test.ts` also missing `categories` in its zero-write before/after check and lacking explicit negative tests for missing `categories` / unexpected `settings`).

---

## 2. Actual Production Dexie v2 Schema Evidence

Verified directly from `src/data/database/schema.ts`:

- Lines 51–61 (`V2_STORES`):
  ```ts
  export const V2_STORES = {
    trips: 'id, archivedAt, startDate, [archivedAt+startDate], currencyCode',
    friends: 'id, tripId, displayName, archivedAt, [tripId+archivedAt]',
    tripFriends: 'id, tripId, friendId, &[tripId+friendId], [tripId+archivedAt]',
    categories: 'id, sortOrder, isDefault',
    expenses:
      'id, tripId, payerFriendId, categoryId, expenseDate, deletedAt, [tripId+deletedAt+expenseDate]',
    expenseParticipants: 'id, expenseId, friendId, &[expenseId+friendId]',
    settlements:
      'id, tripId, fromFriendId, toFriendId, settlementDate, deletedAt, [tripId+deletedAt+settlementDate], [tripId+fromFriendId+toFriendId+amountMinor+settlementDate]',
  } as const;
  ```
- Lines 86–93 (`SmartSplitBillsDB` table declarations):
  1. `trips!: Table<Trip, string>;`
  2. `friends!: Table<Friend, string>;`
  3. `tripFriends!: Table<TripFriend, string>;`
  4. `categories!: Table<Category, string>;`
  5. `expenses!: Table<Expense, string>;`
  6. `expenseParticipants!: Table<ExpenseParticipant, string>;`
  7. `settlements!: Table<Settlement, string>;`
- No `settings` store exists in `V1_STORES`, `V2_STORES`, or `SmartSplitBillsDB`.
- Note: `src/data/backup/backupExporter.ts` line 11 uses the phrase `"currency settings"` strictly in a doc comment referring to `Trip.currencyCode` / `Trip.currencyExponent` — not a store.

---

## 3. Exact Seven-Store Backup Structure

Verified across `src/domain/backup/backupV2Types.ts`, `src/domain/backup/backupV2Validator.ts`, `src/data/backup/backupExporter.ts`, and `src/data/backup/backupImporter.ts`:

| # | Store Name | Included in `BACKUP_STORE_NAMES` | Included in `recordCounts` | Included in `data` | Exported in `'r'` tx | Validated strictly (`additionalProperties: false`) | Included in SHA-256 canonical digest | Deeply frozen in `ValidatedRestorePlan` |
|---|---|---|---|---|---|---|---|---|
| 1 | `trips` | Yes | Yes | Yes | Yes | Yes (`TRIP_KEYS`) | Yes | Yes |
| 2 | `friends` | Yes | Yes | Yes | Yes | Yes (`FRIEND_ALLOWED_KEYS`) | Yes | Yes |
| 3 | `tripFriends` | Yes | Yes | Yes | Yes | Yes (`TRIP_FRIEND_KEYS`) | Yes | Yes |
| 4 | `categories` | Yes | Yes | Yes | Yes | Yes (`CATEGORY_KEYS`: `id`, `name`, `iconKey`, `sortOrder`, `isDefault`) | Yes | Yes |
| 5 | `expenses` | Yes | Yes | Yes | Yes | Yes (`EXPENSE_KEYS`, incl. `categoryId` ref check against `categories`) | Yes | Yes |
| 6 | `expenseParticipants` | Yes | Yes | Yes | Yes | Yes (`EXPENSE_PARTICIPANT_KEYS`) | Yes | Yes |
| 7 | `settlements` | Yes | Yes | Yes | Yes | Yes (`SETTLEMENT_KEYS`) | Yes | Yes |

- `settings` store: **ABSENT** from types, validator, exporter, importer, checksum, and tests.
- Missing any required store (e.g., `categories`) in `recordCounts` or `data` is rejected with `SCHEMA_VIOLATION`.
- Adding or substituting any unexpected store (e.g., `settings`) in `recordCounts` or `data` is rejected with `UNKNOWN_FIELD`.

*(Note: `BACKUP_STORE_NAMES` lists the exact same 7 keys with `categories` listed first; canonical SHA-256 sorts all object keys by UTF-16 code-unit order.)*

---

## 4. Exact Files Changed in This Correction

### Modified
- `tests/unit/backupV2Validator.test.ts` — added regression test verifying `BACKUP_STORE_NAMES` equals the exact 7 approved stores (excluding `settings`), rejecting missing `categories` in `recordCounts` and `data`, rejecting unexpected `settings` both added alongside and replacing `categories`, and rejecting invalid `Category` records (`iconKey`, `sortOrder`, unknown field).
- `tests/integration/backupExportImport.test.ts` — imported `V2_STORES` from `src/data/database/schema.ts`, seeded a custom non-default category (`cat_custom_z`) referenced by an expense, asserted `Object.keys(export1.data).sort()` and `Object.keys(export1.recordCounts).sort()` match `Object.keys(V2_STORES).sort()` verbatim, verified `categories` is preserved and deeply frozen in `ValidatedRestorePlan`, added a regression test rejecting tampered category records (SHA-256 mismatch) and `settings`-replacing-`categories`, and included `categories` in the zero-write `beforeCounts` / `afterCounts` assertion.
- `docs/reports/M6_3_1_CORE_BACKUP_AND_VALIDATION_REPORT.md` — corrected line 53 from `settings` to `categories` and updated the M6.3.1 test counts.

### Created
- `docs/reports/M6_3_1_OWNER_REVIEW_CORRECTION_REPORT.md` (this report).

### Implementation Files Verified Unchanged (already correct)
- `src/domain/backup/backupV2Types.ts`
- `src/domain/backup/canonicalJson.ts`
- `src/domain/backup/backupV2Validator.ts`
- `src/data/backup/checksum.ts`
- `src/data/backup/backupExporter.ts`
- `src/data/backup/backupImporter.ts`

---

## 5. Commands Actually Executed & Results

Command executed (exit code **0**):
```bash
bun run lint && bun run typecheck:tests && bunx vitest run tests/unit/canonicalJson.test.ts tests/unit/backupV2Validator.test.ts tests/integration/backupExportImport.test.ts && bun run test:integrity && bun run build
```

Results:
- **`bun run lint` (`tsc --noEmit`):** PASS (0 errors)
- **`bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`):** PASS (0 errors)
- **M6.3.1 test suites:** **3/3 files, 23/23 tests PASSED**
  - `tests/unit/canonicalJson.test.ts`: 8 passed (16ms)
  - `tests/unit/backupV2Validator.test.ts`: 10 passed (41ms)
  - `tests/integration/backupExportImport.test.ts`: 5 passed (127ms)
- **M3–M5 integrity test suites (`bun run test:integrity`):** **2/2 files, 21/21 tests PASSED**
  - `tests/integration/m3m5IntegrityHardening.test.ts`: 12 passed (197ms)
  - `tests/integration/m3m5FinalConsistencyPatch.test.ts`: 9 passed (153ms)
- **Production build (`bun run build`):** PASS (built in 766ms; `dist/index.html` 1.00 kB, `dist/assets/index-rm-c8sJh.css` 32.96 kB, `dist/assets/index-YqNqgVjX.js` 774.66 kB). Same pre-existing non-blocking Vite warnings (`__dirname` in `vite.config.ts` and chunk > 500 kB).

*(Reminder: the two pre-existing UI test files `tests/unit/appShell.test.tsx` and `tests/unit/tripsAndFriendsUi.test.tsx` still depend on uninstalled `@testing-library/react`; untouched per scope.)*

---

## 6. Confirmation of Safety & Scope Boundaries

- **Production data not modified:** Backup export uses a single read-only `'r'` Dexie transaction; import preparation does not import Dexie and performs zero reads/writes. Verified by `tests/integration/backupExportImport.test.ts` across all 7 stores including `categories` (empty DB retains only its initial `on('populate')` default categories before and after import prep).
- **Unchanged boundaries:** `package.json`, `bun.lock`, dependencies, Dexie schema `v2` (`src/data/database/schema.ts`), Android files, CI config, and M3–M5 business logic are untouched.
- **M6.3.2 NOT started:** No recovery database, no `ledgerCoordinator.ts`, no Web Locks, no repository mutation wrapping, and no restore UI exist or have been started.

Stopping here to await owner review.
