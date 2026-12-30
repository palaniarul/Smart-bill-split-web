# SplitCircle — Stage 1 Independent Verification Audit Report

| Field | Value |
| --- | --- |
| Document | `docs/reports/upgrades/stage-1-audit-report.md` |
| Stage | Stage 1 — Back Navigation & Unsaved-Form Protection |
| Audit Mode | **Strict Read-Only** (zero source/test/config edits made) |
| Audit Date | `2026-12-30` |
| Baseline | Revision 3.1 Final Technical Design Review (`SPLITCIRCLE_REVISION_3_FINAL_TECHNICAL_DESIGN_REVIEW.md`) |
| Project Root | `/app/applet` |
| Git Repository Status | **No `.git` directory present** (`fatal: not a git repository`) |
| Audit Verdict | **CONDITIONAL PASS** |
| Owner Acceptance Status | **Pending** (`stage-1-acceptance.md` intentionally not created) |

---

## 1. Executive Summary & Verdict

**Verdict: `CONDITIONAL PASS`**

All core Stage 1 functional requirements from Revision 3.1 are implemented in source, all 4 fresh verification commands (`bun run lint`, `bun run typecheck:tests`, `bun run build`, `bun run test`) exited `0` with **26/26 test files (162/162 tests)** passing, and file-timestamp inspection shows zero modifications to protected financial, database, backup, Firebase, or deployment files.

A full `PASS` is withheld pending resolution or owner waiver of:
1. **Unverified Git baseline** (no `.git` directory exists in `/app/applet` to produce a commit SHA, branch name, or `git diff`).
2. **Unverified real-device runtime behavior** (Android PWA gesture Back and native browser `beforeunload` prompts).
3. **Three Medium non-blocking code defects** documented in Section 4.

---

## 2. Repository Identification & Git Finding

| Check | Result |
| --- | --- |
| `pwd` | `/app/applet` |
| `find . -maxdepth 3 -name ".git"` | Empty (no `.git` directory found) |
| `git status -s` / `git branch -a` / `git log -n 3 --oneline` | `fatal: not a git repository (or any of the parent directories): .git` |
| Likely Explanation | The workspace container (`/app/applet`) is hydrated from an exported snapshot without Git metadata, explaining why Stage 1 reported no Git repository. |
| Governance Impact | Branch state, clean/dirty working tree, commit history, and cryptographic `git diff` against the pre-Stage 1 baseline **cannot be independently proven** in this environment. |

---

## 3. Inspected Files

### Stage 1 Source & Test Files
- `src/app/navigation.ts` (all 657 lines)
- `src/app/routes.ts` (all 256 lines)
- `src/app/AppShell.tsx` (lines 140–400; routing, tabs, lazy retry, `SharedTripView`)
- `src/features/expenses/ExpensesView.tsx` (all 486 lines)
- `src/features/expenses/ExpenseForm.tsx` (lines 1–330)
- `src/features/expenses/ExpensesPanel.tsx` (lines 1–280)
- `src/features/expenses/ExpenseDetailView.tsx` (lines 1–210)
- `src/features/balances/BalancesView.tsx` (all 186 lines)
- `src/features/settlements/SettlementsView.tsx` (all 254 lines)
- `src/features/reports/ReportsView.tsx` (all 208 lines)
- `src/features/trips/TripsAndFriendsView.tsx` (all 332 lines)
- `tests/unit/navigationAndBack.test.tsx` (all 842 lines)

### Design Reference
- `docs/reports/upgrades/SPLITCIRCLE_REVISION_3_FINAL_TECHNICAL_DESIGN_REVIEW.md` (preserved untouched)

---

## 4. Audit Findings (Grouped by Severity)

### High / Evidence Limitations (Unverified Claims)

| ID | Category | Finding | Evidence / Recommendation |
| --- | --- | --- | --- |
| A-1 | Evidence Limitation | **No Git repository in `/app/applet`.** Neither branch, working-tree cleanliness, nor `git diff` can be verified. | Protected-file integrity relies strictly on mtimes (`11:18:02 UTC` vs Stage 1 `12:00:23–12:04:52 UTC`). Verify diff inside the owner's actual Git checkout before pushing or deploying. |
| A-2 | Evidence Limitation | **Environment-only verification.** Browser Back/Forward, rapid Back presses, overlay Back, and `beforeunload` were verified solely in jsdom via `SimulatedHistory`. | Perform manual QA on real desktop Chrome/Safari and installed Android PWA prior to owner acceptance. |

### Medium Findings

| ID | Location | Finding | Impact & Recommendation |
| --- | --- | --- | --- |
| A-3 | `src/app/AppShell.tsx:325`, `ExpensesView.tsx:206`, `BalancesView.tsx:114`, `SettlementsView.tsx:131`, `ReportsView.tsx:135` | **Unstable `subView` object identity causes redundant DB re-fetches.** `resolveHashRoute(hash)` runs on every `AppShell` render and returns a fresh `subView` object literal. Because `loadBaseAndTrip` / `loadData` includes `subView` in `useCallback` dependencies, unrelated `AppShell` state changes (e.g., `dbStatus`, `recoveryStatus`, `refreshHealthSnapshot`) re-trigger IndexedDB reads. | `requestIdRef` prevents stale overwrites and `ExpenseForm`'s frozen `initialSnapshot` preserves typed input, so no data loss occurs. **Fix recommended before Stage 2/3:** memoize `resolved` by `hash` or depend on primitive subview fields. |
| A-4 | `src/app/navigation.ts:522–558` | **`delta === 0` with different `ssbEntryId` falls through to `pushState` fallback.** If a tracked entry shares the same `ssbIndex` as `formEntry` but carries a different `ssbEntryId` (e.g., external `replaceState` mutating the current slot), line 528 skips the `delta !== 0` branch and line 558 executes `window.history.pushState(formEntry, '', formEntry.ssbHash)`. | Could truncate forward history entries in that rare external-mutation case. Handle `delta === 0` explicitly with `replaceState` or controlled no-loop recovery and add a unit test. |
| A-5 | `src/app/navigation.ts:414–435` | **`allowOnceRef` not reset after no-op `in_app` / `external` Discard.** If `pending.action()` or `navigateReplace(pending.targetHash)` does not unmount the form (e.g., same-hash no-op), `allowOnceRef.current` stays `true` indefinitely on that mounted form instance. (`ALLOW_DISCARD_TRAVERSAL` resets it correctly on lines 466/470.) | Reset `allowOnceRef.current` cleanly after synchronous/no-op action or on subsequent dirty transition. |

### Low Findings

| ID | Location | Finding | Note |
| --- | --- | --- | --- |
| A-6 | `src/app/navigation.ts:463–472` | **`ALLOW_DISCARD_TRAVERSAL` returns `false` unconditionally** without checking `nextState?.ssbEntryId === internal.expectEntryId`. | Low practical risk under normal browser traversal; verifying `expectEntryId` tightens determinism. |
| A-7 | `src/features/trips/TripsAndFriendsView.tsx:314` & `src/app/AppShell.tsx:384` | **Two residual `push` calls on fallback/home buttons:** "Back to Trips" on Trip Not Found calls `onNavigateHash('#/trips')` instead of `replace`, and `SharedTripView` `onOpenAppHome` calls `navigateHash('#/trips')` instead of `replaceHash`. | Minor history-hygiene cleanup; does not affect tabs or trip dropdowns. |
| A-8 | `src/app/navigation.ts:74–82` | **Module-global singleton state** (`dirtyGuards`, `overlayStack`, `lastObservedState`); `requestAction` overwrites `pendingTraversalRef` unconditionally if called while another pending traversal exists; `useOverlayBackState` has no production caller yet. | Safe for single-SPA runtime; overlay hook will be wired in Stage 2 (`AmountCalculatorModal`). |
| A-9 | `tests/unit/tripsAndFriendsUi.test.tsx` | **Pre-existing non-blocking `act(...)` warnings** during test run. | Present in baseline prior to Stage 1; unrelated to navigation changes. |
| A-10 | `src/features/trips/TripDetailView.tsx` | **Pre-existing stale milestone copy** (`"Balances, settlements, and reports arrive in milestones M4–M5."`). | Explicitly deferred per Revision 3.1 Section 9.3. |
| A-11 | `vite build` output | **Bundle size warning:** `dist/assets/index-LTRW9MOK.js` is `1,347.09 kB` (`>500 kB`). | Pre-existing optimization item; unaffected by Stage 1. |

---

## 5. History-Stack & Navigation Verification Matrix

| Requirement / Scenario | Audit Result | Notes |
| --- | --- | --- |
| `ssbEntryId`, `ssbIndex`, `ssbHash`, `ssbOverlay` consistency | PASS | Matches Revision 3.1 schema (`navigation.ts:3–8`, `96–122`, `244–271`). |
| Clean navigation & same-hash no-op | PASS | Verified in `navigation.ts` and Test #2 / #11. |
| Dirty Back → Keep Editing | PASS | Preserves exact stack snapshot & form input (Test #3). |
| Dirty Back → Discard (zero duplicate entries) | PASS | Uses `history.go(-delta)` + `ALLOW_DISCARD_TRAVERSAL`; identical `hashes`/`entryIds` (Test #4). |
| Dirty Forward → Keep Editing & Discard | PASS | Both outcomes deterministic with identical `entryIds` (Test #6). |
| Repeated rapid Back presses | PASS | Bounded by `MAX_RESTORE_ATTEMPTS = 4`; no loop or silent discard (Test #5). |
| Stacked same-hash overlays above dirty form | PASS | Dismiss LIFO (`Overlay 2` → `Overlay 1`) before dirty guard fires (Test #7). |
| Untracked external history entry fallback | PASS | Handled safely without loop; `delta === 0` edge case noted in A-4 (Test #8). |
| Deep-link fallback at `ssbIndex === 0` | PASS | Replaces in place instead of exiting app (Test #10). |
| Root `#/trips` has zero Back trap | PASS | No synthetic `pushState` on root `popstate` (Test #10). |
| Tab & trip-dropdown `replace` navigation | PASS | Verified across `AppShell`, `ExpensesView`, `BalancesView`, `SettlementsView`, `ReportsView`; two fallback/home buttons noted in A-7. |
| `beforeunload` strictly while dirty | PASS | Attached only when `isDirty === true`; cleaned up on clean/unmount (Test #9). |

---

## 6. Expense Form & Lazy-Route Integration Verification

| Check | Result |
| --- | --- |
| Add Expense (`#/expenses/trip/:tripId/new`) & Edit Expense (`#/expenses/:expenseId/edit`) genuinely route-driven | PASS |
| Soft-deleted expense edit route shows read-only notice | PASS |
| `ExpenseForm` computes `isDirty` against frozen mount snapshot across all 9 fields | PASS |
| Keep Editing preserves entered form values | PASS |
| Successful save calls `allowLeaveOnce()` before `onLeaveAfterSave()` (no Discard dialog) | PASS |
| Validation & repository errors keep `isDirty === true` and never call `allowLeaveOnce()` | PASS |
| `requestIdRef` prevents stale rapid trip-switch data in all 4 views (`Expenses`, `Balances`, `Settlements`, `Reports`) | PASS |
| `AppShell.tsx:186–204` `retryLazyRoute` has explicit branches for all 6 `LazyRouteLoaders` keys (`backup`, `balances`, `expenses`, `reports`, `settlements`, `sharedTrip`) with zero fallthrough to `settlements` | PASS |
| 6-tab `APP_ROUTES` (`trips`, `expenses`, `balances`, `settlements`, `reports`, `backup`) preserved identically (`src/app/routes.ts:12–65`) | PASS |

---

## 7. Protected-File Verification (mtime Evidence Only)

> **Important Limitation:** No `.git` repository exists in `/app/applet`. Verification below reflects filesystem modification timestamps (`stat -c '%y %n'`) — **not** Git diff proof.

| Protected File | Timestamp (UTC) | Status (mtime-based) |
| --- | --- | --- |
| `src/data/database/schema.ts` | `2026-12-30 11:18:02` | Untouched baseline |
| `src/data/database/recoverySchema.ts` | `2026-12-30 11:18:02` | Untouched baseline |
| `src/data/repositories/dexieRepositories.ts` | `2026-12-30 11:18:02` | Untouched baseline |
| `src/data/repositories/interfaces.ts` | `2026-12-30 11:18:02` | Untouched baseline |
| `src/domain/expenses/moneyAndSplits.ts` | `2026-12-30 11:18:02` | Untouched baseline |
| `src/domain/balances/balanceEngine.ts` | `2026-12-30 11:18:02` | Untouched baseline |
| `src/domain/settlements/settlementEngine.ts` | `2026-12-30 11:18:02` | Untouched baseline |
| `src/domain/backup/backupV2Types.ts` | `2026-12-30 11:18:02` | Untouched baseline |
| `src/domain/backup/backupV2Validator.ts` | `2026-12-30 11:18:02` | Untouched baseline |
| `src/data/backup/restoreService.ts` | `2026-12-30 11:18:02` | Untouched baseline |
| `src/data/firebase/authService.ts` | `2026-12-30 11:18:02` | Untouched baseline |
| `src/data/cloud/cloudMappers.ts` | `2026-12-30 11:18:02` | Untouched baseline |
| `firebase-applet-config.json` | `2026-12-30 11:18:02` | Untouched baseline |
| `firestore.rules` | `2026-12-30 11:18:02` | Untouched baseline |
| `.env.example` | `2026-12-30 11:18:02` | Untouched baseline |
| `vercel.json` | `2026-12-30 11:18:02` | Untouched baseline |
| `package.json` | `2026-12-30 11:18:02` | Untouched baseline |
| `bun.lock` | `2026-12-30 11:18:02` | Untouched baseline |

Only the 12 Stage 1 files (`src/app/navigation.ts`, `routes.ts`, `AppShell.tsx`, `ExpenseForm.tsx`, `ExpensesPanel.tsx`, `ExpenseDetailView.tsx`, `ExpensesView.tsx`, `TripsAndFriendsView.tsx`, `BalancesView.tsx`, `SettlementsView.tsx`, `ReportsView.tsx`, `tests/unit/navigationAndBack.test.tsx`) carry newer timestamps (`2026-12-30 12:00:23` to `12:04:52 UTC`).

---

## 8. Fresh Verification Command Summary (`2026-12-30`)

| Command | Exit Code | Result |
| --- | --- | --- |
| `bun run lint` (`tsc --noEmit`) | `0` | Clean |
| `bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`) | `0` | Clean |
| `bun run build` (`vite build`) | `0` | Built in `2.26s` (`1736` modules; `dist/assets/index-LTRW9MOK.js 1,347.09 kB`) |
| `bun run test` (`vitest run`) | `0` | `26 passed (26)` files, `162 passed (162)` tests (`44.28s`) |

---

## 9. Conditions & Recommendations Prior to Owner Acceptance / Stage 2

- [ ] **Git verification (owner):** Compare the 12 Stage 1 files against the authoritative Git repository and confirm protected files have zero diff.
- [ ] **Manual device QA:** Test Android PWA gesture Back, dirty form Back/Forward Keep Editing & Discard, deep-link Back, and native browser tab-close `beforeunload` prompt.
- [ ] **Recommended small hardening pass (optional before Stage 2 or bundled cleanly):**
  - Fix **A-3**: memoize `resolveHashRoute(hash)` in `AppShell.tsx` (or depend on primitive subview fields) to stop redundant IndexedDB re-fetches.
  - Fix **A-4**: handle `delta === 0` with different `ssbEntryId` without falling through to `pushState`.
  - Fix **A-5**: reset `allowOnceRef.current` on no-op `in_app` / `external` Discard.
  - Optional **A-6 / A-7**: verify `expectEntryId` inside `ALLOW_DISCARD_TRAVERSAL` and switch the two fallback/home buttons to `replace`.
- [ ] **Formal Gate:** Do **not** create `stage-1-acceptance.md` or begin Stage 2 until the owner explicitly approves Stage 1.
