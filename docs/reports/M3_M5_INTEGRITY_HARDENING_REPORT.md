# Smart Split Bills — M3–M5 Financial Integrity Hardening Report

**Date:** 2026-12-24  
**Scope:** Narrowly scoped corrective milestone resolving **DEF-1**, **DEF-2**, and **DEF-3** from `docs/reports/M3_M5_INDEPENDENT_VERIFICATION_AUDIT.md`.  
**Dexie Schema Version:** `v2` (unchanged — zero migrations introduced).  
**M6 Status:** Not started (no backup/restore implementation added).  
**Git Status:** No `.git` directory is present in `/app/applet`; branch, commit hash, and push state cannot be verified from this container.

---

## 1. Findings Resolved

### DEF-1 — Trip Currency Immutability After Ledger History *(High)*
- Added optional `hasLedgerHistory?(tripId: EntityId): Promise<boolean>` to `TripRepository` (`src/data/repositories/interfaces.ts`).
- Implemented `DexieTripRepository.hasLedgerHistory(tripId)` checking **all** expenses and settlements for the trip, including soft-deleted records (`src/data/repositories/dexieRepositories.ts`).
- Updated `DexieTripRepository.update(id, input)` to execute inside a single atomic Dexie `rw` transaction across `[this.db.trips, this.db.expenses, this.db.settlements]`. Any attempt to change `currencyCode` or `currencyExponent` once ledger history exists throws `RepositoryValidationError` with field-level errors. Other edits (`name`, `description`, `startDate`, `endDate`) remain permitted, and empty trips can still change currency. Historical amounts are never auto-converted.
- Updated `TripForm.tsx`, `TripDetailView.tsx`, and `TripsAndFriendsView.tsx` to disable currency preset buttons, code input, and exponent selector with a clear inline *Locked* explanation when ledger history exists.

### DEF-2 — Active Record Counters *(Medium)*
- Updated `calculateTripBalances` (`src/domain/balances/balanceEngine.ts`) to increment `activeExpenseCount` only after currency, amount, non-empty participants, duplicate, share validity, and exact share-sum checks pass.
- Updated `activeSettlementCount` to increment only after currency, distinct sender/receiver, and amount validity checks pass.
- All invariant failure flags (`shareSumMatchesExpenseTotal`, `settlementConservationHolds`, `allPassed`) and `issues` diagnostics remain intact, while `averageExpenseMinor` and other derived metrics in `computeTripReports` are no longer distorted by invalid/mismatched records.

### DEF-3 — Consistent Validation in Repository Save Methods *(Medium)*
- Hardened `DexieExpenseRepository.saveAtomic(record)` inside an atomic `rw` transaction across `[trips, friends, tripFriends, categories, expenses, expenseParticipants]` to validate:
  - Trip existence, archived-trip guard for new records, and no cross-trip moves.
  - Payer and participant trip membership, archived-friend blocking on new expenses, and preservation of historical archived references on existing expenses.
  - Currency match (`trip.currencyCode`), valid local calendar date (`YYYY-MM-DD`), valid positive integer minor-unit amount within approved limits (`1..99_999_999_999`), valid category ID, description/notes length limits.
  - Strictly positive participant shares summing exactly to `totalAmountMinor`.
- Hardened `DexieSettlementRepository.save(settlement)` inside an atomic `rw` transaction to enforce trip existence, archived-trip guard for new records, no cross-trip moves, archived-friend blocking on new settlements (while preserving historical archived references on existing settlements), currency match, valid date, positive safe-integer limits, and `status: 'RECORDED'`.

---

## 2. Files Changed

- `src/data/repositories/interfaces.ts`
- `src/data/repositories/dexieRepositories.ts`
- `src/domain/balances/balanceEngine.ts`
- `src/features/trips/TripForm.tsx`
- `src/features/trips/TripDetailView.tsx`
- `src/features/trips/TripsAndFriendsView.tsx`
- `tests/integration/m3m5IntegrityHardening.test.ts` *(new — 12 focused regression tests covering DEF-1, DEF-2, DEF-3)*
- `docs/reports/M3_M5_INTEGRITY_HARDENING_REPORT.md` *(this report)*

---

## 3. Financial Rules Preserved

- Integer minor-unit storage and computation only; zero floating-point currency math added.
- Deterministic remainder distribution (`friendId` code-unit ascending, `ASSUMP-001`).
- Strictly positive custom shares summing exactly to expense total (`ASSUMP-002`).
- `Settlement.status` strictly `'RECORDED'` (`ASSUMP-003`).
- Soft-delete preserves history; archived friends remain visible for historical records.
- Single currency per trip; no automatic FX conversion.
- Local calendar `YYYY-MM-DD` dates with zero UTC conversion.
- No settlement editing added; no M6 backup/restore code added.

---

## 4. Tests Executed and Exact Results

| Check | Status | Exit / Result |
| --- | --- | --- |
| `compile_applet` (Vite production build) | **PASS** | `Build succeeded - the applet is compiled` |
| `lint_applet` (`tsc --noEmit`) | **PASS** | Zero TypeScript errors |
| Domain isolation grep (`src/domain`) | **PASS** | Zero UI/DB/framework imports |
| Standalone `npx tsx` invariant & DEF-2 suite | **PASS (5/5)** | Schema v2 confirmed; invalid expenses excluded from `activeExpenseCount` & `averageExpenseMinor`; invalid settlements excluded from `activeSettlementCount`; diagnostics preserved; M3 equal-split & M4/M5 zero-sum/transfer convergence verified |
| `tests/integration/m3m5IntegrityHardening.test.ts` (Vitest + IndexedDB rollback scenarios 1–12) | **BLOCKED (written, not executed)** | `vitest` and `fake-indexeddb` are not installed in this container |
| ESLint | **BLOCKED** | Not installed in this container |
| Prettier | **BLOCKED** | Not installed in this container |

---

## 5. Remaining Risks and Blocked Checks

- **Blocked automated execution:** Real IndexedDB transaction rollback tests (including DEF-1 concurrent/ledger checks and DEF-3 `saveAtomic`/`save` rollback tests) in `tests/integration/m3m5IntegrityHardening.test.ts` must be executed locally or in CI with `npx vitest run`.
- **Git provenance:** `.git` is unavailable in this container; push manually from your local clone after review.
- **Unchanged Low/deferred items from the M3–M5 audit:** `DEF-4` (settlement editing not scoped in M5), `DEF-5` (`+` vs `%20` in UPI query string and VPA regex edge cases), `DEF-6` (malformed comma grouping in `parseAmountToMinor`), `DEF-7` (minor stale copy/UI edge cases), and `DEF-8` (Vite `__dirname` / chunk size warning). None were modified to keep this remediation strictly scoped.

---

## 6. Dexie Schema Confirmation

- `CURRENT_SCHEMA_VERSION` in `src/data/database/schema.ts` remains **`2`**. Zero schema changes or migrations were introduced.

*Remediation complete. M6 has not been started. Awaiting ChatGPT's independent review and owner acceptance.*
