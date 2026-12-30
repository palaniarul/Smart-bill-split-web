# SplitCircle — Stage 1 Medium Findings & Lazy-Retry Test Assessment

| Field | Value |
| --- | --- |
| Document | `docs/reports/upgrades/stage-1-findings-assessment.md` |
| Date | `2026-12-30` |
| Mode | **Read-Only Investigation** (zero application code or test changes made) |
| Reference Audit | `docs/reports/upgrades/stage-1-audit-report.md` (Findings `A-4`, `A-5`, and Test Coverage Note) |
| Inspected Source Files | `src/app/navigation.ts`, `src/app/AppShell.tsx`, `src/app/routes.ts`, `src/features/expenses/ExpenseForm.tsx`, `src/features/expenses/ExpensesView.tsx`, `tests/unit/navigationAndBack.test.tsx`, `tests/unit/routeErrorBoundary.test.tsx` |
| Implementation Status | **Not Authorized** — awaiting owner review and authorization |
| Stage 2 / Git Push / Deployment | Not Started / Not Authorized |

---

## 1. Executive Summary

| Item | Classification | Real-App Reachability | Priority |
| --- | --- | --- | --- |
| **Finding A-4:** `delta === 0` with different `ssbEntryId` (`src/app/navigation.ts:522–558`) | **Genuine defensive / invariant defect** | Not reachable through standard in-app UI navigation; reachable via external/extension `history.replaceState`, direct `navigateReplace` bypassing `runWithUnsavedGuard`, or synthetic/corrupted `PopStateEvent` state. | Low–Medium (fix cleanly alongside A-5 if doing a Stage 1 hardening patch) |
| **Finding A-5:** `allowOnceRef` stuck `true` after no-op Discard (`src/app/navigation.ts:414–442`) | **Genuine defect** (especially on `external` same-hash Discard, `!pending`, and non-unmounting `in_app` actions) | Directly reachable via untracked same-hash `popstate`/`hashchange` (or chained from A-4), or any `requestNavigation(action)` whose action returns without unmounting. **Contains a critical async-`popstate` trap** if fixed naively. | **Medium (recommended fix before Stage 2)** |
| **Lazy-retry test coverage:** `backup`, `balances`, `expenses`, `sharedTrip` | **Coverage gap** (plus **misleading test title** for `sharedTrip`) | `backup` is already tested for retry recovery (without a `settlements` non-fallthrough assertion). `reports` is tested with non-fallthrough assertion. `balances`, `expenses`, `sharedTrip`, and `settlements` have **zero** explicit retry tests. | Small test-only addition |

---

## 2. Finding 1 (A-4): `delta === 0` with a Different `ssbEntryId`

### 2.1 Inspected Implementation (`src/app/navigation.ts`)
- Mount capture (`lines 381–384`): `formEntryRef.current = ensureInitialHistoryState();` stores `{ ssbEntryId, ssbIndex, ssbHash, ssbOverlay }`.
- `onPopState` Step 5 & Step 6 (`lines 521–558`):
  ```ts
  // 5. Tracked Back/Forward leaving the dirty form slot.
  if (formEntry && nextState) {
    const delta = nextState.ssbIndex - formEntry.ssbIndex;
    if (delta === 0 && nextState.ssbEntryId === formEntry.ssbEntryId) {
      return false;
    }

    if (delta !== 0) {
      if (!pendingTraversalRef.current) {
        pendingTraversalRef.current = {
          kind: 'tracked',
          delta,
          targetEntryId: nextState.ssbEntryId,
          targetHash: nextState.ssbHash,
        };
      }
      internalGuardRef.current = {
        mode: 'RESTORING_FORM',
        expectEntryId: formEntry.ssbEntryId,
        attempts: 1,
      };
      window.history.go(-delta);
      return true;
    }
  }

  // 6. Untracked entry fallback (missing ssbIndex/ssbEntryId).
  if (formEntry) {
    const targetHash = normalizeHash(rawHash);
    if (!pendingTraversalRef.current) {
      pendingTraversalRef.current = { kind: 'external', targetHash };
    }
    window.history.pushState(formEntry, '', formEntry.ssbHash);
    lastObservedState = formEntry;
    setConfirmOpen(true);
    return true;
  }
  ```

### 2.2 Exact Execution Path
1. A dirty form mounts at `formEntry = { ssbEntryId: 'ssb-A', ssbIndex: k, ssbHash: H_form, ssbOverlay: null }`.
2. A `popstate` fires with `nextState = { ssbEntryId: 'ssb-B', ssbIndex: k, ssbHash: H_target, ssbOverlay: null }` (same `ssbIndex`, different `ssbEntryId`).
3. `handleGlobalPopState` (`line 177`) delegates to `activeGuard.onPopState(nextState, rawHash, previousState)`.
4. Step 1 (`463–472`) skipped: no `ALLOW_DISCARD_TRAVERSAL`.
5. Step 2 (`475–504`) skipped: no `RESTORING_FORM`.
6. Step 3 (`507–509`) skipped: form is dirty and `allowOnceRef.current === false`.
7. Step 4 (`512–519`) skipped: `nextState.ssbEntryId !== formEntry.ssbEntryId`.
8. Step 5 (`522–546`):
   - `delta = k - k = 0`.
   - Line 524 (`delta === 0 && nextState.ssbEntryId === formEntry.ssbEntryId`) is `false`.
   - Line 528 (`delta !== 0`) is `false`.
   - Control silently **falls through** out of the tracked block.
9. Step 6 (`549–558`, intended only for untracked entries lacking `ssbIndex`/`ssbEntryId`) runs:
   - Records `pendingTraversalRef.current = { kind: 'external', targetHash: normalizeHash(rawHash) }`.
   - Calls `window.history.pushState(formEntry, '', formEntry.ssbHash)` (`line 554`).
   - Updates `lastObservedState = formEntry` and opens `ConfirmDialog`.

### 2.3 Genuine Defect or Unreachable Edge Case?
**Classification: Genuine defensive / invariant defect — unreachable through normal SplitCircle UI navigation, reachable via external/programmatic mutation.**

- **Why normal UI flows do not hit it:**
  - `navigatePush` (`306–311`) always increments `ssbIndex` by `+1`.
  - `navigateReplace` (`333–338`) keeps `ssbIndex` and issues a new `ssbEntryId`, but in `AppShell.tsx` (`333–337`) all tab/trip/home `replaceHash` calls are wrapped in `runWithUnsavedGuard`, so while dirty they open the dialog instead of mutating the history slot.
  - `useOverlayBackState.open` (`605–610`) increments `ssbIndex` by `+1` and preserves `ssbEntryId`.
  - `handleGlobalHashChange` (`227–231`) passes `nextState = null`, which enters Step 6 directly (not Step 5).
  - Same-origin full-document navigations (e.g., `/?a=1#/trips` → `/?b=1#/expenses/trip/A/new`) unload the document on Back rather than firing `popstate` inside the same mounted React instance (unless restored via bfcache without re-running JS).
- **How it *can* be reached:**
  - Browser extension, DevTools, or third-party script calling `history.replaceState` with a modified `ssbEntryId` at the same `ssbIndex`, then traversing back/forward to it.
  - Future or direct caller invoking `navigateReplace(...)` without `runWithUnsavedGuard` while a dirty form is mounted (e.g., mutating slot `k` from `ssb-A` to `ssb-B` without unmounting the form).
  - Synthetic or corrupted `PopStateEvent` carrying the same `ssbIndex` with a different `ssbEntryId`.

### 2.4 Possible User-Visible Consequences
1. **Forward-history truncation:** Line 554 calls `history.pushState(formEntry, '', formEntry.ssbHash)`, permanently destroying all forward slots (`cursor + 1 .. end`).
2. **Duplicate route entry on Discard:** `confirmDiscard()` (`430–434`) calls `navigateReplace(pending.targetHash)` on the newly pushed slot while the displaced slot (`ssb-B`) remains directly underneath it — recreating the duplicate-slot bug Revision 3.1 eliminated.
3. **Chained trigger of Finding A-5:** If `H_target === formEntry.ssbHash` (same hash, different `ssbEntryId`), `navigateReplace(pending.targetHash)` hits the same-hash no-op at line 329 and returns `false` without unmounting — leaving **`allowOnceRef.current` stuck `true` permanently** (see Section 3).

### 2.5 Minimal Regression Test Proposal
In `tests/unit/navigationAndBack.test.tsx` (using existing `SimulatedHistory`):
1. Start at `#/trips`, `navigatePush('#/expenses/trip/trip-a/new')`, `navigatePush('#/expenses/exp-1')`, then `history.back()` to slot 1 (`hashes = ['#/trips', '#/expenses/trip/trip-a/new', '#/expenses/exp-1']`, `cursor = 1`).
2. Mount `DirtyGuardHarness` and enter dirty text `'Draft'`.
3. Dispatch a `PopStateEvent('popstate', { state: { ssbEntryId: 'ssb-foreign', ssbIndex: 1, ssbHash: '#/expenses/exp-1', ssbOverlay: null } })` (same `ssbIndex: 1`, different `ssbEntryId`).
4. Assert:
   - `ConfirmDialog` opens.
   - `window.history.pushState` was **not** called (forward slot `#/expenses/exp-1` is **not** truncated).
   - Stack length remains `3` (`cursor === 1`).
   - Clicking **Keep Editing** preserves `'Draft'` and exact stack snapshot.
   - Repeating step 3 and clicking **Discard** navigates to `#/expenses/exp-1` (or, for the same-hash variant, leaves unsaved-changes guard active afterward).

### 2.6 Smallest Safe Correction
In `src/app/navigation.ts:522–546`, handle `delta === 0` with a mismatched `ssbEntryId` explicitly inside Step 5 so it **never** falls through to Step 6's `pushState`:

- **Keep Editing:** Because the browser cursor is already at `formEntry.ssbIndex` (`delta === 0`), calling `window.history.replaceState(formEntry, '', formEntry.ssbHash)` restores `formEntry` **in place** — zero forward-history truncation, zero extra slot, zero `history.go(0)` reload.
- **Pending target:** Capture `targetHash = normalizeHash(rawHash)` (with `kind: 'external'` or a dedicated same-slot handling).
  - If `targetHash !== formEntry.ssbHash`: Discard calls `navigateReplace(targetHash)` (no duplicate slot underneath because we used `replaceState`, not `pushState`).
  - If `targetHash === formEntry.ssbHash`: Discard does not need to leave; reset `allowOnceRef.current = false` (or keep `formEntry` cleanly synchronized) so the guard remains armed.

---

## 3. Finding 2 (A-5): `allowOnceRef` Not Reset After a No-Op Discard

### 3.1 Inspected Implementation (`src/app/navigation.ts`)
Lines `414–442`:
```ts
const confirmDiscard = useCallback((): void => {
  const pending = pendingTraversalRef.current;
  pendingTraversalRef.current = null;
  setConfirmOpen(false);
  allowOnceRef.current = true;

  if (!pending) {
    return;
  }

  if (pending.kind === 'in_app') {
    internalGuardRef.current = null;
    pending.action();
    return;
  }

  if (pending.kind === 'external') {
    internalGuardRef.current = null;
    navigateReplace(pending.targetHash);
    return;
  }

  // Tracked Back/Forward: travel directly to the original intended entry with zero duplicates.
  internalGuardRef.current = {
    mode: 'ALLOW_DISCARD_TRAVERSAL',
    expectEntryId: pending.targetEntryId,
  };
  window.history.go(pending.delta);
}, []);
```

### 3.2 Exact Execution Path Across All Three Affected Branches
Line 418 unconditionally sets `allowOnceRef.current = true`. Unlike `ALLOW_DISCARD_TRAVERSAL` (lines `463–472`, which resets `allowOnceRef.current = false` inside `onPopState`), the following three paths **never reset it**:

1. **`!pending` (`lines 420–422`):** If `confirmDiscard()` is invoked with `pendingTraversalRef.current === null` (e.g., double-click race or programmatic call), `allowOnceRef.current` becomes `true` and stays `true` forever on that mounted form.
2. **`pending.kind === 'external'` (`lines 430–434`):**
   - Triggered by an untracked `popstate`/`hashchange` with `rawHash === formEntry.ssbHash` (or chained from Finding A-4 with same hash and different `ssbEntryId`).
   - `confirmDiscard()` calls `navigateReplace(pending.targetHash)` (`line 432`).
   - Inside `navigateReplace` (`line 329`), `currentHash === normalized && (current?.ssbOverlay ?? null) === null` evaluates to `true` and returns `false` — **no navigation, no unmount**.
   - `allowOnceRef.current` remains `true` indefinitely.
3. **`pending.kind === 'in_app'` (`lines 424–428`):**
   - Triggered by `requestNavigation(action)` (used by `ExpensesView.tsx:64–66` for "Back to Expenses" / "Cancel" and by `AppShell.tsx:327–343` for tabs/trip dropdowns).
   - If `pending.action()` does not unmount the form — for example:
     - calls `navigatePush(currentHash)` or `navigateReplace(currentHash)` (same-hash no-op returning `false`),
     - calls `navigateBackOrFallback(currentHash)` at `ssbIndex === 0` (same-hash no-op),
     - throws an exception before navigating, or
     - lands on a route that keeps the same `GuardedExpenseFormScreen` key mounted —
   - `allowOnceRef.current` remains `true` indefinitely.

*(Note: `ExpensesView.tsx:87–90` also calls `guard.allowLeaveOnce()` before `onLeaveAfterSave()`, which is distinct because it intentionally sets `isDirtyRef.current = false` after a successful save.)*

### 3.3 Genuine Defect or Unreachable Edge Case?
**Classification: Genuine defect.**

- The `!pending` and `external` same-hash branches are directly reachable inside `useUnsavedChangesGuard` with no exotic browser manipulation.
- The `in_app` branch is a genuine hook-contract defect: any caller passing a no-op, throwing, or same-route action breaks unsaved-changes protection silently.
- In current `ExpensesView.tsx`, standard Cancel/Back navigates to `#/expenses/trip/:tripId` or `#/expenses/:expenseId` (different hashes from `/new` and `/edit`), so normal happy-path discards unmount the component and discard the ref. That masks the bug in standard flows without fixing it.

### 3.4 Possible User-Visible Consequences
Once `allowOnceRef.current` is stuck `true` while the form remains mounted, **all four unsaved-changes protections are silently disabled** for the rest of that form's lifetime (even after the user makes brand-new edits):

| Protection | Location | Broken Behavior |
| --- | --- | --- |
| Native tab-close / reload prompt | `navigation.ts:390` | `if (allowOnceRef.current) return;` — zero `beforeunload` warning. |
| AppShell tabs & trip-dropdown guard | `navigation.ts:134, 456` | `getActiveDirtyGuard()` returns `null` — silent discard on click. |
| In-app Cancel / Back button | `navigation.ts:445` | `requestNavigation()` runs `action()` immediately — zero dialog. |
| Browser Back / Forward | `navigation.ts:507` | `onPopState()` returns `false` — silent navigation away from edits. |

### 3.5 Critical Implementation Pitfall (Async `popstate` in Real Browsers)
**Do NOT** naively add `allowOnceRef.current = false;` synchronously at the end of the `in_app` branch (`line 426`).

- `ExpensesView.tsx:366` and `401–402` pass `backOrFallback(...)`, which calls `window.history.back()` when `ssbIndex > 0`.
- In real browsers (unlike jsdom's synchronous `SimulatedHistory`), **`window.history.back()` dispatches `popstate` asynchronously**.
- Resetting `allowOnceRef.current = false` synchronously right after `pending.action()` returns would re-arm the guard **before** the async `popstate` arrives — causing the Discard dialog to reopen and forcing the user to click **Discard twice**.

### 3.6 Minimal Regression Test Proposal
In `tests/unit/navigationAndBack.test.tsx`:
1. **No-op `in_app` Discard:** Mount `DirtyGuardHarness`, enter `'Unsaved'`, call `guard.requestNavigation(() => navigateReplace(window.location.hash))` (no-op), click **Discard**. Assert:
   - Form remains mounted with `'Unsaved'`.
   - Clicking **Leave via UI** (or pressing `window.history.back()`) **still opens `ConfirmDialog`**.
   - Dispatching a cancelable `new Event('beforeunload', { cancelable: true })` calls `preventDefault()`.
2. **No-op `external` Discard:** Mount `DirtyGuardHarness` at `#/expenses/trip/trip-a/new`, enter `'Unsaved'`, trigger `sim.simulateExternalHash('#/expenses/trip/trip-a/new')` (same hash, `state: null`), click **Discard**. Assert the guard remains active on subsequent `back()`, `Leave via UI`, and `beforeunload`.
3. **No-op `!pending`:** Call `guard.confirmDiscard()` when no dialog is open and assert the guard remains active.

### 3.7 Smallest Safe Correction
In `src/app/navigation.ts:414–442`:
1. **Move `allowOnceRef.current = true;` below `if (!pending) return;`** so an empty Discard never disarms the guard.
2. **For `pending.kind === 'external'`:** Capture `const moved = navigateReplace(pending.targetHash);` and set `allowOnceRef.current = false;` immediately (`navigateReplace` is strictly synchronous and never fires `popstate`, whether `moved` is `true` or `false`).
3. **For `pending.kind === 'in_app'`:** Wrap `pending.action()` in `try { ... } finally { ... }` using a lightweight module-level boolean (or wrapper around `navigateBackOrFallback` / `window.history.back` check) — specifically:
   - Reset `allowOnceRef.current = false` synchronously **if `pending.action()` throws** or **did not initiate an async `history.back()` / `history.go()`** (since `navigatePush` and `navigateReplace` are strictly synchronous).
   - If `pending.action()` *did* call `navigateBackOrFallback` with `ssbIndex > 0` (async `popstate`), leave `allowOnceRef.current = true` for that single pop and reset it inside `onPopState` (`line 507`) when `allowOnceRef.current` consumes the pop (mirroring `ALLOW_DISCARD_TRAVERSAL`).
   - Also keep `allowOnceRef.current = false` reset on a subsequent `setDirty` / `beforeunload`? No — handling the synchronous vs. async-pop split directly solves all three paths cleanly without breaking real-browser async Back or adding timers.

---

## 4. Assessment of Missing Explicit Lazy-Retry Tests

### 4.1 Current Code State (`src/app/AppShell.tsx`)
All 6 keys of `LazyRouteLoaders` (`lines 63–70`) have explicit branches in `retryLazyRoute` (`lines 186–204`) and corresponding `<RouteErrorBoundary onRetry={...}>` wrappers:

| Route Key | Hash Route (`src/app/routes.ts`) | `retryLazyRoute` Branch (`AppShell.tsx`) | ErrorBoundary Site (`AppShell.tsx`) | Explicit Retry Test Exists? | Asserts `settlements` Not Called? |
| --- | --- | --- | --- | --- | --- |
| `backup` | `#/backup` | `line 190–191` | `line 693` | **Yes** (`tests/unit/routeErrorBoundary.test.tsx:98–124`) | **No** |
| `balances` | `#/balances` | `line 192–193` | `line 596` | **No** | **No** |
| `expenses` | `#/expenses` | `line 194–195` | `line 564` | **No** | **No** |
| `reports` | `#/reports` | `line 196–197` | `line 665` | **Yes** (`tests/unit/navigationAndBack.test.tsx:699–730`) | **Yes** |
| `settlements` | `#/settlements` | `line 198–199` | `line 632` | **No** | N/A |
| `sharedTrip` | `#/share/:shareToken` | `line 200–201` | `line 372` | **No** *(see note below)* | **No** |

### 4.2 Discrepancy Identified in Existing Test Title
In `tests/unit/navigationAndBack.test.tsx:699`, the test is titled:
> `'retryLazyRoute recovers reports and sharedTrip explicitly without falling through to settlements'`

However, lines `700–730` **only** render `initialHash="#/reports"` with `lazyLoaders={{ reports: reportsLoader, settlements: settlementsLoader }}`. **`sharedTrip` is never mounted or exercised.**

### 4.3 Risk Assessment
- Static code inspection confirms every branch in `AppShell.tsx:186–204` is explicit and there is **no** `else` fallthrough to `settlements`.
- However, without automated tests per route, a future refactor of `retryLazyRoute` (for example, switching to a `switch`/`map` or renaming `'sharedTrip'` vs `'shared_trip'`) could silently break retry recovery on `balances`, `expenses`, or `sharedTrip` — or regress `backup` to load `settlements` — without failing CI.
- Note that `AppShell.tsx` lines `369–374` (`shared_trip`) use `routeKey="shared_trip"` on `RouteErrorBoundary` while calling `retryLazyRoute('sharedTrip')` (camelCase), making `sharedTrip` the highest-value missing test among the four.

### 4.4 Minimal Parameterized Regression Test Proposal
Replace the misleading single test in `tests/unit/navigationAndBack.test.tsx` (or add a companion `it.each` block) covering all 5 non-`settlements` lazy routes with the exact same pattern:

| `routeKey` | `initialHash` | Required Mock Props | Assertion |
| --- | --- | --- | --- |
| `'backup'` | `'#/backup'` | `backupService` (from `routeErrorBoundary.test.tsx`) | Reject once → click Retry → recovers `backup` module (`2` calls), `settlementsLoader` called `0` times. |
| `'balances'` | `'#/balances'` | `...repos` | Same assertion. |
| `'expenses'` | `'#/expenses'` | `...repos` | Same assertion. |
| `'reports'` | `'#/reports'` | `...repos` | Same assertion (already covered). |
| `'sharedTrip'` | `'#/share/tok-123'` | None required (`AppShell.tsx:367–389`) | Same assertion. |

*(Optional: add a quick retry assertion for `'settlements'` at `'#/settlements'` for 6/6 loader parity.)*

---

## 5. Summary & Recommended Next Step

No application code, test file, or config has been modified. Recommended smallest authorized follow-up (if the owner chooses to close these before Stage 2):
1. Apply the minimal `src/app/navigation.ts` fixes for **A-4** (`delta === 0` different `ssbEntryId` via `replaceState`, never `pushState`) and **A-5** (move `allowOnceRef.current = true` below `!pending`, reset after synchronous `external`/`in_app` no-ops while keeping async `history.back()` safe).
2. Add the minimal regression tests for **A-4**, **A-5**, and parameterized `retryLazyRoute` coverage for `backup`, `balances`, `expenses`, and `sharedTrip` (and correct the misleading `reports and sharedTrip` test title).
3. Re-run `bun run lint`, `bun run typecheck:tests`, `bun run test`, and `bun run build`, update Stage 1 reports, and re-present for owner acceptance.

*(Awaiting owner review and authorization.)*

---

## 6. Revision Addendum — Stage 1.1 Remediation Status (`2026-12-30`)

*Owner authorized **Stage 1.1 only** after this read-only assessment was recorded. Original sections 1–5 above are preserved verbatim as historical record.*

| Assessment Item | Stage 1.1 Status | Verification Evidence |
| --- | --- | --- |
| **Finding A-4:** `delta === 0` with different `ssbEntryId` | **FIXED & TESTED** | Explicit `same_slot` handling via `replaceState(formEntry, '', formEntry.ssbHash)` in `src/app/navigation.ts`; 2 new regression tests passing (different-hash and same-hash variants). |
| **Finding A-5:** `allowOnceRef` stuck `true` after no-op Discard | **FIXED & TESTED** | Deterministic one-shot permission lifecycle in `src/app/navigation.ts` (`!pending`, synchronous `external`/`same_slot`/`in_app`, throwing action, scoped `back`/`go` tracking for async `popstate`, strict `ALLOW_DISCARD_TRAVERSAL` matching — also closing **A-6**); 9 new regression tests passing. |
| **Lazy-route retry tests** (`backup`, `balances`, `expenses`, `reports`, `settlements`, `sharedTrip`) | **FIXED & TESTED** | Misleading Test #13 title corrected; 6/6 parameterized retry tests added (including `sharedTrip` at `#/share/tok-123`); `tests/unit/routeErrorBoundary.test.tsx` preserved intact. |

See `docs/reports/upgrades/stage-1.1-remediation-report.md`, `stage-1.1-test-report.md`, and `stage-1.1-audit-report.md`. Formal owner acceptance of Stage 1 remains **pending** (`stage-1-acceptance.md` not created).

