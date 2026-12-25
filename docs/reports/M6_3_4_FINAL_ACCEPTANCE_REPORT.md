# M6.3.4 Final Acceptance Report — Backup and Restore

**Milestone:** M6.3.4 — Final Acceptance (under M6.3 Lite Rev 3)  
**Date:** 2026-12-25  
**Status:** Complete — **Awaiting Owner Sign-Off for Formal M6 Closure**  
**Recommendation:** **ACCEPT M6** *(pending explicit owner approval; M6 is NOT yet formally closed)*  
**M7 Status:** **NOT started**

---

## 1. Scope Reviewed

This final acceptance audit reviewed the complete M6 Backup and Restore implementation against the approved **M6.3 Lite Rev 3** baseline without modifying application source code, tests, schema, dependencies, Android config, or CI:

- **M6.1** — Approved requirements & 7-store backup scope (`docs/reports/M6_1_BACKUP_AND_RESTORE_REQUIREMENTS_REPORT.md`)
- **M6.2 Rev 5** — Approved Backup Format v2 & operational safety design (`docs/reports/M6_2_BACKUP_FORMAT_DESIGN_REPORT.md`)
- **M6.3.1** — Core Backup & Validation (`src/domain/backup/backupV2Types.ts`, `canonicalJson.ts`, `backupV2Validator.ts`, `src/data/backup/checksum.ts`, `backupExporter.ts`, `backupImporter.ts`)
- **M6.3.2** — Recovery Foundation & Complete Coordination (`src/domain/backup/recoveryTypes.ts`, `src/data/database/recoverySchema.ts`, `src/data/coordination/ledgerCoordinator.ts`, 18 ordinary mutation paths, hardened `coordinationCoverageAudit.test.ts`)
- **M6.3.3** — Safe Restore & Backup UI (`src/data/backup/restoreService.ts`, `src/features/backup/RecoveryStatusBanner.tsx`, `src/features/backup/BackupView.tsx`, `src/app/App.tsx`, `src/app/AppShell.tsx`, including both follow-up replay & synthetic-envelope audits)

---

## 2. Exact Commands Executed & Exit Codes

All commands ran directly in `/app/applet` on 2026-12-25:

| Command | Exit | Actual Result |
| --- | --- | --- |
| `bun run lint` (`tsc --noEmit`) | `0` | Passed (0 errors) |
| `bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`) | `0` | Passed (0 errors) |
| `bunx vitest run tests/unit/canonicalJson.test.ts tests/unit/backupV2Validator.test.ts tests/integration/backupExportImport.test.ts tests/unit/recoveryMetadataValidation.test.ts tests/integration/recoveryDatabase.test.ts tests/integration/ledgerCoordinator.test.ts tests/unit/coordinationCoverageAudit.test.ts tests/integration/safeRestoreAndRecovery.test.ts tests/unit/backupUiContracts.test.ts` | `0` | **9/9 files passed, 53/53 tests passed** (22.07s) |
| `bun run test:integrity` | `0` | **2/2 files passed, 21/21 tests passed** (5.59s) |
| `bun run build` (`vite build`) | `0` | Passed (`vite v8.4.6`, built in `1.19s`; `dist/index.html` 1.00 kB, `dist/assets/index-CJgoB5lS.css` 34.03 kB, `dist/assets/index-DmhAVlKI.js` 860.34 kB) |
| `bun run test` (`vitest run`) | `1` | **19/21 files passed, 119/119 executed tests passed; 2 pre-existing suite import failures (0 executed tests failed)** (43.49s) |

---

## 3. Test Files & Exact Counts

### Focused M6 Backup, Restore & Recovery Suites (9/9 files, 53/53 tests passed)
- `tests/unit/canonicalJson.test.ts`: 8/8 passed
- `tests/unit/backupV2Validator.test.ts`: 10/10 passed
- `tests/integration/backupExportImport.test.ts`: 5/5 passed
- `tests/unit/recoveryMetadataValidation.test.ts`: 4/4 passed
- `tests/integration/recoveryDatabase.test.ts`: 5/5 passed
- `tests/integration/ledgerCoordinator.test.ts`: 7/7 passed
- `tests/unit/coordinationCoverageAudit.test.ts`: 3/3 passed
- `tests/integration/safeRestoreAndRecovery.test.ts`: 8/8 passed
- `tests/unit/backupUiContracts.test.ts`: 3/3 passed

### M3–M5 Financial Integrity Regression Suites (2/2 files, 21/21 tests passed)
- `tests/integration/m3m5IntegrityHardening.test.ts`: 12/12 passed
- `tests/integration/m3m5FinalConsistencyPatch.test.ts`: 9/9 passed

### Other Passing Suites in Full Run (8/8 files, 45/45 tests passed)
- `tests/integration/tripsAndFriends.test.ts`: 5/5 passed
- `tests/integration/database.test.ts`: 5/5 passed
- `tests/unit/m4BalanceEngine.test.ts`: 4/4 passed
- `tests/unit/serviceWorker.test.ts`: 5/5 passed
- `tests/unit/m5SettlementsAndReports.test.ts`: 7/7 passed
- `tests/unit/m3MoneyAndSplits.test.ts`: 8/8 passed
- `tests/unit/m2Validation.test.ts`: 5/5 passed
- `tests/unit/guards.test.ts`: 6/6 passed

---

## 4. Full-Suite Limitation (Pre-Existing)

- **Test files passed:** `19` of `21`
- **Actual tests executed & passed:** `119` of `119` (**0 executed test failures**)
- **Test files blocked (import failures, NOT test failures):** `2`
  - `tests/unit/appShell.test.tsx` (0 tests executed) — `Failed to resolve import "@testing-library/react"`
  - `tests/unit/tripsAndFriendsUi.test.tsx` (0 tests executed) — `Failed to resolve import "@testing-library/react"`

Per milestone rules, `@testing-library/react` was **not** installed and `package.json` / `bun.lock` were **not** modified.

---

## 5. Manual Browser, Multi-Tab, PWA & Android Verification

Manual interactive browser/device testing is **not available in this automated container environment**. No manual browser, multi-tab, PWA, or Android test is claimed to have passed.

| Area | Status | Notes |
| --- | --- | --- |
| A. Browser (export download, import preview, `REPLACE` gate, restore, banner, stale reload) | **NOT EXECUTED** (automated contracts verified instead) | Automated equivalents verified in `safeRestoreAndRecovery.test.ts`, `backupExportImport.test.ts`, and SSR/static `backupUiContracts.test.ts`. Real browser UX check deferred to M7. |
| B. Multiple tabs (shared/exclusive locks, stale tab rejection, suspended/uncontrolled tab behavior) | **NOT EXECUTED** (in-memory Web Locks verified instead) | Automated concurrency tested with `tests/helpers/inMemoryWebLocks.ts` in `ledgerCoordinator.test.ts` and `safeRestoreAndRecovery.test.ts`. Real multi-tab / suspended tab / older-version tab checks deferred to M7. Honest tab-detection disclosure is present in `BackupView.tsx`. |
| C. PWA (offline startup, read behavior, export/restore availability, reload recovery) | **NOT EXECUTED** | Static service worker checks pass (`serviceWorker.test.ts` 5/5). Real browser offline install/reload check deferred to M7. |
| D. Android / Capacitor (file export/import, large-backup memory) | **NOT EXECUTED** | No `android/` native directory exists in `/app/applet`. Native Capacitor packaging and physical device checks deferred to M7. |

---

## 6. Security & Data Safety Audit (Read-Only)

| Check | Result | Evidence |
| --- | --- | --- |
| All 7 production stores included (no `settings`) | **PASS** | `V2_STORES` in `src/data/database/schema.ts`: `trips`, `friends`, `tripFriends`, `categories`, `expenses`, `expenseParticipants`, `settlements`. |
| Strict Backup Format v2 validation | **PASS** | `validateBackupV2Object()` checks exact keys, forbidden keys (`__proto__`, `constructor`, `prototype`), types, lengths, timestamps, duplicate IDs, composite keys, referential integrity, currencies, dates, safe integers, split rules, and `calculateTripBalances` invariants. |
| Both checksum contracts independently correct | **PASS** | Recovery snapshot checksum uses `computeRecoverySnapshotChecksum()` (omits `status`, `integrity`); Backup v2 envelope checksum uses `computeBackupEnvelopeChecksum()` (omits `integrity`, excludes all recovery-only/mutable `status` keys). Verified in `safeRestoreAndRecovery.test.ts` (8/8). |
| Export/import preserve historical records | **PASS** | Archived trips/friends, soft-deleted expenses/settlements, IDs, timestamps, custom categories, currency exponents, split shares, and legacy `Friend.tripId` verified in `backupExportImport.test.ts` and `safeRestoreAndRecovery.test.ts`. |
| Snapshot lifecycle & `READY` gate | **PASS** | Saved as `FAILED` initially; promoted to `READY` only after read-back structure, ID, count, and SHA-256 verification; `QuotaExceededError` aborts before barrier or Phase 2. |
| Atomic 7-store replacement & barrier retention | **PASS** | Single production `db.transaction('rw', ...)` clears child→parent, `bulkAdd`s parent→child, verifies counts in-tx; Phase 2/3/finalization failures roll back / mark snapshot `FAILED` and retain `activeRestore = true`. |
| Recovery replay full validation before Phase 2 | **PASS** | `replayRecoverySnapshot()` checks barrier metadata, `validateActiveBarrierReference()`, `computeRecoverySnapshotChecksum()`, `computeBackupEnvelopeChecksum(unsignedEnvelope)`, `validateBackupV2Object()`, and post-validation `computeBackupEnvelopeChecksum(validation.envelope)` strictly before Phase 2 (0 `'rw'` transactions on any invalid case). |
| Generation handling & stale session rejection | **PASS** | Atomic recovery DB finalization bumps `restoreGeneration`, clears barrier, marks `COMPLETED`; `localStorage` mirror updated strictly after commit; un-reloaded old coordinator rejects writes with `StaleTabSessionError`. |
| `localStorage` never authoritative | **PASS** | `grep` confirms **zero** `localStorage.getItem` / `sessionStorage` calls anywhere in `src/`; only `localStorage.setItem` write-only mirror in `ledgerCoordinator.ts:116`. |
| Missing recovery metadata fails closed | **PASS** | `recoverySchema.ts` uses `on('populate')` only (never recreates missing metadata); missing/invalid metadata throws `RecoveryMetadataUnavailableError`. |
| Web Locks absence disables restore/replay | **PASS** | Verified in `ledgerCoordinator.test.ts`, `safeRestoreAndRecovery.test.ts`, and `backupUiContracts.test.ts`. |
| No accidental network transmission | **PASS** | `grep` across `src/` found zero calls to `fetch(`, `XMLHttpRequest`, `sendBeacon`, `WebSocket`, or `EventSource`. |
| No `window.open`/`alert`/`confirm`/`prompt`/`eval`/`dangerouslySetInnerHTML` | **PASS** | `grep` across `src/` returned zero runtime usages (only a comment in `backupV2Validator.ts:4`). |
| No credentials, PINs, or OTPs in backup data | **PASS** | No password/passcode/PIN/OTP/CVV/token fields exist in the 7 Dexie v2 stores or Backup v2 envelope; `src/domain/validation/guards.ts` actively rejects them in user input. |
| No destructive schema migration / M3–M5 unchanged | **PASS** | `src/data/database/schema.ts` remains at `version(2)`; `m3m5IntegrityHardening` (12/12) and `m3m5FinalConsistencyPatch` (9/9) pass. |

---

## 7. Mutation Coverage Evidence

`tests/unit/coordinationCoverageAudit.test.ts` (3/3 passed) verifies:
- All **18** ordinary production mutation paths remain wrapped inside `runCoordinatedMutation()` (`DexieTripRepository`: 2, `DexieFriendRepository`: 6, `DexieExpenseRepository`: 5, `DexieSettlementRepository`: 4, `ensureSeedCategories`: 1).
- `src/data/backup/restoreService.ts` contains exactly **4** `'rw'` transactions (1 Phase 2 production `db.transaction('rw', ...)` + 3 recovery DB `'rw'` transactions), exclusively executed inside `runExclusiveLedgerOperation()` (`'backup.fullReplacementRestore'` and `'backup.recoveryReplay'`).
- Zero uncoordinated direct Dexie mutations (`add`, `put`, `update`, `delete`, `bulkAdd`, `bulkPut`, `bulkDelete`, `clear`, `modify`, `.table()`, `.where()...delete()`, `.toCollection().modify()`) exist outside approved boundaries.

---

## 8. Production Schema & Immutable File Confirmation

- **Production Dexie schema:** `src/data/database/schema.ts` — `this.version(1).stores(V1_STORES)` and `this.version(2).stores(V2_STORES)` (7 approved stores; **no version 3**, no destructive migration).
- **Recovery Dexie schema:** `src/data/database/recoverySchema.ts` — `this.version(CURRENT_RECOVERY_SCHEMA_VERSION).stores(RECOVERY_V1_STORES)` (`recoverySchemaVersion = 1`, `on('populate')` only).
- **Immutable package files (unchanged, verified via `sha256sum`):**
  - `package.json`: `8199471001a45246cb30c73398ce878f831f2adf3a124dd1276d4460708fdd50`
  - `bun.lock`: `9697456ad44ecc533f4c23b23c9de8f504c22dab7f82547589ae7ad5442da9fd`
- **Repository context:** `ls -la .git` confirmed `/app/applet` has **no `.git` directory** (`fatal: not a git repository`). No Git commits or pushes were performed or claimed.

---

## 9. Exact Files Changed in M6.3.4

Documentation only (zero application code, test, schema, dependency, Android, or CI changes):
- Created `docs/reports/M6_3_4_FINAL_ACCEPTANCE_REPORT.md`
- Updated `docs/ROADMAP.md` (marked M6.3.3 closed, M6.3.4 complete awaiting owner sign-off; M6 NOT yet formally closed; M7 NOT started)
- Updated `docs/CHANGELOG.md` (recorded M6.3.3 closure and M6.3.4 final acceptance audit entry)

---

## 10. Remaining Limitations, Known Risks & Low-Severity Observations

**Critical / High / Medium defects found:** **None (0).**

Low-severity observations & environment limitations (documented, no code changes made):
1. **Pre-existing missing `@testing-library/react`:** Blocks 2 UI test suites (`tests/unit/appShell.test.tsx`, `tests/unit/tripsAndFriendsUi.test.tsx`) from importing during `bun run test` (0 executed test failures). Address in a separately approved infra/M7 task.
2. **Phase 3 synthetic envelope checksum field (`src/data/backup/restoreService.ts:392-405`):** Phase 3 places canonical payload-only `postDigest` (already verified against `expectedDataDigest`) into `syntheticEnvelope.integrity.sha256` solely for synchronous `validateBackupV2Object()`. Safe today because `validateBackupV2Object()` checks hex format only and `postDigest === expectedDataDigest` is already checked independently, but noted for future cleanup consistency with `replayRecoverySnapshot()`.
3. **Pre-existing non-blocking Vite build warnings:** `__dirname` in `vite.config.ts:8:32` (`configLoader: 'native'` warning) and JS bundle > 500 kB (`dist/assets/index-DmhAVlKI.js` 860.34 kB).
4. **Manual browser, multi-tab, suspended tab, installed PWA & Android/Capacitor checks:** Not executable in this automated container environment; must be completed during M7 Release Hardening.
5. **Cross-tab guarantee boundary:** Applies to coordinated M6.3+ tabs using Web Locks (`ssb-ledger-mutation`); uncoordinated/older-version/suspended tabs require user compliance with the close-other-tabs precondition disclosed in `BackupView.tsx`.
6. **No `.git` directory:** No Git history/commit verification available inside `/app/applet`.

---

## 11. Acceptance Recommendation

**Recommendation: `ACCEPT M6`**

All automated acceptance criteria under M6.3 Lite Rev 3 pass with zero critical, high, or medium defects. All 53 focused M6 tests, 21 M3–M5 integrity tests, strict TypeScript checks (`lint` and `typecheck:tests`), mutation coverage audits, and production build pass cleanly. **M6 is not formally closed until the owner reviews this report and explicitly approves closure. Stopping here — M7 has NOT started.**
