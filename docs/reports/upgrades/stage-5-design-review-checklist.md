# SplitCircle — Stage 5 Design Review Checklist: Cash Pool & Payment Mode UI

| Field | Value |
| --- | --- |
| Document | `docs/reports/upgrades/stage-5-design-review-checklist.md` |
| Companion Report | `docs/reports/upgrades/stage-5-design-report.md` |
| Date | `2026-12-31` |
| Mode | **READ-ONLY DESIGN REVIEW** |
| Overall Verdict | **CONDITIONAL — OWNER DECISIONS REQUIRED** |

Status legend:
- **PASS** — Verified compatible with current source code and Stage 1–4 guarantees.
- **FAIL** — Conflict or blocking defect found (none currently unresolved).
- **OWNER DECISION REQUIRED** — Explicit owner choice needed before Stage 5 implementation begins.

---

## 1. Prior Stages & Governance Gates

| # | Requirement | Status | Evidence / Explanation |
| --- | --- | --- | --- |
| G-1 | Stage 1, 1.1, 2, and 3 formally accepted and closed | **PASS** | `stage-1-acceptance.md`, `stage-2-acceptance.md`, and `stage-3-acceptance.md` present in `docs/reports/upgrades/`. |
| G-2 | Stage 4 formal acceptance record present | **OWNER DECISION REQUIRED** | `docs/reports/upgrades/stage-4-acceptance.md` (and `stage-4-test-report.md`) are **NOT present**. Audit verdict is `CONDITIONAL PASS` (`stage-4-audit-report.md`). Owner must decide whether to close Stage 4 formally before authorizing Stage 5 (`S5-0`). |
| G-3 | Stage 4 deferred findings `F-1`–`F-6` retained intact | **PASS** | Documented in design report §7; none modified, discarded, or prematurely fixed. |
| G-4 | Design-only execution boundary respected | **PASS** | Zero source, test, schema, Backup/Recovery, Firebase, or dependency files modified; only the two requested markdown deliverables were created. |

---

## 2. Cash Pool Overview & Contributions

| # | Requirement | Status | Evidence / Explanation |
| --- | --- | --- | --- |
| CP-1 | Trip-wide total contributed, total allocated, and per-friend available balance displayed | **PASS** | Reuses `calculateTripCashPoolSummary` from `src/domain/cashPool/cashPoolEngine.ts` (strictly integer minor units, derived live). |
| CP-2 | Zero mutable cached balances introduced | **PASS** | All totals derived from active `cashPoolContributions`, active `expenses`, and active `FRIEND_POOL` `expenseFundingAllocations`. |
| CP-3 | Calculation formula explained clearly (`Available = Contributed − Allocated`) | **PASS** | Explicit formula caption included in `CashPoolView` KPI strip. |
| CP-4 | Contribution CRUD covers amount, date, payment method, optional notes, history, edit, soft-delete, restore | **PASS** | Maps directly to `DexieCashPoolRepository` (`createContribution`, `updateContribution`, `softDeleteContribution`, `restoreContribution`) already instantiated in `src/app/App.tsx:55`. |
| CP-5 | Contribution `paymentMethod` visually distinguished from expense `paymentMode` | **PASS** | Labeled `"Payment method (how money entered the pool)"` on contribution form. |
| CP-6 | Dual archive check enforced for new contributions | **PASS** | UI filters selectable friends with `evaluateTripFriendEligibility`; repo enforces identically inside `'rw'` tx. |
| CP-7 | Guarded edits/soft-deletes prevent negative derived pool balances | **PASS** | Live downward-edit preview using `calculateFriendPoolBalance(..., excludeContributionId)` + authoritative `updateContribution` / `softDeleteContribution` checks. |
| CP-8 | Contribution restore checks trip & friend existence (D2 Option A) | **PASS** | Matches `DexieCashPoolRepository.restoreContribution:1596–1635`; `ConfirmDialog` explains behavior clearly. |
| CP-9 | Soft-deleted contributions preserved in history (`Active` / `Deleted` tabs) | **PASS** | Mirrors `ExpensesPanel` and `SettlementsPanel` conventions; zero permanent delete controls. |
| CP-10 | Archived-trip contribution edit policy confirmed | **OWNER DECISION REQUIRED** | `createContribution:1408` blocks archived trips, whereas `updateContribution:1457–1537` currently permits edits on archived trips. Owner choice **`S5-3`** required. |
| CP-11 | Trip currency lock respects Cash Pool contributions (incl. soft-deleted) | **PASS** | Already implemented in `DexieTripRepository.hasLedgerHistory` / `update` (`dexieRepositories.ts:141–190`). Optional helper copy polish noted in **`S5-5`**. |

---

## 3. Expense Payment Modes & Funding Allocations

| # | Requirement | Status | Evidence / Explanation |
| --- | --- | --- | --- |
| EF-1 | Expense payment modes limited to `Cash`, `UPI`, `Credit Card`, plus `Unspecified` (`null`) | **PASS** | Matches `EXPENSE_PAYMENT_MODES` in `src/domain/cashPool/cashPoolEngine.ts:38–42`. |
| EF-2 | Default for ordinary expenses stays `Unspecified` (`null`) | **PASS** | Zero friction and zero fabricated payment modes for existing/legacy flows. |
| EF-3 | Payment mode, payer, participants, and funding source kept strictly separate | **PASS** | Distinct form sections, explicit helper text, and separate Expense Detail cards. |
| EF-4 | Funding Allocation supports `FRIEND_POOL` (contributor required, live balance shown, prevents over-allocation) | **PASS** | Uses `calculateTripCashPoolSummary(..., excludeExpenseId)` for client preview and repo `'rw'` tx validation. |
| EF-5 | Funding Allocation supports `PERSONAL` (no pool deduction, optional contributor or `null`) | **PASS** | Matches `validateExpenseFunding:627–642`. |
| EF-6 | **D3 Option B:** multiple `FRIEND_POOL` rows allowed for same contributor with different payment modes | **PASS** | Vertical card list permits multiple rows; per-contributor balance check aggregates all slices. |
| EF-7 | Duplicate `(expenseId, contributorFriendId, paymentMode)` rejected (including duplicate `null`) | **PASS** | Reuses `buildFriendPoolAllocationKey` directly for live row errors; repo remains authoritative. |
| EF-8 | When allocations exist, `Expense.paymentMode` is forced to `null` with clear explanation | **PASS** | Selector disabled with `aria-describedby` note; previous ordinary mode stashed locally if toggled back off before saving. |
| EF-9 | Exact allocation sum `=== expense.totalAmountMinor` enforced | **PASS** | Live reconciliation strip mirrors `Custom Amounts` split UI; explicit `fundingOptions` always passed on edit so `dexieRepositories.ts:814–825` never throws unexpectedly. |
| EF-10 | Historical archived allocations preserved safely during edit | **PASS** | Matches `historicalAllocationKeys` (`dexieRepositories.ts:831–888`); UI warns that changing mode on an archived friend's row is blocked. |
| EF-11 | Raw `friendId` UUIDs and minor-unit integers never shown in user alerts | **PASS** | `cashPoolLabels.ts` + client preview format via `formatMinorAmount` and `friendMap`. |
| EF-12 | Soft-deleted funded expense restore re-checks pool funds cleanly | **PASS** | `ExpenseDetailView` shows released-funds notice; insufficient-funds restore errors name the contributor and link to Cash Pool. |

---

## 4. Navigation, Unsaved-Form Protection & Existing Screens

| # | Requirement | Status | Evidence / Explanation |
| --- | --- | --- | --- |
| NV-1 | Cash Pool placement in navigation confirmed (avoid crowding 6-tab mobile bottom nav) | **OWNER DECISION REQUIRED** | Recommended: `#/trips/:tripId/cash-pool` sub-routes + `TripDetailView` summary card (Option A of **`S5-1`**). |
| NV-2 | Contribution form presentation & history integration confirmed | **OWNER DECISION REQUIRED** | Recommended: guarded sub-routes (`/new`, `/:id/edit`) matching `GuardedExpenseFormScreen` (Option A of **`S5-4`**). |
| NV-3 | Dirty forms NEVER hosted inside `useOverlayBackState` | **PASS** | Verified `src/app/navigation.ts:161–178` pops overlays without invoking dirty guards; design strictly mandates `useUnsavedChangesGuard(isDirty)` for Contribution and Expense forms. |
| NV-4 | `ExpenseForm` dirty snapshot extended for `paymentMode`, `fundingEnabled`, and `fundingRows` | **PASS** | Design explicitly extends `initialSnapshot` / `isDirty` so Stage 1 Back-navigation guard protects every new field. |
| NV-5 | `AmountCalculatorModal` overlay pop order preserved | **PASS** | First Back pops calculator via `useOverlayBackState`; second Back triggers `ExpenseForm` dirty guard. |
| NV-6 | `ExpenseDetailView` and `ExpensesPanel` never show misleading single payment mode on multi-allocation expenses | **PASS** | Detail shows `Multiple / Per allocation` + sorted Funding Breakdown card; list row shows `Cash Pool` / `Personal funding` / `Mixed funding` when allocations exist. |
| NV-7 | `BalancesView` / `balanceEngine.ts` and `settlementEngine.ts` math untouched | **PASS** | Only a 1-line separation note + optional Cash Pool shortcut link proposed. |
| NV-8 | `ReportsPanel` `"Contribution & Settlement Summary"` terminology collision & optional Cash Pool/payment-mode cards confirmed | **OWNER DECISION REQUIRED** | Verified collision at `ReportsPanel.tsx:377`. Owner choice **`S5-2`** required (rename recommended + optional read-only cards). |
| NV-9 | Minor stale UI copy & DB Status card count polish | **OWNER DECISION REQUIRED** | `TripDetailView.tsx:204–206` stale M4–M5 note and `AppShell.tsx:768–811` omitting 2 new store counts. Owner choice **`S5-5`** required. |
| NV-10 | Existing trips/expenses with zero Cash Pool contributions remain fully usable | **PASS** | Funding Allocation defaults OFF; `paymentMode` defaults `null`; extra badges/cards omitted when empty. |

---

## 5. Architecture, Safety, Accessibility & Testing

| # | Requirement | Status | Evidence / Explanation |
| --- | --- | --- | --- |
| AR-1 | Dexie stays v3 (9 stores), Backup stays v3, Recovery DB stays v1 | **PASS** | Zero schema, exporter, importer, validator, or restore-service changes proposed. |
| AR-2 | Legacy Backup v2 & Recovery v2/v3 compatibility preserved | **PASS** | All Stage 4 files untouched. |
| AR-3 | Strictly local-only (zero Firebase/Firestore/cloud sync/network additions) | **PASS** | Cash Pool and payment modes excluded from all cloud/shared-trip files. |
| AR-4 | Zero new dependencies required | **PASS** | Verified `package.json` already provides React 19, Tailwind v4, `lucide-react`, Dexie 4, Vitest, Testing Library. |
| AR-5 | Mobile touch targets (`min-h-[48px]`), `tabular-nums`, keyboard/ARIA labels, no `alert`/`open`/`localStorage` | **PASS** | Design §5.2 enforces exact SplitCircle PWA accessibility conventions. |
| AR-6 | Complete unit, component, integration & regression test plan defined | **PASS** | Design §8 specifies 5 new test suites + navigation/route updates + full regression run across all 31 existing files. |

---

## 6. Pending Owner Decisions Summary

| ID | Summary | Options |
| --- | --- | --- |
| **S5-0** | Stage 4 formal acceptance tracking (`stage-4-acceptance.md` not present) | Confirm recording Stage 4 acceptance before authorizing Stage 5 |
| **S5-1** | Cash Pool navigation placement | **A (Recommended):** `#/trips/:tripId/cash-pool` sub-routes · **B:** inline panel · **C:** 7th top-level route |
| **S5-2** | Reports terminology rename & optional Cash Pool/payment-mode cards | **A (Recommended):** rename + read-only summary cards · **B:** rename + link only |
| **S5-3** | Archived-trip contribution edit policy | **A (Recommended):** match current repo (no repo change) · **B:** add repo guard for archived trips |
| **S5-4** | Contribution form layout & dirty-guard wiring | **A (Recommended):** guarded sub-routes · **B:** inline guarded panel |
| **S5-5** | Minor existing copy / DB Status card polish | **A (Recommended):** update stale M4–M5 note, `TripForm` note, and 2 DB Status counts · **B:** leave untouched |

---

## 7. Checklist Sign-Off Status

- **PASS:** 37 items
- **FAIL:** 0 items
- **OWNER DECISION REQUIRED:** 6 items (`G-2`/`S5-0`, `NV-1`/`S5-1`, `NV-8`/`S5-2`, `CP-10`/`S5-3`, `NV-2`/`S5-4`, `NV-9`/`S5-5`)
- **Final Verdict:** **`CONDITIONAL — OWNER DECISIONS REQUIRED`**
