# SplitCircle — Revision 3 Final Technical Design Review *(Updated: Revision 3.1 Final Clarification Addendum)*

**Application:** SplitCircle (`Smart Split Bills`)  
**Live deployment:** `https://splitcircle-av.vercel.app/`  
**Review date:** 2026-12-30 *(Revision 3.1 Addendum: 2026-12-30)*  
**Document location:** `docs/reports/upgrades/SPLITCIRCLE_REVISION_3_FINAL_TECHNICAL_DESIGN_REVIEW.md`  
**Supersedes:** Revision 2 Technical Design Review (2026-12-29) and incorporates Revision 3.1 clarifications  
**Review type:** **READ-ONLY DESIGN REVIEW AND DOCUMENTATION UPDATE ONLY**  
**Authorization:** Zero application source files, Dexie schemas, migrations, dependencies, Firebase files/rules/env, cloud mappers, Vercel configs, or Git branches were modified.

### Revision 3.1 Clarification Summary (4 Targeted Updates)
| # | Clarification | Affected Sections |
|---|---|---|
| **3.1-1** | **Deterministic dirty-form Back/Forward algorithm** replacing `pushState` + `navigateReplace` with `ssbEntryId` + `ssbIndex` identity tracking and `history.go(-delta)` restoration (zero duplicate entries after Discard), plus 6 explicit history-stack traces and testable criteria. | Sections 9.1, 16, 17 (Stage 1), 18 (row 15) |
| **3.1-2** | **Protect `src/domain/expenses/moneyAndSplits.ts` completely untouched** — remove it from Stage 3 expected modified files; pass `paymentMode` and `fundingAllocations` via companion repository options and `cashPoolEngine.ts`. | Sections 5.1, 6.1, 17 (Stage 3 & Stage 5) |
| **3.1-3** | **Required `Expense.paymentMode: ExpensePaymentMode | null`** (NOT optional `?`); update existing test fixtures in Stage 3 (44 `splitMethod:` occurrences verified across `tests/`); Backup v2 normalizes to `null` only after native v2 validation & checksum check; Backup v3 rejects missing `paymentMode`. | Sections 5.1, 7.4, 10.2, 17 (Stage 3 & Stage 4), 18 (row 17) |
| **3.1-4** | **Archived friend eligibility:** clarify `Friend.archivedAt` vs. `TripFriend.archivedAt` and enforce **both** must be `null` for new contributions, new `FRIEND_POOL` allocations, and new identified `PERSONAL` allocations — preserving all historical records with zero new friend-management feature. | Sections 6.3, 6.4, 14, 18 (row 11) |

---

## Legend — Fact vs. Proposal vs. Assumption vs. Risk

Throughout this document every technical statement is explicitly distinguished using:
- **[VERIFIED]** — Confirmed directly by inspecting the live repository source files in this review.
- **[PROPOSED]** — Target Revision 3 design to be implemented only after separate owner authorization.
- **[ASSUMPTION]** — Explicit design assumption or platform constraint that cannot be enforced purely by client code.
- **[RISK]** — Residual operational, compatibility, or data-integrity risk requiring mitigation.

---

## 1. Executive Summary

SplitCircle is a production local-first React/Vite/Dexie/PWA application with strict integer-paise financial invariants, a canonical Web Lock mutation coordinator (`ssb-ledger-mutation`), Backup Format v2 with canonical SHA-256 checksums, and an independent Recovery Database v1 with fail-closed restore barriers.

Revision 3 resolves all six owner design decisions (**CL-1 through CL-6**) and corrects **ten critical technical review findings (A through J)** discovered during deeper code verification against the actual repository:

1. **Resolved Critical IndexedDB Defect (Finding A):** Revision 2 proposed compound indexes containing nullable `deletedAt` (`[tripId+friendId+deletedAt]` and `[tripId+deletedAt+contributionDate]`). Under W3C IndexedDB key rules, `null` is not a valid index key and records with `deletedAt: null` are excluded from those indexes. Revision 3 removes **all** nullable fields (`deletedAt`, `contributorFriendId`) from compound indexes on the two new v3 stores and matches the verified existing repository query pattern (`.where('tripId').equals(tripId)` + in-memory filtering).
2. **Realistic Dexie v3 Rollback Strategy (Finding B):** Git rollback alone **cannot** downgrade an upgraded user's IndexedDB from v3 back to v2; a v2 bundle opening a v3 database fails with Dexie `VersionError`. Revision 3 replaces Revision 2's oversimplified rollback note with a complete pre-release backup, forward-fix-first, feature-kill-switch, and emergency manual export/recovery plan.
3. **Complete Navigation & Unsaved-Changes Semantics (Finding C):** Distinguishes in-app navigation, browser Back, Android/PWA Back, modal/sheet dismissal, and page unload/refresh, including a loop-free history-restoration guard for dirty forms and honest separation of React confirmation dialogs from native `beforeunload`.
4. **Authoritative Payment-Mode Consistency (Findings D & E):** Strictly separates *contribution payment method* (money entering the pool) from *expense/allocation payment mode* (how an expense was paid), eliminates contradictory `Expense.paymentMode` vs. allocation-level modes through hard validation rules, and defines additive read-only **By Payment Mode** reporting.
5. **Hardened Backup v3 & Recovery DB v1 Dual Replay (Findings F & I):** Preserves separate `BACKUP_V2_STORE_NAMES` (7) and `BACKUP_V3_STORE_NAMES` (9), validates original snapshot structure and SHA-256 **before** runtime-only normalization, never mutates stored recovery snapshots, enforces explicit `null` (because `canonicalJson.ts` throws on `undefined`), and keeps **Stage 4 as a hard gate before Stage 5**.
6. **Accurate Concurrency Proof (Finding H):** Direct audit of `ledgerCoordinator.ts:175` confirms ordinary mutations acquire `ssb-ledger-mutation` in **`shared` mode** — meaning concurrent ordinary tabs are serialized **only** by overlapping Dexie `'rw'` object-store transaction scopes, not by the Web Lock alone. Revision 3 specifies exact `'rw'` store scopes across every affected cash-pool and expense mutation.
7. **Verified Actual Verification Commands:** `package.json` does **not** define a `typecheck` script; the actual typecheck command is `bun run lint` (`tsc --noEmit`). Documented verbatim in Section 18.

The existing financial engine (`balanceEngine.ts`, `settlementEngine.ts`, equal/custom split math), six-tab navigation, PWA configuration, and Firebase implementation remain **100% protected and untouched**.

---

## 2. Verified Repository Baseline

### 2.1 Runtime, Dependencies & Verified `package.json` Scripts
- **[VERIFIED]** `package.json` (49 lines): React `19.0.1`, React DOM `19.0.1`, TypeScript `7.0.2`, Vite `8.3.0`, Tailwind CSS `4.3.3`, Dexie `4.4.7`, `lucide-react` `0.546.0`, Firebase `13.5.1`, Vitest `5.1.2`, `fake-indexeddb` `6.2.9`, `jsdom` `31.3.0`.
- **[VERIFIED]** Zero routing library and zero external state-management library are installed. No new dependencies are required for Revision 3.
- **[VERIFIED]** Actual `package.json` scripts (lines 6–15):
  | Script | Actual Command | Note |
  |---|---|---|
  | `dev` | `vite --port=3000 --host=0.0.0.0` | Dev server |
  | `build` | `vite build` | Production build (also `vercel.json` `buildCommand: "bun run build"`) |
  | `preview` | `vite preview` | Local preview |
  | `clean` | `rm -rf dist server.js` | Build cleanup |
  | `lint` | `tsc --noEmit` | **Actual app typecheck command** (no `typecheck` script exists in `package.json`) |
  | `typecheck:tests` | `tsc --noEmit -p tsconfig.test.json` | Test suite typecheck (`tsconfig.test.json` includes `tests/unit/**/*.test.{ts,tsx}` and `tests/integration/**/*.test.ts`) |
  | `test` | `vitest run` | Full test run |
  | `test:integrity` | `vitest run tests/integration/m3m5IntegrityHardening.test.ts tests/integration/m3m5FinalConsistencyPatch.test.ts` | M3–M5 integrity suite |
- **[VERIFIED]** `vercel.json`: Strict CSP (`default-src 'self'`; no `'unsafe-eval'`), `sw.js` served with `no-cache, no-store, must-revalidate`, `outputDirectory: "dist"`.

### 2.2 Verified Relevant Source Modules
| Area | Exact Repository Path | Verified Current Fact |
|---|---|---|
| Routing & Shell | `src/app/routes.ts` (232 lines) | Exactly **6** `APP_ROUTES` (`trips`, `expenses`, `balances`, `settlements`, `reports`, `backup`) + standalone `#/share/<token>`. |
| Shell & Navigation | `src/app/AppShell.tsx` (817 lines) | `navigateHash` (lines 315–318) always writes `window.location.hash = targetHash` with no `replace` mode or dedupe. `retryLazyRoute` (lines 178–194) falls through to `components.settlements` in its final `else` branch. |
| Production DB | `src/data/database/schema.ts` (170 lines) | `DEFAULT_DATABASE_NAME = 'smart-split-bills-db'`, `CURRENT_SCHEMA_VERSION = 2`, **7 stores** in `V2_STORES` (`trips`, `friends`, `tripFriends`, `categories`, `expenses`, `expenseParticipants`, `settlements`). Contains `ensureSeedCategories` (1 coordinated op). |
| Recovery DB | `src/data/database/recoverySchema.ts` (155 lines) | `DEFAULT_RECOVERY_DATABASE_NAME = 'smart-split-bills-recovery-db'`, `CURRENT_RECOVERY_SCHEMA_VERSION = 1`, stores `{ meta: 'key', snapshots: 'key' }`. Initializes `meta['restoreState']` strictly inside `on('populate')` and fails closed on missing/invalid metadata. |
| Coordinator | `src/data/coordination/ledgerCoordinator.ts` (269 lines) | Single canonical coordinator using Web Lock `ssb-ledger-mutation`. `runCoordinatedMutation` acquires **`mode: 'shared'`** (line 175). `runExclusiveLedgerOperation` acquires **`mode: 'exclusive', ifAvailable: true`** (lines 222–224). Fails closed if `navigator.locks` is missing. |
| Repositories | `src/data/repositories/interfaces.ts` (147 lines), `src/data/repositories/dexieRepositories.ts` (1227 lines) | **17** coordinated mutations + `ensureSeedCategories` = **18** total. `DexieTripRepository.hasLedgerHistory` (lines 121–127) and `update` currency lock (lines 139–163) check only `expenses` and `settlements` (including soft-deleted). `DexieFriendRepository` has **no** `removeFromTrip` method and checks `friend.archivedAt`, not `link.archivedAt`. `DexieExpenseRepository.listByTrip` (line 486) and `DexieSettlementRepository.listByTrip` (line 931) query `.where('tripId').equals(tripId)` and filter `deletedAt === null` in memory. `expense.softDelete` (line 722) and `expense.restore` (line 744) lock only `this.db.expenses`. |
| Domain Entities | `src/domain/entities/types.ts` (186 lines) | `MAX_AMOUNT_MINOR = 99_999_999_999`, `MIN_AMOUNT_MINOR = 1`. `PaymentMethod` exists **only** on `Settlement` (`'UPI' | 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'OTHER'`). `Expense` has **no** `paymentMode` field. `TripFriend` has `archivedAt: IsoUtcTimestamp | null`. |
| Reports | `src/domain/reports/tripReports.ts` (177 lines) | Pure `computeTripReports` using `calculateTripBalances` + `BigInt` basis points (`toBasisPoints`). Reconciles `categoryTotalMatchesSpend`. |
| Backup v2 Types | `src/domain/backup/backupV2Types.ts` (160 lines) | `BACKUP_FORMAT_ID = 'smart-split-bills-backup'`, `BACKUP_SCHEMA_VERSION = 2`, `BACKUP_STORE_NAMES` (7 stores), 25 MB / 100k total / 50k per-store caps. |
| Canonical JSON | `src/domain/backup/canonicalJson.ts` (165 lines) | `sorted-keys-utf8-no-ws-v1`, UTF-16 code-unit sorting. **Throws `CanonicalJsonError` on any `undefined` value** (lines 79–81). Omits top-level `['integrity']` for backup envelopes. |
| Checksum | `src/data/backup/checksum.ts` (49 lines) | Web Crypto `SHA-256` lowercase 64-hex digest. Fails closed with `ChecksumUnavailableError` if `crypto.subtle` is absent. |
| Backup Validator | `src/domain/backup/backupV2Validator.ts` (1521 lines) | Strict `checkExactKeys` (lines 179–201) rejecting unknown/missing fields. `EXPENSE_KEYS` (lines 115–129) enforces **13 exact keys** (no `paymentMode`). |
| Exporter & Importer | `src/data/backup/backupExporter.ts` (147 lines), `src/data/backup/backupImporter.ts` (146 lines) | Exporter reads 7 stores in one `'r'` tx, sorts by ID, computes SHA-256. Importer checks `file.size <= 25 MB` before calling `file.text()`, validates text, checks SHA-256, returns frozen `ValidatedRestorePlan`. Zero DB writes. |
| Recovery Types | `src/domain/backup/recoveryTypes.ts` (478 lines) | Hardcodes `sourceDexieSchemaVersion: 2` (lines 79, 363) and single 7-store `BACKUP_STORE_NAMES` (lines 182, 373–380). |
| Restore Service | `src/data/backup/restoreService.ts` (924 lines) | 2 exclusive ops (`backup.fullReplacementRestore`, `backup.recoveryReplay`). `restoreRwCount = 4` (1 Phase 2 production `'rw'` tx + 3 recovery DB `'rw'` txs). `replayRecoverySnapshot` (lines 830–878) constructs a synthetic envelope with `BACKUP_SCHEMA_VERSION` and `snapshot.data` verbatim and passes it to `validateBackupV2Object`. |
| Backup UI | `src/features/backup/BackupView.tsx` (757 lines) | Hardcodes 7-entry `STORE_LABELS` (lines 32–40) and iterates `BACKUP_STORE_NAMES` directly (lines 184, 638). |
| Cloud / Firebase (READ-ONLY) | `src/data/cloud/cloudMappers.ts` (384 lines), `src/data/firebase/*`, `src/features/cloud/*`, `firebase-applet-config.json`, `firestore.rules` | `cloudMappers.ts` constructs explicit DTOs (`CloudExpensePayload`, `CloudSettlementPayload`, `PublicTripProjection`, etc.) with no spread of full `Expense` objects and no Cash Pool fields. Current Firebase setup is authoritative and untouched. |
| Hardcoded Tests (verified via `grep`) | 9 test files | `tests/unit/coordinationCoverageAudit.test.ts` (lines 239, 264, 294–295, 507), `tests/integration/database.test.ts` (lines 42–43, 241–252 incl. `failingV3` test DB), `tests/integration/backupExportImport.test.ts` (lines 231–232), `tests/unit/backupV2Validator.test.ts` (lines 24, 537–538), `tests/unit/recoveryMetadataValidation.test.ts` (lines 29, 172), `tests/integration/recoveryDatabase.test.ts` (line 40), `tests/integration/safeRestoreAndRecovery.test.ts` (line 912), `tests/integration/ledgerCoordinator.test.ts` (line 63), `tests/unit/swUpdateSafety.test.tsx` (line 62). |

---

## 3. Six Resolved CL Decisions

All six previously open decisions are now **resolved and locked** for Revision 3:

| ID | Resolution Summary | Exact Design Rule & Enforcement |
|---|---|---|
| **CL-1** | **PERSONAL funding identity** | Support both: (1) unspecified personal funds (`contributorFriendId: null`), and (2) identified trip friend personal funds (`contributorFriendId: friendId`). A `friendId` on a `PERSONAL` allocation records **only** the source of personal funds; it MUST **never** alter `Expense.payerFriendId`, `expenseParticipants`, split shares, `calculateTripBalances`, or `suggestMinimumTransfers`. |
| **CL-2** | **Ordinary expenses without pool funding** | An ordinary expense with an expense-level `paymentMode` and **no** Cash Pool funding creates **zero** `expenseFundingAllocations` rows. Use `Expense.paymentMode` (`'CASH' | 'UPI' | 'CREDIT_CARD' | null`). Do **not** generate synthetic `PERSONAL` rows. |
| **CL-3** | **Atomic expense save (`saveAtomic`)** | Extend `ExpenseRepository.saveAtomic` to accept optional `fundingAllocations`. Inside the single `'rw'` transaction (locking all relevant stores including `cashPoolContributions`, `expenseFundingAllocations`, `expenses`): (a) when `fundingAllocations` is supplied, validate total === `expense.totalAmountMinor`, validate all contributors/sources/payment-mode consistency, release previous allocations before validating replacement available balances, and replace atomically; (b) when `fundingAllocations` is omitted on an existing expense that already has stored allocations, verify existing allocation sum still equals `expense.totalAmountMinor` and payment-mode consistency still holds — reject with `RepositoryValidationError` on any mismatch to prevent partial or inconsistent writes. |
| **CL-4** | **Trip currency lock** | Once **any** `cashPoolContributions` record has ever been recorded for a trip — **including soft-deleted (`deletedAt !== null`) contribution history** — `Trip.currencyCode` and `Trip.currencyExponent` are permanently locked. Enforced consistently in: (1) `DexieTripRepository.hasLedgerHistory(tripId)` adding `db.cashPoolContributions.where('tripId').equals(tripId).count()`; (2) `DexieTripRepository.update(id, input)` locking `db.cashPoolContributions` inside its `'rw'` tx and rejecting currency/exponent changes if count > 0; (3) Trip Edit UI displaying the same locked state when `hasLedgerHistory` is true; and (4) Backup v3 validation checking `contribution.currencyCode === trip.currencyCode`. |
| **CL-5** | **Backup identity** | Retain `formatId: 'smart-split-bills-backup'` and increment `backupSchemaVersion: 3`. Keep strict backward-compatible import for `backupSchemaVersion: 2` using separate `BACKUP_V2_STORE_NAMES` (7) and `BACKUP_V3_STORE_NAMES` (9) constants. Never weaken v2 validation. |
| **CL-6** | **Payment-mode reporting** | Add an additive, read-only **By Payment Mode** breakdown alongside existing Category and Friend summaries in `tripReports.ts` / `ReportsPanel.tsx`. Must **not** alter existing KPIs (`totalSpentMinor`, `activeExpenseCount`, `largestExpenseMinor`, `averageExpenseMinor`), `categories`, `friends`, `categoryTotalMatchesSpend`, `balanceSummary`, or settlement suggestions. For expenses with zero allocations, attribute `expense.totalAmountMinor` to `expense.paymentMode ?? 'UNSPECIFIED'`. For expenses with allocations, attribute each `allocation.amountMinor` to `allocation.paymentMode ?? 'UNSPECIFIED'`. The additive payment-mode breakdown satisfies its own invariant: `sum(paymentModeBuckets) === balanceSummary.totalSpentMinor` (with an `'UNSPECIFIED'` bucket for `null`/legacy expenses). |

---

## 4. Corrected Technical Architecture

### 4.1 Subsystem Separation
```
┌──────────────────────────────────────────────────────────────────────┐
│ UI Layer (React 19, Hash Router preserved — 6 top-level tabs)        │
│   Stage 1: src/app/navigation.ts (push/replace/back/dirty/overlay)   │
│   Stage 2: AmountCalculatorModal (inside ExpenseForm via overlay)    │
│   Stage 5: CashPoolView/Panel/Detail, ExpenseForm funding/mode UI,   │
│            ReportsPanel read-only "By Payment Mode"                  │
└───────────────────────────────┬──────────────────────────────────────┘
                                │
┌───────────────────────────────▼──────────────────────────────────────┐
│ Domain Layer (Pure TypeScript, zero React/DOM/Dexie imports)         │
│   PROTECTED: balanceEngine.ts, settlementEngine.ts, moneyAndSplits.ts│
│   NEW Stage 2: calculatorEngine.ts (BigInt rational evaluator)       │
│   NEW Stage 3: cashPoolEngine.ts (separate derived subsystem)        │
│   EXTENDED Stage 3/4: tripReports.ts (additive), backupV2Types.ts,   │
│                       backupV2Validator.ts (v2+v3), recoveryTypes.ts │
└───────────────────────────────┬──────────────────────────────────────┘
                                │
┌───────────────────────────────▼──────────────────────────────────────┐
│ Data & Coordination Layer                                            │
│   Canonical Coordinator: ledgerCoordinator.ts (`ssb-ledger-mutation`)│
│   Production DB v3: schema.ts (9 stores — smart-split-bills-db)      │
│   Recovery DB v1: recoverySchema.ts (unchanged — 2 stores)           │
│   Repositories: dexieRepositories.ts (+ DexieCashPoolRepository)     │
│   Backup/Restore: backupExporter.ts, backupImporter.ts,              │
│                   restoreService.ts (v2/v3 dual replay)              │
└──────────────────────────────────────────────────────────────────────┘
┌──────────────────────────────────────────────────────────────────────┐
│ FROZEN / ISOLATED: Firebase Auth, Firestore, cloudMappers.ts,        │
│                    SharedTripView, firebase-applet-config.json, rules│
│   (Cash Pool, Allocations, Payment Modes = STRICTLY LOCAL-ONLY)      │
└──────────────────────────────────────────────────────────────────────┘
```

### 4.2 Corrections vs. Revision 2
| Finding | Revision 2 Issue | Revision 3 Correction |
|---|---|---|
| **A** | Proposed `[tripId+friendId+deletedAt]` and `[tripId+deletedAt+contributionDate]` compound indexes on nullable `deletedAt`. | Removed all nullable fields from compound indexes on new v3 stores. Query non-null `tripId` (and optionally `[tripId+friendId]` / `[tripId+sourceType]`) and filter `deletedAt === null` in memory. |
| **B** | Claimed Git rollback alone suffices after Dexie v3 upgrade. | Explicit rollback architecture acknowledging IndexedDB irreversibility and Dexie `VersionError` on downgrade. |
| **C** | Bundled navigation/dirty-form guard briefly without distinguishing `popstate` vs `beforeunload`. | Five-channel navigation spec + safe loop-free history restoration guard + explicit native `beforeunload` boundary. |
| **D** | Did not explicitly resolve conflicts between `Expense.paymentMode` and allocation-level `paymentMode`. | Formal rule: **zero allocations → `Expense.paymentMode` authoritative; ≥1 allocation → `Expense.paymentMode` MUST be `null` (or rejected on conflict)** and allocation-level modes are authoritative. |
| **E** | Could conflate contribution `paymentMethod` and expense `paymentMode`. | Explicit semantic separation in types, UI labels, docs, and reporting (contribution `paymentMethod` never enters expense payment-mode reports). |
| **F** | Required clearer step-by-step legacy 7-store replay invariants. | Formal 7-step immutable-snapshot replay sequence + genuine 7-store fixture requirement + barrier safety rules. |
| **G** | Archived friend handling lacked verification of `TripFriend.archivedAt` vs `Friend.archivedAt`. | Verified actual repo behavior (`Friend.archivedAt` checked; no `removeFromTrip` method) and locked rules for historical records vs new mutations. |
| **H** | Relied on operation count (`18 → 22`) without noting `shared` Web Lock mode. | Full transaction store-lock audit proving serialization comes from overlapping Dexie `'rw'` store scopes under `shared` Web Lock `ssb-ledger-mutation`. |
| **I** | Needed explicit `null` handling vs `undefined` / omitted keys in `canonicalJson.ts`. | Verified `canonicalJson.ts:79–81` throws on `undefined`. Every v3 `Expense` stores explicit `paymentMode: null`; v3 validator rejects missing `paymentMode`. |
| **J** | Formalized `PERSONAL` vs `FRIEND_POOL` validation matrix. | Complete validation table covering nullability, trip membership, archived status, balance cap, uniqueness, and zero side effects on payer/participants. |

---

## 5. Dexie v3 Schema and Index Design

### 5.1 Domain Types (`src/domain/entities/types.ts`) — **[PROPOSED]**
```ts
export type ExpensePaymentMode = 'CASH' | 'UPI' | 'CREDIT_CARD';
export type FundingSourceType = 'FRIEND_POOL' | 'PERSONAL';

export interface CashPoolContribution {
  readonly id: EntityId;
  readonly tripId: EntityId;
  readonly friendId: EntityId;
  readonly amountMinor: number; // Safe integer: MIN_AMOUNT_MINOR..MAX_AMOUNT_MINOR
  readonly currencyCode: CurrencyCode; // Must match trip.currencyCode
  readonly contributionDate: LocalDate; // YYYY-MM-DD
  readonly paymentMethod: ExpensePaymentMode | null; // HOW money entered pool (separate from expense paymentMode)
  readonly notes: string | null; // Max 500 chars
  readonly createdAt: IsoUtcTimestamp;
  readonly updatedAt: IsoUtcTimestamp;
  readonly deletedAt: IsoUtcTimestamp | null; // Soft delete
}

export interface ExpenseFundingAllocation {
  readonly id: EntityId;
  readonly expenseId: EntityId;
  readonly tripId: EntityId; // Denormalized; validated === expense.tripId
  readonly sourceType: FundingSourceType;
  readonly contributorFriendId: EntityId | null; // Required non-null for FRIEND_POOL; nullable for PERSONAL
  readonly amountMinor: number; // Safe integer: MIN_AMOUNT_MINOR..MAX_AMOUNT_MINOR
  readonly paymentMode: ExpensePaymentMode | null; // HOW this slice of the expense was paid
  readonly createdAt: IsoUtcTimestamp;
  readonly updatedAt: IsoUtcTimestamp;
}
```

**`Expense` interface strict type safety (Revision 3.1-3 & Finding I):**
- Add **required** `readonly paymentMode: ExpensePaymentMode | null;` to `Expense` in `src/domain/entities/types.ts` (NOT optional `?`).
- **Companion write shape (Revision 3.1-2 — keeps `moneyAndSplits.ts` 100% untouched):** Do **not** add `paymentMode` or `fundingAllocations` to `ExpenseInput` inside `src/domain/expenses/moneyAndSplits.ts`. Instead, define a companion `ExpenseFundingOptions` parameter in `src/data/repositories/interfaces.ts`:
  ```ts
  export interface ExpenseFundingOptions {
    readonly paymentMode?: ExpensePaymentMode | null; // Repository defaults omitted input to explicit null
    readonly fundingAllocations?: readonly ExpenseFundingAllocationInput[];
  }
  ```
  - `ExpenseRepository.create(input: ExpenseInput, fundingOptions?: ExpenseFundingOptions)`
  - `ExpenseRepository.update(expenseId: EntityId, input: ExpenseInput, fundingOptions?: ExpenseFundingOptions)`
  - `ExpenseRepository.saveAtomic(record: ExpenseWithParticipants, fundingAllocations?: readonly ExpenseFundingAllocationInput[])` (where `record.expense.paymentMode` is strictly required `ExpensePaymentMode | null`).
- **Existing test fixture updates:** Stage 3 updates existing test fixtures that construct `Expense` literals to include explicit `paymentMode: null` (`grep` verified 44 `splitMethod:` occurrences across `tests/`).
- **Zero `undefined` persistence/export:** Every `Expense` persisted in Dexie v3 or exported in Backup v3 MUST carry own property `paymentMode` strictly equal to `'CASH' | 'UPI' | 'CREDIT_CARD' | null`.

### 5.2 Corrected Dexie v3 Index Strategy (Finding A — CRITICAL)

**[VERIFIED]** Under the W3C IndexedDB specification (§2.6 *Keys*), `null`, `undefined`, and booleans are **not** valid IndexedDB keys. Any record where an indexed single key path or **any component of a compound index** evaluates to `null` is silently excluded from that index.  
**[VERIFIED]** Existing `dexieRepositories.ts` already avoids querying nullable `deletedAt` indexes in production:
- `expenses` (line 486): `.where('tripId').equals(tripId).toArray()`, then `.filter((e) => e.deletedAt === null)`.
- `settlements` (line 931): `.where('tripId').equals(tripId).toArray()`, then `.filter((s) => s.deletedAt === null)`.

**[PROPOSED]** Keep `V1_STORES` and `V2_STORES` frozen byte-for-byte in `src/data/database/schema.ts` for migration replay history. Define `V3_STORES` as all 7 `V2_STORES` unchanged plus:

```ts
cashPoolContributions:
  'id, tripId, friendId, contributionDate, [tripId+friendId], [tripId+contributionDate]',
expenseFundingAllocations:
  'id, expenseId, tripId, sourceType, [tripId+sourceType], [expenseId+sourceType]',
```

**Why every index is justified (and zero nullable fields appear in any compound index):**
| Store | Index | Nullable? | Purpose |
|---|---|---|---|
| `cashPoolContributions` | `id` | Never (PK) | Direct lookup, updates, soft-delete, restore |
| `cashPoolContributions` | `tripId` | Never | Fetch all contributions for a trip (incl. soft-deleted for currency lock CL-4 & active filtering) |
| `cashPoolContributions` | `friendId` | Never | Cross-trip contributor history / audit |
| `cashPoolContributions` | `contributionDate` | Never | Date-range inspection |
| `cashPoolContributions` | `[tripId+friendId]` | Never | Fast single-friend contribution lookup within a trip (history + balance validation) |
| `cashPoolContributions` | `[tripId+contributionDate]` | Never | Chronological date-filtered queries per trip without indexing `deletedAt` |
| `expenseFundingAllocations` | `id` | Never (PK) | Direct record lookup |
| `expenseFundingAllocations` | `expenseId` | Never | Fetch/delete/replace all allocations for an expense (detail view, edit, `saveAtomic`, restore) |
| `expenseFundingAllocations` | `tripId` | Never | Fetch all allocations for a trip (Cash Pool dashboard, Reports By Payment Mode) |
| `expenseFundingAllocations` | `sourceType` | Never | Type filtering (`'FRIEND_POOL'` vs `'PERSONAL'`) |
| `expenseFundingAllocations` | `[tripId+sourceType]` | Never | Query `[tripId, 'FRIEND_POOL']` for pool spend derivation where `contributorFriendId` is guaranteed non-null |
| `expenseFundingAllocations` | `[expenseId+sourceType]` | Never | Fast per-expense check for whether pool funding exists |

**Deliberately OMITTED indexes:**
- NO `deletedAt` index or `[...+deletedAt+...]` compound index on `cashPoolContributions`.
- NO `contributorFriendId` index or `[tripId+sourceType+contributorFriendId]` compound index on `expenseFundingAllocations` (nullable on `PERSONAL` rows!).

**Query & filtering strategy:**
- Active contributions for a trip: `db.cashPoolContributions.where('tripId').equals(tripId).toArray()` → `.filter((c) => c.deletedAt === null)` → sort by `(contributionDate desc, createdAt desc, id asc)`.
- Active contributions for one friend in a trip: `db.cashPoolContributions.where('[tripId+friendId]').equals([tripId, friendId]).toArray()` → `.filter((c) => c.deletedAt === null)`.
- Trip currency lock (CL-4): `db.cashPoolContributions.where('tripId').equals(tripId).count() > 0` (counts active **and** soft-deleted!).
- Pool deductions for a trip: `db.expenseFundingAllocations.where('[tripId+sourceType]').equals([tripId, 'FRIEND_POOL']).toArray()`, joined in memory against active trip expenses (`expense.deletedAt === null && expense.tripId === tripId && expense.currencyCode === trip.currencyCode`), grouped by `contributorFriendId` in `cashPoolEngine.ts`.
- All allocations for a trip (for `ReportsPanel` and Cash Pool history): `db.expenseFundingAllocations.where('tripId').equals(tripId).toArray()`, joined against active trip expenses.
- Note: Existing `V2_STORES` legacy compound indexes on `expenses` and `settlements` remain untouched for schema stability; no new code relies on them.

### 5.3 Migration (`v2 → v3`)
```ts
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
- Purely additive: creates the 2 empty stores (`cashPoolContributions`, `expenseFundingAllocations`) and explicitly sets `expense.paymentMode = null` on existing expenses.
- Preserves all 7 existing stores, IDs, timestamps, soft-delete flags, `Friend.tripId`, `ExpenseParticipant` shares, and `Settlement` records verbatim.
- Also append entry `version: 3` to `SCHEMA_MIGRATIONS` and bump `CURRENT_SCHEMA_VERSION = 3`.
- Update `DatabaseTableCounts` (`src/data/repositories/interfaces.ts:128–136`) and `DexieDatabaseHealthRepository.getHealthSnapshot` (`src/data/repositories/dexieRepositories.ts:1201–1225`) to report all 9 stores.

---

## 6. Cash Pool Financial Rules

### 6.1 Protected Existing Financial Engine
These files and rules are **100% protected and MUST NOT be modified**:
- `src/domain/balances/balanceEngine.ts`
- `src/domain/settlements/settlementEngine.ts`
- `src/domain/expenses/moneyAndSplits.ts` (equal-split remainder distribution, custom-split validation, `formatMinorToInputString`, etc.)
- Existing expense participant selection and friend balance calculations.

Cash Pool lives in a **separate pure domain module**: `src/domain/cashPool/cashPoolEngine.ts`.

### 6.2 Ten Mandatory Invariants
1. **Derived balance:** For each trip and friend, `availableMinor = sum(activeContributions) − sum(FRIEND_POOL allocations attached to active expenses)`. Zero stored running totals.
2. **Non-negative pool balance:** No contributor's `availableMinor` may ever be `< 0`.
3. **Exact allocation total:** Whenever `>= 1` funding allocation row exists for an expense, `sum(allocation.amountMinor) === expense.totalAmountMinor` exactly (safe integer minor units, `BigInt`/checked-safe arithmetic).
4. **Zero-allocation ordinary expenses (CL-2):** Ordinary expenses without Cash Pool funding store `0` allocation rows and use `Expense.paymentMode`.
5. **Participant independence:** Expense participants and payer remain completely independent of funding contributors.
6. **Balance/settlement isolation:** Funding allocations never alter `calculateTripBalances` or `suggestMinimumTransfers`.
7. **Soft-delete release:** Soft-deleting an expense sets `Expense.deletedAt` only; allocation rows remain intact for audit/restore, and derived pool balances immediately release the allocated funds.
8. **Restore revalidation:** Restoring a soft-deleted expense re-reads active contributions and active allocations inside the same `'rw'` transaction and rejects if any `FRIEND_POOL` contributor would drop below `0`.
9. **Atomic edit replacement:** Editing an expense releases (excludes) its previous allocations before validating replacement allocations and writes expense + participants + allocations in a single `'rw'` transaction.
10. **Concurrency safety:** Serialized by overlapping Dexie `'rw'` store scopes across all pool/expense mutation paths under the `ssb-ledger-mutation` Web Lock (detailed in Section 15).

### 6.3 `PERSONAL` vs. `FRIEND_POOL` Validation Matrix (Finding J)
| Rule | `sourceType: 'PERSONAL'` | `sourceType: 'FRIEND_POOL'` |
|---|---|---|
| `contributorFriendId` | `null` (unspecified personal) **OR** valid trip friend ID (CL-1) | **Mandatory non-null** valid trip friend ID |
| Friend archived check | On **create** (or newly added row on edit): if non-null, requires **both** `friend.archivedAt === null` **and** `link.archivedAt === null` (see Section 14). Historical archived row preserved on edit/restore. | On **create** (or newly added row on edit): requires **both** `friend.archivedAt === null` **and** `link.archivedAt === null` (see Section 14). Historical archived row preserved on edit/restore. |
| Duplicate contributor in same expense | Allowed if distinct rows are intentional (e.g., two different payment modes for unspecified personal funds). | **Strictly rejected:** at most **one** `FRIEND_POOL` row per `(expenseId, contributorFriendId)` to prevent accidental double-entry and keep contributor history unambiguous. |
| Pool balance cap | **None** — never deducts from Cash Pool | `amountMinor <= availableMinor` (derived after excluding current expense's previous allocations on edit) |
| Effect on `payerFriendId` / `participants` / `balanceEngine` | **None** | **None** |
| `paymentMode` | `'CASH' | 'UPI' | 'CREDIT_CARD' | null` | `'CASH' | 'UPI' | 'CREDIT_CARD' | null` |
| `amountMinor` | Safe integer `MIN_AMOUNT_MINOR..MAX_AMOUNT_MINOR` | Safe integer `MIN_AMOUNT_MINOR..MAX_AMOUNT_MINOR` |

### 6.4 Contribution Mutation Validation
- **Create contribution:** Trip exists and is not archived; friend exists, is linked to trip, and **both** `friend.archivedAt === null` **and** `link.archivedAt === null` (Section 14); `amountMinor` valid positive integer; `currencyCode === trip.currencyCode`; valid `contributionDate` (`YYYY-MM-DD`); `paymentMethod` in `null | 'CASH' | 'UPI' | 'CREDIT_CARD'`; `notes` `null` or `<= 500` chars.
- **Update contribution:** Cannot move across trips or friends; if `amountMinor` is reduced, verify `newAvailableMinor >= 0` for that friend after recomputing inside the `'rw'` transaction (also reject if contribution is soft-deleted — restore first).
- **Soft-delete contribution:** Inside `'rw'` transaction, verify removing this contribution leaves `availableMinor >= 0` for that friend; reject with clear message showing committed spend vs. remaining contribution if insufficient.
- **Restore contribution:** Inside `'rw'` transaction, verify trip exists and friend exists; restoring only increases available balance (always safe for pool non-negativity).

---

## 7. Payment-Mode Rules

### 7.1 Authoritative Source & Consistency Validation (Finding D)
To make contradictory payment-mode information **impossible** for the same expense:

| Case | `expenseFundingAllocations` | `Expense.paymentMode` | `allocation.paymentMode` | Authoritative Source for Display & Reporting |
|---|---|---|---|---|
| **1. Ordinary expense (no pool/split funding)** | **0 rows** (CL-2) | `'CASH' | 'UPI' | 'CREDIT_CARD' | null` | N/A | **`Expense.paymentMode`** (`null` → `'UNSPECIFIED'` bucket in reports) |
| **2. Multi-contributor / mixed / allocation-funded expense** | **≥ 1 row** summing to `expense.totalAmountMinor` | **MUST be `null`** | Each row: `'CASH' | 'UPI' | 'CREDIT_CARD' | null` | **Allocation-level `paymentMode`**, attributing each `allocation.amountMinor` |

**Hard validation rules (enforced in domain, repository, and Backup v3 validator):**
- If `allocations.length > 0` **AND** `expense.paymentMode !== null`: **REJECT** with validation error: *"An expense with funding allocations must set expense-level paymentMode to null so payment-mode reporting cannot contradict allocation payment modes."*
- Exception: None — even if every allocation happens to use `'CASH'`, storing `Expense.paymentMode = null` keeps a single unambiguous source of truth. The UI summary badge cleanly collapses identical allocation modes to display `Cash` (or e.g. `Cash + UPI` when mixed).
- When migrating an expense from ordinary (with `Expense.paymentMode = 'UPI'`) to allocation-funded in `ExpenseForm`: the form seeds the initial allocation row's `paymentMode` from `'UPI'` and sets `Expense.paymentMode = null` on save.
- When removing all allocation rows to revert to an ordinary expense: the form promotes the single mode (if unambiguous) back to `Expense.paymentMode` (or `null` if mixed/blank).

### 7.2 Contribution Payment Method vs. Expense Payment Mode (Finding E)
These represent **two distinct real-world events** and MUST NEVER be conflated in code, labels, or reporting:

| Concept | Entity & Field | Meaning | Included in "By Payment Mode" Expense Report? |
|---|---|---|---|
| **Contribution payment method** | `CashPoolContribution.paymentMethod` | How a friend handed/transferred money **into** the trip Cash Pool (e.g., Pradeep sent ₹10,000 via UPI to Palani). | **NO** (shown only inside Cash Pool dashboard & contribution history) |
| **Expense / Allocation payment mode** | `Expense.paymentMode` (when 0 allocations) or `ExpenseFundingAllocation.paymentMode` (when ≥1 allocations) | How the vendor was **paid for an expense** (e.g., Goa Lunch ₹1,200 paid ₹700 Cash + ₹500 UPI). | **YES** |

- Neither field is the same type as `Settlement.paymentMethod` (`'UPI' | 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'OTHER'`), which stays completely untouched.
- Recording `UPI` on a contribution, expense, or allocation **never** triggers or auto-confirms a settlement.

### 7.3 Additive "By Payment Mode" Report (CL-6)
- Pure function in `src/domain/reports/tripReports.ts` (or companion helper called by `computeTripReports`):
  - Buckets: `'CASH'`, `'UPI'`, `'CREDIT_CARD'`, `'UNSPECIFIED'`.
  - Iterates active trip expenses (`deletedAt === null && currencyCode === trip.currencyCode`):
    - If `0` allocations: adds `expense.totalAmountMinor` to `expense.paymentMode ?? 'UNSPECIFIED'`, increments `expenseCount` by 1.
    - If `≥ 1` allocations: for each allocation, adds `allocation.amountMinor` to `allocation.paymentMode ?? 'UNSPECIFIED'`; tracks distinct `expenseId`s per bucket so mixed-mode expenses are counted accurately (annotated clearly in UI as e.g. *"Includes split-mode expenses"*).
  - Uses `BigInt` basis points (`toBasisPoints`) matching existing `CategorySpendSummary`.
  - Exposes `paymentModeTotalMatchesSpend = sum(buckets.totalMinor) === balanceSummary.totalSpentMinor` (additive invariant; never alters `categoryTotalMatchesSpend` or any existing field).
- Optional parameter `expenseFundingAllocations?: readonly ExpenseFundingAllocation[]` defaults to `[]` so **every existing caller and test of `computeTripReports` compiles and passes with zero changes**.

### 7.4 Migration & Explicit `null` Handling (Revision 3.1-3 & Finding I)
- **[VERIFIED]** `src/domain/backup/canonicalJson.ts:79–81` throws `CanonicalJsonError('Undefined values are not permitted in canonical JSON.')`.
- Therefore:
  - `Expense.paymentMode` is **required** (`ExpensePaymentMode | null`) in TypeScript — never optional (`?`), never `undefined`.
  - Dexie v3 migration explicitly writes `expense.paymentMode = null` (never omits or leaves `undefined`).
  - `DexieExpenseRepository.create` / `update` / `saveAtomic` always persist `paymentMode: resolvedPaymentMode ?? null` (explicit `null` own property); no `undefined` `paymentMode` may ever be persisted or exported.
  - **Backup v3** validator requires `paymentMode` as an **own property** (`hasOwnProperty`) on every `Expense`, rejecting a missing `paymentMode` field with `SCHEMA_VIOLATION` (`Missing required field "paymentMode"`) and rejecting `undefined`.
  - **Backup v2** validator uses `EXPENSE_V2_KEYS` (exact 13 keys — **rejects** `paymentMode` inside a v2 file), verifies native v2 checksum **first**, and **only after** both pass explicitly normalizes `paymentMode: null` on every expense in the runtime restore plan.

---

## 8. Calculator Design (Stage 2)

- **Pure engine (`src/domain/expenses/calculatorEngine.ts`):**
  - Zero DOM/React/Dexie imports. Zero `eval`, `new Function`, or dynamic code execution (compliant with `vercel.json` CSP `script-src 'self'`).
  - Tokenizing + shunting-yard parser enforcing standard operator precedence (`×`/`÷` before `+`/`−`).
  - **Exact `BigInt` rational arithmetic (`numerator: bigint`, `denominator: bigint > 0n`)** reduced by GCD where helpful to avoid runaway bit growth:
    - Guarantees exact decimal sums (`0.1 + 0.2 === 0.30`, `1250 + 850 + 300 === 2400.00`).
    - Exact decimal parsing (no IEEE-754 `parseFloat`).
    - Rejects expression lengths/tokens beyond safe bounds (e.g., max 64 chars / 32 tokens) to prevent memory DoS.
  - **Visible rounding rule for repeating division:**
    - Converts exact rational `p / q` to minor units with trip `currencyExponent` (`scale = 10n ** BigInt(exponent)`):
      - `scaledNum = p * scale`, `quotient = scaledNum / q`, `remainder = scaledNum % q`.
      - **Half-up rounding** (for positive values): if `remainder * 2n >= q`, round up by `1n`.
      - Sets `wasRounded: boolean = remainder !== 0n`.
    - When `wasRounded === true`, the Calculator display explicitly shows the exact/unrounded hint (e.g., `100 ÷ 3 = 33.3333…` → badge: **"Rounded half-up to ₹33.33"**) *before* the user taps **Use Result**.
  - **Validation:** Rejects division by zero, malformed expressions (trailing operator, double decimal `1.2.3`, empty), `NaN`/`Infinity`, negative or zero final results (since `MIN_AMOUNT_MINOR = 1`), and values `> MAX_AMOUNT_MINOR` (`99_999_999_999`).
- **UI component (`src/features/expenses/AmountCalculatorModal.tsx`):**
  - Triggered by an icon button beside the **Amount** input in `ExpenseForm.tsx` (both Add and Edit).
  - Mobile-friendly modal/bottom sheet (`role="dialog"`, `aria-modal="true"`, large buttons `min-h-[48px]`, accessible labels).
  - Supports: `+`, `−`, `×`, `÷`, decimal point, Clear (`C`), Backspace (`⌫`), Equals (`=`), chained calculations, **Use Result**, **Cancel/Close**, and physical keyboard input (`0–9`, `.`, `+ - * /`, `Enter`/`=`, `Backspace`, `Escape`).
  - Pre-seeds display from valid current `amountRaw`; **Use Result** inserts `formatMinorToInputString(resultMinor, trip.currencyExponent)` while leaving the field manually editable.
  - Preserves **every** other field in `ExpenseForm` (description, payer, participants, split method, custom shares, date, category, notes, payment mode, funding allocations).
  - Uses Stage 1 `useOverlayBackState`: pressing Back (browser or Android/PWA) while the calculator is open dismisses **only** the calculator overlay and returns focus to the Amount field.

---

## 9. Navigation and Back Behaviour (Stage 1 — Finding C)

Preserve the existing **hash router** (`src/app/routes.ts`) and all existing **6 top-level tabs**. No routing library is added; the audit proves a small helper module (`src/app/navigation.ts`) resolves every Back-navigation defect cleanly.

### 9.1 Five Distinct Navigation Channels & Deterministic History Algorithm (Revision 3.1-1)

#### History-Entry Identity Model (`src/app/navigation.ts`)
Every app-managed browser history entry carries a deterministic state object (stamped at app bootstrap via `replaceState` if missing so root always starts at `ssbIndex: 0`):
```ts
export interface SsbHistoryState {
  readonly ssbEntryId: string;       // Unique ID per pushed history entry (UUID or monotonic counter)
  readonly ssbIndex: number;         // Monotonic integer position along the session stack (0, 1, 2, ...)
  readonly ssbHash: string;          // Exact normalized hash stored at this slot
  readonly ssbOverlay: string | null; // Non-null only for ephemeral modal/sheet marker entries
}
```
- **Why Revision 3's `pushState` + `navigateReplace` was flawed:** Calling `pushState` after `popstate` **truncates** forward slots and inserts a cloned form entry on top of the original destination slot; then calling `navigateReplace(pendingTargetHash)` on **Discard** leaves `[..., origDest, dupDest]` — a duplicate entry right next to itself.
- **Corrected Algorithm (`history.go(-delta)`, zero truncation, zero duplicates):**
  - While a dirty form owns entry `formEntry = { ssbEntryId, ssbIndex, ssbHash }`, track two refs:
    - `internalGuard: { mode: 'RESTORING_FORM' | 'ALLOW_DISCARD_TRAVERSAL'; expectEntryId: string } | null`
    - `pendingTraversal: { delta: number; targetEntryId: string; targetHash: string } | null`
  - **The Discard Confirmation dialog renders purely in React state** (it MUST **NOT** push an `ssbOverlay` history entry, so stack slots stay intact).
  - On `popstate(event)`:
    1. Read `next = event.state as Partial<SsbHistoryState> | null`.
    2. If `internalGuard !== null && next?.ssbEntryId === internalGuard.expectEntryId`: consume `internalGuard = null`, sync React `hash` to `next.ssbHash`, and **return** (zero loop!).
    3. If `next?.ssbOverlay` was popped off directly above `formEntry` (`previousEntry.ssbOverlay !== null && next?.ssbEntryId === formEntry.ssbEntryId`): dismiss **only** the topmost overlay and keep the dirty form open (same-hash transition handled by `ssbEntryId`, **not** string equality).
    4. If `isDirty` and `next?.ssbEntryId !== formEntry.ssbEntryId`:
       - **Tracked in-app entry (`typeof next?.ssbIndex === 'number'`):**
         - Compute exact `delta = next.ssbIndex - formEntry.ssbIndex` (negative for Back, positive for Forward; handles `-2`/`-3` rapid multi-Back).
         - If `pendingTraversal === null`, store `pendingTraversal = { delta, targetEntryId: next.ssbEntryId, targetHash: next.ssbHash }` *(keeps the first intended destination on accidental rapid repeat Back, preventing double-discard)*.
         - Set `internalGuard = { mode: 'RESTORING_FORM', expectEntryId: formEntry.ssbEntryId }`.
         - Call **`window.history.go(-delta)`** — returns the cursor to the **exact original `formEntry` slot** without pushing, cloning, or truncating any entry!
         - Open the React `ConfirmDialog` (**Keep Editing** / **Discard**).
       - **Untracked / external entry fallback (`typeof next?.ssbIndex !== 'number'`):**
         - Cannot safely compute `delta` without risking jumping off-origin. Fall back once to `pushState(formEntry, '', formEntry.ssbHash)` with `untrackedOrigin: true`, save `pendingExternalHash`, and on **Discard** call `navigateReplace(pendingExternalHash)`. (Documented honestly: browsers cannot delete a cross-origin entry outside our SPA.)
  - On **Keep Editing:** clear `pendingTraversal = null`, close `ConfirmDialog`. Stack and form values stay untouched at `formEntry`.
  - On **Discard:** set `isDirty = false`, capture `target = pendingTraversal`, clear `pendingTraversal = null`, set `internalGuard = { mode: 'ALLOW_DISCARD_TRAVERSAL', expectEntryId: target.targetEntryId }`, and call **`window.history.go(target.delta)`** — lands on the **exact original destination slot** with **zero duplicates**!

#### Five Distinct Navigation Channels
| Channel | Required Behaviour | Exact Mechanism |
|---|---|---|
| **1. In-app navigation** (tabs, links, Cancel, UI Back, trip dropdown) | Tabs & trip dropdowns **replace** (`replaceState`, keeping `ssbIndex` & minting updated `ssbHash`). Drill-down **pushes** (`ssbIndex + 1`, new `ssbEntryId`). Same-hash no-op. Dirty form intercepts *before* calling history API and opens `ConfirmDialog`. | `navigatePush`, `navigateReplace`, `navigateBackOrFallback` + `requestNavigation` |
| **2. Browser Back / Forward (`popstate`)** | `popstate` cannot be cancelled after firing. Uses `history.go(-delta)` restoration above for zero duplicates and zero loops. | `useUnsavedChangesGuard` with `ssbEntryId` / `ssbIndex` |
| **3. Android / PWA Back (where supported)** | Shares the exact `popstate` stack for nested screens, overlays, and dirty forms. At root (`#/trips`, `ssbIndex === 0`, no overlay, clean), Back exits naturally. | Never push trap entries at root. **[ASSUMPTION / PLATFORM LIMIT]** OS exit gestures with empty history cannot be intercepted. |
| **4. Modal & bottom-sheet dismissal** (Calculator, Share dialog) | Pushes `{ ssbEntryId, ssbIndex: cur + 1, ssbHash, ssbOverlay: key }`. Back pops **only** the topmost overlay (even when `ssbHash` matches the underlying form!). Button close pops via `history.back()` only if `history.state?.ssbOverlay === key`. | `useOverlayBackState` (guarded against double-pop) |
| **5. Page unload / refresh / tab close** | Warns user via native browser prompt when `isDirty === true`. | `beforeunload` listener attached only while dirty. React dialogs **cannot** replace native `beforeunload`. |

#### Explicit History-Stack Examples *(cursor marked with `▲`)*
1. **Clean form navigation** (drill-down → save/cancel):
   - Start: `[e0:#/trips(0), e1:#/expenses/trip/t1(1)]▲`
   - Tap Add Expense (`push`): `[e0:#/trips(0), e1:#/expenses/trip/t1(1), e2:#/expenses/trip/t1/new(2)]▲`
   - Tap Back / Cancel (clean, `history.back()`): `[e0:#/trips(0), e1:#/expenses/trip/t1(1)]▲, e2`
   - Result: Single `e1`, exact stack depth, zero duplicates.
2. **Dirty form + browser Back + Keep Editing:**
   - Start: `[e0:#/trips(0), e1:#/expenses/trip/t1(1), e2:#/expenses/trip/t1/new(2, DIRTY)]▲`
   - User presses Browser Back → fires `popstate(e1, idx=1)`, `delta = -1`.
   - Guard calls `history.go(+1)` → restores: `[e0(0), e1(1), e2(2, DIRTY)]▲` (opens `ConfirmDialog`).
   - User taps **Keep Editing** → closes dialog; stack remains `[e0(0), e1(1), e2(2, DIRTY)]▲`. Form state 100% preserved, zero loop.
3. **Dirty form + browser Back + Discard:**
   - From dialog state above (`pendingTraversal = { delta: -1, targetEntryId: 'e1' }`):
   - User taps **Discard** → sets `isDirty = false`, `internalGuard = ALLOW_DISCARD_TRAVERSAL(e1)`, calls `history.go(-1)`.
   - Result: `[e0:#/trips(0), e1:#/expenses/trip/t1(1)]▲, e2:#/expenses/trip/t1/new(2)` — **cursor is on ORIGINAL `e1`; ZERO duplicate `#/expenses/trip/t1` entry exists.**
4. **Dirty form + repeated Back presses:**
   - Start: `[e0:#/trips(0), e1:#/expenses/trip/t1(1), e2:#/expenses/trip/t1/new(2, DIRTY)]▲`
   - User mashes Back twice rapidly → arrives at `e0(0)`, `delta = -2`.
   - Guard calls `history.go(+2)` → restores `[e0(0), e1(1), e2(2, DIRTY)]▲`, saves `pendingTraversal = { delta: -2, targetEntryId: 'e0' }` (or keeps existing `pendingTraversal` if dialog was already open).
   - **Keep Editing** stays at `e2(2)`; **Discard** runs `history.go(-2)` → lands cleanly on `e0(0)` with **zero duplicates and zero loop**.
5. **Dirty form + Forward navigation:**
   - Start (user previously came back from `e2` cleanly, or edited an older form slot `e1`): `[e0:#/trips(0), e1:#/expenses/trip/t1/new(1, DIRTY)]▲, e2:#/expenses/t9(2)`
   - User presses Browser Forward → `popstate(e2, idx=2)`, `delta = +1`.
   - Guard calls `history.go(-1)` → restores `[e0(0), e1(1, DIRTY)]▲, e2(2)` (`e2` preserved intact!).
   - **Keep Editing** stays at `e1(1)`; **Discard** runs `history.go(+1)` → lands on original `e2(2)`, **zero duplicates**.
6. **Overlay open above a dirty form (same-hash, different state):**
   - Start: `[e0:#/trips(0), e1:#/expenses/trip/t1/new(1, DIRTY, overlay=null)]▲`
   - User opens Calculator → `push`: `[e0(0), e1(1, DIRTY, overlay=null), e2:#/expenses/trip/t1/new(2, overlay='calculator')]▲`
   - User presses Browser Back → `popstate(e1, idx=1, overlay=null)` (same hash as `e2`, different `ssbEntryId` & `ssbOverlay`!).
   - Handler closes **only** Calculator; dirty-form guard is **NOT** triggered; form state stays intact at `e1(1)`. Pressing Back *again* now invokes Example 2.

#### Testable Acceptance Criteria (Navigation — Stage 1)
- Stack length and `ssbEntryId` sequence after **Dirty + Back + Discard** match the original stack **identically** (zero duplicate hash entries).
- Simulated Back × 2 and Back + immediate Back never fire > 1 restoration call per `popstate` (zero recursive loop; `ConfirmDialog` renders once).
- **Dirty + Forward + Keep Editing** leaves forward entry intact; **Dirty + Forward + Discard** navigates to that exact forward entry.
- **Same-hash overlay open → Back** closes only the overlay without opening the Discard dialog.
- **Root `#/trips` (`ssbIndex === 0`, clean)** performs zero `pushState`/`go` calls on Back (natural exit).

### 9.2 Route Map & Deterministic Back Table
- **6 preserved top-level tabs (`replace`):** `#/trips`, `#/expenses`, `#/balances`, `#/settlements`, `#/reports`, `#/backup`.
- **Preserved nested routes:** `#/friends`, `#/trips/:tripId`, `#/expenses/trip/:tripId`, `#/expenses/:expenseId`, `#/balances/trip/:tripId`, `#/settlements/trip/:tripId`, `#/reports/trip/:tripId`, `#/share/:token`.
- **New routes:**
  - `#/expenses/trip/:tripId/new` *(Stage 1 — replaces local `showCreateForm`)*
  - `#/expenses/:expenseId/edit` *(Stage 1 — replaces local `editing`)*
  - `#/cash-pool/trip/:tripId` *(Stage 5 — entered from Trip Detail)*
  - `#/cash-pool/trip/:tripId/contributor/:friendId` *(Stage 5)*

| Screen | Back Destination (when `ssbDepth === 0` / deep link) |
|---|---|
| Add Expense | `#/expenses/trip/:tripId` |
| Edit Expense | `#/expenses/:expenseId` |
| Expense Details | `#/expenses/trip/:tripId` |
| Expense List | `#/trips/:tripId` |
| Cash Pool Contributor Detail | `#/cash-pool/trip/:tripId` |
| Cash Pool Dashboard | `#/trips/:tripId` |
| Trip Dashboard | `#/trips` |
| Trips List (root) | Natural browser/PWA exit (no trap) |

### 9.3 Additional Verified Stage 1 Fixes
- Fix `AppShell.tsx:178–194` `retryLazyRoute` so every lazy route has an explicit `else if` branch (never silently falling through to `settlements`).
- Fix `ExpensesView.tsx` (and sibling `BalancesView`, `SettlementsView`, `ReportsView`) so `activeTripId` switching uses `navigateReplace` and avoids duplicate/stale reload races during rapid Back navigation.
- Replace stale copy in `TripDetailView.tsx` (`"Balances, settlements, and reports arrive in milestones M4–M5."`) only if approved as part of Stage 1/5 polish.

---

## 10. Backup v3 Compatibility

### 10.1 Separate Store-Name Constants & Envelope Identity (CL-5)
In `src/domain/backup/backupV2Types.ts` (keep filename to avoid unnecessary churn, or export cleanly):
```ts
export const BACKUP_FORMAT_ID = 'smart-split-bills-backup' as const;
export const BACKUP_V2_SCHEMA_VERSION = 2 as const;
export const BACKUP_V3_SCHEMA_VERSION = 3 as const;
export const BACKUP_SCHEMA_VERSION = 3 as const; // Default export version

export const BACKUP_V2_STORE_NAMES = [
  'categories', 'trips', 'friends', 'tripFriends',
  'expenses', 'expenseParticipants', 'settlements',
] as const; // exact 7 stores

export const BACKUP_V3_STORE_NAMES = [
  ...BACKUP_V2_STORE_NAMES,
  'cashPoolContributions',
  'expenseFundingAllocations',
] as const; // exact 9 stores
```
Keep existing `BACKUP_STORE_NAMES` aliased to `BACKUP_V3_STORE_NAMES` **only** where callers explicitly represent the current v3 export/UI schema; update all v2-specific validators and tests to reference `BACKUP_V2_STORE_NAMES` explicitly.

### 10.2 Strict Version-Branched Validation
| Version | Accepted? | Exact Schema Rules | Post-Validation Normalization |
|---|---|---|---|
| **v1** | **NO** | Rejected with `LEGACY_V1_UNSUPPORTED` (unchanged). | N/A |
| **v2** | **YES** (strict backward compat) | - Exact **7** stores (`BACKUP_V2_STORE_NAMES`).<br>- Exact **13-key `EXPENSE_V2_KEYS`** (**rejects** `paymentMode` inside v2 files!).<br>- SHA-256 verified over the **original unmodified v2 payload**.<br>- Existing split rules + `calculateTripBalances` zero-sum check. | **After** v2 validation & checksum pass, normalize in memory into a 9-store `ValidatedRestorePlan` (`backupSchemaVersion: 2` preserved as `sourceBackupSchemaVersion` metadata, `cashPoolContributions: []`, `expenseFundingAllocations: []`, `expense.paymentMode: null`). Preview UI warns: *"Legacy Backup v2 — Cash Pool stores will be restored empty (0 records)."* |
| **v3** | **YES** | - Exact **9** stores (`BACKUP_V3_STORE_NAMES`).<br>- Exact **14-key `EXPENSE_V3_KEYS`** (requires own `paymentMode: 'CASH' | 'UPI' | 'CREDIT_CARD' | null`; rejects missing key or `undefined`).<br>- Exact keys on `CashPoolContribution` (11 keys) and `ExpenseFundingAllocation` (9 keys).<br>- SHA-256 verified over original v3 payload (`sorted-keys-utf8-no-ws-v1`). | Ready directly for Phase 2 9-store atomic replace. |

### 10.3 Backup v3 Integrity Rules (Referential & Financial)
- Limits preserved: 25 MB file size (checked before `file.text()`), 100,000 total records, 50,000 per store.
- **CashPoolContribution checks:** unique `id`; `tripId` exists; `friendId` exists (and linked to trip via `tripFriends` or legacy `friend.tripId`); `amountMinor` safe integer in `MIN..MAX`; `currencyCode === trip.currencyCode`; valid `contributionDate` (`YYYY-MM-DD`); valid `paymentMethod` (`null | 'CASH' | 'UPI' | 'CREDIT_CARD'`); `notes` `null` or `<= 500` chars; valid ISO UTC `createdAt`/`updatedAt`; `deletedAt` `null` or valid ISO UTC.
- **ExpenseFundingAllocation checks:** unique `id`; `expenseId` exists; `tripId === expense.tripId`; `amountMinor` safe integer in `MIN..MAX`; `paymentMode` (`null | 'CASH' | 'UPI' | 'CREDIT_CARD'`); valid ISO UTC timestamps;
  - `FRIEND_POOL`: `contributorFriendId` non-null, references existing `Friend` belonging to trip; no duplicate `(expenseId, contributorFriendId)` among `FRIEND_POOL` rows.
  - `PERSONAL`: `contributorFriendId` is `null` OR references an existing `Friend` belonging to trip.
- **Cross-store financial invariants:**
  1. Existing `calculateTripBalances` zero-sum invariants still pass 100%.
  2. For every expense with `>= 1` allocation row: `sum(allocation.amountMinor) === expense.totalAmountMinor` AND `expense.paymentMode === null` (Finding D).
  3. For every trip & friend: derived pool `availableMinor >= 0` (active contributions minus `FRIEND_POOL` allocations on active expenses).
  4. Duplicate composite keys rejected; prototype-pollution keys (`__proto__`, `constructor`, `prototype`) rejected.

### 10.4 Atomic Export & Phase 2 Replacement
- **Export (`backupExporter.ts`):** Single read-only `'r'` tx reading all **9** stores; closes tx; sorts every array by `id` (UTF-16 code-unit ascending); writes explicit `null` for optional fields; computes canonical SHA-256.
- **Phase 2 Replace (`restoreService.ts`):** Single 9-store `'rw'` tx:
  - Clear child → parent: `expenseFundingAllocations`, `expenseParticipants`, `cashPoolContributions`, `settlements`, `expenses`, `tripFriends`, `friends`, `trips`, `categories`.
  - `bulkAdd` parent → child: `categories`, `trips`, `friends`, `tripFriends`, `expenses`, `cashPoolContributions`, `expenseParticipants`, `expenseFundingAllocations`, `settlements`.
  - Verify exact counts for all 9 stores inside the transaction before commit; abort on any mismatch.

---

## 11. Recovery DB v1 Compatibility (Finding F)

- Database name (`smart-split-bills-recovery-db`) and `RECOVERY_SCHEMA_VERSION = 1` remain **unchanged** (no migration needed on Recovery DB!).
- **`RecoverySnapshotV1` discriminated union** in `src/domain/backup/recoveryTypes.ts`:
  - `RecoverySnapshotV1FromDexieV2`: `sourceDexieSchemaVersion: 2`, `recordCounts` & `data` have exact **7** keys (`BACKUP_V2_STORE_NAMES`).
  - `RecoverySnapshotV1FromDexieV3`: `sourceDexieSchemaVersion: 3`, `recordCounts` & `data` have exact **9** keys (`BACKUP_V3_STORE_NAMES`).
- `validateRecoverySnapshotStructure` branches strictly on `raw.sourceDexieSchemaVersion`:
  - `2` → exact 7-key validation (`BACKUP_V2_STORE_NAMES`).
  - `3` → exact 9-key validation (`BACKUP_V3_STORE_NAMES`).
  - Any other value (e.g., `1`, `4`, `'2'`, `null`) → **rejected**.
  - Mismatches (e.g., version `2` with 9 keys, or version `3` with 7 keys) → **rejected**.

### 11.1 Mandatory 7-Step Legacy v2 Recovery Replay Protocol
When `replayRecoverySnapshot` executes against a valid active barrier holding a legacy `sourceDexieSchemaVersion: 2` snapshot:

1. **Validate original 7-store snapshot structure** using `BACKUP_V2_STORE_NAMES` (exact keys, record counts match array lengths, status is `'READY'` or `'FAILED'`, matching `activeRestoreId`/`activeSnapshotId`).
2. **Validate original SHA-256 checksum *before* normalization** via `computeRecoverySnapshotChecksum(snapshot)` (omits top-level `['integrity', 'status']`). Reject immediately on mismatch without touching production DB.
3. **Never mutate the stored original snapshot.** The record in `recoveryDb.snapshots['latest']` stays byte-exact as the original 7-store v2 snapshot until finalization marks `status: 'COMPLETED'`.
4. **Normalize only the runtime restore plan** in memory: build and validate a synthetic **v2** envelope (`backupSchemaVersion: 2`, 7 stores, 13-key expenses) + verify its envelope SHA-256; **only after** v2 validation passes, produce an in-memory 9-store target plan (`expense.paymentMode = null`, `cashPoolContributions = []`, `expenseFundingAllocations = []`).
5. **Validate the normalized 9-store replacement** against the v3 validator (plus `calculateTripBalances` and `cashPoolEngine` non-negative invariants) and compute `expectedDataDigest` over the sorted 9-store target.
6. **Execute Phase 2 (9-store atomic `'rw'` replace) + Phase 3 independent read-back & integrity verification** (read all 9 stores in a fresh `'r'` tx, verify counts, verify `postDigest === expectedDataDigest`, validate synthetic v3 envelope + financial/pool invariants).
7. **Failure / interruption safety:** On **any** failure in Steps 1–6 or Finalization, mark snapshot `FAILED` (if applicable) **while retaining the active restore barrier** (`activeRestore: true`) and never incrementing `restoreGeneration`. Only inside the atomic finalization `'rw'` tx (`[snapshots, meta]`) — after Phase 3 commits and verifies — is the barrier cleared, `restoreGeneration` incremented, and `status: 'COMPLETED'` persisted. `localStorage` mirror cache is updated **only after** finalization commits.

- **New pre-restore snapshots** written by `executeFullReplacementRestore` on Dexie v3 always capture all 9 stores with `sourceDexieSchemaVersion: 3`.
- **Test fixture requirement:** Legacy replay tests MUST use **genuine 7-store v2 snapshot fixtures** (exact 13-key expenses, zero `cashPoolContributions`/`expenseFundingAllocations` keys, real computed SHA-256) — never mock or strip a v3 snapshot hastily.

---

## 12. Rollback and Data-Preservation Strategy (Finding B — CRITICAL)

### 12.1 Core Truth (No False Claims)
- **A Git rollback (or Vercel redeployment of the previous v2 commit) does NOT downgrade an existing user's IndexedDB database from schema version 3 back to version 2.**
- **The previous v2 application CANNOT open a Dexie v3 database.** When Dexie v2 calls `open()` on an IndexedDB database already at `version = 3`, IndexedDB throws `VersionError: The requested version (2) is less than the existing version (3).` — locking upgraded users out until a v3+ bundle loads.
- **A Backup v2 export CANNOT preserve Cash Pool data**, because Backup v2 rejects unknown stores and `Expense.paymentMode`.

### 12.2 Realistic Rollback & Release Compatibility Strategy
1. **Before releasing v3 (mandatory owner release gate):**
   - Instruct users (or prompt via Backup notice in the release notes) to export a **Backup v2** JSON before upgrading — this is their last clean pre-v3 snapshot if they ever intentionally wipe browser storage to revert to v2.
   - Verify Dexie `v2 → v3` upgrade and legacy 7-store Recovery replay in staging/preview using a realistic v2 seed database.
   - Test with an active service worker update (`sw.js`) so old tabs never run stale code against a newly migrated v3 DB.
2. **If a defect is found in production *after* users have upgraded to v3:**
   - **Never blindly roll back Vercel to the v2 build** for general users — doing so causes `VersionError` lockouts for every upgraded browser.
   - **Option 1 (Preferred — Forward Fix):** Keep the v3 schema intact and deploy a patched v3.x hotfix (e.g., disabling a faulty UI flow while keeping `schema.ts` at version 3 and `CURRENT_SCHEMA_VERSION = 3`).
   - **Option 2 (Emergency UI Kill-Switch):** Hide/disable Cash Pool *creation* controls in a v3.x hotfix while retaining full read access, Dexie v3 schema, and Backup v3 export so **zero** user-created Cash Pool data is lost.
   - **Option 3 (Last-Resort Manual Downgrade — only if v3.x cannot be repaired):**
     1. Deploy a minimal v3 utility build allowing users to **export Backup v3 (full fidelity)** *and* optionally **export Backup v2-compatible ledger data** (with an explicit warning dialog that Cash Pool contributions, funding allocations, and expense payment modes are omitted from v2 exports).
     2. Only after user verifies their saved backup files locally, clear site storage / delete `smart-split-bills-db` and `smart-split-bills-recovery-db`, load the v2 app, and import the v2-compatible file.
3. **Stage-by-stage Git rollback boundaries (pre-production / development):**
   - **Stages 1 & 2** touch **zero** DB schema — safe for instant Git revert at any time.
   - **Stages 3, 4, 5** introduce Dexie v3 — reverting in development requires deleting the test browser's IndexedDB (`smart-split-bills-db`) or keeping schema v3 forward-compatible.
4. **Release compatibility rule:** Once any production user loads Dexie v3, `CURRENT_SCHEMA_VERSION` MUST remain `>= 3` forever. Any future changes use additive version `4+`.

---

## 13. Firebase / Cloud Isolation

- **[VERIFIED] Authoritative & Frozen:** All Firebase and cloud-sharing files remain **100% untouched**:
  - `src/data/firebase/firebaseApp.ts`, `authService.ts`, `firestoreErrors.ts`
  - `src/data/cloud/cloudMappers.ts`, `cloudSyncSchema.ts`, `cloudTripService.ts`, `shareToken.ts`
  - `src/features/cloud/CloudAccountPanel.tsx`, `ShareTripDialog.tsx`, `SharedTripView.tsx`
  - `firebase-applet-config.json` (`map-radius-171505` / `ai-studio-fa9228e4-a9b0-4100-b108-a03f27448fee`), `firestore.rules`, `DRAFT_firestore.rules`, `firebase-blueprint.json`, `.env.example`
- **[VERIFIED]** `src/data/cloud/cloudMappers.ts` constructs explicit DTOs (`CloudExpensePayload`, `CloudSettlementPayload`, `PublicTripProjection`, `SharedFriendProjection`, etc.) — optional `Expense.paymentMode` and the two new Dexie stores do **not** leak into Firestore writes or break existing cloud sync compilation.
- **Strictly Local-Only Data (NOT Cloud-Synchronized):**
  - `cashPoolContributions` — local IndexedDB + Backup v3 only.
  - `expenseFundingAllocations` — local IndexedDB + Backup v3 only.
  - `Expense.paymentMode` & allocation `paymentMode` — local IndexedDB + Backup v3 only.
- **Mandatory UI Honesty Rule (Stage 5):** Cash Pool screens and Trip Detail Share notes must clearly state: *"Cash Pool contributions, funding allocations, and expense payment modes are stored locally on this device (and in Backup v3 exports). They are not included in shared cloud links."*

---

## 14. Archived Friend Handling (Revision 3.1-4 & Finding G)

### Verified Current Distinction: `Friend.archivedAt` vs. `TripFriend.archivedAt`
- **[VERIFIED]** `Friend.archivedAt` (`src/domain/entities/types.ts:88`): **Global friend archive flag.** Set by `DexieFriendRepository.archive(id)` (`dexieRepositories.ts:305–325`) and cleared by `restore(id)`. Currently enforced by `addToTrip`, `expense.create`, `expense.saveAtomic` (when `!existing`), and `settlement.create` / `save`.
- **[VERIFIED]** `TripFriend.archivedAt` (`src/domain/entities/types.ts:101`): **Per-trip membership archive flag.** Exists in the Dexie `tripFriends` store, Backup v2 schema, and cloud link projection (`cloudMappers.ts:36`), **but is currently never set by any repository method** — `DexieFriendRepository` has **no** `removeFromTrip` or `archiveTripLink` feature.
- **[PROPOSED] Scope rule:** Revision 3.1 does **NOT** introduce any new friend-management or remove-from-trip UI/method. However, **all new Cash Pool and funding eligibility checks require BOTH `friend.archivedAt === null` AND `link.archivedAt === null`** (defense-in-depth so future per-trip archiving automatically works safely without modifying Cash Pool rules).

### Exact Eligibility Matrix for New vs. Historical Cash Pool & Funding Records
| Operation / Record | `friend.archivedAt === null` **AND** `link.archivedAt === null` | Either `friend.archivedAt !== null` **OR** `link.archivedAt !== null` |
|---|---|---|
| **New** `CashPoolContribution` | **ALLOWED** (assuming active trip & valid inputs) | **BLOCKED** — clear error stating whether friend is archived globally or inactive in trip |
| **New** `FRIEND_POOL` allocation (Create Expense, or newly added contributor on Edit) | **ALLOWED** (if `availableMinor` sufficient) | **BLOCKED** |
| **New** identified `PERSONAL` allocation (`contributorFriendId !== null`, on Create or newly added on Edit) | **ALLOWED** | **BLOCKED** (same consistency rule as payer/participant/contributor) |
| **New** unspecified `PERSONAL` allocation (`contributorFriendId === null`) | **ALLOWED** | **ALLOWED** (no friend referenced) |
| **Historical** contributions & allocations already persisted | Intact, valid, auditable | **Intact, valid, auditable** — never deleted, reassigned, or rewritten; displayed with **Archived** badge |
| **Editing / restoring** an existing expense keeping an already-attached archived friend's allocation | **ALLOWED** (if `availableMinor >= 0`) | **ALLOWED** to preserve historical record (if `availableMinor >= 0` still holds) |
| **Updating / soft-deleting** a historical contribution of an archived friend | **ALLOWED** only if remaining `availableMinor >= 0` | **ALLOWED** only if remaining `availableMinor >= 0` (notes edit always allowed) |

---

## 15. Mutation Coordinator Audit (Finding H)

### 15.1 Critical Verified Finding: `shared` Web Lock vs. Dexie `'rw'` Store Scopes
- **[VERIFIED]** `src/data/coordination/ledgerCoordinator.ts:175`: `runCoordinatedMutation` acquires `ssb-ledger-mutation` with **`{ mode: 'shared' }`**.
  - This **blocks** ordinary mutations during an `exclusive` Backup Restore / Recovery Replay (`mode: 'exclusive', ifAvailable: true`).
  - It does **NOT** mutually exclude two ordinary mutations running simultaneously in two tabs (e.g., Tab A spending Vijay's last ₹700 while Tab B soft-deletes Vijay's contribution or creates another expense)!
- **What actually prevents concurrent overspending:** **Overlapping IndexedDB `'rw'` object-store transaction scopes.** Per the IndexedDB specification, two `'rw'` transactions sharing at least one store are strictly serialized by the browser engine.

### 15.2 Complete Audited Mutation Table (`18` Existing + `4` New = `22` Ordinary + `2` Exclusive)
| # | Operation Name | File | Coordinator Mode | Required Dexie `'rw'` Store Scope (v3) | Notes / Gap Fixed |
|---|---|---|---|---|---|
| 1 | `trip.create` | `dexieRepositories.ts` | `shared` | `[trips]` | Unchanged |
| 2 | `trip.update` | `dexieRepositories.ts` | `shared` | `[trips, expenses, settlements, cashPoolContributions]` | **Expanded (CL-4):** lock `cashPoolContributions` for currency lock check |
| 3–8 | `friend.create`, `friend.update`, `friend.archive`, `friend.restore`, `friend.addToTrip`, `friend.createAndAddToTrip` | `dexieRepositories.ts` | `shared` | Existing (`friends` / `trips, friends, tripFriends`) | Unchanged |
| 9 | `expense.create` | `dexieRepositories.ts` | `shared` | `[trips, friends, tripFriends, categories, expenses, expenseParticipants, cashPoolContributions, expenseFundingAllocations]` | **Expanded:** validates & writes allocations atomically |
| 10 | `expense.update` | `dexieRepositories.ts` | `shared` | `[trips, friends, tripFriends, categories, expenses, expenseParticipants, cashPoolContributions, expenseFundingAllocations]` | **Expanded:** releases old allocations before validating replacement |
| 11 | `expense.softDelete` | `dexieRepositories.ts` | `shared` | `[expenses, cashPoolContributions, expenseFundingAllocations]` | **Expanded:** serializes against concurrent contribution edits reading `expenses` |
| 12 | `expense.restore` | `dexieRepositories.ts` | `shared` | `[trips, friends, tripFriends, expenses, cashPoolContributions, expenseFundingAllocations]` | **Expanded:** revalidates all `FRIEND_POOL` allocations inside `'rw'` tx |
| 13 | `expense.saveAtomic` | `dexieRepositories.ts` | `shared` | `[trips, friends, tripFriends, categories, expenses, expenseParticipants, cashPoolContributions, expenseFundingAllocations]` | **Expanded (CL-3):** optional `fundingAllocations` + invariant guard |
| 14–17 | `settlement.create`, `settlement.softDelete`, `settlement.restore`, `settlement.save` | `dexieRepositories.ts` | `shared` | Existing | Unchanged |
| 18 | `database.ensureSeedCategories` | `schema.ts` | `shared` | `[categories]` | Unchanged |
| 19 | `cashPool.createContribution` *(NEW)* | `dexieRepositories.ts` | `shared` | `[trips, friends, tripFriends, cashPoolContributions]` | Checks active trip, active trip friend, currency match |
| 20 | `cashPool.updateContribution` *(NEW)* | `dexieRepositories.ts` | `shared` | `[trips, friends, tripFriends, expenses, cashPoolContributions, expenseFundingAllocations]` | Reads `expenses` + allocations so reduction cannot drop below ₹0 |
| 21 | `cashPool.softDeleteContribution` *(NEW)* | `dexieRepositories.ts` | `shared` | `[expenses, cashPoolContributions, expenseFundingAllocations]` | Verifies remaining available balance `>= 0` |
| 22 | `cashPool.restoreContribution` *(NEW)* | `dexieRepositories.ts` | `shared` | `[trips, friends, cashPoolContributions]` | Re-verifies trip/friend exist |
| E1 | `backup.fullReplacementRestore` | `restoreService.ts` | `exclusive` (`ifAvailable: true`) | All 9 stores (single Phase 2 `'rw'` tx) + recovery DB txs | Unchanged count of 4 `'rw'` txs in `restoreService.ts` |
| E2 | `backup.recoveryReplay` | `restoreService.ts` | `exclusive` (`ifAvailable: true`) | All 9 stores (single Phase 2 `'rw'` tx) + recovery DB txs | Dual 7-store & 9-store replay |

- **Static audit update (`tests/unit/coordinationCoverageAudit.test.ts`):** Update `EXPECTED_COORDINATED_OPERATIONS` (`18 → 22`), `ordinaryRwCount` (`18 → 22`), `PRODUCTION_STORES_PATTERN` (`7 → 9` stores), `CURRENT_SCHEMA_VERSION` (`2 → 3`), and add assertions verifying `expense.create/update/restore/saveAtomic` and `cashPool.updateContribution/softDeleteContribution` include `cashPoolContributions`, `expenseFundingAllocations`, and `expenses` in their `'rw'` transaction scopes (not just counting ops!).

---

## 16. Security and Data-Integrity Risks

| Risk | Severity | Mitigation |
|---|---|---|
| **Dexie v3 downgrade lockout (`VersionError`)** | **Critical** | Never roll back to v2 bundle after users upgrade; pre-release Backup v2 recommendation + forward-fix / kill-switch strategy (Section 12). |
| **IndexedDB `null` compound-index silent omission** | **Critical** | Zero nullable fields in compound indexes on new v3 stores; explicit tests inserting/querying `deletedAt: null` and `contributorFriendId: null`. |
| **Legacy 7-store Recovery Snapshot lockout** | **Critical** | Discriminated `RecoverySnapshotV1` (`2 | 3`), native SHA-256 verification before in-memory normalization, genuine 7-store fixture replay tests, Stage 4 hard gate before Stage 5. |
| **Concurrent cross-tab Cash Pool overspend** | **High** | Overlapping Dexie `'rw'` store scopes `[expenses, cashPoolContributions, expenseFundingAllocations]` + shared Web Lock `ssb-ledger-mutation`. |
| **Contradictory `Expense.paymentMode` vs. allocations** | **High** | Strict domain/repo/Backup v3 rejection if `allocations.length > 0 && expense.paymentMode !== null`. |
| **`canonicalJson.ts` crash on `undefined` `paymentMode`** | **High** | Migration + repos write explicit `null`; Backup v3 rejects missing key. |
| **Calculator injection / floating-point drift / DoS** | **Medium** | Pure `BigInt` rational shunting-yard parser, token/length cap, zero `eval`/`new Function`, CSP-compliant. |
| **Prototype pollution / forged backups** | **Medium** | Existing `FORBIDDEN_KEYS`, `checkExactKeys`, 25 MB / 100k / 50k caps, SHA-256 (integrity only — not authenticity). |
| **Infinite `popstate` loop on dirty form guard** | **Medium** | `isRestoringRef` + `allowNextPopRef` guards + unit tests simulating repeated Back presses. |
| **Android PWA root Back exit** | **Low (Platform Limit)** | Document honestly; allow natural exit at root `#/trips`. |
| **Local-only visibility surprise for users** | **Low** | Explicit UI disclosure that Cash Pool, allocations, and payment modes are not synced to Firestore / share links. |

---

## 17. Six-Stage Implementation Plan

> **NO stage is authorized by this document.** Each stage begins only after separate owner authorization and ends with verification checks, `git diff` review (confirming zero Firebase changes), and a stage completion report.

### Stage 1 — Back Navigation & Unsaved-Form Protection
- **Scope:** Create `src/app/navigation.ts` (`navigatePush`, `navigateReplace`, `navigateBackOrFallback`, `useUnsavedChangesGuard`, `useOverlayBackState`); promote Add/Edit Expense to routes (`#/expenses/trip/:tripId/new`, `#/expenses/:expenseId/edit`); fix `AppShell.tsx` `retryLazyRoute` fallback bug; convert tab/trip-dropdown switches to `replace`; decouple `ExpensesView` `activeTripId` load race; attach native `beforeunload` only while dirty.
- **Files expected to change:** `src/app/navigation.ts` (new), `src/app/routes.ts`, `src/app/AppShell.tsx`, `src/features/trips/TripDetailView.tsx`, `src/features/expenses/ExpensesView.tsx`, `ExpensesPanel.tsx`, `ExpenseDetailView.tsx`, `ExpenseForm.tsx`, `src/features/balances/BalancesView.tsx`, `src/features/settlements/SettlementsView.tsx`, `src/features/reports/ReportsView.tsx`.
- **Protected:** All DB schemas, repositories, domain math, backup/recovery, Firebase/cloud files, 6-tab `APP_ROUTES`.
- **Data integrity risks:** Low (zero schema/write changes). Risk of `popstate` loop or broken deep links mitigated by explicit fallback table & tests.
- **Targeted tests:** New `tests/unit/navigationAndBack.test.tsx`.
- **Full regression checks:** `bun run test`, `bun run lint`, `bun run typecheck:tests`, `bun run build`.
- **Acceptance criteria:** Zero ping-pong Back; stable `history.length` on tab/trip switches; dirty forms prompt Keep Editing / Discard without loops; natural exit at `#/trips`.
- **Rollback/recovery:** Clean Git revert (zero DB changes).

### Stage 2 — Expense Calculator
- **Scope:** Pure `BigInt` rational evaluator (`src/domain/expenses/calculatorEngine.ts`) and accessible modal (`src/features/expenses/AmountCalculatorModal.tsx`) wired to `ExpenseForm.tsx` Amount field via Stage 1 `useOverlayBackState`.
- **Files expected to change:** `src/domain/expenses/calculatorEngine.ts` (new), `src/features/expenses/AmountCalculatorModal.tsx` (new), `src/features/expenses/ExpenseForm.tsx`.
- **Protected:** All DB schemas, repositories, `moneyAndSplits.ts`, `balanceEngine.ts`, `settlementEngine.ts`, backup/recovery, Firebase/cloud.
- **Data integrity risks:** Low (client-only input helper; existing `validateExpenseInput` still validates submitted amount).
- **Targeted tests:** New `tests/unit/calculatorEngine.test.ts` + overlay Back & form-preservation tests in `navigationAndBack.test.tsx`.
- **Full regression checks:** `bun run test`, `bun run lint`, `bun run typecheck:tests`, `bun run build`.
- **Acceptance criteria:** Exact arithmetic (`0.1+0.2=0.30`), visible half-up rounding indicator (`100÷3`), rejects div-by-zero/malformed/negative/zero/overflow, keyboard & Back dismiss only calculator preserving all form fields.
- **Rollback/recovery:** Clean Git revert (zero DB changes).

### Stage 3 — Dexie v3 & Cash Pool Domain Engine
- **Scope:** Add `ExpensePaymentMode`, `FundingSourceType`, `CashPoolContribution`, `ExpenseFundingAllocation`, and **required** `Expense.paymentMode: ExpensePaymentMode | null` (NOT optional); update existing test fixtures constructing `Expense` literals to supply `paymentMode: null` (44 `splitMethod:` occurrences verified across `tests/`); create `src/domain/cashPool/cashPoolEngine.ts` (including payment-mode consistency validation and dual `Friend.archivedAt`/`TripFriend.archivedAt` eligibility checks); Dexie `v2 → v3` migration (`V3_STORES` with **no** nullable compound indexes, explicit `paymentMode: null`); `DexieCashPoolRepository` (4 coordinated ops); integrate companion `ExpenseFundingOptions`, atomic allocation validation/write/restore-revalidation/`saveAtomic` guard (CL-3), and expanded `'rw'` scopes in `DexieExpenseRepository`; extend `hasLedgerHistory` + `trip.update` currency lock (CL-4); update `DatabaseTableCounts` & health snapshot to 9 stores; update `coordinationCoverageAudit.test.ts` (22 ops, 9 stores, v3, store-scope assertions) and `database.test.ts` (preserving failing-migration coverage using a version 4 mock test DB instead of `failingV3`).
- **Files expected to change:** `src/domain/entities/types.ts`, `src/domain/cashPool/cashPoolEngine.ts` (new), `src/data/database/schema.ts`, `src/data/repositories/interfaces.ts`, `src/data/repositories/dexieRepositories.ts`, `src/app/App.tsx` (wire repo), `tests/unit/coordinationCoverageAudit.test.ts`, `tests/integration/database.test.ts`, and existing test files with `Expense` object fixtures.
- **Protected (100% UNTOUCHED):** `src/domain/expenses/moneyAndSplits.ts`, `balanceEngine.ts`, `settlementEngine.ts`, equal/custom split math, Recovery DB v1 schema, Backup files (until Stage 4), Firebase/cloud files.
- **Data integrity risks:** High (IndexedDB schema bump to v3, concurrent overspend, `null` index traps, `canonicalJson` `undefined`).
- **Targeted tests:** New `tests/unit/cashPoolEngine.test.ts`, `tests/integration/cashPoolRepository.test.ts`, updated `database.test.ts` & `coordinationCoverageAudit.test.ts`.
- **Full regression checks:** `bun run test`, `bun run test:integrity`, `bun run lint`, `bun run typecheck:tests`, `bun run build`.
- **Acceptance criteria:** Lossless v2→v3 migration; zero IndexedDB `null` key errors; `moneyAndSplits.ts` zero diff; required `Expense.paymentMode` compiles cleanly across app & tests; all 10 invariants enforced; 22/22 coordinated ops + store-scope audit green; concurrent overspend blocked; currency lock active even for soft-deleted contributions; zero changes to balance/settlement math.
- **Rollback/recovery:** Development DB wipe to retest v2; Backup v3 NOT yet shipped — **do not release to production before Stage 4 passes**.

### Stage 4 — Backup v3 & Recovery DB v1 Compatibility (**HARD GATE BEFORE STAGE 5**)
- **Scope:** Separate `BACKUP_V2_STORE_NAMES` (7) / `BACKUP_V3_STORE_NAMES` (9); strict `EXPENSE_V2_KEYS` (13) / `EXPENSE_V3_KEYS` (14); v3 exporter (`backupSchemaVersion: 3`, 9 stores, explicit `null`); version-branched validator (v2 import + strict v3 validation incl. Cash Pool FKs, sum, `expense.paymentMode === null` rule when allocations exist, non-negative pool balances); discriminated `RecoverySnapshotV1` (`sourceDexieSchemaVersion: 2 | 3`); `restoreService.ts` 9-store atomic replace + 7-step legacy v2 replay + v3 replay; `BackupView.tsx` 9-store `STORE_LABELS` & legacy v2 notice; update hardcoded v2 assertions in existing backup/recovery tests.
- **Files expected to change:** `src/domain/backup/backupV2Types.ts`, `src/domain/backup/backupV2Validator.ts`, `src/domain/backup/recoveryTypes.ts`, `src/data/backup/backupExporter.ts`, `src/data/backup/backupImporter.ts`, `src/data/backup/restoreService.ts`, `src/features/backup/BackupView.tsx`, and backup/recovery test files.
- **Protected:** `balanceEngine.ts`, `settlementEngine.ts`, `canonicalJson.ts` (keep strict `undefined` rejection!), Recovery DB schema version `1`, Firebase/cloud files.
- **Data integrity risks:** Critical (legacy snapshot lockout, partial restore, checksum mutation bug).
- **Targeted tests:** Expanded `backupV2Validator.test.ts`, `backupExportImport.test.ts`, `recoveryMetadataValidation.test.ts`, `recoveryDatabase.test.ts`, `safeRestoreAndRecovery.test.ts`, `ledgerCoordinator.test.ts`, `swUpdateSafety.test.tsx`.
- **Full regression checks:** `bun run test`, `bun run test:integrity`, `bun run lint`, `bun run typecheck:tests`, `bun run build`.
- **HARD GATE Acceptance criteria:**
  1. Genuine legacy 7-store Backup v2 imports cleanly with empty pool stores & `paymentMode: null`.
  2. Backup v3 round-trips all 9 stores byte-exact with SHA-256 verification.
  3. Genuine legacy 7-store Recovery snapshot (`sourceDexieSchemaVersion: 2`) replays safely (native checksum checked BEFORE runtime normalization) and clears barrier only after Phase 3 read-back passes.
  4. New 9-store Recovery snapshot (`sourceDexieSchemaVersion: 3`) replays byte-exact.
  5. Tampered checksums, version/store mismatches, missing `paymentMode` in v3, conflicting `Expense.paymentMode` with allocations, broken FKs, `FRIEND_POOL` with `null` contributor, and negative pool balances all fail closed with zero partial writes and retained recovery barrier.
- **Rollback/recovery:** **Stage 5 is strictly blocked until every Stage 4 gate passes.**

### Stage 5 — Cash Pool UI, Multi-Contributor Funding & Payment Modes (**BLOCKED until Stage 4 passes**)
- **Scope:** `CashPoolView.tsx`, `CashPoolPanel.tsx`, `CashPoolContributorDetail.tsx`; **Cash Pool** entry button in `TripDetailView.tsx` (preserving 6-tab `APP_ROUTES`); explicit `else if (route === 'cash_pool')` in `AppShell.tsx` `retryLazyRoute`; mandatory local-only visibility disclosure; `ExpenseForm.tsx` hybrid Payment Mode + multi-contributor/mixed funding rows (CL-1 & CL-2, auto-clearing `Expense.paymentMode` to `null` when allocations exist); `ExpenseDetailView.tsx` & `ExpensesPanel.tsx` badges/breakdown; additive read-only **By Payment Mode** card in `ReportsPanel.tsx` / `tripReports.ts` (CL-6); Trip Edit UI currency-lock message reflecting contributions (CL-4).
- **Files expected to change:** `src/features/cashPool/*` (new), `src/app/routes.ts`, `src/app/AppShell.tsx`, `src/features/trips/TripDetailView.tsx`, `src/features/expenses/ExpenseForm.tsx`, `ExpenseDetailView.tsx`, `ExpensesPanel.tsx`, `src/domain/reports/tripReports.ts`, `src/features/reports/ReportsPanel.tsx`.
- **Protected (100% UNTOUCHED):** `src/domain/expenses/moneyAndSplits.ts`, `balanceEngine.ts`, `settlementEngine.ts`, Backup/Recovery logic, Firebase/cloud files, 6-tab `APP_ROUTES`.
- **Data integrity risks:** Medium (UI state sync for mixed funding, dirty-form guard with new funding rows, accidental display conflation of contribution `paymentMethod` vs expense `paymentMode`).
- **Targeted tests:** New Cash Pool UI & funding/payment-mode component tests, Reports additive invariance test, dirty-form Back with funding rows.
- **Full regression checks:** `bun run test`, `bun run test:integrity`, `bun run lint`, `bun run typecheck:tests`, `bun run build`.
- **Acceptance criteria:** Full end-to-end UX for contributions, Goa Lunch ₹1,200 multi-contributor & mixed personal funding, null & identified `PERSONAL` rows, hybrid payment modes, archived-friend badges, local-only notice, additive report matching `totalSpentMinor`, and zero regression on existing screens.
- **Rollback/recovery:** UI kill-switch rollback preserves Dexie v3 schema and user data (Section 12).

### Stage 6 — Full Regression & Release Verification
- **Scope:** Execute complete test suite, integrity suite, typechecks, production build, inspect `git diff` confirming zero changes to Firebase/cloud/protected financial files, verify PWA service worker manifest/update safety, prepare release checklist including **pre-v3 Backup v2 user guidance**.
- **Files expected to change:** Documentation/completion report only.
- **Acceptance criteria:** Zero failures across all commands; zero unapproved diffs; explicit owner sign-off required before any Git push or Vercel deployment.

---

## 18. Stage-by-Stage Test & Acceptance Matrix

### Verified Full Verification Commands (from `package.json`)
```bash
bun run test              # vitest run
bun run test:integrity    # m3m5IntegrityHardening + m3m5FinalConsistencyPatch
bun run lint              # tsc --noEmit  (NOTE: no "typecheck" script exists in package.json)
bun run typecheck:tests   # tsc --noEmit -p tsconfig.test.json
bun run build             # vite build
```

### Complete Required Test Coverage Matrix
| # | Required Test Scenario | Stage | Primary Test File(s) | Key Assertions |
|---|---|---|---|---|
| 1 | Existing expense & settlement regression | 1–6 | `m3MoneyAndSplits.test.ts`, `m4BalanceEngine.test.ts`, `m5SettlementsAndReports.test.ts`, `test:integrity` | 100% pass unchanged; zero-sum balance invariants intact. |
| 2 | Cash-pool contribution & balance derivation | 3, 5 | `cashPoolEngine.test.ts`, `cashPoolRepository.test.ts` | Vijay ₹5,000 + Pradeep ₹10,000 + Mani S ₹4,000 = ₹19,000; derived spend/available exact; soft-deleted excluded; zero stored duplicate totals. |
| 3 | Multiple contributors funding one expense | 3, 5 | `cashPoolEngine.test.ts`, `cashPoolRepository.test.ts` | Goa Lunch ₹1,200 funded Vijay ₹700 + Pradeep ₹500 as **one** expense; split ₹300×4 unchanged. |
| 4 | Mixed pool and personal funding | 3, 5 | `cashPoolEngine.test.ts`, `cashPoolRepository.test.ts` | Vijay ₹700 + Pradeep ₹300 + personal ₹200 = ₹1,200; personal never deducts from pool. |
| 5 | Null and identified `PERSONAL` contributor (CL-1) | 3, 4, 5 | `database.test.ts`, `cashPoolRepository.test.ts`, `backupExportImport.test.ts` | Both `null` and `friendId` insert/query with **zero** IndexedDB key errors; neither alters payer/participants/balances. |
| 6 | Insufficient funds | 3, 5 | `cashPoolEngine.test.ts`, `cashPoolRepository.test.ts` | Allocating ₹800 when Vijay has ₹700 rejected with zero DB write. |
| 7 | Concurrent overspend | 3 | `cashPoolRepository.test.ts` | Overlapping parallel mutations serialized by Dexie `'rw'` store scopes under `shared` Web Lock never yield negative balance. |
| 8 | Expense edit & allocation replacement | 3, 5 | `cashPoolRepository.test.ts` | Old allocations excluded before validating new ones; atomic replacement; `saveAtomic` optional allocations & mismatch rejection (CL-3). |
| 9 | Soft-delete & restore | 3 | `cashPoolRepository.test.ts` | Soft-delete releases funds without double-reversal; restore re-validates and fails cleanly if funds were spent meanwhile. |
| 10 | Contribution reduction / deletion | 3 | `cashPoolRepository.test.ts` | Rejects reducing or soft-deleting a contribution below committed active spend. |
| 11 | Archived friend history (`Friend` & `TripFriend`) | 3, 4, 5 | `cashPoolRepository.test.ts`, UI test | Historical records intact & auditable; new contributions, `FRIEND_POOL`, and identified `PERSONAL` allocations blocked if **either** `friend.archivedAt !== null` or `link.archivedAt !== null`; unspecified `PERSONAL` (`null`) allowed; existing edit preserves historical archived friend. |
| 12 | Trip currency lock (CL-4) | 3, 5 | `cashPoolRepository.test.ts`, `database.test.ts` | Active **or** soft-deleted contribution locks `currencyCode` and `currencyExponent`; `hasLedgerHistory` returns `true`. |
| 13 | Payment-mode consistency (CL-2, CL-6, D, E, I) | 3, 4, 5 | `cashPoolEngine.test.ts`, `backupV2Validator.test.ts`, `m5SettlementsAndReports.test.ts` | 0 allocations uses `Expense.paymentMode`; ≥1 allocation requires `Expense.paymentMode === null` (rejects conflict); contribution `paymentMethod` excluded from expense report; additive report matches `totalSpentMinor`. |
| 14 | Calculator arithmetic & rounding | 2 | `calculatorEngine.test.ts` | `+ − × ÷`, precedence, `1250+850+300=240000`, `0.1+0.2=30`, `100÷3` half-up with `wasRounded: true`, div-by-zero/malformed/negative/zero/overflow rejected, keyboard & Back preserve form. |
| 15 | Navigation history & unsaved forms (Revision 3.1-1) | 1, 5 | `navigationAndBack.test.tsx` | All 6 explicit history-stack scenarios verified: clean navigation, dirty Back + Keep Editing, dirty Back + Discard (**identical stack & zero duplicate entries**), repeated Back presses (no loop), dirty Forward + Keep/Discard, and same-hash overlay Back (closes only overlay); native `beforeunload` attached only when dirty; natural exit at root. |
| 16 | Backup v2 import | 4 | `backupV2Validator.test.ts`, `backupExportImport.test.ts` | Genuine 7-store, 13-key v2 file imports cleanly; `paymentMode` rejected inside v2 file then normalized to `null`; pool stores empty. |
| 17 | Backup v3 round-trip | 4 | `backupExportImport.test.ts` | Full 9-store export/import preserves contributions, mixed allocations, `null`/`friendId` PERSONAL, payment modes, explicit `null`s, SHA-256; rejects missing `paymentMode` in v3, broken FKs, mismatched sums, `FRIEND_POOL` null contributor, negative pool balances. |
| 18 | Legacy 7-store Recovery replay | 4 | `recoveryMetadataValidation.test.ts`, `recoveryDatabase.test.ts`, `safeRestoreAndRecovery.test.ts` | Genuine 7-store `sourceDexieSchemaVersion: 2` snapshot passes native SHA-256 BEFORE normalization, restores 7 stores, leaves 2 new stores empty, never mutates stored snapshot before finalization. |
| 19 | New 9-store Recovery replay | 4 | `recoveryDatabase.test.ts`, `safeRestoreAndRecovery.test.ts` | `sourceDexieSchemaVersion: 3` snapshot replays all 9 stores byte-exact with non-negative pool balances verified in Phase 3. |
| 20 | Checksum tampering | 4 | `backupV2Validator.test.ts`, `safeRestoreAndRecovery.test.ts` | Mutated field in v2/v3 backup or v2/v3 recovery snapshot fails closed before Phase 2. |
| 21 | Interrupted restore | 4 | `safeRestoreAndRecovery.test.ts` | Induced failure in Phase 2, Phase 3, or Finalization leaves zero partial DB state and preserves active barrier (`FAILED` snapshot). |
| 22 | Recovery barrier safety | 3, 4 | `coordinationCoverageAudit.test.ts`, `ledgerCoordinator.test.ts` | All **22** ordinary coordinated ops reject on active barrier, missing metadata, stale tab generation, and absent Web Locks; zero uncoordinated writes across `src/`. |

---

## 19. Explicit Unresolved Decisions & Operational Notes

- **Zero unresolved design decisions remain.** All six CL decisions (**CL-1 through CL-6**) and all ten technical review findings (**A through J**) are resolved in this specification.
- **Residual non-blocking implementation/operational notes for owner awareness:**
  1. `TripDetailView.tsx` currently contains stale copy referencing milestones M4–M5; optional minor text cleanup in Stage 1 or 5.
  2. `TripFriend.archivedAt` is not currently enforced by `DexieFriendRepository` (no `removeFromTrip` feature exists yet); only `Friend.archivedAt` is enforced. Out of scope unless requested later.
  3. `package.json` uses `bun run lint` (`tsc --noEmit`) rather than `bun run typecheck`; adding a `typecheck` alias is unnecessary unless requested.
  4. **Pre-v3 release communications:** Owner should decide how to remind live `splitcircle-av.vercel.app` users to export a Backup v2 before shipping the v3 release (recommended as part of Stage 6 release notes).
  5. **Cloud synchronization:** By design and owner instruction, Cash Pool, funding allocations, and expense payment modes remain **strictly local-only**. Future cloud sync of these records would require a separate design review and Firestore rules/security authorization.

---

## 20. Final Recommendation

The **Revision 3 architecture is technically sound, internally consistent, verified directly against the current repository, and safe to approve for staged implementation** — provided the owner explicitly keeps two hard gates in force:

1. **Do NOT ship Dexie v3 (Stage 3) to live users before Stage 4 passes all Backup v3 and dual 7-store/9-store Recovery DB v1 replay gates.**
2. **Never roll back live Vercel traffic from v3 to v2** after users have upgraded their IndexedDB; rely on pre-release Backup v2 export guidance and v3.x forward fixes / UI kill-switches instead.

Recommended next action upon owner review: grant separate authorization to execute **Stage 1 (Back Navigation & Unsaved-Form Protection)** first, pausing for verification and report sign-off at the end of every stage.

---

**Explicit Zero-Modification Confirmation:** During this Revision 3.1 Final Clarification Addendum, zero application source files, Dexie schemas, migrations, dependencies, `package.json`, `bun.lock`, Firebase/Firestore/Auth files, cloud mappers, security rules, environment variables, Vercel settings, Git commits, or deployments were modified. Only the existing Revision 3 design report (`docs/reports/upgrades/SPLITCIRCLE_REVISION_3_FINAL_TECHNICAL_DESIGN_REVIEW.md`) and its synchronized review artifact were updated.

---

**Revision 3.1 Status: AWAITING OWNER REVIEW**
**Implementation Authorization: NOT GRANTED**
**Git Push Authorization: NOT GRANTED**
**Deployment Authorization: NOT GRANTED**
