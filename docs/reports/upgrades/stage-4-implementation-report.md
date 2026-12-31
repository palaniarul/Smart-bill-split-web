# SplitCircle — Stage 4 Implementation Report

**Stage:** Stage 4 — Backup v3 & Recovery Compatibility  
**Date:** 2026-12-31  
**Status:** **IMPLEMENTED — AWAITING OWNER ACCEPTANCE**  
**Design Baseline:** `docs/reports/upgrades/stage-4-design-report.md`  
**Design Review Checklist:** `docs/reports/upgrades/stage-4-design-review-checklist.md`  
**Prior Stage:** Stage 3 — Dexie v3 & Cash Pool Domain Engine (Rev 3.1) — ACCEPTED & CLOSED (`docs/reports/upgrades/stage-3-acceptance.md`)  
**Git Commit / Push / PR:** NOT AUTHORIZED / NOT PERFORMED  
**Vercel Deployment:** NOT AUTHORIZED / NOT PERFORMED

---

## 1. Summary

Stage 4 resolves the Stage 3 Owner Decision **D1 Option C** Backup/Recovery compatibility boundary by upgrading Backup Format to **v3** across all **9 Dexie v3 object stores** while preserving strict, checksum-first read-only compatibility for legacy **Backup v2** files and pre-Stage-4 **`sourceDexieSchemaVersion: 2`** recovery snapshots.

All eight Stage 4 owner decisions (**Q1–Q8**) were implemented using **Option A**. Recovery DB remains at **`RECOVERY_SCHEMA_VERSION = 1`** (zero recovery DB migration), production Dexie remains at **`CURRENT_SCHEMA_VERSION = 3`** (zero production schema migration), all `ssb-ledger-mutation` coordination invariants remain intact, and Cash Pool / payment-mode data remain strictly local-only.

Stage 4 is **NOT** formally closed and awaits owner acceptance.

---

## 2. Binding Owner Decisions Applied (Q1–Q8, All Option A)

| Decision | Approved Option | Implementation |
|---|---|---|
| Q1 — Module layout | **Option A** | Created separate `backupV3Types.ts` and `backupV3Validator.ts`; retained strict legacy `backupV2Types.ts` and `backupV2Validator.ts` (7 stores, 13-key `ExpenseV2`, zero Cash Pool stores). |
| Q2 — Timestamp ordering | **Option A** | Preserved v2 parity; no new `createdAt <= updatedAt` rejection introduced on historical Cash Pool or allocation records. |
| Q3 — Soft-deleted funded expense | **Option A** | Allowed restoring valid historical backups containing soft-deleted funded expenses whose contribution was later soft-deleted (matching Stage 3 `softDeleteContribution` semantics while enforcing structural, FK, D3, payment-mode non-contradiction, and exact-sum checks). |
| Q4 — Recovery DB schema version | **Option A** | Kept `RECOVERY_SCHEMA_VERSION = 1` (`src/data/database/recoverySchema.ts` untouched); upgraded `RecoverySnapshotV1` to a discriminated union on `sourceDexieSchemaVersion: 2 \| 3`. |
| Q5 — Backup UI copy | **Option A** | Minimal copy/table update in `BackupView.tsx` and `AppShell.tsx` (`all 9 local ledger stores`, `Backup Format v3`, legacy v2 normalization notice when `normalizedFromVersion === 2`, and `deletedContributionCount` in preview summary). |
| Q6 — Error codes | **Option A** | Added `INVALID_CASH_POOL`, `INVALID_FUNDING_ALLOCATION`, and `NEGATIVE_POOL_BALANCE` to `BackupValidationErrorCode`. |
| Q7 — `ValidatedRestorePlan` versioning | **Option A** | Kept original imported `backupSchemaVersion: 2 \| 3`, added `normalizedFromVersion: 2 \| null`, retained original verified `sha256`, and always carried normalized 9-store `data`/`recordCounts` plus `deletedContributionCount`. |
| Q8 — Explicit `Expense.paymentMode` | **Option A** | Strict separation: v2 envelopes MUST omit `paymentMode` (hybrid v2/v3 rejected as `UNKNOWN_FIELD`); v3 envelopes MUST include `paymentMode` as an explicit own property (`null \| 'CASH' \| 'UPI' \| 'CREDIT_CARD'`). |

---

## 3. Files Created

| File | Purpose |
|---|---|
| `src/domain/backup/backupV3Types.ts` | Pure Backup Format v3 constants and types (`BACKUP_V3_SCHEMA_VERSION = 3`, 9-store `BACKUP_V3_STORE_NAMES`, `BackupV3RecordCounts`, `BackupV3StoreData`, `BackupV3UnsignedEnvelope`, `BackupEnvelopeV3`, `ValidatedRestorePlan`, `BackupV3ValidationResult`, `BackupV3ImportResult`). Re-exports shared constants/types from `backupV2Types.ts` with zero circular imports. |
| `src/domain/backup/backupV3Validator.ts` | Pure strict 9-store Backup v3 validator reusing Stage 3 `cashPoolEngine.ts` helpers (`isValidExpensePaymentMode`, `isValidFundingSourceType`, `buildFriendPoolAllocationKey`, `calculateTripCashPoolSummary`), `calculateTripBalances`, `computeEqualSplitShares`, and `validateCustomSplitShares`. Enforces 14-key `Expense`, 11-key `CashPoolContribution`, 9-key `ExpenseFundingAllocation`, D2 soft-delete preservation, D3 Option B uniqueness, payment-mode non-contradiction, exact allocation sum (active + soft-deleted), `allocation.tripId === expense.tripId`, non-negative derived pool balance (`NEGATIVE_POOL_BALANCE`), and OD-05 caps across 9 stores. Exports `normalizeV2EnvelopeToV3`, `validateBackupV3Object`, `validateNormalizedV3Envelope`, `validateBackupV3Text`, and `createImmutableRestorePlan`. |
| `tests/unit/backupV3Validator.test.ts` | 9 unit tests covering valid 9-store v3 envelopes (D3 multi-mode allocations, D2 soft-deleted contributions, archived friends, Q3 soft-deleted funded expenses, 24 total records), v1/v2/v4 rejection, required `paymentMode`, payment-mode non-contradiction, D3 duplicate mode & duplicate `null`, allocation sum mismatch, `tripId` mismatch, negative derived pool balance, currency mismatch, null `FRIEND_POOL` contributor, prototype/extra fields, and `normalizeV2EnvelopeToV3`. |
| `docs/reports/upgrades/stage-4-implementation-report.md` | This report. |

---

## 4. Production Files Modified

| File | Change Summary |
|---|---|
| `src/domain/backup/backupV2Types.ts` | Added `BACKUP_V2_SCHEMA_VERSION = 2` (retaining `BACKUP_SCHEMA_VERSION = 2`), added `ExpenseV2 = Omit<Expense, 'paymentMode'>`, typed `BackupStoreData.expenses` as `readonly ExpenseV2[]`, and added Q6 error codes (`INVALID_CASH_POOL`, `INVALID_FUNDING_ALLOCATION`, `NEGATIVE_POOL_BALANCE`). |
| `src/domain/backup/backupV2Validator.ts` | Scoped `validateExpense` and `expenses` arrays strictly to 13-key `ExpenseV2` (resolving the Stage 3 D1 lint/TS error without weakening v2); projected `{ ...expense, paymentMode: null }` solely at the `calculateTripBalances` call site; removed obsolete v2-only `createImmutableRestorePlan`. |
| `src/domain/backup/recoveryTypes.ts` | Upgraded `RecoverySnapshotV1` to discriminated union `RecoverySnapshotV1FromDexieV2 \| RecoverySnapshotV1FromDexieV3` (keeping `RECOVERY_SCHEMA_VERSION = 1`). Updated `validateRecoverySnapshotStructure` to branch strictly on `sourceDexieSchemaVersion === 2` (exact 7 stores) vs `3` (exact 9 stores) and reject hybrid, mismatched, or unsupported versions. Updated stale doc comment. |
| `src/data/backup/backupExporter.ts` | Replaced exporter with `exportBackupV3` and `serializeBackupV3ForDownload`: reads all 9 Dexie v3 stores in one `'r'` transaction, sorts by `id` ascending, emits `backupSchemaVersion: 3`. |
| `src/data/backup/backupImporter.ts` | Checks `file.size <= 25 MB` before `file.text()`. Parses JSON once and dispatches `backupSchemaVersion === 2` (strict v2 → verify original v2 SHA-256 **BEFORE** normalization → normalize v2→v3 → validate normalized v3 → freeze plan preserving original v2 digest and `normalizedFromVersion: 2`) vs native v3 (strict v3 → verify SHA-256 → freeze plan with `normalizedFromVersion: null`). Narrowed `computeChecksumOrIssues` failure union so `ok: true` guarantees `sha256`. Rejects v1/unsupported versions. |
| `src/data/backup/restoreService.ts` | Upgraded `readAllNineStoresReadOnly`, Phase 1A (`sourceDexieSchemaVersion: 3`, 9 stores), Phase 1B (9-store validation & counts), Phase 2 (single atomic `db.transaction('rw', [all 9 stores])` clearing child→parent including `expenseFundingAllocations` and `cashPoolContributions`, `bulkAdd`ing parent→child, in-tx 9-store count verification), Phase 3 (9-store read-back, normalized digest, synthetic Backup v3 envelope + `validateBackupV3Object`), and `replayRecoverySnapshot` (verifies original snapshot checksum **BEFORE** normalizing `sourceDexieSchemaVersion: 2`→v3 via strict `validateBackupV2Object` + `normalizeV2EnvelopeToV3`, builds synthetic 8-key Backup v3 envelope with zero recovery-only keys, computes checksum, runs `validateBackupV3Object`, re-verifies checksum). Updated `runPhase2Phase3AndFinalize` parameter types to `BackupV3StoreData` / `BackupV3RecordCounts`. Preserved exact 4 `.transaction('rw', ...)` calls, 1 `db.transaction('rw')`, `runExclusiveLedgerOperation` names, zero `runCoordinatedMutation`, and zero `localStorage.getItem`. |
| `src/features/backup/BackupView.tsx` | Switched to `BACKUP_V3_STORE_NAMES` and v3 types, added `cashPoolContributions` and `expenseFundingAllocations` labels, updated copy (`all 9 local ledger stores`, `Backup Format v3`), added `Legacy v2 Backup Detected` notice when `normalizedFromVersion === 2`, and added `deletedContributionCount` in preview summary. |
| `src/app/App.tsx` | Wired `defaultBackupService` to `exportBackupV3` and `serializeBackupV3ForDownload` (cloud-sync pause after restore retained). |
| `src/app/AppShell.tsx` | Updated descriptive copy from `Backup Format v2` to `Backup Format v3`. |
| `src/data/repositories/interfaces.ts` | Replaced removed `BackupImportResult` import with `BackupV3ImportResult` from `backupV3Types`. |

---

## 5. Test Files Updated

| File | Tests | Summary |
|---|---|---|
| `tests/unit/backupV3Validator.test.ts` (new) | 9 | Strict 9-store Backup v3 validation, D2/D3/Q3 rules, negative derived pool balance, error codes, and `normalizeV2EnvelopeToV3`. Updated expected `totalRecords` assertion from `22` to `24` matching the seeded fixture (`1+1+3+3+3+5+1+3+4`). |
| `tests/unit/backupV2Validator.test.ts` | 11 | Added hybrid v2/v3 rejection checks for `paymentMode` and Cash Pool stores while keeping strict v2 assertions intact. |
| `tests/unit/recoveryMetadataValidation.test.ts` | 5 | Typed `buildValidSnapshot` as `RecoverySnapshotV1FromDexieV2`; added v3 9-store, mismatched, hybrid, and v4 rejection cases. |
| `tests/unit/backupUiContracts.test.ts` | 3 | Added assertions for `all 9 local ledger stores`, `Backup Format v3`, `Legacy v2 Backup Detected`, and `not.toContain('all 7 stores')`. |
| `tests/unit/swUpdateSafety.test.tsx` | 5 | Updated `makePlan()` fixture to 9-store `ValidatedRestorePlan` (`normalizedFromVersion: null`, `deletedContributionCount: 0`). |
| `tests/integration/recoveryDatabase.test.ts` | 5 | Typed `makeSnapshot` as `RecoverySnapshotV1FromDexieV2`. |
| `tests/integration/ledgerCoordinator.test.ts` | 7 | Typed `makeSnapshot` as `RecoverySnapshotV1FromDexieV2` to align with discriminated union. |
| `tests/integration/backupExportImport.test.ts` | 6 | Upgraded to `exportBackupV3` / `serializeBackupV3ForDownload` / `V3_STORES` (9 stores), seeded active + soft-deleted Cash Pool contributions and D3 multi-mode allocations, verified deterministic round-trip and tamper rejection (category, Cash Pool note, `paymentMode`, `settings` store), and added legacy Backup v2 import test (valid v2 normalizes preserving original `sha256`, tampered v2 fails `INVALID_CHECKSUM` before normalization, hybrid v2 fails `UNKNOWN_FIELD`). Replaced unexported `BackupV2UnsignedEnvelope` with `Omit<BackupEnvelopeV2, 'integrity'>`. |
| `tests/integration/safeRestoreAndRecovery.test.ts` | 10 | Upgraded to `exportBackupV3` / `serializeBackupV3ForDownload` across all 9 stores with Cash Pool seed records; added `paymentMode: null` to overflow fixture; updated checksum mismatch assertion to `/Backup Format v3 envelope checksum mismatch/i`; added invalid Cash Pool (negative derived pool balance) and duplicate D3 `FRIEND_POOL` mode replay rejection tests; added legacy Backup v2 full-replacement restore test clearing orphaned v3 Cash Pool rows; added pre-Stage-4 `sourceDexieSchemaVersion: 2` recovery snapshot replay test verifying original v2 checksum before normalization and clearing orphaned v3 Cash Pool rows. Narrowed `savedSnap.value` to `sourceDexieSchemaVersion: 3` and replaced unexported `BackupV2UnsignedEnvelope` with `Omit<BackupEnvelopeV2, 'integrity'>`. |

`tests/unit/coordinationCoverageAudit.test.ts` (3 tests) passed **completely untouched**.

---

## 6. Security-Critical Checksum Ordering Verified

1. **Legacy Backup v2 Import (`backupImporter.ts`):**
   Strict 7-store, 13-key `ExpenseV2` validation (rejecting hybrid fields) → verify original v2 SHA-256 **BEFORE** normalization → normalize v2→v3 (`paymentMode: null`, empty Cash Pool stores) → validate normalized 9-store payload via v3 validator → freeze `ValidatedRestorePlan` preserving the original verified v2 `sha256`.
2. **Legacy `sourceDexieSchemaVersion: 2` Recovery Replay (`restoreService.ts`):**
   Validate barrier and references → verify original recovery snapshot checksum (omitting `integrity`, `status`) **BEFORE** normalization → validate raw 7-store v2 data (rejecting hybrid fields) → normalize to v3 → build synthetic 8-key Backup v3 envelope (zero recovery-only keys) → compute checksum → validate with `validateBackupV3Object` → re-verify checksum → Phase 2 / Phase 3 / Finalize.
3. **Orphan Prevention on Restore/Replay:**
   Phase 2 atomically clears **all 9** production stores (including `cashPoolContributions` and `expenseFundingAllocations`) before `bulkAdd`ing parent→child, even when restoring a legacy v2 backup or replaying a v2 recovery snapshot with empty Cash Pool arrays.

---

## 7. Verification Results (Post-Fix Final Run)

| Command | Result | Details |
|---|---|---|
| `bun run lint` (`tsc --noEmit`) | **PASS** | Exit code 0, 0 errors |
| `bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`) | **PASS** | Exit code 0, 0 errors |
| `bun run test` (Vitest) | **PASS** | **31/31 test files passed, 249/249 tests passed** (54.64s) |
| `bun run build` (`vite build`) | **PASS** | Exit code 0, built in 2.59s (`dist/` produced cleanly) |

*(Note: During the first verification pass prior to the final fixes, 4 small issues surfaced and were resolved: `computeChecksumOrIssues` union narrowing in `backupImporter.ts`, leftover `BackupStoreData`/`BackupRecordCounts` references in `restoreService.ts`, unexported `BackupV2UnsignedEnvelope` type alias + union narrowing in the two integration tests, and the `22` → `24` fixture count assertion in `tests/unit/backupV3Validator.test.ts`.)*

---

## 8. Protected & Untouched Boundaries Confirmed

Unmodified throughout Stage 4:
- `src/data/database/schema.ts` (Dexie `v1 → v2 → v3` chain frozen)
- `src/data/database/recoverySchema.ts` (Recovery DB stays at `v1`)
- `src/domain/cashPool/cashPoolEngine.ts` (reused as-is)
- `src/domain/balances/*` and `src/domain/settlements/*`
- `src/domain/backup/canonicalJson.ts` and `src/data/backup/checksum.ts`
- `src/data/coordination/ledgerCoordinator.ts`
- `src/data/firebase/*`, Firestore rules, auth, cloud DTOs/sync (Cash Pool & payment-mode data remain strictly local-only)
- `src/app/swUpdateSafety.ts` and `src/app/navigation.ts`
- `src/features/expenses/*` and `src/domain/expenses/calculatorEngine.ts`
- `tests/unit/coordinationCoverageAudit.test.ts`
- `package.json`, `bun.lock`, `vercel.json`

---

## 9. Known Limitations & Notes

1. **No Git Metadata in Workspace:** `/app/applet` has no `.git` directory, so Git diff/commit checks were not performed and are not fabricated.
2. **Existing Vite Chunk-Size Warning:** `dist/assets/index-*.js` exceeds 500 kB (pre-existing Vite warning; build succeeded cleanly).
3. **No Cash Pool UI:** Cash Pool and payment-mode UI workflows remain deferred to Stage 5.
4. **Release Status:** The Stage 3 D1 Backup/Recovery compatibility blocker is resolved in code and verified by automated tests; formal Stage 4 acceptance and production release/deployment remain subject to explicit owner approval.
