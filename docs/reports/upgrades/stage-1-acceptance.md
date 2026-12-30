# SplitCircle — Stage 1 & Stage 1.1 Formal Acceptance Record

| Field | Value |
| --- | --- |
| Document | `docs/reports/upgrades/stage-1-acceptance.md` |
| Scope Closed | **Stage 1** (Back Navigation & Unsaved-Form Protection) and **Stage 1.1** (Navigation Hardening) |
| Acceptance Date | `2026-12-30` |
| Design Baseline | Revision 3.1 Final Technical Design Review (`SPLITCIRCLE_REVISION_3_FINAL_TECHNICAL_DESIGN_REVIEW.md`) |
| Status | **FORMALLY ACCEPTED AND CLOSED** (by explicit owner approval) |
| Git Commit / Push / Deployment | **Not Authorized / Not Performed** |
| Next Stage | **Stage 2 — Expense Calculator** opened for design and technical preparation only |

---

## 1. Formal Closure Statement

With explicit owner approval recorded on `2026-12-30`:

1. **Stage 1 — Back Navigation & Unsaved-Form Protection** is formally **ACCEPTED and CLOSED**.
2. **Stage 1.1 — Navigation Hardening** (A-4, A-5, A-6 remediation and 6/6 lazy-route retry tests) is formally **ACCEPTED and CLOSED**.
3. **Stage 2 — Expense Calculator** is opened for **design and technical preparation only** (`docs/reports/upgrades/stage-2-design-report.md`). Separate explicit owner approval is required before Stage 2 implementation may begin.

All historical plan, design review, implementation, test, findings-assessment, and audit reports under `docs/reports/upgrades/` are preserved intact without rewriting prior results.

---

## 2. Verified Items Accepted

| Item | Verification Evidence | Status |
| --- | --- | --- |
| Route-driven Add/Edit Expense screens (`#/expenses/trip/:tripId/new`, `#/expenses/:expenseId/edit`) | Implemented in `src/app/routes.ts` & `ExpensesView.tsx`; verified in `tests/unit/navigationAndBack.test.tsx` | **ACCEPTED** |
| `src/app/navigation.ts` history-entry identity (`SsbHistoryState`), `history.go(-delta)` restoration, stacked overlays (`useOverlayBackState`), `beforeunload`, and safe trip/tab switching | Verified across Stage 1 + Stage 1.1 suites & independent audit | **ACCEPTED** |
| **A-4** (`delta === 0`, different `ssbEntryId` handled in place via `same_slot` / `replaceState`, zero `pushState` / truncation / `history.go(0)`) | Independent audit verified `src/app/navigation.ts:628–640`, `498–513`; 2 regression tests passing | **VERIFIED & ACCEPTED** |
| **A-5** (deterministic one-shot Discard permission across `!pending`, sync `external`/`same_slot`/`in_app`, throwing actions, and async `history.back()`/`go(delta)`) | Independent audit verified `src/app/navigation.ts:419–572`; 9 regression tests passing | **VERIFIED & ACCEPTED** |
| **A-6** (`ALLOW_DISCARD_TRAVERSAL` enforces strict `expectEntryId` / `expectIndex` matching and blocks unrelated `popstate`) | Independent audit verified `src/app/navigation.ts:554–572`; regression tests passing | **VERIFIED & ACCEPTED** |
| Lazy-route retry recovery across all 6 route keys (`backup`, `balances`, `expenses`, `reports`, `settlements`, `sharedTrip` at `#/share/tok-123`) | All 6 parameterized retry tests passed with unrelated-loader `0`-call assertions; misleading Test #13 title fixed | **VERIFIED & ACCEPTED** |
| `tests/unit/routeErrorBoundary.test.tsx` preserved intact | 4/4 tests passing | **VERIFIED & ACCEPTED** |

---

## 3. Final Automated Verification Snapshot (`2026-12-30`)

*Results from the independent read-only verification run prior to acceptance:*

| Command | Exit Code | Result |
| --- | --- | --- |
| `bun run lint` (`tsc --noEmit`) | `0` | Clean; zero errors |
| `bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`) | `0` | Clean; zero errors |
| `bun run test` (`vitest run`) | `0` | **26/26 test files passed, 179/179 tests passed** (`52.13s`; pre-existing `act(...)` warnings in `tests/unit/tripsAndFriendsUi.test.tsx`) |
| `bun run build` (`vite build`) | `0` | Built in `3.14s`, `1736` modules transformed, `dist/assets/index-B23j3wzU.js 1,348.18 kB │ gzip: 390.45 kB` (pre-existing `>500 kB` chunk warning) |

---

## 4. Deferred Items (Explicitly **NOT** Represented as Verified)

The following items are accepted as **deferred** and are **explicitly NOT claimed to be verified**:

| ID | Category | Item | Disposition |
| --- | --- | --- | --- |
| **A-1** | Evidence Limitation | **Git baseline & diff verification:** `/app/applet` contains no `.git` directory (`fatal: not a git repository`), so byte-for-byte Git-diff isolation against the pre-Stage 1 baseline has **not** been proven in this environment. | Deferred — owner must verify `git status` / `git diff` in the authoritative Git repository before any commit, push, or deployment. |
| **A-2** | Manual Device QA | **Real-device Android PWA & browser QA:** Hardware/gesture Back, async `popstate` coalescing, bfcache restores, native `beforeunload` confirmation UI, and `history.back`/`go` shadowing across iOS Safari/WebKit and Android WebViews have **not** been verified on real devices. | Deferred — pending practical device testing when available. |
| **A-3** | Medium (Non-Blocking) | Unstable `subView` object identity from `resolveHashRoute(hash)` (`AppShell.tsx:325`) triggers redundant IndexedDB reads in `ExpensesView`, `BalancesView`, `SettlementsView`, and `ReportsView` on unrelated shell state updates. Does not cause data loss, navigation failure, or dirty-guard failure. | Deferred observation (recommended to address before Stage 2/3 if convenient). |
| **A-7** | Low | Two residual push navigation calls on fallback/home buttons (`TripsAndFriendsView.tsx:314`, `AppShell.tsx:384`). | Deferred observation. |
| **A-8** | Low | Module-global singleton state in `src/app/navigation.ts`; `requestNavigation` overwrites `pendingTraversalRef`; `useOverlayBackState` awaits its first production caller in Stage 2 (`AmountCalculatorModal`). Also minor Stage 1.1 audit notes (`in_app` index-only match, unwrapped `history.forward()`, thrown-action after async pop). | Deferred observation. |
| **A-9** | Low | Pre-existing React `act(...)` warnings in `tests/unit/tripsAndFriendsUi.test.tsx`. | Deferred observation. |
| **A-10** | Low | Pre-existing stale milestone copy in `src/features/trips/TripDetailView.tsx:205` (`"Balances, settlements, and reports arrive in milestones M4–M5."`). | Deferred observation. |
| **A-11** | Low | Pre-existing Vite `>500 kB` bundle chunk size warning (`dist/assets/index-B23j3wzU.js 1,348.18 kB`). | Deferred observation. |

---

## 5. Authorization Boundaries Confirmed
- [x] Stage 1 and Stage 1.1 closed.
- [x] Stage 2 design & technical preparation authorized.
- [ ] Stage 2 implementation **NOT** yet authorized.
- [ ] Git commit **NOT** authorized.
- [ ] Git push **NOT** authorized.
- [ ] Vercel deployment **NOT** authorized.

---

## 6. Reference Trail (Preserved Unchanged)
- `docs/reports/upgrades/SPLITCIRCLE_REVISION_3_FINAL_TECHNICAL_DESIGN_REVIEW.md`
- `docs/reports/upgrades/stage-1-plan.md`
- `docs/reports/upgrades/stage-1-design-review.md`
- `docs/reports/upgrades/stage-1-implementation-report.md`
- `docs/reports/upgrades/stage-1-test-report.md` (with Stage 1.1 addendum)
- `docs/reports/upgrades/stage-1-audit-report.md`
- `docs/reports/upgrades/stage-1-findings-assessment.md` (with Stage 1.1 addendum)
- `docs/reports/upgrades/stage-1.1-remediation-report.md`
- `docs/reports/upgrades/stage-1.1-test-report.md`
- `docs/reports/upgrades/stage-1.1-audit-report.md`
