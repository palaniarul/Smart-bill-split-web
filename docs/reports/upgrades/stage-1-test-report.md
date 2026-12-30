# SplitCircle — Stage 1 Test Report: Back Navigation & Unsaved-Form Protection

| Field | Value |
| --- | --- |
| Document | `docs/reports/upgrades/stage-1-test-report.md` |
| Stage | Stage 1 — Back Navigation & Unsaved-Form Protection |
| Date | `2026-12-30` |
| Test Environment | Linux container, Bun + Vitest (`jsdom`), TypeScript `tsc`, Vite |
| Run Context | Fresh read-only reruns executed during Stage 1 Independent Verification Audit |
| Overall Automated Result | **PASS** (4/4 commands exited `0`) |
| Manual / Device QA Status | **NOT VERIFIED** (real-device PWA Back gesture & native `beforeunload` prompt pending) |

---

## 1. Baseline vs. Stage 1 Test Totals

| Metric | Pre-Stage 1 Baseline | Stage 1 (Fresh Audit Rerun) | Delta |
| --- | --- | --- | --- |
| Test Files Passed | 25 | 26 | +1 (`tests/unit/navigationAndBack.test.tsx`) |
| Tests Passed | 148 | 162 | +14 |
| Failed Tests | 0 | 0 | 0 |

---

## 2. Fresh Command Execution Results (`2026-12-30`)

| Command | Underlying Tool | Exit Code | Key Output / Evidence |
| --- | --- | --- | --- |
| `bun run lint` | `tsc --noEmit` | `0` | Clean; zero type or syntax errors. |
| `bun run typecheck:tests` | `tsc --noEmit -p tsconfig.test.json` | `0` | Clean; zero test type errors. |
| `bun run build` | `vite build` | `0` | Built in `2.26s`, `1736` modules transformed, `dist/assets/index-LTRW9MOK.js 1,347.09 kB` (pre-existing `>500 kB` chunk size warning). |
| `bun run test` | `vitest run` | `0` | `26 passed (26)` test files, `162 passed (162)` tests, duration `44.28s` (pre-existing `act(...)` warnings in `tests/unit/tripsAndFriendsUi.test.tsx`). |

---

## 3. Stage 1 Test Suite Breakdown (`tests/unit/navigationAndBack.test.tsx`)

All 14 automated tests run against a deterministic `SimulatedHistory` harness mirroring `pushState` forward-truncation, `replaceState` in-place mutation, `history.go/back/forward`, and `PopStateEvent` dispatch.

| # | Test Name | Coverage Area | Status |
| --- | --- | --- | --- |
| 1 | `resolves new expense create/edit routes cleanly without falling through to detail or 404` | `resolveHashRoute` for `/new`, URL-encoded IDs, `/edit`, detail route, and rejecting empty segments (`not_found`). | PASS |
| 2 | `Example 1: clean form navigation pushes and pops deterministically with zero duplicates` | Revision 3.1 Example 1; same-hash `navigatePush` no-op; `navigateBackOrFallback`. | PASS |
| 3 | `Example 2: dirty form + browser Back + Keep Editing preserves exact stack and typed state` | Revision 3.1 Example 2; `ConfirmDialog` shown; Keep Editing keeps stack snapshot & input value. | PASS |
| 4 | `Example 3: dirty form + browser Back + Discard produces identical stack with zero duplicate destination entries` | Revision 3.1 Example 3; identical `hashes` and `entryIds`; single observer notification; Forward returns straight to form slot. | PASS |
| 5 | `Example 4: dirty form + repeated Back presses never loop or auto-discard` | Revision 3.1 Example 4; 3 rapid `history.back()` calls keep dialog open and exact stack until explicit Discard. | PASS |
| 6 | `Example 5: dirty form + Forward navigation supports both Keep Editing and Discard deterministically` | Revision 3.1 Example 5; Forward → Keep Editing preserves form; Forward → Discard lands on forward slot with identical `entryIds`. | PASS |
| 7 | `Example 6: same-hash stacked overlays above dirty form dismiss LIFO before triggering Discard dialog` | Revision 3.1 Example 6; two `useOverlayBackState` overlays dismiss Overlay 2 → Overlay 1 → third Back opens Discard dialog. | PASS |
| 8 | `handles untracked external history entries safely without loops` | External `popstate` with `state: null` triggers guard; Discard lands on `#/outside` with updated `ssbHash`. | PASS |
| 9 | `attaches beforeunload strictly while dirty and removes it when clean or unmounted` | Event listener spies verify 0 listeners clean, 1 dirty, removed when cleaned or unmounted. | PASS |
| 10 | `deep-link fallback replaces cleanly at ssbIndex 0 and root #/trips has zero Back trap` | `navigateBackOrFallback` replaces at index `0`; `popstate` at root `#/trips` performs zero `pushState` calls. | PASS |
| 11 | `uses replace navigation for AppShell tabs and makes re-selecting the active tab a no-op` | Full `AppShell` tab switching (`Trips` → `Trips` no-op → `Expenses` → `Balances`) keeps stack length `1`. | PASS |
| 12 | `route-driven Add Expense and Edit Expense navigate via URL and save without Discard prompt` | Full `AppShell` flow: Add Expense (`#/expenses/trip/trip-a/new`) → save without alertdialog → Expense Detail → Edit Expense (`#/expenses/exp-1/edit`). | PASS |
| 13 | `retryLazyRoute recovers reports and sharedTrip explicitly without falling through to settlements` | Forced chunk failure on `reports` retries `reportsLoader` twice; `settlementsLoader` never called. | PASS |
| 14 | `guards ExpensesView, BalancesView, SettlementsView, and ReportsView against stale rapid trip-switch responses` | Out-of-order async resolution (`trip-b` before stale `trip-a`) prevents stale data overwrite in `ExpensesView`; verifies `onReplaceHash` in `BalancesView`, `SettlementsView`, and `ReportsView`. | PASS |

---

## 4. Known Test Warnings & Coverage Limitations

### 4.1 Non-Blocking Warnings Observed
- **Pre-existing `act(...)` warnings** in `tests/unit/tripsAndFriendsUi.test.tsx` (unchanged from pre-Stage 1 baseline).
- **Pre-existing Vite chunk size warning:** `dist/assets/index-LTRW9MOK.js` is `1,347.09 kB` (`>500 kB` threshold).

### 4.2 Environment & Coverage Limitations (Not Yet Verified)
- [ ] **jsdom Simulation vs. Real Browsers:** `SimulatedHistory` cannot replicate asynchronous browser-engine `popstate` coalescing, bfcache restores, or Android hardware/gesture Back behavior in installed PWAs.
- [ ] **Native `beforeunload` Prompt:** Listener attach/detach is verified, but actual browser tab-close/reload confirmation dialogs cannot be exercised in jsdom.
- [ ] **`delta === 0` Different `ssbEntryId` Edge Case:** Not currently covered by an automated test (identified as Medium finding in `stage-1-audit-report.md`).
- [ ] **`allowOnceRef` Reset on No-Op Discard:** Not currently covered by an automated test (identified as Medium finding in `stage-1-audit-report.md`).
- [ ] **`retryLazyRoute` Test Coverage Note:** Test #13 explicitly mocks and asserts `reports` recovery (ensuring `settlements` is not called); explicit mock-failure assertions for `sharedTrip`, `backup`, `balances`, and `expenses` were inspected by code audit rather than individually executed in Test #13.
- [ ] **No Git History Proof:** Test results confirm runtime behavior, not Git-diff isolation against an upstream commit.

---

## 5. Addendum — Stage 1.1 Navigation Hardening (`2026-12-30`)

*Original Stage 1 results in Sections 1–4 above are preserved verbatim.*

Following owner authorization for **Stage 1.1 only** (A-4, A-5, and lazy-route retry test coverage), fresh verification commands were executed on `2026-12-30`:

- `bun run lint` (`tsc --noEmit`): **exit `0`** (clean)
- `bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`): **exit `0`** (clean)
- `bun run test tests/unit/navigationAndBack.test.tsx tests/unit/routeErrorBoundary.test.tsx`: **exit `0`** — `2/2` files, `35/35` tests (`31` + `4`)
- `bun run test` (full suite): **exit `0`** — `26/26` files, **`179/179` tests** (`+17` over Stage 1's `162`; `46.19s`)
- `bun run build` (`vite build`): **exit `0`** (`1.74s`, `1736` modules; `dist/assets/index-B23j3wzU.js 1,348.18 kB`, pre-existing `>500 kB` chunk warning)

The A-4, A-5, and `retryLazyRoute` test-coverage items noted in Section 4.2 are now covered by automated regression tests; full details are recorded in `docs/reports/upgrades/stage-1.1-test-report.md`. Formal owner acceptance of Stage 1 remains **pending**.

