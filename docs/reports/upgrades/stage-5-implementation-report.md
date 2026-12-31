# SplitCircle — Stage 5 Implementation Report

| Field | Value |
| --- | --- |
| Document | `docs/reports/upgrades/stage-5-implementation-report.md` |
| Scope | **Stage 5 — Cash Pool & Payment Mode UI** |
| Prerequisite Gate | `docs/reports/upgrades/stage-4-acceptance.md` verified (`ACCEPTED — FORMALLY CLOSED`, owner approval `2027-01-01`) |
| Authorization | Explicitly authorized by owner (`"Authorized — proceed with Stage 5 implementation."`) |
| Design Baseline | `docs/reports/upgrades/stage-5-design-report.md` & `docs/reports/upgrades/stage-5-design-review-checklist.md` |
| Test Report | `docs/reports/upgrades/stage-5-test-report.md` |
| Acceptance Record | **NOT CREATED** (awaiting independent audit and separate owner acceptance) |
| Physical-Device QA | **NOT PERFORMED / DEFERRED** |
| Production Release / Deployment | **NOT AUTHORIZED / NOT PERFORMED** |
| Git Commit / Push / PR | **NOT AUTHORIZED / NOT PERFORMED** |

---

## 1. Approved Baseline Implemented

All six Stage 5 design decisions (**S5-0`–`S5-5**, Option A) and all three mandatory clarifications were implemented strictly as specified:

| ID | Decision / Clarification | Implementation Status |
| --- | --- | --- |
| **S5-0** | Record Stage 4 formal acceptance separately before Stage 5 implementation. | Verified `stage-4-acceptance.md` exists with **ACCEPTED — FORMALLY CLOSED** prior to any Stage 5 code edits. |
| **S5-1** | Trip-scoped Cash Pool routes under Trips (`#/trips/:tripId/cash-pool`, `/new`, `/:contributionId/edit`); keep 6 primary nav tabs. | Implemented in `src/app/routes.ts` and `src/features/trips/TripsAndFriendsView.tsx`; primary navigation tabs unchanged. |
| **S5-2** | Rename Reports heading `"Contribution & Settlement Summary"` → `"Payer, Share & Settlement Summary"` and add read-only Cash Pool / payment-mode summary cards (no double-counting). | Implemented in `src/features/reports/ReportsPanel.tsx` and wired through `src/features/reports/ReportsView.tsx`. |
| **S5-3** | Preserve current archived-trip contribution repository behavior (no repo guard change). | Zero repository edits. UI explains archived-trip behavior in both create and edit modes (`CashPoolContributionForm.tsx`, `CashPoolView.tsx`). |
| **S5-4** | Guarded contribution sub-routes using `useUnsavedChangesGuard(isDirty)` (never `useOverlayBackState` for dirty forms). | Implemented via `GuardedContributionFormScreen` in `src/features/trips/TripsAndFriendsView.tsx` with `ConfirmDialog` discard confirmation. |
| **S5-5** | Minor approved UI polish (stale M4–M5 wording in `TripDetailView.tsx`, currency-lock helper in `TripForm.tsx`, Cash Pool store counts in `AppShell.tsx`). | Implemented in all three files (`cashPoolContributions` & `expenseFundingAllocations` counts shown in Local Database Status). |
| **Clarification 1** | Removing existing funding allocations requires explicit warning + `ConfirmDialog`, passes explicit `fundingAllocations: []`, and restores ordinary `paymentMode` only if retained in the current edit session (otherwise stays `null` / Unspecified — never invents `CASH`/`UPI`/`CREDIT_CARD`). | Implemented in `src/features/expenses/ExpenseForm.tsx` via `lastOrdinaryPaymentModeRef` and `ConfirmDialog`. |
| **Clarification 2** | Archived historical allocations preserve `(expenseId, friendId, paymentMode)` tuples (`dexieRepositories.ts:831–888`); lock contributor/source/payment mode on archived historical rows with `(Archived)` explanation; disallow selecting archived friends for new rows. | Implemented in `src/features/expenses/ExpenseFundingSection.tsx`. |
| **Clarification 3** | Preserve existing archived-trip contribution repository rules (`createContribution` blocks archived trips; `updateContribution`, `softDeleteContribution`, `restoreContribution` remain subject to repo rules and balance guards); explain clearly in UI. | Implemented in `src/features/cashPool/CashPoolContributionForm.tsx` and `src/features/cashPool/CashPoolView.tsx`; zero repo changes. |

---

## 2. File Inventory

### 2.1 Created Production Files (4)

| File | Responsibility |
| --- | --- |
| `src/features/cashPool/cashPoolLabels.ts` | Pure display helpers, `summarizeExpenseFunding`, `formatFundingErrorMessage` (translates raw contributor IDs/minor units to display names & formatted amounts), and non-double-counting `computePaymentModeBreakdown`. |
| `src/features/cashPool/CashPoolContributionForm.tsx` | Add/Edit Cash Pool contribution form with dual-archive `evaluateTripFriendEligibility`, locked contributor & currency on edit, live downward-edit balance preview, archived-trip note on **both** create and edit modes, `onDirtyChange`, and error translation. |
| `src/features/cashPool/CashPoolView.tsx` | Trip-scoped Cash Pool overview: KPI strip (`Available = Contributed − Allocated`), archived-trip banner, per-friend balance breakdown, `Active` / `Deleted` history tabs, and soft-delete / restore `ConfirmDialog`. |
| `src/features/expenses/ExpenseFundingSection.tsx` | Mobile-first card list for `FRIEND_POOL` / `PERSONAL` rows, dual-archive friend filtering, locked historical archived tuples (`Historical (Archived)` badge + disabled `sourceType` / `contributorFriendId` / `paymentMode`), D3 Option B multi-mode + duplicate `(contributor, paymentMode)` detection including duplicate `null`, `"Fill remaining"` button, live contributor pool impact, and sum reconciliation bar. |

### 2.2 Modified Production Files (14)

Twelve files were in the core design list, plus **two thin container wrappers** explicitly documented as additions below:

| File | Summary of Changes |
| --- | --- |
| `src/app/routes.ts` | Added `cash_pool`, `cash_pool_create`, and `cash_pool_edit` to `TripsSubView` and hash parsing with empty/traversal rejection. |
| `src/app/App.tsx` | Passed `cashPoolRepository={defaultCashPoolRepo}` into `AppShell`. |
| `src/app/AppShell.tsx` | Added optional `cashPoolRepository` prop; forwarded to `TripsAndFriendsView`, `ExpensesView`, and `ReportsView`; added `Cash Pool contributions` and `Funding allocations` counts to Local Database Status (`S5-5`). |
| `src/features/trips/TripDetailView.tsx` | Added optional `onOpenCashPool` and `cashPoolSummary` card; replaced stale M4–M5 copy (`S5-5`). |
| `src/features/trips/TripForm.tsx` | Updated `currencyLocked` helper copy to mention Cash Pool contributions (`S5-5`). |
| `src/features/trips/TripsAndFriendsView.tsx` | Added optional `expenseRepository` and `cashPoolRepository`; loaded trip Cash Pool data; rendered `TripDetailView` summary, `CashPoolView`, and `GuardedContributionFormScreen` (`useUnsavedChangesGuard` + `ConfirmDialog`). |
| `src/features/expenses/ExpenseForm.tsx` | Added optional `initialAllocations`, `cashPoolSummary`, `allFriendsMap`, and `tripLinks`; extended `onSubmit` to `(input, fundingOptions)`; added `Payment Mode (Optional)` selector, toggleable `ExpenseFundingSection`, session-only `lastOrdinaryPaymentModeRef` restore, `ConfirmDialog` for removing existing funded allocations (Clarification 1), `validateExpenseFunding` check, explicit `fundingOptions` submit, extended dirty tracking, and preserved `AmountCalculatorModal` (`useOverlayBackState`). |
| `src/features/expenses/ExpensesView.tsx` | Added optional `cashPoolRepository`; loaded trip/detail allocations & contributions; computed `createCashPoolSummary` and `editCashPoolSummary` (excluding the edited expense); passed explicit `fundingOptions` to `create`/`update`; translated restore errors with `"View Cash Pool"` banner link. |
| `src/features/expenses/ExpensesPanel.tsx` | Added optional `allocationsByExpenseId` and `onOpenCashPool`; added `"Cash Pool"` shortcut and `summarizeExpenseFunding` row subtitle badges (never displays single `expense.paymentMode` on allocated expenses). |
| `src/features/expenses/ExpenseDetailView.tsx` | Added `Payment Mode` metadata card (`Multiple / Per allocation` when allocated), separate `Funding Breakdown` card (`sortAllocationsDeterministic`, source badge, archived badge, sum), released-funds notice on soft-deleted funded expenses, and friendly restore error banner with `"Open Cash Pool"` action. |
| `src/features/balances/BalancesPanel.tsx` | Added optional `onGoToTripCashPool` shortcut and one-line note separating Net Balances from Cash Pool. |
| `src/features/reports/ReportsPanel.tsx` | Renamed heading `"Contribution & Settlement Summary"` → `"Payer, Share & Settlement Summary"` (`S5-2`); added read-only `Cash Pool Summary` and `Payment Mode Breakdown` cards (non-double-counting). |
| `src/features/balances/BalancesView.tsx` *(additional thin wrapper)* | Forwards `onGoToTripCashPool` to `BalancesPanel` via existing `onNavigateHash`. |
| `src/features/reports/ReportsView.tsx` *(additional thin wrapper)* | Added optional `cashPoolRepository`, loaded trip contributions & allocations, computed `cashPoolSummary` and `paymentModeBreakdown`, and forwarded them to `ReportsPanel` with `onGoToTripCashPool`. |

### 2.3 Created Test Files (5)

- `tests/unit/cashPoolLabels.test.ts` (4 tests)
- `tests/unit/cashPoolUi.test.tsx` (7 tests)
- `tests/unit/expenseFundingForm.test.tsx` (4 tests)
- `tests/unit/expenseFundingDetail.test.tsx` (4 tests)
- `tests/integration/cashPoolUiFlow.test.tsx` (1 test)

---

## 3. Deviations & Additions

1. **Two additional thin container wrapper files modified:** `src/features/balances/BalancesView.tsx` and `src/features/reports/ReportsView.tsx` were modified solely to load/compute Cash Pool read-only view props and forward `onGoToTripCashPool` into `BalancesPanel` and `ReportsPanel` (`S5-2` Option A and Balances shortcut). No domain engine, repository, or schema logic was altered.
2. **UX fix discovered during Stage 5 test verification:** In `src/features/cashPool/CashPoolContributionForm.tsx`, the archived-trip amber explanation notice initially rendered only in `mode === 'edit'`. It was updated to render for both `create` and `edit` modes when `isArchivedTrip` is true, so users clearly see why saving a new contribution on an archived trip is disabled.

---

## 4. Protected Boundaries Verified Untouched

The following modules, schemas, configs, and prior reports were **not modified**:

- Database & recovery schemas: `src/data/database/schema.ts`, `src/data/database/recoverySchema.ts`
- Domain engines: `src/domain/cashPool/cashPoolEngine.ts`, `src/domain/expenses/moneyAndSplits.ts`, `src/domain/expenses/calculatorEngine.ts`, `src/domain/balances/balanceEngine.ts`, `src/domain/settlements/settlementEngine.ts`, `src/domain/reports/tripReports.ts`
- Backup & recovery: `src/data/backup/*`, `src/domain/backup/*`, `src/features/backup/*`
- Coordination & shell safety: `src/data/coordination/ledgerCoordinator.ts`, `src/app/navigation.ts`, `src/app/swUpdateSafety.ts`
- Cloud / Firebase / shared trips: `src/data/firebase/*`, `src/data/cloud/*`, `src/features/cloud/*`
- Dependencies & deploy config: `package.json`, `bun.lock`, `vercel.json`, `tsconfig.test.json`
- Historical upgrade reports: all Stage 1, 1.1, 2, 3, and 4 reports (including `stage-4-acceptance.md` and `stage-4-audit-report.md`)

All UI additions follow existing project conventions: `min-h-[48px]` touch targets, `font-mono tabular-nums`, proper ARIA labels/`role="alert"`/`role="alertdialog"`/`aria-live="polite"`, and zero `window.alert`, `window.confirm`, `window.open`, or `localStorage` usage.

---

## 5. Retained Stage 4 Deferred Findings (`F-1`–`F-6`)

Per `docs/reports/upgrades/stage-4-acceptance.md`, all six Stage 4 audit findings remain explicitly retained and unmodified:

| Finding | Status After Stage 5 |
| --- | --- |
| **F-1** (stale `restoreService` JSDoc) | Retained deferred — untouched. |
| **F-2** (stale `backupV2Types` comments & legacy exports) | Retained deferred — untouched. |
| **F-3** (explicit Backup v3 OD-05 50k/100k cap tests) | Retained low-priority backlog item — untouched. |
| **F-4** (informational Phase 3 double-hash note) | Retained informational — untouched. |
| **F-5** (no `.git` metadata in `/app/applet`) | Still active — Git provenance/diff verification remains unavailable in this workspace. |
| **F-6** (physical-device Android PWA/browser QA) | Still active — deferred to release readiness; Stage 5 automated tests do not substitute for physical-device QA. |

---

## 6. Verification Summary

Exact command results are recorded in `docs/reports/upgrades/stage-5-test-report.md`:

- `bun run lint` (`tsc --noEmit`): **PASS** (0 errors)
- `bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`): **PASS** (0 errors)
- `bun run test` (Vitest): **36/36 test files passed, 269/269 tests passed** (61.41s)
- `bun run build` (`vite build`): **PASS** (1,745 modules, built in 1.25s)

---

## 7. Known Limitations

1. **No `.git` metadata in `/app/applet`:** Independent Git diff/commit provenance verification cannot be performed inside this workspace (`F-5`).
2. **Automated jsdom / `fake-indexeddb` only:** Physical-device Android/mobile browser & PWA testing has **not** been performed (`F-6`).
3. **`tsconfig.test.json` glob coverage:** `tsconfig.test.json` includes `tests/integration/**/*.test.ts` but omits `tests/integration/**/*.test.tsx`. As a result, `tests/integration/cashPoolUiFlow.test.tsx` was verified by Vitest runtime execution rather than `tsc --noEmit -p tsconfig.test.json`. Left unchanged to avoid out-of-scope config edits.
4. **No acceptance / release:** This report does not constitute Stage 5 acceptance, release readiness sign-off, or deployment authorization.
