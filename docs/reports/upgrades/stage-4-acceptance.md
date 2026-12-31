# SplitCircle — Stage 4 Formal Acceptance & Closure Record

| Field | Value |
| --- | --- |
| Document | `docs/reports/upgrades/stage-4-acceptance.md` |
| Scope Closed | **Stage 4 — Backup v3 & Recovery Compatibility** |
| Owner Approval Date | `2027-01-01` |
| Design Baseline | `docs/reports/upgrades/stage-4-design-report.md` |
| Design Review Checklist | `docs/reports/upgrades/stage-4-design-review-checklist.md` |
| Implementation Report | `docs/reports/upgrades/stage-4-implementation-report.md` |
| Audit Report | `docs/reports/upgrades/stage-4-audit-report.md` |
| Audit Verdict | **CONDITIONAL PASS** (0 Critical, 0 High, 0 Medium; 4 Low/Info `F-1`–`F-4`; 2 limitations `F-5`–`F-6`) |
| Final Status | **ACCEPTED — FORMALLY CLOSED** |
| Stage 5 Status | **Design approved by owner; Stage 5 implementation NOT STARTED** |
| Production Release / Deployment | **NOT AUTHORIZED** |
| Physical-Device QA | **NOT VERIFIED / DEFERRED** (Stage 4 closure does not imply physical-device QA has passed) |
| Git Commit / Push / PR | **NOT AUTHORIZED / NOT PERFORMED** |

---

## 1. Formal Owner Acceptance Decision

On `2027-01-01`, the owner explicitly approved **Stage 4 — Backup v3 & Recovery Compatibility** for formal acceptance and closure.

Accordingly:
- **Stage 4 — Backup v3 & Recovery Compatibility** is **ACCEPTED — FORMALLY CLOSED**.
- The interim Stage 3 Owner Decision **D1 Option C** Backup/Recovery compatibility boundary is resolved across all 9 Dexie v3 object stores while preserving strict, checksum-first read-only compatibility for legacy Backup v2 files and pre-Stage-4 `sourceDexieSchemaVersion: 2` recovery snapshots.
- No separate `stage-4-test-report.md` exists; per closure instructions, no missing test report was created and no test evidence was invented.
- All historical Stage 1, Stage 1.1, Stage 2, Stage 3, and Stage 4 reports under `docs/reports/upgrades/` remain preserved unchanged.

---

## 2. Approved Design Decisions & Clarifications

All eight Stage 4 owner decisions (**Q1–Q8**) were approved as **Option A** and verified in `stage-4-implementation-report.md` and `stage-4-audit-report.md`:

| ID | Topic | Approved Decision |
| --- | --- | --- |
| **Q1** | Module layout | **Option A** — Separate `backupV3Types.ts` and `backupV3Validator.ts`; retain strict legacy `backupV2Types.ts` and `backupV2Validator.ts` (7 stores, 13-key `ExpenseV2`). |
| **Q2** | Timestamp ordering | **Option A** — Preserve v2 parity; do not introduce new `createdAt <= updatedAt` rejection on historical Cash Pool or allocation records. |
| **Q3** | Soft-deleted funded expenses | **Option A** — Allow restoring valid historical backups containing soft-deleted funded expenses whose contribution was later soft-deleted (while enforcing structural, FK, D3, payment-mode non-contradiction, and exact-sum checks). |
| **Q4** | Recovery DB schema version | **Option A** — Keep `RECOVERY_SCHEMA_VERSION = 1` with `RecoverySnapshotV1` discriminated union on `sourceDexieSchemaVersion: 2 \| 3`. |
| **Q5** | Backup UI copy | **Option A** — Minimal copy/table update in `BackupView.tsx` and `AppShell.tsx` (`all 9 local ledger stores`, `Backup Format v3`, legacy v2 normalization notice, `deletedContributionCount`). |
| **Q6** | Error codes | **Option A** — Add `INVALID_CASH_POOL`, `INVALID_FUNDING_ALLOCATION`, and `NEGATIVE_POOL_BALANCE` to `BackupValidationErrorCode`. |
| **Q7** | `ValidatedRestorePlan` versioning | **Option A** — Retain original imported `backupSchemaVersion: 2 \| 3`, add `normalizedFromVersion: 2 \| null`, preserve original verified `sha256`, and carry normalized 9-store data/counts. |
| **Q8** | Explicit `Expense.paymentMode` | **Option A** — Strict separation: v2 envelopes MUST omit `paymentMode` (hybrid v2/v3 rejected); v3 envelopes MUST include `paymentMode` as an explicit own property (`null \| 'CASH' \| 'UPI' \| 'CREDIT_CARD'`). |

**Three additional design clarifications incorporated:**
1. **Checksum-first legacy v2 import and recovery replay:** Raw legacy v2 payloads are strictly validated (rejecting hybrid fields) and their original un-normalized SHA-256 checksum is verified **before** normalization to v3.
2. **Full 9-store clearing on restore/replay:** Phase 2 atomically clears all 9 production stores (including `cashPoolContributions` and `expenseFundingAllocations`) before inserting normalized records, preventing orphaned Cash Pool rows when restoring a legacy v2 backup or replaying a v2 recovery snapshot.
3. **Clean synthetic Backup v3 envelope domain:** Recovery replay constructs an 8-key synthetic Backup v3 envelope containing zero recovery-only keys (`recoveryFormatId`, `recoverySchemaVersion`, `snapshotId`, `restoreId`, `createdAt`, `sourceAppVersion`, `sourceDexieSchemaVersion`, `status`) before running checksum, `validateBackupV3Object`, and re-verification.

---

## 3. Verification Evidence Summary

No tests were re-run as part of this documentation-only closure record. Evidence is recorded accurately by source:

### Implementation-Reported Verification (`stage-4-implementation-report.md`)
| Check | Reported Result |
| --- | --- |
| Test files | **31/31 passed** |
| Total tests | **249/249 passed** |
| `bun run lint` (`tsc --noEmit`) | **PASS** |
| `bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`) | **PASS** |
| `bun run build` (`vite build`) | **PASS** |

### Independent Audit Verification (`stage-4-audit-report.md`, verdict: `CONDITIONAL PASS`)
| Check | Independently Verified Result |
| --- | --- |
| `tests/unit/coordinationCoverageAudit.test.ts` | **1/1 test file, 3/3 tests passed** |
| Audit areas A–E (Phase 2/3 semantics, v2 checksum-first import, v2/v3 recovery replay, Backup v3 validation/invariants, coordination invariants) | **PASS** (0 Critical, 0 High, 0 Medium defects) |
| Audit area F (protected boundaries & scope) | **CONDITIONAL** solely due to absent `.git` metadata in `/app/applet`; zero unauthorized Cash Pool/payment-mode leakage found outside the approved Stage 3 D4 line (`src/data/cloud/cloudMappers.ts:332`) |

---

## 4. Preserved Audit Findings & Acceptance Dispositions

All six findings from `docs/reports/upgrades/stage-4-audit-report.md` are retained intact without removal or downgrading:

| Finding | Severity | Acceptance Disposition | Why It Matters | When to Revisit |
| --- | --- | --- | --- | --- |
| **F-1** | Low (Docs) | Defer stale `restoreService` JSDoc cleanup. | Stale header comments mentioning `"7-store"` and `"validateBackupV2Object"` (`src/data/backup/restoreService.ts:8–14`) can mislead future maintainers during audits or refactors, even though runtime behavior is 9-store and v3. | Next scheduled maintenance/docs cleanup pass or the next time `restoreService.ts` is modified under explicit authorization. |
| **F-2** | Low (Docs) | Defer stale `backupV2Types` comments and legacy export cleanup. | Outdated comments (`"recoverySchemaVersion (1, deferred to M6.3.2)"`, `"Dexie production schema version (2)"`) and unused legacy exports (`src/domain/backup/backupV2Types.ts`) add maintenance noise and risk accidental use of superseded types. | Next scheduled Backup types cleanup pass when legacy v2 interfaces are reviewed. |
| **F-3** | Low (Tests) | Retain explicit Backup v3 OD-05 50k/store and 100k-total cap tests as a low-priority test coverage improvement. | Although OD-05 cap checks are implemented in `backupV3Validator.ts:1213–1297` and tested on v2, having no dedicated 9-store v3 unit test leaves a minor regression gap against accidental cap changes for very large backups. | Low-priority test-hardening pass or prior to release readiness verification. |
| **F-4** | Low (Info) | Informational only; no action currently required. | Phase 3 (`restoreService.ts:444–459`) does not perform a second redundant checksum re-hash after `validateBackupV3Object` (unlike `replayRecoverySnapshot`), though `postDigest === expectedDataDigest` already confirms byte-exact 9-store fidelity. | Only if `restoreService.ts` Phase 3 verification logic is refactored in a future stage. |
| **F-5** | Limitation | Git provenance/diff verification unavailable because `/app/applet` has no `.git` metadata. | Without Git history/diff metadata, complete independent verification of every changed file against pre-Stage-4 baselines cannot be established inside this workspace; audit provenance remains constrained. | Whenever the workspace is inspected or merged inside an external Git repository with full commit history, and in future stage acceptance records. |
| **F-6** | Limitation | Physical-device Android PWA/browser QA deferred to release readiness. | Automated Vitest/`fake-indexeddb` runs do not prove real-world WebView/Android IndexedDB quota handling, tab kills, interrupted restore replay, or Backup v3 / legacy v2 file export/import UX. **Stage 4 closure does not imply physical-device QA has passed.** | Mandatory release-readiness QA gate (alongside Stage 5 UI testing and M7.5/M7.6 checklist sign-off) before any production release or deployment. |

---

## 5. Closure Boundaries

- [x] **Stage 4 — Backup v3 & Recovery Compatibility** is **ACCEPTED — FORMALLY CLOSED**.
- [x] **Stage 5 design** has subsequently received owner approval, while **Stage 5 implementation has NOT started**.
- [ ] **Production release and Vercel deployment** are **NOT AUTHORIZED**.
- [ ] **Physical-device Android PWA/browser QA (`F-6`)** is **NOT VERIFIED / DEFERRED** to release readiness.
- [ ] **Git commit, push, PR** are **NOT AUTHORIZED / NOT PERFORMED**.
- [x] **Documentation-only closure:** Zero application source files, test files, configuration files, Dexie/Backup/Recovery schemas, migrations, Backup or Recovery implementations, Firebase/cloud files, or dependencies were modified.

---

## 6. Reference Trail (Preserved Intact)

- `docs/reports/upgrades/stage-4-design-report.md`
- `docs/reports/upgrades/stage-4-design-review-checklist.md`
- `docs/reports/upgrades/stage-4-implementation-report.md`
- `docs/reports/upgrades/stage-4-audit-report.md`
- `docs/reports/upgrades/stage-3-acceptance.md`
- `docs/reports/upgrades/stage-2-acceptance.md`
- `docs/reports/upgrades/stage-1-acceptance.md`
