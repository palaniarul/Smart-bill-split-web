# SplitCircle — Stage 1 Design Review: Back Navigation & Unsaved-Form Protection

| Field | Value |
| --- | --- |
| Document | `docs/reports/upgrades/stage-1-design-review.md` |
| Stage | Stage 1 — Back Navigation & Unsaved-Form Protection |
| Date | `2026-12-30` |
| Authoritative Design Reference | `docs/reports/upgrades/SPLITCIRCLE_REVISION_3_FINAL_TECHNICAL_DESIGN_REVIEW.md` (Revision 3.1, preserved untouched) |
| Design Approval Status | Revision 3.1 Approved by Owner for Stage 1 Only |
| Implementation & Audit Status | Implemented & Independently Audited (`CONDITIONAL PASS`); **Not Owner-Accepted** |

---

## 1. Design Baseline Summary

Stage 1 implements Section 9 of the Revision 3.1 Final Technical Design Review. The earlier Revision 3 dirty-form proposal (`pushState` to restore the form slot followed by `navigateReplace(targetHash)` on Discard) was **rejected in Revision 3.1** because it could leave duplicate destination entries underneath the restored form entry.

Revision 3.1 replaced it with a deterministic history-entry identity and signed-delta restoration algorithm (`history.go(-delta)`).

---

## 2. Core Data Model (`SsbHistoryState`)

Every managed browser history entry stores:

| Field | Type | Purpose |
| --- | --- | --- |
| `ssbEntryId` | `string` | Unique identifier for each logical history slot, distinguishing same-hash entries and detecting external replacements. |
| `ssbIndex` | `number` | Monotonic slot index along the active history timeline (starting at `0` for initial/root entry). |
| `ssbHash` | `string` | Hash route string associated with the slot. |
| `ssbOverlay` | `string \| null` | Identifier of the same-hash overlay occupying this slot, or `null` for route entries. |

> **Scope Boundary:** All `SsbHistoryState` fields and guards exist strictly in browser history and memory. Nothing is written to IndexedDB, Backup v2, Recovery DB v1, or Firebase Firestore.

---

## 3. Navigation Channels

| Channel | Mechanism | History Effect |
| --- | --- | --- |
| Forward drill-down (`navigatePush`) | `history.pushState` with incremented `ssbIndex` and new `ssbEntryId` | Appends 1 slot; same-hash call is a strict no-op. |
| In-place switch (`navigateReplace`) | `history.replaceState` preserving slot index and issuing/updating entry identity | Replaces active slot (tabs, trip dropdowns); same-hash call is a strict no-op. |
| Controlled Back (`navigateBackOrFallback`) | `history.go(-1)` when `ssbIndex > 0`, otherwise `navigateReplace(fallbackHash)` | Prevents deep-link exit traps while preserving root `#/trips` natural exit. |
| Overlay stack (`useOverlayBackState`) | Pushes same-hash entry with non-null `ssbOverlay`; closes LIFO on Back | Dismisses only topmost overlay without triggering dirty-form Discard dialog. |
| Dirty-form guard (`useUnsavedChangesGuard`) | Tracks dirty state, intercepts `popstate` + `beforeunload`, presents `ConfirmDialog` | Restores form slot via `history.go(-delta)`; executes `history.go(delta)` on Discard. |

---

## 4. Revision 3.1 History-Stack Scenarios

| # | Scenario | Expected Stack & Behavior |
| --- | --- | --- |
| 1 | Clean form navigation | `[#/trips, #/expenses/trip/A, #/expenses/trip/A/new]` → Back moves cursor to index `1` with zero duplicates; same-hash re-push is a no-op. |
| 2 | Dirty form + browser Back + Keep Editing | `popstate` detects `delta = -1`, restores via `history.go(+1)`, opens `ConfirmDialog`; Keep Editing dismisses dialog while preserving typed inputs and exact stack. |
| 3 | Dirty form + browser Back + Discard | After restoration, Discard sets `ALLOW_DISCARD_TRAVERSAL` and calls `history.go(-1)`; stack and `ssbEntryId`s remain identical to before Back, cursor sits at index `1`, zero duplicate entries exist. |
| 4 | Dirty form + repeated Back presses | Restoration guard bounds attempts (`MAX_RESTORE_ATTEMPTS = 4`); rapid Back presses do not loop or silently discard edits. |
| 5 | Dirty form + Forward navigation | `popstate` detects `delta = +1`, restores via `history.go(-1)`; Keep Editing stays on form slot, Discard advances cleanly to forward slot via `history.go(+1)`. |
| 6 | Stacked overlays above dirty form | Opening Overlay 1 then Overlay 2 pushes two same-hash entries with distinct `ssbOverlay` values. First two Back presses pop Overlay 2 then Overlay 1 LIFO without opening Discard dialog. Third Back triggers Discard dialog with form state intact. |

---

## 5. Protected Design Decisions Confirmed

- **`moneyAndSplits.ts` remains completely untouched** (resolving the earlier Revision 3 contradiction where it was listed under Stage 3 edits).
- **`balanceEngine.ts` and `settlementEngine.ts` remain completely untouched.**
- **Existing 6-tab `APP_ROUTES` structure** (`trips`, `expenses`, `balances`, `settlements`, `reports`, `backup`) is preserved without renaming or removing routes.
- **Root `#/trips` Back** must never push a synthetic entry or trap the user inside the PWA.
- **Soft-deleted expense edit route** (`#/expenses/:expenseId/edit`) must render a read-only notice rather than silently editing or crashing.
- **Deferred item:** Pre-existing milestone text in `TripDetailView.tsx` (`"Balances, settlements, and reports arrive in milestones M4–M5."`) was explicitly deferred out of Stage 1 per Revision 3.1 Section 9.3.

---

## 6. Design Risks & Mitigations

| Risk | Mitigation in Design | Residual Risk Noted by Audit |
| --- | --- | --- |
| Duplicate history slots on Discard | Signed `delta` restoration via `history.go(-delta)` + `ALLOW_DISCARD_TRAVERSAL` | If external `replaceState` shares `ssbIndex` with a different `ssbEntryId`, `delta === 0` falls through to `pushState` fallback (see audit report). |
| Infinite `popstate` loop on rapid Back | `MAX_RESTORE_ATTEMPTS = 4` + internal suppression token | Verify on real Android PWA WebView gesture Back during manual QA. |
| Stale `loadBaseAndTrip` data on fast trip switching | Monotonic `requestIdRef` check before applying async responses | Unstable `subView` object identity from `resolveHashRoute` can trigger redundant DB reads on parent re-renders (see audit report). |
| Browser/jsdom fidelity gap | `SimulatedHistory` models `pushState` truncation, `replaceState`, `go`, and `PopStateEvent` | Real-device PWA Back gesture and native `beforeunload` UI remain unverified until manual QA. |
| Unconnected overlay hook | `useOverlayBackState` built & unit-tested in Stage 1 | First production caller arrives in Stage 2 (`AmountCalculatorModal`). |

---

## 7. Review Verdict & Next Gate

- **Design Status:** Revision 3.1 is complete and approved by the owner as the Stage 1 implementation baseline.
- **Historical Report Preserved:** Full Revision 2 / 3 / 3.1 context remains intact in `docs/reports/upgrades/SPLITCIRCLE_REVISION_3_FINAL_TECHNICAL_DESIGN_REVIEW.md`.
- **Stage 2 Gate:** Stage 2 design work/implementation remains blocked until Stage 1 audit findings are dispositioned and the owner approves Stage 1 acceptance.
