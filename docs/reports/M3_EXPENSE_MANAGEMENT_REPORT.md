# M3 Expense Management Report — Smart Split Bills

**Status:** Complete — Awaiting Independent Review & Owner Acceptance  
**Milestone:** M3 — Expense Management (Web-First / Option B)  
**Prior Reports Preserved Unedited:** `M0_*`, `M1_*`, `M2_TRIP_AND_FRIEND_MANAGEMENT_REPORT.md`  
**Database Schema:** Unchanged (`v2`, additive-only — no schema bump required for M3)  
**Scope Guard:** No M4 balance dashboard/engine, M5 settlements/reports/UPI handoff, or M6 backup UI were implemented.

---

## 1. Implementation Summary

- **Pure Domain Logic (`src/domain/expenses/moneyAndSplits.ts`):**
  - String/BigInt-only decimal parsing (`parseAmountToMinor`) and formatting (`formatMinorAmount`, `formatMinorToInputString`) supporting exponents `0 | 2 | 3 | 4` with Indian (`INR`) and standard digit grouping. Zero floating-point monetary arithmetic.
  - Deterministic `EQUAL` split (`computeEqualSplitShares`) sorting unique `friendId` values by code-unit ascending (`ASSUMP-001`) and rejecting amounts smaller than participant count (`ASSUMP-002`).
  - Strict `CUSTOM` split validator (`validateCustomSplitShares`) rejecting duplicates, zero/negative shares, and any ±1 minor-unit mismatch with exact delta feedback (`over` / `remaining`).
  - `validateExpenseInput` enforcing independent payer/participants, currency match, strict Gregorian `YYYY-MM-DD` dates, **allowing pre-trip dates**, and valid category/trip-friend membership.
- **Atomic Persistence (`DexieExpenseRepository`):**
  - Added `listByTripWithParticipants`, `create`, `update`, `softDelete`, `restore`, and hardened `saveAtomic` inside single `db.transaction('rw', ...)` boundaries.
  - Blocks archived friends from new expenses while preserving historical archived payer/participants during edits.
  - Rejects editing soft-deleted expenses or moving expenses between trips.
- **Expense UI & Routing (`src/features/expenses/`, `src/app/`):**
  - Hash routes: `#/expenses`, `#/expenses/trip/<tripId>`, `#/expenses/<expenseId>`.
  - `ExpenseForm`: trip currency context, `inputMode="decimal"` amount with exact minor-unit preview, local `YYYY-MM-DD` date picker (`getTodayLocalDate()` default, pre-trip notice), category picker, independent payer dropdown and participant checkboxes, `Equal Split` / `Custom Amounts` switcher with live previews & delta indicator, explicit participant-removal reallocation notice on edit, optional notes.
  - `ExpenseDetailView`: exact share breakdown, archived/payer tags, pre-trip badge, Edit, soft-delete and restore with `ConfirmDialog`.
  - `ExpensesPanel`: trip selector, empty states (no trips / no friends / no expenses), Active / Deleted toggle, live search & category filters.
  - `TripDetailView`: added `Manage Expenses` shortcut directly to `#/expenses/trip/<tripId>`.

---

## 2. Files Created and Modified

**Created:**
- `src/domain/expenses/moneyAndSplits.ts`
- `src/features/expenses/ExpenseForm.tsx`
- `src/features/expenses/ExpenseDetailView.tsx`
- `src/features/expenses/ExpensesPanel.tsx`
- `src/features/expenses/ExpensesView.tsx`
- `tests/unit/m3MoneyAndSplits.test.ts`
- `docs/reports/M3_EXPENSE_MANAGEMENT_REPORT.md`

**Modified:**
- `src/domain/entities/types.ts` (added `MAX_EXPENSE_DESCRIPTION_LENGTH`, `MAX_EXPENSE_NOTES_LENGTH`)
- `src/data/repositories/interfaces.ts` (extended `ExpenseRepository` contract)
- `src/data/repositories/dexieRepositories.ts` (implemented `DexieExpenseRepository`)
- `src/app/routes.ts` (added `ExpensesSubView` and route matching)
- `src/app/App.tsx` (wired `DexieCategoryRepository` & `DexieExpenseRepository`)
- `src/app/AppShell.tsx` (mounted `ExpensesView`, updated milestone copy to M3)
- `src/features/trips/TripDetailView.tsx` (added optional `onOpenExpenses` shortcut)
- `src/features/trips/TripsAndFriendsView.tsx` (wired `onOpenExpenses`)

**Deleted:** None.

---

## 3. Exact Verification Results

| Check | Result | Notes |
|---|---|---|
| `compile_applet` (`vite build`) | **PASS** | Production bundle built cleanly. |
| `lint_applet` (`tsc --noEmit`) | **PASS** | 0 errors across `src/`. |
| Standalone pure-domain checks (`npx tsx`) | **PASS (7/7)** | Decimal parsing, formatting, deterministic equal split, total < count, custom ±1 paisa/zero/duplicate rejection, payer independence & pre-trip date, bad date & cross-trip rejection. |
| Domain layer isolation (`grep src/domain`) | **PASS** | 0 imports from `react`, `dexie`, `@capacitor/*`, or `lucide-react`. |
| `vitest`, `eslint`, `prettier` | **BLOCKED** | Not installed in the AI Studio container (`tests/unit/m3MoneyAndSplits.test.ts` added for local/CI runs). |

---

## 4. Known Limitations & Next Gate

- `vitest` / `fake-indexeddb` integration tests, ESLint, and Prettier could not be executed inside this container.
- M4 (Balance calculation engine & dashboard), M5 (Settlements, UPI handoff & reports), and M6 (Backup/restore) remain unstarted placeholders.

## Stop Condition

**M3 is complete and ready for review. M4 has NOT been started.**
