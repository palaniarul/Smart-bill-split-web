# SplitCircle — Stage 5 Design Report: Cash Pool & Payment Mode UI

| Field | Value |
| --- | --- |
| Document | `docs/reports/upgrades/stage-5-design-report.md` |
| Stage | **Stage 5 — Cash Pool & Payment Mode UI** |
| Date | `2026-12-31` |
| Status | **DESIGN REVIEW ONLY — IMPLEMENTATION NOT AUTHORIZED** |
| Prior Stages | Stage 1, 1.1, 2, 3 (**ACCEPTED & CLOSED**); Stage 4 (**IMPLEMENTED & AUDITED — `CONDITIONAL PASS`; `stage-4-acceptance.md` NOT PRESENT**) |
| Git Metadata | Unavailable (`/app/applet` has no `.git` directory) |
| Dependencies Added | None (zero new npm packages proposed) |

---

## 1. Scope and Objectives

Stage 5 introduces the local-first, user-facing UI for the **Cash Pool** and **Expense Payment Mode** capabilities built in Stage 3 (Dexie v3 & `cashPoolEngine.ts`) and made backup/recovery-compatible in Stage 4 (Backup v3 & Recovery DB v1).

**Core objectives:**
1. Let managers view trip-wide and per-friend derived Cash Pool balances (`Contributed`, `Allocated`, `Available`).
2. Let managers create, view (active & soft-deleted), edit, soft-delete, and restore Cash Pool contributions using the existing guarded repository operations.
3. Let managers record optional `Expense.paymentMode` (`Cash`, `UPI`, `Credit Card`, or `Unspecified`) on ordinary expenses while keeping payment mode strictly distinct from payer, participants, and funding source.
4. Let managers allocate an expense across one or more `FRIEND_POOL` and/or `PERSONAL` funding rows (supporting Stage 3 **D3 Option B** multi-mode rows for the same contributor) while enforcing `Expense.paymentMode = null` whenever allocations exist.
5. Clearly surface payment modes and funding breakdowns on expense lists and expense detail views without misleading information for multi-allocation expenses.
6. Clarify terminology in Balances and Reports without changing `balanceEngine.ts`, `settlementEngine.ts`, or `tripReports.ts` accounting math.
7. Preserve all Stage 1/1.1 Back-navigation and unsaved-form protections, Stage 2 calculator behavior, Stage 3 domain/Dexie v3 invariants, and Stage 4 Backup v3 / Recovery DB v1 guarantees.

**Explicitly read-only:** This document proposes design only. Zero source files, tests, schemas, backup/recovery code, Firebase files, or dependencies were modified during this review.

---

## 2. Prior-Stage Documentation & Existing Architecture Findings

### 2.1 Documentation Status Check
Inspected `docs/reports/upgrades/` (25 files present):
- **Stage 1 / 1.1 / 2 / 3:** All design, implementation, test, audit, and acceptance records are present (`stage-3-acceptance.md` confirms Stage 3 Rev 3.1 is **ACCEPTED — CLOSED** under D1 Option C, D2 Option A, D3 Option B, D4 Option A).
- **Stage 4:** Present files are `stage-4-design-report.md`, `stage-4-design-review-checklist.md`, `stage-4-implementation-report.md`, and `stage-4-audit-report.md` (verdict: **CONDITIONAL PASS**, 0 Critical/High/Medium, 4 Low/Info `F-1`–`F-4`, 2 limitations `F-5`–`F-6`).
- **Missing artifact noted:** **`docs/reports/upgrades/stage-4-acceptance.md` is NOT present** (nor is `stage-4-test-report.md`). Per review instructions, it was **not** created or recreated. Formal Stage 4 closure should be recorded before or alongside authorizing Stage 5 implementation.

### 2.2 Live Source Code Findings (Authoritative)
All findings below were verified directly from the current source files:

1. **Dexie v3 Schema (`src/data/database/schema.ts`):**
   - `CURRENT_SCHEMA_VERSION = 3`, 9 stores.
   - `cashPoolContributions`: `id, tripId, friendId, contributionDate, [tripId+friendId], [tripId+contributionDate]` (zero nullable compound indexes).
   - `expenseFundingAllocations`: `id, expenseId, tripId, sourceType, [tripId+sourceType], [expenseId+sourceType]` (zero nullable compound indexes).
   - `Expense.paymentMode` is explicitly initialized to `null` in the v3 upgrade hook.

2. **Pure Domain Engine (`src/domain/cashPool/cashPoolEngine.ts`):**
   - Exports `EXPENSE_PAYMENT_MODES` (`['CASH', 'UPI', 'CREDIT_CARD']`), `FUNDING_SOURCE_TYPES` (`['FRIEND_POOL', 'PERSONAL']`), `isValidExpensePaymentMode`, `isValidFundingSourceType`, `evaluateTripFriendEligibility`, `buildFriendPoolAllocationKey`, `sortContributionsDeterministic`, `sortAllocationsDeterministic`, `validateContributionInput`, `validateContributionUpdateInput`, `calculateTripCashPoolSummary`, `calculateFriendPoolBalance`, and `validateExpenseFunding`.
   - Dual archive check requires both `Friend.archivedAt === null` and `TripFriend.archivedAt === null` for new funding.
   - All balances are strictly derived from active ledger records using safe-integer math. Zero mutable cached balances.

3. **Repository Layer & Composition Root (`src/data/repositories/dexieRepositories.ts`, `src/app/App.tsx`):**
   - `defaultCashPoolRepo = new DexieCashPoolRepository(defaultDb, defaultCoordinator)` is **already instantiated** in `src/app/App.tsx:55` (currently silenced with `void defaultCashPoolRepo;` on line 57).
   - All 4 Cash Pool mutations (`cashPool.createContribution`, `cashPool.updateContribution`, `cashPool.softDeleteContribution`, `cashPool.restoreContribution`) and all Expense mutations are wrapped in `ssb-ledger-mutation` Web Lock coordination (22 total coordinated operations verified by `tests/unit/coordinationCoverageAudit.test.ts`).
   - `DexieTripRepository.hasLedgerHistory` and `update` (`lines 141–190`) **already** lock trip currency when any Cash Pool contribution exists (including soft-deleted records).

4. **Important Subtle Backend Behaviors Relevant to Stage 5 UI:**
   - **`DexieExpenseRepository.update` omitted `fundingOptions` (`lines 814–825`):** When `fundingOptions` is `undefined`, existing allocations are preserved *only if* `totalAmountMinor` equals the existing allocation sum; otherwise it throws `RepositoryValidationError`. **Design rule:** `ExpenseForm` must always pass explicit `fundingOptions` when saving edits of a funded expense (and whenever payment mode/allocations are edited).
   - **`DexieExpenseRepository.update` historical allocation preservation (`lines 831–888`):** `historicalAllocationKeys` allows keeping an existing `(expenseId, friendId, paymentMode)` tuple even if the friend or `TripFriend` link is later archived. **However, changing that archived contributor's `paymentMode`** changes the tuple key and fails `evaluateTripFriendEligibility`. **Design rule:** Clearly warn on archived historical rows that changing the payment mode or adding a new row for an archived friend is blocked.
   - **Raw IDs & minor units in domain/repository error messages:** `cashPoolEngine.ts:668` and `DexieExpenseRepository.restore:1036` emit messages containing raw `friendId` UUIDs and raw integer minor units (e.g., `available: 1000, required: 1200`). **Design rule:** UI must run pre-submit validation using friend display names and `formatMinorAmount(...)`, and map caught `RepositoryValidationError` messages to human-readable text when possible.
   - **Archived-trip edit asymmetry in `DexieCashPoolRepository`:** `createContribution` (`line 1408`) rejects archived trips, whereas `updateContribution` (`lines 1457–1537`) only checks trip existence and does **not** reject archived trips. Flagged as **Owner Decision S5-3**.
   - **`restoreContribution` (`lines 1596–1635`):** Checks trip and friend existence only; does **not** reject archived trip/friend or missing `TripFriend` link (matching Stage 3 D2 Option A). UI copy must state this clearly.
   - **`softDeleteContribution` (`lines 1539–1594`):** Throws `RepositoryValidationError` with empty `fieldErrors` when deletion would push derived `availableMinor < 0`. UI must display the banner error cleanly inside the confirm flow / Cash Pool view.
   - **`ExpensesView.tsx` currently passes zero `fundingOptions`:** Both `handleCreateExpense` (`line 234`) and `handleUpdateExpense` (`line 240`) omit `fundingOptions`, and `ExpenseDetailView` does not load or render `ExpenseFundingAllocation[]`.

5. **Navigation & Unsaved-Form Protection (`src/app/routes.ts`, `src/app/navigation.ts`, `src/app/AppShell.tsx`):**
   - Mobile bottom navigation already contains **6 primary tabs**: `Trips`, `Expenses`, `Balances`, `Settle`, `Reports`, `Backup`. Adding a 7th primary tab would severely crowd narrow Android screens.
   - **CRITICAL history-guard finding (`src/app/navigation.ts:161–178`):** `handleGlobalPopState` deliberately bypasses dirty guards when popping a `useOverlayBackState` overlay! Therefore:
     - Read-only / ephemeral modals (e.g., `AmountCalculatorModal`) SHOULD use `useOverlayBackState`.
     - **Forms with unsaved data** (like `CashPoolContributionForm` and `ExpenseForm`) MUST use `useUnsavedChangesGuard(isDirty)` on a guarded route/sub-view (like `GuardedExpenseFormScreen`), **NOT** `useOverlayBackState`, otherwise pressing Android Back silently discards typed edits.
   - Existing `TripDetailView.tsx` (`TripForm` / `FriendForm`) does not currently wrap inline forms in `useUnsavedChangesGuard` — documented as a pre-existing observation (not widened into Stage 5 unless authorized).

6. **Terminology Collision & Stale Copy Found:**
   - `src/features/reports/ReportsPanel.tsx:377`: Existing M5 table heading reads **"Contribution & Settlement Summary"** to describe *Paid vs Share vs Settlements*. This directly collides with **Cash Pool Contributions**. Flagged for rename under **Owner Decision S5-2**.
   - `src/features/trips/TripDetailView.tsx:204–206`: Stale note reads `"Balances, settlements, and reports arrive in milestones M4–M5."` Flagged under **Owner Decision S5-5**.
   - `src/app/AppShell.tsx:768–811`: Local Database Status card omits `cashPoolContributions` and `expenseFundingAllocations` counts (while `BackupView.tsx` already shows all 9 stores). Flagged under **Owner Decision S5-5**.
   - `src/features/backup/BackupView.tsx`: Already upgraded in Stage 4 to Backup Format v3, 9 stores (`Cash Pool contributions` and `Funding allocations`), legacy v2 normalization notice, and `deletedContributionCount`.

7. **Cloud & Protected Boundaries:**
   - Zero `cashPool` / `paymentMode` / `fundingAllocation` references exist anywhere in `src/features/` or `src/app/` except `BackupView.tsx:40` (`STORE_LABELS`).
   - `src/data/cloud/cloudMappers.ts:332` (`paymentMode: null,`) remains the sole Stage 3 D4 Option A line.
   - Existing core engines (`moneyAndSplits.ts`, `balanceEngine.ts`, `settlementEngine.ts`, `tripReports.ts`) remain completely untouched.

---

## 3. Proposed UI Flows & Design Decisions (1–10)

### Decision 1 — Cash Pool Overview Placement in Navigation
**Recommended:** **Do NOT add a 7th top-level route.** Keep `APP_ROUTES` at 6 primary tabs. Add Cash Pool as a trip-scoped sub-view under `trips`:
- `#/trips/:tripId/cash-pool` — Cash Pool overview, derived per-friend balances, Active/Deleted contribution history.
- `#/trips/:tripId/cash-pool/new` — Guarded Add Contribution form (reuses `GuardedExpenseFormScreen` pattern).
- `#/trips/:tripId/cash-pool/:contributionId/edit` — Guarded Edit Contribution form (same pattern).
- On `TripDetailView` (`#/trips/:tripId`), add a compact **Cash Pool Summary** card showing: Total Contributed, Total Allocated, Total Available, active contributor count, and a `"Manage Cash Pool"` button (or `"Set Up Cash Pool"` when empty).
- On `ExpensesPanel` (`#/expenses/trip/:tripId`), add one compact secondary `"Cash Pool"` button next to `"View Balances"` so managers can inspect pool funds while managing expenses.

*(Alternative options evaluated in **Owner Decision S5-1**: inline collapsible section on `TripDetailView` or a 7th top-level route.)*

### Decision 2 — Adding & Managing Contributions
Inside `#/trips/:tripId/cash-pool` (`CashPoolView` / `CashPoolPanel`):
- **Trip Pool KPI strip** (derived via `calculateTripCashPoolSummary`, zero cached totals):
  - **Total Contributed** (`sum` of active contributions matching trip currency)
  - **Total Allocated** (`sum` of active `FRIEND_POOL` allocations on **active** expenses)
  - **Total Available** (`Total Contributed − Total Allocated`)
  - Explicit formula helper line: `"Available = Active contributions − Active expense allocations (derived live from ledger; separate from split balances)."`
- **Per-Friend Pool Balance list/table:**
  - Displays Friend Name (`Archived` badge if applicable), `Contributed`, `Allocated`, `Available`.
  - Sorted deterministically via `cashPoolEngine` order (or alphabetical display name matching `TripDetailView` — display name sort recommended for scanability while keeping engine order pure).
  - Shows a clear empty state when no contributions exist, explaining that Cash Pool is optional.
- **Contribution History (`Active (N)` | `Deleted (N)` tabs, matching `ExpensesPanel`):**
  - Each row shows: Contributor Name, Amount (mono `tabular-nums`), Date (`YYYY-MM-DD`), Payment Method badge (`Cash` / `UPI` / `Credit Card` / `Unspecified`), optional Notes, and `Edit` / `Delete` actions (or `Restore` on `Deleted` tab).
  - Sorted newest-first via `sortContributionsDeterministic`.
- **Add / Edit Contribution Form (`CashPoolContributionForm`):**
  - Fields:
    - **Contributor** (select — create mode filters to dual-eligible active friends via `evaluateTripFriendEligibility`; edit mode renders read-only because `CashPoolContributionUpdateInput` locks `friendId` and `currencyCode`).
    - **Amount (`trip.currencyCode`)** (decimal input parsed via `parseAmountToMinor` — optional calculator reuse is NOT required in Stage 5, keeping scope minimal).
    - **Contribution Date** (`type="date"`, defaults to `getTodayLocalDate()`).
    - **Payment Method (How money entered the pool)** — segmented control or select: `Unspecified`, `Cash`, `UPI`, `Credit Card`. Clearly labeled as *deposit method*, distinct from expense payment mode.
    - **Notes (optional)** — max 500 chars (`MAX_EXPENSE_NOTES_LENGTH`).
  - **Guarded edits & soft deletes:**
    - When editing an existing contribution downward, show live preview: `"Current available: ₹X → After edit: ₹Y"`. Disable save? **Prefer showing inline error + allowing submit feedback** (consistent with `ExpenseForm`) and relying on authoritative `updateContribution` inside `'rw'` tx.
    - `Delete` opens `ConfirmDialog` (`tone="warning"`) explaining soft deletion preserves history and cannot push any contributor's available pool balance below zero. If `softDeleteContribution` throws `RepositoryValidationError`, show formatted error alert and keep the contribution active.
    - `Restore` opens `ConfirmDialog` (`tone="brand"`) noting that trip and friend existence are verified, and that restoring increases the friend's derived available balance.

### Decision 3 — Selecting Payment Mode in Add/Edit Expense
Inside `ExpenseForm`:
- Add a clean `"Payment Mode (Optional)"` control alongside Category/Date:
  - Options: `Unspecified` (`null`), `Cash` (`'CASH'`), `UPI` (`'UPI'`), `Credit Card` (`'CREDIT_CARD'`).
  - Helper text: `"How this expense was paid. Separate from who paid or how it splits."`
  - Default on Create: `Unspecified` (`null`) — zero friction for existing workflows and no fabricated assumptions.
- **When Funding Allocation is enabled (≥ 1 row):**
  - Automatically set internal `expensePaymentMode = null`.
  - Disable the expense-level Payment Mode selector and display a clear inline note:
    `"Set to Unspecified automatically because funding allocations are enabled. Record the payment mode on each funding row below."`
  - Preserve the user's previous ordinary selection in a local ref (`lastOrdinaryPaymentModeRef`) so if they toggle Funding Allocation back OFF before saving, their previous selection is restored cleanly!

### Decision 4 — Enabling & Displaying Funding Allocations in ExpenseForm
- Place a collapsible/toggleable **"Funding Allocation (Optional)"** card directly below the Split Between section (above Notes):
  - **Default state on Create:** OFF (ordinary expense, `fundingAllocations: []`).
  - **Default state on Edit:**
    - If existing `allocations.length > 0`: **ON**, pre-populated with exact saved allocation rows from `cashPoolRepository.listAllocationsByExpense(expense.id)`.
    - If existing `allocations.length === 0`: **OFF**.
  - **Explicit mental-model banner when ON:**
    `"Funding allocations track whose money funded this bill (Cash Pool vs Personal) and each slice's payment mode. They do NOT change who owes whom in Balances or Settlements."`
  - **Switching ON convenience:** Seed the first row with `sourceType: 'PERSONAL'`, `contributorFriendId: payerFriendId || null`, `paymentMode: lastOrdinaryPaymentModeRef.current`, and `amountRaw: amountRaw` (only if allocation list is empty).
  - **Switching OFF on Edit of a previously funded expense:** Show an inline amber notice (`ConfirmDialog` or persistent warning bar inside the form) stating: `"Saving will remove all funding allocations and release Cash Pool funds back to contributors' available balances."` Pass explicit `{ paymentMode, fundingAllocations: [] }` to `expenseRepository.update(...)`!

### Decision 5 — Adding, Editing & Removing Multiple Funding Rows
Use a **vertical mobile-first card list** (no wide horizontal tables):
- Each allocation row card contains:
  1. **Source Type segmented toggle:** `Cash Pool` (`FRIEND_POOL`) | `Personal` (`PERSONAL`).
  2. **Contributor dropdown:**
     - For `FRIEND_POOL`: required. Lists dual-eligible active friends (`evaluateTripFriendEligibility`) **plus** historically attached archived friends on that exact `(friendId, paymentMode)` tuple during Edit (labeled `(Archived — historical)`). Each option shows live formatted available balance, e.g., `"Vijay (Avail: ₹1,200.00)"`.
     - For `PERSONAL`: optional (`"Unattributed / Self"` = `null`, or any eligible active friend). Clearly labeled `"Does not deduct from Cash Pool"`.
  3. **Payment Mode dropdown:** `Unspecified` (`null`), `Cash`, `UPI`, `Credit Card`.
  4. **Amount input (`trip.currencyCode`):** `inputMode="decimal"`, monospace `tabular-nums`, optional compact `"Fill remaining"` action button when remaining > 0.
  5. **Remove Row button** (`Trash2`, min 44–48px touch target).
- **D3 Option B Multi-Mode Support:**
  - Users can tap **`+ Add Funding Row`** to add multiple `FRIEND_POOL` rows for the **same contributor** as long as each row uses a **different `paymentMode`** (e.g., Vijay ₹400 `Cash` + Vijay ₹300 `UPI` + Vijay ₹200 `Unspecified`).
  - If two `FRIEND_POOL` rows share the exact same `(contributorFriendId, paymentMode)` (including two `Unspecified`/`null` rows), mark the duplicate row immediately using `buildFriendPoolAllocationKey` with an inline error: `"Duplicate Cash Pool row for Vijay with Cash mode. Choose a different payment mode or combine the amounts."`
- **Live Reconciliation Strip** (mirrors `ExpenseForm`'s existing `Custom Amounts` bar):
  - Displays `Allocated ₹X of ₹Total · Balanced / ₹Y remaining / ₹Z over`.
  - When `FRIEND_POOL` rows exist, displays a compact **Per-Contributor Pool Check** strip aggregating all D3 mode slices for each contributor:
    `Vijay: Avail ₹1,000.00 − Using ₹700.00 = ₹300.00 left` (or red warning `Short by ₹200.00`).
- **Historical Archived Allocation Lock on Edit:**
  - If a pre-existing row belongs to a now-archived friend/link, show an inline info badge: `"Historical archived allocation. Changing its payment mode or adding another row for this friend is not allowed."`

### Decision 6 — Communicating Available Balances & Insufficient Funds
- Always compute `availablePoolByFriendId` using `calculateTripCashPoolSummary({ trip, contributions, expenses, allocations, excludeExpenseId })` so editing a funded expense accurately credits back its own prior `FRIEND_POOL` spend.
- Show all amounts via `formatMinorAmount(minor, trip.currencyCode, trip.currencyExponent)` and contributor names via `friendMap` — **never** expose raw integer minor units or UUIDs.
- Keep **two validation layers**:
  1. **Immediate client-side preview** (`validateExpenseFunding` / `calculateFriendPoolBalance`) with friend-name + formatted-currency error messages.
  2. **Authoritative repository transaction validation** (`ssb-ledger-mutation` Web Lock `'rw'` transaction) catching concurrent multi-tab changes. If a race occurs, map `RepositoryValidationError.fieldErrors` onto the form and translate any raw friend IDs to display names.
- Never silently auto-adjust, clamp, or drop allocation amounts.

### Decision 7 — Representing Soft-Deleted Historical Records
- **Contributions (`CashPoolView`):** `Active (N)` and `Deleted (N)` segmented tabs. Deleted rows display muted styling, strikethrough amount, `"Deleted"` pill, and `"Restore"` button (no permanent delete button).
- **Soft-deleted funded expenses (`ExpenseDetailView`):**
  - Keep the **Funding Allocations** card visible with a subtle amber banner: `"This expense is deleted. Its Cash Pool allocations are currently released and do not reduce available balances. Restoring this expense will re-check available pool funds."`
  - If `expenseRepository.restore` rejects due to insufficient pool balance, surface a clear error banner showing which friend lacks funds (with display name + available vs required amounts) and a direct link to `#/trips/:tripId/cash-pool`.
- **Archived friends:** Stay visible on historical contribution and allocation rows with an `(Archived)` badge. Excluded from *new* contribution and *new* allocation selectors via `evaluateTripFriendEligibility`.

### Decision 8 — Expense Detail, Expense List, Balances & Reports
- **`ExpenseDetailView` (`#/expenses/:expenseId`):**
  - Add a **Payment Mode** field card in the metadata grid:
    - Ordinary expense: `Cash`, `UPI`, `Credit Card`, or `Not specified`.
    - Funded expense (`allocations.length > 0`): **`Multiple / Per allocation`** (never `Cash` or a single misleading mode).
  - Add a **Funding Breakdown** section (rendered whenever `allocations.length > 0`), sorted via `sortAllocationsDeterministic`, showing:
    - Source badge (`Cash Pool` vs `Personal`), Contributor name (or `"Unattributed"` for `PERSONAL` with `null` contributor), Payment Mode (`Cash`, `UPI`, `Credit Card`, or `Unspecified`), Amount, and reconciled `Sum: ₹X`.
    - One-line explanation: `"Funding breakdown tracks where money came from and does not alter participant shares or split balances."`
  - Keep **Participant Shares** section completely distinct and visually separate.
- **`ExpensesPanel` (`#/expenses/trip/:tripId`):**
  - Load `cashPoolRepository.listAllocationsByTrip(targetTripId)` in parallel with expenses (fast indexed read).
  - In each expense row's metadata subtitle:
    - If `allocations.length > 0`: append `Split funding` (or `Cash Pool` if all rows are `FRIEND_POOL`, `Personal funding` if all `PERSONAL`, `Mixed funding` if both) — **never** display a single `expense.paymentMode`.
    - Else if `expense.paymentMode !== null`: append `Cash`, `UPI`, or `Credit Card`.
    - Else: append nothing (clean parity for legacy/ordinary expenses).
- **`BalancesView` / `BalancesPanel`:**
  - **Zero changes to `balanceEngine.ts` or balance math.**
  - Add one concise info note at the bottom of the reconciliation card: `"Net balances reflect expense payer, participant shares, and settlements — separate from Cash Pool contributions and funding allocations."`
  - Add a subtle `"Cash Pool"` shortcut button beside `"Manage Expenses"` / `"Settle Up"` when a trip is selected.
- **`ReportsView` / `ReportsPanel`:**
  - **Zero changes to `tripReports.ts` math.**
  - **Recommended rename (Owner Decision S5-2):** `"Contribution & Settlement Summary"` → **`"Payer, Share & Settlement Summary"`** so users never confuse M5 expense paying with Cash Pool contributions.
  - **Optional read-only Cash Pool summary card & Payment-Mode breakdown card (Owner Decision S5-2):** Strictly derived from loaded ledger records, separating `Cash`, `UPI`, `Credit Card`, `Unspecified`, and `Allocated / Multi-mode` (so totals equal `totalSpentMinor` without double-counting).

### Decision 9 — Back Navigation & Unsaved-Form Protection Matrix

| Screen / Control | Route / Mechanism | Unsaved Guard | Back Button Behavior |
| --- | --- | --- | --- |
| Cash Pool Overview | `#/trips/:tripId/cash-pool` | None (read-only) | Returns to `#/trips/:tripId` (or previous stack entry) |
| Add Contribution Form | `#/trips/:tripId/cash-pool/new` | `useUnsavedChangesGuard(isDirty)` | If dirty → Discard `ConfirmDialog` (React state, no history push); if clean → back to Cash Pool |
| Edit Contribution Form | `#/trips/:tripId/cash-pool/:id/edit` | `useUnsavedChangesGuard(isDirty)` | Same as Add Contribution |
| Delete / Restore Contribution `ConfirmDialog` | React state dialog | Busy-guarded (`Escape` blocked while saving) | Dismisses dialog if not busy; no route change |
| ExpenseForm (+ paymentMode & funding rows) | `#/expenses/trip/:tripId/new`, `#/expenses/:id/edit` | Existing `useUnsavedChangesGuard(isDirty)` — **extend `isDirty` snapshot** to include `paymentMode`, `fundingEnabled`, and serialized `fundingRows`! | Dirty check protects all new fields; `AmountCalculatorModal` still pops first via `useOverlayBackState` |
| Remove-All-Allocations warning dialog | React state `ConfirmDialog` (when toggling Funding OFF on funded edit or inline warning) | Does not bypass form guard | Cancels toggle cleanly |
| `ExpenseDetailView` | `#/expenses/:expenseId` | None (read-only) | Returns to `#/expenses/trip/:tripId` |

**Critical invariant:** Never host a dirty Cash Pool or Funding form inside `useOverlayBackState`, because `src/app/navigation.ts:161–178` intentionally pops overlays without invoking dirty guards.

### Decision 10 — Zero-Contribution & Legacy Data Compatibility
- Trips with **zero** Cash Pool contributions and **zero** allocations continue working identically to pre-Stage-5:
  - `Expense.paymentMode` defaults to `null` (`Unspecified`).
  - `Funding Allocation` toggle starts **OFF** in Add/Edit Expense.
  - `ExpenseDetailView` omits the `Funding Breakdown` card when `allocations.length === 0`.
  - `ExpensesPanel` rows show zero extra badges when `paymentMode === null` and `allocations.length === 0`.
  - `BalancesPanel` and `ReportsPanel` remain unchanged in numbers and invariants.
  - `TripDetailView` shows a compact, non-intrusive `"No Cash Pool contributions yet (optional)"` card with `"Open Cash Pool"`.

---

## 4. Screen-by-Screen Recommendations Summary

| Screen | Changes Proposed | Unchanged |
| --- | --- | --- |
| `App.tsx` | Pass already-instantiated `defaultCashPoolRepo` into `AppShell`. | Coordinator, Backup v3 service, cloud sync pause, Firebase setup. |
| `AppShell.tsx` | Thread optional `cashPoolRepository` prop to `TripsAndFriendsView` and `ExpensesView` (and `ReportsView` if S5-2 Option A). Optional: show 2 new store counts in DB Status card (S5-5). | `APP_ROUTES` stays 6 tabs; Recovery banner; SW update safety; lazy retry. |
| `routes.ts` | Extend `TripsSubView` with `cash_pool`, `cash_pool_create`, `cash_pool_edit` matching `#/trips/:tripId/cash-pool[/new\|/:contributionId/edit]`. | All existing routes and hash parsing. |
| `TripsAndFriendsView.tsx` | Handle new `TripsSubView` kinds and pass `cashPoolRepository` + refresh callbacks. | Existing Trips & Friends CRUD, archive/restore. |
| `TripDetailView.tsx` | Add compact read-only **Cash Pool Summary** card + `"Manage Cash Pool"` CTA. Optional: update stale M4–M5 text (S5-5). | Trip editing, currency lock, friends list. |
| `CashPoolView.tsx` / `CashPoolPanel.tsx` / `CashPoolContributionForm.tsx` (new) | Trip Cash Pool KPI strip, per-friend derived balances, Active/Deleted contribution history, guarded Add/Edit form, soft-delete/restore `ConfirmDialog`. | Strictly local-only; zero cloud links. |
| `ExpensesView.tsx` | Load `cashPoolRepository.listAllocationsByTrip` / `listAllocationsByExpense`; pass `fundingOptions` into `create`/`update`; enrich insufficient-funds restore errors with friend display names. | Route structure, soft-delete/restore lifecycle. |
| `ExpensesPanel.tsx` | Show compact payment-mode or funding badge in row metadata + `"Cash Pool"` shortcut link. | Search, category filter, Active/Deleted tabs. |
| `ExpenseForm.tsx` | Add `Payment Mode` selector + collapsible `Funding Allocation` builder (D3 Option B, live per-friend pool check, `isDirty` extended). | Calculator modal, Equal/Custom splits, pre-trip notice. |
| `ExpenseDetailView.tsx` | Add `Payment Mode` metadata cell + conditional `Funding Breakdown` card (with soft-deleted release notice). | Participant shares card, Edit/Delete/Restore buttons. |
| `BalancesPanel.tsx` | One-line separation note + optional `"Cash Pool"` shortcut. | `balanceEngine.ts` and all balance cards/invariants. |
| `ReportsPanel.tsx` | Rename `"Contribution & Settlement Summary"` → `"Payer, Share & Settlement Summary"` (S5-2). Optional read-only Cash Pool & Payment Mode breakdown cards (S5-2 Option A). | `tripReports.ts` math and existing charts. |
| `TripForm.tsx` | No logic change (already receives `currencyLocked` from `hasLedgerHistory`, which already counts Cash Pool contributions). Optional: clarify locked-currency helper copy to mention Cash Pool contributions. | Currency lock invariant. |

---

## 5. Validation, Error Handling & Accessibility / Mobile Layout

### 5.1 Shared Validation & Error Mapping
- Create a small pure UI-helper module (e.g., `src/features/cashPool/cashPoolLabels.ts`) containing:
  - `PAYMENT_MODE_LABELS`: `{ CASH: 'Cash', UPI: 'UPI', CREDIT_CARD: 'Credit Card' }`, plus `formatPaymentModeLabel(mode: ExpensePaymentMode | null): string`.
  - `FUNDING_SOURCE_LABELS`: `{ FRIEND_POOL: 'Cash Pool', PERSONAL: 'Personal' }`.
  - `summarizeExpenseFunding(expense, allocations)`: returns concise list-row badge text (`'Cash'`, `'UPI'`, `'Credit Card'`, `'Cash Pool'`, `'Personal funding'`, `'Mixed funding'`, or `null`).
  - `formatFundingErrorMessage(error, friendMap, currencyCode, currencyExponent)`: safely maps raw `friendId` / minor-unit messages if returned by the repository.
- Zero duplication of `cashPoolEngine.ts` financial invariants; reuse `validateContributionInput`, `validateContributionUpdateInput`, `validateExpenseFunding`, `calculateTripCashPoolSummary`, `evaluateTripFriendEligibility`, `buildFriendPoolAllocationKey`, `sortContributionsDeterministic`, and `sortAllocationsDeterministic`.

### 5.2 Accessibility & Mobile Layout (Android PWA)
- Minimum touch target: **`min-h-[48px]`** on all buttons, selects, and inputs (matching existing SplitCircle conventions).
- Monospace tabular alignment (`font-mono tabular-nums`) on all currency amounts, dates, and reconciliation deltas.
- Full keyboard & screen-reader semantics:
  - Explicit `<label htmlFor="...">` on every contribution and allocation row field (including row index + accessible name, e.g., `"Allocation 1 contributor"`).
  - `role="alert"` on validation/submit errors; `aria-live="polite"` on the live Allocation sum and Per-Contributor Pool Check strips.
  - `aria-pressed` on `Active`/`Deleted`, source type (`Cash Pool`/`Personal`), and payment mode toggles.
  - `aria-describedby` linking disabled Expense-level Payment Mode to the explanation sentence.
- Vertical card layout on mobile (<640px); no horizontal scroll on forms or contribution lists.
- Never use `window.alert`, `window.confirm`, `window.open`, or `localStorage` for ledger state.
- Preserve safe-area bottom padding (`pb-[calc(5rem+env(safe-area-inset-bottom))]`) and zero horizontal overflow on 360px Android viewports.

---

## 6. Backup v3, Recovery & Cloud Compatibility

- **Backup v3 (`backupExporter.ts`, `backupImporter.ts`, `BackupView.tsx`):** Already exports, imports, validates, and previews all 9 stores including `cashPoolContributions`, `expenseFundingAllocations`, `Expense.paymentMode`, and `deletedContributionCount`. Zero changes required to Backup/Recovery production files!
- **Recovery DB v1 (`recoverySchema.ts`, `restoreService.ts`):** Already handles both `sourceDexieSchemaVersion: 2` and `3` snapshots, clears all 9 stores on replace/replay, and maintains `activeRestore` barrier semantics. Zero changes required!
- **Cloud / Firebase:** Cash Pool and payment-mode data remain **strictly local-only**. Zero changes to `src/data/firebase/*`, `src/data/cloud/*`, `src/features/cloud/*`, `firestore.rules`, or `SharedTripView.tsx`.
- **Stage 3 D4 Compatibility:** `cloudMappers.ts:332` (`paymentMode: null,`) remains untouched.

---

## 7. Deferred Stage 4 Findings — Retained Intact

None of the deferred Stage 4 audit findings are remediated or discarded in Stage 5:

| ID | Summary | Stage 5 Interaction / Dependency |
| --- | --- | --- |
| **F-1** | Stale 7-store/v2 JSDoc in `src/data/backup/restoreService.ts:8–14` | No runtime impact on Stage 5 UI. |
| **F-2** | Stale comments & legacy exports in `src/domain/backup/backupV2Types.ts` | No runtime impact on Stage 5 UI. |
| **F-3** | Missing explicit Backup v3 OD-05 cap tests (50k/100k across 9 stores) | No blocker for UI implementation; remains a backup regression test follow-up. |
| **F-4** | Informational Phase 3 redundant checksum re-hash note | No action required; `postDigest === expectedDataDigest` already enforces integrity. |
| **F-5** | `.git` metadata unavailable in `/app/applet` | Continues to prevent Git diff verification for Stage 5 unless external repo is used. |
| **F-6** | Physical-device Android PWA/browser QA deferred | Once Stage 5 UI exists, real-device QA should test Cash Pool & funded-expense entry alongside export/import, legacy v2 restore, interrupted replay, quota, and tab-kill flows. |

---

## 8. Comprehensive Stage 5 Testing Strategy

| Test Area | Level | Planned Test File | Key Assertions |
| --- | --- | --- | --- |
| Labels, badges & error formatting | Unit | `tests/unit/cashPoolLabels.test.ts` | `formatPaymentModeLabel`, `summarizeExpenseFunding` (never shows single mode on multi-allocation), `formatFundingErrorMessage` translates UUIDs & minor units. |
| Route parsing for `#/trips/:tripId/cash-pool[/new\|/:id/edit]` | Unit | `tests/unit/appShell.test.tsx` | Valid sub-route resolution, malformed/empty param fallback to `not_found`, existing 6 primary tabs unchanged. |
| Cash Pool overview & contribution UI | Component | `tests/unit/cashPoolUi.test.tsx` | Derived KPI strip (`Contributed`, `Allocated`, `Available`), zero-contribution empty state, Active/Deleted tabs, add/edit/soft-delete/restore flows, dual-archive filtering, archived contributor badges, downward-edit & delete insufficient-funds errors, formatted amounts. |
| ExpenseForm payment mode & funding allocations | Component | `tests/unit/expenseFundingForm.test.tsx` | Default `paymentMode: null` & collapsed allocations; switching ON disables `Expense.paymentMode` (sets `null`) and restores prior mode on toggle OFF; `FRIEND_POOL` + `PERSONAL` rows; **D3 Option B** multiple `FRIEND_POOL` rows with distinct modes; duplicate `(contributor, mode)` rejection (including duplicate `null`); live per-contributor pool check; exact sum reconciliation; historical archived row notice; `isDirty` tracks `paymentMode`, `fundingEnabled`, and row edits. |
| Expense detail & list display | Component | `tests/unit/expenseFundingDetail.test.tsx` | Ordinary expense shows payment mode & hides Funding Breakdown; funded expense shows `Multiple / Per allocation` (never misleading single mode) + sorted breakdown + sum; soft-deleted funded expense shows released-funds notice & friendly insufficient-funds restore error; list row badge accuracy. |
| Back navigation & unsaved-form protection | Component / Integration | `tests/unit/navigationAndBack.test.tsx` (extend) | Back from dirty Add/Edit Contribution form opens Discard `ConfirmDialog` (does **not** silently pop via overlay stack); Back from dirty ExpenseForm with funding rows edited opens Discard dialog; `AmountCalculatorModal` still pops first before ExpenseForm guard; Escape/busy behavior on delete/restore `ConfirmDialog`. |
| End-to-end Cash Pool + Expense + Balance/Settlement + Backup v3 | Integration | `tests/integration/cashPoolUiFlow.test.tsx` | Real Dexie v3 DB: create trip/friends → add/edit/soft-delete/restore contributions → create Goa Lunch funded with D3 multi-mode `FRIEND_POOL` + `PERSONAL` → verify `Expense.paymentMode === null`, derived pool balances match, `calculateTripBalances` & `settlementEngine` unchanged → edit funded expense total with updated allocations → soft-delete & restore (including insufficient-funds rejection after reducing pool) → export Backup v3 → wipe → restore → verify identical UI state & derived balances. |
| Existing regression suites | Regression | All 31 existing test files | Re-run full suite (`lint`, `typecheck:tests`, `test`, `build`) including `m4BalanceEngine`, `m5SettlementsAndReports`, `amountCalculatorModal`, `backupExportImport`, `safeRestoreAndRecovery`, `coordinationCoverageAudit`. |

---

## 9. Proposed Implementation File List

**New files (proposed):**
- `src/features/cashPool/cashPoolLabels.ts` — pure display labels, funding-row badge helper, error message formatter.
- `src/features/cashPool/CashPoolContributionForm.tsx` — guarded Add/Edit contribution form component.
- `src/features/cashPool/CashPoolView.tsx` — trip-scoped Cash Pool screen (KPI strip, per-friend derived balances, Active/Deleted history, confirm dialogs).
- `src/features/expenses/ExpenseFundingSection.tsx` — modular funding allocation row builder used inside `ExpenseForm.tsx` (keeps `ExpenseForm.tsx` maintainable).
- `tests/unit/cashPoolLabels.test.ts`
- `tests/unit/cashPoolUi.test.tsx`
- `tests/unit/expenseFundingForm.test.tsx`
- `tests/unit/expenseFundingDetail.test.tsx`
- `tests/integration/cashPoolUiFlow.test.tsx`

**Modified files (proposed, minimal surgical changes):**
- `src/app/routes.ts` — add `TripsSubView` variants for `cash_pool`, `cash_pool_create`, `cash_pool_edit`.
- `src/app/App.tsx` — pass `defaultCashPoolRepo` into `AppShell` (remove `void defaultCashPoolRepo;`).
- `src/app/AppShell.tsx` — pass `cashPoolRepository` prop to `TripsAndFriendsView`, `ExpensesView` (and `ReportsView` if S5-2 Option A); optional 2 DB status counts (S5-5 Option A).
- `src/features/trips/TripsAndFriendsView.tsx` — render `CashPoolView` / `GuardedContributionFormScreen` for new `TripsSubView` kinds.
- `src/features/trips/TripDetailView.tsx` — compact Cash Pool summary card + `"Manage Cash Pool"` button; optional stale M4–M5 text cleanup (S5-5 Option A).
- `src/features/trips/TripForm.tsx` — optional 1-line helper note mentioning Cash Pool contributions when `currencyLocked` is true.
- `src/features/expenses/ExpensesView.tsx` — load trip/expense allocations via `cashPoolRepository`, pass `fundingOptions` to `create`/`update`, format insufficient-funds restore errors.
- `src/features/expenses/ExpensesPanel.tsx` — concise payment-mode/funding badge + `"Cash Pool"` shortcut link.
- `src/features/expenses/ExpenseForm.tsx` — Payment Mode selector, `ExpenseFundingSection`, extended `isDirty` snapshot, explicit `fundingOptions` on submit.
- `src/features/expenses/ExpenseDetailView.tsx` — Payment Mode cell + conditional Funding Breakdown card + soft-deleted release banner.
- `src/features/balances/BalancesPanel.tsx` — 1-line separation note + optional `"Cash Pool"` shortcut.
- `src/features/reports/ReportsPanel.tsx` — rename `"Contribution & Settlement Summary"` → `"Payer, Share & Settlement Summary"` (S5-2); optional read-only Cash Pool / payment-mode card (S5-2 Option A).
- Existing tests updated only where props/labels change (`appShell.test.tsx`, `navigationAndBack.test.tsx`, `tripsAndFriendsUi.test.tsx` if needed).

**Strictly untouched files:**
- `src/data/database/schema.ts`, `src/data/database/recoverySchema.ts`
- `src/domain/cashPool/cashPoolEngine.ts`, `src/domain/entities/types.ts`
- `src/domain/expenses/moneyAndSplits.ts`, `src/domain/expenses/calculatorEngine.ts`
- `src/domain/balances/*`, `src/domain/settlements/*`, `src/domain/reports/tripReports.ts`
- `src/data/backup/*`, `src/domain/backup/*`, `src/features/backup/*`
- `src/data/coordination/ledgerCoordinator.ts`, `src/app/navigation.ts`, `src/app/swUpdateSafety.ts`
- `src/data/firebase/*`, `src/data/cloud/*`, `src/features/cloud/*`, `firestore.rules`
- `package.json`, `bun.lock`, `vercel.json`

---

## 10. Explicit Out-of-Scope Items

- Any Dexie schema migration beyond v3, Backup format beyond v3, or Recovery DB beyond v1.
- Any changes to `balanceEngine.ts`, `settlementEngine.ts`, `moneyAndSplits.ts`, or `tripReports.ts` math.
- Any Firebase, Firestore, Google Sign-In, cloud sync, or shared-trip view changes for Cash Pool or payment modes.
- Reversal-entry ledgers (Stage 3 D2 Option A uses soft-delete + guarded updates).
- Permanent hard-deletion of contributions or allocations.
- Multi-currency pool contributions or automatic FX conversion.
- New npm dependencies or UI component libraries.
- Calculator modal inside the Contribution or Allocation amount inputs (kept focused on Expense total per Stage 2).
- Fixing Stage 4 deferred findings `F-1`–`F-6`.
- Retroactively adding `useUnsavedChangesGuard` to pre-existing `TripForm`/`FriendForm` unless separately requested.
- Git commit, push, PR, or deployment.

---

## 11. Risks & Mitigations

| Risk | Severity | Mitigation |
| --- | --- | --- |
| Putting a dirty Contribution form inside `useOverlayBackState` silently discards edits on Android Back (`navigation.ts:161–178`) | **High** | Use guarded sub-routes (`#/trips/:tripId/cash-pool/new` and `/:id/edit`) with `useUnsavedChangesGuard(isDirty)` — never `useOverlayBackState`. |
| Editing a funded expense's total without passing `fundingOptions` fails repository validation (`dexieRepositories.ts:814–825`) | **High** | Always pass explicit `fundingOptions` when submitting an expense edit that has loaded allocations or modified payment mode. |
| Users confuse Cash Pool Contribution with M5 `"Contribution & Settlement Summary"`, or confuse Payer with Funding Source | **High** | Rename Reports heading (S5-2), keep explicit one-line separation notes, and never display `expense.paymentMode` for multi-allocation expenses. |
| Multi-tab race condition causes pool overdraft between UI preview and save | **Medium** | Treat UI checks as preview only; rely on `ssb-ledger-mutation` `'rw'` transaction validation and translate `RepositoryValidationError` nicely with friend display names. |
| Changing `paymentMode` on an archived friend's historical allocation fails `evaluateTripFriendEligibility` | **Medium** | Mark historical archived rows with an info badge and explain why mode changes / new rows for archived friends are blocked. |
| Missing `stage-4-acceptance.md` leaves Stage 4 closure unrecorded | **Medium** | Explicitly note in this report; recommend formal Stage 4 acceptance before authorizing Stage 5 implementation. |
| Raw `friendId` UUIDs and minor-unit integers appear in UI alerts | **Low** | Format client-side errors via `formatMinorAmount` + `friendMap`, and add a safe error translator helper for repo rejections. |

---

## 12. Recommended Implementation Sequence

1. **Pure helpers & routes:** `cashPoolLabels.ts`, `routes.ts` (`TripsSubView` extensions), `App.tsx` / `AppShell.tsx` repo prop wiring.
2. **Cash Pool screens:** `CashPoolContributionForm.tsx`, `CashPoolView.tsx`, `TripsAndFriendsView.tsx`, `TripDetailView.tsx` summary card.
3. **Expense payment mode & funding:** `ExpenseFundingSection.tsx`, `ExpenseForm.tsx`, `ExpensesView.tsx`, `ExpensesPanel.tsx`, `ExpenseDetailView.tsx`.
4. **Balances & Reports copy/clarifications:** `BalancesPanel.tsx`, `ReportsPanel.tsx` (per approved S5-2), optional `TripForm.tsx` / `AppShell.tsx` polish (per approved S5-5).
5. **Automated tests & verification:** Add the 5 new test files + navigation/route updates; run `bun run lint`, `bun run typecheck:tests`, `bun run test`, and `bun run build`.
6. **Independent read-only audit & acceptance:** Separate owner gate before any release.

---

## 13. Owner Decisions Required

| ID | Decision Topic | Options | Recommended |
| --- | --- | --- | --- |
| **S5-1** | **Cash Pool navigation placement** | **A:** Trip-scoped sub-routes under `trips` (`#/trips/:tripId/cash-pool`) + summary card on `TripDetailView` (keeps mobile bottom nav at 6 tabs). **B:** Inline collapsible panel on `TripDetailView` (zero new routes). **C:** Add 7th top-level primary route (crowds mobile bottom nav). | **Option A** |
| **S5-2** | **Reports screen scope** | **A:** Rename `"Contribution & Settlement Summary"` → `"Payer, Share & Settlement Summary"` + add read-only Cash Pool summary card & Payment-Mode breakdown card (clearly separating `"Allocated / Multi-mode"`). **B:** Rename heading + link to Trip Cash Pool only (defer payment-mode report card). | **Option A** (Option B acceptable if smallest diff preferred) |
| **S5-3** | **Archived-trip contribution edits** | **A:** Match current `DexieCashPoolRepository` as-is (hide `"Add Contribution"` on archived trips; allow Edit/Delete/Restore subject to balance guards; zero repo edits). **B:** Authorize a narrow repo guard update to make archived trips strictly read-only for contribution edits too. | **Option A** |
| **S5-4** | **Contribution form presentation** | **A:** Guarded sub-routes (`#/trips/:tripId/cash-pool/new` and `/:id/edit`) reusing `GuardedExpenseFormScreen` pattern for exact Stage 1 Back/dirty-guard parity. **B:** Inline expanded card inside `CashPoolView` guarded by `useUnsavedChangesGuard`. | **Option A** |
| **S5-5** | **Minor existing UI polish** | **A:** Update stale `TripDetailView.tsx:204–206` note (`"arrive in milestones M4–M5"`), update `TripForm.tsx` locked-currency helper to mention Cash Pool, and display `cashPoolContributions` / `expenseFundingAllocations` counts in `AppShell.tsx`'s Local Database Status card. **B:** Leave those existing lines untouched in Stage 5. | **Option A** |
| **S5-0** *(Gate)* | **Stage 4 acceptance record** | `docs/reports/upgrades/stage-4-acceptance.md` is not present. Confirm whether to record Stage 4 formal acceptance before authorizing Stage 5 implementation. | **Record Stage 4 acceptance first** |

---

## 14. Design Review Verdict

**Verdict: `CONDITIONAL — OWNER DECISIONS REQUIRED`**

The Stage 3 domain/repository engine and Stage 4 Backup v3/Recovery v1 foundation are fully ready to support Stage 5 with zero schema, backup, recovery, cloud, or dependency changes. Implementation should wait until the owner approves **`S5-1` through `S5-5`** (and confirms Stage 4 acceptance tracking **`S5-0`**).
