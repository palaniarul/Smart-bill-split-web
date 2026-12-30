# SplitCircle — Stage 3 Formal Acceptance Record

| Field | Value |
| --- | --- |
| Document | `docs/reports/upgrades/stage-3-acceptance.md` |
| Scope Closed | **Stage 3 — Dexie v3 & Cash Pool Domain Engine (Revision 3.1)** |
| Acceptance Date | `2026-12-30` |
| Design Baseline | `docs/reports/upgrades/stage-3-design-report.md` (Revision 3.1) |
| Design Review Checklist | `docs/reports/upgrades/stage-3-design-review-checklist.md` |
| Owner Decisions Record | `docs/reports/upgrades/stage-3-owner-decisions.md` |
| Implementation Report | `docs/reports/upgrades/stage-3-implementation-report.md` |
| Test Report | `docs/reports/upgrades/stage-3-test-report.md` |
| Final Status | **ACCEPTED — CLOSED** (by explicit owner approval) |
| Next Stage | **Stage 4 — NEXT — DESIGN REVIEW ONLY (not started; implementation NOT AUTHORIZED)** |
| Stage 5 | **NOT STARTED** |
| Production Release | **BLOCKED pending Stage 4 completion and verification** |
| Git Commit / Push / PR / Deployment | **NOT AUTHORIZED / NOT PERFORMED** |

---

## 1. Formal Owner Acceptance Decision

With explicit owner approval recorded on `2026-12-30`:

> Stage 3 accepted and closed. D1 compatibility limitations remain documented. Production release remains blocked until Stage 4.

Accordingly:

- **Stage 3 — Dexie v3 & Cash Pool Domain Engine (Revision 3.1)** is formally **ACCEPTED — CLOSED**.
- All prior design, checklist, owner-decision, implementation, test, audit, and acceptance records under `docs/reports/upgrades/` are preserved intact without rewriting historical results.
- **Stage 4** is designated **NEXT — DESIGN REVIEW ONLY** and has **not** started; Stage 4 implementation is **NOT AUTHORIZED**.
- **Stage 5** (Cash Pool UI) is **NOT STARTED**.
- **Production release and deployment remain BLOCKED** until Stage 4 resolves Backup v3 and Recovery DB compatibility and all verification checks pass.

---

## 2. Stage 3 Scope & Binding Owner Decisions

Stage 3 upgraded Dexie to schema v3 (9 object stores), added the pure integer Cash Pool domain engine, extended repositories with full `ssb-ledger-mutation` Web Lock coordination (22 ordinary coordinated mutation operations), and added Stage 3 unit and integration test coverage with zero UI changes and zero new dependencies.

Authoritative owner decisions applied under Revision 3.1 (`docs/reports/upgrades/stage-3-owner-decisions.md`):

| Decision | Approved Option | Binding Requirement |
| --- | --- | --- |
| D1 — Backup/Recovery boundary | **Option C** | Keep Backup v2 and Recovery DB v1 completely untouched during Stage 3. No temporary shims, no stripping `paymentMode`, and no weakened validation. Compatibility resolution is deferred to Stage 4. |
| D2 — Contribution correction | **Option A** | Use soft-delete (`deletedAt`) and guarded in-place updates (`updateContribution`) with zero reversal-entry store. Reject edits/deletions that would push derived `availableMinor < 0`. `restoreContribution` validates trip and friend existence. Never silently alter existing expenses or allocations. |
| D3 — Duplicate `FRIEND_POOL` allocations | **Option B** | Allow multiple `FRIEND_POOL` allocation rows for the same contributor on one expense when `paymentMode` values differ (`'CASH'`, `'UPI'`, `'CREDIT_CARD'`, or `null`). Reject duplicate `(expenseId, contributorFriendId, paymentMode)` tuples (`null` treated as its own distinct mode value). Validate inside the `'rw'` transaction boundary and aggregate slices against available balance. |
| D4 — Cloud mapper TypeScript exception | **Option A** | Exact 1-line compatibility edit (`paymentMode: null,`) inside `reconstructSharedLedger` in `src/data/cloud/cloudMappers.ts`. Zero other changes to Firebase, Firestore rules, auth, env, sync, or cloud DTO files. |

---

## 3. Final Verification Results

Reported verification results from `docs/reports/upgrades/stage-3-test-report.md` (the complete test suite and TypeScript checks are **NOT** described as fully green due to the documented D1 Option C boundary):

| Verification | Result |
| --- | --- |
| Cash Pool engine tests | 12/12 passed |
| Cash Pool repository integration tests | 11/11 passed |
| Total Stage 3 tests | 23/23 passed |
| Full suite | 28/30 files; 223/235 tests passed |
| Known Backup/Recovery failures | 12 |
| Production build | Passed |
| Lint | 1 documented D1 compatibility error |
| Test typecheck | 5 documented D1 compatibility errors |

Summary of documented D1 compatibility errors/failures (full per-test breakdown preserved in `docs/reports/upgrades/stage-3-test-report.md`):
- **Lint (`bun run lint`, 1 error):** `src/domain/backup/backupV2Validator.ts(616,3)` — missing `paymentMode` on `Expense`.
- **Test typecheck (`bun run typecheck:tests`, 5 errors):** `src/domain/backup/backupV2Validator.ts(616,3)`, `tests/integration/safeRestoreAndRecovery.test.ts(777,15)`, and `tests/unit/backupV2Validator.test.ts(86,9; 101,9; 116,9)`.
- **Runtime test failures (`bun run test`, 12 failures):** `tests/integration/backupExportImport.test.ts` (4 failures) and `tests/integration/safeRestoreAndRecovery.test.ts` (8 failures), all triggered by untouched Backup v2 rejecting `paymentMode` (`UNKNOWN_FIELD: $.data.expenses[*].paymentMode`).

---

## 4. Accepted Interim D1 Compatibility Limitations

The following interim limitations are explicitly **accepted under D1 Option C** and **NOT** represented as resolved or verified:

- Backup v2 still expects the original seven-store format and 13-key `Expense` shape (without `paymentMode`, `cashPoolContributions`, or `expenseFundingAllocations`).
- Dexie v3 `Expense` records include the required `paymentMode: ExpensePaymentMode | null` field (14 keys).
- Backup v2 and Recovery DB v1 were intentionally left untouched under D1 Option C; no temporary shims were introduced and no validation rules were weakened.
- All 12 runtime Backup/Recovery test failures, 1 lint error, and 5 test-typecheck errors remain documented in `docs/reports/upgrades/stage-3-test-report.md`.
- These limitations **must** be resolved through a separately authorized Stage 4 design review and implementation.
- **Production deployment and release remain BLOCKED until Stage 4 resolves Backup v3 and Recovery compatibility and verification passes.**

---

## 5. Additional Deferred / Non-Blocking Observations

- **Git baseline/diff verification:** Unavailable because `/app/applet` contains no `.git` metadata. No branch, commit hash, or Git diff verification is claimed.
- **Prior deferred items:** Items deferred in `docs/reports/upgrades/stage-1-acceptance.md` and `docs/reports/upgrades/stage-2-acceptance.md` remain deferred and are not represented as verified.
- **Pre-existing non-blocking warnings:** Vite chunk size warning (`>500 kB`) on the production bundle remains non-blocking.

---

## 6. Authorization Boundaries Confirmed

- [x] Stage 3 — Dexie v3 & Cash Pool Domain Engine (Revision 3.1) formally **ACCEPTED — CLOSED**.
- [ ] Stage 4 — **DESIGN REVIEW ONLY** (not started; implementation **NOT AUTHORIZED**).
- [ ] Stage 5 — **NOT STARTED** (Cash Pool UI remains unauthorized).
- [ ] Production release / Vercel deployment — **BLOCKED** pending Stage 4 completion and verification.
- [ ] Git commit / push / PR — **NOT AUTHORIZED / NOT PERFORMED**.
- [x] Documentation-only closure: zero application source files, test files, Dexie schemas/migrations, Backup v2 / Recovery DB v1 files, Firebase/cloud files, or package lockfiles were modified.

---

## 7. Reference Trail (Preserved Intact)

- `docs/reports/upgrades/stage-3-design-report.md`
- `docs/reports/upgrades/stage-3-design-review-checklist.md`
- `docs/reports/upgrades/stage-3-owner-decisions.md`
- `docs/reports/upgrades/stage-3-implementation-report.md`
- `docs/reports/upgrades/stage-3-test-report.md`
- `docs/reports/upgrades/stage-2-acceptance.md`
- `docs/reports/upgrades/stage-1-acceptance.md`
