# M4 Financial Engine and Balances Report — Smart Split Bills

**Status:** Complete — Awaiting Independent Review & Owner Acceptance  
**Milestone:** M4 — Financial Engine and Balances (Web-First / Option B)  
**Prior Reports Preserved Unedited:** `M0_*`, `M1_*`, `M2_*`, `M3_EXPENSE_MANAGEMENT_REPORT.md`  
**Database Schema:** Unchanged (`v2`)  
**Scope Guard:** No M5 settlement recording UI, UPI handoff, suggested minimum-transfer directions, reports/charts, or M6 backup UI were implemented.

---

## 1. Implementation Summary

- **Pure Balance Engine (`src/domain/balances/balanceEngine.ts`):**
  - Zero React, DOM, Dexie, or Capacitor imports; zero floating-point monetary arithmetic; every sum/difference guarded via `assertSafeIntegerResult`.
  - Computes per-friend `totalPaidMinor`, `totalShareMinor`, `settlementsSentMinor`, `settlementsReceivedMinor`, `netBalanceMinor`, `amountToReceiveMinor`, `amountOwedMinor`, and `status` (`TO_RECEIVE` / `OWES` / `SETTLED`).
  - Uses exact sign convention: `+` **To receive**, `−` **Owes**, `0` **Settled** (`formatSignedMinorAmount`).
  - Excludes soft-deleted (`deletedAt !== null`) expenses and settlements from balances while preserving archived historical friends.
  - Verifies trip-level invariants (`shareSumMatchesExpenseTotal`, `paidSumMatchesShareSum`, `netBalanceSumIsZero`, `receivablesMatchPayables`, `settlementConservationHolds`) and surfaces explicit `issues[]` if ledger drift ever occurs.
- **Balances Dashboard UI (`src/features/balances/`):**
  - Hash routes: `#/balances`, `#/balances/trip/<tripId>`.
  - `BalancesPanel`: trip selector, reconciliation summary strip (`Total spent`, `Total to receive`, `Total owed`, `Settlements recorded`), live zero-sum badge, explicit sign legend, status filter tabs (`All` / `To receive` / `Owes` / `Settled`), friend search, expandable per-friend ledger breakdown, archived labels, and reconciliation error banner if invariants fail.
  - `BalancesView`: loads trip expenses, participants, friends (including archived/historical), and read-only settlements (so any existing settlement rows reconcile accurately before M5 recording UI).
- **Navigation Integration:**
  - Added optional `View Balances` shortcut button on `ExpensesPanel` and wired `BalancesView` into `AppShell` and `App.tsx`.

---

## 2. Files Created and Modified

**Created:**
- `src/domain/balances/balanceEngine.ts`
- `src/features/balances/BalancesPanel.tsx`
- `src/features/balances/BalancesView.tsx`
- `tests/unit/m4BalanceEngine.test.ts`
- `docs/reports/M4_FINANCIAL_ENGINE_AND_BALANCES_REPORT.md`

**Modified:**
- `src/app/routes.ts` (added `BalancesSubView` and `#/balances` / `#/balances/trip/<tripId>`)
- `src/app/App.tsx` (added read-only `loadTripSettlements` callback)
- `src/app/AppShell.tsx` (mounted `BalancesView`, updated milestone copy to M4)
- `src/features/expenses/ExpensesPanel.tsx` (added optional `onOpenBalances` shortcut)
- `src/features/expenses/ExpensesView.tsx` (wired `onOpenBalances`)

**Deleted:** None.

---

## 3. Exact Verification Results

| Check | Result | Notes |
|---|---|---|
| `compile_applet` (`vite build`) | **PASS** | Production bundle built cleanly. |
| `lint_applet` (`tsc --noEmit`) | **PASS** | 0 errors across `src/`. |
| Standalone invariant suite (`npx tsx`) | **PASS (6/6)** | Signed formatting, payer≠participants + archived + pre-trip + soft-delete exclusion, ±1 paisa corruption detection, single-participant self-expense, `MAX_AMOUNT_MINOR` (99,999,999,999) precision, and **200 randomized multi-expense/multi-settlement trips**. |
| Domain layer isolation (`grep src/domain`) | **PASS** | 0 imports from `react`, `dexie`, `@capacitor/*`, or `lucide-react`. |
| `vitest`, `eslint`, `prettier` | **BLOCKED** | Not installed in the AI Studio container (`tests/unit/m4BalanceEngine.test.ts` added for local/CI runs). |

---

## Stop Condition

**M4 is complete and ready for review. M5 has NOT been started.**
