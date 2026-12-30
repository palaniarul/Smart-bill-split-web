# SplitCircle — Stage 3 Revision 3.1 Design Report
## Dexie v3 & Cash Pool Domain Engine

- **Date:** 2026-12-30
- **Task Type:** DESIGN-ONLY — **NO implementation is authorized by this document**
- **Baseline:** Current repository source code (`/app/applet`) + Revision 3.1 (`docs/reports/upgrades/SPLITCIRCLE_REVISION_3_FINAL_TECHNICAL_DESIGN_REVIEW.md`) + closed Stages 1, 1.1, and 2 (`stage-1-acceptance.md`, `stage-2-acceptance.md`)
- **Project Root:** `/app/applet` (no `.git` metadata — `fatal: not a git repository (or any of the parent directories): .git`)
- **Final Verdict:** **`CONDITIONAL — OWNER DECISIONS REQUIRED`** (see Section 17)

---

## 1. Executive Summary

This report defines the final, implementation-ready technical design for **Stage 3 — Dexie v3 & Cash Pool Domain Engine**, grounded directly in the current source code rather than earlier design summaries.

Stage 3 adds:
1. A purely additive **Dexie v2 → v3** migration introducing exactly two new stores — `cashPoolContributions` and `expenseFundingAllocations` (9 stores total) — with **zero nullable fields in any compound index**.
2. Required `Expense.paymentMode: ExpensePaymentMode | null` on every persisted `Expense` (explicit `null`, never `undefined` or omitted), while keeping `src/domain/expenses/moneyAndSplits.ts`, `src/domain/balances/balanceEngine.ts`, and `src/domain/settlements/settlementEngine.ts` **100% untouched**.
3. A pure domain module `src/domain/cashPool/cashPoolEngine.ts` enforcing derived-only, non-negative Cash Pool balances, exact allocation totals, dual `Friend.archivedAt === null && TripFriend.archivedAt === null` eligibility for new funding, payment-mode source consistency, and complete isolation from payer/participant/balance/settlement semantics.
4. `DexieCashPoolRepository` plus expanded Dexie `'rw'` store scopes across existing expense and trip repositories under the existing `ssb-ledger-mutation` Web Lock (`shared` mode for ordinary mutations, `exclusive` mode for Backup Restore / Recovery Replay).

**Why the verdict is `CONDITIONAL — OWNER DECISIONS REQUIRED`:** Authoritative source inspection confirmed a concrete **Stage 3 ↔ Stage 4 compatibility seam**: existing Backup v2 export (`src/data/backup/backupExporter.ts`), Backup v2 validation (`src/domain/backup/backupV2Validator.ts`), and Recovery DB v1 snapshot validation/replay (`src/domain/backup/recoveryTypes.ts`, `src/data/backup/restoreService.ts`) are hardcoded to **7 stores**, **13-key `Expense` objects** (rejecting `paymentMode` as `UNKNOWN_FIELD`), and **`sourceDexieSchemaVersion === 2`**. Persisting `Expense.paymentMode: null` in Stage 3 without an owner decision on how to handle Stage 3→4 interim Backup/Recovery tests will break those existing tests. Two smaller domain-policy confirmations (contribution correction model and duplicate `(expenseId, contributorFriendId)` `FRIEND_POOL` rows) are also documented in Section 16.

---

## 2. Current-Source Inspection Findings

All observations below were verified directly against the current source files on `2026-12-30`:

| Area | File & Lines | Verified Current Behaviour | Stage 3 Design Impact |
| --- | --- | --- | --- |
| Dexie schema | `src/data/database/schema.ts:18–146` | `CURRENT_SCHEMA_VERSION = 2`; `V1_STORES` (6 stores) and `V2_STORES` (7 stores: `trips`, `friends`, `tripFriends`, `categories`, `expenses`, `expenseParticipants`, `settlements`). `on('populate')` seeds `DEFAULT_CATEGORIES`. | Freeze `V1_STORES` and `V2_STORES` byte-for-byte; add `V3_STORES` (9 stores), bump `CURRENT_SCHEMA_VERSION = 3`, append `version: 3` to `SCHEMA_MIGRATIONS`. |
| Entity types | `src/domain/entities/types.ts:16–150` | `SplitMethod = 'EQUAL' \| 'CUSTOM'`, `PaymentMethod = 'UPI' \| 'CASH' \| 'BANK_TRANSFER' \| 'CARD' \| 'OTHER'` (used only by `Settlement`), `MIN_AMOUNT_MINOR = 1`, `MAX_AMOUNT_MINOR = 99_999_999_999`, `SUPPORTED_CURRENCY_EXPONENTS = [0, 2, 3, 4]`. `Expense` has 13 fields (no `paymentMode`). | Add `ExpensePaymentMode`, `FundingSourceType`, `CashPoolContribution`, `ExpenseFundingAllocation`, and **required** `Expense.paymentMode: ExpensePaymentMode \| null`. Do **not** alter `Settlement.paymentMethod`. |
| Protected split engine | `src/domain/expenses/moneyAndSplits.ts:1–517` | Defines `ExpenseInput`, `validateExpenseInput`, `computeEqualSplitShares`, `validateCustomSplitShares`, `parseAmountToMinor`, `formatMinorToInputString`, `formatMinorAmount`, `compareFriendIds`. | **100% untouched.** Pass `paymentMode` & `fundingAllocations` via companion `ExpenseFundingOptions` in `interfaces.ts`. |
| Protected balance engine | `src/domain/balances/balanceEngine.ts:129–440` | `calculateTripBalances` computes `netBalanceMinor = totalPaidMinor - totalShareMinor + settlementsSentMinor - settlementsReceivedMinor` using active (`deletedAt === null`) expenses and settlements with `assertSafeIntegerResult`. | **100% untouched.** Cash Pool never mutates or feeds `calculateTripBalances`. |
| Protected settlement engine | `src/domain/settlements/settlementEngine.ts:72–316` | `validateSettlementInput`, `findDuplicateSettlements`, `suggestMinimumTransfers`, `buildUpiPaymentLink`, `buildPaymentReminderText`. | **100% untouched.** |
| Archived-friend gap | `src/data/repositories/dexieRepositories.ts:540–560, 653–669, 796–840` | `DexieExpenseRepository.create`, `update`, and `saveAtomic` check **only** `friend.archivedAt === null`. **`link.archivedAt === null` is NOT checked today.** `DexieFriendRepository` has no `removeFromTrip` method. | Stage 3 **must** check **both** `friend.archivedAt === null` AND `link.archivedAt === null` for all new Cash Pool contributions, `FRIEND_POOL` allocations, and identified `PERSONAL` allocations. |
| Trip currency lock | `src/data/repositories/dexieRepositories.ts:121–180` | `hasLedgerHistory` and `trip.update` check only `db.expenses` and `db.settlements` (including soft-deleted rows). | Expand both to include `db.cashPoolContributions` (active **and** soft-deleted) and add `this.db.cashPoolContributions` to `trip.update`'s `'rw'` store scope. |
| Expense lifecycle | `src/data/repositories/dexieRepositories.ts:516–908` | `create`, `update`, `saveAtomic` run in 6-store `'rw'` tx (`trips, friends, tripFriends, categories, expenses, expenseParticipants`). `softDelete` and `restore` run in 1-store `'rw'` tx (`expenses`). All 5 wrapped in `runCoordinatedMutation`. | Expand store scopes to include `cashPoolContributions` and `expenseFundingAllocations` (and `trips, friends, tripFriends` on `restore`) so funding checks and mutations serialize cleanly. |
| Web Lock coordinator | `src/data/coordination/ledgerCoordinator.ts:160–253` | Single canonical coordinator using `ssb-ledger-mutation`. `runCoordinatedMutation` acquires **`mode: 'shared'`**; `runExclusiveLedgerOperation` acquires **`mode: 'exclusive', ifAvailable: true`**. Fails closed if `navigator.locks` missing, metadata missing/corrupt, active restore barrier engaged, or stale mounted generation. | **Critical:** `shared` Web Lock blocks ordinary writes during Restore/Replay, **not** two concurrent ordinary writes against each other. Mutual exclusion between concurrent funding mutations relies on **overlapping Dexie `'rw'` store scopes**. |
| Canonical JSON | `src/domain/backup/canonicalJson.ts:79–81` | Throws `CanonicalJsonError('Undefined values are not permitted in canonical JSON.')` on any `undefined` value. | Every persisted `Expense` MUST have own property `paymentMode` equal to `'CASH' \| 'UPI' \| 'CREDIT_CARD' \| null` (never `undefined` or omitted). |
| Backup v2 types/validator | `src/domain/backup/backupV2Types.ts:24–61`, `src/domain/backup/backupV2Validator.ts:84, 115–129, 179–201, 537` | Hardcoded `BACKUP_SCHEMA_VERSION = 2`, 7-store `BACKUP_STORE_NAMES`, exact 13-key `EXPENSE_KEYS`. `checkExactKeys` rejects any unknown field with `UNKNOWN_FIELD`. | **Stage 3→4 seam:** Do not modify in Stage 3 (unless owner explicitly approves a shim). Existing v2 validator rejects `Expense.paymentMode`. |
| Backup v2 exporter | `src/data/backup/backupExporter.ts:53–137` | Reads 7 stores in `'r'` tx and exports raw `expenses` rows directly into `BackupEnvelopeV2`. | **Stage 3→4 seam:** Raw v3 `Expense` rows (14 keys) would fail v2 validation until Stage 4 ships Backup v3. |
| Recovery DB v1 | `src/data/database/recoverySchema.ts:32–154`, `src/domain/backup/recoveryTypes.ts:72–84, 363–392` | DB `smart-split-bills-recovery-db`, version `1`, stores `meta` & `snapshots`. `RecoverySnapshotV1` strictly requires `sourceDexieSchemaVersion === 2` and exact 7-store `recordCounts`/`data`. | Recovery DB v1 schema stays unchanged; Stage 4 will branch `RecoverySnapshotV1` on `sourceDexieSchemaVersion: 2 \| 3`. |
| Restore service | `src/data/backup/restoreService.ts:140–230, 585` | Captures/replaces 7 stores in one `'rw'` tx (`1` production `'rw'` tx + `3` recovery `'rw'` txs); creates snapshots with `sourceDexieSchemaVersion: 2`; validates restored DB with `validateBackupV2Object`. | **Stage 3→4 seam:** Untouched in Stage 3; updated to 9-store replace & dual 7/9-store replay in Stage 4. |
| Health snapshot | `src/data/repositories/interfaces.ts:128–136`, `src/data/repositories/dexieRepositories.ts:1201–1225`, `src/features/backup/BackupView.tsx:32–40, 184, 638` | `DatabaseTableCounts` has 7 fields. `BackupView` only indexes `currentCounts` / `envelope.recordCounts` by `BACKUP_STORE_NAMES` (7 keys). | Adding `cashPoolContributions` & `expenseFundingAllocations` to `DatabaseTableCounts` is backward-compatible with `BackupView.tsx` without editing it. |
| Static mutation audit | `tests/unit/coordinationCoverageAudit.test.ts:39–73, 226–305` | Asserts exact 18 coordinated ops, `ordinaryRwCount === 18`, 7-store regex, `CURRENT_SCHEMA_VERSION === 2`, and `restoreService.ts` tx counts (`4`, of which `1` is `db.transaction('rw')`). | Must be updated in Stage 3 to 22 ops, `ordinaryRwCount === 22`, 9-store regex, `CURRENT_SCHEMA_VERSION === 3`, plus store-scope assertions. |
| `Expense` test fixtures | `tests/` grep for `splitMethod:` | **46** occurrences across **14** test files (`12` additional occurrences in `src/`). *(Earlier Rev 3 cited 44.)* | Making `Expense.paymentMode` required requires updating those 14 test files (plus `src/` fixture/mapper sites). |
| Failing migration test | `tests/integration/database.test.ts:223–261` | Uses a mock `failingV3` test DB against v2. | Update test to use a mock `failingV4` test DB once `CURRENT_SCHEMA_VERSION = 3`. |
| Firebase & cloud boundary | `src/data/firebase/firebaseApp.ts`, `src/data/cloud/cloudMappers.ts:20–384`, `src/data/cloud/cloudSyncSchema.ts:13–36`, `firestore.rules:1–80` | `cloudMappers.ts` constructs explicit DTOs (`CloudExpensePayload` has no `paymentMode`; `LocalTripBundle` has only 7 stores). `cloudSyncSchema.ts` uses separate `smart-split-bills-cloud-sync-db` v1. `firestore.rules` is default-deny with strict key allowlists. | **100% untouched.** Cash Pool data cannot leak into Firestore or shared trip views. |
| Git metadata | `/app/applet` | `fatal: not a git repository (or any of the parent directories): .git`. | Stage 3 reports must document inability to run `git status`/`git diff`. |

> **Important `src/` inspection catch on `splitMethod:`:** `src/data/cloud/cloudMappers.ts:321–335` (`reconstructSharedLedger`) constructs `Expense` literals from `CloudExpensePayload`! Because `Expense.paymentMode` will be **required** (`ExpensePaymentMode | null`) in `src/domain/entities/types.ts`, **TypeScript compilation (`tsc --noEmit`) will fail on `src/data/cloud/cloudMappers.ts:321` unless either:**
> - **Sub-decision D4 (REQUIRED before Stage 3 implementation):**
>   1. *(Recommended if cloud files are strictly frozen)* Keep `cloudMappers.ts` byte-for-byte untouched by typing `reconstructSharedLedger`'s output expenses with `Omit<Expense, 'paymentMode'>` (wait — that also changes `cloudMappers.ts`!), OR use a narrow module-level compatibility type in `src/domain/entities/types.ts`? No — `Expense` itself must have required `paymentMode: ExpensePaymentMode | null`.
>   2. *(Cleanest minimal fix — requires explicit owner authorization to touch 1 line in `cloudMappers.ts`)* Add `paymentMode: null,` inside the local-memory `Expense` reconstruction at `src/data/cloud/cloudMappers.ts:334` — **zero** change to Firestore payloads, DTOs, queries, security rules, or network behaviour!
>   This is a genuine source-verified compiler conflict that **must** be explicitly authorized before implementation begins.

---

## 3. Final Dexie v3 Schema

Keep `V1_STORES` and `V2_STORES` frozen byte-for-byte in `src/data/database/schema.ts` for historical migration replay. Define `V3_STORES` containing all 7 `V2_STORES` entries unchanged plus exactly 2 new stores (9 stores total):

```ts
export const CURRENT_SCHEMA_VERSION = 3;

export const V3_STORES = {
  ...V2_STORES,
  cashPoolContributions:
    'id, tripId, friendId, contributionDate, [tripId+friendId], [tripId+contributionDate]',
  expenseFundingAllocations:
    'id, expenseId, tripId, sourceType, [tripId+sourceType], [expenseId+sourceType]',
} as const;
```

### Complete 9-Store Inventory
1. `trips` (unchanged from v2)
2. `friends` (unchanged from v2)
3. `tripFriends` (unchanged from v2)
4. `categories` (unchanged from v2)
5. `expenses` (unchanged indexes from v2; persisted objects now require own property `paymentMode: ExpensePaymentMode | null`)
6. `expenseParticipants` (unchanged from v2)
7. `settlements` (unchanged from v2)
8. `cashPoolContributions` *(new)*
9. `expenseFundingAllocations` *(new)*

### Index Nullability Audit (W3C IndexedDB Key Rules)
Under IndexedDB (§2.6 *Keys*), `null`, `undefined`, and booleans are **invalid keys**; records containing `null` in any indexed key path or compound-index tuple component are silently excluded from index queries.

| Store | Index | Indexed Fields Nullable? | Purpose |
| --- | --- | --- | --- |
| `cashPoolContributions` | `id` | Never (PK) | Direct get, update, soft-delete, restore |
| `cashPoolContributions` | `tripId` | Never | Trip-scoped reads (incl. soft-deleted for currency lock) |
| `cashPoolContributions` | `friendId` | Never | Cross-trip contributor history / audit |
| `cashPoolContributions` | `contributionDate` | Never | Date-range inspection |
| `cashPoolContributions` | `[tripId+friendId]` | Never | Single-friend contribution reads within a trip |
| `cashPoolContributions` | `[tripId+contributionDate]` | Never | Chronological trip queries without indexing `deletedAt` |
| `expenseFundingAllocations` | `id` | Never (PK) | Direct lookup |
| `expenseFundingAllocations` | `expenseId` | Never | Load / replace / validate all allocations for an expense |
| `expenseFundingAllocations` | `tripId` | Never | Trip-scoped reads for Cash Pool dashboard & reports |
| `expenseFundingAllocations` | `sourceType` | Never | Filter `'FRIEND_POOL'` vs `'PERSONAL'` |
| `expenseFundingAllocations` | `[tripId+sourceType]` | Never | Fast query of `[tripId, 'FRIEND_POOL']` for pool spend derivation |
| `expenseFundingAllocations` | `[expenseId+sourceType]` | Never | Fast per-expense check for pool funding |

**Explicitly excluded indexes:**
- No `deletedAt` index or compound index containing `deletedAt` on `cashPoolContributions`.
- No `contributorFriendId` index or compound index containing `contributorFriendId` on `expenseFundingAllocations` (because `contributorFriendId` is nullable on `PERSONAL` rows).
- No `paymentMethod` or `paymentMode` index (both nullable).

---

## 4. Exact Dexie `v2 → v3` Migration Design

```ts
// Append to SCHEMA_MIGRATIONS in src/data/database/schema.ts:
{
  version: 3,
  description:
    'Stage 3 Cash Pool & payment modes: add cashPoolContributions and expenseFundingAllocations stores (no nullable compound indexes), and explicitly default Expense.paymentMode to null on existing records.',
},

// Inside SmartSplitBillsDB constructor (after version(2)):
this.version(3)
  .stores(V3_STORES)
  .upgrade(async (tx) => {
    await tx
      .table('expenses')
      .toCollection()
      .modify((expense: Record<string, unknown>) => {
        if (expense.paymentMode === undefined) {
          expense.paymentMode = null;
        }
      });
  });
```

### Migration Properties
- **Additive & lossless:** Creates 2 empty object stores and writes explicit `paymentMode = null` on every existing `Expense` where `expense.paymentMode === undefined`. Zero existing fields, IDs, timestamps, soft-delete flags, legacy `Friend.tripId`, `ExpenseParticipant` shares, or `Settlement` rows are dropped or altered.
- **v1 → v3 chained upgrades:** Dexie replays `version(1)` → `version(2)` (backfilling `tripFriends`, `description`, `currencyExponent`) → `version(3)` (creating 2 stores, defaulting `paymentMode: null`) automatically inside the browser's single IndexedDB `versionchange` transaction.
- **Idempotency:** Checking `if (expense.paymentMode === undefined)` preserves any already-assigned non-`undefined` value (`null`, `'CASH'`, `'UPI'`, `'CREDIT_CARD'`).
- **Explicit `null` guarantee:** Avoids `canonicalJson.ts:79–81` crashes on `undefined` and guarantees own property `paymentMode` exists on every migrated record.
- **Migration failure & rollback:** Because IndexedDB executes schema creation and `.upgrade(tx)` inside a single atomic `versionchange` transaction, any thrown error aborts the entire upgrade cleanly, leaving the database at `verno = 2` with all v2 records intact.
- **No downgrade path:** Per IndexedDB specification, a v2 app bundle **cannot** open a v3 database (`VersionError`). Development rollback requires deleting test IndexedDB; production rollback after v3 release must use v3.x forward-fix or UI kill-switch, never reverting traffic to a v2 bundle.

### Table Counts & Health Snapshot
- Update `DatabaseTableCounts` in `src/data/repositories/interfaces.ts` to add `cashPoolContributions: number` and `expenseFundingAllocations: number`.
- Update `DexieDatabaseHealthRepository.getHealthSnapshot` in `src/data/repositories/dexieRepositories.ts` to count all 9 stores and return `this.db.verno || CURRENT_SCHEMA_VERSION`.

---

## 5. Domain Entity Definitions

### 5.1 Additions to `src/domain/entities/types.ts`

```ts
export type ExpensePaymentMode = 'CASH' | 'UPI' | 'CREDIT_CARD';
export type FundingSourceType = 'FRIEND_POOL' | 'PERSONAL';

export interface CashPoolContribution {
  readonly id: EntityId;
  readonly tripId: EntityId;
  readonly friendId: EntityId;
  readonly amountMinor: number; // Safe integer: MIN_AMOUNT_MINOR..MAX_AMOUNT_MINOR
  readonly currencyCode: CurrencyCode; // Must match trip.currencyCode
  readonly contributionDate: LocalDate; // YYYY-MM-DD (local Gregorian, no UTC shift)
  readonly paymentMethod: ExpensePaymentMode | null; // HOW money entered pool (distinct from expense paymentMode)
  readonly notes: string | null; // Max MAX_EXPENSE_NOTES_LENGTH (500) chars
  readonly createdAt: IsoUtcTimestamp;
  readonly updatedAt: IsoUtcTimestamp;
  readonly deletedAt: IsoUtcTimestamp | null; // Soft delete
}

export interface ExpenseFundingAllocation {
  readonly id: EntityId;
  readonly expenseId: EntityId;
  readonly tripId: EntityId; // Denormalized; validated === expense.tripId
  readonly sourceType: FundingSourceType;
  readonly contributorFriendId: EntityId | null; // Non-null required for FRIEND_POOL; nullable for PERSONAL
  readonly amountMinor: number; // Safe integer: MIN_AMOUNT_MINOR..MAX_AMOUNT_MINOR
  readonly paymentMode: ExpensePaymentMode | null; // HOW this slice of the expense was paid
  readonly createdAt: IsoUtcTimestamp;
  readonly updatedAt: IsoUtcTimestamp;
}
```

And on existing `Expense`:
```ts
export interface Expense {
  readonly id: EntityId;
  readonly tripId: EntityId;
  readonly description: string;
  readonly totalAmountMinor: number;
  readonly currencyCode: CurrencyCode;
  readonly payerFriendId: EntityId;
  readonly expenseDate: LocalDate;
  readonly splitMethod: SplitMethod;
  readonly categoryId: EntityId | null;
  readonly notes: string | null;
  readonly paymentMode: ExpensePaymentMode | null; // REQUIRED own property (Stage 3)
  readonly createdAt: IsoUtcTimestamp;
  readonly updatedAt: IsoUtcTimestamp;
  readonly deletedAt: IsoUtcTimestamp | null;
}
```

### 5.2 Companion Repository Contracts (`src/data/repositories/interfaces.ts`)
To keep `src/domain/expenses/moneyAndSplits.ts` **100% untouched**, do **not** add `paymentMode` or `fundingAllocations` to `ExpenseInput`. Introduce companion types in `src/data/repositories/interfaces.ts` (referencing domain input types from `src/domain/cashPool/cashPoolEngine.ts`):

```ts
export interface ExpenseFundingAllocationInput {
  readonly sourceType: FundingSourceType;
  readonly contributorFriendId: EntityId | null;
  readonly amountMinor: number;
  readonly paymentMode: ExpensePaymentMode | null;
}

export interface ExpenseFundingOptions {
  /** Omitted defaults to explicit null on create; on update, omitted preserves or explicitly sets null (see rule below). */
  readonly paymentMode?: ExpensePaymentMode | null;
  readonly fundingAllocations?: readonly ExpenseFundingAllocationInput[];
}

export interface CashPoolContributionInput {
  readonly tripId: EntityId;
  readonly friendId: EntityId;
  readonly amountMinor: number;
  readonly currencyCode: CurrencyCode;
  readonly contributionDate: LocalDate;
  readonly paymentMethod: ExpensePaymentMode | null;
  readonly notes?: string | null;
}

export interface CashPoolContributionUpdateInput {
  readonly amountMinor: number;
  readonly contributionDate: LocalDate;
  readonly paymentMethod: ExpensePaymentMode | null;
  readonly notes?: string | null;
}
```

`ExpenseRepository` method signatures (backward-compatible with all existing callers):
- `create(input: ExpenseInput, fundingOptions?: ExpenseFundingOptions): Promise<ExpenseWithParticipants>`
- `update(expenseId: EntityId, input: ExpenseInput, fundingOptions?: ExpenseFundingOptions): Promise<ExpenseWithParticipants>`
- `saveAtomic(record: ExpenseWithParticipants, fundingAllocations?: readonly ExpenseFundingAllocationInput[]): Promise<void>`
- Additional read helpers (or via `CashPoolRepository`): `getFundingAllocations(expenseId: EntityId)`, `listFundingAllocationsByTrip(tripId: EntityId)`.

**Omitted `fundingOptions` semantics on `update` (explicit contract to prevent silent data loss):**
- `update(id, input)` (i.e., `fundingOptions === undefined`): **preserves** the existing `expense.paymentMode` and existing `expenseFundingAllocations` rows *unless* `totalAmountMinor` changed while allocations exist, in which case validation rejects with `RepositoryValidationError` requiring explicit replacement allocations matching the new total.
- `update(id, input, { paymentMode, fundingAllocations: [] })`: clears all allocations and saves `paymentMode ?? null` (ordinary expense).
- `update(id, input, { paymentMode: null, fundingAllocations: [...] })`: atomically replaces allocations and sets `expense.paymentMode = null`.

### 5.3 New `CashPoolRepository` Contract
```ts
export interface CashPoolRepository {
  getContributionById(id: EntityId): Promise<CashPoolContribution | undefined>;
  listContributionsByTrip(tripId: EntityId, includeDeleted?: boolean): Promise<readonly CashPoolContribution[]>;
  listContributionsByTripAndFriend(
    tripId: EntityId,
    friendId: EntityId,
    includeDeleted?: boolean,
  ): Promise<readonly CashPoolContribution[]>;
  listAllocationsByExpense(expenseId: EntityId): Promise<readonly ExpenseFundingAllocation[]>;
  listAllocationsByTrip(tripId: EntityId): Promise<readonly ExpenseFundingAllocation[]>;
  createContribution(input: CashPoolContributionInput, idempotencyId?: EntityId): Promise<CashPoolContribution>;
  updateContribution(id: EntityId, input: CashPoolContributionUpdateInput): Promise<CashPoolContribution>;
  softDeleteContribution(id: EntityId): Promise<CashPoolContribution>;
  restoreContribution(id: EntityId): Promise<CashPoolContribution>;
}
```

---

## 6. Cash Pool Accounting Rules

### 6.1 Four Strictly Separate Concepts
Never conflate these concepts in types, storage, validation, or balance calculation:

| Concept | Field / Store | Meaning | Affects `balanceEngine` / `settlementEngine`? |
| --- | --- | --- | --- |
| **Expense payer** | `Expense.payerFriendId` | Who paid the vendor on record for trip splitting | **YES** (`+totalPaidMinor`) |
| **Expense participants** | `ExpenseParticipant[]` | Who shares the cost and how much each owes | **YES** (`-totalShareMinor`) |
| **Payment method / mode** | `Expense.paymentMode` (ordinary), `ExpenseFundingAllocation.paymentMode` (allocated), `CashPoolContribution.paymentMethod` (pool deposit), `Settlement.paymentMethod` (settlement) | Instrument used for that specific real-world payment event | **NO** |
| **Cash Pool funding source** | `ExpenseFundingAllocation` (`sourceType`, `contributorFriendId`, `amountMinor`) | Which friend's pre-contributed Cash Pool balance (or personal pocket money) funded that slice of the expense | **NO** |

### 6.2 Derived Balance Formula (Zero Mutable Cached Balances)
For any `(tripId, friendId)` pair, all Cash Pool figures are derived purely by `src/domain/cashPool/cashPoolEngine.ts` from persisted records:

- **`totalContributedMinor`** = `Σ c.amountMinor` over `c ∈ cashPoolContributions` where `c.tripId === tripId && c.friendId === friendId && c.deletedAt === null && c.currencyCode === trip.currencyCode`.
- **`totalAllocatedMinor`** = `Σ a.amountMinor` over `a ∈ expenseFundingAllocations` where `a.tripId === tripId && a.sourceType === 'FRIEND_POOL' && a.contributorFriendId === friendId` and the parent expense `e` satisfies `e !== undefined && e.tripId === tripId && e.deletedAt === null && e.currencyCode === trip.currencyCode`.
- **`availableMinor`** = `totalContributedMinor - totalAllocatedMinor` (computed with `assertSafeIntegerResult`).

No `balanceMinor` or `remainingMinor` column exists in Dexie.

### 6.3 `PERSONAL` vs. `FRIEND_POOL` Allocation Rules

| Rule | `sourceType: 'PERSONAL'` | `sourceType: 'FRIEND_POOL'` |
| --- | --- | --- |
| `contributorFriendId` | `null` (unspecified) **or** valid trip friend ID | **Required non-null** valid trip friend ID |
| Archived eligibility on **new** allocation | If non-null: requires **both** `Friend.archivedAt === null` **and** `TripFriend.archivedAt === null`. If `null`: allowed. | Requires **both** `Friend.archivedAt === null` **and** `TripFriend.archivedAt === null`. |
| Duplicate contributor within same expense | Allowed (e.g., two `PERSONAL` rows with different `paymentMode`s). | **Rejected** (at most one `FRIEND_POOL` row per `(expenseId, contributorFriendId)` — pending Owner Decision D3 in Section 16). |
| Pool balance check | None (never deducts from pool) | `amountMinor <= availableMinor` (derived after excluding current expense's previous allocations on edit). |
| `amountMinor` | Safe integer `MIN_AMOUNT_MINOR..MAX_AMOUNT_MINOR` | Safe integer `MIN_AMOUNT_MINOR..MAX_AMOUNT_MINOR` |
| `paymentMode` | `'CASH' \| 'UPI' \| 'CREDIT_CARD' \| null` | `'CASH' \| 'UPI' \| 'CREDIT_CARD' \| null` |

### 6.4 Payment-Mode Source-of-Truth Rule
- **Ordinary expense (`allocations.length === 0`):** Uses `Expense.paymentMode` (`'CASH' | 'UPI' | 'CREDIT_CARD' | null`). Stores **zero** rows in `expenseFundingAllocations`.
- **Allocated expense (`allocations.length >= 1`):** `Expense.paymentMode` **MUST** be `null`. Every allocation carries its own `paymentMode`. Submitting `allocations.length >= 1 && expense.paymentMode !== null` is **rejected** with a validation error so contradictory payment modes cannot be persisted.
- **`CashPoolContribution.paymentMethod`:** Tracks how money entered the pool; strictly excluded from expense payment-mode totals/reports.

### 6.5 Contribution Correction / Reversal Model
Per Revision 3.1:
- **Edit (`updateContribution`):** Cannot change `tripId` or `friendId`; cannot edit a soft-deleted contribution (restore first). Notes, `contributionDate`, `paymentMethod`, and `amountMinor` may be edited. If `amountMinor` decreases, recompute `availableMinor` inside the `'rw'` transaction and **reject** if `newAvailableMinor < 0`.
- **Soft-delete (`softDeleteContribution`):** Sets `deletedAt` only (idempotent if already deleted). Recomputes `availableMinor` excluding this contribution inside the `'rw'` transaction and **rejects** if `newAvailableMinor < 0`.
- **Restore (`restoreContribution`):** Clears `deletedAt` (idempotent if active) after verifying trip and friend exist. Increasing contributions never violates non-negativity.
- **No separate reversal-entry store:** Because `V3_STORES` adds strictly two stores and soft-delete preserves full audit history (`deletedAt !== null`), reversals are modeled via soft-delete + optional replacement contribution rather than a third store (see Owner Decision D2 in Section 16 for confirmation).

---

## 7. Financial Invariants

| # | Invariant | Enforcement Layer |
| --- | --- | --- |
| I-1 | **Integer minor units & safe integer math:** All monetary values and intermediate sums satisfy `Number.isSafeInteger` (`MIN_AMOUNT_MINOR..MAX_AMOUNT_MINOR` per row). | `cashPoolEngine.ts` (`isValidMinorAmount`, `assertSafeIntegerResult`), repository validation |
| I-2 | **Derived balance only:** `availableMinor` is computed strictly from active contributions minus `FRIEND_POOL` allocations attached to active expenses. Zero cached balances. | Schema design + `cashPoolEngine.ts` |
| I-3 | **Non-negative pool balance:** For every `(tripId, friendId)`, `availableMinor >= 0` after every committed mutation. | Checked inside Dexie `'rw'` tx on `expense.create`, `expense.update`, `expense.restore`, `expense.saveAtomic`, `cashPool.updateContribution`, `cashPool.softDeleteContribution` |
| I-4 | **Exact allocation total:** When `allocations.length >= 1`, `Σ allocation.amountMinor === expense.totalAmountMinor` exactly. | `cashPoolEngine.ts` + repository validation |
| I-5 | **Zero-allocation ordinary expenses:** When no Cash Pool / split funding is used, `0` rows exist in `expenseFundingAllocations`. | `DexieExpenseRepository` |
| I-6 | **Payment-mode non-contradiction:** When `allocations.length >= 1`, `Expense.paymentMode === null`. | `cashPoolEngine.ts` + repository validation |
| I-7 | **Referential integrity (no orphans):** Every contribution references an existing `Trip` and `Friend` linked via `tripFriends`; every allocation references an existing `Expense` with matching `tripId`; every `FRIEND_POOL` row references a non-null `Friend` linked to `tripId`. | Repository `'rw'` tx checks |
| I-8 | **No partial writes:** Expense + participants + allocations are written in one atomic Dexie `'rw'` transaction. Any validation error rolls back all writes. | Dexie `'rw'` transaction atomicity |
| I-9 | **Deterministic derivation:** Sorting uses `compareFriendIds` / UTF-16 code-unit ordering (`(contributionDate desc, createdAt desc, id asc)` for contributions; `(id asc)` or `(sourceType, contributorFriendId, id)` for allocations). Zero locale-dependent tie-breaks. | `cashPoolEngine.ts` & repository queries |
| I-10 | **Zero impact on existing ledger math:** `calculateTripBalances`, `suggestMinimumTransfers`, `computeEqualSplitShares`, and `validateCustomSplitShares` produce byte-identical outputs regardless of Cash Pool data. | Unmodified protected modules |

### Worked Examples & Edge Cases
1. **Multiple contributions:** Vijay contributes ₹5,000 (`500000`), Pradeep ₹10,000 (`1000000`), Mani S ₹4,000 (`400000`) → Total pool ₹19,000 (`1900000`), individually tracked (`Vijay: 500000`, `Pradeep: 1000000`, `Mani S: 400000`).
2. **Multi-contributor single expense:** "Goa Lunch" ₹1,200 (`120000`), split equally across 4 friends (`30000` each), payer = Vijay, funded by `FRIEND_POOL(Vijay, 70000, CASH)` + `FRIEND_POOL(Pradeep, 50000, UPI)`:
   - One `Expense` row with `totalAmountMinor: 120000`, `payerFriendId: vijay`, `paymentMode: null`.
   - Four `ExpenseParticipant` rows of `30000` each (unchanged).
   - Two `ExpenseFundingAllocation` rows summing to `120000`.
   - Pool balances: `Vijay = 430000`, `Pradeep = 950000`, `Mani S = 400000`.
   - Friend split balances (`balanceEngine`): unchanged (`Vijay +90000`, others `-30000`).
3. **Mixed pool + personal funding:** Same expense funded `FRIEND_POOL(Vijay, 70000)` + `FRIEND_POOL(Pradeep, 30000)` + `PERSONAL(null, 20000, CASH)` → sum = `120000`; `PERSONAL` row deducts `0` from any Cash Pool balance.
4. **Insufficient balance:** Vijay has `70000` available; request allocates `80000` → rejected with `RepositoryValidationError` mentioning available (`₹700.00`) vs requested (`₹800.00`). Zero DB writes.
5. **Exact exhaustion boundary:** Vijay has `70000` available; allocating `70000` succeeds, leaving `availableMinor === 0` (allowed). Allocating `1` more minor unit fails (`-1 < 0`).
6. **Concurrent overspend (two tabs):** Vijay has `70000`; Tab A allocates `50000` and Tab B allocates `40000` simultaneously. Both hold `shared` Web Lock `ssb-ledger-mutation`, and both enter Dexie `'rw'` tx spanning `[..., expenses, cashPoolContributions, expenseFundingAllocations]`. Browser serializes the two `'rw'` transactions; the first commits (leaving `20000`), the second re-reads `availableMinor = 20000 < 40000` and aborts cleanly.
7. **Contribution soft-delete blocked:** Vijay contributed `500000` and spent `70000` on active expense E1. Soft-deleting Vijay's only contribution would yield `0 - 70000 = -70000 < 0` → rejected. Soft-deleting E1 first releases `70000`, allowing the contribution soft-delete.
8. **Restore expense revalidation:** Expense E1 (funded `70000` from Vijay) is soft-deleted (releasing `70000`). Vijay's contribution is then reduced to `50000`. Restoring E1 recomputes `50000 - 70000 = -20000 < 0` → rejected cleanly; E1 remains soft-deleted.
9. **Archived friend / archived trip-friend link:** Friend A has `Friend.archivedAt !== null` (or `TripFriend.archivedAt !== null`) with historical contribution `100000` and historical expense E1 allocation `40000`:
   - Reading history shows both intact with archived status.
   - Editing E1 description/notes while keeping Friend A's historical allocation `40000` is **allowed** (`availableMinor = 60000 >= 0`).
   - Creating a new contribution for Friend A or adding Friend A as a new `FRIEND_POOL` or identified `PERSONAL` allocator is **blocked** with a clear error message indicating global archive vs trip-membership archive.
   - Adding an unspecified `PERSONAL` (`contributorFriendId: null`) allocation remains **allowed**.
10. **Soft-deleted contribution locks currency:** Trip T1 has `0` expenses, `0` settlements, and `1` soft-deleted `CashPoolContribution`. `hasLedgerHistory(T1)` returns `true`, and `trip.update` rejects changing `currencyCode` or `currencyExponent`.

---

## 8. Transaction and Concurrency Strategy

### 8.1 Web Lock + Overlapping Dexie `'rw'` Store Scopes
- `src/data/coordination/ledgerCoordinator.ts` remains the **single** coordinator using `ssb-ledger-mutation`.
- Ordinary mutations (`runCoordinatedMutation`) acquire **`mode: 'shared'`**: this blocks ordinary writes while Backup Restore / Recovery Replay holds `mode: 'exclusive', ifAvailable: true`, and fails closed when Web Locks are unavailable, recovery metadata is corrupt/missing, an active restore barrier exists, or the tab session generation is stale.
- **What prevents stale balance checks and concurrent overspending between two tabs/calls:** **All balance reads, validation checks, and writes execute strictly inside a single Dexie `'rw'` transaction** whose store scope overlaps every other Cash Pool / expense writer (`[expenses, cashPoolContributions, expenseFundingAllocations]`). Under the IndexedDB spec, overlapping `'rw'` transactions execute strictly serially — never concurrently — and never rely on pre-transaction balance reads.

### 8.2 Complete Coordinated Operation Matrix (`18` Existing + `4` New = `22` Ordinary + `2` Exclusive)

| # | Operation Name | Coordinator Mode | Dexie `'rw'` Store Scope (v3) | Change from v2 |
| --- | --- | --- | --- | --- |
| 1 | `trip.create` | `shared` | `[trips]` | Unchanged |
| 2 | `trip.update` | `shared` | `[trips, expenses, settlements, cashPoolContributions]` | Expanded (currency lock) |
| 3–8 | `friend.*` (6 ops) | `shared` | Unchanged (`friends` / `trips, friends, tripFriends`) | Unchanged |
| 9 | `expense.create` | `shared` | `[trips, friends, tripFriends, categories, expenses, expenseParticipants, cashPoolContributions, expenseFundingAllocations]` | Expanded |
| 10 | `expense.update` | `shared` | `[trips, friends, tripFriends, categories, expenses, expenseParticipants, cashPoolContributions, expenseFundingAllocations]` | Expanded |
| 11 | `expense.softDelete` | `shared` | `[expenses, cashPoolContributions, expenseFundingAllocations]` | Expanded |
| 12 | `expense.restore` | `shared` | `[trips, friends, tripFriends, expenses, cashPoolContributions, expenseFundingAllocations]` | Expanded |
| 13 | `expense.saveAtomic` | `shared` | `[trips, friends, tripFriends, categories, expenses, expenseParticipants, cashPoolContributions, expenseFundingAllocations]` | Expanded |
| 14–17 | `settlement.*` (4 ops) | `shared` | Unchanged | Unchanged |
| 18 | `database.ensureSeedCategories` | `shared` | `[categories]` | Unchanged |
| 19 | `cashPool.createContribution` | `shared` | `[trips, friends, tripFriends, cashPoolContributions]` | **New** |
| 20 | `cashPool.updateContribution` | `shared` | `[trips, friends, tripFriends, expenses, cashPoolContributions, expenseFundingAllocations]` | **New** |
| 21 | `cashPool.softDeleteContribution` | `shared` | `[expenses, cashPoolContributions, expenseFundingAllocations]` | **New** |
| 22 | `cashPool.restoreContribution` | `shared` | `[trips, friends, cashPoolContributions]` | **New** |
| E1 | `backup.fullReplacementRestore` | `exclusive` (`ifAvailable: true`) | All 9 stores *(Stage 4)* | Deferred to Stage 4 |
| E2 | `backup.recoveryReplay` | `exclusive` (`ifAvailable: true`) | All 9 stores *(Stage 4)* | Deferred to Stage 4 |

### 8.3 Duplicate Operation Protection, Rollback & Retry
- **Idempotency keys:** `createContribution(input, idempotencyId?)` mirrors `DexieSettlementRepository.create` — if `idempotencyId` already exists in `cashPoolContributions`, returns the existing record without duplicating. `softDeleteContribution`, `restoreContribution`, `expense.softDelete`, and `expense.restore` are naturally idempotent.
- **No blind retry:** Validation failures (`RepositoryValidationError`), active-restore barriers (`RestoreRecoveryRequiredError`), stale sessions (`StaleTabSessionError`), and missing Web Locks (`WebLocksUnavailableError`) fail immediately with zero writes and never retry silently.
- **Lock busy:** `RestoreLockBusyError` surfaces cleanly so callers can ask the user to wait or retry manually.
- **Transaction rollback:** Throwing any error inside the Dexie `'rw'` callback automatically aborts the entire transaction (all 8/6/3 stores roll back atomically).

---

## 9. Expense Lifecycle Handling

| Flow | Exact Behaviour |
| --- | --- |
| **Create (`expense.create`)** | Inside 8-store `'rw'` tx: validate trip active, friend eligibility (requiring **both** `friend.archivedAt === null` and `link.archivedAt === null` for new `FRIEND_POOL` / identified `PERSONAL` allocations — also note existing payer/participant check stays compatible), validate `ExpenseInput` via unmodified `validateExpenseInput`, validate `fundingAllocations` & payment-mode consistency via `cashPoolEngine`, check `availableMinor >= 0` for each `FRIEND_POOL` contributor. Write `expense` (explicit `paymentMode: resolved ?? null`), `participants`, and `allocations` (0 rows if ordinary) atomically. |
| **Edit (`expense.update`)** | Inside 8-store `'rw'` tx: reject if deleted or moving across trips. Load existing allocations. If `fundingOptions === undefined`, preserve existing `paymentMode` and allocations (reject if `totalAmountMinor` changed while allocations exist). If `fundingOptions` provided: exclude existing allocations for `expenseId` when computing `availableMinor`, allow keeping historical archived friend allocations while blocking *newly added* archived friends, validate payment-mode rule, delete old allocations for `expenseId`, insert new allocations (if any), and put updated `expense` + replaced `participants` atomically. |
| **Soft-Delete (`expense.softDelete`)** | Inside 3-store `'rw'` tx (`[expenses, cashPoolContributions, expenseFundingAllocations]`): set `Expense.deletedAt` only. Keep `expenseFundingAllocations` intact for audit and restore. Derived pool balances immediately release the funds. |
| **Restore (`expense.restore`)** | Inside 6-store `'rw'` tx: read existing expense and its stored `expenseFundingAllocations`. If active `FRIEND_POOL` allocations exist, re-read active contributions + active-expense allocations and recompute `availableMinor` **including** the restored expense's allocations. If any contributor drops below `0`, reject restore with `RepositoryValidationError` naming the contributor and deficit. Otherwise clear `Expense.deletedAt`. |
| **Atomic Import/Save (`expense.saveAtomic`)** | Inside 8-store `'rw'` tx: `record.expense.paymentMode` is strictly required (`ExpensePaymentMode \| null`). If `fundingAllocations` is omitted, load existing allocations for `record.expense.id` to enforce consistency (`existingAllocations.length > 0` requires `record.expense.paymentMode === null` and matching sum). If `fundingAllocations` is provided, validate and atomically replace them (checking pool non-negativity excluding previous rows for this `expense.id`). |

---

## 10. Backup and Recovery Compatibility Contract

**Stage 4 is a mandatory hard gate before Stage 5 (Cash Pool UI) and before any production release of Dexie v3.** Stage 3 does **not** implement Backup v3 or modify Recovery DB v1. The exact compatibility contract Stage 4 must fulfill is:

| Surface | Existing v2 / v1 Data Contract | Future v3 Data Contract (Stage 4) | Validation & Rollback |
| --- | --- | --- | --- |
| **Backup v2 files** (`backupSchemaVersion: 2`) | Exact **7** stores (`BACKUP_V2_STORE_NAMES`), exact **13-key** `EXPENSE_V2_KEYS` (rejects `paymentMode` inside a v2 file). SHA-256 verified against the **original unmodified v2 payload**. | After native v2 checksum + validation pass, normalize in memory to 9-store plan (`expense.paymentMode = null`, `cashPoolContributions = []`, `expenseFundingAllocations = []`). | Zero silent drops; UI warns Cash Pool stores restore empty. |
| **Backup v3 files** (`backupSchemaVersion: 3`) | Rejected by v2 app. | Exact **9** stores (`BACKUP_V3_STORE_NAMES`), exact **14-key** `EXPENSE_V3_KEYS` (requires own `paymentMode`, rejects `undefined` / omitted key), exact 11-key `CashPoolContribution`, exact 9-key `ExpenseFundingAllocation`. | Validates unique IDs, FKs, matching `tripId`, `currencyCode === trip.currencyCode`, exact allocation sum, `allocations.length > 0 ⇒ expense.paymentMode === null`, no duplicate `(expenseId, contributorFriendId)` `FRIEND_POOL` rows, non-negative derived pool balances, and SHA-256 integrity. |
| **Recovery DB v1** (`smart-split-bills-recovery-db`, version `1`) | Schema version remains `1` (`meta`, `snapshots`). No Recovery DB migration required. | Discriminated `RecoverySnapshotV1` union branching on `sourceDexieSchemaVersion: 2 \| 3` (exact 7 keys vs exact 9 keys). Reject version/key mismatches. | Native SHA-256 verified **before** runtime normalization. Original stored snapshot never mutated before finalization. |
| **Recovery Replay** | Genuine 7-store `sourceDexieSchemaVersion: 2` snapshots verify SHA-256, validate synthetic v2 envelope, normalize in memory to 9 stores, execute single 9-store `'rw'` replace, verify Phase 3 read-back, then atomically clear barrier & increment `restoreGeneration`. | 9-store `sourceDexieSchemaVersion: 3` snapshots replay byte-exact with full Cash Pool invariant verification in Phase 3. | Any failure retains `activeRestore: true` barrier, marks snapshot `FAILED`, never increments `restoreGeneration`, leaves `localStorage` mirror untouched. |

### Stage 3 ↔ Stage 4 Interim Conflict (Requires Owner Decision D1)
Because `backupExporter.ts` exports raw `db.expenses.toArray()` (14 keys once Dexie v3 is active), `backupV2Validator.ts` rejects unknown `paymentMode` on `Expense`, and `restoreService.ts` hardcodes 7 stores and `sourceDexieSchemaVersion: 2`, **Stage 3 alone cannot pass existing backup/restore integration tests unless explicitly dispositioned** (see Section 16, Decision D1).

---

## 11. Firebase and Cloud Isolation Boundaries

Verified strictly untouched and frozen:
- `src/data/firebase/firebaseApp.ts`, `src/data/firebase/authService.ts`, `src/data/firebase/firestoreErrors.ts`
- `src/data/cloud/cloudSyncSchema.ts` (`smart-split-bills-cloud-sync-db` v1), `src/data/cloud/cloudTripService.ts`, `src/data/cloud/shareToken.ts`
- `src/features/cloud/CloudAccountPanel.tsx`, `src/features/cloud/ShareTripDialog.tsx`, `src/features/cloud/SharedTripView.tsx`
- `firebase-applet-config.json`, `firestore.rules`, `DRAFT_firestore.rules`, `firebase-blueprint.json`, `.env.example`, `vercel.json`

**Local-only guarantee:** `cashPoolContributions`, `expenseFundingAllocations`, `Expense.paymentMode`, and `ExpenseFundingAllocation.paymentMode` remain strictly local IndexedDB (and future Backup v3) data. They must **not** enter Firestore, cloud projections, or shared trip views without a separate design review and explicit owner approval.

*(Compiler note: `src/data/cloud/cloudMappers.ts:321–335` constructs `Expense` objects locally in memory when reconstructing a shared trip for display. Making `Expense.paymentMode` required requires explicit owner authorization for a 1-line `paymentMode: null,` addition there — see Decision D4 in Section 16 — which sends zero data to Firestore and leaves all cloud DTOs and rules unchanged.)*

---

## 12. Failure Scenarios and Recovery Behaviour

| Scenario | Behaviour | Recovery |
| --- | --- | --- |
| Dexie `v2 → v3` upgrade throws mid-transaction | IndexedDB aborts `versionchange` tx atomically; DB remains at `verno = 2` with all v2 records intact. | Safe to retry app open after fixing defect. |
| Insufficient pool balance on create / edit / restore / contribution reduction / contribution soft-delete | Throws `RepositoryValidationError` inside `'rw'` tx; transaction aborts; zero partial writes. | User adjusts amount, funding rows, or contributions and resubmits. |
| Archived `Friend` or `TripFriend` on new contribution / `FRIEND_POOL` / identified `PERSONAL` | Throws `RepositoryValidationError` specifying whether friend is globally archived or inactive in trip; zero writes. | User restores friend (or chooses another active friend / unspecified `PERSONAL`). |
| Missing `navigator.locks` | `ledgerCoordinator` throws `WebLocksUnavailableError` before opening Dexie tx. | Fail-closed; zero writes. |
| Corrupt/missing Recovery DB metadata or active restore barrier | `ledgerCoordinator` throws `RecoveryMetadataUnavailableError` / `RestoreRecoveryRequiredError` before opening Dexie tx. | Fail-closed; user completes recovery via Backup view. |
| Stale browser tab after restore | `ledgerCoordinator` throws `StaleTabSessionError`. | User reloads tab. |
| Two tabs spend same pool concurrently | Dexie serializes overlapping `'rw'` transactions; second transaction re-reads updated derived balance and rejects if insufficient. | Zero negative balance; second user refreshes/adjusts. |
| `Expense.paymentMode` non-null with `>= 1` allocation | Throws `RepositoryValidationError`; transaction aborts. | Caller sets `paymentMode: null`. |
| `canonicalJson` receives `undefined` `paymentMode` | Prevented by required TypeScript type + migration + explicit `null` in all repository writes. | Zero `CanonicalJsonError` risk. |
| Production defect discovered after v3 rollout | Do **not** roll back Vercel to v2 (`VersionError` lockout). | Deploy v3.x forward-fix or UI kill-switch keeping `CURRENT_SCHEMA_VERSION >= 3`. |

---

## 13. Test Strategy (Specific Planned Test Cases for Stage 3)

### 13.1 Unit Tests — New `tests/unit/cashPoolEngine.test.ts`
1. `calculateFriendPoolBalance` derives Vijay ₹5,000 + Pradeep ₹10,000 + Mani S ₹4,000 = ₹19,000; excludes soft-deleted contributions and allocations on soft-deleted expenses; ignores mismatched-currency rows.
2. Exact allocation sum check: rejects sum `< totalAmountMinor` (even by 1 minor unit), sum `> totalAmountMinor`, non-integer, `0`, negative, `NaN`, `Infinity`, and `> MAX_AMOUNT_MINOR`.
3. `PERSONAL` (`contributorFriendId: null` and non-null) never deducts from Cash Pool balance; duplicate `PERSONAL` rows allowed.
4. `FRIEND_POOL` requires non-null `contributorFriendId`; rejects duplicate `(expenseId, contributorFriendId)` rows.
5. Payment-mode consistency: `0` allocations allows any `ExpensePaymentMode | null`; `>= 1` allocation requires `Expense.paymentMode === null` (rejects non-null even if all allocations share the same mode).
6. Contribution validation: currency match, `YYYY-MM-DD` date, `paymentMethod` enum/null, `notes` max 500 chars, positive safe integer amount.
7. Dual archive eligibility helper: tests all 4 combinations of `(Friend.archivedAt, TripFriend.archivedAt)` for new contributions, new `FRIEND_POOL`, new identified `PERSONAL`, unspecified `PERSONAL`, and preserved historical rows.
8. Safe integer overflow guard (`assertSafeIntegerResult`) on extreme sums.
9. Deterministic sorting (`compareFriendIds` / `(contributionDate desc, createdAt desc, id asc)`).

### 13.2 Integration Tests — New `tests/integration/cashPoolRepository.test.ts`
1. Full v2 → v3 migration test with populated v2 DB (trips, friends, tripFriends, expenses, participants, settlements, archived records) verifying `paymentMode === null` own property on every expense, 2 empty new stores, and zero data loss.
2. Chained v1 → v2 → v3 migration test.
3. IndexedDB null-key query safety: inserting and querying `deletedAt: null` contributions and `contributorFriendId: null` `PERSONAL` allocations without key errors.
4. `createContribution` idempotency (`idempotencyId`) and duplicate-call protection.
5. Goa Lunch ₹1,200 multi-contributor (`Vijay 700 + Pradeep 500`) and mixed (`Vijay 700 + Pradeep 300 + PERSONAL(null) 200`) expenses verifying `calculateTripBalances` and `suggestMinimumTransfers` outputs match identical ordinary expense verbatim.
6. Insufficient balance rejection (`800` when `700` available) with zero partial writes to `expenses`, `expenseParticipants`, or `expenseFundingAllocations`.
7. Exact exhaustion (`700` of `700` → `availableMinor === 0` allowed; `+1` rejected).
8. Concurrent overspend test: `Promise.all` launching competing `expense.create` calls (and `expense.create` vs `softDeleteContribution` / `updateContribution`) proving serialized Dexie `'rw'` tx prevents negative balance.
9. `expense.update`: excludes old allocations before validating replacements; preserves existing allocations when `fundingOptions` omitted (rejects if total changed); clears allocations cleanly when `fundingAllocations: []`.
10. `expense.softDelete` & `expense.restore`: soft-delete retains allocation rows and releases funds; restore succeeds when funds remain available and rejects cleanly when funds were spent/reduced in between.
11. `expense.saveAtomic`: enforces `paymentMode === null` and matching sum against existing or supplied allocations.
12. `updateContribution` / `softDeleteContribution` / `restoreContribution`: blocks reducing or soft-deleting below active committed spend; allows restoring archived friend's historical contribution.
13. Dual archive checks (`Friend.archivedAt !== null` vs `TripFriend.archivedAt !== null` independently) blocking new contributions/allocations while preserving historical edits/reads.
14. Trip currency lock: active **and** soft-deleted contributions cause `hasLedgerHistory` to return `true` and block `trip.update` currency/exponent changes.
15. Error-rollback atomicity: induced failure mid-write rolls back `expense`, `expenseParticipants`, and `expenseFundingAllocations` together.

### 13.3 Updated Existing Tests
- `tests/integration/database.test.ts`: verify 9-store v3 health snapshot, `SCHEMA_MIGRATIONS = [1, 2, 3]`, and replace `failingV3` mock migration with `failingV4`.
- `tests/unit/coordinationCoverageAudit.test.ts`: expand `EXPECTED_COORDINATED_OPERATIONS` (`18 → 22`), `ordinaryRwCount` (`18 → 22`), `PRODUCTION_STORES_PATTERN` (`7 → 9` stores), `CURRENT_SCHEMA_VERSION` (`2 → 3`), add assertions verifying exact `'rw'` store scopes include `cashPoolContributions`, `expenseFundingAllocations`, and `expenses` on all pool/expense mutation paths, and test all 22 ops reject on active barrier / missing metadata / absent Web Locks.
- 14 existing test files with `Expense` literals (`46` `splitMethod:` occurrences): add explicit `paymentMode: null`.

### 13.4 Verification Commands (Stage 3 Execution Gate)
- `bun run lint` (`tsc --noEmit`)
- `bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`)
- `bun run test` (Vitest full suite — subject to Owner Decision D1)
- `bun run test:integrity` (`m3m5IntegrityHardening` + `m3m5FinalConsistencyPatch`)
- `bun run build` (`vite build`)

---

## 14. File-Level Implementation Plan (Stage 3 — Not Yet Authorized)

| Action | File | Responsibility |
| --- | --- | --- |
| Modify | `src/domain/entities/types.ts` | Add `ExpensePaymentMode`, `FundingSourceType`, `CashPoolContribution`, `ExpenseFundingAllocation`, and required `Expense.paymentMode: ExpensePaymentMode \| null`. |
| Create | `src/domain/cashPool/cashPoolEngine.ts` | Pure BigInt/safe-integer Cash Pool balance derivation, contribution/allocation validation, payment-mode consistency, dual archive eligibility, deterministic sorting. |
| Modify | `src/data/database/schema.ts` | Freeze `V1_STORES`/`V2_STORES`, add `V3_STORES` (9 stores), bump `CURRENT_SCHEMA_VERSION = 3`, append `SCHEMA_MIGRATIONS` v3, implement `.version(3).stores(V3_STORES).upgrade(...)`. |
| Modify | `src/data/repositories/interfaces.ts` | Add `ExpenseFundingAllocationInput`, `ExpenseFundingOptions`, `CashPoolContributionInput`, `CashPoolContributionUpdateInput`, `CashPoolRepository`, update `ExpenseRepository` signatures, expand `DatabaseTableCounts` to 9 stores. |
| Modify | `src/data/repositories/dexieRepositories.ts` | Implement `DexieCashPoolRepository` (4 coordinated ops); update `DexieExpenseRepository` (all 5 ops), `DexieTripRepository` (`hasLedgerHistory`, `update`), and `DexieDatabaseHealthRepository` (9 stores). |
| Modify | `src/app/App.tsx` | Instantiate `DexieCashPoolRepository` (wired for future Stage 5 use; no UI added). |
| Modify *(requires Decision D4)* | `src/data/cloud/cloudMappers.ts` | Add 1 line (`paymentMode: null,`) in `reconstructSharedLedger` at line 334 only — zero Firestore/DTO/rules changes. |
| Create | `tests/unit/cashPoolEngine.test.ts` | Pure domain unit tests. |
| Create | `tests/integration/cashPoolRepository.test.ts` | Migration, null-key, concurrency, lifecycle, archive, and currency-lock tests. |
| Modify | `tests/integration/database.test.ts`, `tests/unit/coordinationCoverageAudit.test.ts`, and 14 `Expense` fixture test files | Schema v3, 22-op/store-scope audit, and explicit `paymentMode: null` literals. |

**Protected / 100% Untouched Files:** `src/domain/expenses/moneyAndSplits.ts`, `src/domain/balances/balanceEngine.ts`, `src/domain/settlements/settlementEngine.ts`, `src/domain/backup/canonicalJson.ts`, `src/data/database/recoverySchema.ts`, `src/data/firebase/*`, `src/data/cloud/cloudSyncSchema.ts`, `src/data/cloud/cloudTripService.ts`, `src/data/cloud/shareToken.ts`, `src/features/cloud/*`, `firebase-applet-config.json`, `firestore.rules`, `.env.example`, `package.json`, `bun.lock`, `vercel.json`.

---

## 15. Explicit Exclusions and Deferred Work

- **No Backup v3 implementation** in Stage 3 (deferred to Stage 4 hard gate).
- **No Recovery DB v1 modifications** in Stage 3 (deferred to Stage 4 hard gate).
- **No Cash Pool UI, ExpenseForm funding controls, or Reports "By Payment Mode" UI** in Stage 3 (deferred to Stage 5).
- **No `removeFromTrip` / `archiveTripLink` feature** in Stage 3 (only read-time enforcement of existing `TripFriend.archivedAt`).
- **No cloud sync of Cash Pool or payment modes** (strictly local-only).
- **No Git commits, pushes, or Vercel deployment.**
- **Pre-existing Stage 1/1.1 deferred items** (`A-1`, `A-2`, `A-3`, `A-7–A-11`) remain deferred and unchanged.

---

## 16. Risks and Unresolved Owner Decisions

### Decisions Required Before Authorizing Stage 3 Implementation

| ID | Decision Required | Options | Recommendation |
| --- | --- | --- | --- |
| **D1** | **Stage 3 ↔ Stage 4 Backup/Recovery test boundary:** Adding required `Expense.paymentMode: null` to live Dexie v3 records causes unmodified `backupExporter.ts` / `backupV2Validator.ts` / `restoreService.ts` to fail on `UNKNOWN_FIELD` (`paymentMode`) and 7-store/v2 assertions. | **(A)** Execute Stage 3 + Stage 4 together before expecting a green full `bun run test` / release gate; **(B)** Authorize a minimal temporary strip-`paymentMode` shim in `backupExporter.ts` during Stage 3 (removed in Stage 4); **(C)** Run Stage 3 accepting documented failures in Backup/Recovery suites until Stage 4 completes (no release). | **Option (A)** or **(C)** — preserves strict Backup/Recovery isolation during Stage 3 with zero throwaway shims. |
| **D2** | **Contribution correction model:** Soft-delete + guarded in-place edit (per Revision 3.1) vs. immutable append-only reversal entries. | **(A)** Soft-delete + guarded `updateContribution` (strictly 2 new stores, matches Rev 3.1); **(B)** Append-only reversal entries (requires schema/store change). | **Option (A)** — matches mandatory 2-store schema limit and preserves audit history via `deletedAt`. |
| **D3** | **Duplicate `FRIEND_POOL` contributor rows on one expense:** Allow at most 1 `FRIEND_POOL` row per `(expenseId, contributorFriendId)` (per Rev 3.1) vs. allow multiple slices per friend (e.g., Vijay ₹400 Cash + Vijay ₹300 UPI on same expense). | **(A)** Max 1 `FRIEND_POOL` row per `(expenseId, contributorFriendId)` (per Rev 3.1); **(B)** Allow multiple rows per `(expenseId, contributorFriendId)` if payment modes differ (still summing against friend's pool balance). | **Option (A)** per Rev 3.1 baseline; flag if split-mode-per-single-contributor is desired. |
| **D4** | **TypeScript compile fix in `src/data/cloud/cloudMappers.ts:334`:** Required `Expense.paymentMode` causes `reconstructSharedLedger` (pure in-memory local display reconstruction, zero Firestore writes) to fail `tsc --noEmit`. | **(A)** Authorize adding the single line `paymentMode: null,` in `reconstructSharedLedger` (`cloudMappers.ts:334`) with zero payload/rule/sync changes; **(B)** Change `cloudMappers.ts` return type to `Omit<Expense, 'paymentMode'>`. | **Option (A)** — single-line safe default, zero Firestore/network/schema impact. |

### Key Technical Risks
- **Dexie v3 irreversible browser upgrade (`VersionError` on downgrade):** Critical; never ship v3 to live users before Stage 4 passes, and never roll back Vercel to v2 after upgrade.
- **IndexedDB silent `null`-key omission:** Critical; mitigated by excluding all nullable fields (`deletedAt`, `contributorFriendId`, `paymentMethod`, `paymentMode`) from all new indexes.
- **Concurrent overspend across tabs under `shared` Web Lock:** High; mitigated strictly by overlapping Dexie `'rw'` store scopes `[expenses, cashPoolContributions, expenseFundingAllocations]`.
- **`canonicalJson.ts` crash on `undefined`:** High; mitigated by required `Expense.paymentMode: ExpensePaymentMode | null` and explicit `null` in migration and repositories.
- **No `.git` metadata in `/app/applet`:** Medium process limitation; diff inspection cannot be performed via Git inside this workspace.

---

## 17. Final Implementation-Readiness Verdict

**Verdict: `CONDITIONAL — OWNER DECISIONS REQUIRED`**

The Dexie v3 schema, migration, `cashPoolEngine` domain model, invariants, concurrency locking, and Stage 4 compatibility contract are **fully designed and verified against the current source code**. However, implementation MUST wait for explicit owner approval of:
1. **D1** (how Stage 3 handles the existing strict 13-key Backup v2 / 7-store Recovery v1 test seam until Stage 4).
2. **D2** (confirmation of soft-delete + guarded edit vs. reversal entries).
3. **D3** (confirmation of max 1 `FRIEND_POOL` row per `(expenseId, contributorFriendId)` vs. multi-mode per friend).
4. **D4** (explicit authorization for the single-line local `paymentMode: null` default in `src/data/cloud/cloudMappers.ts:334` so `tsc --noEmit` compiles, while keeping Firestore payloads, rules, and auth 100% untouched).

**No implementation is authorized by this document. Stopped after design report and checklist creation.**
