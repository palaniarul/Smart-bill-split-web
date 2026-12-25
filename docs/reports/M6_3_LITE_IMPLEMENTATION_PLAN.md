# Smart Split Bills — M6.3 Lite Implementation Plan *(PLAN ONLY)*

**Date:** 2026-12-25  
**M6.1 Status:** **CLOSED** (2026-12-24)  
**M6.2 Status:** **CLOSED — Owner Approved Rev 5 (2026-12-25)**  
**M6.3 Lite Status:** **PLAN ONLY — Awaiting separate implementation authorization**  
**Scope Notice:** Zero source code, tests, dependencies, schemas, configuration, CI files, or existing documentation were modified when creating this plan.

---

## 1. Project Root & Git Status (Already Verified)

- **Project root:** `/app/applet` (Web-first React 19 + TypeScript 7 + Vite 8 + Dexie 4.4.7 + Bun/`bun.lock` directly at root; no separate `android/` workspace directory inside `/app/applet`).
- **Git status:** **Not a Git repository** (`fatal: not a git repository`). No local branch, remote, or authoritative GitHub URL exists.
- **Version baseline:** `package.json` `"version": "0.0.0"` (`APP_VERSION` stays `"0.0.0"`); Dexie schema **`v2`** (7 stores); no JSON Schema package (`ajv`) installed; `vite.config.ts` does not yet define `__APP_VERSION__`; existing `eslint.config.js` has no `eslint` package installed (`lint` runs `tsc --noEmit`).

---

## 2. Existing Code Reused Directly

- **Database:** `SmartSplitBillsDB`, `V2_STORES`, `DEFAULT_DATABASE_NAME`, `CURRENT_SCHEMA_VERSION = 2` (`src/data/database/schema.ts`).
- **Domain types & length constants:** `Trip`, `Friend`, `TripFriend`, `Category`, `Expense`, `ExpenseParticipant`, `Settlement`, `MAX_*_LENGTH` (`src/domain/entities/types.ts`), `MAX_SETTLEMENT_REFERENCE_LENGTH` / `MAX_SETTLEMENT_NOTES_LENGTH` (`src/domain/settlements/settlementEngine.ts`).
- **Validation & financial engine:** `isValidMinorAmount`, `isValidCurrencyCode`, `isValidCurrencyExponent`, `isValidLocalDateString`, `isValidDateRange`, `assertSafeIntegerResult` (`src/domain/validation/guards.ts`); `compareFriendIds`, `computeEqualSplitShares`, `validateCustomSplitShares`, `validateExpenseInput` (`src/domain/expenses/moneyAndSplits.ts`); `validateSettlementInput` (`src/domain/settlements/settlementEngine.ts`); `calculateTripBalances` (`src/domain/balances/balanceEngine.ts`).
- **UI & tests:** `#/backup` route & navigation (`src/app/routes.ts`, `src/app/AppShell.tsx`), `ConfirmDialog` (`src/features/shared/ConfirmDialog.tsx`), `vitest.config.ts` + `tests/setup.ts` (`jsdom`, `fake-indexeddb/auto`, `@testing-library/jest-dom/vitest`).
- **Unused stub note:** `BackupRepository` in `src/data/repositories/interfaces.ts` is v1-typed and includes out-of-scope `exportTrip()`; zero callers reference it. Keep `BackupEnvelopeV1` only for legacy-rejection clarity and add a minimal `BackupRepositoryV2` contract.

---

## 3. Minimal Architecture (M6.3 Lite)

- **Recovery DB:** Minimal separate IndexedDB **`smart-split-bills-recovery-db`** (`recoverySchemaVersion: 1`) with two stores:
  - `meta` (key `'restoreState'`): `{ restoreGeneration: number, activeRestore: boolean, lastRestoreId: string | null, updatedAt: string }` — seeded atomically on DB `on('populate')`.
  - `snapshots` (key `'latest'`): single temporary pre-restore 7-store envelope (`recoverySchemaVersion: 1`, `status: 'READY' | 'FAILED' | 'COMPLETED'`, `recordCounts`, `data`, `integrity` SHA-256 excluding `status`/`integrity`).
- **Coordinator:** Single named Web Lock **`ssb-ledger-mutation`** (`mode: 'shared'` for ordinary writes, `mode: 'exclusive'` with `ifAvailable: true` for restore/recovery).
- **Validator:** Zero-dependency pure-TS strict validator (`additionalProperties: false`, no `new Function`/CSP issues, no new npm dependencies).

---

## 4. Implementation Stages & Exact Files

### Stage M6.3.1 — Core Backup & Validation *(Zero changes to existing repositories or DB writes)*
- **Create:**
  - `src/domain/backup/backupV2Types.ts` (`BackupEnvelopeV2`, `formatId`, `backupSchemaVersion: 2`, caps `25 MB` / `100,000` total / `50,000` per store, `CANONICALIZATION_ID`)
  - `src/domain/backup/canonicalJson.ts` (recursive UTF-16 code-unit sorted-key compact JSON; rejects `NaN`, `Infinity`, `undefined`, `__proto__`)
  - `src/domain/backup/backupV2Validator.ts` (strict schema check, unknown-field rejection, legacy `v1` rejection, length/date/UTC/currency checks, duplicate IDs & composite uniqueness, referential integrity allowing archived friends on historical records, `ASSUMP-001`–`004` & `calculateTripBalances` zero-sum invariants, `recordCounts` parity, independent size/count caps)
  - `src/data/backup/checksum.ts` (`crypto.subtle.digest('SHA-256', ...)`, 64-char lowercase hex, clear error if `crypto.subtle` unavailable)
  - `src/data/backup/backupExporter.ts` (single `'r'` 7-store transaction, `id`-sorted arrays, preserves archived & soft-deleted records, closes tx before hashing)
  - `src/data/backup/backupImporter.ts` (checks `file.size <= 25 MB` before `file.text()`, runs validator + SHA-256 verification, outputs immutable `ValidatedRestorePlan`)
  - `tests/unit/canonicalJson.test.ts`, `tests/unit/backupV2Validator.test.ts`, `tests/integration/backupExportImport.test.ts`
- **Modify:**
  - `vite.config.ts` & `src/vite-env.d.ts` (inject `__APP_VERSION__` from `package.json` = `"0.0.0"`; `package.json` untouched)
  - `src/data/repositories/interfaces.ts` (add `BackupRepositoryV2`)
- **Tests & acceptance:** Byte-identical deterministic export (normalizing `exportedAt`); known SHA-256 vectors; `> 25 MB` rejected before reading text; `v1`, unknown fields, tampered payload, bad dates, invalid splits (±1 paisa), broken references, and `> 100k`/`> 50k` caps all rejected with zero DB writes.

### Stage M6.3.2 — Safe Restore, Recovery Snapshot & Backup UI
- **Depends on:** M6.3.1 (build `recoveryTypes.ts`, `recoverySchema.ts`, and `ledgerCoordinator.ts` first, then `restoreService.ts` + UI).
- **Create:**
  - `src/domain/backup/recoveryTypes.ts` (`RestoreState`, `RecoverySnapshotV1`, `validateRestoreState()`, typed errors: `RecoveryMetadataUnavailableError`, `RestoreRecoveryRequiredError`, `StaleTabSessionError`, `RestoreLockBusyError`, `WebLocksUnavailableError`)
  - `src/data/database/recoverySchema.ts` (`RecoveryDatabase` v1 + `on('populate')` `'IDLE'` seed)
  - `src/data/backup/restoreService.ts`:
    - Fail closed if `!navigator.locks`.
    - Single `'r'` 7-store snapshot write → separate read-back verify (counts + SHA-256) → mark `'READY'` (abort before touching production DB on failure or `QuotaExceededError`).
    - Set `meta['restoreState'].activeRestore = true` before Phase 2.
    - **Phase 2:** One 7-store Dexie `'rw'` transaction (clear child→parent, `bulkAdd` parent→child, in-tx `.count()` verify, throw on any error).
    - **Phase 3:** Re-read all 7 stores, verify counts + `calculateTripBalances` (`allPassed && netBalanceSumMinor === 0`).
    - **On Phase 3 pass:** One atomic recovery DB `'rw'` transaction (`[snapshots, meta]`) increments `restoreGeneration`, sets `activeRestore = false`, sets `lastRestoreId`, marks snapshot `'COMPLETED'`; retain snapshot until user dismisses/replaces; trigger `window.location.reload()`.
    - **On Phase 2/3 failure:** Preserve snapshot (`'FAILED'`), keep `activeRestore = true` (blocks ordinary writes), expose `replayRecoverySnapshot()` using the exact same Phase 2 + Phase 3 + finalization sequence.
  - `src/features/backup/BackupView.tsx` & `src/features/backup/RecoveryStatusBanner.tsx` (export, file select, validation errors, impact preview, *"Export Current Data First"*, mandatory close-other-tabs/PWAs checkbox + honest limit note, typed **`REPLACE`**, disabled restore/recovery without `navigator.locks`, non-dismissible recovery banner, safe metadata-unavailable pause banner)
  - `tests/integration/safeRestoreAndRecovery.test.ts`, `tests/unit/backupView.test.tsx`
- **Modify:**
  - `src/app/App.tsx` & `src/app/AppShell.tsx` (mount `BackupView` when `backupRepository` is provided, render `RecoveryStatusBanner`; update M6 copy cleanly)
- **Tests & acceptance:** Full 7-store export → modify/wipe → restore round-trip; Phase 2 error rolls back cleanly with snapshot preserved & barrier active; Phase 3 failure does not bump `restoreGeneration`; replay restores original data & clears barrier only after Phase 3 passes; `navigator.locks` absent disables restore/recovery while export still works; UI requires both checkbox and exact `REPLACE`.

### Stage M6.3.3 — Coordination, 18 Write Paths & Regression
- **Depends on:** M6.3.2 (`recoverySchema.ts` & `recoveryTypes.ts`).
- **Create:**
  - `src/data/coordination/ledgerCoordinator.ts` (`runCoordinatedMutation()`, `runExclusiveLedgerOperation()`, non-authoritative `localStorage` generation mirror, mounted generation tracking)
  - `tests/integration/ledgerCoordinator.test.ts` (mock `LockManager` for shared/exclusive/`ifAvailable`, absent `navigator.locks`, `localStorage` cleared/corrupt tests)
  - `tests/unit/coordinationCoverageAudit.test.ts` (static scan + behavioral barrier-rejection smoke test verifying all 18 write paths route through `runCoordinatedMutation()`)
- **Modify:**
  - `src/data/database/schema.ts` (`ensureSeedCategories` accepts optional coordinator defaulting to real fail-closed coordinator; **schema `v2` unchanged**)
  - `src/data/repositories/dexieRepositories.ts` (wrap all 17 write methods across Trip [2], Friend [6], Expense [5], Settlement [4]; in `DexieDatabaseHealthRepository.getHealthSnapshot()`, catch coordination refusal on the *optional* seed write so read-only counts & export keep working when blocked)
  - `src/app/App.tsx` (wire single shared coordinator into all repositories)
  - Test isolation updates only: `tests/integration/database.test.ts`, `tests/integration/tripsAndFriends.test.ts`, `tests/integration/m3m5IntegrityHardening.test.ts`, `tests/integration/m3m5FinalConsistencyPatch.test.ts`, `tests/unit/tripsAndFriendsUi.test.tsx` (inject isolated disposable recovery DB coordinator per test DB name)
- **Tests & acceptance:** All **21/21** M3–M5 integrity tests pass; `bun run test` passes; coordination audit fails CI if a synthetic uncoordinated write is added; missing/corrupt/unreadable `meta['restoreState']` or `activeRestore === true` or stale `restoreGeneration` rejects every ordinary write with zero DB mutation and never falls back to `localStorage`.

### Stage M6.3.4 — Final Acceptance
- **Verify:** `bun run lint` (`tsc --noEmit`), `bun run typecheck:tests`, `bun run test`, `bun run test:integrity`, `bun run build`.
- **Manual/device checklist (recorded honestly if unavailable in headless env):** Multi-tab & PWA close warning behavior, `navigator.locks` present/absent browser check, offline PWA reload persistence, Android WebView file export/import & memory check with a large backup (near 25 MB).
- **Create (upon execution, after authorization):** `docs/reports/M6_3_LITE_ACCEPTANCE_REPORT.md` + status update in `docs/ROADMAP.md` & `docs/CHANGELOG.md`.

---

## 5. Minimal Dependency Sequence

1. `M6.3.1` core backup/validation (independent, zero blast radius)
2. Recovery DB + coordinator core (`recoveryTypes.ts`, `recoverySchema.ts`, `ledgerCoordinator.ts`)
3. `M6.3.2` restore service + recovery replay + Backup UI
4. `M6.3.3` wrap all 18 write paths + automated coverage audit + full regression
5. `M6.3.4` final build/test/manual acceptance verification

---

## 6. Essential Error Handling & Recovery Behaviour

- **Export/read-only view:** Always allowed (even without `navigator.locks` or when recovery metadata is paused/unavailable) so users never lose access to external backup.
- **Invalid/corrupt recovery DB or `meta['restoreState']`:** Fail closed — reject ordinary coordinated writes with:
  > *"Changes are temporarily paused because Smart Split Bills could not verify recovery protection data. Your existing ledger has not been modified. Please refresh the app or export a backup before retrying."*
  Never fall back to `localStorage` or silently reset metadata.
- **Restore/recovery failure:** Zero partial production writes during Phase 2 rollback; no auto-rollback after commit; keep `activeRestore = true` and verified snapshot preserved; offer controlled **"Restore Pre-Restore Snapshot"** replay.
- **Quota exhaustion (`QuotaExceededError`) during snapshot:** Cancel before Phase 2; production DB untouched; advise exporting an external backup first.

---

## 7. Risks, Conflicts with M6.2 Rev 5 & Non-Simplifiable Safeguards

### Conscious Conflicts with M6.2 Rev 5 (Authorized Simplifications)
- **No `BroadcastChannel` / SW `clients.matchAll` discovery:** Removes active-client auto-blocking and close/reload broadcasts specified in Rev 5. Mitigated operationally by the mandatory close-other-instances checkbox and honestly disclosing that older/suspended/uncoordinated tabs cannot be detected automatically.
- **No 6-boundary crash matrix or 8-state snapshot machine:** Collapsed to `'READY' | 'FAILED' | 'COMPLETED'` + `activeRestore` boolean. Slightly coarser crash diagnostics (crash right before vs. right after Phase 2 both land in `activeRestore === true`), with the same safe behavior: block writes and offer verified snapshot replay.

### Other Risks
- **No `ajv` installed:** Pure-TS validator avoids adding a dependency and CSP `new Function` issues.
- **25 MB Android WebView memory (~3–5× heap):** Release intermediate JSON/strings promptly; verify on a real device in M6.3.4.
- **`getHealthSnapshot()` side effect:** Must degrade gracefully to read-only counts if `ensureSeedCategories()` is blocked by coordinator.
- **No local Git repo:** Cannot branch/commit/revert with Git in `/app/applet`.
- **Single-origin shared quota:** Clearing site data or device loss wipes both `smart-split-bills-db` and `smart-split-bills-recovery-db`; external JSON backups remain essential.

### Safeguards That CANNOT Safely Be Simplified
1. **Fail closed when `navigator.locks` is unavailable** (disable replacement restore & recovery replay).
2. **Fail closed on missing, unreadable, or invalid `meta['restoreState']`** (never fall back to `localStorage`).
3. **Consistent single `'r'` 7-store snapshot + read-back count & SHA-256 verification** before Phase 2.
4. **Durable `activeRestore` barrier committed before Phase 2** and **atomically cleared with `restoreGeneration += 1`** only after Phase 3 verification passes.
5. **All 18 existing write paths wrapped in `runCoordinatedMutation()`** + automated audit test preventing future bypass.
6. **Single 7-store atomic Dexie `'rw'` replacement transaction** + independent post-commit `calculateTripBalances` verification.
7. **Strict validation (`additionalProperties: false`, SHA-256, reject `v1`, `OD-05` caps)** and explicit typed `REPLACE` + close-other-instances confirmation.
8. **Zero changes** to Dexie schema `v2`, `APP_VERSION = "0.0.0"`, CI config, dependencies, or M3–M5 financial rules.

---

**STOPPING HERE — awaiting owner review and separate authorization before starting Stage M6.3.1.**
