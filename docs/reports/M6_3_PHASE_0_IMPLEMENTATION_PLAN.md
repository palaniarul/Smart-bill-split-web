# M6.3 Phase 0 — Implementation Plan & Technical Risk Review

**Date:** 2026-12-25  
**M6.1 Status:** **CLOSED** (2026-12-24)  
**M6.2 Status:** **CLOSED — Owner Approved Rev 5 on 2026-12-25**  
**M6.3 Status:** **AUTHORIZED — Phase 0 Implementation Planning Complete (Awaiting Sequence Approval)**  
**Task Type:** Read-only inspection + Phase 0 planning + minimal milestone-status documentation update. **Zero application implementation performed.**

---

## 1. Confirmed Project Root, Environment & Git Status

### Verified Findings (Directly Inspected)
- **Actual project root & cwd:** `/app/applet` (Web-first Vite + React + TypeScript + Dexie + Bun project directly at root; **not** a `smart-split-bills-web/` subdirectory, and no separate `android/` workspace directory exists inside `/app/applet`).
- **Git status:** **NOT A GIT REPOSITORY** (`git rev-parse --show-toplevel` returned `fatal: not a git repository (or any of the parent directories): .git`). No branch, remote, or authoritative GitHub URL exists locally. No repository was created and no remotes were modified.
- **Package manager & lockfile:** Bun (`bun.lock`, 112,670 bytes).
- **Package metadata (`package.json`):**
  - `"name": "react-example"` (template name), `"version": "0.0.0"`.
  - Runtime deps relevant to ledger/app: `dexie@^4.4.7`, `react@^19.0.1`, `react-dom@^19.0.1`, `lucide-react@^0.546.0`, `vite@^8.3.0`, `@tailwindcss/vite@^4.3.3`.
  - Test/dev deps: `vitest@^5.1.2`, `fake-indexeddb@^6.2.9`, `jsdom@^31.3.0`, `@testing-library/jest-dom@^8.0.0`, `typescript@^7.0.2`.
  - Scripts: `dev`, `build`, `preview`, `clean`, `lint` (`tsc --noEmit`), `typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`), `test` (`vitest run`), `test:integrity`.
  - **Notable gaps verified:**
    1. **No JSON Schema validator package** (e.g., `ajv`) is installed in `package.json`.
    2. `eslint.config.js` exists (including the `src/domain` isolation rule), **but `eslint` packages are NOT installed** in `package.json` (`npm run lint` / `bun run lint` runs `tsc --noEmit` only).
    3. `vite.config.ts` does **not** yet inject `__APP_VERSION__` via `define`.
    4. `firebase-applet-config.json`, `firebase`, `express`, and `@google/genai` exist as workspace template artifacts (unused by the local-first Dexie ledger; untouched).
- **Verified Dexie schema & repositories:**
  - `src/data/database/schema.ts`: `DEFAULT_DATABASE_NAME = 'smart-split-bills-db'`, `CURRENT_SCHEMA_VERSION = 2`, 7 stores (`trips`, `friends`, `tripFriends`, `categories`, `expenses`, `expenseParticipants`, `settlements`), additive v1 → v2 migration, `ensureSeedCategories(db)`.
  - `src/data/repositories/dexieRepositories.ts`: 6 repository classes (`DexieTripRepository`, `DexieFriendRepository`, `DexieCategoryRepository`, `DexieExpenseRepository`, `DexieSettlementRepository`, `DexieDatabaseHealthRepository`). **17 repository write methods + `ensureSeedCategories` = 18 existing mutation paths** confirmed.
  - `src/data/repositories/interfaces.ts`: **`BackupRepository` stub exists** (lines 107–111), typed strictly against legacy **`BackupEnvelopeV1`** (`exportAll`, `exportTrip`, `restoreAllAtomic`). Verified via `grep`: **zero call sites** reference `BackupRepository` or `BackupEnvelopeV1` outside `interfaces.ts` and `types.ts`.
- **Verified domain layer:** Pure TS under `src/domain/` (`types.ts`, `guards.ts`, `moneyAndSplits.ts`, `balanceEngine.ts`, `settlementEngine.ts`, `tripReports.ts`). Key length constants live across `types.ts` (trip/friend/expense) and `settlementEngine.ts` (`MAX_SETTLEMENT_REFERENCE_LENGTH = 80`, `MAX_SETTLEMENT_NOTES_LENGTH = 500`).
- **Verified UI shell & PWA:** `src/app/App.tsx`, `src/app/AppShell.tsx` (already includes `#/backup` nav route + placeholder card; calls `loadHealthSnapshot()` on mount and after every data change), `src/app/routes.ts`, `public/sw.js` (app-shell SW v1, does not touch IndexedDB), `capacitor.config.ts` (`webDir: 'dist'`, `androidScheme: 'https'`).
- **Verified tests (`vitest.config.ts` + `tests/setup.ts`):** `jsdom` environment + `fake-indexeddb/auto` + `@testing-library/jest-dom/vitest`. 4 integration test files + 8 unit test files exist. `tests/unit/appShell.test.tsx:76` asserts `/scheduled for m6/i` when `backupRepository` is omitted.
- **Verified documentation:** `docs/BACKUP_RESTORE.md`, `docs/DECISIONS_AND_ASSUMPTIONS.md`, `docs/ROADMAP.md`, `docs/CHANGELOG.md`, `docs/reports/M6_2_BACKUP_FORMAT_DESIGN_REPORT.md` (Rev 5), and frozen `docs/schemas/backup-format-v1.schema.json`.

### Assumptions / Non-Verified Items
- Android WebView behavior (memory overhead on 25 MB backups, `navigator.locks` availability, `BroadcastChannel` / `clients.matchAll` behavior, file picker export/import) **cannot be verified in this headless Linux environment** and requires manual/device testing in Subphase 12 / M7.
- Whether `eslint` is intended to be restored later is outside M6.3 scope (do not install unnecessarily).

---

## 2. M6.2 Closure Documentation Confirmation

Updated **milestone-status lines only** (approved M6.2 technical decisions untouched):
- `docs/BACKUP_RESTORE.md` — M6.2 `CLOSED — Owner Approved Rev 5 (2026-12-25)`, M6.3 `AUTHORIZED — Implementation Planning Underway (Phase 0)`.
- `docs/DECISIONS_AND_ASSUMPTIONS.md` — same status banner + section 5 gate note.
- `docs/ROADMAP.md` — same status banner + M6.2/M6.3 entries pointing to this plan.
- `docs/CHANGELOG.md` — appended M6.2 Rev 5 closure / M6.3 Phase 0 authorization entry.
- `docs/reports/M6_2_BACKUP_FORMAT_DESIGN_REPORT.md` — **preserved untouched** as the approved Rev 5 design record.

---

## 3. M6.3 Approved Design Baseline Summary (M6.2 Rev 5)

- **Backup format:** `formatId: "smart-split-bills-backup"`, `backupSchemaVersion: 2`, `APP_VERSION = "0.0.0"`, all 7 Dexie v2 stores verbatim (incl. archived friends, soft-deleted records, original IDs, dates, currencies, relationships), strict schema (`additionalProperties: false`), canonical SHA-256 (`sorted-keys-utf8-no-ws-v1`), reject legacy `v1`, caps: **25 MB / 100,000 total / 50,000 per store**.
- **Recovery DB:** `smart-split-bills-recovery-db` (`recoverySchemaVersion: 1`), independent recovery envelope + SHA-256 (excluding mutable `status`, `statusUpdatedAt`, `integrity`), single `'r'` 7-store snapshot capture, `READY` only after durable write + read-back verification.
- **Cross-tab coordination:** Named Web Lock `ssb-ledger-mutation` (`shared` for ordinary writes, `exclusive` with `ifAvailable: true` for restore/recovery); **fail closed** when `navigator.locks` is unavailable (disable replacement restore & recovery replay; no `localStorage` coordination fallback).
- **Durable restore barrier & metadata fail-closed:** `meta['restoreState']` (`restoreGeneration`, `lastRestoreId`, `lastCompletedAt`, `activeRestoreId`, `activeRestoreStatus`, `activeSnapshotId`, `activeUpdatedAt`); fail closed on DB open failure or missing/unreadable/invalid metadata (`RecoveryMetadataUnavailableError`, never fall back to `localStorage`); block stale tabs (`StaleTabSessionError`) and unfinished restores (`RestoreRecoveryRequiredError`); atomic finalization tx (`[snapshots, meta]`) only after independent Phase 3 verification.
- **Repository coordination:** All **18 existing mutation paths** + future backup/recovery writes routed through `runCoordinatedMutation()`, protected by an automated audit/test preventing future bypass.
- **Old-tab safeguard:** Explicit confirmation that all other same-origin tabs/windows/installed PWA instances (incl. older versions) are closed; best-effort active-client detection blocking start; close/reload broadcast; explicit disclosure that detection cannot prove closure and no unconditional cross-tab safety is claimed.
- **Preservation:** Zero changes to M3–M5 financial logic, integer minor-unit math, deterministic equal-split remainders, custom-share rules, or production Dexie schema `v2`.

---

## 4. Dependency-Ordered M6.3 Implementation Subphases

Each subphase is independently reviewable, small, and gated by explicit tests and owner/reviewer sign-off before proceeding.

### Subphase 1 — Recovery Database Schema, Initialization & Metadata Validation
- **Dependencies:** None (approved M6.2 Rev 5 baseline).
- **Exact files (likely):**
  - *New:* `src/data/database/recoverySchema.ts` (`RecoveryDatabase`, `DEFAULT_RECOVERY_DATABASE_NAME = 'smart-split-bills-recovery-db'`, `RECOVERY_SCHEMA_VERSION = 1`, `snapshots` & `meta` stores, `on('populate')` bootstrap of `meta['restoreState']`).
  - *New:* `src/domain/backup/recoveryTypes.ts` (pure TS types, `ActiveRestoreStatus`, `SnapshotStatus`, strict `validateRestoreStateMetadata()`, `RecoveryMetadataUnavailableError`, `StaleTabSessionError`, `RestoreRecoveryRequiredError`).
  - *New tests:* `tests/unit/recoveryMetadataValidation.test.ts`, `tests/integration/recoveryDatabase.test.ts`.
- **Responsibilities:** Define independent recovery DB v1, atomic initial `'IDLE'` `meta['restoreState']` seed, strict runtime validator (types, safe non-negative integer `restoreGeneration`, allowed statuses, consistent `activeRestoreId`/`activeSnapshotId` nullability), safe user-facing error message constant.
- **Atomicity & failure behavior:** `on('populate')` seeds `'IDLE'` atomically on first creation. Open/read failures or corrupt/missing/invalid `meta['restoreState']` throw `RecoveryMetadataUnavailableError` without mutating either DB or falling back to `localStorage`.
- **Required tests:** First-run bootstrap creates valid `'IDLE'` record; reopening preserves state; missing key, corrupt shape, negative/float/NaN generation, unknown status, and mismatched barrier nullability all fail validation cleanly; production DB remains untouched and at `v2`.
- **Acceptance criteria:** Recovery DB opens independently of `smart-split-bills-db`; pure domain validator has zero React/Dexie/DOM imports; all tests pass.
- **Risks & rollback:** Risk of bootstrap race across two simultaneous tabs opening a brand-new DB (Dexie/IndexedDB `onupgradeneeded` serializes version-1 creation per origin, so only one tab runs `on('populate')`). Rollback: delete the two new modules (zero existing files modified).
- **Schema/dep change:** New separate recovery DB (`v1`); **no** production Dexie `v2` change, **no** new npm dependencies.
- **Review gate:** Confirm `validateRestoreStateMetadata()` rejects every malformed edge case and `recoveryTypes.ts` has zero platform imports.

### Subphase 2 — Web Locks Coordination Helper & Fail-Closed Behavior
- **Dependencies:** Subphase 1.
- **Exact files (likely):**
  - *New:* `src/data/coordination/ledgerCoordinator.ts` (`LedgerMutationCoordinator`, `runCoordinatedMutation()`, `runExclusiveLedgerOperation()`, `isWebLocksSupported()`, `LOCK_NAME = 'ssb-ledger-mutation'`, optional non-authoritative `localStorage` generation mirror helper, mounted generation tracking).
  - *New tests:* `tests/unit/ledgerCoordinator.test.ts`, `tests/integration/ledgerCoordinatorLocks.test.ts` (including deterministic in-process `LockManager` test double + absent-`navigator.locks` tests).
- **Responsibilities:**
  - Ordinary mutation (`runCoordinatedMutation`): acquire `mode: 'shared'` (when `navigator.locks` exists), read & strictly validate `meta['restoreState']` (fail closed → `RecoveryMetadataUnavailableError`), verify `mountedRestoreGeneration === meta.restoreGeneration` (`StaleTabSessionError`), verify `activeRestoreStatus === 'IDLE' && activeRestoreId === null` (`RestoreRecoveryRequiredError`), execute mutation callback.
  - Restore/recovery (`runExclusiveLedgerOperation`): fail closed immediately if `!navigator.locks`, acquire `{ mode: 'exclusive', ifAvailable: true }` (reject with typed `RestoreLockBusyError` if unavailable).
  - Handle absent `navigator.locks`: allow ordinary mutations **only** if recovery DB/metadata validation passes; **strictly disable** exclusive restore/recovery operations.
- **Atomicity & failure behavior:** Always release lock via `navigator.locks.request` Promise lifecycle even on synchronous throw or rejection; zero production DB write if any pre-guard fails; never fall back to `localStorage`.
- **Required tests:** Shared-shared concurrency; shared-exclusive mutual exclusion; `ifAvailable: true` conflict rejection; lock release on throw; `RecoveryMetadataUnavailableError` on open failure/corrupt/missing `meta` even when `localStorage` holds a matching token; `StaleTabSessionError`; `RestoreRecoveryRequiredError`; restore/recovery rejected when `navigator.locks` is undefined.
- **Acceptance criteria:** Every guard runs *inside* lock before callback execution; zero fallback to `localStorage` as authoritative state.
- **Risks & rollback:** Risk of deadlock if a callback recursively calls `runCoordinatedMutation()` (document & enforce non-reentrant contract in tests). Rollback: delete new coordination module.
- **Schema/dep change:** None.
- **Review gate:** Verify non-reentrancy rule, typed errors, and absent-`navigator.locks` semantics before wrapping repositories.

### Subphase 3 — Integration of All 18 Existing Mutation Paths
- **Dependencies:** Subphase 2.
- **Exact files (likely):**
  - *Modify:* `src/data/database/schema.ts` (`ensureSeedCategories` accepts optional coordinator defaulting to real default coordinator bound to `DEFAULT_RECOVERY_DATABASE_NAME` — **no** production schema `v2` change!).
  - *Modify:* `src/data/repositories/dexieRepositories.ts` (wrap all 17 write methods across `DexieTripRepository` [2], `DexieFriendRepository` [6], `DexieExpenseRepository` [5], `DexieSettlementRepository` [4]; adjust `DexieDatabaseHealthRepository.getHealthSnapshot()` so an optional category-seed failure due to active barrier / unavailable recovery metadata does **not** break read-only health counts!).
  - *Modify:* `src/app/App.tsx` (instantiate single shared `LedgerMutationCoordinator` bound to `smart-split-bills-recovery-db` and pass to all repositories + `ensureSeedCategories` + mounted generation state).
  - *Update tests (isolation only):* `tests/integration/database.test.ts`, `tests/integration/tripsAndFriends.test.ts`, `tests/integration/m3m5IntegrityHardening.test.ts`, `tests/integration/m3m5FinalConsistencyPatch.test.ts`, `tests/unit/tripsAndFriendsUi.test.tsx` (inject isolated disposable recovery DB coordinator per test DB name so parallel/sequential tests do not collide on `smart-split-bills-recovery-db`).
- **Responsibilities:** Route all **18 existing mutation paths** through `runCoordinatedMutation()` without altering a single financial rule, validation check, or transaction boundary.
- **Atomicity & failure behavior:** Inside the shared lock, existing Dexie `'rw'` transactions remain identical. If the guard throws, the callback never runs and zero Dexie write occurs. If the callback throws, Dexie rolls back and lock releases cleanly.
- **Required tests:** Full existing unit + integration suites (`bun run test`, `bun run test:integrity`, **all 21 M3–M5 integrity tests**) + new tests verifying `create`, `saveAtomic`, `save`, and `ensureSeedCategories` reject when barrier is `'PHASE2_PENDING'` or metadata is invalid.
- **Acceptance criteria:** 100% of existing M1–M5 tests pass; all 18 write paths verified blocked when barrier/metadata/generation fails; `getHealthSnapshot()` still reads counts when barrier is active.
- **Risks & rollback:** **Highest regression surface** because existing test helpers call `new Dexie*Repository(db)` without a coordinator. Must ensure default coordinator uses real fail-closed recovery DB (no silent bypass!). Rollback: revert Subphase 3 edits cleanly.
- **Schema/dep change:** None.
- **Review gate:** Confirm `getHealthSnapshot()` graceful read-only behavior and verify **zero** M3–M5 business-logic diffs.

### Subphase 4 — Automated Coordination Coverage Audit / Test
- **Dependencies:** Subphase 3.
- **Exact files (likely):**
  - *New:* `tests/unit/coordinationCoverageAudit.test.ts` (static source + runtime contract audit).
- **Responsibilities:**
  - Parse/inspect `src/data/repositories/dexieRepositories.ts` and `src/data/database/schema.ts` to assert: (a) every non-read-only method calling `.transaction('rw', ...)`, `.add(`, `.put(`, `.delete(`, `.bulkAdd(`, `.bulkPut(`, `.clear(` inside repository/database modules is wrapped inside `runCoordinatedMutation()` or `runExclusiveLedgerOperation()` (explicit allowlist for `on('populate')` and `upgrade()` migrations only, plus future `DexieBackupRepository`), and (b) list all 18 verified paths explicitly so any newly added write method fails CI immediately until coordinated.
  - Also run a lightweight behavioral smoke check against every one of the 18 paths with a barrier-closed coordinator asserting rejection with `RestoreRecoveryRequiredError` and zero DB row changes.
- **Atomicity & failure behavior:** Pure test/audit; no runtime effect.
- **Required tests:** The audit itself (`bun run test`), plus a negative-test check confirming the parser flags an uncoordinated synthetic `.put(` / `.transaction('rw', ...)`.
- **Acceptance criteria:** Any newly introduced uncoordinated write path deterministically fails the test suite.
- **Risks & rollback:** Regex/text scanners can miss indirect helper calls — combine static scanning with behavioral barrier-rejection tests on every repository class method. Rollback: delete test file.
- **Schema/dep change:** None (zero `eslint` installation needed).
- **Review gate:** Confirm all 18 existing paths + future `DexieBackupRepository` contract are covered.

### Subphase 5 — Backup v2 Export, Canonicalization & SHA-256 Integrity Generation
- **Dependencies:** Subphase 1 (and owner decision on JSON Schema validator strategy — see Section 6 #1).
- **Exact files (likely):**
  - *Modify:* `vite.config.ts` (add `define: { __APP_VERSION__: JSON.stringify(pkg.version) }` reading `"0.0.0"` from `package.json` — no `package.json` edit!), `src/vite-env.d.ts` (declare `__APP_VERSION__: string`).
  - *New:* `src/domain/backup/backupV2Types.ts` (`BackupEnvelopeV2`, `BackupRecordCounts`, `BackupIntegrity`, constants `BACKUP_FORMAT_ID = 'smart-split-bills-backup'`, `BACKUP_SCHEMA_VERSION = 2`, `MAX_BACKUP_FILE_BYTES = 25 * 1024 * 1024`, `MAX_BACKUP_TOTAL_RECORDS = 100_000`, `MAX_BACKUP_STORE_RECORDS = 50_000`, `CANONICALIZATION_ID = 'sorted-keys-utf8-no-ws-v1'`).
  - *New:* `src/domain/backup/canonicalJson.ts` (pure recursive sorted-key UTF-8 compact JSON serializer rejecting `NaN`, `Infinity`, `-Infinity`, `undefined`, non-plain values, circular refs).
  - *New:* `src/data/backup/checksum.ts` (Web Crypto `crypto.subtle.digest('SHA-256', utf8Bytes)` returning 64-char lowercase hex).
  - *New:* `src/data/backup/backupExporter.ts` (single `'r'` Dexie transaction across all 7 stores, sorts each store array by `id` code-unit ascending, builds `recordCounts`, attaches `appVersion`, `sourcePlatform`, `exportedAt`, computes SHA-256 omitting `integrity`, formats suggested filename `smart-split-bills-backup-YYYY-MM-DD.json`).
  - *Modify:* `src/data/repositories/interfaces.ts` (add `BackupRepositoryV2` or evolve `BackupRepository` cleanly without breaking `BackupEnvelopeV1` type used in legacy rejection tests — see Section 6 #6).
  - *New tests:* `tests/unit/canonicalJson.test.ts`, `tests/integration/backupExport.test.ts`.
- **Responsibilities:** Lossless, deterministic export of all 7 Dexie v2 stores (incl. archived friends & soft-deleted records) with zero production DB mutation.
- **Atomicity & failure behavior:** Single `'r'` 7-store transaction guarantees a consistent point-in-time export. Transaction closes before canonicalization & SHA-256 hashing. Export remains **permitted** even when `navigator.locks` is unavailable or recovery metadata is degraded (read-only safety valve!).
- **Required tests:** Canonicalization key-order stability, surrogate/code-unit sorting, `NaN`/`Infinity`/`undefined` rejection, known SHA-256 test vectors, full 7-store export preserving IDs/nulls/archived/soft-deleted/shares/currencies, `appVersion === "0.0.0"`, `id`-sorted determinism, export works with zero trips and with complex multi-trip data.
- **Acceptance criteria:** Two sequential exports (normalizing `exportedAt`) yield byte-identical JSON and identical SHA-256.
- **Risks & rollback:** Check Web Crypto availability (`globalThis.crypto?.subtle` exists on HTTPS/localhost/Capacitor `androidScheme: 'https'`; explicitly fail with clear message if unavailable). Rollback: remove new files + revert `vite.config.ts`/`vite-env.d.ts`.
- **Schema/dep change:** None.
- **Review gate:** Verify SHA-256 vector parity and confirm `APP_VERSION` stays `"0.0.0"`.

### Subphase 6 — Backup Import Parsing, Strict Schema Validation & Financial Validation
- **Dependencies:** Subphase 5 + **owner decision on JSON Schema validator** (pure-TS zero-dep vs. `ajv`).
- **Exact files (likely):**
  - *New:* `src/domain/backup/backupV2Validator.ts` (pure TS: size check `<= 25 MB` before `JSON.parse`, JSON parse, `formatId` & `backupSchemaVersion === 2` check, explicit legacy `v1` rejection message, strict `additionalProperties: false` Draft-2020-12-equivalent checks on every level & every entity field, types, lengths using existing `MAX_*_LENGTH` constants, Gregorian dates, ISO UTC timestamps, currency code/exponent, duplicate IDs, composite uniqueness `(tripId, friendId)` & `(expenseId, friendId)`, referential integrity allowing archived friends for historical records, `ASSUMP-001`–`004` & `calculateTripBalances` zero-sum invariants, `recordCounts` parity, independent `OD-05` caps `≤ 100k` total / `≤ 50k` per store, immutable `ValidatedRestorePlan` builder).
  - *New:* `src/data/backup/backupImporter.ts` (reads `File` metadata first, enforces `file.size <= 25 MB` before `file.text()`, runs `backupV2Validator`, verifies SHA-256 checksum via `checksum.ts` omitting `integrity`).
  - *New tests:* `tests/unit/backupV2Validator.test.ts` (comprehensive negative & positive matrix), `tests/integration/backupImportValidation.test.ts`.
- **Responsibilities:** Complete 10-step Phase 1 in-memory validation pipeline with **zero** DB writes.
- **Atomicity & failure behavior:** Any validation failure returns structured plain-language error list and never acquires the exclusive lock or opens a write transaction.
- **Required tests:** Oversized file (> 25 MB) rejected before `file.text()`; malformed JSON; `schemaVersion: 1` / frozen `backup-format-v1` explicitly rejected; unknown top-level/store/record fields rejected; tampered 1-char payload fails SHA-256; missing/malformed `integrity`; > 100k total or > 50k single store rejected independently; bad Gregorian date (`2025-02-29`); invalid custom split (±1 paisa); equal-split remainder violation; duplicate IDs & composite duplicates; dangling `tripId`/`friendId`/`categoryId`/`expenseId`; archived friend allowed on historical records; soft-deleted records preserved.
- **Acceptance criteria:** Zero false accepts across negative matrix; valid exported backups pass and yield immutable `ValidatedRestorePlan`.
- **Risks & rollback:** Beware `JSON.parse` prototype-pollution keys (`__proto__`, `constructor`, `prototype`) — explicitly reject own-key `__proto__` and use `Object.prototype.hasOwnProperty.call` / `Object.keys` allowlists. Rollback: delete new validator/importer modules.
- **Schema/dep change:** None if pure-TS validator is approved (recommended); `ajv` only if owner explicitly approves adding a dependency.
- **Review gate:** Confirm full alignment with every Rev 5 rule and `ASSUMP-001`–`008`.

### Subphase 7 — Recovery Snapshot Creation, Durable `READY` Gate & Lifecycle
- **Dependencies:** Subphases 1, 2, 5, 6.
- **Exact files (likely):**
  - *New:* `src/data/backup/recoverySnapshotService.ts` (consistent single `'r'` 7-store capture from `smart-split-bills-db`, `CREATING` commit #1, separate `'r'` read-back count + SHA-256 verify excluding `status`/`statusUpdatedAt`/`integrity`, `READY` commit #2, `VALIDATION_FAILED` handling, atomic `[snapshots, meta]` barrier transitions for all Rev 5 states, startup scan & safe cleanup rules).
  - *New tests:* `tests/integration/recoverySnapshotService.test.ts`.
- **Responsibilities:** Implement the exact 7-step capture protocol, recovery envelope (`recoverySchemaVersion: 1`), mutable-field-excluded SHA-256 stability across transitions, quota exhaustion (`QuotaExceededError`) handling, and safe cleanup of unstarted `CREATING` / `VALIDATION_FAILED` / unstarted `READY` rows.
- **Atomicity & failure behavior:** Read-only production `'r'` tx closes before CPU hashing. `READY` written **only** after durable `CREATING` + read-back verify. Barrier (`READY → RESTORE_IN_PROGRESS` + `meta: IDLE → PHASE2_PENDING`) commits in **one atomic recovery DB `rw` tx (`[snapshots, meta]`)**.
- **Required tests:** Point-in-time 7-store capture; SHA-256 unchanged across `CREATING → READY → RESTORE_IN_PROGRESS → POST_COMMIT_VERIFIED`; simulated `QuotaExceededError` leaves production DB untouched & barrier `'IDLE'`; corrupted read-back transitions to `VALIDATION_FAILED` and never `READY`; barrier atomicity on simulated tx abort; never deletes only known-good snapshot before `POST_COMMIT_VERIFIED`.
- **Acceptance criteria:** Every state transition matches the Rev 5 table verbatim.
- **Risks & rollback:** Shared origin quota — large pre-restore snapshot can fail with `QuotaExceededError`; must surface explicit storage-space message and advise external export first. Rollback: delete new service module.
- **Schema/dep change:** None.
- **Review gate:** Confirm mutable-field exclusion and exact barrier transition table.

### Subphase 8 — Replacement Restore Transaction & Independent Phase 3 Verification
- **Dependencies:** Subphases 2, 3, 6, 7.
- **Exact files (likely):**
  - *New:* `src/data/backup/restoreService.ts` (`DexieBackupRepository` / `executeFullReplacementRestore()`), Phase 2 single 7-store `rw` tx (clear child→parent, `bulkAdd` parent→child, in-tx `.count()` verify + lightweight sanity checks, abort on any error), Phase 3 independent post-commit re-read + counts + `calculateTripBalances` per trip (`allPassed && netBalanceSumMinor === 0`) + consistency check, atomic `[snapshots, meta]` finalization tx (`restoreGeneration += 1`, `lastRestoreId`/`lastCompletedAt`, barrier → `'IDLE'`, snapshot → `POST_COMMIT_VERIFIED`), post-commit `localStorage` mirror, `BroadcastChannel` reload notice, `window.location.reload()`.
  - *New tests:* `tests/integration/fullReplacementRestore.test.ts`.
- **Responsibilities:** Complete Phase 1 Step 12 → Phase 2 → Phase 3 → atomic finalization → reload under exclusive Web Lock.
- **Atomicity & failure behavior:** Phase 2 rolls back atomically on any pre-commit throw (including unique compound index violation or count mismatch). On Phase 2 or Phase 3 failure: **no post-commit auto-rollback**; commit atomic `[snapshots, meta]` setting `RESTORE_FAILED` (barrier stays **closed**, snapshot preserved).
- **Required tests:** Full export → wipe/modify → restore round-trip across all 7 stores (exact IDs/timestamps/archived/soft-deleted/shares/currencies); Phase 2 injected error mid-write rolls back cleanly to pre-restore state while leaving barrier closed (`RESTORE_FAILED`); Phase 3 injected invariant failure leaves `restoreGeneration` unchanged and barrier closed; finalization tx abort leaves `restoreGeneration` unchanged and barrier closed; `localStorage` wiped before write does not defeat authoritative `meta['restoreState']`; successful restore increments `restoreGeneration`, sets `POST_COMMIT_VERIFIED`, clears barrier to `'IDLE'`.
- **Acceptance criteria:** Zero partial writes on failure; zero silent generation bump before Phase 3 passes.
- **Risks & rollback:** Lock lifetime covers Step 12 → Phase 3 → finalization (never held during user review / typing `REPLACE`). Rollback: delete `restoreService.ts` (M1–M5 unaffected).
- **Schema/dep change:** None.
- **Review gate:** Review all Phase 2 in-tx checks (confirm zero hashing/JSON serialization inside tx) and Phase 3 independent checks.

### Subphase 9 — Recovery Replay & 6-Boundary Crash-Recovery Handling
- **Dependencies:** Subphases 7, 8.
- **Exact files (likely):**
  - *Extend:* `src/data/backup/restoreService.ts` (add `executeSnapshotRecoveryReplay()` and `inspectStartupRecoveryState()`).
  - *New tests:* `tests/integration/recoveryReplayAndCrashBoundaries.test.ts`.
- **Responsibilities:** Validate retained snapshot (full Phase 1 checks), require `navigator.locks` + old-tab precondition + exclusive lock, atomically set `RECOVERY_IN_PROGRESS` on `[snapshots, meta]`, replay through the **exact same Phase 2 atomic 7-store tx** and **independent Phase 3 verification**, then atomically finalize (`POST_COMMIT_VERIFIED`, `restoreGeneration += 1`, barrier → `'IDLE'`) or transition both to `RECOVERY_FAILED` (barrier stays **closed**, snapshot preserved).
- **Atomicity & failure behavior:** Explicitly verify and handle all **6 Rev 5 crash boundaries** (1: before barrier commit; 2: after barrier commit, before Phase 2; 3: during Phase 2; 4: after Phase 2 commit, before Phase 3; 5: during final recovery DB tx; 6: after final recovery DB tx, before reload/broadcast/`localStorage` mirror).
- **Required tests:** One dedicated integration test per crash boundary (all 6!), recovery replay `RESTORE_FAILED → RECOVERY_IN_PROGRESS → POST_COMMIT_VERIFIED`, recovery failure `RECOVERY_IN_PROGRESS → RECOVERY_FAILED` preserving snapshot and keeping barrier closed, corrupted snapshot fails replay without touching production DB, recovery replay blocked when `navigator.locks` is unavailable.
- **Acceptance criteria:** All 6 crash-boundary tests pass deterministically; dismissing warnings never resumes ordinary writes while barrier is non-`'IDLE'`.
- **Risks & rollback:** Edge case: if snapshot itself is corrupt **and** barrier is closed, user must still be able to view ledger read-only and export current production DB externally before any manual recovery decision. Rollback: revert recovery replay additions.
- **Schema/dep change:** None.
- **Review gate:** Walk through all 6 crash-boundary test logs.

### Subphase 10 — Old-Tab Operational Safeguards & Cross-Tab Presence Coordination
- **Dependencies:** Subphase 2 (integrates with Subphases 8, 9, 11).
- **Exact files (likely):**
  - *New:* `src/data/coordination/crossTabPresence.ts` (`BroadcastChannel('smart-split-bills-restore')` presence ping/pong + close/reload request broadcast, optional Service Worker `clients.matchAll({ type: 'window', includeUncontrolled: true })` check where available, `visibilitychange`/`focus`/`pageshow` (`persisted`) listeners checking authoritative `meta['restoreState']`).
  - *New tests:* `tests/unit/crossTabPresence.test.ts`, `tests/integration/oldTabPrecondition.test.ts`.
- **Responsibilities:** Best-effort active-client detection blocking restore/recovery while any detectable client responds; close/reload broadcast before restore/recovery; stale-session detection on tab wake / `bfcache` restore; explicit limit metadata so UI never claims detection proves every older/uncoordinated client closed.
- **Atomicity & failure behavior:** Fails safely when `BroadcastChannel` or `navigator.serviceWorker` is absent (reports best-effort unavailable status rather than claiming "0 other tabs proven"). Never weakens the Web Lock + durable barrier enforcement.
- **Required tests:** Active client responds → restore & recovery replay blocked; close/reload broadcast emitted; `pageshow` (`persisted: true`) & `visibilitychange` detect generation mismatch; re-check immediately before exclusive lock acquisition catches a tab opened during preview.
- **Acceptance criteria:** No code or copy claims unconditional cross-tab safety.
- **Risks & rollback:** `BroadcastChannel` ping timeout (e.g., 300–500 ms) must not hang UX yet allow awake tabs to reply. Rollback: delete module.
- **Schema/dep change:** None (does **not** modify `public/sw.js` unless later justified for SW client query messaging; verify `clients.matchAll` behavior directly).
- **Review gate:** Confirm wording and timeout behavior.

### Subphase 11 — User Interface (`#/backup`), Warnings, Confirmations & Error States
- **Dependencies:** Subphases 5, 6, 8, 9, 10.
- **Exact files (likely):**
  - *New:* `src/features/backup/BackupView.tsx` (default/export, file select, validation progress/error list, impact preview, **"Export Current Data First"** shortcut, old-tab close-all-instances warning + honest best-effort limit notice + explicit all-instances-closed checkbox, typed **`REPLACE`** confirmation, locked progress state, success/reload state, differentiated failure/snapshot-recovery states, **Environment Unsupported** state when `!navigator.locks`, **Active Other-Client Block** state).
  - *New:* `src/features/backup/RecoveryStatusBanner.tsx` (global non-dismissible recovery banner when `meta.activeRestoreStatus !== 'IDLE'`, **Recovery Metadata Unavailable** safe pause banner with exact Rev 5 message, **Stale Tab Session** reload prompt).
  - *Modify:* `src/app/App.tsx` (wire `backupRepository`, `recoveryService`, startup recovery check, `crossTabPresence`).
  - *Modify:* `src/app/AppShell.tsx` (mount `BackupView` on `#/backup` when `backupRepository` is provided, render `RecoveryStatusBanner`, update M5/M6 status text carefully).
  - *Update:* `tests/unit/appShell.test.tsx` (if fallback copy changes; otherwise remains green when `backupRepository` prop is omitted).
  - *New tests:* `tests/unit/backupView.test.tsx`, `tests/unit/recoveryStatusBanner.test.tsx`.
- **Responsibilities:** Complete accessible mobile-first UI for all Rev 5 states without inline styles, preserving Tailwind design tokens and `48px` touch targets.
- **Atomicity & failure behavior:** UI never holds exclusive Web Lock during preview/confirmation; buttons disable cleanly during active restore/recovery or when `!navigator.locks` / active client detected / checkbox unchecked / phrase ≠ `REPLACE`.
- **Required tests:** RTL tests covering every state: export trigger, oversized/invalid/v1 error display, preview + both confirmation gates (checkbox + exact `REPLACE`), disabled restore/recovery without `navigator.locks` (export still enabled!), active-client block, non-dismissible recovery banner with zero write-resume escape hatch, exact safe error message for `RecoveryMetadataUnavailableError`, `StaleTabSessionError` reload prompt.
- **Acceptance criteria:** All UX states accessible, keyboard-friendly, clear plain-language copy, zero claims of unconditional cross-tab safety.
- **Risks & rollback:** Ensure `BackupView` handles `Export Current Data First` without clearing the selected restore file state. Rollback: revert `App.tsx`/`AppShell.tsx` wiring and remove `src/features/backup/`.
- **Schema/dep change:** None.
- **Review gate:** Manual desktop + narrow-mobile visual review of every state.

### Subphase 12 — Full Regression, Mobile WebView, PWA & Release Verification
- **Dependencies:** Subphases 1–11.
- **Exact files (likely):** Verification & report only (`docs/reports/M6_3_IMPLEMENTATION_REPORT.md`, `docs/ROADMAP.md`, `docs/CHANGELOG.md`, `docs/RELEASE_CHECKLIST.md` updates).
- **Responsibilities:**
  - Automated checks: `bun run lint` (`tsc --noEmit`), `bun run typecheck:tests`, `bun run test`, `bun run test:integrity`, `bun run build`.
  - Performance/memory smoke test with large synthetic backup (near 25 MB / 50k–100k records) recording peak timing/behavior where feasible.
  - Real browser / installed PWA / Android WebView manual checklist (outside headless container — flagged honestly as device-testing required): multi-tab close & `BroadcastChannel`, `navigator.locks` presence/absence, offline PWA reload persistence, Capacitor `androidScheme: 'https'` file export/import, WebView memory behavior on 25 MB backups.
- **Acceptance criteria:** Zero TypeScript/build/test failures; all 21 M3–M5 integrity tests pass; automated coordination audit green; manual device checklist documented honestly with clear pass / pending-device-verification status.
- **Risks & rollback:** Any device-specific WebView memory or file-download quirk handled as a targeted fix before M6.3 closure.
- **Schema/dep change:** None.
- **Review gate:** Final owner sign-off to close M6.3.

---

## 5. Exact Expected File-Change Map (Summary)

| Action | Path | Subphase |
|---|---|---|
| New | `src/domain/backup/recoveryTypes.ts` | 1 |
| New | `src/data/database/recoverySchema.ts` | 1 |
| New | `src/data/coordination/ledgerCoordinator.ts` | 2 |
| Modify | `src/data/database/schema.ts` *(no schema v2 change; `ensureSeedCategories` only)* | 3 |
| Modify | `src/data/repositories/dexieRepositories.ts` *(wrap 17 write methods + read-only health fallback)* | 3 |
| Modify | `src/app/App.tsx` | 3, 11 |
| Modify | `vite.config.ts`, `src/vite-env.d.ts` *(`__APP_VERSION__` only)* | 5 |
| New | `src/domain/backup/backupV2Types.ts`, `src/domain/backup/canonicalJson.ts` | 5 |
| New | `src/data/backup/checksum.ts`, `src/data/backup/backupExporter.ts` | 5 |
| Modify | `src/data/repositories/interfaces.ts` *(`BackupRepositoryV2` / backup contract)* | 5 |
| New | `src/domain/backup/backupV2Validator.ts`, `src/data/backup/backupImporter.ts` | 6 |
| New | `src/data/backup/recoverySnapshotService.ts` | 7 |
| New | `src/data/backup/restoreService.ts` | 8, 9 |
| New | `src/data/coordination/crossTabPresence.ts` | 10 |
| New | `src/features/backup/BackupView.tsx`, `src/features/backup/RecoveryStatusBanner.tsx` | 11 |
| Modify | `src/app/AppShell.tsx` | 11 |
| New tests | `tests/unit/recoveryMetadataValidation.test.ts`, `tests/integration/recoveryDatabase.test.ts`, `tests/unit/ledgerCoordinator.test.ts`, `tests/integration/ledgerCoordinatorLocks.test.ts`, `tests/unit/coordinationCoverageAudit.test.ts`, `tests/unit/canonicalJson.test.ts`, `tests/integration/backupExport.test.ts`, `tests/unit/backupV2Validator.test.ts`, `tests/integration/backupImportValidation.test.ts`, `tests/integration/recoverySnapshotService.test.ts`, `tests/integration/fullReplacementRestore.test.ts`, `tests/integration/recoveryReplayAndCrashBoundaries.test.ts`, `tests/unit/crossTabPresence.test.ts`, `tests/integration/oldTabPrecondition.test.ts`, `tests/unit/backupView.test.tsx`, `tests/unit/recoveryStatusBanner.test.tsx` | 1–11 |
| Update tests | `tests/integration/database.test.ts`, `tests/integration/tripsAndFriends.test.ts`, `tests/integration/m3m5IntegrityHardening.test.ts`, `tests/integration/m3m5FinalConsistencyPatch.test.ts`, `tests/unit/tripsAndFriendsUi.test.tsx` *(isolated recovery DB per test)*; optionally `tests/unit/appShell.test.tsx` | 3, 11 |

**Explicitly untouched:** `src/domain/balances/`, `src/domain/expenses/`, `src/domain/settlements/`, `src/domain/reports/`, `src/domain/validation/`, `package.json`, `bun.lock`, `docs/schemas/backup-format-v1.schema.json`, `public/sw.js` (unless SW client messaging is later approved), and all M3–M5 UI feature panels.

---

## 6. Technical Risks & Unresolved Questions Requiring Owner Input

| # | Area | Finding / Risk | Recommendation / Question |
|---|---|---|---|
| **1** | **JSON Schema validator compatibility (Bun/Vite/CSP)** | **No `ajv` or schema library is installed.** `ajv` requires a new dependency and standard runtime compilation uses `new Function` (can fail under strict CSP or Android WebView CSP unless precompiled via standalone codegen). | **Decision needed before Subphase 6:** Recommend a **zero-dependency strict pure-TS validator** in `src/domain/backup/backupV2Validator.ts` implementing every Draft-2020-12 constraint (`additionalProperties: false`, exact types/lengths/patterns/bounds) — 100% CSP-safe, zero bundle bloat, zero new dependencies. Confirm whether acceptable vs. adding `ajv`. |
| **2** | **Dexie cross-database transaction limitation** | IndexedDB/Dexie **cannot** span `smart-split-bills-db` and `smart-split-bills-recovery-db` in one transaction. | Already solved by Rev 5 design (durable barrier commit in recovery DB **before** Phase 2; atomic `[snapshots, meta]` finalization **after** Phase 3; 6 crash boundaries). No design change needed. |
| **3** | **Recovery DB bootstrap & existing single-arg repo constructors** | Existing integration tests call `new DexieTripRepository(db)` and `ensureSeedCategories(db)` with 1 argument. If `ensureSeedCategories` inside `getHealthSnapshot()` hits an active barrier or corrupt recovery DB, `AppShell` would crash to `DB Error` instead of showing read-only counts + export. | Keep default coordinator **strictly fail-closed** bound to `smart-split-bills-recovery-db` (no backdoor!), allow tests to inject an isolated disposable recovery DB, and handle optional seed-category failure inside `getHealthSnapshot()` gracefully so read-only viewing & export survive. |
| **4** | **Web Locks lifetime & non-reentrancy** | Holding `'ssb-ledger-mutation'` during user confirmation blocks all tabs; calling a coordinated method inside another coordinated callback deadlocks Web Locks. | Never hold lock during UI review/typing; enforce non-reentrant rule inside `ledgerCoordinator.ts` tests. |
| **5** | **Bootstrap race on brand-new recovery DB** | Two simultaneous first-ever tabs opening `smart-split-bills-recovery-db` both attempt v1 initialization. | IndexedDB serializes `onupgradeneeded` / Dexie `on('populate')` per origin; add an explicit multi-open race test in Subphase 1. |
| **6** | **Legacy `BackupRepository` interface stub** | `src/data/repositories/interfaces.ts` defines `BackupRepository` using `BackupEnvelopeV1` and includes out-of-scope `exportTrip()`. Zero callers exist. | Keep `BackupEnvelopeV1` solely as a deprecated reference type (useful for v1 rejection tests) and introduce `BackupRepositoryV2` (full-app only: `exportAll`, `validateBackupFile`, `executeRestore`, `executeRecoveryReplay`, `getRecoveryState`) without inventing `exportTrip`. |
| **7** | **SHA-256 canonicalization & `crypto.subtle` availability** | Canonical JSON must handle UTF-16 code-unit key sorting (matching `compareFriendIds`), reject `NaN`/`Infinity`/`undefined`/`__proto__`, and handle `-0` → `0`. `crypto.subtle` is only defined in secure contexts (HTTPS / `localhost` / Capacitor `androidScheme: 'https'`). | Verify deterministic test vectors and explicitly surface a clear error if `crypto.subtle` is unavailable. |
| **8** | **Memory use on Android WebView (25 MB backups)** | Parsing, cloning, canonicalizing, hashing, and `bulkAdd`-ing a 25 MB backup can spike ~3–5× memory (75–125 MB+ transient heap) on constrained Android WebViews. | Release intermediate strings/arrays promptly between validation and Phase 2; benchmark on real device in M7 / Subphase 12. |
| **9** | **Recovery snapshot retention & cleanup** | `POST_COMMIT_VERIFIED` snapshot stays temporarily after reload. Exact retention grace period was deferred to M6.3. | **Small decision before Subphase 7:** Recommend retaining the single most recent `POST_COMMIT_VERIFIED` snapshot until the user explicitly dismisses it **or** the next restore/snapshot replaces it (never auto-delete before Phase 3 succeeds). |
| **10** | **Corrupt/unreadable recovery metadata recovery path** | Under Rev 5, if `meta['restoreState']` is corrupt or deleted, ordinary writes stay paused forever until recovery metadata is readable & valid — and the app must **never** silently reset it without risking bypassing an unfinished restore! | Surface the Rev 5 safe message + read-only viewing + **"Export Backup Now"** shortcut. Do **not** add an automatic silent reset; any manual repair action (outside normal ledger writes) should require explicit future owner specification. |
| **11** | **Old tabs & direct IndexedDB writers** | Web Locks protect coordinated M6.3 tabs only; `BroadcastChannel` + SW `clients.matchAll` cannot prove old/suspended/uncontrolled tabs closed. | Enforced by Rev 5 old-tab precondition, explicit confirmation, best-effort blocking, close/reload broadcast, and honest non-unconditional safety disclosures. |
| **12** | **Git repository missing** | `/app/applet` has no `.git` directory or configured remote. | Do not initialize Git or assume remotes without explicit owner direction. |

---

## 7. Test & Acceptance Strategy

- **Unit tests:** Pure validation (`recoveryTypes`, `canonicalJson`, `backupV2Validator`), coordinator guards (with mock `LockManager` + absent `navigator.locks`), cross-tab presence, and RTL UI states.
- **Integration tests (`fake-indexeddb`):** Recovery DB v1 bootstrap/corruption, all 18 mutation paths coordinated, export round-trip, full 7-store atomic replacement, Phase 2 rollback, Phase 3 failure, atomic finalization tx rollback, **all 6 crash boundaries**, recovery replay & `RECOVERY_FAILED`, and old-tab precondition blocking.
- **Coordination audit test:** Automated static + behavioral check ensuring no repository/DB write path bypasses `runCoordinatedMutation()`.
- **Regression gate:** Existing **21/21** M3–M5 integrity tests (`bun run test:integrity`), full `bun run test`, `bun run lint`, `bun run typecheck:tests`, and `bun run build`.
- **Manual device/PWA gate (Subphase 12 / M7):** Multi-tab & installed PWA behavior, `navigator.locks` present/absent browsers, Android WebView 25 MB export/import & memory check.

---

## 8. Recommended First Implementation Subphase

**Start with Subphase 1 — Recovery Database Schema, Initialization & Metadata Validation** (`src/domain/backup/recoveryTypes.ts`, `src/data/database/recoverySchema.ts`, plus unit/integration tests).
- Zero modifications to existing production code, repositories, schema `v2`, or UI.
- Establishes the foundational validated `meta['restoreState']` contract and typed fail-closed errors required by Subphases 2–11.
- Small, fast, independently testable, and trivially reversible.

*(While reviewing Subphase 1 approval, please also confirm Section 6 items **#1** [zero-dependency pure-TS validator vs. `ajv`] and **#9** [`POST_COMMIT_VERIFIED` retention policy].)*

---

## 9. Confirmation of All Files Changed in This Task

- `docs/BACKUP_RESTORE.md` *(milestone status lines only)*
- `docs/DECISIONS_AND_ASSUMPTIONS.md` *(milestone status banner & section note only)*
- `docs/ROADMAP.md` *(milestone status banner & M6.2/M6.3 entries only)*
- `docs/CHANGELOG.md` *(appended M6.2 closure / M6.3 Phase 0 authorization entry)*
- `docs/reports/M6_3_PHASE_0_IMPLEMENTATION_PLAN.md` *(this Phase 0 planning report)*

---

## 10. Confirmation of No Application Implementation

Confirmed: **Zero** application source files, React components, repositories, Dexie schema (`v2`), migrations, Web Locks code, recovery DB code, backup/restore code, `package.json`, `bun.lock`, dependencies, tests, M3–M5 financial logic, Android workspace files, builds, or Git operations were performed.

**STOPPING HERE — awaiting owner review and approval of the M6.3 implementation sequence (and Section 6 items #1 & #9) before modifying any application code.**
