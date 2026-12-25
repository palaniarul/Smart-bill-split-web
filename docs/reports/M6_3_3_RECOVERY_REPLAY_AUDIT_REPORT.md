# M6.3.3 Final Recovery Replay Audit Report

**Milestone:** M6.3.3 — Safe Restore & Backup UI (Final Recovery Replay Audit)  
**Date:** 2026-12-25  
**Status:** Remediation Complete — **Awaiting Owner Review**  
**M6.3.3 Formally Closed:** **NO**  
**M6.3.4 Started:** **NO**

---

## 1. Audit Finding

**Answer to critical question:** **No — previously, `replayRecoverySnapshot()` did NOT run full Backup Format v2 validation before Phase 2.**

Before this fix, `src/data/backup/restoreService.ts` performed only:
1. `validateActiveBarrierReference(state, latestSnapshot)` (which runs `validateRecoverySnapshotStructure` — outer envelope, 7 store names, array types, `recordCounts` vs array lengths, matching `snapshotId`/`restoreId`, status `READY` or `FAILED` / not `COMPLETED`, and integrity metadata format).
2. `computeRecoverySnapshotChecksum(snapshot)` compared against `snapshot.integrity.sha256`.

It then entered `runPhase2Phase3AndFinalize()` directly, relying on Phase 3 (`validateBackupV2Object`) *after* Phase 2 had already cleared and replaced all 7 production stores.

---

## 2. Minimal Correction Implemented

### Exact Files Changed
- `src/data/backup/restoreService.ts` — In `replayRecoverySnapshot()`, immediately after SHA-256 verification and **before** `runPhase2Phase3AndFinalize()`, constructed a `BackupEnvelopeV2` from the verified recovery snapshot and invoked the existing `validateBackupV2Object(syntheticEnvelope)`. On failure, throws `RestoreExecutionError(..., 'RECOVERY_REPLAY', state.activeRestoreId, state.activeSnapshotId, true)` leaving the production database untouched and the active recovery barrier intact. On success, passes the validated `validation.envelope.data` and `validation.envelope.recordCounts` into `runPhase2Phase3AndFinalize()`.
- `tests/integration/safeRestoreAndRecovery.test.ts` — Added test `runs full Backup Format v2 validation before Phase 2 on recovery replay even with matching SHA-256` covering 5 negative cases:
  1. Invalid record structure (unexpected extra field on a trip record) with recomputed valid SHA-256
  2. Broken referential integrity (`expenses[0].categoryId = 'cat_missing_nonexistent'`) with recomputed valid SHA-256
  3. Invalid `EQUAL` split shares (`ep_1.shareAmountMinor + 1`) with recomputed valid SHA-256
  4. Financial balance invariant failure (two `Number.MAX_SAFE_INTEGER` expenses on `trip_goa` overflowing `calculateTripBalances`) with recomputed valid SHA-256
  5. Checksum mismatch (modified trip name with stale SHA-256)
- `docs/reports/M6_3_3_RECOVERY_REPLAY_AUDIT_REPORT.md` — This audit report.

No architecture changes, no recovery barrier weakening, no M3–M5 business logic changes, no Dexie schema `v2` changes, and no dependency/config changes were made.

---

## 3. Execution Order & All 10 Checklist Items (`replayRecoverySnapshot()`)

1. `options.closeOtherTabsConfirmed === true` and `isWebLocksSupported()` precondition checks.
2. Acquire exclusive Web Lock (`coordinator.runExclusiveLedgerOperation('backup.recoveryReplay', ..., { allowActiveRestoreBarrier: true })`).
3. Verify active barrier metadata (`state.activeRestore`, `state.activeRestoreId`, `state.activeSnapshotId`).
4. `validateActiveBarrierReference(state, latestSnapshot)` — validates `READY`/`FAILED` status (rejects `COMPLETED`), matching `restoreId` and `snapshotId`, 7-store envelope structure, array types, and `recordCounts` lengths.
5. `computeRecoverySnapshotChecksum(snapshot)` — verifies canonical SHA-256 digest (omitting mutable `status` and `integrity`).
6. `validateBackupV2Object(syntheticEnvelope)` — **BEFORE Phase 2** validates:
   - Exact seven-store structure (`BACKUP_STORE_NAMES`)
   - Record field types and strict format (`checkExactKeys`, forbidden keys, lengths, timestamps, enums)
   - Duplicate IDs (`DUPLICATE_ID`) and composite uniqueness (`DUPLICATE_COMPOSITE_KEY`)
   - Referential integrity across stores
   - Currency (`isValidCurrencyCode`, `isValidCurrencyExponent`), dates (`isValidLocalDateString`, `isValidDateRange`), and safe integer constraints (`Number.isSafeInteger`, `isValidMinorAmount`)
   - `EQUAL` split (`computeEqualSplitShares`) and `CUSTOM` share rules (`validateCustomSplitShares`)
   - Financial balance invariants using approved `calculateTripBalances`
   - Record counts and integrity metadata structure
7. Only if all checks above pass: `runPhase2Phase3AndFinalize(..., targetData: validation.envelope.data, targetCounts: validation.envelope.recordCounts, isRecoveryReplay: true)`.

---

## 4. Evidence & Actual Verification Results

Each of the 5 negative replay test cases verified:
- Rejected with `RestoreExecutionError`, `phase: 'RECOVERY_REPLAY'`, `barrierRetained: true`.
- `prodDb.transaction` was called **0 times** with mode `'rw'` (Phase 2 never started).
- Production DB backup export SHA-256 remained identical before and after the failed replay.
- `meta.activeRestore === true`, `meta.activeRestoreId`, `meta.activeSnapshotId`, and `meta.restoreGeneration === 0` remained unchanged.

Commands run in `/app/applet`:

| Command | Exit | Actual Result |
| --- | --- | --- |
| `bun run lint` (`tsc --noEmit`) | `0` | Passed (0 errors) |
| `bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`) | `0` | Passed (0 errors) |
| `bunx vitest run tests/integration/safeRestoreAndRecovery.test.ts tests/unit/backupUiContracts.test.ts tests/unit/coordinationCoverageAudit.test.ts tests/integration/recoveryDatabase.test.ts tests/unit/recoveryMetadataValidation.test.ts` | `0` | **5/5 files, 22/22 tests passed** (`safeRestoreAndRecovery`: 7/7, `coordinationCoverageAudit`: 3/3, `recoveryDatabase`: 5/5, `backupUiContracts`: 3/3, `recoveryMetadataValidation`: 4/4) |
| `bun run test:integrity` | `0` | **2/2 files, 21/21 tests passed** (`m3m5IntegrityHardening`: 12/12, `m3m5FinalConsistencyPatch`: 9/9) |
| `bun run build` (`vite build`) | `0` | Passed (`vite v8.4.6`, built in `758ms`; `dist/index.html` 1.00 kB, `dist/assets/index-CJgoB5lS.css` 34.03 kB, `dist/assets/index-D4oSqgkR.js` 859.57 kB; 2 pre-existing non-blocking warnings: `__dirname` in `vite.config.ts:8:32`, chunk > 500 kB) |

---

## 5. Status

M6.3.3 is **NOT** claimed formally closed. M6.3.4 has **NOT** started. Stopping here for owner review.
