# Smart Split Bills — M3–M5 Final Repository Consistency Patch Report

**Date:** 2026-12-24  
**Scope:** Narrowly scoped final hardening patch resolving Findings A and B from `docs/reports/M3_M5_HARDENING_FINAL_CONCURRENCY_AND_REGRESSION_AUDIT.md`.  
**M6 Status:** Not started.

---

## 1. Exact Findings Addressed

### Finding A — Archived-trip creation validation consistency
- **Before:** `DexieExpenseRepository.saveAtomic()` and `DexieSettlementRepository.save()` rejected new records on archived trips (`trip.archivedAt !== null`), whereas `DexieExpenseRepository.create()` and `DexieSettlementRepository.create()` did not.
- **After:** Both `DexieExpenseRepository.create()` and `DexieSettlementRepository.create()` now reject archived trips with `RepositoryValidationError` (`{ tripId: 'Trip is archived.' }`) after reading `trips.get(input.tripId)` inside the same `readwrite` transaction as the ledger write.
- **Preserved historical operations:**
  - `DexieSettlementRepository.create()` checks `idempotencyId` *before* checking `trip.archivedAt`, so idempotent replays of existing settlements still return the recorded row.
  - Existing historical expenses and settlements on archived trips remain readable, editable via `update()` / `saveAtomic()` / `save()` (when the record already exists), and restorable via `restore()`.
  - No existing error handling conventions were altered.

### Finding B — Deterministic equal-split normalization in `saveAtomic()`
- **Before:** `DexieExpenseRepository.saveAtomic()` ran `validateCustomSplitShares()` even when `splitMethod === 'EQUAL'` and persisted caller-supplied `participants` verbatim. This allowed uneven positive shares summing to `totalAmountMinor` to be stored for `EQUAL` splits and bypassed the deterministic `computeEqualSplitShares()` output.
- **After:** Removed the redundant `validateCustomSplitShares()` call (and its unused import) in `src/data/repositories/dexieRepositories.ts`. `saveAtomic()` now relies strictly on `validateExpenseInput()` — which already reuses the approved domain utilities `computeEqualSplitShares()` (for `EQUAL`) and `validateCustomSplitShares()` (for `CUSTOM`) — and persists `validation.value.shares` sorted by `compareFriendIds` (code-unit ascending), preserving caller participant IDs where provided (`participantIdByFriendId.get(share.friendId) || generateEntityId()`).
- **No competing algorithm added:** Reuses existing `validateExpenseInput()` → `computeEqualSplitShares()` / `compareFriendIds()` from `src/domain/expenses/moneyAndSplits.ts`.
- **Custom splits & invalid inputs:** `CUSTOM` split validation and caller-supplied positive exact-sum shares remain unchanged. Invalid totals, unsafe integers, empty participant lists, duplicate participants, and totals smaller than the participant count continue to throw `RepositoryValidationError` before any IndexedDB write occurs, keeping the transaction atomic.

---

## 2. Exact Source and Test Files Changed

| File | Change Type | Summary |
|---|---|---|
| `src/data/repositories/dexieRepositories.ts` | Modified | Removed unused `validateCustomSplitShares` import; added `trip.archivedAt !== null` guard in `DexieExpenseRepository.create()` and `DexieSettlementRepository.create()`; replaced verbatim participant persistence and redundant `validateCustomSplitShares()` call in `DexieExpenseRepository.saveAtomic()` with `validation.value.shares` normalization. |
| `tests/integration/m3m5FinalConsistencyPatch.test.ts` | Added | 9 focused Vitest/Dexie integration regression tests using disposable IndexedDB databases cleaned up in `afterEach`. |
| `docs/reports/M3_M5_FINAL_CONSISTENCY_PATCH_REPORT.md` | Added | This patch and verification report. |

---

## 3. Equal-Split Before / After Examples (`DexieExpenseRepository.saveAtomic`)

| Case (`splitMethod: 'EQUAL'`) | Caller Payload (`friendId` order `f-a < f-b`) | Before Patch (Persisted) | After Patch (Persisted) |
|---|---|---|---|
| Odd total (`1001` minor units) | `[{ f-b: 0 }, { f-a: 0 }]` | Rejected by redundant `validateCustomSplitShares()` (zero shares) | `[{ f-a: 501 }, { f-b: 500 }]` (sorted ascending, `+1` to first `r = 1`) |
| Uneven valid-sum payload (`10000`) | `[{ f-a: 9000 }, { f-b: 1000 }]` | Persisted verbatim as `[{ f-a: 9000 }, { f-b: 1000 }]` | Normalized to `[{ f-a: 5000 }, { f-b: 5000 }]` |
| Valid `CUSTOM` split (`10000`) | `[{ f-a: 7250 }, { f-b: 2750 }]` | `[{ f-a: 7250 }, { f-b: 2750 }]` | `[{ f-a: 7250 }, { f-b: 2750 }]` (unchanged) |

---

## 4. Transaction Scopes

| Method | Mode | Store Scope | Archived-Trip Check Inside Same Tx? |
|---|---|---|---|
| `DexieExpenseRepository.create()` | `rw` | `[trips, friends, tripFriends, categories, expenses, expenseParticipants]` | Yes (added) |
| `DexieExpenseRepository.saveAtomic()` | `rw` | `[trips, friends, tripFriends, categories, expenses, expenseParticipants]` | Yes — new records only (`!existing && trip.archivedAt !== null`) |
| `DexieSettlementRepository.create()` | `rw` | `[trips, friends, tripFriends, settlements]` | Yes (added; after idempotency replay check) |
| `DexieSettlementRepository.save()` | `rw` | `[trips, friends, tripFriends, settlements]` | Yes — new records only (`!existing && trip.archivedAt !== null`) |
| `DexieExpenseRepository.update()` | `rw` | `[trips, friends, tripFriends, categories, expenses, expenseParticipants]` | Permitted for existing non-deleted records |
| `DexieExpenseRepository.restore()` / `DexieSettlementRepository.restore()` | `rw` | `[expenses]` / `[settlements]` | Permitted for existing soft-deleted records |

All four creation paths retain `rw` locks overlapping `trips` with `DexieTripRepository.update()`.

---

## 5. Validation & Test Execution Status

| Check | Status | Details |
|---|---|---|
| TypeScript (`npm run lint` / `tsc --noEmit`) | **PASSED** | Zero errors. Note: `tsconfig.json` excludes `tests/`. |
| Production build (Vite `compile_applet`) | **PASSED** | `Build succeeded - the applet is compiled`. |
| Domain isolation (`src/domain` forbidden imports grep) | **PASSED** | Zero `react`, `dexie`, `@capacitor`, `lucide-react`, or `firebase` imports. |
| Standalone `npx tsx` regression checks (6/6) | **PASSED** | (1) `CURRENT_SCHEMA_VERSION === 2`; (2) `computeEqualSplitShares(1001, [f-b, f-a])` -> `[{f-a: 501}, {f-b: 500}]`; (3) `validateExpenseInput` normalizes uneven `EQUAL` payload `[9000, 1000]` -> `[5000, 5000]`; (4) `CUSTOM` shares preserved and empty/duplicate/too-small/unsafe `EQUAL` rejected; (5) DEF-2 counters exclude invalid currency records and keep diagnostics; (6) 3-participant `10001` split -> `[3334, 3334, 3333]` and zero-sum balance pass. |
| `tests/integration/m3m5FinalConsistencyPatch.test.ts` (9 Vitest/Dexie tests) | **BLOCKED / NOT AVAILABLE** | Written and saved, **not executed** (`vitest` and `fake-indexeddb` are not installed in this container). |
| `tests/integration/m3m5IntegrityHardening.test.ts` (12 Vitest/Dexie tests) | **BLOCKED / NOT AVAILABLE** | Unchanged and **not executed** (`vitest` and `fake-indexeddb` not installed). |
| ESLint / Prettier | **BLOCKED / NOT AVAILABLE** | Not installed in `node_modules`. |
| Git status / branch / commit hash | **BLOCKED / NOT AVAILABLE** | `.git` directory is not present in this container. |

No unexecuted test is claimed as passed.

### Focused Tests Added (`tests/integration/m3m5FinalConsistencyPatch.test.ts`)
1. Expense `create()` rejects an archived trip (and writes 0 rows).
2. Settlement `create()` rejects an archived trip (and writes 0 rows).
3. `saveAtomic()` rejects a new expense on an archived trip (and writes 0 rows).
4. `save()` rejects a new settlement on an archived trip (and writes 0 rows).
5. Existing historical records retain permitted read, idempotent replay, restore, `update()`, `saveAtomic()`, and `save()` behaviour on an archived trip.
6. Equal split with 2 participants and odd total (`1001`) allocates `+1` remainder deterministically by `compareFriendIds` ascending (`501` / `500`), ignoring reversed input order and zero placeholders.
7. Equal split ignores caller-supplied uneven shares (`9000` / `1000`) and persists derived shares (`5000` / `5000`).
8. Custom splits preserve valid caller-supplied shares (`7250` / `2750`).
9. Invalid equal-split inputs (empty, duplicate, amount `< participant count`, unsafe integer) throw `RepositoryValidationError` and persist 0 expense or participant rows.

---

## 6. Schema & M6 Scope Confirmation

- **Dexie schema version:** `CURRENT_SCHEMA_VERSION = 2` (confirmed at runtime via `npx tsx` check 1/6). Zero schema or migration changes.
- **M6 scope:** No backup/restore implementation started.
- **Settlement editing:** Not added.
- **Deferred items:** DEF-4 through DEF-8 untouched.
- **Packages / tooling / Android workspace:** No packages installed, no tooling config modified, no Android workspace touched.

---

## 7. Remaining Blockers

1. Run `tests/integration/m3m5FinalConsistencyPatch.test.ts` (9 tests) and `tests/integration/m3m5IntegrityHardening.test.ts` (12 tests) in a dev environment with `vitest` and `fake-indexeddb` installed.
2. Run ESLint, Prettier, and verify `git status` / branch / commit in your local repository clone.
3. Optional follow-up note: `tsconfig.json` currently excludes `tests/`; test files are not type-checked by `tsc --noEmit`.

---

Patch complete. Stopped as requested — awaiting independent review and owner acceptance before starting M6.
