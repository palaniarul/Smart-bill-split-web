# SplitCircle — Stage 1.1 Test Report: Navigation Hardening

| Field | Value |
| --- | --- |
| Document | `docs/reports/upgrades/stage-1.1-test-report.md` |
| Stage | Stage 1.1 — A-4 / A-5 Remediation & Lazy-Route Retry Test Coverage |
| Date | `2026-12-30` |
| Environment | Linux container, Bun + Vitest v5.1.2 (`jsdom`), TypeScript `tsc`, Vite v8.4.6 |
| Overall Automated Result | **PASS** (all 5 commands exited `0`) |
| Manual / Real-Device QA | **NOT VERIFIED** (jsdom simulation does not prove real-browser behavior) |

---

## 1. Original Stage 1 vs. Fresh Stage 1.1 Totals

| Metric | Original Stage 1 (`stage-1-test-report.md`) | Stage 1.1 Fresh Run (`2026-12-30`) | Delta |
| --- | --- | --- | --- |
| Test Files Passed | 26 | 26 | 0 |
| Tests Passed | 162 | 179 | **+17** |
| `navigationAndBack.test.tsx` Tests | 14 | 31 | **+17** |
| `routeErrorBoundary.test.tsx` Tests | 4 | 4 | 0 (preserved) |
| Failed Tests | 0 | 0 | 0 |

---

## 2. Fresh Command Execution Results (`2026-12-30`)

| Command | Exit Code | Actual Output Summary | Warnings / Notes |
| --- | --- | --- | --- |
| `bun run test tests/unit/navigationAndBack.test.tsx tests/unit/routeErrorBoundary.test.tsx` (pre-edit baseline) | `0` | `2 passed (2)` files, `18 passed (18)` tests (`6.86s`) | Baseline confirmed before edits (`14` + `4`). |
| `bun run lint` (`tsc --noEmit`) | `0` | Clean; zero errors | None |
| `bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`) | `0` | Clean; zero errors | None |
| `bun run test tests/unit/navigationAndBack.test.tsx tests/unit/routeErrorBoundary.test.tsx` (targeted Stage 1.1) | `0` | `2 passed (2)` files, `35 passed (35)` tests (`9.90s`) | `31` in `navigationAndBack.test.tsx`, `4` in `routeErrorBoundary.test.tsx`. |
| `bun run test` (full suite) | `0` | `26 passed (26)` files, `179 passed (179)` tests (`46.19s`) | Pre-existing React `act(...)` warnings in `tests/unit/tripsAndFriendsUi.test.tsx`. |
| `bun run build` (`vite build`) | `0` | `1736` modules transformed, built in `1.74s`; `dist/assets/index-B23j3wzU.js 1,348.18 kB │ gzip: 390.45 kB` | Pre-existing `>500 kB` chunk size warning from `vite-reporter`. |

---

## 3. New Stage 1.1 Regression Tests (`tests/unit/navigationAndBack.test.tsx`)

All 17 new tests live under `describe('Stage 1.1 — A-4, A-5 Remediation & Lazy-Route Retry Coverage', ...)`:

### A-4 Remediation (2 tests)
| # | Test Name | Status |
| --- | --- | --- |
| 1 | `A-4: same ssbIndex with different ssbEntryId and different hash restores in place without pushState or truncation` | PASS |
| 2 | `A-4: same ssbIndex with different ssbEntryId and same hash restores in place and keeps dirty guard armed after Discard` | PASS |

### A-5 Remediation & Async `popstate` (9 tests)
*Test harness extended with opt-in `SimulatedHistory.asyncPopState` queue (`flushNextPopState`, `flushAllPopStates`, `pendingPopCount`) to model deferred browser `popstate` dispatch explicitly without `setTimeout`.*

| # | Test Name | Status |
| --- | --- | --- |
| 3 | `A-5: confirmDiscard() with no pending action does not disarm guard or beforeunload` | PASS |
| 4 | `A-5: external same-hash Discard keeps dirty guard, beforeunload, and subsequent edits protected` | PASS |
| 5 | `A-5: in-app same-hash no-op Discard re-arms guard, beforeunload, and subsequent edits` | PASS |
| 6 | `A-5: in-app navigation action that throws re-arms guard and beforeunload` | PASS |
| 7 | `A-5: successful synchronous in-app navigation clears stale one-shot permission` | PASS |
| 8 | `A-5: asynchronous history.back() Discard permits its single expected popstate without double prompt` | PASS |
| 9 | `A-5: asynchronous history.go(-2) Discard permits only its expected destination index` | PASS |
| 10 | `A-5: tracked Discard consumes permission only on the expected entry and blocks unrelated popstate` | PASS |
| 11 | `A-5: expected tracked Discard popstate consumes permission exactly once` | PASS |

### Lazy-Route Retry Coverage Matrix (6 parameterized tests)
*(Original Test #13 title also corrected to `retryLazyRoute recovers reports explicitly without falling through to settlements`.)*

| # | Route Key | Initial Hash | Unrelated Loader Asserted `0` Calls | Target Loader Calls | Boundary Match | Status |
| --- | --- | --- | --- | --- | --- | --- |
| 12 | `backup` | `#/backup` | `settlements` | `2` | `backup` | PASS |
| 13 | `balances` | `#/balances` | `settlements` | `2` | `balances` | PASS |
| 14 | `expenses` | `#/expenses` | `settlements` | `2` | `expenses` | PASS |
| 15 | `reports` | `#/reports` | `settlements` | `2` | `reports` | PASS |
| 16 | `settlements` | `#/settlements` | `reports` | `2` | `settlements` | PASS |
| 17 | `sharedTrip` | `#/share/tok-123` | `settlements` | `2` | `shared_trip` → `retryLazyRoute('sharedTrip')` | PASS |

---

## 4. Test Limitations & Unavailable Evidence
- **jsdom vs. real browsers:** Explicit async `popstate` queueing tests our state machine ordering deterministically, but **does not** prove real-browser WebView history coalescing, bfcache restores, or Android PWA Back gesture behavior.
- **Native `beforeunload` UI:** Event cancellation (`event.defaultPrevented === true`) is verified; actual browser tab-close/reload prompt UI cannot be exercised in jsdom.
- **No Git history proof:** `/app/applet` lacks `.git`; test outputs confirm runtime behavior, not Git diff isolation.
- **Pre-existing warnings:** `act(...)` warnings in `tests/unit/tripsAndFriendsUi.test.tsx` and Vite `>500 kB` chunk warning remain unchanged from baseline.
