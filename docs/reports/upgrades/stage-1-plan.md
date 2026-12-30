# SplitCircle — Stage 1 Plan: Back Navigation & Unsaved-Form Protection

| Field | Value |
| --- | --- |
| Document | `docs/reports/upgrades/stage-1-plan.md` |
| Stage | Stage 1 — Back Navigation & Unsaved-Form Protection |
| Date | `2026-12-30` |
| Design Baseline | Revision 3.1 Final Technical Design Review (`SPLITCIRCLE_REVISION_3_FINAL_TECHNICAL_DESIGN_REVIEW.md`) |
| Lifecycle Status | Planned & Executed; Independently Audited (`CONDITIONAL PASS`); **Not Owner-Accepted** |
| Git Push / Deployment | Not Authorized |

---

## 1. Objective

Implement deterministic browser/PWA Back and Forward navigation, stacked overlay Back dismissal, unsaved-form protection on route-driven Add/Edit Expense screens, explicit lazy-route retry recovery, and race-safe trip switching — strictly without altering any financial logic, IndexedDB schema, backup/recovery format, Firebase integration, or deployment configuration.

---

## 2. Authorized Scope (Stage 1 Only)

### 2.1 In Scope
- [x] Create `src/app/navigation.ts` providing:
  - `navigatePush`
  - `navigateReplace`
  - `navigateBackOrFallback`
  - `useUnsavedChangesGuard`
  - `useOverlayBackState`
- [x] Promote Add Expense and Edit Expense into route-driven screens:
  - `#/expenses/trip/:tripId/new`
  - `#/expenses/:expenseId/edit`
- [x] Fix `src/app/AppShell.tsx` lazy-route retry handling so every supported route has an explicit branch and never silently falls through to `settlements`.
- [x] Convert tab switching and trip-dropdown switching to replace navigation; re-selecting the current hash must be a strict no-op.
- [x] Fix `ExpensesView` `activeTripId` loading race and apply the same stale-response protection and replace-navigation switching to `BalancesView`, `SettlementsView`, and `ReportsView`.
- [x] Attach the native `beforeunload` listener strictly while an expense form is dirty.
- [x] Add automated unit and integration coverage in `tests/unit/navigationAndBack.test.tsx`.

### 2.2 Out of Scope (Strictly Prohibited in Stage 1)
- [ ] Stage 2 (`AmountCalculatorModal`) and any later stage (cash pool, payment modes, schema migrations).
- [ ] Any modification to `src/domain/expenses/moneyAndSplits.ts`, `src/domain/balances/balanceEngine.ts`, or `src/domain/settlements/settlementEngine.ts`.
- [ ] Any modification to Dexie schemas (`src/data/database/schema.ts`, `recoverySchema.ts`) or repositories.
- [ ] Any modification to Backup v2 or Recovery DB v1 types, validators, or restore services.
- [ ] Any modification to Firebase, Firestore, Authentication, cloud mappers, security rules, or environment variables.
- [ ] Any modification to `package.json`, `bun.lock`, `vercel.json`, or PWA/service-worker configuration.
- [ ] Git commit/push or Vercel deployment.

---

## 3. Protected Files & Baseline Boundaries

| Category | Protected Files |
| --- | --- |
| Database & Repositories | `src/data/database/schema.ts`, `src/data/database/recoverySchema.ts`, `src/data/repositories/dexieRepositories.ts`, `src/data/repositories/interfaces.ts` |
| Financial Domain Logic | `src/domain/expenses/moneyAndSplits.ts`, `src/domain/balances/balanceEngine.ts`, `src/domain/settlements/settlementEngine.ts` |
| Backup & Recovery | `src/domain/backup/backupV2Types.ts`, `src/domain/backup/backupV2Validator.ts`, `src/data/backup/restoreService.ts` |
| Firebase & Cloud (Owner-Authoritative) | `src/data/firebase/authService.ts`, `src/data/cloud/cloudMappers.ts`, `firebase-applet-config.json`, `firestore.rules`, `.env.example` |
| Deployment & Dependencies | `vercel.json`, `package.json`, `bun.lock` |

> **Firebase Boundary:** The current Firebase implementation was manually resolved by the owner prior to Stage 1 and is treated as authoritative. All Stage 1 state (`ssbEntryId`, `ssbIndex`, `ssbHash`, `ssbOverlay`, dirty guard state) is strictly **browser/local-only** and is not cloud-synchronized.

---

## 4. Technical Approach

1. **History-Entry Identity Tracking (`SsbHistoryState`):** Stamp every managed history slot with `{ ssbEntryId, ssbIndex, ssbHash, ssbOverlay }`.
2. **Deterministic Dirty-Form Restoration (`history.go(-delta)`):** When `popstate` leaves a dirty form toward another tracked slot, reverse strictly by `history.go(-delta)` instead of `pushState` so no duplicate destination entries remain underneath.
3. **Overlay LIFO Stack:** Track same-hash overlays via `useOverlayBackState`; Back closes only the topmost overlay without activating the dirty-form Discard dialog.
4. **Route Promotion:** Update `src/app/routes.ts` to match `#/expenses/trip/:tripId/new` and `#/expenses/:expenseId/edit` before detail/fallback routes, keeping all 6 `APP_ROUTES` tabs intact.
5. **Race-Safe Async Loading:** Guard async trip loads in `ExpensesView`, `BalancesView`, `SettlementsView`, and `ReportsView` with request counters so late responses from previously selected trips are discarded.
6. **Explicit Lazy-Route Retry:** Give every key in `LazyRouteLoaders` (`backup`, `balances`, `expenses`, `reports`, `settlements`, `sharedTrip`) an explicit branch in `retryLazyRoute`.

---

## 5. Acceptance Criteria Checklist

- [ ] No duplicate destination history entries after dirty form → Back → Discard.
- [ ] No infinite `popstate` loops during restoration or repeated rapid Back presses.
- [ ] Same-hash transitions with distinct history state (e.g., stacked overlays) handled cleanly.
- [ ] Keep Editing preserves all entered form values and history slot position.
- [ ] Discard performs exactly one intended navigation (Back or Forward).
- [ ] Repeated Back and Forward presses remain deterministic.
- [ ] Overlay Back dismisses only the topmost open overlay.
- [ ] Root `#/trips` Back has no artificial trap blocking natural browser/PWA exit.
- [ ] Tab switching and trip-dropdown switching use `replace` navigation; re-selecting current hash is a no-op.
- [ ] Deep-link Back falls back safely via `replace` when `ssbIndex === 0`.
- [ ] `beforeunload` listener exists strictly while a form is dirty.
- [ ] Add Expense and Edit Expense are route-driven URLs; successful save clears dirty state; validation/save errors retain dirty state.
- [ ] `retryLazyRoute` recovers every supported route explicitly with zero fallthrough to `settlements`.
- [ ] All protected files remain untouched.
- [ ] `bun run test`, `bun run lint`, `bun run typecheck:tests`, and `bun run build` pass.
- [ ] Real-device mobile/PWA Back gesture and native browser tab-close prompt verified manually prior to final owner acceptance.

> **Status Note:** This plan document reflects the approved Stage 1 execution baseline. Formal acceptance is tracked separately in `stage-1-acceptance.md`, which has **not** been created because owner approval is still pending.
