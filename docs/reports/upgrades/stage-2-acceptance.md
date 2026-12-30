# SplitCircle — Stage 2 Formal Acceptance Record

| Field | Value |
| --- | --- |
| Document | `docs/reports/upgrades/stage-2-acceptance.md` |
| Scope Closed | **Stage 2 — Expense Calculator** |
| Acceptance Date | `2026-12-30` |
| Design Report | `docs/reports/upgrades/stage-2-design-report.md` |
| Implementation Report | `docs/reports/upgrades/stage-2-implementation-report.md` |
| Test Report | `docs/reports/upgrades/stage-2-test-report.md` |
| Status | **ACCEPTED and CLOSED** (by explicit owner approval) |
| Git Commit / Push / Deployment | **Not Authorized / Not Performed** |
| Next Stage | **Stage 3 — NOT started and NOT authorized** |

---

## 1. Formal Closure Statement

With explicit owner approval recorded on `2026-12-30`:

- **Stage 2 — Expense Calculator** is formally **ACCEPTED and CLOSED**.
- The owner has explicitly approved the completed calculator functionality documented in `stage-2-design-report.md`, `stage-2-implementation-report.md`, and `stage-2-test-report.md`.
- All historical design, implementation, test, findings-assessment, audit, and acceptance reports under `docs/reports/upgrades/` are preserved intact without rewriting prior results.
- `docs/ROADMAP.md` tracks only original milestones M0–M8 and does not track Stage 1/1.1/2 status, so it was left unchanged.
- **Stage 3** is **not** started and **not** authorized by this acceptance record.

---

## 2. Final Verification Evidence

Reported verification results from `docs/reports/upgrades/stage-2-test-report.md`:

| Verification | Result |
| --- | --- |
| Test files | 28/28 passed |
| Total tests | 212/212 passed |
| Calculator engine tests | 27 passed |
| Calculator modal tests | 6 passed |
| `bun run lint` | PASS |
| `bun run typecheck:tests` | PASS |
| `bun run test` | PASS |
| `bun run build` | PASS |

---

## 3. Accepted Functionality

The owner explicitly accepted the following Stage 2 functionality:

- Exact `BigInt` rational arithmetic (zero floating-point evaluation/formatting drift, zero `eval()` / `new Function()`).
- Correct unary-minus handling as a distinct right-associative operator with proper operator precedence (never rewritten to `0 - x`).
- Decimal calculations and half-up rounding to integer minor units across supported currency exponents (`0`, `2`, `3`, `4`).
- Visible rounding explanation (`Exact: <exactPreview> · Rounded half-up to <formattedResult>`) shown before applying the result, with expression preservation when rounded.
- Amount limits (`MIN_AMOUNT_MINOR`, `MAX_AMOUNT_MINOR`), resource caps, division-by-zero checks, unsupported-parentheses rejection, and malformed-expression protection.
- Add Expense and Edit Expense integration (pre-seeding valid current amount and returning focus to the Amount input on close).
- Full form-state preservation on `Cancel`, `Escape`, backdrop click, and invalid expressions without triggering the Discard dialog.
- Keyboard accessibility (capture-phase keyboard handling, focus trap) and parent-form submission protection (`Enter` never submits `ExpenseForm`).
- Stage 1 overlay Back integration via `useOverlayBackState('expense-amount-calculator')` so the first browser Back closes only the calculator and the second invokes the dirty-form guard.

---

## 4. Limitations and Deferred Verification

The following items are **NOT** represented as verified or passed:

- **Git baseline/diff verification:** Unavailable because `/app/applet` has no `.git` metadata (`fatal: not a git repository (or any of the parent directories): .git`). No branch, commit hash, or Git diff verification is claimed.
- **Physical device & browser QA:** Physical Android PWA, iOS Safari, and real-device browser QA (including soft keyboard behavior, hardware/gesture Back, safe-area padding, visual layout/contrast, and real-device focus restoration) remain **unverified**.
- **Previously deferred Stage 1/1.1 findings:** All items deferred in `docs/reports/upgrades/stage-1-acceptance.md` (`A-1`, `A-2`, `A-3`, `A-7–A-11`) remain **deferred** and are not represented as verified.
- **Pre-existing non-blocking warnings:** React `act(...)` warnings in `tests/unit/tripsAndFriendsUi.test.tsx` and the Vite `>500 kB` bundle-size chunk warning (`dist/assets/index-BmIbjyLN.js`) remain non-blocking.

---

## 5. Authorization Boundaries Confirmed

- [x] Stage 2 — Expense Calculator formally **ACCEPTED and CLOSED**.
- [ ] Stage 3 implementation **NOT** started and **NOT** authorized.
- [ ] Git commit **NOT** authorized.
- [ ] Git push **NOT** authorized.
- [ ] Vercel deployment **NOT** authorized.
- [x] Zero application source files, tests, database/backup/Recovery DB files, or Firebase/cloud files were modified during closure.

---

## 6. Reference Trail (Preserved Unchanged)

- `docs/reports/upgrades/stage-2-design-report.md`
- `docs/reports/upgrades/stage-2-implementation-report.md`
- `docs/reports/upgrades/stage-2-test-report.md`
- `docs/reports/upgrades/stage-1-acceptance.md`
