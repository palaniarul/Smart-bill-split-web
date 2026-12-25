# M6.3.3 Synthetic Envelope Integrity Audit Report

**Milestone:** M6.3.3 — Safe Restore & Backup UI (Synthetic `BackupEnvelopeV2` Integrity Audit)  
**Date:** 2026-12-25  
**Status:** Remediation Complete — **Awaiting Owner Review**  
**M6.3.3 Formally Closed:** **NO**  
**M6.3.4 Started:** **NO**

---

## 1. Audit Findings (Checklist 1–6)

1. **Recovery snapshot SHA-256 verification:** **CORRECT.**  
   `computeRecoverySnapshotChecksum(snapshot)` calls `serializeCanonicalJson(snapshot, { omitTopLevelKeys: ['integrity', 'status'] })` and `computeUtf8Sha256Hex(canonical)`, verified against `snapshot.integrity.sha256` before constructing the synthetic Backup v2 envelope.
2. **Synthetic `BackupEnvelopeV2` `integrity.sha256`:** **WAS INCORRECT — FIXED.**  
   Previously, `replayRecoverySnapshot()` assigned `integrity: snapshot.integrity`, placing the *recovery snapshot* SHA-256 (which covers recovery-only fields) into a *Backup Format v2* envelope field. It now builds a 7-key `unsignedEnvelope`, computes `envelopeSha256 = await computeBackupEnvelopeChecksum(unsignedEnvelope)`, attaches that digest as `syntheticEnvelope.integrity`, runs `validateBackupV2Object(syntheticEnvelope)`, and independently recomputes `computeBackupEnvelopeChecksum(validation.envelope)` verifying equality with `validation.envelope.integrity.sha256`.
3. **Does `validateBackupV2Object()` verify the Backup v2 checksum?** **NO — by design.**  
   `src/domain/backup/backupV2Validator.ts` is synchronous pure-TS with zero Web Crypto dependency. It validates `integrity.algorithm === 'SHA-256'`, `integrity.canonicalization === 'sorted-keys-utf8-no-ws-v1'`, and `integrity.sha256` lowercase 64-hex format (`/^[0-9a-f]{64}$/`). Async checksum verification is performed in `src/data/backup/backupImporter.ts` and now explicitly in `replayRecoverySnapshot()`.
4. **Required envelope fields:** **CORRECT.**  
   All 8 required keys are populated explicitly: `formatId`, `backupSchemaVersion`, `appVersion` (`snapshot.sourceAppVersion`), `exportedAt` (`nowUtcIso()` with `.SSS` UTC milliseconds), `sourcePlatform` (`'WEB'`), `recordCounts`, `data`, and `integrity`.
5. **No recovery-only or mutable `status` fields enter Backup v2 checksum:** **VERIFIED.**  
   `unsignedEnvelope` is constructed as a fresh 7-key literal (never spreading `snapshot`). Excluded keys: `recoveryFormatId`, `recoverySchemaVersion`, `snapshotId`, `restoreId`, `createdAt`, `sourceAppVersion`, `sourceDexieSchemaVersion`, `status`.
6. **Validation completes before Phase 2:** **VERIFIED.**  
   All recovery checksum, Backup v2 checksum computation, `validateBackupV2Object()`, and post-validation Backup v2 checksum re-verification finish strictly before `runPhase2Phase3AndFinalize()` is called.

### Read-Only Observation Outside Replay Scope
- In Phase 3 of `src/data/backup/restoreService.ts` (lines 392–405), the post-restore `syntheticEnvelope` passes `postDigest` (payload-only digest, separately verified against `expectedDataDigest`) into `integrity.sha256`. Phase 3 was left untouched to respect the smallest-correction scope for `replayRecoverySnapshot()`.

---

## 2. Exact Files Changed

- `src/data/backup/restoreService.ts`:
  - Imported `computeBackupEnvelopeChecksum` from `./checksum`.
  - Replaced `integrity: snapshot.integrity` in `replayRecoverySnapshot()` with `computeBackupEnvelopeChecksum(unsignedEnvelope)` over the 7 non-integrity Backup v2 fields.
  - Added independent post-validation check `computeBackupEnvelopeChecksum(validation.envelope) === validation.envelope.integrity.sha256` before Phase 2, throwing `RestoreExecutionError(..., 'RECOVERY_REPLAY', ..., true)` on error or mismatch.
- `tests/integration/safeRestoreAndRecovery.test.ts`:
  - Imported `* as checksumModule from '../../src/data/backup/checksum'`.
  - Added regression test `uses distinct recovery snapshot and Backup Format v2 envelope checksum contracts with zero recovery-only fields in Backup v2 digest` proving:
    - `computeRecoverySnapshotChecksum()` is invariant to mutable `status` (`FAILED` vs `READY`).
    - `computeBackupEnvelopeChecksum()` receives exact 7 keys on call 1 (unsigned) and 8 keys on call 2 (validated), containing zero recovery-only or `status` keys, and yields a digest distinct from `snapshot.integrity.sha256`.
    - Simulated mismatch on call 2 throws `RestoreExecutionError` (`phase: 'RECOVERY_REPLAY'`, `barrierRetained: true`), triggers **0** `prodDb.transaction('rw', ...)` calls, leaves production DB export SHA-256 unchanged, and keeps `activeRestore = true`, active IDs, and `restoreGeneration = 0`.
    - Clean replay succeeds afterward (`isRecoveryReplay: true`, `restoreGeneration: 1`, `activeRestore: false`).
- `docs/reports/M6_3_3_SYNTHETIC_ENVELOPE_INTEGRITY_AUDIT_REPORT.md` — This report.

No architecture changes, Dexie schema `v2` changes, M3–M5 logic changes, `package.json`, `bun.lock`, or dependency changes were made.

---

## 3. Actual Verification Results

| Command | Exit | Actual Result |
| --- | --- | --- |
| `bun run lint` (`tsc --noEmit`) | `0` | Passed (0 errors) |
| `bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`) | `0` | Passed (0 errors) |
| `bunx vitest run tests/integration/safeRestoreAndRecovery.test.ts tests/unit/backupUiContracts.test.ts tests/unit/coordinationCoverageAudit.test.ts tests/integration/recoveryDatabase.test.ts tests/unit/recoveryMetadataValidation.test.ts tests/integration/backupExportImport.test.ts tests/unit/backupV2Validator.test.ts` | `0` | **7/7 files, 38/38 tests passed** (`safeRestoreAndRecovery`: 8/8, `backupExportImport`: 5/5, `coordinationCoverageAudit`: 3/3, `recoveryDatabase`: 5/5, `backupV2Validator`: 10/10, `backupUiContracts`: 3/3, `recoveryMetadataValidation`: 4/4) |
| `bun run test:integrity` | `0` | **2/2 files, 21/21 tests passed** (`m3m5IntegrityHardening`: 12/12, `m3m5FinalConsistencyPatch`: 9/9) |
| `bun run build` (`vite build`) | `0` | Passed (`vite v8.4.6`, built in `683ms`; `dist/index.html` 1.00 kB, `dist/assets/index-CJgoB5lS.css` 34.03 kB, `dist/assets/index-DmhAVlKI.js` 860.34 kB; 2 pre-existing non-blocking warnings: `__dirname` in `vite.config.ts:8:32`, chunk > 500 kB) |

---

## 4. Status

Stopping for owner review. **M6.3.4 has NOT started.**
