# SplitCircle — Stage 1.1 Remediation Report: Navigation Hardening

| Field | Value |
| --- | --- |
| Document | `docs/reports/upgrades/stage-1.1-remediation-report.md` |
| Stage | Stage 1.1 — Navigation Hardening (A-4 / A-5 Remediation & Lazy-Route Retry Tests) |
| Date | `2026-12-30` |
| Project Root | `/app/applet` |
| Git Status | **Not a Git repository** (`fatal: not a git repository` — no branch, commit SHA, or `git diff` available) |
| Design Baseline | Revision 3.1 Final Technical Design Review |
| Reference Reports | `stage-1-test-report.md`, `stage-1-audit-report.md`, `stage-1-findings-assessment.md` |
| Lifecycle Status | Implemented, Verified & Self-Audited; **Not Owner-Accepted** |
| Git Commit / Push / Deployment | Not Authorized / Not Performed |

---

## 1. Files Modified & Created

### Application & Test Files Modified (2 files only)
| File Path | Timestamp (UTC) | Purpose |
| --- | --- | --- |
| `src/app/navigation.ts` | `2026-12-30 12:42:08` | Fixed **A-4** (`same_slot` handling via `replaceState`), **A-5** (deterministic one-shot Discard permission + scoped async `back`/`go` tracking), and **A-6** (strict expected-entry matching in `ALLOW_DISCARD_TRAVERSAL`). |
| `tests/unit/navigationAndBack.test.tsx` | `2026-12-30 12:42:41` | Added explicit async `popstate` queue to `SimulatedHistory`, fixed misleading Test #13 title, and added **17 new regression tests** (2 A-4, 9 A-5, 6 parameterized lazy-route retries). |

### Production Files Confirmed Untouched
- `src/app/AppShell.tsx` (`2026-12-30 12:00:58 UTC` — Stage 1 mtime, no genuine retry defect found)
- `src/app/routes.ts` (`2026-12-30 12:00:23 UTC` — Stage 1 mtime, 6-tab `APP_ROUTES` unchanged)
- `tests/unit/routeErrorBoundary.test.tsx` (`2026-12-30 11:18:02 UTC` — baseline mtime, all 4 tests preserved)
- All 18 protected domain/DB/backup/Firebase/config/package files (`2026-12-30 11:18:02 UTC` — see `stage-1.1-audit-report.md`)

### Documentation Created / Updated
- Created: `docs/reports/upgrades/stage-1.1-remediation-report.md`
- Created: `docs/reports/upgrades/stage-1.1-test-report.md`
- Created: `docs/reports/upgrades/stage-1.1-audit-report.md`
- Updated (addendum only): `docs/reports/upgrades/stage-1-findings-assessment.md`
- Updated (addendum only): `docs/reports/upgrades/stage-1-test-report.md`

---

## 2. A-4 Remediation: Same `ssbIndex`, Different `ssbEntryId`

- **Root Cause:** In `src/app/navigation.ts`, Step 5 of `onPopState` checked `delta === 0 && nextState.ssbEntryId === formEntry.ssbEntryId` and `if (delta !== 0)`. A tracked `popstate` with `delta === 0` and a different `ssbEntryId` silently fell through into Step 6 (the untracked fallback), which executed `window.history.pushState(formEntry, '', formEntry.ssbHash)` — truncating forward history and risking duplicate entries.
- **Fix Applied:**
  1. Added `{ readonly kind: 'same_slot'; readonly targetHash: string }` to `PendingTraversal`.
  2. Handled `if (delta === 0)` explicitly inside Step 5 (never falls through to Step 6):
     - Computes `targetHash = normalizeHash(nextState.ssbHash || rawHash)`.
     - Records `pendingTraversalRef.current = { kind: 'same_slot', targetHash }` if none is already pending.
     - Calls **`window.history.replaceState(formEntry, '', formEntry.ssbHash)`** in place — zero `pushState`, zero forward-history truncation, zero `history.go(0)` reload.
     - Updates `lastObservedState = formEntry` and opens `ConfirmDialog`.
  3. On **Keep Editing:** `keepEditing()` leaves `formEntry` restored in place with all typed draft values and forward entries intact.
  4. On **Discard (`pending.kind === 'same_slot'`):**
     - **Same-hash variant (`targetHash === formEntry.ssbHash`):** Keeps user on the form, clears `allowOnceRef.current = false`, leaves dirty-form guard and `beforeunload` fully armed.
     - **Different-hash variant:** Navigates via `navigateReplace(pending.targetHash)` inside `try { allowOnceRef.current = true; navigateReplace(pending.targetHash); } finally { allowOnceRef.current = false; }` — zero duplicate slot underneath, zero `pushState`, zero stale permission.

---

## 3. A-5 Remediation: One-Shot Discard Permission Lifecycle

- **Root Cause:** `confirmDiscard()` previously set `allowOnceRef.current = true` unconditionally before confirming whether a pending traversal existed or actually initiated navigation, and never reset it for `!pending`, `external`, or `in_app` Discards. Any no-op or throwing action left all four unsaved-changes guards permanently disabled.
- **Fix Applied:**
  1. **No pending action (`!pending`):** Returns immediately without touching `allowOnceRef.current` — guard and `beforeunload` stay armed.
  2. **External Discard (`pending.kind === 'external'`):** Executes `navigateReplace(pending.targetHash)` (strictly synchronous) inside `try { allowOnceRef.current = true; ... } finally { allowOnceRef.current = false; }`. Same-hash no-op, successful nav, and thrown error all leave zero stale permission.
  3. **Same-slot Discard (`pending.kind === 'same_slot'`):** Same-hash stays armed; different-hash uses the same synchronous `try/finally` around `navigateReplace`.
  4. **In-app Discard (`pending.kind === 'in_app'`):**
     - Scoped strictly to the synchronous execution of `pending.action()` (restored unconditionally in `finally`, preserving own-property vs. prototype status): wraps `history.back` and `history.go`.
     - If `pending.action()` invokes `history.back()` or `history.go(delta)` (integer `delta !== 0`), `armExpectedPop(delta)` records `ALLOW_DISCARD_TRAVERSAL` **before** calling the underlying native/simulator method, capturing `expectIndex = current.ssbIndex + delta` (`expectEntryId: null`). Guarded by `!initiatedAsyncPop` so `SimulatedHistory.back()` delegating to `history.go(-1)` arms only once.
     - In `finally`, `allowOnceRef.current` is **always** reset to `false`. `internalGuardRef.current` is cleared whenever `!initiatedAsyncPop || actionThrew`.
     - Result:
       - Synchronous navigation success → zero stale `allowOnceRef`.
       - Synchronous no-op (e.g., same-hash `navigateReplace`) → guard & `beforeunload` stay armed.
       - Thrown action → exception propagates, guard & `beforeunload` re-armed.
       - Asynchronous `history.back()` / `history.go(delta)` → `ALLOW_DISCARD_TRAVERSAL` permits **exactly** the expected `popstate` (even ticks later in real browsers!) without reopening the Discard dialog, and without leaving `allowOnceRef` stuck `true`.
  5. **Tracked Back/Forward Discard (`pending.kind === 'tracked'`):** Sets `internalGuardRef.current = { mode: 'ALLOW_DISCARD_TRAVERSAL', expectEntryId: pending.targetEntryId, expectIndex: null }` and calls `window.history.go(pending.delta)` without setting `allowOnceRef.current = true` at all.

### Asynchronous `popstate` & Expected-Entry Matching (also resolves A-6)
Step 1 of `onPopState` now checks:
- `matchesEntryId`: `internal.expectEntryId !== null && nextState !== null && nextState.ssbEntryId === internal.expectEntryId`
- `matchesIndex`: `internal.expectEntryId === null && internal.expectIndex !== null && nextState !== null && nextState.ssbIndex === internal.expectIndex`

It always clears `internalGuardRef.current = null` and `allowOnceRef.current = false` (one-shot), returns `false` **only** when `matchesEntryId || matchesIndex`, and otherwise **falls through** to Steps 3–6 so unrelated `popstate` events can **never** bypass the dirty guard.

---

## 4. Lazy-Route Retry Coverage

No production defect was found in `src/app/AppShell.tsx` (`retryLazyRoute` already contained explicit branches for all 6 keys). In `tests/unit/navigationAndBack.test.tsx`:
- Corrected misleading Test #13 title from `reports and sharedTrip` → `retryLazyRoute recovers reports explicitly without falling through to settlements`.
- Added parameterized `it.each` coverage across **all 6 route keys** (`backup`, `balances`, `expenses`, `reports`, `settlements`, `sharedTrip` at `#/share/tok-123`).
- Preserved all 4 existing tests in `tests/unit/routeErrorBoundary.test.tsx` untouched.

---

## 5. Findings Disposition

| Finding | Status After Stage 1.1 |
| --- | --- |
| **A-4** (`delta === 0`, different `ssbEntryId`) | **FIXED & TESTED** (2 regression tests) |
| **A-5** (`allowOnceRef` stuck `true` after no-op Discard) | **FIXED & TESTED** (9 regression tests incl. async `back`/`go` & unrelated `popstate`) |
| **A-6** (`ALLOW_DISCARD_TRAVERSAL` unconditional `return false`) | **FIXED & TESTED** (resolved inside A-5 Step 1 strict matching) |
| Lazy-retry test gap (`backup`, `balances`, `expenses`, `sharedTrip`, `settlements`) & misleading title | **FIXED & TESTED** (6/6 parameterized retry tests + corrected title) |
| **A-1** (No `.git` metadata in `/app/applet`) | **UNRESOLVED (Environment limitation)** |
| **A-2** (Real-device PWA Back / native `beforeunload` QA) | **UNRESOLVED (Pending manual QA)** |
| **A-3** (Unstable `subView` object identity causing redundant DB reads) | **UNRESOLVED (Out of Stage 1.1 scope)** |
| **A-7 / A-8 / A-9 / A-10 / A-11** (Low findings) | **UNRESOLVED / Deferred (Out of Stage 1.1 scope)** |

> **Owner Acceptance Gate:** Stage 1 (including Stage 1.1) is **not formally accepted**. `stage-1-acceptance.md` has intentionally not been created.
