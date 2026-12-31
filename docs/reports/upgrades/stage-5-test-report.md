# SplitCircle — Stage 5 Test Report

| Field | Value |
| --- | --- |
| Document | `docs/reports/upgrades/stage-5-test-report.md` |
| Scope | **Stage 5 — Cash Pool & Payment Mode UI** |
| Implementation Report | `docs/reports/upgrades/stage-5-implementation-report.md` |
| Test Environment | Linux container, Vitest `v5.1.2`, `jsdom`, `fake-indexeddb`, React Testing Library |
| Physical-Device QA | **NOT PERFORMED / DEFERRED** |
| Acceptance Record | **NOT CREATED** |

---

## 1. Final Automated Verification Results

Exact outputs from the final verification commands run after all Stage 5 edits:

| Command | Tool | Exit Code | Exact Result |
| --- | --- | --- | --- |
| `bun run lint` | `tsc --noEmit` | `0` | **PASS** (0 errors) |
| `bun run typecheck:tests` | `tsc --noEmit -p tsconfig.test.json` | `0` | **PASS** (0 errors; note `tests/integration/**/*.test.tsx` omission in Section 4) |
| `bun run test` | `vitest run` (`v5.1.2`) | `0` | **PASS** — **36 passed (36)** test files, **269 passed (269)** tests, duration **61.41s** |
| `bun run build` | `vite build` (`v8.4.6`) | `0` | **PASS** — 1,745 modules transformed, built in **1.25s** |

### Production Bundle Summary (`vite build`)
- `dist/index.html` — 1.35 kB (gzip: 0.55 kB)
- `dist/assets/index-l74AuYVO.css` — 37.11 kB (gzip: 7.36 kB)
- `dist/assets/SharedTripView-BgkYG676.js` — 18.14 kB (gzip: 3.69 kB)
- `dist/assets/BalancesView-Cs3XhvYp.js` — 21.95 kB (gzip: 4.72 kB)
- `dist/assets/BackupView-DzttAGq1.js` — 29.21 kB (gzip: 6.65 kB)
- `dist/assets/ReportsView-BcKVcKAG.js` — 32.84 kB (gzip: 6.23 kB)
- `dist/assets/SettlementsView-B389q-uA.js` — 34.02 kB (gzip: 7.30 kB)
- `dist/assets/ExpensesView-2YddXc8s.js` — 100.07 kB (gzip: 20.41 kB)
- `dist/assets/index-BHzTqMKS.js` — 1,450.28 kB (gzip: 408.76 kB) *(existing Vite >500 kB chunk advisory unchanged)*

---

## 2. New Stage 5 Test Coverage (5 Files, 20 Tests)

Baseline after Stage 4 was **31 test files / 249 tests**. Stage 5 added **5 test files / 20 tests**, bringing the suite to **36 test files / 269 tests**.

| Test File | Tests | Duration | What It Verifies |
| --- | --- | --- | --- |
| `tests/unit/cashPoolLabels.test.ts` | 4/4 passed | 8 ms | Payment mode formatting, `summarizeExpenseFunding` badges (ordinary vs single-mode vs mixed), `formatFundingErrorMessage` ID/amount translation, and non-double-counting `computePaymentModeBreakdown`. |
| `tests/unit/cashPoolUi.test.tsx` | 7/7 passed | 367 ms | `CashPoolView` KPI strip, Active/Deleted tabs, soft-delete/restore `ConfirmDialog`, `CashPoolContributionForm` locked contributor/currency on edit, downward-edit balance warning (`exceeds active allocated spend`), archived-trip create/edit notice, and dirty-state tracking. |
| `tests/unit/expenseFundingForm.test.tsx` | 4/4 passed | — *(included in 36/36 run)* | Ordinary expense save with explicit `paymentMode` & `fundingAllocations: []`; D3 Option B multi-mode allocations + duplicate `(contributor, null)` rejection + `"Fill remaining"`; Clarification 1 confirmation dialog when removing existing funded allocations without inventing a payment mode; Clarification 2 locked archived historical tuple & exclusion of archived friends from new rows. |
| `tests/unit/expenseFundingDetail.test.tsx` | 4/4 passed | 368 ms | `ExpensesPanel` concise funding badges & Cash Pool shortcut; `ExpenseDetailView` `Multiple / Per allocation`, `Funding Breakdown`, archived badge, released-funds amber notice, and friendly restore error alert with `"Open Cash Pool"` button; `BalancesPanel` Cash Pool shortcut & separation note; `ReportsPanel` renamed `"Payer, Share & Settlement Summary"` heading + read-only Cash Pool & Payment Mode breakdown cards (`S5-2`). |
| `tests/integration/cashPoolUiFlow.test.tsx` | 1/1 passed | 379 ms | End-to-end Dexie v3 + coordinator + Backup v3 export/import/full-replacement restore flow: verifies balances, suggested transfers, and reports are invariant when Cash Pool contributions and D3 multi-mode allocations are added; verifies soft-delete/reallocate/restore-failure friendly error formatting; verifies Backup v3 round-trip preserves 1 contribution, 3 allocations, `paymentMode: null`, and exact KPI totals (`100000 − 80000 = 20000`); mounts `AppShell` at `#/trips/:tripId/cash-pool/new` and verifies `useUnsavedChangesGuard` discard `ConfirmDialog` (`S5-4`). |

---

## 3. Issues Found & Resolved During Verification

1. **Production UX bug (`CashPoolContributionForm.tsx`):** The archived-trip explanation banner originally rendered only when `mode === 'edit'`. Updated to render for both `create` and `edit` modes when `isArchivedTrip` is true.
2. **Test fixture & query mismatches (fixed in test files only):**
   - Aligned `Friend`, `TripFriend`, and `Category` fixtures with exact domain types in `src/domain/entities/types.ts`.
   - Updated `ConfirmDialog` queries to `role="alertdialog"` (matching `src/features/shared/ConfirmDialog.tsx:54`).
   - Scoped `"Open Cash Pool"` click in `tests/unit/expenseFundingDetail.test.tsx` to `within(screen.getByRole('alert'))` because the button appears in both the restore error banner and the `Funding Breakdown` card header.
   - Fixed three call-site/assertion mismatches in `tests/integration/cashPoolUiFlow.test.tsx`: passed `.rows` to `suggestMinimumTransfers`, matched positional signatures of `exportBackupV3(db)` and `executeFullReplacementRestore(restoredDb, restoredCoord, prepared.plan, options)`, and fixed expected `restoredAllocs` length from `4` to `3` (2 allocations on `Resort Booking` + 1 on `Car Rental`).

*(Note: `cashPoolUiFlow.test.tsx` emits non-failing React `act(...)` warnings during async `AppShell`/`TripsAndFriendsView` mount effects; all assertions pass cleanly.)*

---

## 4. Existing Regression Suite (31 Prior Files, 249 Tests)

All 31 pre-Stage-5 test files continued to pass in the same 36/36 run, including:
- `tests/integration/safeRestoreAndRecovery.test.ts` (10/10)
- `tests/integration/cashPoolRepository.test.ts` (11/11)
- `tests/integration/m3m5IntegrityHardening.test.ts` (12/12)
- `tests/integration/m3m5FinalConsistencyPatch.test.ts` (9/9)
- `tests/integration/backupExportImport.test.ts` (6/6)
- `tests/integration/ledgerCoordinator.test.ts` (7/7)
- `tests/integration/tripsAndFriends.test.ts` (5/5)
- `tests/integration/database.test.ts` (5/5)
- `tests/integration/recoveryDatabase.test.ts` (5/5)
- `tests/unit/coordinationCoverageAudit.test.ts` (3/3)
- `tests/unit/cashPoolEngine.test.ts` (12/12)
- `tests/unit/backupV2Validator.test.ts` (11/11)
- `tests/unit/backupV3Validator.test.ts` (9/9)
- `tests/unit/canonicalJson.test.ts` (8/8)
- `tests/unit/appShell.test.tsx` (6/6)
- `tests/unit/sharedTripView.test.tsx` (2/2)
- `tests/unit/cloudSharing.test.ts` (7/7)
- `tests/unit/m4BalanceEngine.test.ts` (4/4)
- `tests/unit/m5SettlementsAndReports.test.ts` (7/7)
- `tests/unit/m3MoneyAndSplits.test.ts` (8/8)
- `tests/unit/m2Validation.test.ts` (5/5)
- `tests/unit/calculatorEngine.test.ts` (27/27)
- `tests/unit/serviceWorker.test.ts` (6/6)
- `tests/unit/backupUiContracts.test.ts` (3/3)
- `tests/unit/recoveryMetadataValidation.test.ts` (5/5)
- `tests/unit/guards.test.ts` (6/6)
- Remaining 5 pre-existing unit/integration test files passed within the exact **36/36 files, 269/269 tests** total.

---

## 5. Known Test & Verification Limitations

1. **No physical-device Android/mobile QA (`F-6`):** Touch targets, virtual keyboard behavior, safe-area insets, Android hardware back button with `useUnsavedChangesGuard` / `AmountCalculatorModal`, and real IndexedDB storage/restore UX were not verified on physical hardware.
2. **`tsconfig.test.json` does not include `tests/integration/**/*.test.tsx`:** TypeScript typechecking for `tests/integration/cashPoolUiFlow.test.tsx` is not covered by `bun run typecheck:tests`; the file was validated at runtime via Vitest. `tsconfig.test.json` was intentionally left untouched.
3. **No Git diff/provenance verification (`F-5`):** `/app/applet` contains no `.git` metadata.
4. **Stage 4 deferred `F-3` untouched:** Dedicated Backup v3 OD-05 50k/store and 100k-total cap unit tests remain a deferred low-priority item.
5. **Non-blocking React `act(...)` stderr warnings** in `tests/integration/cashPoolUiFlow.test.tsx` during initial async state loads.
