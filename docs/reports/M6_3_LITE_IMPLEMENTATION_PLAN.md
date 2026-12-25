# Smart Split Bills — M6.3 Lite Implementation Plan (Rev 2 — Corrected) *(PLAN ONLY)*

**Date:** 2026-12-25  
**M6.1 Status:** **CLOSED** (2026-12-24)  
**M6.2 Status:** **CLOSED — Owner Approved Rev 5 (2026-12-25)**  
**M6.3 Lite Status:** **PLAN ONLY — Awaiting separate implementation authorization**  
**Scope Notice:** Zero source code, tests, dependencies, schemas, or configuration were modified. This document updates the saved plan report only.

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

## 3. Minimal Architecture (M6.3 Lite — Corrected)

### A. Separate Recovery Database (`smart-split-bills-recovery-db`, `recoverySchemaVersion: 1`)
- **`meta` store (key `'restoreState'`):**
  ```json
  {
    "restoreGeneration": 0,
    "activeRestore": false,
    "activeRestoreId": null,
    "activeSnapshotId": null,
    "lastRestoreId": null,
    "updatedAt": "2026-12-25T00:00:00.000Z"
  }
  ```
  - **When inactive:** `activeRestore === false`, `activeRestoreId === null`, `activeSnapshotId === null`.
  - **When active:** `activeRestore === true`, and **both** `activeRestoreId` and `activeSnapshotId` must be valid non-empty strings referencing the corresponding restore operation and the verified recovery snapshot in `snapshots`.
  - **Strict fail-closed validation:** Any missing, unreadable, inconsistent, or invalid state (`activeRestore === false` with non-null IDs; `activeRestore === true` with null/empty/invalid IDs; non-safe-integer/negative `restoreGeneration`; invalid timestamp; or `activeSnapshotId` / `activeRestoreId` failing to match a valid recovery snapshot) **fails closed** with zero production DB write.
  - **Initialization rule:** Use Dexie **`on('populate')` ONLY** for first-time initialization of `smart-split-bills-recovery-db` (seeding the valid inactive record once). **Never** automatically recreate, repair, or silently reset missing or invalid recovery metadata after initial database creation — fail closed instead.

- **`snapshots` store (key `'latest'`):**
  - Stores the single pre-restore 7-store envelope (`recoveryFormatId`, `recoverySchemaVersion: 1`, `snapshotId`, `restoreId`, `createdAt`, `sourceAppVersion`, `sourceDexieSchemaVersion: 2`, `status: 'READY' | 'FAILED' | 'COMPLETED'`, `recordCounts`, `data`, `integrity` SHA-256 excluding mutable `status` and `integrity`).
  - **Lifecycle invariants:**
    - Capture all 7 production stores in one `'r'` transaction → durably write snapshot → read back & verify all 7 counts + SHA-256 → **only then** mark `'READY'`.
    - **Never** allow a failed or unverified snapshot to authorize restore.
    - A verified snapshot **must survive** failed or interrupted restores (never deleted or overwritten while `activeRestore === true`).
    - **Never** clear `activeRestore`, `activeRestoreId`, or `activeSnapshotId` before **independent Phase 3 verification AND one atomic recovery DB `'rw'` finalization transaction (`[snapshots, meta]`)** complete.

### B. Single Canonical Coordinator Path
- **Canonical path:** `src/data/coordination/ledgerCoordinator.ts` (one coordinator module for the entire app — **never** create a second coordinator).
- Uses named Web Lock **`ssb-ledger-mutation`** (`mode: 'shared'` for ordinary writes, `mode: 'exclusive'` with `ifAvailable: true` for restore/recovery).
- `localStorage` is **strictly a non-authoritative cache** (never consulted as fallback when recovery DB or `meta['restoreState']` is unavailable/invalid).

### C. Zero-Dependency Strict Validator
- Pure-TS Draft-2020-12-equivalent validator in `src/domain/backup/backupV2Validator.ts` (`additionalProperties: false`, no `new Function`/CSP issues, zero new npm dependencies).

---

## 4. Implementation Stages, Corrected Dependency Order & Exact Files

### Stage M6.3.1 — Core Backup & Validation *(Zero changes to existing repositories or DB writes)*
- **Create:**
  - `src/domain/backup/backupV2Types.ts` (`BackupEnvelopeV2`, `formatId: "smart-split-bills-backup"`, `backupSchemaVersion: 2`, caps `25 MB` / `100,000` total / `50,000` per store, `CANONICALIZATION_ID`)
  - `src/domain/backup/canonicalJson.ts` (recursive UTF-16 code-unit sorted-key compact JSON; rejects `NaN`, `Infinity`, `undefined`, `__proto__`)
  - `src/domain/backup/backupV2Validator.ts` (strict schema, unknown-field rejection, legacy `v1` rejection, length/date/UTC/currency checks, duplicate IDs & composite uniqueness, referential integrity allowing archived friends on historical records, `ASSUMP-001`–`004` & `calculateTripBalances` zero-sum invariants, `recordCounts` parity, independent size/count caps)
  - `src/data/backup/checksum.ts` (`crypto.subtle.digest('SHA-256', ...)`, 64-char lowercase hex, clear error if `crypto.subtle` unavailable)
  - `src/data/backup/backupExporter.ts` (single `'r'` 7-store transaction, `id`-sorted arrays, preserves archived & soft-deleted records, closes tx before hashing)
  - `src/data/backup/backupImporter.ts` (checks `file.size <= 25 MB` before `file.text()`, runs validator + SHA-256 verification, outputs immutable `ValidatedRestorePlan`)
  - `tests/unit/canonicalJson.test.ts`, `tests/unit/backupV2Validator.test.ts`, `tests/integration/backupExportImport.test.ts`
- **Modify:**
  - `vite.config.ts` & `src/vite-env.d.ts` (inject `__APP_VERSION__` from `package.json` = `"0.0.0"`; `package.json` untouched)
  - `src/data/repositories/interfaces.ts` (add `BackupRepositoryV2`)
- **Tests & acceptance:** Byte-identical deterministic export (normalizing `exportedAt`); known SHA-256 vectors; `> 25 MB` rejected before reading text; `v1`, unknown fields, tampered payload, bad dates, invalid splits (±1 paisa), broken references, and `> 100k`/`> 50k` caps all rejected with zero DB writes.

### Stage M6.3.2 — Recovery Foundation, Coordinator Foundation, Safe Restore & Backup UI
- **Strict internal order (coordinator foundation built BEFORE `restoreService.ts`):**
  1. `src/domain/backup/recoveryTypes.ts` (`RestoreState`, `RecoverySnapshotV1`, `SnapshotStatus = 'READY' | 'FAILED' | 'COMPLETED'`, strict `validateRestoreState()` enforcing active/inactive ID consistency, `validateActiveBarrierReference()`, typed errors: `RecoveryMetadataUnavailableError`, `RestoreRecoveryRequiredError`, `StaleTabSessionError`, `RestoreLockBusyError`, `WebLocksUnavailableError`)
  2. `src/data/database/recoverySchema.ts` (`RecoveryDatabase` v1; **`on('populate')` ONLY** for first-time inactive `meta['restoreState']` seed — zero auto-recreation on later opens)
  3. **`src/data/coordination/ledgerCoordinator.ts`** *(foundation — extended in M6.3.3, never duplicated)*: `LOCK_NAME = 'ssb-ledger-mutation'`, `isWebLocksSupported()`, `runCoordinatedMutation()` (shared lock + strict metadata read/validate + generation match + inactive barrier check), `runExclusiveLedgerOperation()` (fail closed if `!navigator.locks`, acquire `{ mode: 'exclusive', ifAvailable: true }`), non-authoritative `localStorage` cache helper
  4. `src/data/backup/restoreService.ts` *(depends on steps 1–3 + M6.3.1)*:
     - Fail closed immediately if `!navigator.locks`.
     - Execute inside `runExclusiveLedgerOperation()` (never held during user review / typing `REPLACE`).
     - Capture all 7 stores in one `'r'` tx → durably write snapshot → read back & verify counts + SHA-256 → mark **`'READY'`** (abort before Phase 2 on any error or `QuotaExceededError`; failed/unverified snapshot can never authorize restore).
     - Commit durable barrier in one recovery DB `'rw'` tx (`[snapshots, meta]`): confirm snapshot is verified **`'READY'`** and matches IDs, then set `activeRestore = true`, `activeRestoreId = restoreId`, `activeSnapshotId = snapshotId`, `updatedAt = now`.
     - **Phase 2:** One 7-store Dexie `'rw'` transaction (clear child→parent, `bulkAdd` parent→child, in-tx `.count()` verify, abort/throw on any error).
     - **Phase 3:** Re-read all 7 stores independently, verify all 7 counts + `calculateTripBalances` (`allPassed && netBalanceSumMinor === 0`).
     - **On Phase 3 pass:** One atomic recovery DB `'rw'` finalization tx (`[snapshots, meta]`): increment `restoreGeneration`, set `activeRestore = false`, `activeRestoreId = null`, `activeSnapshotId = null`, `lastRestoreId = restoreId`, `updatedAt = now`, mark snapshot **`'COMPLETED'`**; only then mirror `restoreGeneration` to `localStorage` cache and execute `window.location.reload()`. Retain verified snapshot until user dismisses or next restore replaces it.
     - **On Phase 2/3 failure:** Preserve snapshot (mark **`'FAILED'`** inside recovery DB `'rw'` tx), keep `activeRestore = true` with valid `activeRestoreId`/`activeSnapshotId`, and expose `replayRecoverySnapshot()` (validates retained snapshot integrity + barrier reference, then replays through the exact same Phase 2 + Phase 3 + atomic finalization tx).
  5. `src/features/backup/BackupView.tsx` & `src/features/backup/RecoveryStatusBanner.tsx` (export, file select, validation errors, impact preview, *"Export Current Data First"*, mandatory close-other-tabs/PWAs checkbox + honest limit note, typed **`REPLACE`**, disabled restore/recovery without `navigator.locks`, non-dismissible recovery banner, safe metadata-unavailable pause banner)
  6. Wire `#/backup` & `RecoveryStatusBanner` in `src/app/App.tsx` and `src/app/AppShell.tsx`.
- **Tests:** `tests/unit/recoveryMetadataValidation.test.ts`, `tests/integration/recoveryDatabase.test.ts`, `tests/integration/safeRestoreAndRecovery.test.ts`, `tests/unit/backupView.test.tsx`.
- **Acceptance:** First-time `on('populate')` seeds valid inactive metadata; deleting/corrupting `meta['restoreState']` later is **never** auto-recreated and fails closed; active barrier with missing/mismatched `activeRestoreId` or `activeSnapshotId` fails closed; unverified/failed snapshot cannot authorize restore; full 7-store export → modify/wipe → restore round-trip passes; Phase 2 error rolls back cleanly while preserving snapshot & keeping barrier active; Phase 3 failure does not advance `restoreGeneration` or clear barrier; replay restores original data and clears barrier only after Phase 3 + atomic finalization commit; absent `navigator.locks` disables restore/recovery while export still works; UI requires both checkbox and exact `REPLACE`.

### Stage M6.3.3 — Extend Coordinator, Wire All 18 Write Paths & Regression
- **Depends on:** M6.3.2 (**extends `src/data/coordination/ledgerCoordinator.ts`** — no second coordinator!).
- **Modify:**
  - `src/data/coordination/ledgerCoordinator.ts` (complete mounted-generation lifecycle hooks, repository integration defaults, and explicit non-reentrancy checks)
  - `src/data/database/schema.ts` (`ensureSeedCategories` accepts optional coordinator defaulting to real fail-closed coordinator; **schema `v2` unchanged**)
  - `src/data/repositories/dexieRepositories.ts` (wrap all 17 write methods: Trip [2], Friend [6], Expense [5], Settlement [4]; in `DexieDatabaseHealthRepository.getHealthSnapshot()`, catch coordination refusal on the *optional* seed write so read-only counts & export keep working when blocked)
  - `src/app/App.tsx` (share the single `ledgerCoordinator` instance across all repositories and backup/recovery services)
  - Test isolation updates only: `tests/integration/database.test.ts`, `tests/integration/tripsAndFriends.test.ts`, `tests/integration/m3m5IntegrityHardening.test.ts`, `tests/integration/m3m5FinalConsistencyPatch.test.ts`, `tests/unit/tripsAndFriendsUi.test.tsx` (inject isolated disposable recovery DB coordinator per test DB name)
- **Create:**
  - `tests/integration/ledgerCoordinator.test.ts` (mock `LockManager` for shared/exclusive/`ifAvailable`, absent `navigator.locks`, `localStorage` cleared/corrupt, active/inactive ID consistency, missing metadata never auto-recreated)
  - `tests/unit/coordinationCoverageAudit.test.ts` (static scan + behavioral barrier-rejection smoke test verifying all 18 write paths route through `runCoordinatedMutation()`)
- **Tests & acceptance:** All **21/21** M3–M5 integrity tests pass; `bun run test` passes; coordination audit fails CI if an uncoordinated write is added; missing/corrupt/unreadable/inconsistent `meta['restoreState']`, `activeRestore === true`, or stale `restoreGeneration` rejects every ordinary write with zero DB mutation and never falls back to `localStorage`.

### Stage M6.3.4 — Final Acceptance
- **Verify:** `bun run lint` (`tsc --noEmit`), `bun run typecheck:tests`, `bun run test`, `bun run test:integrity`, `bun run build`.
- **Manual/device checklist (recorded honestly if unavailable in headless env):** Multi-tab & PWA close warning behavior, `navigator.locks` present/absent browser check, offline PWA reload persistence, Android WebView file export/import & memory check with a large backup (near 25 MB).
- **Create (upon execution, after authorization):** `docs/reports/M6_3_LITE_ACCEPTANCE_REPORT.md` + status update in `docs/ROADMAP.md` & `docs/CHANGELOG.md`.

---

## 5. Minimal Dependency Sequence

1. **M6.3.1:** Core backup, canonicalization, checksum, strict validator, importer (independent, zero blast radius)
2. **M6.3.2 (Steps 1–3):** `recoveryTypes.ts` → `recoverySchema.ts` (`on('populate')` only) → **`src/data/coordination/ledgerCoordinator.ts`** foundation
3. **M6.3.2 (Steps 4–6):** `restoreService.ts` → `BackupView.tsx` & `RecoveryStatusBanner.tsx` → `App.tsx` / `AppShell.tsx` wiring
4. **M6.3.3:** Extend `src/data/coordination/ledgerCoordinator.ts` → wire all 18 write paths → automated coverage audit → full regression
5. **M6.3.4:** Final build/test/manual acceptance verification

---

## 6. Essential Error Handling & Recovery Behaviour

- **Export & read-only viewing:** Always allowed (even without `navigator.locks` or when recovery metadata is paused/unavailable) so users never lose external backup access.
- **Missing, unreadable, invalid, or inconsistent recovery metadata (`meta['restoreState']`):** Never auto-recreate after initial `on('populate')`; never fall back to `localStorage`; reject ordinary coordinated writes with:
  > *"Changes are temporarily paused because Smart Split Bills could not verify recovery protection data. Your existing ledger has not been modified. Please refresh the app or export a backup before retrying."*
- **Restore/recovery failure:** Zero partial production writes during Phase 2 rollback; no auto-rollback after commit; keep `activeRestore = true`, `activeRestoreId`, `activeSnapshotId`, and the verified snapshot preserved (`'FAILED'`); offer controlled **"Restore Pre-Restore Snapshot"** replay.
- **Quota exhaustion (`QuotaExceededError`) during snapshot:** Cancel before setting barrier / Phase 2; production DB untouched; advise exporting an external backup first.

---

## 7. Alignment with M6.2 Rev 5 (Preserved vs. Approved Lite Simplifications)

### Explicitly Simplified (Owner-Approved Lite Direction)
- No elaborate 6-boundary crash state machine (collapsed to `activeRestore` + valid IDs + snapshot `'READY' | 'FAILED' | 'COMPLETED'`).
- No `BroadcastChannel` or Service Worker `clients.matchAll` client discovery (replaced operationally by mandatory close-other-tabs/PWAs confirmation + honest disclosure that older/suspended/uncoordinated tabs cannot always be detected).
- No extra intermediate snapshot lifecycle states beyond `READY` / `FAILED` / `COMPLETED`.

### Preserved M6.2 Rev 5 Requirements (Unchanged)
- Full 7-store Dexie `v2` backup & recovery payloads preserving IDs, timestamps, currency settings, archived friends, and soft-deleted records.
- `formatId: "smart-split-bills-backup"`, `backupSchemaVersion: 2`, `recoverySchemaVersion: 1`, `APP_VERSION = "0.0.0"`, Dexie schema `v2` (all four versions independent).
- Strict schema (`additionalProperties: false`), canonical SHA-256 verification, legacy `v1` rejection, independent `OD-05` limits (25 MB / 100k total / 50k per store).
- Full replacement only (no merge/selective restore), impact preview, *"Export Current Data First"*, typed `REPLACE`, close-other-instances confirmation, no claim of unconditional cross-tab safety.
- Separate `smart-split-bills-recovery-db`, `on('populate')`-only initial seed, fail-closed recovery metadata policy (never fall back to `localStorage`, never auto-recreate missing/invalid metadata).
- Named Web Lock `ssb-ledger-mutation`, fail closed without `navigator.locks` (disable replacement restore & recovery replay).
- Single `'r'` 7-store snapshot + read-back verification before `READY`; verified snapshot survives failures; durable active-restore barrier with valid `activeRestoreId` & `activeSnapshotId`; atomic recovery DB finalization tx only after independent Phase 3 verification.
- All 18 existing write paths wrapped in `runCoordinatedMutation()` + automated coverage audit test.
- Zero changes to M3–M5 financial logic, dependencies, `package.json`, `bun.lock`, CI config, or Android workspace.

### Remaining Risks
- **No `ajv` installed:** Pure-TS validator avoids adding a dependency and CSP `new Function` issues.
- **25 MB Android WebView memory (~3–5× heap):** Release intermediate JSON/strings promptly; verify on real device in M6.3.4.
- **`getHealthSnapshot()` side effect:** Degrade gracefully to read-only counts if `ensureSeedCategories()` is blocked by coordinator.
- **No local Git repo:** Cannot branch/commit/revert locally via Git in `/app/applet`.
- **Single-origin shared quota:** Clearing site data or device loss wipes both IndexedDB databases; external backups remain essential.

---

**STOPPING HERE — awaiting owner authorization before starting Stage M6.3.1.**
