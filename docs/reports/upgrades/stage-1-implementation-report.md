# SplitCircle — Stage 1 Implementation Report: Back Navigation & Unsaved-Form Protection

| Field | Value |
| --- | --- |
| Document | `docs/reports/upgrades/stage-1-implementation-report.md` |
| Stage | Stage 1 — Back Navigation & Unsaved-Form Protection |
| Date | `2026-12-30` |
| Project Root | `/app/applet` |
| Design Baseline | Revision 3.1 (`SPLITCIRCLE_REVISION_3_FINAL_TECHNICAL_DESIGN_REVIEW.md`) |
| Git Status | **Not a Git repository** (`fatal: not a git repository` — no branch, commit hash, or `git diff` available) |
| Lifecycle Status | Implemented & Independently Audited (`CONDITIONAL PASS`); **Not Owner-Accepted** |
| Git Push / Deployment | Not Performed / Not Authorized |

---

## 1. File Inventory (2 Created, 10 Modified)

Because `/app/applet` does not contain a `.git` directory, the list below is verified from file modification timestamps (`stat -c '%y %n'`), where baseline project files share `2026-12-30 11:18:02 UTC` and Stage 1 files span `2026-12-30 12:00:23` to `12:04:52 UTC`.

| Action | File Path | Stage 1 Role |
| --- | --- | --- |
| Created | `src/app/navigation.ts` | History-slot tracking (`SsbHistoryState`), `navigatePush`, `navigateReplace`, `navigateBackOrFallback`, `useUnsavedChangesGuard`, `useOverlayBackState`, subscription bus, `beforeunload` management. |
| Created | `tests/unit/navigationAndBack.test.tsx` | 14 unit/integration tests using `SimulatedHistory` covering Revision 3.1 Examples 1–6, route resolution, guards, lazy retry, and trip-switch races. |
| Modified | `src/app/routes.ts` | Added route-driven `#/expenses/trip/:tripId/new` (`expense_create`) and `#/expenses/:expenseId/edit` (`expense_edit`) matching while preserving all 6 `APP_ROUTES` tabs. |
| Modified | `src/app/AppShell.tsx` | Integrated `navigation.ts`, converted tab switching to replace navigation (same-hash no-op), and added explicit branches for all 6 `LazyRouteLoaders` keys in `retryLazyRoute`. |
| Modified | `src/features/expenses/ExpenseForm.tsx` | Connected dirty tracking against frozen mount snapshot (all 9 form fields), `useUnsavedChangesGuard`, `allowLeaveOnce()` on successful save only, and preserved dirty state on validation/repository errors. |
| Modified | `src/features/expenses/ExpensesPanel.tsx` | Switched Add Expense action to navigate to `#/expenses/trip/:tripId/new`. |
| Modified | `src/features/expenses/ExpenseDetailView.tsx` | Switched Edit Expense action to navigate to `#/expenses/:expenseId/edit`. |
| Modified | `src/features/expenses/ExpensesView.tsx` | Rendered route-driven Add/Edit Expense screens, showed read-only notice for soft-deleted expense edit routes, switched trip dropdown to replace navigation, and added `requestIdRef` stale-response guard. |
| Modified | `src/features/trips/TripsAndFriendsView.tsx` | Updated navigation calls to align with Stage 1 route/navigation helpers. |
| Modified | `src/features/balances/BalancesView.tsx` | Switched trip dropdown to replace navigation and added `requestIdRef` stale-response guard. |
| Modified | `src/features/settlements/SettlementsView.tsx` | Switched trip dropdown to replace navigation and added `requestIdRef` stale-response guard. |
| Modified | `src/features/reports/ReportsView.tsx` | Switched trip dropdown to replace navigation and added `requestIdRef` stale-response guard. |

---

## 2. Implementation Summary

### 2.1 Navigation Engine (`src/app/navigation.ts`)
- Stamps history slots with `{ ssbEntryId, ssbIndex, ssbHash, ssbOverlay }`.
- Implements same-hash no-op checks for both `navigatePush` and `navigateReplace`.
- Implements `navigateBackOrFallback` with `replace` fallback when `ssbIndex === 0` (preventing deep-link traps) and zero synthetic push at root `#/trips`.
- Implements `useUnsavedChangesGuard` with signed `delta` restoration (`history.go(-delta)`), `MAX_RESTORE_ATTEMPTS = 4`, `ALLOW_DISCARD_TRAVERSAL` token, and `beforeunload` attached strictly while `isDirty === true`.
- Implements `useOverlayBackState` managing same-hash overlay entries in LIFO order above the dirty guard.

### 2.2 Route-Driven Expense Forms & Lazy Recovery
- `src/app/routes.ts` resolves `#/expenses/trip/:tripId/new` and `#/expenses/:expenseId/edit` with URL decoding and rejects empty path segments (`#/expenses/trip//new`, `#/expenses//edit`) as `not_found`.
- `ExpenseForm` freezes its initial snapshot at mount so parent re-renders never silently reset typed inputs or dirty comparison.
- `AppShell.tsx` `retryLazyRoute` explicitly handles `backup`, `balances`, `expenses`, `reports`, `settlements`, and `sharedTrip` with zero fallthrough to `settlements`.

### 2.3 Safe Trip Switching
- `ExpensesView`, `BalancesView`, `SettlementsView`, and `ReportsView` all use `onReplaceHash` for trip-dropdown changes and guard async loads with `requestIdRef` so late responses from earlier selections cannot overwrite newer trip views.

### 2.4 Build/Type Errors Resolved During Stage 1
- `src/app/navigation.ts`: resolved TS18047 (`previousState` possibly null) with explicit `previousState !== null &&` check.
- `src/features/expenses/ExpensesView.tsx`: updated type annotation for `readonly ExpenseWithParticipants[]` (TS4104).
- `tests/unit/navigationAndBack.test.tsx`: aligned mock repository shapes with `types.ts`/`interfaces.ts`, unmounted views sequentially to avoid duplicate combobox queries, and queried `findByRole('combobox')`.

---

## 3. Verification Status Summary

See `docs/reports/upgrades/stage-1-test-report.md` for full command outputs and test case details:
- `bun run lint` (`tsc --noEmit`): exit `0`
- `bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`): exit `0`
- `bun run build` (`vite build`): exit `0` (`2.26s`, 1,736 modules)
- `bun run test` (`vitest run`): exit `0` (`26` test files, `162` tests passed; up from baseline `25` files / `148` tests)

---

## 4. Deviations, Environment Notes & Known Limitations

1. **No Git Metadata in Workspace:** `/app/applet` is not a Git repository (no `.git` found up to depth 3 or parents). Consequently, there is no commit SHA, branch name, or `git diff` proof. Protected-file preservation is evidenced by baseline mtimes (`2026-12-30 11:18:02 UTC`) and passing tests, not Git history.
2. **Residual `push` Calls on Fallback/Home Actions:** `TripsAndFriendsView.tsx:314` ("Back to Trips" on Trip Not Found) and `AppShell.tsx:384` (`SharedTripView` `onOpenAppHome`) still call push navigation rather than replace navigation (Low finding in audit report).
3. **`useOverlayBackState` Has No Production Caller Yet:** Implemented and unit-tested in Stage 1; first production consumer will be Stage 2 (`AmountCalculatorModal`).
4. **Deferred Existing Copy:** `TripDetailView.tsx` retains pre-existing milestone text `"Balances, settlements, and reports arrive in milestones M4–M5."` per Revision 3.1 Section 9.3.
5. **Unresolved Audit Findings:** See `docs/reports/upgrades/stage-1-audit-report.md` for Medium/Low items identified after implementation (unstable `subView` identity causing redundant reads, `delta === 0` different `ssbEntryId` fallback, `allowOnceRef` reset after no-op discard, unconditional `ALLOW_DISCARD_TRAVERSAL` return).
6. **Manual QA Pending:** Real-device Android PWA Back gesture and native browser tab-close `beforeunload` prompt have not been tested in this environment.
7. **Owner Acceptance Pending:** Stage 1 has **not** been formally accepted by the owner; `stage-1-acceptance.md` has intentionally not been created.
