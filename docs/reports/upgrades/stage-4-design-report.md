# SplitCircle — Stage 4 Design Report: Backup v3 & Recovery Compatibility

**Date:** 2026-12-30  
**Stage:** Stage 4 — Backup v3 & Recovery Compatibility  
**Mode:** DESIGN REVIEW ONLY (STRICT READ-ONLY)  
**Implementation Status:** NOT AUTHORIZED  
**Prior Stage:** Stage 3 — Dexie v3 & Cash Pool Domain Engine (Rev 3.1) — ACCEPTED & CLOSED (`docs/reports/upgrades/stage-3-acceptance.md`)  
**Readiness Verdict:** **CONDITIONAL — OWNER DECISIONS REQUIRED** (see Sections 12 & 13)

---

## Executive Summary

Stage 3 upgraded the production Dexie database (`smart-split-bills-db`) to schema version `3` with **9 stores** (adding `cashPoolContributions` and `expenseFundingAllocations`) and added `Expense.paymentMode: ExpensePaymentMode | null` as a required own property. Under Stage 3 Owner Decision **D1 Option C**, Backup v2 and Recovery DB v1 were intentionally left untouched, leaving 12 runtime test failures, 1 lint error, and 5 `typecheck:tests` errors — all stemming from `EXPENSE_KEYS` omitting `paymentMode` and the Backup/Recovery pipeline only knowing about the 7 Dexie v2 stores.

This design upgrades Backup Format to **v3** (9 stores, 14-key `Expense`) while:
- Preserving **read-only import compatibility** for legacy Backup v2 files (7 stores, 13-key `Expense`), verifying the original v2 SHA-256 checksum **before** normalizing into v3.
- Keeping the Recovery Database (`smart-split-bills-recovery-db`) at **`RECOVERY_SCHEMA_VERSION = 1`** (zero IndexedDB migration needed on the recovery DB) while upgrading `RecoverySnapshotV1` to a strict discriminated union on `sourceDexieSchemaVersion: 2 | 3`.
- Replaying legacy pre-Stage-4 `sourceDexieSchemaVersion: 2` snapshots safely by verifying the original v2 recovery snapshot checksum **before** normalizing to v3 and validating against all Backup v3 and Cash Pool invariants before touching production data.
- Reusing Stage 3 pure domain helpers (`src/domain/cashPool/cashPoolEngine.ts`) directly — zero duplication of D3 Option B uniqueness, pool balance derivation, or payment-mode guards.
- Keeping **Firebase, Firestore, auth, security rules, cloud DTOs, cloud sync, shared trip projections, balanceEngine, and settlementEngine** completely untouched and local-only.

---

## 1. Existing Source Findings

All findings below were verified directly against the current source files in `/app/applet` (no `.git` metadata).

### 1.1 Exact Version Constants & Limits

| Constant | Value | File & Line |
|---|---|---|
| `CURRENT_SCHEMA_VERSION` (Dexie prod) | `3` | `src/data/database/schema.ts:21` |
| `DEFAULT_DATABASE_NAME` | `'smart-split-bills-db'` | `src/data/database/schema.ts:20` |
| `BACKUP_FORMAT_ID` | `'smart-split-bills-backup'` | `src/domain/backup/backupV2Types.ts:23` |
| `BACKUP_SCHEMA_VERSION` | `2` | `src/domain/backup/backupV2Types.ts:24` |
| `BACKUP_INTEGRITY_ALGORITHM` | `'SHA-256'` | `src/domain/backup/backupV2Types.ts:25` |
| `BACKUP_CANONICALIZATION_ID` | `'sorted-keys-utf8-no-ws-v1'` | `src/domain/backup/backupV2Types.ts:26` |
| `MAX_BACKUP_FILE_BYTES` | `25 * 1024 * 1024` (26,214,400) | `src/domain/backup/backupV2Types.ts:29` |
| `MAX_BACKUP_TOTAL_RECORDS` | `100_000` | `src/domain/backup/backupV2Types.ts:30` |
| `MAX_BACKUP_STORE_RECORDS` | `50_000` | `src/domain/backup/backupV2Types.ts:31` |
| `RECOVERY_DATABASE_NAME` | `'smart-split-bills-recovery-db'` | `src/domain/backup/recoveryTypes.ts:25` |
| `RECOVERY_FORMAT_ID` | `'smart-split-bills-recovery'` | `src/domain/backup/recoveryTypes.ts:26` |
| `RECOVERY_SCHEMA_VERSION` | `1` | `src/domain/backup/recoveryTypes.ts:27` |
| `RECOVERY_META_KEY` | `'restoreState'` | `src/domain/backup/recoveryTypes.ts:28` |
| `RECOVERY_LATEST_SNAPSHOT_KEY` | `'latest'` | `src/domain/backup/recoveryTypes.ts:29` |
| `LEDGER_MUTATION_LOCK_NAME` | `'ssb-ledger-mutation'` | `src/data/coordination/ledgerCoordinator.ts:54`, `recoveryTypes.ts:30` |

### 1.2 Current Component Inventory & Identified D1 Gaps

| File | Key Symbols & Line Numbers | Current Behavior / Stage 3 D1 Gap |
|---|---|---|
| `src/data/database/schema.ts` | `V1_STORES` (51–60), `V2_STORES` (62–72), `V3_STORES` (79–85), `SmartSplitBillsDB` (110–181), `ensureSeedCategories` (190–204) | Already on Dexie **v3** (9 stores). `version(3).upgrade(...)` (164–175) defaults `expense.paymentMode = null` when `undefined`. New stores avoid indexing nullable fields (`deletedAt`, `contributorFriendId`, `paymentMethod`, `paymentMode`). |
| `src/domain/entities/types.ts` | `Expense` (120–130), `CashPoolContribution` (132–145), `ExpenseFundingAllocation` (147–159), `ExpenseParticipant` (161–166), `Settlement` (168–183) | `Expense` now has **14** keys including `paymentMode: ExpensePaymentMode \| null` (line 126). `CashPoolContribution` has **11** keys (`paymentMethod: ExpensePaymentMode \| null`). `ExpenseFundingAllocation` has **9** keys (`paymentMode: ExpensePaymentMode \| null`, `contributorFriendId: EntityId \| null`). |
| `src/domain/backup/backupV2Types.ts` | `BACKUP_STORE_NAMES` (33–41), `BackupRecordCounts` (53–61), `BackupStoreData` (63–71), `BackupEnvelopeV2` (79–88), `ValidatedRestorePlan` (123–138), `BackupValidationErrorCode` (90–111) | Hardcoded to `backupSchemaVersion: 2` and **7 stores** (`categories`, `trips`, `friends`, `tripFriends`, `expenses`, `expenseParticipants`, `settlements`). Missing `cashPoolContributions` and `expenseFundingAllocations`. |
| `src/domain/backup/backupV2Validator.ts` | `EXPENSE_KEYS` (115–129), `validateExpense` (return at 616–630), `validateBackupV2Object` (827–1430), `validateBackupV2Text` (1435–1478), `createImmutableRestorePlan` (1487–1520) | **Root cause of all 12 runtime failures & 1 lint error:** `EXPENSE_KEYS` has 13 keys (omits `paymentMode`). Returns an `Expense` literal missing `paymentMode` at lines 616–630 (lint/TS error). Rejects `backupSchemaVersion !== 2` at line 856 (`UNSUPPORTED_VERSION`). Rejects Cash Pool stores at lines 936 & 976 (`UNKNOWN_FIELD`). |
| `src/domain/backup/canonicalJson.ts` | `compareCodeUnits` (30–34), `compareRecordIds` (39–41), `serializeCanonicalJson` (150–156), `serializeBackupEnvelopeForChecksum` (162–164) | Clean, version-agnostic pure serializer (`sorted-keys-utf8-no-ws-v1`). Rejects `undefined`, non-finite numbers, `bigint`, `symbol`, `function`, non-plain objects, circular refs, sparse arrays, and `__proto__` / `constructor` / `prototype`. Normalizes `-0` → `0`. Preserves array order verbatim. **No changes needed.** |
| `src/data/backup/checksum.ts` | `ChecksumUnavailableError` (10–17), `computeUtf8Sha256Hex` (31–39), `computeBackupEnvelopeChecksum` (45–48) | Clean Web Crypto SHA-256 helper. Fails closed when `crypto.subtle` is absent. **No changes needed.** |
| `src/data/backup/backupExporter.ts` | `exportBackupV2` (53–137), `serializeBackupV2ForDownload` (144–146), `buildBackupFilename` (41–44) | Reads only **7 stores** in one `'r'` tx (lines 62–94); emits `backupSchemaVersion: 2`. **Silent data loss risk if run on Dexie v3:** omits `cashPoolContributions` and `expenseFundingAllocations` entirely, while leaking v3 `expense.paymentMode` into a `backupSchemaVersion: 2` envelope that v2's own validator rejects! |
| `src/data/backup/backupImporter.ts` | `prepareBackupImportFromText` (30–109), `prepareBackupImportFromFile` (116–145) | Enforces `file.size <= 25 MB` **before** calling `file.text()` (130–143). Validates text first, then verifies SHA-256 against `validation.envelope`, then freezes `ValidatedRestorePlan`. Currently only calls `validateBackupV2Text`. |
| `src/domain/backup/recoveryTypes.ts` | `RecoverySnapshotV1` (72–84), `validateRecoverySnapshotStructure` (335–408), `validateActiveBarrierReference` (418–478) | Hardcoded `sourceDexieSchemaVersion: 2` (line 79 & 363) and 7-store `STORE_KEYS` check (373–392). Note comment on line 11 still says `Dexie production schema version (2)`. |
| `src/data/database/recoverySchema.ts` | `RECOVERY_V1_STORES` (32–35), `RecoveryDatabase` (47–65), `readAuthoritativeRecoveryState` (83–154) | Clean key-value store layout (`meta: 'key'`, `snapshots: 'key'`). Only initializes `meta['restoreState']` in `on('populate')`. **No Dexie schema migration needed.** |
| `src/data/backup/restoreService.ts` | `computeRecoverySnapshotChecksum` (175–180), `readAllSevenStoresReadOnly` (192–230), `runPhase2Phase3AndFinalize` (280–529), `executeFullReplacementRestore` (536–758), `replayRecoverySnapshot` (764–923) | **Silent data loss risk on Dexie v3:** Phase 1A (`575–589`) reads only 7 stores and hardcodes `sourceDexieSchemaVersion: 2 as const`. Phase 2 (`284–363`) clears/replaces only **7 stores** (leaving orphaned `cashPoolContributions` and `expenseFundingAllocations` rows behind on restore/replay!). Phase 3 (`380–416`) reads 7 stores and validates a synthetic Backup v2 envelope. Replay (`830–916`) builds a synthetic Backup v2 envelope and validates with `validateBackupV2Object`. |
| `src/data/coordination/ledgerCoordinator.ts` | `LedgerCoordinator` (53–67), `isWebLocksSupported` (99–101), `mirrorRestoreGenerationToCache` (111–120) | Uses `ssb-ledger-mutation` Web Lock, fail-closed metadata checks, write-only `localStorage` generation mirror. Already covers all 22 mutations (including Stage 3's 4 Cash Pool mutations). **No changes needed** (except type import if `RecoverySnapshotV1` changes transparently). |
| `src/domain/cashPool/cashPoolEngine.ts` | `EXPENSE_PAYMENT_MODES` (38–42), `FUNDING_SOURCE_TYPES` (44–47), `isValidExpensePaymentMode` (52–54), `isValidFundingSourceType` (56–58), `buildFriendPoolAllocationKey` (203–210), `calculateTripCashPoolSummary` (378–491) | Pure, zero-DOM/Dexie/React domain engine already enforcing exact safe-integer arithmetic, D3 Option B tuple key, and active-record filtering. Ready for direct reuse by Backup v3 validator. |
| `src/features/backup/BackupView.tsx` | Lines 14, 184–185, 310, 439, 521, 599, 638–642, 664 | Hardcoded `"7 stores"` copy at lines 185, 310, 439, 664 and `"Backup Format v2"` at line 521. Line 599 already renders `v{restorePlan.backupSchemaVersion}` dynamically. Line 638 maps over `BACKUP_STORE_NAMES`. |
| `src/app/App.tsx` | `defaultBackupService` (90–112) | Calls `exportBackupV2`, `serializeBackupV2ForDownload`, `prepareBackupImportFromFile`, `executeFullReplacementRestore`, `replayRecoverySnapshot`. Line 107 pauses cloud sync after full-replacement restore (must remain intact!). |
| `src/app/AppShell.tsx` | Line 730 | Hardcoded descriptive text `"Backup Format v2 export/restore"`. |
| `src/app/swUpdateSafety.ts` | `evaluateSwUpdateSafety` (41–75) | Only inspects `restoreInProgress`, `replayInProgress`, `recoveryStatusKind`. **No changes needed.** |
| `src/data/firebase/*` | Cloud sync / Firestore layer | Verified via grep: **zero** references to `cashPool`, `paymentMode`, or `fundingAllocations`. Strictly local-only boundary is clean. |
| `tests/unit/coordinationCoverageAudit.test.ts` | Lines 269–282, 299–310 | Static audit asserts: `ordinaryRwCount === 22`, `restoreRwCount === 4` (1 `db.transaction('rw')` + 3 recovery DB `rw` txs), `runExclusiveLedgerOperation` called with `'backup.fullReplacementRestore'` and `'backup.recoveryReplay'`, no `runCoordinatedMutation` or `localStorage.getItem` in `restoreService.ts`, and `CURRENT_SCHEMA_VERSION === 3` with exact 9 stores. **Design MUST preserve all these invariants.** |

### 1.3 Critical Pre-Stage-4 Data-Safety Findings (Documented Under D1 Option C)

1. **Silent omission & orphan risk in current v2 exporter/restore:** If executed today against a Dexie v3 database containing Cash Pool records, `exportBackupV2` omits `cashPoolContributions` and `expenseFundingAllocations`, and `restoreService.ts` Phase 2 neither clears nor restores those two stores — which would leave stale Cash Pool rows attached to replaced/deleted trips and expenses!
2. **Every valid v3 expense fails v2 import/replay:** Because `Expense.paymentMode` is always written by Dexie v3 and `version(3).upgrade()`, `validateBackupV2Object` rejects every expense with `UNKNOWN_FIELD: $.data.expenses[*].paymentMode`.
3. **Recovery snapshots cannot represent v3 state:** `RecoverySnapshotV1` rejects `sourceDexieSchemaVersion: 3` and rejects the 2 new stores.

*(No changes were made during this read-only review; production release remains blocked until Stage 4 implementation and acceptance.)*

---

## 2. Proposed Backup v3 Format and Schema

### 2.1 Independent Version Identifiers

All four version identifiers remain strictly independent:

| Identifier | Value | Change in Stage 4 |
|---|---|---|
| `APP_VERSION` | build-time (`"0.0.0"`) | Unchanged |
| `BACKUP_SCHEMA_VERSION` | **`3`** (legacy read-only import: `2`) | Upgraded `2` → `3` |
| `RECOVERY_SCHEMA_VERSION` | **`1`** | Unchanged (zero recovery DB migration) |
| Dexie production `CURRENT_SCHEMA_VERSION` | **`3`** | Unchanged |

### 2.2 Approved 9 Stores (`BACKUP_V3_STORE_NAMES`)

```ts
export const BACKUP_V3_STORE_NAMES = [
  'categories',
  'trips',
  'friends',
  'tripFriends',
  'expenses',
  'expenseParticipants',
  'settlements',
  'cashPoolContributions',
  'expenseFundingAllocations',
] as const;
```

- Matches `Object.keys(V3_STORES)` exactly.
- `settings` and any unknown/recovery/cloud stores remain strictly forbidden (`UNKNOWN_FIELD`).
- Legacy 7-store constant `BACKUP_V2_STORE_NAMES` (or keeping `BACKUP_STORE_NAMES` explicitly scoped — see Owner Decision **Q1**) remains intact for strict legacy v2 validation.

### 2.3 Top-Level Backup v3 Envelope (8 Exact Keys)

```json
{
  "formatId": "smart-split-bills-backup",
  "backupSchemaVersion": 3,
  "appVersion": "0.0.0",
  "exportedAt": "2026-12-30T06:00:00.000Z",
  "sourcePlatform": "WEB",
  "recordCounts": {
    "categories": 8,
    "trips": 1,
    "friends": 2,
    "tripFriends": 2,
    "expenses": 1,
    "expenseParticipants": 2,
    "settlements": 0,
    "cashPoolContributions": 1,
    "expenseFundingAllocations": 2
  },
  "data": {
    "categories": [],
    "trips": [],
    "friends": [],
    "tripFriends": [],
    "expenses": [],
    "expenseParticipants": [],
    "settlements": [],
    "cashPoolContributions": [],
    "expenseFundingAllocations": []
  },
  "integrity": {
    "algorithm": "SHA-256",
    "canonicalization": "sorted-keys-utf8-no-ws-v1",
    "sha256": "<64 lowercase hex chars>"
  }
}
```

OD-05 limits remain unchanged and apply across all 9 stores:
- `MAX_BACKUP_FILE_BYTES = 25 * 1024 * 1024` (26,214,400 bytes; checked via `file.size` **before** `file.text()`)
- `MAX_BACKUP_TOTAL_RECORDS = 100_000` (sum across all 9 stores)
- `MAX_BACKUP_STORE_RECORDS = 50_000` (per store)

### 2.4 Exact Per-Record Key Sets (`additionalProperties: false`)

| Store | Key Count | Required Keys | Optional Keys | Notes |
|---|---|---|---|---|
| `categories` | 5 | `id`, `name`, `iconKey`, `sortOrder`, `isDefault` | none | Unchanged from v2 |
| `trips` | 10 | `id`, `name`, `description`, `currencyCode`, `currencyExponent`, `startDate`, `endDate`, `createdAt`, `updatedAt`, `archivedAt` | none | Unchanged from v2 |
| `friends` | 6 (+1 opt) | `id`, `displayName`, `paymentHandle`, `createdAt`, `updatedAt`, `archivedAt` | `tripId` | Legacy optional `tripId` preserved verbatim |
| `tripFriends` | 6 | `id`, `tripId`, `friendId`, `createdAt`, `updatedAt`, `archivedAt` | none | Unchanged from v2 |
| `expenses` | **14** | `id`, `tripId`, `description`, `totalAmountMinor`, `currencyCode`, `payerFriendId`, `expenseDate`, `splitMethod`, `categoryId`, `notes`, **`paymentMode`**, `createdAt`, `updatedAt`, `deletedAt` | none | **Changed from v2 (13→14):** `paymentMode` MUST be an explicit own property (`null \| 'CASH' \| 'UPI' \| 'CREDIT_CARD'`). |
| `expenseParticipants` | 4 | `id`, `expenseId`, `friendId`, `shareAmountMinor` | none | Unchanged from v2 |
| `settlements` | 14 | `id`, `tripId`, `fromFriendId`, `toFriendId`, `amountMinor`, `currencyCode`, `settlementDate`, `paymentMethod`, `reference`, `notes`, `status`, `createdAt`, `updatedAt`, `deletedAt` | none | Unchanged from v2 (`paymentMethod` remains `PaymentMethod \| null`, distinct from Cash Pool's `ExpensePaymentMode \| null`) |
| `cashPoolContributions` | **11** | `id`, `tripId`, `friendId`, `amountMinor`, `currencyCode`, `contributionDate`, `paymentMethod`, `notes`, `createdAt`, `updatedAt`, `deletedAt` | none | **New in v3.** `paymentMethod: null \| 'CASH' \| 'UPI' \| 'CREDIT_CARD'`. |
| `expenseFundingAllocations` | **9** | `id`, `expenseId`, `tripId`, `sourceType`, `contributorFriendId`, `amountMinor`, `paymentMode`, `createdAt`, `updatedAt` | none | **New in v3.** `sourceType: 'FRIEND_POOL' \| 'PERSONAL'`; `paymentMode: null \| 'CASH' \| 'UPI' \| 'CREDIT_CARD'`. |

Forbidden prototype-pollution keys (`__proto__`, `constructor`, `prototype`) remain rejected at every nesting level.

### 2.5 Export Guarantees (Backup v3 Exporter)

1. Captures all **9** Dexie v3 stores in **one single read-only (`'r'`) transaction** for a point-in-time consistent snapshot.
2. Closes the transaction before sorting, canonicalizing, and hashing.
3. Sorts every store array by `id` ascending using `compareRecordIds` (UTF-16 code-unit order).
4. Emits `backupSchemaVersion: 3`, exact 9-key `recordCounts`, exact 9-key `data`, and `integrity.sha256`.
5. Preserves archived trips/friends, soft-deleted expenses/settlements/contributions, original IDs, dates, timestamps, currency settings, `Expense.paymentMode`, Cash Pool contributions, funding allocations, and legacy `Friend.tripId`.
6. Performs **zero** production database writes.
7. Filename pattern remains `smart-split-bills-backup-YYYY-MM-DD.json`.

### 2.6 `ValidatedRestorePlan` Shape (Normalized Target State)

`ValidatedRestorePlan` ALWAYS carries the **normalized 9-store Backup v3** `recordCounts` and `data` (so `restoreService.ts` Phase 2/3 never branches on v2 vs v3!). It adds read-only metadata for preview/audit transparency (see Owner Decision **Q7**):

```ts
export interface ValidatedRestorePlan {
  readonly formatId: typeof BACKUP_FORMAT_ID;
  readonly backupSchemaVersion: 2 | 3; // Original file's declared version (or target 3 + sourceBackupSchemaVersion: 2 | 3)
  readonly normalizedFromVersion: 2 | null; // 2 when legacy v2 was normalized into v3; null for native v3
  readonly appVersion: string;
  readonly exportedAt: IsoUtcTimestamp;
  readonly sourcePlatform: BackupV2SourcePlatform;
  readonly recordCounts: BackupV3RecordCounts; // Always 9 stores
  readonly totalRecords: number;
  readonly byteSize: number;
  readonly sha256: string; // Verified SHA-256 of the ORIGINAL imported envelope
  readonly data: BackupV3StoreData; // Always 9 stores, 14-key Expenses, deeply frozen
  readonly archivedTripCount: number;
  readonly archivedFriendCount: number;
  readonly deletedExpenseCount: number;
  readonly deletedSettlementCount: number;
  readonly deletedContributionCount: number; // New summary counter
}
```

---

## 3. Legacy Backup v2 Normalization Strategy

### 3.1 Version Dispatch Rules

| Input Envelope Shape | Handling |
|---|---|
| `schemaVersion === 1` (no `backupSchemaVersion`) or `backupSchemaVersion === 1` | **Reject** with `LEGACY_V1_UNSUPPORTED` (unchanged) |
| `backupSchemaVersion === 2` | **Legacy v2 path:** strict 7-store, 13-key `Expense` validation → **verify original v2 SHA-256 BEFORE normalization** → normalize to 9-store v3 → validate normalized v3 envelope → build deeply frozen `ValidatedRestorePlan` |
| `backupSchemaVersion === 3` | **Native v3 path:** strict 9-store, 14-key `Expense` validation (including Cash Pool invariants) → verify v3 SHA-256 → build deeply frozen `ValidatedRestorePlan` |
| Any other version (e.g., `4`, `0`, `"3"`, missing) | **Reject** with `UNSUPPORTED_VERSION` |

### 3.2 Critical Ordering Rule: Verify Checksum BEFORE Normalization

```
Raw JSON Text
  │
  ▼  (1) Byte-size check (<= 25 MB, before file.text()) + JSON.parse
  │
  ▼  (2) Detect backupSchemaVersion (reject v1 / unknown)
  │
  ├──[v2]──► (3a) Strict v2 validator (EXACT 7 stores, EXACT 13-key Expense — rejects hybrid files!)
  │            │
  │            ▼  (3b) Compute SHA-256 on RAW un-normalized v2 envelope (omit top-level `integrity`)
  │            │       Compare === raw.integrity.sha256 (FAIL -> INVALID_CHECKSUM)
  │            │
  │            ▼  (3c) Pure deterministic normalization (v2 -> v3):
  │            │       • Every expense: { ...expense, paymentMode: null }
  │            │       • Add data.cashPoolContributions: []
  │            │       • Add data.expenseFundingAllocations: []
  │            │       • Add recordCounts.cashPoolContributions: 0
  │            │       • Add recordCounts.expenseFundingAllocations: 0
  │            │       • Keep all original IDs, dates, timestamps, archived/deleted flags, legacy Friend.tripId
  │            │
  │            ▼  (3d) Re-validate normalized 9-store data against Backup v3 validator
  │            │       (guarantees post-normalization invariant equivalence; synthetic integrity omitted or recomputed)
  │            │
  │            ▼  (3e) Create deeply frozen ValidatedRestorePlan (sha256 = original verified v2 sha256,
  │                    normalizedFromVersion = 2)
  │
  └──[v3]──► (4a) Strict v3 validator (EXACT 9 stores, EXACT 14-key Expense, full Cash Pool invariants)
               │
               ▼  (4b) Compute SHA-256 on v3 envelope (omit top-level `integrity`)
               │       Compare === raw.integrity.sha256 (FAIL -> INVALID_CHECKSUM)
               │
               ▼  (4c) Create deeply frozen ValidatedRestorePlan (sha256 = verified v3 sha256,
                       normalizedFromVersion = null)
```

### 3.3 Why Hybrid v2 Files MUST Be Rejected

A file declaring `backupSchemaVersion: 2` that also includes:
- `data.expenses[*].paymentMode`, OR
- `data.cashPoolContributions`, OR
- `data.expenseFundingAllocations`, OR
- `recordCounts.cashPoolContributions` / `recordCounts.expenseFundingAllocations`

**MUST be rejected as `UNKNOWN_FIELD`**, NOT silently accepted or normalized. This prevents malformed/ambiguous files from bypassing strict v3 validation or spoofing Cash Pool state under a v2 header.

### 3.4 Never Overwrite Original Verified Checksum

For an imported v2 file, `plan.sha256` records the **original verified v2 file digest** so audit previews accurately match the user's file hash. Meanwhile, Phase 3 independent post-restore verification computes its own `computeNormalizedDataDigest` over the **normalized 9-store target data** written to Dexie v3 — confirming byte-exact persistence of the normalized records!

### 3.5 No Mutation of Original File & Zero DB Writes

Import preparation never rewrites the user's downloaded file and never opens or writes to IndexedDB (neither production nor recovery DB).

---

## 4. Recovery Snapshot Compatibility Design

### 4.1 Keep Recovery DB Schema at `RECOVERY_SCHEMA_VERSION = 1`

`src/data/database/recoverySchema.ts` stores only two generic key-value object stores:
- `meta: 'key'` (`'restoreState'` → `RestoreState`)
- `snapshots: 'key'` (`'latest'` → `RecoverySnapshotV1`)

Because IndexedDB indexes only `key` (not inner snapshot fields), **keeping `RECOVERY_SCHEMA_VERSION = 1` requires zero Recovery DB Dexie migration**, avoids upgrade-blocking risks across older tabs, and preserves every existing pre-Stage-4 snapshot verbatim in place.

*(Recorded as Owner Decision **Q4** for confirmation.)*

### 4.2 Discriminated Union on `sourceDexieSchemaVersion: 2 | 3`

```ts
interface RecoverySnapshotV1Base {
  readonly recoveryFormatId: typeof RECOVERY_FORMAT_ID;
  readonly recoverySchemaVersion: typeof RECOVERY_SCHEMA_VERSION; // 1
  readonly snapshotId: string;
  readonly restoreId: string;
  readonly createdAt: IsoUtcTimestamp;
  readonly sourceAppVersion: string;
  readonly status: SnapshotStatus; // 'READY' | 'FAILED' | 'COMPLETED'
  readonly integrity: RecoverySnapshotIntegrity;
}

export interface RecoverySnapshotV1FromDexieV2 extends RecoverySnapshotV1Base {
  readonly sourceDexieSchemaVersion: 2;
  readonly recordCounts: BackupV2RecordCounts; // Exact 7 stores
  readonly data: BackupV2StoreData;            // Exact 7 stores, 13-key Expense
}

export interface RecoverySnapshotV1FromDexieV3 extends RecoverySnapshotV1Base {
  readonly sourceDexieSchemaVersion: 3;
  readonly recordCounts: BackupV3RecordCounts; // Exact 9 stores
  readonly data: BackupV3StoreData;            // Exact 9 stores, 14-key Expense
}

export type RecoverySnapshotV1 =
  | RecoverySnapshotV1FromDexieV2
  | RecoverySnapshotV1FromDexieV3;
```

### 4.3 Snapshot Creation (New Restores in Stage 4)

- Phase 1A reads **all 9 Dexie v3 stores** in one `'r'` transaction (`readAllNineStoresReadOnly`).
- Writes a `RecoverySnapshotV1FromDexieV3` record with `sourceDexieSchemaVersion: 3` and `status: 'FAILED'` initially.
- Phase 1B reads the persisted snapshot back, validates structure against the 9-store branch, checks counts across all 9 stores, recomputes `computeRecoverySnapshotChecksum` (excluding top-level `integrity` and `status`), verifies equality, and ONLY THEN marks `status: 'READY'`.
- Phase 1C atomically commits the active restore barrier in `recoveryDb.meta` (`[snapshots, meta]` rw transaction).

### 4.4 Structural Validation (`validateRecoverySnapshotStructure`)

- Checks `recoveryFormatId === 'smart-split-bills-recovery'`, `recoverySchemaVersion === 1`, exact 11 top-level keys, valid IDs/timestamps/status/integrity.
- Branches strictly on `raw.sourceDexieSchemaVersion`:
  - **`2`:** Requires exact **7** keys in both `recordCounts` and `data`, non-negative safe integer counts matching `array.length`. Rejects Cash Pool stores inside a `sourceDexieSchemaVersion: 2` snapshot!
  - **`3`:** Requires exact **9** keys in both `recordCounts` and `data`, non-negative safe integer counts matching `array.length`. Rejects missing Cash Pool stores inside a `sourceDexieSchemaVersion: 3` snapshot!
  - **Anything else (`1`, `4`, `undefined`, etc.):** Fails closed with `Unsupported sourceDexieSchemaVersion`.
- `validateActiveBarrierReference` keeps all existing invariants:
  - Missing/null snapshot → reject.
  - `snapshot.snapshotId !== state.activeSnapshotId` or `snapshot.restoreId !== state.activeRestoreId` → reject.
  - `snapshot.status === 'COMPLETED'` → reject.
  - Only `'READY'` or `'FAILED'` permitted for replay.

### 4.5 Replay Compatibility (`replayRecoverySnapshot`)

1. Acquire exclusive `ssb-ledger-mutation` Web Lock (`ifAvailable: true`), `allowActiveRestoreBarrier: true`.
2. Re-validate active barrier & `validateActiveBarrierReference`.
3. **CRITICAL:** Compute `computeRecoverySnapshotChecksum(snapshot)` on the **ORIGINAL un-normalized snapshot** (excluding `integrity` and `status`). Compare === `snapshot.integrity.sha256`. On mismatch → throw `RestoreExecutionError` (`phase: 'RECOVERY_REPLAY'`, `barrierRetained: true`), zero production writes.
4. Branch on `snapshot.sourceDexieSchemaVersion`:
   - **`2` (legacy pre-Stage-4 snapshot):**
     - First validate raw `snapshot.data` / `snapshot.recordCounts` against strict v2 schema (`validateBackupV2Object` on a temporary v2 envelope with zero recovery-only keys).
     - Normalize `v2 → v3`: add `paymentMode: null` to every expense, add `cashPoolContributions: []` and `expenseFundingAllocations: []`, set both new counts to `0`.
   - **`3` (native Dexie v3 snapshot):**
     - Use `snapshot.data` / `snapshot.recordCounts` directly.
5. Build a strict synthetic **Backup v3** envelope containing **ONLY the 8 Backup v3 fields** (zero recovery-only keys like `recoveryFormatId`, `recoverySchemaVersion`, `snapshotId`, `restoreId`, `createdAt`, `sourceAppVersion`, `sourceDexieSchemaVersion`, `status`).
6. Compute `envelopeSha256 = computeBackupEnvelopeChecksum(unsignedV3Envelope)`.
7. Run complete **Backup v3 validation** (`validateBackupV3Object(syntheticV3Envelope)`) — schema, keys, duplicates, FKs, currency/date/safe-int, split rules, `calculateTripBalances` zero-sum invariants, D3 Option B uniqueness, exact allocation sums, payment-mode non-contradiction, and non-negative derived Cash Pool balances!
8. Independently re-verify `computeBackupEnvelopeChecksum(validation.envelope) === validation.envelope.integrity.sha256`.
9. Pass validated 9-store `targetData` / `targetCounts` to `runPhase2Phase3AndFinalize(..., isRecoveryReplay: true)`.

### 4.6 Handling Corrupt, Incomplete, Mismatched, or Failed Snapshots

| Failure Condition | Behavior | Production DB | Barrier & Generation |
|---|---|---|---|
| Missing `meta['restoreState']` or corrupt `RestoreState` | Throw `RecoveryMetadataUnavailableError` (fail closed; never recreate) | Untouched | Unchanged |
| Active barrier with missing / mismatched IDs / `COMPLETED` snapshot | Throw `RecoveryMetadataUnavailableError` / `RestoreExecutionError` | Untouched | Barrier retained |
| Snapshot with `sourceDexieSchemaVersion: 1` or `4` or hybrid 7+2 keys | Reject in `validateRecoverySnapshotStructure` | Untouched | Barrier retained |
| Recovery snapshot SHA-256 mismatch (corrupt payload) | Throw `RestoreExecutionError('RECOVERY_REPLAY', barrierRetained: true)` | Untouched | Barrier retained, generation unchanged |
| Snapshot fails v2 (if source v2) or v3 invariant check | Throw `RestoreExecutionError('RECOVERY_REPLAY', barrierRetained: true)` | Untouched | Barrier retained, generation unchanged |
| Synthetic v3 envelope checksum mismatch | Throw `RestoreExecutionError('RECOVERY_REPLAY', barrierRetained: true)` | Untouched | Barrier retained, generation unchanged |
| Phase 2 write/count error | IndexedDB rolls back entire 9-store `'rw'` tx; `markSnapshotFailedPreservingBarrier` marks `status: 'FAILED'` | Rolled back | Barrier retained, generation unchanged |
| Phase 3 post-restore count/digest/invariant error | `markSnapshotFailedPreservingBarrier` marks `status: 'FAILED'` | Remains as committed in Phase 2 (locked by barrier for replay) | Barrier retained, generation unchanged |
| Finalization tx error | Recovery DB tx rolls back; `markSnapshotFailedPreservingBarrier` marks `status: 'FAILED'` | Untouched since Phase 2 (locked by barrier) | Barrier retained, generation unchanged |
| Any failure above | **NEVER** clears `localStorage`, **NEVER** increments `restoreGeneration`, **NEVER** clears `activeRestore`, **NEVER** mutates unrelated state | Safe | Safe |

---

## 5. Restore & Replay Transaction and Failure-State Diagrams

### 5.1 Full-Replacement Restore Flow (All 9 Stores)

```text
User confirms REPLACE + closeOtherTabsConfirmed
  │
  ▼  Web Lock: EXCLUSIVE 'ssb-ledger-mutation' (ifAvailable: true)
  │  Verify recovery meta (inactive, mountedGeneration === restoreGeneration)
  │
  ├── PHASE 1A (Prod DB: 1 'r' tx across 9 stores)
  │   Read all 9 stores -> sort by id -> build RecoverySnapshotV1 (sourceDexieSchemaVersion: 3, status: 'FAILED')
  │   Compute recovery SHA-256 (omit 'integrity', 'status')
  │   Put recoveryDb.snapshots['latest']
  │   [Failure / QuotaExceeded] ──► Throw RestoreExecutionError('PHASE_1_SNAPSHOT', barrierRetained: false)
  │                                  Prod DB untouched | Barrier NOT set | Generation unchanged
  │
  ├── PHASE 1B (Recovery DB read-back verification)
  │   Read back snapshot -> validateRecoverySnapshotStructure (9 stores)
  │   Verify snapshotId, restoreId, all 9 counts, recomputed SHA-256
  │   Update recoveryDb.snapshots['latest'] status -> 'READY'
  │   [Failure] ──► Throw RecoverySnapshotVerificationError | Prod DB untouched | Barrier NOT set
  │
  ├── PHASE 1C (Recovery DB: 1 'rw' tx [snapshots, meta])  <-- Tx #1 (recovery rw)
  │   Verify inactive barrier, generation match, snapshot READY + matching IDs
  │   Set meta: activeRestore=true, activeRestoreId, activeSnapshotId
  │   [Failure] ──► Throw RestoreExecutionError('PHASE_1_BARRIER', barrierRetained: false)
  │                  Prod DB untouched | Generation unchanged
  │
  ├── PHASE 2 (Prod DB: 1 ATOMIC 'rw' tx across ALL 9 stores)  <-- Tx #2 (ONLY prod rw!)
  │   Clear (child -> parent):
  │     1. expenseFundingAllocations
  │     2. expenseParticipants
  │     3. settlements
  │     4. cashPoolContributions
  │     5. expenses
  │     6. tripFriends
  │     7. friends
  │     8. trips
  │     9. categories
  │   bulkAdd (parent -> child):
  │     1. categories
  │     2. trips
  │     3. friends
  │     4. tripFriends
  │     5. cashPoolContributions
  │     6. expenses
  │     7. expenseParticipants
  │     8. expenseFundingAllocations
  │     9. settlements
  │   In-transaction count check across ALL 9 stores (throw to abort/rollback on any mismatch)
  │   [Failure] ──► IndexedDB atomic rollback + markSnapshotFailedPreservingBarrier()
  │                  Throw RestoreExecutionError('PHASE_2_REPLACE', barrierRetained: true)
  │
  ├── PHASE 3 (Prod DB: 1 'r' tx across 9 stores, OUTSIDE Phase 2 tx)
  │   Re-read all 9 stores -> verify counts === targetCounts
  │   Verify computeNormalizedDataDigest(postData) === expectedDataDigest
  │   Build synthetic Backup v3 envelope -> compute checksum -> validateBackupV3Object()
  │   (Re-verifies schema, FKs, splits, balances, D3 Option B, allocation sums, pool balances >= 0)
  │   [Failure] ──► markSnapshotFailedPreservingBarrier()
  │                  Throw RestoreExecutionError('PHASE_3_VERIFY', barrierRetained: true)
  │
  └── FINALIZATION (Recovery DB: 1 ATOMIC 'rw' tx [snapshots, meta])  <-- Tx #3 (recovery rw)
      Verify active barrier matches restoreId/snapshotId + valid READY/FAILED snapshot
      Increment nextGeneration = restoreGeneration + 1 (safe int check)
      Put snapshot status = 'COMPLETED'
      Put meta: activeRestore=false, activeRestoreId=null, activeSnapshotId=null,
                lastRestoreId=restoreId, restoreGeneration=nextGeneration
      [Failure] ──► markSnapshotFailedPreservingBarrier() (Tx #4 in markSnapshotFailed helper)
                     Throw RestoreExecutionError('FINALIZE', barrierRetained: true)
      [Success] ──► mirrorRestoreGenerationToCache(recoveryDb.name, nextGeneration) (write-only)
                     Return RestoreCompletionResult
```

**Coordinator Audit Compatibility:** `restoreService.ts` retains:
- Exactly **1** `db.transaction('rw', ...)` (Phase 2, upgraded from 7 → 9 stores)
- Exactly **4** total `.transaction('rw', ...)` calls (`markSnapshotFailedPreservingBarrier`, Phase 1C, Phase 2, Finalization)
- Exact `runExclusiveLedgerOperation('backup.fullReplacementRestore', ...)` and `runExclusiveLedgerOperation('backup.recoveryReplay', ...)` calls
- Zero `runCoordinatedMutation` and zero `localStorage.getItem` calls

### 5.2 Recovery Barrier & Snapshot State Machine

```text
                    (initial on('populate'))
                              │
                              ▼
                  ┌──────────────────────┐
                  │  activeRestore: false│
                  │  snapshot: none /    │
                  │  COMPLETED           │
                  └──────────┬───────────┘
                             │ Phase 1A writes FAILED snapshot
                             │ Phase 1B verifies & marks READY
                             │ Phase 1C commits barrier
                             ▼
                  ┌──────────────────────┐
        ┌────────►│  activeRestore: true │◄────────┐
        │         │  snapshot: READY     │         │
        │         └───────┬──────┬───────┘         │
        │                 │      │                 │
   Phase 2/3/Finalize     │      │ Replay fails    │
   fails (marks FAILED,   │      │ (marks FAILED,  │
   barrier retained)      │      │ barrier kept)   │
        │                 │      ▼                 │
        │         ┌───────┴──────────────┐         │
        └─────────┤  activeRestore: true │─────────┘
                  │  snapshot: FAILED    │
                  └──────────┬───────────┘
                             │
                Phase 2 + Phase 3 + Finalize
                ALL succeed (restore OR replay)
                             │
                             ▼
                  ┌──────────────────────┐
                  │  activeRestore: false│
                  │  snapshot: COMPLETED │
                  │  restoreGeneration++ │
                  └──────────────────────┘
```

*Ordinary mutations (`runCoordinatedMutation` — all 22 paths) are strictly blocked whenever `activeRestore === true` OR recovery metadata is unavailable OR Web Locks are absent OR `mountedGeneration !== restoreGeneration`.*

---

## 6. Checksum and Canonical Serialization Rules

1. **Algorithm & Canonicalization ID (unchanged):**
   - `algorithm: 'SHA-256'`
   - `canonicalization: 'sorted-keys-utf8-no-ws-v1'`
   - Web Crypto `crypto.subtle.digest('SHA-256', utf8Bytes)` → 64 lowercase hex chars.
   - Fails closed with `ChecksumUnavailableError` if `crypto.subtle` is absent.
2. **Object key ordering:** Strictly ascending UTF-16 code-unit order (`compareCodeUnits`), never `localeCompare`.
3. **Array ordering:** Preserved verbatim during canonicalization. Exporter sorts every store array by `id` ascending (`compareRecordIds`) before hashing so exports are deterministic.
4. **Distinct checksum domains (strictly isolated):**
   - **Backup Envelope v2 checksum (legacy import only):** `serializeCanonicalJson(rawV2Envelope, { omitTopLevelKeys: ['integrity'] })` — 7 non-integrity top-level keys, 7 stores, 13-key `Expense`.
   - **Backup Envelope v3 checksum:** `serializeCanonicalJson(v3Envelope, { omitTopLevelKeys: ['integrity'] })` — 7 non-integrity top-level keys, 9 stores, 14-key `Expense`.
   - **Recovery Snapshot checksum (v2 or v3 source):** `serializeCanonicalJson(snapshot, { omitTopLevelKeys: ['integrity', 'status'] })` — excludes both `integrity` and mutable `status` so transitioning `FAILED ↔ READY` never breaks the snapshot digest.
   - **Phase 3 Normalized Data Digest:** `serializeCanonicalJson(sortAllStoreData(data))` over all 9 store arrays sorted by `id` ascending.
5. **Security note (unchanged):** Unkeyed SHA-256 detects accidental corruption or modification relative to the embedded digest; it does NOT authenticate origin or authorship.
6. **No `undefined` properties:** Every `Expense.paymentMode`, `CashPoolContribution.paymentMethod`, `CashPoolContribution.notes`, `CashPoolContribution.deletedAt`, `ExpenseFundingAllocation.contributorFriendId`, and `ExpenseFundingAllocation.paymentMode` MUST be an explicit own property (`null` when empty, never `undefined`).

---

## 7. Data-Integrity and Cash Pool Validation Strategy

Backup v3 validation preserves **every existing v2 check** (categories, trips, friends including optional legacy `tripId`, `tripFriends` composite uniqueness `[tripId+friendId]`, expenses, `expenseParticipants` composite uniqueness `[expenseId+friendId]`, exact `EQUAL`/`CUSTOM` split sums, settlements, `calculateTripBalances` zero-sum invariants) and **adds** the following strict Cash Pool & payment-mode checks.

### 7.1 `Expense.paymentMode` Validation (v3)
- Must be present as an own property.
- Value must be `null` OR satisfy `isValidExpensePaymentMode(value)` (`'CASH' | 'UPI' | 'CREDIT_CARD'`).
- **Payment-mode non-contradiction rule:** If an expense has **1 or more** rows in `expenseFundingAllocations`, `expense.paymentMode` **MUST be `null`**. (Violations fail validation.)
- If an expense has **0** allocation rows, `expense.paymentMode` may be `null | 'CASH' | 'UPI' | 'CREDIT_CARD'`.

### 7.2 `cashPoolContributions` Validation
- Exact **11** keys (`additionalProperties: false`), no forbidden prototype keys.
- Unique `id` within `cashPoolContributions` (`DUPLICATE_ID`).
- `tripId` references an existing trip in `data.trips` (`BROKEN_REFERENCE`).
- `friendId` references an existing friend in `data.friends` (`BROKEN_REFERENCE`).
  - **Archived friends allowed:** Consistent with historical Backup v2 rules (`friends` check, not active `tripFriends` archive status), restoring historical contributions made by now-archived friends or on archived trips is permitted.
- `amountMinor` is a safe positive integer within `[MIN_AMOUNT_MINOR, MAX_AMOUNT_MINOR]` (`UNSAFE_INTEGER` / `SCHEMA_VIOLATION`).
- `currencyCode` is a valid ISO code AND `currencyCode === trip.currencyCode` (`INVALID_CURRENCY`).
- `contributionDate` is a valid calendar date `YYYY-MM-DD` (`INVALID_DATE`).
- `paymentMethod` is `null` OR satisfies `isValidExpensePaymentMode` (`'CASH' | 'UPI' | 'CREDIT_CARD'`).
- `notes` is `null` OR a string with length `<= MAX_EXPENSE_NOTES_LENGTH` (consistent with v2 notes checks).
- `createdAt`, `updatedAt` are valid ISO-8601 UTC timestamps; `deletedAt` is `null` or a valid ISO-8601 UTC timestamp.
  - **D2 Option A soft-delete preservation:** Soft-deleted contributions (`deletedAt !== null`) are preserved verbatim, included in structural/FK/currency checks, and excluded from active derived pool balances.
- Timestamp ordering (`createdAt <= updatedAt`): Keep parity with v2 (do not reject historical records unless explicitly changed — noted in Owner Decision **Q2**).

### 7.3 `expenseFundingAllocations` Validation
- Exact **9** keys (`additionalProperties: false`), no forbidden prototype keys.
- Unique `id` within `expenseFundingAllocations` (`DUPLICATE_ID`).
- `expenseId` references an existing expense in `data.expenses` (`BROKEN_REFERENCE`).
- `tripId` references an existing trip in `data.trips` (`BROKEN_REFERENCE`).
- **Denormalized trip consistency:** `allocation.tripId === expense.tripId` (`BROKEN_REFERENCE` / `INVALID_FUNDING_ALLOCATION`).
- `sourceType` satisfies `isValidFundingSourceType` (`'FRIEND_POOL' | 'PERSONAL'`).
- `contributorFriendId`:
  - If `sourceType === 'FRIEND_POOL'`: MUST be a non-empty string referencing an existing friend in `data.friends` (never `null`).
  - If `sourceType === 'PERSONAL'`: MUST be `null` OR a non-empty string referencing an existing friend in `data.friends`.
  - Archived friends allowed for historical fidelity (same principle as §7.2).
- `amountMinor` is a safe positive integer within `[MIN_AMOUNT_MINOR, MAX_AMOUNT_MINOR]`.
- `paymentMode` is `null` OR satisfies `isValidExpensePaymentMode` (`'CASH' | 'UPI' | 'CREDIT_CARD'`).
- `createdAt`, `updatedAt` are valid ISO-8601 UTC timestamps.
- **D3 Option B uniqueness rule on `FRIEND_POOL`:**
  - Build key using Stage 3 helper `buildFriendPoolAllocationKey(expenseId, contributorFriendId, paymentMode)` (distinguishes `null` as `'__NULL__'` from `'CASH'`, `'UPI'`, `'CREDIT_CARD'`).
  - **ALLOW** multiple `FRIEND_POOL` allocations for the same `(expenseId, contributorFriendId)` when their `paymentMode` values differ!
  - **REJECT** any duplicate `(expenseId, contributorFriendId, paymentMode)` tuple (`DUPLICATE_COMPOSITE_KEY`).
- **Exact allocation sum invariant:**
  - For every expense (active **AND** soft-deleted) that has `>= 1` allocation row:
    `sum(allocation.amountMinor) === expense.totalAmountMinor` (guarded with `Number.isSafeInteger` / `assertSafeIntegerResult`, catching `RangeError` → `UNSAFE_INTEGER`).

### 7.4 Non-Negative Derived Cash Pool Balance Invariant
- For every trip in `data.trips`:
  - Call Stage 3's `calculateTripCashPoolSummary({ trip, contributions, expenses, allocations })` directly (wrapped in `try/catch` mapping `RangeError` → `UNSAFE_INTEGER`).
  - Remember how `calculateTripCashPoolSummary` works (`src/domain/cashPool/cashPoolEngine.ts:378-491`):
    - Includes only active (`deletedAt === null`) contributions matching `trip.currencyCode`.
    - Includes only `FRIEND_POOL` allocations belonging to active (`deletedAt === null`) expenses matching `trip.currencyCode`.
    - Aggregates multiple D3 payment-mode slices per friend automatically.
  - **Assert `row.availableMinor >= 0` for every friend row.** Any negative balance fails validation (with proposed error code `NEGATIVE_POOL_BALANCE` — Owner Decision **Q6**).
- **Soft-deleted funded expense edge case (documented explicitly for Owner Decision Q3):**
  - A soft-deleted expense retains its `expenseFundingAllocations` rows (so structural, FK, `tripId`, D3, payment-mode non-contradiction, and exact-sum checks ALL still apply).
  - Because `calculateTripCashPoolSummary` excludes soft-deleted expenses from active deductions, restoring a backup where a funded expense was soft-deleted and the contribution was later soft-deleted succeeds — matching Stage 3 `softDeleteContribution` semantics. Restoring that expense later in the app will be blocked until sufficient funds exist.

### 7.5 Unchanged Domain Engines
- `balanceEngine.ts` and `settlementEngine.ts` are **NOT modified**.
- Cash Pool contributions and funding allocations remain strictly orthogonal to `payerFriendId`, `expenseParticipants`, trip balances, and settlement suggestions.
- `calculateTripBalances` zero-sum check remains mandatory in both Backup v2 and Backup v3 validation.

---

## 8. Migration and Rollback Safety

| Storage Layer | Version Before Stage 4 | Version After Stage 4 | Migration Required? | Rollback / Safety Story |
|---|---|---|---|---|
| Production Dexie (`smart-split-bills-db`) | `3` (9 stores) | `3` (9 stores) | **NO** | `v1 → v2 → v3` upgrade chain in `src/data/database/schema.ts` remains untouched. |
| Recovery Dexie (`smart-split-bills-recovery-db`) | `1` (`meta`, `snapshots`) | `1` (`meta`, `snapshots`) | **NO** | Pre-Stage-4 `sourceDexieSchemaVersion: 2` snapshots remain valid and replayable verbatim. |
| Exported Backup Files | v2 (7 stores, 13-key Expense) | v3 (9 stores, 14-key Expense) | **Read-only normalization on import** | Legacy v2 files remain importable forever; checksum verified before normalization; user's file is never modified. |
| Failed Restore/Replay | Atomic 7-store rollback | Atomic 9-store rollback | N/A | Single IndexedDB `'rw'` tx clears/replaces all 9 stores atomically; any failure rolls back completely, retains barrier, preserves generation, and never touches `localStorage`. |
| Unfinished Pre-Stage-4 Restore | Active barrier + v2 snapshot | Active barrier + v2 snapshot | Safe replay | Replaying a pre-Stage-4 `sourceDexieSchemaVersion: 2` snapshot verifies v2 checksum, normalizes to v3 (all expenses `paymentMode: null`, empty Cash Pool stores), writes all 9 stores (clearing any orphaned v3 Cash Pool rows!), verifies Phase 3, and completes cleanly. |

---

## 9. Detailed Test Matrix

### 9.1 Unit Tests

| Area | Test Scenarios | Target Test File |
|---|---|---|
| **Backup v3 Validator — Happy Paths** | Empty 9-store v3; rich 9-store v3 with active & soft-deleted contributions; funded expenses with `FRIEND_POOL` + `PERSONAL`; **D3 Option B** same contributor across `CASH`, `UPI`, `CREDIT_CARD`, and `null`; archived friends/trips with historical Cash Pool data; legacy `Friend.tripId` preserved; ordinary expenses with `paymentMode: 'CASH' \| 'UPI' \| 'CREDIT_CARD' \| null`; soft-deleted funded expense whose contribution was later soft-deleted | `tests/unit/backupV3Validator.test.ts` (new) |
| **Backup v3 Validator — Rejections** | Legacy v1 (`LEGACY_V1_UNSUPPORTED`); unsupported version `4`/`0`; missing/extra keys on `cashPoolContributions` (10/12 keys) and `expenseFundingAllocations` (8/10 keys); missing `Expense.paymentMode`; prototype-pollution keys in new stores; duplicate `id` in either new store; broken `tripId`/`friendId`/`expenseId` FK; `allocation.tripId !== expense.tripId`; currency mismatch on contribution; invalid `contributionDate`; invalid `paymentMethod`/`paymentMode`/`sourceType`; `notes` > max length; `FRIEND_POOL` with `contributorFriendId: null`; **D3 duplicate `(expenseId, contributorFriendId, paymentMode)`** including duplicate `null` mode; `expense.paymentMode !== null` when allocations exist; allocation sum `<` or `>` `expense.totalAmountMinor` (active AND soft-deleted); safe integer overflow on sum; negative derived pool balance (including across multi-mode slices); OD-05 per-store (50k) & total (100k) caps spanning 9 stores | `tests/unit/backupV3Validator.test.ts` (new) |
| **Legacy v2 Compatibility & Hybrid Rejection** | Valid 7-store, 13-key Expense v2 passes strict v2 validation and normalizes to 9-store v3 (`paymentMode: null`, empty Cash Pool stores, `normalizedFromVersion: 2`); hybrid v2 with `paymentMode` rejected (`UNKNOWN_FIELD`); hybrid v2 with `cashPoolContributions` or `expenseFundingAllocations` rejected (`UNKNOWN_FIELD`); v2 tampered before import fails original v2 checksum (`INVALID_CHECKSUM`) BEFORE normalization | `tests/unit/backupV2Validator.test.ts` (updated) |
| **Recovery Metadata & Snapshot Union** | Accepts valid `sourceDexieSchemaVersion: 2` (7-store) and `sourceDexieSchemaVersion: 3` (9-store) snapshots; rejects `1`, `4`, `undefined`; rejects v2 snapshot containing Cash Pool stores; rejects v3 snapshot missing Cash Pool stores; rejects count mismatches on new stores; rejects `COMPLETED`/mismatched-ID/missing snapshots on active barriers | `tests/unit/recoveryMetadataValidation.test.ts` (updated) |
| **Backup UI Contracts** | `BackupView` renders 9-store counts table, v3 copy, legacy v2 normalization badge in preview when `normalizedFromVersion === 2`, Cash Pool store counts, keeps `REPLACE`, `closeOtherTabsConfirmed`, `"Export Current Data First"`, no `window.alert`/`open`, no `localStorage.getItem` | `tests/unit/backupUiContracts.test.ts` (updated) |
| **Coordination Coverage Audit** | Static + behavioral audit continues to pass: 22 `runCoordinatedMutation` paths, 1 `db.transaction('rw')` in `restoreService.ts`, 4 total recovery/prod `'rw'` txs, zero uncoordinated mutations across all 9 stores, zero `localStorage.getItem` | `tests/unit/coordinationCoverageAudit.test.ts` (unchanged!) |
| **SW Update Safety** | `makePlan()` fixture updated to 9-store `ValidatedRestorePlan` shape; all reload-blocking states remain passing | `tests/unit/swUpdateSafety.test.tsx` (updated fixture) |

### 9.2 Integration Tests

| Area | Test Scenarios | Target Test File |
|---|---|---|
| **Backup v3 Export / Import** | Deterministic 9-store export sorted by `id` (two exports produce identical JSON & SHA-256); preserves `Expense.paymentMode`, active & soft-deleted Cash Pool contributions, D3 multi-mode allocations, archived trips/friends, legacy `Friend.tripId`; rejects tampered `cashPoolContributions` / `expenseFundingAllocations` / `paymentMode` via SHA-256; rejects `settings` store; rejects >25 MB before `file.text()`; zero DB writes during export & import prep; **legacy v2 JSON export-fixture imports cleanly via checksum-before-normalization** | `tests/integration/backupExportImport.test.ts` (updated — resolves 4 D1 failures + adds v3/legacy v2 cases) |
| **Safe Restore & Recovery (9 Stores)** | Full-replacement restore replaces all 9 stores **including clearing pre-existing Cash Pool orphans when restoring a legacy v2 or smaller v3 backup**; Phase 1A writes `sourceDexieSchemaVersion: 3` snapshot; Phase 1B verifies all 9 stores; Phase 2 failure rolls back ALL 9 stores atomically & retains barrier; Phase 3 mismatch retains barrier; finalization failure retains barrier; **replaying a v3 snapshot** restores all 9 stores identically; **replaying a pre-Stage-4 `sourceDexieSchemaVersion: 2` snapshot** verifies original v2 checksum, normalizes to v3, clears orphaned v3 Cash Pool rows, passes Phase 3, increments generation; **replay rejects corrupt/mismatched/bad-Cash-Pool snapshot with zero prod writes & barrier retained**; distinct checksum domains verified (no recovery-only keys in Backup v3 envelope digest) | `tests/integration/safeRestoreAndRecovery.test.ts` (updated — resolves 8 D1 failures + adds v3 & legacy v2 replay cases) |
| **Cash Pool + Restore Round-Trip** | Create trip, contributions (including soft-deleted & edited D2), D3 multi-mode funded expenses → export v3 → wipe/replace prod DB → import & restore v3 → verify derived `calculateTripCashPoolSummary` matches pre-export exactly, and `calculateTripBalances` / `settlementEngine` remain unchanged | `tests/integration/backupExportImport.test.ts` or `tests/integration/safeRestoreAndRecovery.test.ts` |
| **Recovery DB** | Confirm Recovery DB stays at `verno === 1`, stores & reads both `sourceDexieSchemaVersion: 2` and `3` snapshots without migration | `tests/integration/recoveryDatabase.test.ts` (check/extend) |
| **Full Suite Gate** | `bun run lint` (0 errors), `bun run typecheck:tests` (0 errors), `bun run test` (100% pass across all files), `bun run build` (PASS) | CI / local verification |

---

## 10. Exact Proposed Implementation File List

*(Subject to Owner Decision **Q1** on module layout — recommended minimal, surgical option shown below.)*

### Modify (Source — 8 files)
1. `src/domain/backup/backupV2Types.ts` — Add v3 constants/types (`BACKUP_V3_SCHEMA_VERSION = 3`, `BACKUP_V3_STORE_NAMES` 9 stores, `BackupRecordCounts`, `BackupStoreData`, `BackupEnvelopeV3`, updated `ValidatedRestorePlan`, additive `BackupValidationErrorCode` entries per Q6) while preserving explicit `BACKUP_V2_STORE_NAMES` / `BackupEnvelopeV2` for strict legacy v2 validation. *(OR create `src/domain/backup/backupV3Types.ts` if Q1 selects split files.)*
2. `src/domain/backup/backupV2Validator.ts` — Keep strict v2 validator (`EXPENSE_KEYS` 13 keys, returns strict v2 record type without violating `Expense` v3 type — resolves lint error!), add pure `normalizeV2EnvelopeToV3`, add strict v3 validator (`EXPENSE_V3_KEYS` 14 keys, `CASH_POOL_CONTRIBUTION_KEYS` 11 keys, `EXPENSE_FUNDING_ALLOCATION_KEYS` 9 keys, reusing `cashPoolEngine.ts` helpers), and update `createImmutableRestorePlan` to freeze all 9 stores + `deletedContributionCount` + `normalizedFromVersion`.
3. `src/domain/backup/recoveryTypes.ts` — Upgrade `RecoverySnapshotV1` to discriminated union on `sourceDexieSchemaVersion: 2 | 3`; update `validateRecoverySnapshotStructure` to branch strictly on `2` (7 stores) vs `3` (9 stores); update stale doc comment on line 11.
4. `src/data/backup/backupExporter.ts` — Upgrade export to read all 9 stores in 1 `'r'` tx and emit Backup Format **v3** (keep helper exports compatible with `App.tsx` or update call site in `App.tsx` cleanly).
5. `src/data/backup/backupImporter.ts` — Dispatch v2 vs v3: for v2, validate strict v2 → **verify original v2 SHA-256 BEFORE normalization** → normalize to v3 → re-validate normalized v3 → freeze `ValidatedRestorePlan`; for v3, validate strict v3 → verify v3 SHA-256 → freeze `ValidatedRestorePlan`.
6. `src/data/backup/restoreService.ts` — Upgrade `readAllSevenStoresReadOnly` → `readAllNineStoresReadOnly`; Phase 1A captures 9 stores & `sourceDexieSchemaVersion: 3`; Phase 2 clears child→parent (9 stores) and `bulkAdd`s parent→child (9 stores) in the single `db.transaction('rw', ...)`; Phase 3 verifies 9 stores + normalized digest + synthetic Backup v3 envelope; `replayRecoverySnapshot` verifies original recovery checksum, normalizes `sourceDexieSchemaVersion: 2` → v3 if needed, builds synthetic Backup v3 envelope, validates via Backup v3 validator before Phase 2. Preserves exact `4` rw tx count and coordinator calls!
7. `src/features/backup/BackupView.tsx` — Minimal copy/table update (per Q5): `"7 stores"` → `"9 stores"`, `"Backup Format v2"` → `"Backup Format v3 (supports legacy v2 import)"`, show `normalizedFromVersion` notice in preview when importing a legacy v2 file, keep all safety contracts intact.
8. `src/app/App.tsx` & `src/app/AppShell.tsx` — Update `App.tsx` only if exporter symbol name changes; update single copy line `src/app/AppShell.tsx:730` (`"Backup Format v2"` → `"Backup Format v3"`).

### Create (Tests — 1 file)
1. `tests/unit/backupV3Validator.test.ts` — Comprehensive unit tests for Backup v3 schema, Cash Pool invariants, D2, D3 Option B, payment-mode non-contradiction, allocation sums, negative balances, OD-05 limits.

### Modify (Tests — 6 files)
1. `tests/unit/backupV2Validator.test.ts` — Fix 3 `Expense` fixture errors, add hybrid v2 rejection & legacy v2 normalization tests.
2. `tests/unit/recoveryMetadataValidation.test.ts` — Cover both `sourceDexieSchemaVersion: 2` and `3` branches + hybrid/cross-version rejection.
3. `tests/unit/backupUiContracts.test.ts` — Verify 9-store & legacy-v2 preview rendering contracts.
4. `tests/unit/swUpdateSafety.test.tsx` — Update `makePlan()` fixture to 9-store `ValidatedRestorePlan`.
5. `tests/integration/backupExportImport.test.ts` — Fix 4 D1 failures, upgrade export/import tests to v3 (9 stores), add legacy v2 checksum-before-normalization import test, Cash Pool tamper rejection.
6. `tests/integration/safeRestoreAndRecovery.test.ts` — Fix 8 D1 failures + line 777 fixture, upgrade restore/replay tests to 9 stores, add orphan-clearing restore test, add pre-Stage-4 `sourceDexieSchemaVersion: 2` replay test, add bad-Cash-Pool replay rejection test.

*(Optional minor update if desired: `tests/integration/recoveryDatabase.test.ts` to test persisting a `sourceDexieSchemaVersion: 3` snapshot alongside `2`.)*

---

## 11. Protected Files and Prohibited Changes

The following files and areas are **strictly OUT OF SCOPE** for Stage 4 and MUST NOT be modified:

| Protected Area | Reason |
|---|---|
| `src/data/firebase/*`, Firestore rules, Firebase Auth, cloud DTOs, cloud sync, shared trip projections | Cash Pool & payment-mode data remain strictly local-only. `App.tsx:107` cloud-sync pause after full-replacement restore must remain intact. |
| `src/data/database/schema.ts` | Dexie `v1 → v2 → v3` migration chain is frozen and accepted. No v4 schema bump. |
| `src/data/database/recoverySchema.ts` | Recovery DB stays at `v1` with `meta` and `snapshots` stores unchanged. |
| `src/domain/cashPool/cashPoolEngine.ts` | Stage 3 domain engine is accepted and closed; reuse its exported helpers as-is. |
| `src/domain/balances/*` & `src/domain/settlements/*` | Balance and settlement engines remain untouched and strictly decoupled from Cash Pool. |
| `src/domain/backup/canonicalJson.ts` & `src/data/backup/checksum.ts` | `sorted-keys-utf8-no-ws-v1` and Web Crypto SHA-256 contract are unchanged. |
| `src/data/coordination/ledgerCoordinator.ts` | Canonical `ssb-ledger-mutation` coordinator is unchanged. |
| `src/app/swUpdateSafety.ts` & `src/app/navigation.ts` | Accepted Stage 1/1.1/M7.4.1 logic remains untouched. |
| `src/features/expenses/*` & `src/domain/expenses/calculatorEngine.ts` | Accepted Stage 2 calculator & expense UI remain untouched. |
| `tests/unit/coordinationCoverageAudit.test.ts` | Must pass untouched — proves Stage 4 preserved all coordinator & tx-count invariants. |
| `package.json`, `bun.lock`, `vercel.json` | Zero new dependencies, zero deployment config changes. |

---

## 12. Known Risks, Unresolved Questions & Owner Decisions Required

### 12.1 Risks
| Risk | Severity | Mitigation |
|---|---|---|
| **Checksum-after-normalization bug** for legacy v2 files or v2 recovery snapshots | **HIGH** | Explicitly enforce SHA-256 verification on the raw un-normalized v2 envelope/snapshot **before** any normalization runs; cover with dedicated unit + integration tests. |
| **Orphaned Cash Pool rows after restoring legacy v2 backup** | **HIGH** | Phase 2 clears **all 9** stores child→parent before `bulkAdd`ing parent→child, even when `cashPoolContributions` and `expenseFundingAllocations` are empty. |
| **Hybrid v2+v3 file confusion** | **MEDIUM** | Strict `additionalProperties: false` per declared `backupSchemaVersion`; reject `paymentMode` or Cash Pool stores inside any v2 envelope or `sourceDexieSchemaVersion: 2` snapshot. |
| **Re-opening old `BackupView` / `App.tsx` imports** | **LOW** | Preserve or cleanly alias exports; verify zero unused/broken imports with `bun run lint`, `bun run typecheck:tests`, `bun run build`. |
| **Breaking `coordinationCoverageAudit.test.ts`** | **MEDIUM** | Keep exact `4` `.transaction('rw', ...)` calls in `restoreService.ts` and `1` `db.transaction('rw', ...)`. |
| **Large 9-store backups (OD-05 limits)** | **LOW** | Per-store (50k) and total (100k) caps already apply across all stores; validate counts before walking arrays. |
| **In-flight Dexie v3 restore running before Stage 4** | **LOW** | Pre-Stage-4 builds could only write `sourceDexieSchemaVersion: 2` snapshots; Stage 4 replays both `2` and `3` safely. |

### 12.2 Owner Decisions Required Before Implementation

| ID | Decision | Options | Recommended |
|---|---|---|---|
| **Q1** | Module layout & exported symbol naming | **A:** Split into `backupV3Types.ts` + `backupV3Validator.ts` while keeping `backupV2Types.ts` / `backupV2Validator.ts` untouched (except fixing the `Expense` v2 vs v3 return type). **B:** Evolve `backupV2Types.ts` / `backupV2Validator.ts` in place with explicit `v2` & `v3` exports. | **Option A** (cleanest isolation between legacy v2 and v3 contracts; minimal diff to pure v2 logic) — *please confirm A or B* |
| **Q2** | Timestamp ordering (`createdAt <= updatedAt`) | **A:** Keep parity with v2 (do NOT reject `createdAt > updatedAt` in historical records). **B:** Strictly enforce `createdAt <= updatedAt` on new Cash Pool records. | **Option A** (avoids rejecting valid historical records affected by client clock skew) |
| **Q3** | Soft-deleted funded expense with later-deleted contribution | **A:** Allow restore (matches Stage 3 `softDeleteContribution` semantics; active pool balance remains `>= 0`). **B:** Reject restore even when the funded expense is soft-deleted. | **Option A** (consistent with Stage 3 invariants; user cannot restore that expense until funds exist) |
| **Q4** | Recovery DB schema version | **A:** Keep `RECOVERY_SCHEMA_VERSION = 1` with `sourceDexieSchemaVersion: 2 \| 3` discriminated union (zero IndexedDB migration). **B:** Bump Recovery DB to `v2`. | **Option A** (zero migration risk, preserves pre-Stage-4 snapshots verbatim) |
| **Q5** | `BackupView.tsx` & `AppShell.tsx` UI copy in Stage 4 | **A:** Minimal copy/table update in Stage 4 (`"9 stores"`, `"Backup Format v3"`, legacy v2 normalization notice in preview). **B:** Defer copy updates to Stage 5. | **Option A** (prevents misleading `"7 stores"` warning immediately before destructive `REPLACE`) |
| **Q6** | `BackupValidationErrorCode` additions | **A:** Add domain-specific codes: `INVALID_CASH_POOL`, `INVALID_FUNDING_ALLOCATION`, `NEGATIVE_POOL_BALANCE`. **B:** Reuse `FINANCIAL_INVARIANT_FAILED` / `DUPLICATE_COMPOSITE_KEY`. | **Option A** (clearer user-facing diagnostics and targeted test assertions) |
| **Q7** | `ValidatedRestorePlan` version field | **A:** Include `backupSchemaVersion: 2 \| 3` (original file version) + `normalizedFromVersion: 2 \| null` + 9-store `data`/`recordCounts`. **B:** Always set `backupSchemaVersion: 3` + `sourceBackupSchemaVersion: 2 \| 3`. | **Option A** (matches existing `BackupView.tsx:599` display `v{restorePlan.backupSchemaVersion}` cleanly) |
| **Q8** | Explicit `paymentMode` presence rules | **A:** Strict: v2 MUST omit `paymentMode`; v3 MUST include `paymentMode` as own property (`null \| enum`). | **Option A** (prevents hybrid files and `undefined` canonicalization bugs) |

---

## 13. Implementation Readiness Verdict

**Verdict: `CONDITIONAL — OWNER DECISIONS REQUIRED`**

The technical design is complete, verified against the actual current source, preserves all Stage 1–3 guarantees and `coordinationCoverageAudit.test.ts` invariants, and resolves all 12 D1 runtime failures, 1 lint error, and 5 `typecheck:tests` errors cleanly. Implementation may begin immediately after the owner confirms Decisions **Q1–Q8** and grants explicit **Stage 4 Implementation Authorization**.

- **No source, test, config, schema, Firebase, or roadmap files were modified during this review.**
- **No Git commit, push, PR, or Vercel deployment was performed.**
