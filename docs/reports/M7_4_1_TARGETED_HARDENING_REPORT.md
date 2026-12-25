# M7.4.1 Targeted Release Hardening Report — Smart Split Bills

**Date:** 2026-12-25  
**Scope Executed:** **M7.4.1 ONLY — Remediation of Audit Findings `M-01` and `M-02` + Regression Tests**  
**Prior Audit:** `docs/reports/M7_1_TO_M7_4_INDEPENDENT_AUDIT_REPORT.md` (`ACCEPT WITH CONDITIONS`)  
**Status:** Complete — Awaiting Owner Review (**M7.1–M7.4 NOT claimed formally accepted; M7.5 and M7.6 NOT started**)

---

## 1. Exact Files Changed

### Created
- `src/app/swUpdateSafety.ts` — Pure update-reload safety policy helper (`evaluateSwUpdateSafety`, `SW_UPDATE_BLOCK_MESSAGES`).
- `src/app/RouteErrorBoundary.tsx` — Route-level `ErrorBoundary` with capped manual retries (`MAX_ROUTE_RETRIES = 2`), error logging, automatic reset on route change, and M-01 reload guard integration.
- `tests/unit/swUpdateSafety.test.tsx` — 5 regression tests covering M-01 policy and live `AppShell` + `BackupView` flows.
- `tests/unit/routeErrorBoundary.test.tsx` — 4 regression tests covering M-02 lazy loading, rejection fallback, intact navigation shell, manual retry recovery, retry cap, and M-01 reload guard integration.
- `docs/reports/M7_4_1_TARGETED_HARDENING_REPORT.md` — This report.

### Modified
- `src/features/backup/BackupView.tsx` — Added optional `BackupOperationState` / `onOperationStateChange` prop; notifies synchronously in `try`/`finally` around `service.executeRestore(...)` and `service.replayRecovery(...)`. Zero changes to `restoreService.ts` or transaction logic.
- `src/app/AppShell.tsx` — Added live `operationStateRef` + `recoveryStatusRef`, computed `swUpdateSafety`, guarded `"Reload to Update"` button and click handler, added explanatory `#sw-update-blocked-reason` message, propagated `onSwReloadSafetyChange`, introduced retryable `LazyRouteLoaders` + `retryLazyRoute`, and wrapped all 5 lazy routes in `<RouteErrorBoundary>` + `<Suspense>` inside `<main>`.
- `src/app/App.tsx` — Passed live `isReloadSafeRef` into `useServiceWorkerUpdate()`; checked safety synchronously before posting `{ type: 'SKIP_WAITING' }` **and** again inside `controllerchange` (clearing `reloadTriggeredRef.current` instead of reloading if state became unsafe).
- `docs/ROADMAP.md` — Added M7.4.1 entry and kept M7.1–M7.4 unaccepted / M7.5–M7.6 unstarted.
- `docs/CHANGELOG.md` — Logged M7.1–M7.4 audit and M7.4.1 remediation.

### Explicitly Untouched
- `src/app/ErrorBoundary.tsx`, `src/data/database/schema.ts`, `src/data/database/recoverySchema.ts`, `src/data/coordination/ledgerCoordinator.ts`, `src/data/backup/restoreService.ts`, `src/data/repositories/**`, `src/domain/**`, `package.json`, `bun.lock`, `capacitor.config.ts`, `public/sw.js`, `vercel.json`, `.github/workflows/ci.yml`.

---

## 2. M-01 — Safe Service Worker Update (Root Cause & Fix)

- **Root Cause:** `restoreBusy` and `replayBusy` existed only as local state inside `BackupView.tsx`. `AppShell.tsx` enabled `"Reload to Update"` unconditionally whenever a waiting worker existed, and `useServiceWorkerUpdate()` in `App.tsx` called `window.location.reload()` on `controllerchange` without checking active restore/replay or recovery barrier/metadata states.
- **Fix:**
  1. Added pure `evaluateSwUpdateSafety()` in `src/app/swUpdateSafety.ts` blocking reloads for:
     - `restore_in_progress`
     - `replay_in_progress`
     - `recovery_required`
     - `metadata_unavailable`
     while permitting reloads in `'ok'` and `'stale_session'` states when no operation is running.
  2. Exposed `onOperationStateChange` from `BackupView.tsx` using synchronous start / `finally` cleanup (NOT reset on unmount, so navigating away during an in-flight restore keeps the guard engaged until the promise settles).
  3. Kept live refs (`operationStateRef`, `recoveryStatusRef`, `isReloadSafeRef`) synchronized in `AppShell.tsx` and `App.tsx` to eliminate stale-closure races:
     - `handleApplySwUpdate()` re-checks safety synchronously before invoking `onApplySwUpdate`.
     - `applyUpdate()` re-checks `isReloadSafeRef.current` before sending `{ type: 'SKIP_WAITING' }`.
     - `onControllerChange()` re-checks `isReloadSafeRef.current` before calling `window.location.reload()`; if unsafe at that instant, it clears `reloadTriggeredRef.current = false` and does not reload.
  4. Rendered the specific block explanation inside the update banner (`#sw-update-blocked-reason`, linked via `aria-describedby`), disabled the button while unsafe, and automatically re-enabled it once the app returns to a safe state.
  5. Preserved explicit user consent before `SKIP_WAITING`, durable recovery barriers, and all restore/replay transaction logic.

---

## 3. M-02 — Lazy Route Error Recovery (Root Cause & Fix)

- **Root Cause:** All 5 lazy-loaded routes (`Expenses`, `Balances`, `Settlements`, `Reports`, `Backup`) were wrapped only in `<Suspense>` with no route-level `ErrorBoundary`. Any dynamic import rejection (offline uncached chunk or post-deploy hash mismatch) bubbled up to the global `ErrorBoundary` in `src/app/App.tsx`, hiding the desktop rail, header, and mobile bottom bar.
- **Fix:**
  1. Created `src/app/RouteErrorBoundary.tsx` wrapping each lazy route inside `<main>` so navigation remains mounted and usable.
  2. Explicitly logs every caught error via `console.error` (never silently swallows).
  3. Displays a clear recovery card (`role="alert"`) with the error message, guidance for offline/post-deploy errors, a manual **Retry** button, and a **Reload Page** button (`min-h-[48px]`).
  4. Implemented retryable `React.lazy()` replacement in `AppShell.tsx` (`retryLazyRoute`) so clicking Retry invokes the dynamic `import()` again instead of re-throwing React's permanently cached rejection.
  5. Capped manual retries at **`MAX_ROUTE_RETRIES = 2`** with zero automatic retry loops; switching to another route automatically resets the error state and retry counter.
  6. Wired M-01 reload safety into the route fallback's `Reload Page` button (`reloadDisabled` + `reloadBlockedMessage`).
  7. Preserved the existing global `src/app/ErrorBoundary.tsx` untouched for genuine application-wide errors.

---

## 4. New Regression Tests & Results

### `tests/unit/swUpdateSafety.test.tsx` (5/5 passed)
1. Pure `evaluateSwUpdateSafety()` allows `'ok'` / `'stale_session'` and blocks `restore_in_progress`, `replay_in_progress`, `recovery_required`, and `metadata_unavailable`.
2. Normal safe update: button enabled, click calls `onApplySwUpdate`.
3. Update during active restore (deferred promise): button disabled, clear restore message shown, `onSwReloadSafetyChange` reports `false`, click ignored; after pre-barrier failure settles back to `'ok'`, button re-enables and click succeeds.
4. Recovery required + active replay (deferred promise): blocked on `recovery_required`, switches to `replay_in_progress` message during replay, remains disabled, and re-enables once replay completes and recovery status returns to `'ok'`.
5. Recovery metadata unavailable: button disabled, metadata-unavailable explanation shown, click ignored.

### `tests/unit/routeErrorBoundary.test.tsx` (4/4 passed)
1. Successful lazy route loading renders cleanly inside `AppShell` with navigation intact.
2. Lazy import rejection displays route-level `role="alert"` fallback, logs via `console.error`, does NOT trigger global `"Something went wrong"` screen, keeps navigation shell mounted, and recovers when navigating to `Trips`.
3. Manual retry recovery succeeds when the second dynamic import resolves (`loader` called exactly twice).
4. Capped retry limit (`MAX_ROUTE_RETRIES = 2`) prevents infinite loops (`loader` called strictly 3 times: 1 initial + 2 manual retries), disables Retry with limit message, and respects M-01 reload guard when `recovery_required`.

---

## 5. Full Verification Results

| Command | Exit Code | Result |
|---|---|---|
| `bun run lint` (`tsc --noEmit`, `"strict": true`) | **0** | Clean — 0 errors |
| `bun run typecheck:tests` (`tsconfig.test.json`, after final test fix) | **0** | Clean — 0 errors |
| `bun run test` | **0** | **23/23 test files, 139/139 tests passed** (40.54s; `swUpdateSafety.test.tsx` also re-verified after `ValidatedRestorePlan` fixture type fix: 1/1 file, 5/5 tests passed in 2.66s) |
| `bun run test:integrity` | **0** | **2/2 test files, 21/21 tests passed** (6.86s) |
| `bun run build` (`vite build`) | **0** | Built in **1.22s**; 0 `__dirname` warnings |

*Note on bundle sizes:* `dist/assets/index-3javveiV.js` is `719.58 kB` (`203.86 kB` gzip; +`8.21 kB` raw / +`1.56 kB` gzip vs M7.4 due to `RouteErrorBoundary` and `swUpdateSafety`); `BackupView-ZvukMIhl.js` is `28.23 kB` (`6.36 kB` gzip).

*Minor test fixture fix during verification:* Initial `bun run typecheck:tests` flagged an extraneous `envelope` property in `makePlan()` inside the newly created `tests/unit/swUpdateSafety.test.tsx`; aligned it with `ValidatedRestorePlan` (`formatId`, no `envelope`), after which `bun run typecheck:tests` and `bun run test tests/unit/swUpdateSafety.test.tsx` both exited 0. No production code was altered after the full `lint`, `test`, `test:integrity`, and `build` runs.

---

## 6. M6 Invariants Confirmed Intact

- Dexie production schema remains **`v2`** with the exact **7 approved stores** (`trips`, `friends`, `tripFriends`, `categories`, `expenses`, `expenseParticipants`, `settlements`).
- `RecoveryDatabase` remains **`v1`** (`smart-split-bills-recovery-db`).
- Backup Format v2 unchanged.
- All **18 ordinary mutation paths** remain coordinated (`coordinationCoverageAudit.test.ts` passed **3/3**).
- Web Locks and recovery metadata checks remain fail-closed (`ledgerCoordinator.ts` and `restoreService.ts` untouched).
- M3–M5 financial logic untouched (`bun run test:integrity` passed **21/21**).
- Zero unrelated dependencies added; **Bun** (`bun.lock`) only; Android config untouched.

---

## 7. Remaining Limitations (Not Addressed in M7.4.1)

- Live multi-tab browser verification of the `SKIP_WAITING` + `RouteErrorBoundary` UX and live Vercel HTTPS/CSP validation remain deferred to **M7.6**.
- Capacitor Android workspace and physical-device verification remain deferred to **M7.5**.
- Remaining Low/Informational audit items (`M-03` entry bundle >500 kB, `L-01` direct `useServiceWorkerUpdate` & `Browser Storage Status` tests, `L-02` `Clear` button height & redundant `aria-live`, `L-03` `form-action 'self'`, `L-04` React `act()` warnings in `tripsAndFriendsUi.test.tsx`, `I-01` no `.git`, `I-03` unused template deps, `I-04` ESLint packages) were intentionally left outside M7.4.1 strict scope.
- **Note on `BackupView` existing post-completion reload:** Once `executeRestore`/`replayRecovery` resolves successfully and finalizes in recovery DB, `BackupView` continues to call `service.reloadApp()` as required by M6.3.3.
