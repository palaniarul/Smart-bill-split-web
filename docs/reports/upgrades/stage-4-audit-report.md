# SplitCircle — Stage 4 Focused Independent Audit Report

**Stage:** Stage 4 — Backup v3 & Recovery Compatibility  
**Date:** 2026-12-31  
**Mode:** STRICT READ-ONLY INDEPENDENT AUDIT  
**Design Baseline:** `docs/reports/upgrades/stage-4-design-report.md`  
**Design Review Checklist:** `docs/reports/upgrades/stage-4-design-review-checklist.md`  
**Implementation Report Audited:** `docs/reports/upgrades/stage-4-implementation-report.md`  
**Final Verdict:** **CONDITIONAL PASS**

---

## 1. Audit Scope & Read-Only Declaration

This focused, independent audit inspected the actual source code and test suites implementing **Stage 4 — Backup v3 & Recovery Compatibility** against the approved design baseline and owner decisions **Q1–Q8 (Option A)**.

- **Read-only compliance:** No source, test, configuration, schema, Firebase, environment, lockfile, or existing documentation files were modified, created, deleted, renamed, or reformatted.
- **Sole created file:** `docs/reports/upgrades/stage-4-audit-report.md` (this report).
- **No remediation, acceptance, release, or Stage 5 work performed.** No Git commit, push, PR, or Vercel deployment was executed.
- **Git provenance disclaimer:** `.git` does not exist in `/app/applet` (`ls: cannot access '.git': No such file or directory`). Complete independent diff verification against the pre-Stage-4 tree cannot be established, and file timestamps were not used to infer change scope.

---

## 2. Design Baseline & Approved Owner Decisions (Q1–Q8)

All eight owner decisions were approved as **Option A** and verified against the live implementation:

| ID | Approved Decision | Audit Check |
|---|---|---|
| Q1 | Separate `backupV3Types.ts` and `backupV3Validator.ts`; retain strict legacy v2 modules | **Confirmed** — split files present; `backupV2Types.ts` / `backupV2Validator.ts` remain strict 7-store, 13-key `ExpenseV2` |
| Q2 | Preserve v2 timestamp parity (no new `createdAt <= updatedAt` rejection) | **Confirmed** — `validateCashPoolContribution` and `validateExpenseFundingAllocation` validate UTC format only |
| Q3 | Allow restoring historically valid soft-deleted funded expenses with later-deleted contributions | **Confirmed** — `calculateTripCashPoolSummary` excludes soft-deleted expenses and contributions while structural/FK/D3/sum/non-contradiction checks still apply to all allocations |
| Q4 | Keep `RECOVERY_SCHEMA_VERSION = 1` with `sourceDexieSchemaVersion: 2 \| 3` union | **Confirmed** — `recoverySchema.ts` remains v1 (`meta`, `snapshots`); `recoveryTypes.ts` uses strict discriminated union |
| Q5 | Minimal UI copy/table update in `BackupView.tsx` & `AppShell.tsx` | **Confirmed** — 9-store table, `Backup Format v3`, legacy v2 normalization notice, `deletedContributionCount` summary |
| Q6 | Add `INVALID_CASH_POOL`, `INVALID_FUNDING_ALLOCATION`, `NEGATIVE_POOL_BALANCE` | **Confirmed** — all three added to `BackupValidationErrorCode` in `backupV2Types.ts:116–118` and emitted by `backupV3Validator.ts` |
| Q7 | `ValidatedRestorePlan` retains original `backupSchemaVersion: 2 \| 3`, `normalizedFromVersion: 2 \| null`, original verified `sha256`, and normalized 9-store data/counts | **Confirmed** — `createImmutableRestorePlan` (`backupV3Validator.ts:1994–2035`) |
| Q8 | Strict `Expense.paymentMode`: omitted in v2; mandatory own property in v3 | **Confirmed** — `EXPENSE_KEYS` (13 keys) in `backupV2Validator.ts:115–129`; `EXPENSE_V3_KEYS` (14 keys) + own-property check in `backupV3Validator.ts:133–148, 628–637` |

---

## 3. Files & Critical Functions Inspected

**Source files inspected directly:**
- `src/data/backup/restoreService.ts` (`readAllNineStoresReadOnly`, `markSnapshotFailedPreservingBarrier`, `runPhase2Phase3AndFinalize`, `executeFullReplacementRestore`, `replayRecoverySnapshot`, `computeRecoverySnapshotChecksum`, `computeNormalizedDataDigest`)
- `src/data/backup/backupImporter.ts` (`computeChecksumOrIssues`, `prepareBackupImportFromText`, `prepareBackupImportFromFile`)
- `src/data/backup/backupExporter.ts` (`exportBackupV3`, `serializeBackupV3ForDownload`, `buildBackupFilename`)
- `src/domain/backup/backupV2Types.ts` (`ExpenseV2`, `BackupValidationErrorCode`, `BACKUP_STORE_NAMES`)
- `src/domain/backup/backupV2Validator.ts` (`validateExpense`, `validateBackupV2Object`, `validateBackupV2Text`)
- `src/domain/backup/backupV3Validator.ts` (`validateExpenseV3`, `validateCashPoolContribution`, `validateExpenseFundingAllocation`, `normalizeV2EnvelopeToV3`, `validateBackupV3Object`, `validateNormalizedV3Envelope`, `validateBackupV3Text`, `createImmutableRestorePlan`)
- `src/domain/backup/recoveryTypes.ts` (`RecoverySnapshotV1FromDexieV2`, `RecoverySnapshotV1FromDexieV3`, `validateRestoreState`, `validateRecoverySnapshotStructure`, `validateActiveBarrierReference`)
- `src/domain/backup/canonicalJson.ts` (lines 1–45)
- `src/data/backup/checksum.ts` (full file)
- `src/data/database/recoverySchema.ts` (full file)
- `src/features/backup/BackupView.tsx` (lines 515–690)
- `src/app/App.tsx` (lines 85–120)
- `src/app/AppShell.tsx` (lines 720–745)

**Test files & audits inspected:**
- `tests/unit/coordinationCoverageAudit.test.ts` (full file)
- Test names/structure via grep across `tests/unit/backupV3Validator.test.ts`, `tests/unit/backupV2Validator.test.ts`, `tests/unit/recoveryMetadataValidation.test.ts`, `tests/integration/backupExportImport.test.ts`, `tests/integration/safeRestoreAndRecovery.test.ts`

---

## 4. Findings by Audit Area (A–F)

### Area A — Phase 2 and Phase 3 Failure Semantics (**PASS**)

Inspected `src/data/backup/restoreService.ts:291–572`.

1. **Single atomic 9-store production `'rw'` transaction:** Verified at `restoreService.ts:311–323` (`db.transaction('rw', [categories, trips, friends, tripFriends, expenses, expenseParticipants, settlements, cashPoolContributions, expenseFundingAllocations], ...)`).
2. **Clear child→parent & insert parent→child:** Verified at lines `326–334` (clears `expenseFundingAllocations`, `expenseParticipants`, `settlements`, `cashPoolContributions`, `expenses`, `tripFriends`, `friends`, `trips`, `categories`) and lines `337–363` (bulkAdds `categories`, `trips`, `friends`, `tripFriends`, `cashPoolContributions`, `expenses`, `expenseParticipants`, `expenseFundingAllocations`, `settlements`).
3. **In-transaction 9-store count verification:** Verified at lines `366–404` (`countsEqual(actualCounts, targetCounts)` across all 9 stores; throws inside the transaction to abort and roll back on mismatch).
4. **Phase 2 failure rollback & barrier retention:** Caught at lines `407–419`. Calls `markSnapshotFailedPreservingBarrier` and throws `RestoreExecutionError` with `phase: 'PHASE_2_REPLACE'`, `barrierRetained: true`, and message stating `"Replacement failed and was rolled back"`.
5. **Phase 3 executes separately after Phase 2 commits:** Verified at lines `421–472`. Calls `readAllNineStoresReadOnly(db)` in a separate `'r'` transaction outside Phase 2, verifies 9-store counts (`426–428`), `postDigest !== expectedDataDigest` (`430–433`), builds an 8-key synthetic Backup v3 envelope (`435–452`), computes `envelopeSha256`, and runs `validateBackupV3Object(syntheticEnvelope)` (`455–459`).
6. **Phase 3 failure semantics:** Caught at lines `460–472`.
   - Does **NOT** describe Phase 2 as rolled back (`"Post-restore verification failed. Recovery barrier retained: ..."`).
   - Calls `markSnapshotFailedPreservingBarrier` leaving the recovery barrier active (`activeRestore: true`) and snapshot preserved (`status: 'FAILED'`).
   - Ordinary mutations stay blocked by `activeRestore: true` in `ledgerCoordinator` / `readAuthoritativeRecoveryState`.
   - `restoreGeneration` is **NOT** incremented.
   - Controlled recovery replay remains possible (`validateActiveBarrierReference` allows `'READY'` and `'FAILED'`).
7. **Finalization strictly after Phase 3 succeeds:** Verified at lines `474–563`. Only reached if Phase 3 completes without throwing. Runs one atomic `recoveryDb.transaction('rw', [snapshots, meta])` that marks snapshot `'COMPLETED'`, increments `restoreGeneration`, and clears `activeRestore`, `activeRestoreId`, `activeSnapshotId`. `mirrorRestoreGenerationToCache` (`562`) runs strictly after finalization commits.

*Non-defect observation (Low / Informational — F-4):* Phase 3 computes `envelopeSha256` before calling `validateBackupV3Object` (`444–455`) and does not perform a redundant second `computeBackupEnvelopeChecksum(validation.envelope)` call like `replayRecoverySnapshot` does (`974–996`). Because `postDigest === expectedDataDigest` (`431`) already independently verifies byte-exact equality of all 9 store arrays, data integrity is not weakened.

### Area B — Legacy Backup v2 Import: Checksum-First Security (**PASS**)

Inspected `backupV2Types.ts`, `backupV2Validator.ts`, `backupV3Types.ts`, `backupV3Validator.ts`, and `backupImporter.ts:144–195`.

Actual execution order confirmed verbatim in `backupImporter.ts`:
1. Dispatch check (`149–153`): plain object with own property `backupSchemaVersion === 2`.
2. Strict raw v2 validation (`154`): `validateBackupV2Object(parsed)` enforces exact 7 stores (`BACKUP_STORE_NAMES`) and exact 13-key `ExpenseV2` (`EXPENSE_KEYS`, `backupV2Validator.ts:115–129`). Hybrid v2/v3 fields (`paymentMode`, `cashPoolContributions`, `expenseFundingAllocations`) fail `checkExactKeys` as `UNKNOWN_FIELD`.
3. Checksum verification **BEFORE** normalization (`159–176`): `computeChecksumOrIssues(v2Validation.envelope)` hashes the un-normalized v2 envelope (omitting top-level `integrity`) and rejects mismatch with `INVALID_CHECKSUM`. Tampered legacy v2 input fails here before `normalizeV2EnvelopeToV3` is ever called.
4. Pure normalization (`178`): `normalizeV2EnvelopeToV3(v2Validation.envelope)` adds `paymentMode: null` to every expense and sets both Cash Pool stores and counts to `[]` / `0`.
5. Post-normalization v3 validation (`179–182`): `validateNormalizedV3Envelope(normalizedUnsignedV3)` runs the full `validateBackupV3Object` suite.
6. Immutable plan preserves original verified SHA-256 (`184–191`): `originalBackupSchemaVersion: 2`, `normalizedFromVersion: 2`, `verifiedOriginalSha256: v2Checksum.sha256`.

### Area C — Legacy v2 and Native v3 Recovery Replay (**PASS**)

Inspected `recoveryTypes.ts`, `recoverySchema.ts`, and `restoreService.ts:810–1013`.

1. **Recovery DB remains schema v1:** `recoverySchema.ts:30–55` defines `RECOVERY_V1_STORES = { meta: 'key', snapshots: 'key' }` at `CURRENT_RECOVERY_SCHEMA_VERSION = 1`.
2. **Strict discriminated union:** `recoveryTypes.ts:89–103` defines `RecoverySnapshotV1FromDexieV2` (`sourceDexieSchemaVersion: 2`, 7 stores) and `RecoverySnapshotV1FromDexieV3` (`sourceDexieSchemaVersion: 3`, 9 stores). `validateRecoverySnapshotStructure` (`383–409`) rejects any other version and rejects mismatched/hybrid store key sets (e.g., Cash Pool stores in a v2 snapshot or missing Cash Pool stores in a v3 snapshot).
3. **Original unnormalized snapshot checksum verified first:** `restoreService.ts:849–871` runs `computeRecoverySnapshotChecksum(snapshot)` (excluding top-level `integrity` and `status`) and rejects mismatch with `phase: 'RECOVERY_REPLAY'`, `barrierRetained: true`, zero production writes.
4. **Raw v2 payload validated before normalization:** For `snapshot.sourceDexieSchemaVersion === 2`, lines `881–910` wrap the raw 7-store data in a temporary `BackupEnvelopeV2` and run `validateBackupV2Object` (rejecting hybrid records) before calling `normalizeV2EnvelopeToV3`.
5. **Synthetic Backup v3 envelope contains exactly 8 approved keys:** Lines `919–951` construct `{ formatId, backupSchemaVersion: 3, appVersion, exportedAt, sourcePlatform, recordCounts, data, integrity }` — zero recovery-only keys (`recoveryFormatId`, `recoverySchemaVersion`, `snapshotId`, `restoreId`, `createdAt`, `sourceAppVersion`, `sourceDexieSchemaVersion`, `status`).
6. **Synthetic checksum + v3 validation + independent re-verification:** Lines `930–996` compute `envelopeSha256`, run `validateBackupV3Object(syntheticEnvelope)`, and re-verify `computeBackupEnvelopeChecksum(validation.envelope) === validation.envelope.integrity.sha256` before calling `runPhase2Phase3AndFinalize`.
7. **Native v3 path:** Lines `911–914` pass 9-store v3 data directly into the same synthetic envelope, checksum, `validateBackupV3Object`, and re-verification pipeline.
8. **Full 9-store clearing on legacy v2 replay:** Because `replayRecoverySnapshot` delegates to `runPhase2Phase3AndFinalize`, lines `326–334` clear all 9 production stores (including `cashPoolContributions` and `expenseFundingAllocations`) before inserting the normalized records.

### Area D — Backup v3 Validation and Financial Invariants (**PASS**, with 1 Low test-gap note)

Inspected `src/domain/backup/backupV3Validator.ts` (full 2,036 lines).

- **Exact 9-store & per-record key sets:** `STORE_KEYS` (9 stores), `EXPENSE_V3_KEYS` (14), `CASH_POOL_CONTRIBUTION_KEYS` (11), `EXPENSE_FUNDING_ALLOCATION_KEYS` (9), all checked with `checkExactKeys` rejecting unknown fields and prototype-pollution keys (`__proto__`, `constructor`, `prototype`).
- **Mandatory own `Expense.paymentMode`:** Enforced at `backupV3Validator.ts:628–637` via `Object.prototype.hasOwnProperty.call(raw, 'paymentMode')` and `null | isValidExpensePaymentMode(...)`.
- **D2 soft-delete compatibility:** Soft-deleted contributions (`deletedAt !== null`) remain validated structurally, for FK/currency integrity, and are preserved verbatim; active-only filtering is delegated to `calculateTripCashPoolSummary`.
- **D3 Option B uniqueness:** Lines `1423–1444` reuse Stage 3 `buildFriendPoolAllocationKey(expenseId, contributorFriendId, paymentMode)` directly; allows same contributor on one expense across distinct payment modes and rejects duplicate tuples (including duplicate `null` mode) with `DUPLICATE_COMPOSITE_KEY`.
- **Q3 soft-deleted funded expenses:** Lines `1714–1745` enforce payment-mode non-contradiction (`expense.paymentMode === null` when allocations exist) and exact safe-integer allocation sum equality (`sumMinor === expense.totalAmountMinor`) for **both** active and soft-deleted expenses, while `calculateTripCashPoolSummary` (`1839–1853`) evaluates active derived pool balances only.
- **Referential & currency checks:** Verified for `cashPoolContributions` (`1567–1590`: `tripId`, `currencyCode === trip.currencyCode`, `friendId`) and `expenseFundingAllocations` (`1594–1628`: `expenseId`, `tripId`, `allocation.tripId === expense.tripId`, non-null `contributorFriendId`).
- **No negative derived pool balances:** Lines `1839–1853` reject `row.availableMinor < 0` with `NEGATIVE_POOL_BALANCE`.
- **Helper reuse:** Reuses `calculateTripBalances`, `computeEqualSplitShares`, `validateCustomSplitShares`, `isValidExpensePaymentMode`, `isValidFundingSourceType`, `buildFriendPoolAllocationKey`, `calculateTripCashPoolSummary`, and `assertSafeIntegerResult` directly — zero duplicated financial logic.
- **OD-05 limits across 9 stores:** Implemented at lines `1213–1297` (`MAX_BACKUP_STORE_RECORDS = 50_000`, `MAX_BACKUP_TOTAL_RECORDS = 100_000`) with fail-fast return before walking records.
- **Unsupported versions & hybrid payloads:** Legacy v1 rejected with `LEGACY_V1_UNSUPPORTED`; non-`3` `backupSchemaVersion` rejected with `UNSUPPORTED_VERSION`; non-plain objects and prototype keys rejected cleanly.

*Minor test gap (Low — F-3):* `tests/unit/backupV3Validator.test.ts` (9 tests) does not include a dedicated OD-05 cap test (50k per-store / 100k total spanning 9 stores), though the cap logic itself is present in `backupV3Validator.ts` and tested on v2 in `tests/unit/backupV2Validator.test.ts:477`.

### Area E — Coordination and Concurrency Invariants (**PASS**)

Independently inspected `tests/unit/coordinationCoverageAudit.test.ts` (624 lines) and executed it directly via Vitest:

- **22 coordinated mutations:** Verified intact across `dexieRepositories.ts` (21) and `schema.ts` (1); all 22 pass behavioral rejection tests on active barrier, missing metadata, and absent Web Locks with zero writes.
- **Exactly 1 production `db.transaction('rw')` in `restoreService.ts`:** Confirmed (Phase 2 at line `311`).
- **Exactly 4 `.transaction('rw')` calls in `restoreService.ts`:** Confirmed (`markSnapshotFailedPreservingBarrier` line `265`, Phase 2 line `311`, Finalization line `480`, Phase 1C line `723`).
- **Exclusive lock usage preserved:** `runExclusiveLedgerOperation('backup.fullReplacementRestore', ...)` (`599`) and `runExclusiveLedgerOperation('backup.recoveryReplay', ...)` (`824`).
- **Zero `runCoordinatedMutation` and zero `localStorage.getItem` in `restoreService.ts`:** Confirmed by both grep and passing audit test.
- **Result:** `bunx vitest run tests/unit/coordinationCoverageAudit.test.ts` → **1/1 test file passed, 3/3 tests passed** (1.68s).

### Area F — Protected Boundaries and Scope (**CONDITIONAL — `.git` Unavailable**)

- **Dexie production schema:** Confirmed `CURRENT_SCHEMA_VERSION === 3` with exact 9 stores via `coordinationCoverageAudit.test.ts`.
- **Recovery DB schema:** Confirmed `CURRENT_RECOVERY_SCHEMA_VERSION === 1` (`src/data/database/recoverySchema.ts:30–55`).
- **Canonical JSON & checksum:** Confirmed `sorted-keys-utf8-no-ws-v1` and Web Crypto SHA-256 helpers unchanged in structure (`canonicalJson.ts`, `checksum.ts`).
- **Cloud-sync pause preserved:** Confirmed `pauseAllCloudSyncLinks(...)` remains intact in `src/app/App.tsx:106–108` after `executeFullReplacementRestore`.
- **Zero Cash Pool / payment-mode leakage into cloud or core financial engines:** Grep across `src/data/firebase`, `src/data/cloud`, `src/features/cloud`, `src/domain/balances`, `src/domain/settlements`, and `src/domain/expenses` returned **only** the previously approved Stage 3 D4 Option A line (`src/data/cloud/cloudMappers.ts:332: paymentMode: null,`).
- **Unavailable Git metadata:** Because `.git` is absent in `/app/applet`, this audit cannot independently prove that zero unauthorized edits occurred in `package.json`, `bun.lock`, `vercel.json`, `.env*`, `swUpdateSafety.ts`, `navigation.ts`, `cashPoolEngine.ts`, or other protected files beyond inspecting their current state.

---

## 5. Verification Commands & Results

### Independently Executed During This Audit (Non-Mutating)
| Command | Exit | Result |
|---|---|---|
| `grep -rnIE 'cashPool\|paymentMode\|fundingAllocation\|expenseFundingAllocations\|cashPoolContributions' src/data/firebase src/data/cloud src/features/cloud src/domain/balances src/domain/settlements src/domain/expenses` | 0 | Only `src/data/cloud/cloudMappers.ts:332: paymentMode: null,` |
| `ls -la .git` | 2 (masked by `\|\| true`) | `ls: cannot access '.git': No such file or directory` |
| `grep -rnE '\.transaction\(.rw.\|runCoordinatedMutation\|localStorage\.getItem\|runExclusiveLedgerOperation' src/data/backup/restoreService.ts` | 0 | Only lines `599` & `824` (`runExclusiveLedgerOperation`); zero `runCoordinatedMutation`, zero `localStorage.getItem` |
| `grep -rnE 'normalizeV2EnvelopeToV3\|computeChecksumOrIssues\|validateBackupV2Object\|validateNormalizedV3Envelope' src/data/backup/backupImporter.ts` | 0 | Confirmed order: line `154` (v2 validate) → `159` (v2 checksum) → `178` (normalize) → `179` (v3 validate) |
| `grep -rnE '^\s*(it\|describe)\(' tests/unit/backupV3Validator.test.ts tests/unit/backupV2Validator.test.ts tests/unit/recoveryMetadataValidation.test.ts tests/integration/backupExportImport.test.ts tests/integration/safeRestoreAndRecovery.test.ts` | 0 | Confirmed test suite names/counts (9, 11, 5, 6, 10) |
| `bunx vitest run tests/unit/coordinationCoverageAudit.test.ts` | 0 | **1/1 file passed, 3/3 tests passed** (1.68s) |

### Previously Reported Implementation Results (Not Re-Run in Full During Audit)
From `docs/reports/upgrades/stage-4-implementation-report.md` (run immediately prior to this audit, before only markdown documentation was added):
- `bun run lint` (`tsc --noEmit`): PASS (0 errors)
- `bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`): PASS (0 errors)
- `bun run test` (Vitest): **31/31 test files passed, 249/249 tests passed** (54.64s)
- `bun run build` (`vite build`): PASS (2.59s)

### Checks Not Independently Verified
- Full Git diff / commit provenance (unavailable — no `.git` metadata in `/app/applet`).
- Full 31-file Vitest suite, `tsc`, and `vite build` were not re-executed in this read-only audit per instructions (credible prior run inspected; targeted `coordinationCoverageAudit.test.ts` re-run passed).
- Physical-device Android PWA / browser QA (real IndexedDB quota exhaustion, tab kills, interrupted restore replay).

---

## 6. Consolidated Findings

| ID | Severity | Area | Finding & Evidence | Risk / Affected Workflow | Narrowest Remediation Scope |
|---|---|---|---|---|---|
| **F-1** | **Low** | A / Docs | Stale header doc comment in `src/data/backup/restoreService.ts:8–14` still describes `"7-store"` capture/replace/verify and `"validateBackupV2Object"` (actual implementation is 9-store & `validateBackupV3Object`). | Cosmetic/developer-clarity risk only; zero runtime defect. | Update JSDoc lines `8–14` of `src/data/backup/restoreService.ts`. |
| **F-2** | **Low** | B / Docs | `src/domain/backup/backupV2Types.ts:8–9` still states `"recoverySchemaVersion (1, deferred to M6.3.2)"` and `"Dexie production schema version (2)"`, and unused legacy 7-store `ValidatedRestorePlan` / `BackupImportResult` exports remain (`lines 132–168`). | Maintenance confusion only; zero runtime defect. | Optional cleanup of comments in `backupV2Types.ts` (if desired; keep unused exports only if preserving legacy API). |
| **F-3** | **Low** | D / Tests | `tests/unit/backupV3Validator.test.ts` (9 tests) lacks an explicit OD-05 record-cap test (50,000 per store / 100,000 total across 9 stores). Implementation is present at `backupV3Validator.ts:1213–1297`. | Minor regression-coverage gap on large 9-store backup caps. | Add one unit test in `tests/unit/backupV3Validator.test.ts` asserting `STORE_LIMIT_EXCEEDED` and `TOTAL_LIMIT_EXCEEDED` across 9 stores. |
| **F-4** | **Low** (Info) | A | Phase 3 (`restoreService.ts:444–459`) does not perform a second `computeBackupEnvelopeChecksum(validation.envelope)` re-hash after `validateBackupV3Object`, unlike `replayRecoverySnapshot:974–996`. | None in practice: `postDigest === expectedDataDigest` (`line 431`) already independently confirms byte-exact 9-store fidelity. | Optional parity check after line `459` if desired; no action required. |
| **F-5** | **Limitation** | F | No `.git` metadata in `/app/applet`; complete independent diff verification against pre-Stage-4 baseline is not possible. | Audit provenance limitation (not a code defect). | Document in Stage 4 acceptance record; verify externally if a Git repo exists elsewhere. |
| **F-6** | **Limitation** | QA | Physical-device Android PWA / browser QA for Backup v3 export/import, legacy v2 restore, and interrupted replay has not been performed. | Real-world WebView/storage-quota behavior unverified. | Track as deferred manual QA before/at release readiness. |

**Critical findings:** 0  
**High findings:** 0  
**Medium findings:** 0  
**Low / Informational findings:** 4 (F-1 through F-4)  
**Confirmed non-code limitations:** 2 (F-5, F-6)

---

## 7. Final Verdict

**Verdict: `CONDITIONAL PASS`**

Every critical safety invariant in Audit Areas **A–E** passed direct source inspection with **zero Critical, High, or Medium defects**:
- Phase 2 executes one atomic 9-store `'rw'` transaction (clear child→parent, insert parent→child, in-tx 9-store count verification) with rollback on failure.
- Phase 3 runs separately after Phase 2 commits, never falsely describes Phase 2 as rolled back, retains the recovery barrier and snapshot on failure, leaves `restoreGeneration` unchanged, and blocks ordinary writes until replay succeeds.
- Legacy Backup v2 imports and pre-Stage-4 `sourceDexieSchemaVersion: 2` recovery snapshots strictly validate raw v2 (rejecting hybrid fields), verify the original checksum **before** normalization, normalize cleanly to v3, and clear all 9 stores (including orphaned Cash Pool rows) on replace/replay.
- Backup v3 validation enforces 9 stores, exact key sets, mandatory `Expense.paymentMode`, D2 soft-delete preservation, D3 Option B uniqueness, Q3 soft-deleted funded-expense compatibility, exact allocation sums, and non-negative derived pool balances by reusing Stage 3 `cashPoolEngine.ts` helpers directly.
- `coordinationCoverageAudit.test.ts` passed independently untouched (22 coordinated mutations, 1 `db.transaction('rw')`, 4 `.transaction('rw')` calls in `restoreService.ts`).

The verdict is **CONDITIONAL PASS** rather than unqualified PASS solely due to the documented non-critical limitations (**F-5** unavailable `.git` diff provenance, **F-6** deferred real-device Android PWA/browser QA) and minor Low doc/test-coverage observations (**F-1–F-4**). No source or test fixes were made; Stage 4 awaits explicit owner decision.
