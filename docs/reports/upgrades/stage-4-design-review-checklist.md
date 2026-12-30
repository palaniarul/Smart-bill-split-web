# SplitCircle — Stage 4 Design Review Checklist

**Date:** 2026-12-30  
**Stage:** Stage 4 — Backup v3 & Recovery Compatibility  
**Mode:** DESIGN REVIEW ONLY (STRICT READ-ONLY)  
**Companion Document:** `docs/reports/upgrades/stage-4-design-report.md`  
**Status:** **PENDING OWNER DECISIONS (Q1–Q8) & IMPLEMENTATION AUTHORIZATION**

---

## 1. Read-Only Review Compliance

- [x] Zero application source files (`src/`) modified.
- [x] Zero test files (`tests/`) modified.
- [x] Zero Dexie schema or migration files (`src/data/database/schema.ts`, `recoverySchema.ts`) modified.
- [x] Zero Firebase/cloud/auth/rules/DTO/sync files modified.
- [x] Zero dependency/config files (`package.json`, `bun.lock`, `vercel.json`) modified.
- [x] Zero Stage 3 D1 failures attempted to be fixed during this review.
- [x] Zero Git commits, pushes, PRs, or Vercel deployments performed.
- [x] Only the two authorized design documents were created under `docs/reports/upgrades/`.

## 2. Source Inspection Verification

- [x] Dexie v3 schema & 9 stores verified (`src/data/database/schema.ts`).
- [x] Entity types verified (`src/domain/entities/types.ts`: 14-key `Expense`, 11-key `CashPoolContribution`, 9-key `ExpenseFundingAllocation`).
- [x] Backup v2 types & constants verified (`src/domain/backup/backupV2Types.ts`).
- [x] Backup v2 validator & exact D1 lint/runtime root cause verified (`src/domain/backup/backupV2Validator.ts`: 13-key `EXPENSE_KEYS`, return at lines 616–630).
- [x] Canonical JSON serializer & SHA-256 checksum helpers verified (`src/domain/backup/canonicalJson.ts`, `src/data/backup/checksum.ts`).
- [x] Exporter & importer preparation verified (`src/data/backup/backupExporter.ts`, `src/data/backup/backupImporter.ts`).
- [x] Restore service, transaction boundaries, and replay pipeline verified (`src/data/backup/restoreService.ts`).
- [x] Recovery DB v1 schema & validation verified (`src/data/database/recoverySchema.ts`, `src/domain/backup/recoveryTypes.ts`).
- [x] Web Lock coordinator verified (`src/data/coordination/ledgerCoordinator.ts`).
- [x] Cash Pool pure domain helpers verified for direct reuse (`src/domain/cashPool/cashPoolEngine.ts`).
- [x] Backup UI, App wiring, AppShell, and SW update safety verified (`src/features/backup/BackupView.tsx`, `src/app/App.tsx`, `src/app/AppShell.tsx`, `src/app/swUpdateSafety.ts`).
- [x] Cloud boundary verified (`src/data/firebase/*`: zero `cashPool`, `paymentMode`, or `fundingAllocations` references).
- [x] Coordination audit & existing Backup/Recovery tests verified (`coordinationCoverageAudit.test.ts`, `backupUiContracts.test.ts`, `backupV2Validator.test.ts`, `recoveryMetadataValidation.test.ts`, `backupExportImport.test.ts`, `safeRestoreAndRecovery.test.ts`, `swUpdateSafety.test.tsx`).

## 3. Backup v3 Format & Normalization Gates

- [x] Independent version identifiers preserved (`APP_VERSION` independent, `BACKUP_SCHEMA_VERSION = 3`, `RECOVERY_SCHEMA_VERSION = 1`, Dexie `CURRENT_SCHEMA_VERSION = 3`).
- [x] Exact 9-store list matches `V3_STORES`; `settings` and unknown stores strictly rejected.
- [x] OD-05 limits preserved (25 MB checked before `file.text()`, 100k total records, 50k per store).
- [x] Exact `additionalProperties: false` key sets defined for all 9 stores (including 14-key `Expense`, 11-key `CashPoolContribution`, 9-key `ExpenseFundingAllocation`).
- [x] Prototype-pollution keys (`__proto__`, `constructor`, `prototype`) rejected everywhere.
- [x] Legacy v1 (`schemaVersion === 1` / `backupSchemaVersion === 1`) remains rejected (`LEGACY_V1_UNSUPPORTED`).
- [x] **Critical ordering:** Legacy Backup v2 SHA-256 checksum verified on raw un-normalized 7-store, 13-key Expense envelope **BEFORE** normalization to v3.
- [x] Hybrid v2+v3 envelopes strictly rejected (`UNKNOWN_FIELD`).
- [x] Legacy v2 normalization sets `paymentMode: null` on every expense and adds empty `cashPoolContributions: []` and `expenseFundingAllocations: []`.
- [x] Original verified v2 SHA-256 digest preserved on `ValidatedRestorePlan.sha256` (never silently overwritten).
- [x] Export/import preparation perform zero production DB writes.

## 4. Recovery DB v1 & Transaction Safety Gates

- [x] Recovery DB stays at `RECOVERY_SCHEMA_VERSION = 1` (zero IndexedDB migration required — pending Q4 confirmation).
- [x] `RecoverySnapshotV1` designed as strict discriminated union on `sourceDexieSchemaVersion: 2 | 3`.
- [x] Existing pre-Stage-4 `sourceDexieSchemaVersion: 2` snapshots preserved verbatim and remain replayable.
- [x] Replay verifies original recovery snapshot checksum (excluding `integrity` and `status`) **BEFORE** v2→v3 normalization.
- [x] Synthetic Backup v3 envelope contains zero recovery-only keys before validation & checksum verification.
- [x] Phase 1A captures all 9 stores in 1 `'r'` tx with `sourceDexieSchemaVersion: 3`.
- [x] Phase 2 clears child→parent (9 stores) and `bulkAdd`s parent→child (9 stores) in **1 atomic `'rw'` tx** — prevents orphaned Cash Pool rows on legacy v2 restore/replay!
- [x] Phase 3 reads back all 9 stores, checks counts, normalized digest, and full Backup v3 validation outside Phase 2 tx.
- [x] Atomic finalization commits `COMPLETED` + clears barrier + increments `restoreGeneration` in 1 recovery `'rw'` tx ONLY after Phase 3 succeeds.
- [x] Failure in any phase retains barrier, never increments `restoreGeneration`, never clears `localStorage`, and never mutates unrelated state.
- [x] Preserves `coordinationCoverageAudit.test.ts` static invariants (22 coordinated paths, 1 `db.transaction('rw')`, 4 total rw txs in `restoreService.ts`, exclusive `ssb-ledger-mutation` lock, zero `localStorage.getItem`).

## 5. Cash Pool & Financial Integrity Gates

- [x] Reuses `src/domain/cashPool/cashPoolEngine.ts` helpers directly (no duplicated D3 or balance math).
- [x] `Expense.paymentMode` non-contradiction enforced (`allocations.length > 0 => expense.paymentMode === null`).
- [x] Unique `id` enforced in `cashPoolContributions` and `expenseFundingAllocations`.
- [x] Foreign keys verified (`tripId`, `friendId`, `expenseId`, plus `allocation.tripId === expense.tripId`).
- [x] Historical/archived friends and trips permitted on historical Cash Pool records (consistent with v2 rules).
- [x] Currency match enforced (`contribution.currencyCode === trip.currencyCode`).
- [x] D2 Option A soft-deleted contributions preserved and excluded from active derived pool balances.
- [x] D3 Option B enforced: multiple `FRIEND_POOL` allocations allowed for same `(expenseId, contributorFriendId)` with distinct `paymentMode`; duplicate `(expenseId, contributorFriendId, paymentMode)` strictly rejected (with `null` distinct).
- [x] Exact allocation sum (`sum(amountMinor) === expense.totalAmountMinor`) enforced for active AND soft-deleted funded expenses with safe-integer overflow guards.
- [x] Non-negative derived pool balance (`availableMinor >= 0`) enforced per trip/friend via `calculateTripCashPoolSummary`.
- [x] `balanceEngine.ts` and `settlementEngine.ts` remain untouched; `calculateTripBalances` zero-sum check retained.

## 6. Cloud & Scope Boundary Gates

- [x] Firebase, Firestore, auth, security rules, cloud DTOs, cloud sync, and shared trip projections excluded from Stage 4.
- [x] Cash Pool and payment-mode data remain strictly local-only.
- [x] `App.tsx:107` post-restore cloud-sync pause preserved.
- [x] Protected files explicitly listed in report Section 11.

## 7. Owner Decision Sign-Off Gates (Required Before Implementation)

- [ ] **Q1 — Module layout:** Option A (split `backupV3Types.ts` / `backupV3Validator.ts`) vs Option B (evolve v2 files in place). *(Recommended: A)*
- [ ] **Q2 — Timestamp ordering:** Option A (keep v2 parity, do not reject `createdAt > updatedAt`) vs Option B (strict ordering). *(Recommended: A)*
- [ ] **Q3 — Soft-deleted funded expense + deleted contribution:** Option A (allow restore, matching Stage 3) vs Option B (reject). *(Recommended: A)*
- [ ] **Q4 — Recovery DB version:** Option A (keep `RECOVERY_SCHEMA_VERSION = 1` with `sourceDexieSchemaVersion: 2 | 3`) vs Option B (bump to v2). *(Recommended: A)*
- [ ] **Q5 — `BackupView` / `AppShell` UI copy:** Option A (minimal 9-store / v3 / legacy-v2 preview update in Stage 4) vs Option B (defer to Stage 5). *(Recommended: A)*
- [ ] **Q6 — Validation error codes:** Option A (add `INVALID_CASH_POOL`, `INVALID_FUNDING_ALLOCATION`, `NEGATIVE_POOL_BALANCE`) vs Option B (reuse existing codes). *(Recommended: A)*
- [ ] **Q7 — `ValidatedRestorePlan` version field:** Option A (`backupSchemaVersion: 2 | 3` + `normalizedFromVersion: 2 | null`) vs Option B (`backupSchemaVersion: 3` + `sourceBackupSchemaVersion`). *(Recommended: A)*
- [ ] **Q8 — Explicit `paymentMode` presence:** Option A (strict: v2 omits, v3 requires own property). *(Recommended: A)*

## 8. Authorization Gate

- **Design Review Completed:** 2026-12-30
- **Verdict:** **CONDITIONAL — OWNER DECISIONS REQUIRED**
- **Implementation Authorized:** **NO** (awaiting explicit owner approval of Q1–Q8 and Stage 4 implementation authorization)
