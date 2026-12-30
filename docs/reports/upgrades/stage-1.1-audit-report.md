# SplitCircle — Stage 1.1 Verification Audit Report

| Field | Value |
| --- | --- |
| Document | `docs/reports/upgrades/stage-1.1-audit-report.md` |
| Stage | Stage 1.1 — Navigation Hardening (A-4 / A-5 Remediation & Lazy-Route Retry Tests) |
| Date | `2026-12-30` |
| Project Root | `/app/applet` |
| Git Repository Status | **No `.git` directory** (`fatal: not a git repository` — branch, commit, and `git diff` unavailable) |
| Scope | Stage 1.1 verification (same-session post-implementation audit; **not** independent external review) |
| Verdict | **CONDITIONAL PASS** |
| Owner Acceptance Status | **Pending** (`stage-1-acceptance.md` intentionally omitted) |

---

## 1. Executive Summary

Stage 1.1 resolves **A-4**, **A-5**, **A-6**, and the **lazy-route retry test gap** (plus the misleading Test #13 title) cleanly within 2 files (`src/app/navigation.ts` and `tests/unit/navigationAndBack.test.tsx`). All 5 fresh verification commands exited `0` (`26/26` files, `179/179` tests; `vite build` `1.74s`; `tsc --noEmit` & `typecheck:tests` clean).

Verdict remains **`CONDITIONAL PASS`** strictly because:
1. `/app/applet` has no `.git` metadata (**A-1** — protected-file preservation is mtime-based only).
2. Real-device mobile/PWA Back gesture and native `beforeunload` UI remain unverified (**A-2**).
3. Stage 1 Finding **A-3** (unstable `subView` identity causing redundant DB re-fetches) and Low findings **A-7..A-11** were intentionally out of Stage 1.1 scope.

---

## 2. Stage 1.1 Change & Scope Verification

| Check | Result |
| --- | --- |
| Only `src/app/navigation.ts` and `tests/unit/navigationAndBack.test.tsx` modified for Stage 1.1 | PASS (verified by mtime: `12:42:08` & `12:42:41 UTC`) |
| `src/app/AppShell.tsx` and `src/app/routes.ts` untouched since Stage 1 | PASS (`12:00:58` & `12:00:23 UTC`) |
| `tests/unit/routeErrorBoundary.test.tsx` untouched from baseline | PASS (`11:18:02 UTC`) |
| Zero Stage 2–6 features started (no Calculator, Cash Pool, payment modes, Backup v3, or migrations) | PASS |
| Zero dependencies installed | PASS (`package.json` & `bun.lock` at `11:18:02 UTC`) |
| `A-4` never falls through to `pushState`, never truncates forward entries, never calls `history.go(0)` | PASS |
| `A-5` never disarms on `!pending`, resets on sync/no-op/throwing actions, handles async `history.back()`/`go(delta)` cleanly without timers | PASS |
| `A-6` (`ALLOW_DISCARD_TRAVERSAL`) enforces strict expected `ssbEntryId` / `ssbIndex` matching and blocks unrelated `popstate` | PASS |
| Lazy-route retry matrix covers all 6 `LazyRouteLoaders` keys including `sharedTrip` at `#/share/tok-123` | PASS |
| Misleading Test #13 title corrected | PASS |

---

## 3. Protected-File Verification (mtime Evidence Only)

> **Evidence Limitation (A-1):** No `.git` directory exists in `/app/applet`. All timestamps below were captured via `stat -c '%y %n'` on `2026-12-30` after Stage 1.1 edits.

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

---

## 4. Open Items & Known Limitations

- **A-1 (Unavailable Evidence):** Verify diff inside the owner's authoritative Git repository before committing/pushing/deploying.
- **A-2 (Manual QA Required):** Verify Android PWA Back gesture, dirty form Back/Forward Discard & Keep Editing, and native `beforeunload` UI in real browsers.
- **A-3 (Out of Stage 1.1 Scope):** Unstable `subView` object identity from `resolveHashRoute(hash)` in `AppShell.tsx` can trigger redundant IndexedDB reads on unrelated shell re-renders.
- **A-7 / A-8 / A-9 / A-10 / A-11 (Low / Pre-existing):** Residual push calls on two fallback/home buttons, module-global singleton state (`useOverlayBackState` awaits Stage 2 caller), baseline `act(...)` warnings in `tripsAndFriendsUi.test.tsx`, deferred `TripDetailView.tsx` milestone copy, and baseline `>500 kB` Vite chunk warning.
- **Note on `in_app` scoped `history.back`/`go` wrapper:** `confirmDiscard()` temporarily intercepts `window.history.back`/`go` solely during the synchronous execution of `pending.action()` and restores both (respecting own-property vs. prototype) inside `finally`. This keeps the `requestNavigation` signature unchanged while reliably detecting both `navigateBackOrFallback` and direct `history.back()`/`go(delta)` calls. Note that `history.forward()` called directly inside `pending.action()` in native browsers is not separately wrapped (outside Stage 1.1's `back()`/`go()` requirement).

---

## 5. Gate Status
- **Stage 1.1 complete.**
- **Stopped awaiting owner review, optional A-3 disposition, manual QA, and explicit acceptance before Stage 2.**
