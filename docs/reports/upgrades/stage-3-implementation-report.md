# SplitCircle — Stage 3 Implementation Report

**Stage:** Stage 3 — Dexie v3 & Cash Pool Domain Engine (Revision 3.1)  
**Date:** 2026-12-30  
**Status:** **IMPLEMENTED — AWAITING OWNER ACCEPTANCE**  
**Design Baseline:** `docs/reports/upgrades/stage-3-design-report.md`  
**Owner Decisions Record:** `docs/reports/upgrades/stage-3-owner-decisions.md`  
**Git Commit / Push / PR:** NOT AUTHORIZED / NOT PERFORMED  
**Vercel Deployment:** NOT AUTHORIZED / NOT PERFORMED (**blocked until Stage 4 completes**)

---

## 1. Summary

Stage 3 implements the Dexie v3 schema upgrade (9 object stores), pure integer Cash Pool domain engine, repository persistence with full `ssb-ledger-mutation` Web Lock coordination (22 coordinated mutation operations), and comprehensive unit/integration test coverage — with **zero UI changes**, **zero new dependencies**, and **strict adherence to Owner Decisions D1–D4**.

Stage 3 is **NOT** formally closed and **Stage 4 / Stage 5 have NOT been started**.

---

## 2. Binding Owner Decisions Applied

| Decision | Option | Implementation |
|---|---|---|
| D1 — Backup/Recovery boundary | **Option C** | All Backup v2 and Recovery DB v1 production files remain 100% untouched. No compatibility shims, no stripping `paymentMode`. Expected interim compatibility failures are documented individually in `stage-3-test-report.md`. Deferred to Stage 4. |
| D2 — Contribution correction | **Option A** | Implemented soft-delete (`deletedAt`) and guarded in-place updates (`updateContribution`) with zero reversal-entry store. Rejects updates/deletes that would push derived `availableMinor < 0`. `restoreContribution` validates trip and friend existence. Never mutates existing expenses or allocations. |
| D3 — Duplicate `FRIEND_POOL` allocations | **Option B** | Allows multiple `FRIEND_POOL` allocation rows for the same contributor on one expense when `paymentMode` values differ (`'CASH'`, `'UPI'`, `'CREDIT_CARD'`, or `null`). Rejects duplicate `(expenseId, contributorFriendId, paymentMode)` tuples (`null` treated as its own distinct mode key `'__NULL__'`). Validates inside the `'rw'` transaction boundary. Aggregates all slices for one contributor against `availablePoolByFriendId`. |
| D4 — Cloud mapper TypeScript exception | **Option A** | Applied **exact 1-line edit** (`paymentMode: null,`) inside `reconstructSharedLedger` in `src/data/cloud/cloudMappers.ts`. Zero other changes to any cloud/Firebase/DTO/rule/auth/sync/env file. |

---

## 3. Files Created

| File | Purpose |
|---|---|
| `src/domain/cashPool/cashPoolEngine.ts` | Pure integer Cash Pool domain engine (zero React/DOM/Dexie/network imports, `assertSafeIntegerResult`, dual archive check, D3 Option B canonical dedupe key, non-contradiction rule, exact sum invariant, deterministic sorting, derived balances only). |
| `tests/unit/cashPoolEngine.test.ts` | 12 unit tests covering purity, enum guards, dual archive matrix, contribution validation, D3 Option B multi-mode rules, non-contradiction, exact sum, `PERSONAL` rules, derived balances, safe-integer overflow, and deterministic sorting. |
| `tests/integration/cashPoolRepository.test.ts` | 11 integration tests covering v2→v3 and v1→v2→v3 migrations, null-key IndexedDB safety, idempotency, Goa Lunch ₹1,200 multi-contributor + D3 Option B multi-mode with unchanged balance/settlement math, overspend & exact exhaustion, concurrent Web Lock serialization, D2 Option A guards, `expense.update` modes + historical archived preservation, dual archive enforcement, trip currency lock on soft-deleted contribution, `saveAtomic`, and restore validation. |
| `docs/reports/upgrades/stage-3-owner-decisions.md` | Authoritative record of Owner Decisions D1–D4. |
| `docs/reports/upgrades/stage-3-implementation-report.md` | This report. |
| `docs/reports/upgrades/stage-3-test-report.md` | Full verification results and D1 Option C boundary analysis. |

---

## 4. Production Files Modified

| File | Change Summary |
|---|---|
| `src/domain/entities/types.ts` | Added `ExpensePaymentMode`, `FundingSourceType`, `CashPoolContribution`, `ExpenseFundingAllocation`, and required `readonly paymentMode: ExpensePaymentMode \| null` on `Expense`. Left `Settlement.paymentMethod` untouched. |
| `src/data/database/schema.ts` | Bumped `CURRENT_SCHEMA_VERSION = 3`, appended `version: 3` to `SCHEMA_MIGRATIONS`, froze `V1_STORES` and `V2_STORES`, added `V3_STORES` with `cashPoolContributions` and `expenseFundingAllocations` (zero nullable compound indexes), added table properties, and added `.version(3).stores(V3_STORES).upgrade(...)` setting `expense.paymentMode = null` when `undefined`. |
| `src/data/repositories/interfaces.ts` | Added `ExpenseFundingOptions`, `CashPoolRepository`, optional funding parameters on `ExpenseRepository` (`create`, `update`, `saveAtomic`), and expanded `DatabaseTableCounts` to 9 stores. |
| `src/data/repositories/dexieRepositories.ts` | Added `DexieCashPoolRepository` (4 coordinated mutations: `cashPool.createContribution`, `cashPool.updateContribution`, `cashPool.softDeleteContribution`, `cashPool.restoreContribution` plus read queries). Expanded `DexieTripRepository` (`hasLedgerHistory`, `update`) for `cashPoolContributions` currency lock. Expanded `DexieExpenseRepository` (`create`, `update`, `softDelete`, `restore`, `saveAtomic`) to coordinate with `cashPoolContributions` and `expenseFundingAllocations`, enforce D3 Option B, non-contradiction, dual archive eligibility, historical slice preservation, and restore revalidation. Updated `DexieDatabaseHealthRepository.getHealthSnapshot` to count all 9 stores. |
| `src/data/cloud/cloudMappers.ts` | **Exact 1-line D4 Option A exception:** added `paymentMode: null,` inside `reconstructSharedLedger`. |
| `src/app/App.tsx` | Instantiated `defaultCashPoolRepo = new DexieCashPoolRepository(defaultDb, defaultCoordinator)` (no UI changes). |

---

## 5. Test Files Modified (Stage 3 Fixtures & Audits)

- `tests/integration/database.test.ts` — Updated to Dexie v3 (9 stores), v1→v3 migration verifying `paymentMode: null`, and bumped simulated failing migration rollback test to v3→v4.
- `tests/unit/coordinationCoverageAudit.test.ts` — Updated from 18 to 22 coordinated mutations, 7 to 9 stores, v2 to v3, added negative mutation fixtures for new stores, and kept all `restoreService.ts` assertions intact.
- `tests/integration/m3m5FinalConsistencyPatch.test.ts` — Added `paymentMode: null` to 5 `Expense` literals.
- `tests/integration/m3m5IntegrityHardening.test.ts` — Added `paymentMode: null` to 4 `Expense` literals.
- `tests/unit/m4BalanceEngine.test.ts` — Added `paymentMode: null` to 4 `Expense` literals.
- `tests/unit/m5SettlementsAndReports.test.ts` — Added `paymentMode: null` to 4 `Expense` literals.
- `tests/unit/cloudSharing.test.ts` — Added `paymentMode: null` to 2 `Expense` literals.
- `tests/unit/sharedTripView.test.tsx` — Added `paymentMode: null` to 1 `Expense` literal.
- `tests/unit/amountCalculatorModal.test.tsx` — Added `paymentMode: null` to 1 `Expense` literal.
- `tests/unit/navigationAndBack.test.tsx` — Added `paymentMode: null` to 1 `Expense` literal and expanded `DatabaseTableCounts` to 9 stores (`schemaVersion: 3`).
- `tests/unit/appShell.test.tsx` — Expanded `DatabaseTableCounts` to 9 stores and updated expected version badge assertions from `'v2'` to `'v3'`.
- `tests/unit/backupUiContracts.test.ts` — Expanded `getCurrentCounts` stub to 9 stores.
- `tests/unit/routeErrorBoundary.test.tsx` — Expanded `DatabaseTableCounts` to 9 stores (`schemaVersion: 3`).
- `tests/unit/swUpdateSafety.test.tsx` — Expanded `DatabaseTableCounts` to 9 stores (`schemaVersion: 3`).
- `tests/integration/backupExportImport.test.ts` — Added `paymentMode: null` to 3 Dexie v3 `bulkAdd` `Expense` literals so TypeScript compiles; Backup v2 runtime files remain untouched.
- `tests/integration/safeRestoreAndRecovery.test.ts` — Added `paymentMode: null` to 2 Dexie v3 `bulkAdd` `Expense` literals; raw v2 snapshot fixtures at lines 728–759 remain untouched.

---

## 6. Protected & Untouched Boundaries Confirmed

Unmodified throughout Stage 3:
- Core accounting/split engines: `src/domain/expenses/moneyAndSplits.ts`, `src/domain/balances/balanceEngine.ts`, `src/domain/settlements/settlementEngine.ts`.
- Backup v2 & Recovery DB v1 (per D1 Option C): `src/domain/backup/backupV2Types.ts`, `src/domain/backup/backupV2Validator.ts`, `src/domain/backup/canonicalJson.ts`, `src/domain/backup/recoveryTypes.ts`, `src/data/database/recoverySchema.ts`, `src/data/backup/backupExporter.ts`, `src/data/backup/backupImporter.ts`, `src/data/backup/checksum.ts`, `src/data/backup/restoreService.ts`, `src/features/backup/BackupView.tsx`, and raw v2 fixtures in `tests/unit/backupV2Validator.test.ts` and `tests/integration/safeRestoreAndRecovery.test.ts:728-759`.
- Firebase/cloud files (beyond the single D4 line in `cloudMappers.ts`): `src/data/firebase/*`, `src/data/cloud/cloudSyncSchema.ts`, `src/data/cloud/cloudTripService.ts`, `src/data/cloud/shareToken.ts`, `src/features/cloud/*`, `firebase-applet-config.json`, `firestore.rules`, `.env.example`.
- Stage 1 / Stage 1.1 navigation and Stage 2 calculator files.
- UI components, `package.json`, `bun.lock`, `vercel.json`.

---

## 7. Known Limitations & Release Blocker

1. **Interim Backup v2 / Recovery DB v1 Incompatibility (D1 Option C — Release Blocker):**
   - Dexie v3 live `Expense` records carry `paymentMode: ExpensePaymentMode | null` (14 keys).
   - Untouched Backup v2 (`EXPENSE_KEYS`, 13 keys) strictly rejects exported v3 expenses with `UNKNOWN_FIELD: $.data.expenses[*].paymentMode`, and `src/domain/backup/backupV2Validator.ts:616` lacks `paymentMode` against the updated `Expense` type.
   - Backup v2 does not yet export/restore `cashPoolContributions` or `expenseFundingAllocations`.
   - **Production release / deployment is BLOCKED until Stage 4 resolves Backup & Recovery compatibility.**
2. **No Git Metadata in Workspace:** `/app/applet` contains no `.git` directory, so Git branch/diff verification is unavailable and not fabricated.
3. **No Cash Pool UI:** UI workflows are intentionally deferred to Stage 5.
