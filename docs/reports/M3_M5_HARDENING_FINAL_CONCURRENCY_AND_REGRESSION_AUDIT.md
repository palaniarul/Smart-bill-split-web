# Smart Split Bills — M3–M5 Hardening Final Concurrency & Regression Audit (Read-Only)

**Audit date:** 2026-12-24  
**Audit mode:** Strictly read-only. Zero application files were created, modified, deleted, or overwritten during the audit. No packages were installed, no schema/migration changes were made, and M6 was not started.

---

## 1. Overall Verdict

**CONDITIONAL PASS**

Code-level DEF-1 concurrency locking, DEF-2 counter gating, DEF-3 repository validation, schema v2 immutability, and domain isolation all pass inspection. The pass is **conditional** because the 12 Vitest/Dexie integration tests in `tests/integration/m3m5IntegrityHardening.test.ts` (plus ESLint, Prettier, and Git branch/commit checks) could not be executed in this container due to missing tooling (`vitest`, `fake-indexeddb`, `eslint`, `prettier`, `.git`).

---

## 2. DEF-1 Concurrency Findings & Exact Transaction Scopes

All paths verified in `src/data/repositories/dexieRepositories.ts`:

| Method | Lines | Transaction Mode & Exact Store Scope | Reads & Validates Trip Currency Inside Same Tx? |
|---|---|---|---|
| `DexieTripRepository.update(id, input)` | 120–169 | `rw` `[trips, expenses, settlements]` | Yes — reads `trips.get(id)` and checks `expenses.where('tripId').equals(id).count()` & `settlements.where('tripId').equals(id).count()` (no `deletedAt` filter; **includes soft-deleted records**) |
| `DexieTripRepository.hasLedgerHistory(tripId)` | 112–118 | *Untransacted* (2 `.count()` queries) | Advisory UI hint only; authoritative lock is enforced inside `update()` |
| `DexieExpenseRepository.create(input)` | 487–572 | `rw` `[trips, friends, tripFriends, categories, expenses, expenseParticipants]` | Yes — reads `trips.get(input.tripId)` and validates `currencyCode` before writing `expenses` & `expenseParticipants` |
| `DexieExpenseRepository.update(expenseId, input)` | 574–679 | `rw` `[trips, friends, tripFriends, categories, expenses, expenseParticipants]` | Yes — reads `trips.get(existing.tripId)` and validates `currencyCode` inside same tx |
| `DexieExpenseRepository.saveAtomic(record)` | 720–865 | `rw` `[trips, friends, tripFriends, categories, expenses, expenseParticipants]` | Yes — reads `trips.get(expense.tripId)` and validates `currencyCode` inside same tx |
| `DexieExpenseRepository.softDelete` / `restore` | 681–718 | `rw` `[expenses]` | Safe — row already exists in `expenses`, so `DexieTripRepository.update()` already counts it and locks currency |
| `DexieSettlementRepository.create(input, idempotencyId?)` | 904–985 | `rw` `[trips, friends, tripFriends, settlements]` | Yes — reads `trips.get(input.tripId)` and validates `currencyCode` before writing `settlements` |
| `DexieSettlementRepository.save(settlement)` | 1026–1118 | `rw` `[trips, friends, tripFriends, settlements]` | Yes — reads `trips.get(settlement.tripId)` and validates `currencyCode` inside same tx |
| `DexieSettlementRepository.softDelete` / `restore` | 987–1024 | `rw` `[settlements]` | Safe — row already exists in `settlements`, so `DexieTripRepository.update()` already counts it and locks currency |

**Concurrency Assessment:** **PASS (by IndexedDB spec / design).** Every path that creates or modifies ledger rows holds a `readwrite` lock overlapping the `trips` store (plus `expenses`/`settlements`) with `DexieTripRepository.update()`. IndexedDB serializes overlapping `readwrite` transactions, closing the time-of-check/time-of-use (TOCTOU) gap that could otherwise allow a currency mismatch between a trip and a committed ledger record.

- Both `currencyCode` and `currencyExponent` changes are rejected with `RepositoryValidationError` once any expense or settlement exists (including soft-deleted rows).
- Non-currency trip edits (`name`, `description`, `startDate`, `endDate`) remain permitted after ledger history exists.
- Historical records are never automatically converted.
- Live concurrent IndexedDB stress testing was **not executed** (`fake-indexeddb`/Vitest unavailable).

---

## 3. DEF-2 Findings (`src/domain/balances/balanceEngine.ts`)

**Verdict:** **PASS** (code inspection + previously executed standalone `npx tsx` regression check 5/5 passed).

- `activeExpenseCount += 1` occurs at **line 236**, strictly *after* all validation checks:
  - soft-deleted filter (line 176), currency match (line 181), `isValidMinorAmount(totalAmountMinor)` (line 189), non-empty participants (line 196), duplicate participants (line 207), positive safe-integer share amounts (line 214), and exact share-sum equality (line 226).
- `activeSettlementCount += 1` occurs at **line 294**, strictly *after* all validation checks:
  - soft-deleted filter (line 269), currency match (line 274), self-settlement check (line 282), and `isValidMinorAmount(amountMinor)` (line 288).
- Diagnostics (`issues.push(...)`) and invariant failure flags (`shareSumMatchesExpenseTotal = false`, `settlementConservationHolds = false`, `allPassed = false`) remain preserved for invalid/mismatched records.
- `averageExpenseMinor` in `computeTripReports()` divides accepted `totalSpentMinor` by accepted `activeExpenseCount`, preventing invalid records from distorting averages.
- Valid balance calculation formula and zero-sum invariants (lines 337–419) are unchanged.

---

## 4. DEF-3 Findings (`src/data/repositories/dexieRepositories.ts`)

**Verdict:** **PASS WITH MINOR NOTES** (code verified; live IndexedDB tests blocked).

- **`DexieExpenseRepository.saveAtomic(record)` (lines 720–865):**
  - Enforces trip existence (733–736), rejects new records on archived trips (739–744), blocks cross-trip moves (745–750).
  - Preserves legitimate historical archived-friend references on existing records (769–780); rejects archived payer (782–787) and archived participants (788–795) on new records.
  - Runs `validateExpenseInput` (801–829) for currency, membership, `YYYY-MM-DD` date, description/notes, categoryId, duplicate participants, and positive safe-integer amount limits.
  - Runs `validateCustomSplitShares` (832–846) ensuring strictly positive shares summing exactly to `totalAmountMinor`.
  - Executes `expenses.put`, `expenseParticipants.where(...).delete()`, and `expenseParticipants.bulkAdd` atomically inside one `rw` transaction (860–862); any validation error throws and rolls back cleanly.
- **`DexieSettlementRepository.save(settlement)` (lines 1026–1118):**
  - Enforces trip existence (1031–1034), rejects new records on archived trips (1037–1042), blocks cross-trip moves (1043–1048).
  - Preserves historical archived-friend references on existing records (1066–1068); rejects archived sender (1070–1075) and receiver (1076–1081) on new settlements.
  - Runs `validateSettlementInput` (1084–1106) for distinct friends, membership, currency match, `YYYY-MM-DD` date, positive safe-integer amount limits, payment method, and reference/notes lengths.
  - Forces `status: 'RECORDED'` (1114) inside the atomic `rw` transaction.

**Minor non-blocking observations (out of scope for DEF-1/DEF-2/DEF-3 rollback):**
1. **Archived-trip check asymmetry:** `DexieExpenseRepository.create()` (lines 499–502) and `DexieSettlementRepository.create()` (lines 919–922) do not check `trip.archivedAt !== null`, whereas `saveAtomic()` (739–744) and `save()` (1037–1042) reject new records on archived trips.
2. **Equal-split share normalization in `saveAtomic()`:** Lines 856–859 persist caller-supplied `participants` verbatim rather than `validation.value.shares`. If a caller submits `splitMethod: 'EQUAL'` with uneven positive shares that still sum to `totalAmountMinor`, both `validateExpenseInput` and `validateCustomSplitShares` pass and the uneven shares are stored (zero-sum invariants remain intact).

---

## 5. 12-Test Execution Matrix (`tests/integration/m3m5IntegrityHardening.test.ts`)

All 12 tests are **written** in `tests/integration/m3m5IntegrityHardening.test.ts` (using `vitest` and disposable Dexie databases cleaned up in `afterEach`), are **excluded from `tsc --noEmit`** (`tsconfig.json` excludes `tests`), and are **NOT EXECUTED / BLOCKED** in this container because `vitest` and `fake-indexeddb` are not installed.

| # | Test Name | Line | Status | Key Assertion |
|---|---|---|---|---|
| 1 | `rejects changing currency on a trip with an active expense` | 66 | BLOCKED / NOT EXECUTED | `hasLedgerHistory` is `true`; changing code or exponent throws `RepositoryValidationError` |
| 2 | `rejects changing currency on a trip with only a soft-deleted expense` | 90 | BLOCKED / NOT EXECUTED | `hasLedgerHistory` is `true` after `softDelete`; currency change throws |
| 3 | `rejects changing currency on a trip with a settlement (active or soft-deleted)` | 112 | BLOCKED / NOT EXECUTED | Currency change throws for both active and soft-deleted settlements |
| 4 | `allows changing currency on an empty trip` | 134 | BLOCKED / NOT EXECUTED | `hasLedgerHistory` is `false`; updates currency to `USD` |
| 5 | `allows editing other trip fields when currency is locked` | 146 | BLOCKED / NOT EXECUTED | Name, description, and dates update while keeping `INR` |
| 6 | `invalid currency expense does not increase activeExpenseCount or distort averageExpenseMinor` | 176 | BLOCKED / NOT EXECUTED | `activeExpenseCount === 1`, `totalSpentMinor === 10000`, `averageExpenseMinor === 10000`, `allPassed === false`, `issues.length > 0` |
| 7 | `invalid settlements do not increase activeSettlementCount` | 222 | BLOCKED / NOT EXECUTED | `activeSettlementCount === 1`, `totalSettlementsMinor === 2000`, `settlementConservationHolds === false`, `issues.length >= 2` |
| 8 | `saveAtomic rejects cross-trip participants` | 260 | BLOCKED / NOT EXECUTED | Rejects `fOutsider` with `RepositoryValidationError` |
| 9 | `saveAtomic rejects currency mismatch` | 286 | BLOCKED / NOT EXECUTED | Rejects `USD` expense on `INR` trip |
| 10 | `saveAtomic rejects invalid dates and amounts exceeding approved limits` | 312 | BLOCKED / NOT EXECUTED | Rejects `2026-02-30` and `MAX_AMOUNT_MINOR + 1` |
| 11 | `save rejects archived friends for new settlements while preserving existing historical edits` | 353 | BLOCKED / NOT EXECUTED | New settlement with archived friend rejects; existing historical settlement edit resolves |
| 12 | `transaction rollback preserves prior expense and participant data after an invalid saveAtomic` | 386 | BLOCKED / NOT EXECUTED | Failed `USD` overwrite leaves `'Original Dinner'`, `'INR'`, and 2 participants intact |

*Note on prior executed evidence:* Standalone `npx tsx` regression checks (5/5 PASS) and `compile_applet` / `lint_applet` (`tsc --noEmit`) passed immediately prior to this audit, confirming DEF-2 counter logic, diagnostics, deterministic equal-split rounding, and zero-sum convergence — but they do **not** replace running the 12 IndexedDB/Vitest integration tests above.

---

## 6. Schema and Scope Confirmation

- **Dexie schema version:** `CURRENT_SCHEMA_VERSION = 2` (`src/data/database/schema.ts:15`). Only `.version(1)` (line 98) and `.version(2)` (line 100) are defined — zero new migrations.
- **M6 scope check:** No backup/restore implementation exists (no `DexieBackupRepository`, `exportAll`, `exportTrip`, or `restoreAllAtomic`).
- **Settlement editing check:** No `update()` method exists on `DexieSettlementRepository`, and no settlement editing UI was added.
- **Prior docs preserved:** M0–M5 reports, `M3_M5_INDEPENDENT_VERIFICATION_AUDIT.md`, and `M3_M5_INTEGRITY_HARDENING_REPORT.md` remain intact in `docs/reports/`.

---

## 7. Remaining Blockers

1. **Test execution blocker:** `vitest` and `fake-indexeddb` are not installed in this container, so the 12 tests in `tests/integration/m3m5IntegrityHardening.test.ts` (including real IndexedDB rollback and concurrency behavior) have not been executed.
2. **Type-check gap for tests:** `tsconfig.json` excludes `tests/`, so `tsc --noEmit` does not type-check `m3m5IntegrityHardening.test.ts`.
3. **Tooling/metadata gaps:** `eslint`, `prettier`, and `.git` metadata are not available in this container.
4. **Minor non-blocking code items (noted for awareness):** `create()` vs `save*()` archived-trip check asymmetry and `saveAtomic()` persisting caller shares verbatim for `splitMethod === 'EQUAL'`.

---

## 8. Exact Source File Paths & Relevant Functions

- `src/data/repositories/dexieRepositories.ts`
  - `DexieTripRepository.hasLedgerHistory` (112–118), `DexieTripRepository.update` (120–169)
  - `DexieExpenseRepository.create` (487–572), `update` (574–679), `softDelete` (681–699), `restore` (701–718), `saveAtomic` (720–865)
  - `DexieSettlementRepository.create` (904–985), `softDelete` (987–1005), `restore` (1007–1024), `save` (1026–1118)
- `src/domain/balances/balanceEngine.ts`
  - `calculateTripBalances` (129–440; `activeExpenseCount` at 236, `activeSettlementCount` at 294)
- `src/data/database/schema.ts`
  - `CURRENT_SCHEMA_VERSION` (15), `SmartSplitBillsDB` constructor `.version(1)` (98) and `.version(2)` (100)
- `tests/integration/m3m5IntegrityHardening.test.ts`
  - `setupFixture` (24–54), 12 test cases across lines 66–419

---

Audit complete. Awaiting owner acceptance before proceeding to M6 or executing the Vitest suite in a full dev environment.
