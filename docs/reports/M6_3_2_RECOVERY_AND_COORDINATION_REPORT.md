# Smart Split Bills — M6.3.2 Recovery Foundation & Complete Coordination Report

**Date:** 2026-12-25  
**Milestone:** M6.3.2 — Recovery Foundation & Complete Coordination (M6.3 Lite Rev 3)  
**Status:** Complete & Verified — Awaiting Owner Review  
**Project Root:** `/app/applet` (note: no `.git` repository exists in this workspace)  
**Destructive Restore Status:** **NOT enabled, NOT exposed, NOT implemented**  
**M6.3.3 Status:** **NOT started**

---

## 1. Exact Files Created & Modified

### Created (7 files)
- `src/domain/backup/recoveryTypes.ts` — pure TS recovery types, constants, typed errors, and strict Rev 3 validators (`validateRestoreState`, `validateRecoverySnapshotStructure`, `validateActiveBarrierReference`, `createInitialRestoreState`, `isCoordinationError`).
- `src/data/database/recoverySchema.ts` — separate Dexie `RecoveryDatabase` (`smart-split-bills-recovery-db`, `recoverySchemaVersion = 1`) with `on('populate')`-only initialization and fail-closed `readAuthoritativeRecoveryState()`.
- `src/data/coordination/ledgerCoordinator.ts` — single canonical coordinator implementing `runCoordinatedMutation()` and `runExclusiveLedgerOperation()` over named Web Lock `ssb-ledger-mutation`.
- `tests/helpers/inMemoryWebLocks.ts` — test-only spec-faithful in-memory Web Locks shim for Vitest/jsdom (never imported by production code).
- `tests/unit/recoveryMetadataValidation.test.ts` — unit tests for metadata & snapshot invariants (4 tests).
- `tests/integration/recoveryDatabase.test.ts` — integration tests for `RecoveryDatabase` v1 (5 tests).
- `tests/integration/ledgerCoordinator.test.ts` — integration tests for `LedgerCoordinator` (7 tests).
- `tests/unit/coordinationCoverageAudit.test.ts` — automated static + behavioral audit of all 18 mutation paths (2 tests).

*(8 files created total including the test-only `inMemoryWebLocks.ts` helper.)*

### Modified (5 files)
- `src/data/database/schema.ts` — wrapped `ensureSeedCategories(db, coordinator?)` in `coordinator.runCoordinatedMutation('database.ensureSeedCategories', ...)`. **Production Dexie schema `v2` (`V1_STORES`, `V2_STORES`, `CURRENT_SCHEMA_VERSION`, `SCHEMA_MIGRATIONS`, `SmartSplitBillsDB`, `on('populate')`) is completely unchanged.**
- `src/data/repositories/dexieRepositories.ts` — injected optional `coordinator: LedgerCoordinator = getDefaultLedgerCoordinator()` into `DexieTripRepository`, `DexieFriendRepository`, `DexieExpenseRepository`, `DexieSettlementRepository`, and `DexieDatabaseHealthRepository`; wrapped all 17 repository write methods in `this.coordinator.runCoordinatedMutation(...)`; caught coordination errors **only** on the optional seed call inside `DexieDatabaseHealthRepository.getHealthSnapshot()` so read-only counts and external backup export remain accessible when writes are paused.
- `src/app/App.tsx` — shares the single canonical `getDefaultLedgerCoordinator()` instance across all repositories and initializes mounted restore generation safely on startup (writes always re-verify authoritatively).
- `tests/setup.ts` — installs test-only `installInMemoryWebLocks()` for jsdom runs.
- `docs/ROADMAP.md` & `docs/CHANGELOG.md` — recorded M6.3.1 closure and M6.3.2 completion status.

### Report Created
- `docs/reports/M6_3_2_RECOVERY_AND_COORDINATION_REPORT.md` (this report).

---

## 2. Recovery Database Design

- **Database name:** `smart-split-bills-recovery-db` (separate from production `smart-split-bills-db`).
- **Independent version:** `RECOVERY_SCHEMA_VERSION = 1` (independent from `APP_VERSION = "0.0.0"`, `BACKUP_SCHEMA_VERSION = 2`, and production Dexie schema `2`).
- **Stores (`RECOVERY_V1_STORES`):**
  - `meta` (primary key `'key'`, stores `{ key: 'restoreState', value: RestoreState }`).
  - `snapshots` (primary key `'key'`, stores `{ key: 'latest', value: RecoverySnapshotV1 }`).
- **Initialization policy:** First-time inactive `meta['restoreState']` initialization occurs **strictly inside `on('populate')`**.
- **No silent recreation:** Missing, unreadable, corrupt, or inconsistent `meta['restoreState']` on an existing database is **never** recreated, repaired, or reset — `readAuthoritativeRecoveryState()` fails closed with `RecoveryMetadataUnavailableError`.
- **No `localStorage` fallback:** `localStorage` is never read anywhere in `recoverySchema.ts` or `ledgerCoordinator.ts`.

---

## 3. Metadata & Snapshot Invariants Enforced

- `RestoreState` exact fields: `restoreGeneration`, `activeRestore`, `activeRestoreId`, `activeSnapshotId`, `lastRestoreId`, `updatedAt`.
- **Inactive state (`activeRestore === false`):**
  - `activeRestoreId === null`
  - `activeSnapshotId === null`
- **Active state (`activeRestore === true`):**
  - `activeRestoreId` and `activeSnapshotId` must both be valid non-empty trimmed strings.
  - `validateActiveBarrierReference()` requires `snapshots['latest']` to exist, pass `validateRecoverySnapshotStructure()`, match both `snapshotId === activeSnapshotId` and `restoreId === activeRestoreId`, and have status `'READY'` or `'FAILED'` (rejects `'COMPLETED'`).
- **Snapshot statuses:** `'READY' | 'FAILED' | 'COMPLETED'` strictly validated.
- Rejects missing, null, array, non-plain, extra/forbidden (`__proto__`, `constructor`, `prototype`) keys, negative/float/NaN/unsafe `restoreGeneration`, invalid UTC timestamps, unsupported `recoverySchemaVersion` / `recoveryFormatId` / `sourceDexieSchemaVersion`, missing/extra stores (e.g., `settings`), and count mismatches.

---

## 4. Web Locks Coordination Implementation (`src/data/coordination/ledgerCoordinator.ts`)

- **Single canonical coordinator path:** `src/data/coordination/ledgerCoordinator.ts` (static audit asserts zero other `*coordinator*` files exist under `src/`).
- **Exact Web Lock name:** `ssb-ledger-mutation`.
- **Ordinary mutations (`runCoordinatedMutation`):**
  1. Rejects with `ReentrantLedgerOperationError` if called inside an active exclusive operation.
  2. Fails closed with `WebLocksUnavailableError` if `navigator.locks` is unavailable (zero fallback lock).
  3. Acquires `{ mode: 'shared' }` lock on `'ssb-ledger-mutation'`.
  4. Reads and strictly validates authoritative recovery metadata in one read-only recovery DB transaction (fails closed with `RecoveryMetadataUnavailableError` on open/read/validation/barrier-reference errors).
  5. Rejects active barriers (`activeRestore === true`) with `RestoreRecoveryRequiredError`.
  6. Binds `mountedGeneration` on first authoritative read or rejects mismatches with `StaleTabSessionError`.
  7. Mirrors `restoreGeneration` to `localStorage` cache (write-only, best-effort, never read).
  8. Only then executes the wrapped production write callback.
- **Exclusive operations (`runExclusiveLedgerOperation`):**
  1. Enforces non-reentrancy (`ReentrantLedgerOperationError`).
  2. Fails closed with `WebLocksUnavailableError` if `navigator.locks` is unavailable.
  3. Acquires `{ mode: 'exclusive', ifAvailable: true }`; if unavailable, throws `RestoreLockBusyError`.
  4. Strictly reads and validates authoritative metadata.
  5. Rejects active barrier unless `allowActiveRestoreBarrier: true` is explicitly passed (reserved for M6.3.3 recovery replay).
- **Approved fail-closed user-facing message preserved verbatim:**
  > *"Changes are temporarily paused because Smart Split Bills could not verify recovery protection data. Your existing ledger has not been modified. Please refresh the app or export a backup before retrying."*

---

## 5. Complete 18-Path Mutation Coverage

All 18 existing production mutation paths are wrapped in `runCoordinatedMutation(...)` and verified by both static and behavioral checks in `tests/unit/coordinationCoverageAudit.test.ts`:

| # | Repository / Module | Method | Operation Name | Coordinated |
|---|---|---|---|---|
| 1 | `DexieTripRepository` | `create` | `trip.create` | Yes |
| 2 | `DexieTripRepository` | `update` | `trip.update` | Yes |
| 3 | `DexieFriendRepository` | `create` | `friend.create` | Yes |
| 4 | `DexieFriendRepository` | `update` | `friend.update` | Yes |
| 5 | `DexieFriendRepository` | `archive` | `friend.archive` | Yes |
| 6 | `DexieFriendRepository` | `restore` | `friend.restore` | Yes |
| 7 | `DexieFriendRepository` | `addToTrip` | `friend.addToTrip` | Yes |
| 8 | `DexieFriendRepository` | `createAndAddToTrip` | `friend.createAndAddToTrip` | Yes |
| 9 | `DexieExpenseRepository` | `create` | `expense.create` | Yes |
| 10 | `DexieExpenseRepository` | `update` | `expense.update` | Yes |
| 11 | `DexieExpenseRepository` | `softDelete` | `expense.softDelete` | Yes |
| 12 | `DexieExpenseRepository` | `restore` | `expense.restore` | Yes |
| 13 | `DexieExpenseRepository` | `saveAtomic` | `expense.saveAtomic` | Yes |
| 14 | `DexieSettlementRepository` | `create` | `settlement.create` | Yes |
| 15 | `DexieSettlementRepository` | `softDelete` | `settlement.softDelete` | Yes |
| 16 | `DexieSettlementRepository` | `restore` | `settlement.restore` | Yes |
| 17 | `DexieSettlementRepository` | `save` | `settlement.save` | Yes |
| 18 | `src/data/database/schema.ts` | `ensureSeedCategories` | `database.ensureSeedCategories` | Yes |

- Static audit asserts **18/18** `.transaction('rw', ...)` calls across the entire `src/` tree exist strictly inside `dexieRepositories.ts` and `schema.ts`. Any future uncoordinated `'rw'` transaction elsewhere in `src/` fails the audit test automatically.
- Behavioral audit invokes **all 18** paths under (a) active restore barrier, (b) missing recovery metadata, and (c) absent `navigator.locks`, confirming all 18 reject cleanly with **zero writes** across all 7 production stores (while read-only `getHealthSnapshot()` continues working).

---

## 6. Verification Commands & Actual Results

### Command 1 — Lint, Typecheck, M6.3.2 Suites, M3–M5 Integrity & Build (exit code **0**)
```bash
bun run lint && bun run typecheck:tests && bunx vitest run tests/unit/recoveryMetadataValidation.test.ts tests/integration/recoveryDatabase.test.ts tests/integration/ledgerCoordinator.test.ts tests/unit/coordinationCoverageAudit.test.ts && bun run test:integrity && bun run build
```
- **`bun run lint` (`tsc --noEmit`):** **PASS** (0 errors)
- **`bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`):** **PASS** (0 errors)
- **M6.3.2 new test suites — 4/4 files, 18/18 tests PASSED:**
  - `tests/unit/recoveryMetadataValidation.test.ts`: **4 passed** (8ms)
  - `tests/integration/recoveryDatabase.test.ts`: **5 passed** (43ms)
  - `tests/integration/ledgerCoordinator.test.ts`: **7 passed** (107–111ms)
  - `tests/unit/coordinationCoverageAudit.test.ts`: **2 passed** (75–82ms)
- **M3–M5 integrity test suites (`bun run test:integrity`) — 2/2 files, 21/21 tests PASSED:**
  - `tests/integration/m3m5IntegrityHardening.test.ts`: **12 passed** (198ms)
  - `tests/integration/m3m5FinalConsistencyPatch.test.ts`: **9 passed** (160ms)
- **Production build (`bun run build`):** **PASS** (built in 673ms; `1695 modules transformed`; `dist/index.html` 1.00 kB, `dist/assets/index-rm-c8sJh.css` 32.96 kB, `dist/assets/index-Dry9zji1.js` 787.09 kB).

### Command 2 — Full Test Suite (`bun run test`, exit code **1**)
- **17 passed test files, 107 passed tests, 0 failed executed tests** (includes all 4 M6.3.2 suites, all 3 M6.3.1 suites, all 2 M3–M5 integrity suites, and all 8 other unit/integration suites).
- **2 pre-existing failed suites (0 tests executed):**
  - `tests/unit/appShell.test.tsx` — `Failed to resolve import "@testing-library/react"`
  - `tests/unit/tripsAndFriendsUi.test.tsx` — `Failed to resolve import "@testing-library/react"`

---

## 7. Production DB / Schema Impact & Scope Confirmation

- **Production Dexie schema `v2`:** **Unchanged** (`CURRENT_SCHEMA_VERSION = 2`, exact 7 approved stores: `trips`, `friends`, `tripFriends`, `categories`, `expenses`, `expenseParticipants`, `settlements`).
- **M3–M5 financial business logic:** **Unchanged**.
- **M6.3.1 backup format behavior:** **Unchanged**.
- **`package.json`, `bun.lock`, dependencies, Android files, CI config:** **Unchanged**.
- **New npm dependencies added:** **Zero**.
- **Git status:** `/app/applet` has no `.git` repository; no commits or pushes were performed or claimed.

---

## 8. Known Limitations & Unresolved Defects

1. **Pre-existing missing `@testing-library/react`:** `tests/unit/appShell.test.tsx` and `tests/unit/tripsAndFriendsUi.test.tsx` cannot resolve `@testing-library/react` because it is not listed in `package.json`. Not modified because M6.3.2 forbids changing `package.json`, `bun.lock`, or installing dependencies.
2. **Pre-existing `tsconfig.test.json` scope:** Only covers `tests/integration/**/*.test.ts` (not `tests/unit/**/*.test.ts`). Left untouched.
3. **Non-blocking Vite warnings:** `__dirname` deprecation warning in `vite.config.ts:8:32` and JS bundle chunk > 500 kB (`787.09 kB`).
4. **Cross-tab boundary:** Web Locks coordinate only tabs running this M6.3 protocol; older uncoordinated tabs remain an operational precondition handled in M6.3.3 restore UI.
5. **Unexecuted manual/browser checks:** Multi-tab real-browser Web Locks testing, offline PWA reload, and Android WebView checks are unavailable in this headless container and remain scheduled for M6.3.4.

---

## 9. Hard Acceptance Gate Checklist

| # | Gate Criterion | Status |
|---|---|---|
| 1 | All 18 mutation paths covered by automated audit | PASS (`coordinationCoverageAudit.test.ts` static + behavioral) |
| 2 | All 21/21 M3–M5 integrity tests pass | PASS (`bun run test:integrity`: 21/21) |
| 3 | Missing, corrupt, or inconsistent recovery metadata rejects every ordinary write before production DB modification | PASS |
| 4 | Active restore barrier rejects every ordinary write | PASS |
| 5 | Stale generation rejects every ordinary write | PASS |
| 6 | No `localStorage` fallback exists | PASS (zero `localStorage.getItem` verified statically & behaviorally) |
| 7 | Existing metadata is never silently recreated | PASS (`on('populate')` only, verified on reopen after delete & corrupt) |
| 8 | Recovery DB failures fail closed | PASS |
| 9 | Production Dexie schema remains `v2` | PASS |
| 10 | Existing financial behavior remains unchanged | PASS |

---

## 10. Explicit Final Confirmations

- **Destructive restore is NOT enabled, NOT exposed, and NOT implemented.** No `restoreService.ts`, no recovery replay UI, and no backup/restore UI exist.
- **M6.3.3 has NOT started.** Stopping here for owner review and separate authorization before proceeding to M6.3.3.
