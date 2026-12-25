# Smart Split Bills — M6.3.1 Core Backup & Validation Report

**Date:** 2026-12-25  
**Milestone:** M6.3.1 — Core Backup & Validation (under M6.3 Lite Rev 3)  
**Status:** COMPLETE — Ready for Owner Review  
**Project Root:** `/app/applet` (note: no `.git` repository exists in this workspace)

---

## 1. Implementation Summary

M6.3.1 implements read-only, deterministic seven-store Backup Format v2 export, strict zero-dependency schema and financial-invariant validation, canonical JSON serialization (`sorted-keys-utf8-no-ws-v1`), Web Crypto SHA-256 integrity verification (excluding only the top-level `integrity` property), and read-only backup import preparation producing a deeply frozen `ValidatedRestorePlan`.

Two issues surfaced during verification and were fixed cleanly inside M6.3.1 scope:
1. **`src/domain/backup/backupV2Validator.ts`:** Updated the two M3 split validator calls to match the exact repository signatures — unwrapping `ValidationResult<readonly ComputedShare[]>` returned by `computeEqualSplitShares(...)`, and passing `trip.currencyCode` and `trip.currencyExponent` as arguments 3 and 4 to `validateCustomSplitShares(...)`.
2. **`src/data/backup/backupExporter.ts`:** Added `/// <reference path="../../vite-env.d.ts" />` so the ambient `__APP_VERSION__` constant resolves cleanly under `tsconfig.test.json` without modifying `tsconfig.test.json`.

All M6.3.1 code is strictly read-only with respect to IndexedDB/Dexie and introduces **zero** production database writes, **zero** destructive restore execution, **zero** recovery database or coordination code, and **zero** new dependencies.

---

## 2. Exact Files Created & Modified

### Created (9 files)
- `src/domain/backup/backupV2Types.ts`
- `src/domain/backup/canonicalJson.ts`
- `src/domain/backup/backupV2Validator.ts`
- `src/data/backup/checksum.ts`
- `src/data/backup/backupExporter.ts`
- `src/data/backup/backupImporter.ts`
- `tests/unit/canonicalJson.test.ts`
- `tests/unit/backupV2Validator.test.ts`
- `tests/integration/backupExportImport.test.ts`

### Modified (3 existing files)
- `vite.config.ts` — reads `package.json` version and defines `__APP_VERSION__` (`"0.0.0"`).
- `src/vite-env.d.ts` — declares `declare const __APP_VERSION__: string;`.
- `src/data/repositories/interfaces.ts` — imports `BackupEnvelopeV2` / `BackupImportResult` and appends `BackupRepositoryV2` (`exportAll`, `prepareImportFromFile`, `prepareImportFromText`); legacy `BackupRepository` and `BackupEnvelopeV1` remain untouched.

### Report Created
- `docs/reports/M6_3_1_CORE_BACKUP_AND_VALIDATION_REPORT.md` (this report)

---

## 3. Backup Format & Validation Details

- **Format constants (`backupV2Types.ts`):**
  - `BACKUP_FORMAT_ID`: `'smart-split-bills-backup'`
  - `BACKUP_SCHEMA_VERSION`: `2` (independent from `APP_VERSION = "0.0.0"`, Dexie schema `2`, and planned M6.3.2 `recoverySchemaVersion = 1`)
  - `BACKUP_INTEGRITY_ALGORITHM`: `'SHA-256'`
  - `BACKUP_CANONICALIZATION_ID`: `'sorted-keys-utf8-no-ws-v1'`
  - Independent limits: `MAX_BACKUP_FILE_BYTES = 25 * 1024 * 1024` (25 MB), `MAX_BACKUP_STORE_RECORDS = 50_000`, `MAX_BACKUP_TOTAL_RECORDS = 100_000`
  - All 7 Dexie v2 stores (exact match with `V2_STORES` in `src/data/database/schema.ts`): `trips`, `friends`, `tripFriends`, `categories`, `expenses`, `expenseParticipants`, `settlements` (no `settings` store exists or is included)
- **Canonicalization (`canonicalJson.ts`):**
  - Pure TypeScript, zero dependencies.
  - Sorts object keys strictly by UTF-16 code-unit order, preserves array order verbatim, strips insignificant whitespace, normalizes `-0` to `0`.
  - Rejects `NaN`, `Infinity`, `-Infinity`, `undefined`, `bigint`, `symbol`, `function`, non-plain objects, sparse arrays, circular references, and forbidden keys (`__proto__`, `constructor`, `prototype`).
  - `serializeBackupEnvelopeForChecksum` omits only the top-level `integrity` property.
- **Integrity (`checksum.ts`):**
  - Uses Web Crypto `crypto.subtle.digest('SHA-256', ...)` over UTF-8 canonical JSON bytes.
  - Throws `ChecksumUnavailableError` when `crypto.subtle` is unavailable (fail closed).
- **Export (`backupExporter.ts`):**
  - Single read-only Dexie transaction (`db.transaction('r', ...)`) across all 7 stores for snapshot consistency.
  - Closes the read transaction before sorting records deterministically by `id`, canonicalizing, and computing SHA-256.
  - Preserves archived trips/friends, soft-deleted expenses/settlements, original IDs, dates, timestamps, currency settings, split methods, individual shares, and legacy `Friend.tripId`.
  - `getAppVersion()` safely returns `'0.0.0'` when `__APP_VERSION__` is not defined (e.g., Vitest).
- **Strict Validation (`backupV2Validator.ts`):**
  - Zero-dependency pure-TypeScript strict validator (`additionalProperties: false` equivalent at top-level, `integrity`, `recordCounts`, `data`, and every record type) — CSP and Android WebView safe.
  - Explicitly rejects legacy `v1` and unsupported versions (e.g., `v3`).
  - Validates safe integers, record count equality, duplicate IDs, duplicate composite keys, referential integrity, dates/ranges/UTC timestamps, currencies/exponents/cross-record currency consistency, and financial invariants by reusing existing M3/M4 pure domain functions (`computeEqualSplitShares`, `validateCustomSplitShares`, `calculateTripBalances`).
  - Returns a deeply frozen `ValidatedRestorePlan` via `createImmutableRestorePlan`.
- **Import Preparation (`backupImporter.ts`):**
  - `prepareBackupImportFromFile` checks `file.size > MAX_BACKUP_FILE_BYTES` **before** calling `file.text()`.
  - Verifies SHA-256 checksum excluding top-level `integrity` and runs full strict validation.
  - Does not import Dexie or write to any database.

---

## 4. Tests Added & Actual Results

### Commands Executed
1. `bun run lint` (`tsc --noEmit`): **PASS** (exit code 0, 0 errors).
2. `bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`): **PASS** (exit code 0, 0 errors).
3. `bun run test` (`vitest run`): **EXIT CODE 1** — **13 passed test files (87 passed tests), 2 pre-existing failed suites (0 tests ran)** due to missing `@testing-library/react` (see Section 6).
4. `bun run build` (`vite build`): **PASS** (exit code 0, built in 666ms).

### New M6.3.1 Test Suites (23 tests PASSED after owner-review regression additions)
- **`tests/unit/canonicalJson.test.ts` — 8 passed (16ms):**
  - sorts object keys strictly by UTF-16 code-unit order and strips whitespace
  - preserves array order verbatim during canonicalization
  - excludes only top-level integrity field when hashing backup envelopes
  - normalizes `-0` to `0`
  - rejects non-finite numbers, undefined, non-plain objects, sparse arrays, circular refs, and forbidden keys
  - matches known FIPS 180-4 SHA-256 test vectors
  - produces identical checksum regardless of key order or top-level integrity content
  - throws `ChecksumUnavailableError` when `crypto.subtle` is unavailable
- **`tests/unit/backupV2Validator.test.ts` — 10 passed (41ms):**
  - accepts a complete valid Backup v2 envelope including archived & soft-deleted records
  - explicitly rejects legacy v1 backups and unsupported versions
  - rejects unknown fields at top-level, integrity, recordCounts, data, and record levels
  - rejects invalid dates, reversed date ranges, and invalid UTC timestamps
  - rejects invalid currencies, exponents, and cross-record currency mismatches
  - rejects duplicate IDs, duplicate composite keys, and broken references
  - rejects 1-paisa discrepancies in both EQUAL and CUSTOM splits and wrong remainder recipient
  - rejects invalid settlements, unsafe integers, and record count mismatches
  - enforces independent 25 MB file size, 50k per-store, and 100k total record limits
  - enforces exact 7 approved stores including `categories` and rejects missing `categories` or unexpected `settings`
- **`tests/integration/backupExportImport.test.ts` — 5 passed (127ms):**
  - exports all 7 stores deterministically (cross-checked against `V2_STORES`), preserves archived/soft-deleted data and custom categories, and prepares a valid immutable import plan
  - rejects tampered category records and unexpected `settings` store on import preparation
  - rejects tampered backup payloads via SHA-256 mismatch
  - checks `file.size` BEFORE calling `file.text()` and rejects files over 25 MB
  - performs zero production database writes during both export and import preparation (including `categories`)

### Existing Regression Test Suites Run During `bun run test`
- **PASSED (10 files, 66 tests):**
  - `tests/integration/m3m5FinalConsistencyPatch.test.ts` (9 passed, 170ms)
  - `tests/integration/m3m5IntegrityHardening.test.ts` (12 passed, 182ms)
  - `tests/integration/database.test.ts` (5 passed, 87ms)
  - `tests/integration/tripsAndFriends.test.ts` (5 passed, 83ms)
  - `tests/unit/m5SettlementsAndReports.test.ts` (7 passed, 14ms)
  - `tests/unit/m4BalanceEngine.test.ts` (4 passed, 38ms)
  - `tests/unit/m3MoneyAndSplits.test.ts` (8 passed, 9ms)
  - `tests/unit/m2Validation.test.ts` (5 passed, 9ms)
  - `tests/unit/guards.test.ts` (6 passed, 15ms)
  - `tests/unit/serviceWorker.test.ts` (5 passed, 18ms)
- **FAILED (2 pre-existing suites, 0 tests executed):**
  - `tests/unit/appShell.test.tsx` — `Failed to resolve import "@testing-library/react"`
  - `tests/unit/tripsAndFriendsUi.test.tsx` — `Failed to resolve import "@testing-library/react"`

**Totals:** 13 passed / 2 failed test files (15 total); 87 passed / 0 failed executed tests.

---

## 5. Build & Typecheck Results

- **`bun run lint` (`tsc --noEmit`):** PASS (0 errors).
- **`bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`):** PASS (0 errors).
- **`bun run build` (`vite build`, v8.4.6):** PASS in 666ms (`1691 modules transformed`):
  - `dist/index.html` — `1.00 kB` (gzip `0.47 kB`)
  - `dist/assets/index-rm-c8sJh.css` — `32.96 kB` (gzip `6.69 kB`)
  - `dist/assets/index-YqNqgVjX.js` — `774.66 kB` (gzip `206.79 kB`)

---

## 6. Limitations & Unresolved Defects

1. **Pre-existing missing test dependency (`@testing-library/react`):** `tests/unit/appShell.test.tsx` and `tests/unit/tripsAndFriendsUi.test.tsx` fail to resolve `@testing-library/react`, which is not present in `package.json`. Not modified because M6.3.1 forbids changing `package.json`, `bun.lock`, or installing dependencies.
2. **Existing `tsconfig.test.json` coverage:** `tsconfig.test.json` only includes `tests/integration/**/*.test.ts`, not `tests/unit/**/*.test.ts`. Left untouched to stay within M6.3.1 scope.
3. **Non-blocking Vite build warnings:**
   - `vite.config.ts:8:32` uses `__dirname`, triggering Vite's future `configLoader: 'native'` warning (suggests `import.meta.dirname`).
   - Output JS chunk `dist/assets/index-YqNqgVjX.js` is `774.66 kB` (above the 500 kB chunk warning threshold).
4. **No Git repository:** `/app/applet` has no `.git` directory; no Git commits or rollback points were created or claimed.
5. **No UI or restore execution yet:** By design, M6.3.1 provides the core modules only; destructive restore, recovery DB, and Web Locks coordination are deferred to M6.3.2–M6.3.3.

---

## 7. Zero Production DB Writes Confirmation

Confirmed via code audit (`grep` for write/mutation calls across `src/domain/backup/` and `src/data/backup/`) and integration testing (`tests/integration/backupExportImport.test.ts`):
- `src/data/backup/backupExporter.ts` executes only a single read-only `'r'` transaction (`db.transaction('r', ...)`).
- `src/data/backup/backupImporter.ts`, `src/data/backup/checksum.ts`, and all files under `src/domain/backup/` perform zero database reads or writes.
- **Zero production database writes were introduced.**

---

## 8. Scope Preservation Confirmation

Confirmed untouched in M6.3.1:
- M3–M5 financial business logic (`src/domain/expenses/*`, `src/domain/balances/*`, `src/domain/settlements/*`, `src/domain/reports/*`) — unchanged.
- Dexie schema `v2` (`src/data/database/schema.ts`) — unchanged.
- `package.json`, `bun.lock`, and installed dependencies — unchanged.
- Android workspace and CI configuration — unchanged.
- Legacy `BackupRepository` and `BackupEnvelopeV1` interfaces and `docs/schemas/backup-format-v1.schema.json` — unchanged.

---

## 9. M6.3.2 Status Confirmation

**Confirmed: M6.3.2 has NOT started.** No recovery database (`smart-split-bills-recovery-db`), no `ledgerCoordinator.ts`, no Web Locks integration, no repository write wrapping, no restore service, and no destructive restore UI have been created or modified. Waiting for owner review and separate authorization before proceeding to M6.3.2.
