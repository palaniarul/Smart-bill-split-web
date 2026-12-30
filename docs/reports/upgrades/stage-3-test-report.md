# SplitCircle — Stage 3 Test & Verification Report

**Stage:** Stage 3 — Dexie v3 & Cash Pool Domain Engine (Revision 3.1)  
**Date:** 2026-12-30  
**Status:** **IMPLEMENTED — AWAITING OWNER ACCEPTANCE**  
**Owner Decision Reference:** `docs/reports/upgrades/stage-3-owner-decisions.md`

---

## 1. Verification Summary

| Command | Exit Code | Result | Notes |
|---|---|---|---|
| `bun run build` | `0` | **PASS** | Vite production bundle built cleanly (`dist/` generated, 1,739 modules transformed in 2.60s; pre-existing chunk size warning `>500 kB`). |
| `bun run lint` (`tsc --noEmit`) | `2` | **EXPECTED FAIL (D1 Option C)** | **1 error only:** `src/domain/backup/backupV2Validator.ts(616,3)` missing `paymentMode` on `Expense`. Zero errors anywhere in Stage 3 code or any other `src/` file. |
| `bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`) | `2` | **EXPECTED FAIL (D1 Option C)** | **5 errors total**, all exclusively in untouched Backup v2 production code or untouched raw v2 JSON test fixtures (listed below). Zero errors in Stage 3 or any other test file. |
| `bun run test` (Vitest) | `1` | **28/30 files PASS (223/235 tests PASS)** | **12 failures**, all exclusively inside `backupExportImport.test.ts` (4) and `safeRestoreAndRecovery.test.ts` (8), all caused by D1 Option C (`UNKNOWN_FIELD: $.data.expenses[*].paymentMode`). **Zero unrelated failures.** |

---

## 2. New Stage 3 Test Coverage (23/23 PASS)

| Test File | Tests | Result | Key Coverage |
|---|---|---|---|
| `tests/unit/cashPoolEngine.test.ts` | 12 | **12/12 PASS** | Pure module boundary (zero React/DOM/Dexie/network imports), payment mode & funding source guards, dual archive eligibility matrix (`Friend.archivedAt` & `TripFriend.archivedAt`), contribution create/update validation, **D3 Option B** same-contributor multi-mode allowed vs duplicate `(expenseId, contributorFriendId, paymentMode)` rejected (including duplicate `null`), aggregated contributor balance cap across mode slices, payment-mode non-contradiction rule, exact sum invariant, anonymous & identified `PERSONAL` rules, derived balance purity & exclusion options, `Safe-integer` overflow rejection, deterministic sorting. |
| `tests/integration/cashPoolRepository.test.ts` | 11 | **11/11 PASS** | Dexie v2→v3 migration (`paymentMode: null`, 2 new empty stores), chained v1→v2→v3 migration, null-key IndexedDB query safety (`deletedAt: null`, `contributorFriendId: null`), `createContribution` idempotency, **Goa Lunch ₹1,200** multi-contributor + D3 Option B same-contributor multi-mode with unchanged `calculateTripBalances` & `suggestMinimumTransfers`, duplicate mode rejection & exact exhaustion, concurrent overspend serialization via `ssb-ledger-mutation` Web Lock (`Promise.allSettled`), **D2 Option A** guarded `updateContribution`/`softDeleteContribution`/`restoreContribution` without mutating existing expenses, `expense.update` preservation/replacement/historical archived slice preservation/clearing, dual archive enforcement via `TripFriend.archivedAt` & trip currency lock on soft-deleted contribution, `saveAtomic` consistency & missing-entity check on `restoreContribution`. |

Updated Stage 3 foundation/audit test files (all PASS):
- `tests/integration/database.test.ts` — Verified Dexie v3 schema (9 stores), v1→v3 migration with `paymentMode: null`, and v3→v4 simulated failure rollback.
- `tests/unit/coordinationCoverageAudit.test.ts` — Verified all **22** coordinated mutation paths (including all 4 `cashPool.*` mutations), 22 ordinary `'rw'` transactions (`21` in `dexieRepositories.ts` + `1` in `schema.ts`), untouched `restoreService.ts` (`4` rw txs, `1` `db.transaction('rw')`), negative direct-mutation fixtures for `cashPoolContributions` & `expenseFundingAllocations`, and behavioral rejection of all 22 operations on active barrier, missing metadata, and absent Web Locks with zero writes across all 9 stores.
- `tests/unit/appShell.test.tsx` (6/6 PASS) — Verified `v3` health snapshot display and 9-store counts.

---

## 3. Exact TypeScript Errors (D1 Option C Boundary Only)

### `bun run lint` (1 error)
1. `src/domain/backup/backupV2Validator.ts(616,3)`: `error TS2741: Property 'paymentMode' is missing in type '{ ... }' but required in type 'Expense'.`
   - Cause: Untouched Backup v2 validator constructs 13-key v2 `Expense` objects without `paymentMode`. Deferred to Stage 4 per D1 Option C.

### `bun run typecheck:tests` (5 errors — exact same 1 production error + 4 raw v2 fixture errors)
1. `src/domain/backup/backupV2Validator.ts(616,3)` — same D1 Option C error above.
2. `tests/integration/safeRestoreAndRecovery.test.ts(777,15)` — raw v2 snapshot fixture array literal missing `paymentMode` (intentionally kept 13-key v2 per D1 Option C).
3. `tests/unit/backupV2Validator.test.ts(86,9)` — raw v2 `exp_eq` fixture missing `paymentMode` (intentionally kept 13-key v2).
4. `tests/unit/backupV2Validator.test.ts(101,9)` — raw v2 `exp_cu` fixture missing `paymentMode` (intentionally kept 13-key v2).
5. `tests/unit/backupV2Validator.test.ts(116,9)` — raw v2 `exp_del` fixture missing `paymentMode` (intentionally kept 13-key v2).

*Note: `tests/unit/backupV2Validator.test.ts` passes at runtime unchanged because it validates pure 13-key v2 JSON envelopes.*

---

## 4. Exact Runtime Test Failures (12/12 — D1 Option C Boundary Only)

Every failing test in `bun run test` reads live Dexie v3 `Expense` records (14 keys including `paymentMode: null`) and runs them through untouched Backup v2 `prepareBackupImportFromText`, which rejects with:

```json
[
  { "code": "UNKNOWN_FIELD", "path": "$.data.expenses[0].paymentMode", "message": "Unknown or disallowed field \"paymentMode\"." },
  { "code": "UNKNOWN_FIELD", "path": "$.data.expenses[1].paymentMode", "message": "Unknown or disallowed field \"paymentMode\"." }
]
```

### `tests/integration/backupExportImport.test.ts` (4 failed, 1 passed)
1. `exports all 7 stores deterministically, preserves archived/soft-deleted data, and prepares a valid immutable import plan` — `importResult.ok` returned `false` at line 262 (`UNKNOWN_FIELD` on `paymentMode`).
2. `rejects tampered category records and unexpected settings store on import preparation` — failed at line 310 waiting for `INVALID_...` because `UNKNOWN_FIELD` on `paymentMode` rejected the payload earlier.
3. `rejects tampered backup payloads via SHA-256 mismatch` — failed at line 343 waiting for `INVALID_CHECKSUM` because `UNKNOWN_FIELD` on `paymentMode` rejected the payload earlier.
4. `performs zero production database writes during both export and import preparation` — `result.ok` returned `false` at line 382 (`UNKNOWN_FIELD` on `paymentMode`).

### `tests/integration/safeRestoreAndRecovery.test.ts` (8 failed, 0 passed)
5. `performs full 7-store export -> modify -> restore round-trip, finalizes atomically, increments generation, and rejects stale tab writes` — `buildPlanFromDb` threw `UNKNOWN_FIELD` on `$.data.expenses[0..1].paymentMode`.
6. `enforces user confirmation preconditions, Web Locks availability, and exclusive lock contention before touching DB` — same `buildPlanFromDb` error.
7. `aborts cleanly before barrier or Phase 2 on snapshot checksum mismatch, count mismatch, or quota failure` — same `buildPlanFromDb` error.
8. `rolls back Phase 2 transaction atomically, retains barrier + FAILED snapshot, blocks writes, and succeeds via recovery replay` — same `buildPlanFromDb` error.
9. `retains barrier and does not increment generation on Phase 3 verification failure or finalization failure` — same `buildPlanFromDb` error.
10. `rejects recovery replay when retained snapshot is missing, tampered, or mismatched` — same `buildPlanFromDb` error.
11. `runs full Backup Format v2 validation before Phase 2 on recovery replay even with matching SHA-256` — same `buildPlanFromDb` error.
12. `uses distinct recovery snapshot and Backup Format v2 envelope checksum contracts with zero recovery-only fields in Backup v2 digest` — same `buildPlanFromDb` error.

---

## 5. Non-Blocking Observations & Environment Notes

- **Zero unrelated test failures:** All 28 remaining test files (including Stage 1/1.1 navigation tests, Stage 2 calculator tests, M3–M5 balance/settlement/report/consistency/integrity tests, cloud sharing/view tests, coordination coverage audit, and all 23 new Stage 3 tests) passed cleanly.
- **Fixes made during verification round (Stage 3 test code only):**
  - Fixed `installInMemoryWebLocks()` teardown in `tests/integration/cashPoolRepository.test.ts` to save/restore `navigator.locks` descriptor.
  - Updated `DatabaseTableCounts` (`cashPoolContributions`, `expenseFundingAllocations`) and `schemaVersion: 3` across 5 unit test mocks (`appShell.test.tsx`, `backupUiContracts.test.ts`, `navigationAndBack.test.tsx`, `routeErrorBoundary.test.tsx`, `swUpdateSafety.test.tsx`) and `appShell.test.tsx` `'v2'` → `'v3'` assertions.
  - Updated `cashPoolEngine.test.ts` overflow test to use valid `MAX_AMOUNT_MINOR` rows exceeding `Number.MAX_SAFE_INTEGER` and match the exact thrown message regex `/safe-integer/i`.
- **Pre-existing non-blocking warnings:** Vite bundle size warning (`dist/assets/index-BYD5ms6A.js` `>500 kB`).
- **Git metadata unavailable:** `/app/applet` contains no `.git` directory; Git diff verification is deferred/not represented as performed.
- **Release Gate:** Do NOT deploy or release to production until **Stage 4** resolves Backup v2 / Recovery DB v1 compatibility and returns `lint`, `typecheck:tests`, and `test` to green.
