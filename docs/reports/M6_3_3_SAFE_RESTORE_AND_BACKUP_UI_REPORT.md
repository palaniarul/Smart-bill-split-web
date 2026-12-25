# M6.3.3 Completion Report — Safe Restore & Backup UI

**Milestone:** M6.3.3 — Safe Restore & Backup UI (under M6.3 Lite Rev 3)  
**Date:** 2026-12-25  
**Status:** Complete — **Awaiting Owner Review**  
**M6 Overall Status:** **NOT claimed complete**  
**M6.3.4 Status:** **NOT started**

---

## 1. Summary

M6.3.3 implements safe full-replacement backup restore, verified pre-restore recovery snapshots (`READY` / `FAILED` / `COMPLETED`), controlled recovery replay, non-dismissible global recovery banners, and the `#/backup` Backup & Restore UI. It reuses the existing approved foundations without redesign or bypass:

- Backup Format v2 (all 7 Dexie v2 stores: `trips`, `friends`, `tripFriends`, `categories`, `expenses`, `expenseParticipants`, `settlements`; no `settings` store)
- Immutable `ValidatedRestorePlan`
- Separate `smart-split-bills-recovery-db` (`recoverySchemaVersion = 1`)
- Canonical `src/data/coordination/ledgerCoordinator.ts` (`ssb-ledger-mutation` Web Lock)
- All 18 ordinary coordinated mutation paths

No destructive restore bypasses the coordinator. `localStorage` is never treated as authoritative recovery metadata.

---

## 2. Files Created & Modified

### Created
- `src/data/backup/restoreService.ts`
- `src/features/backup/RecoveryStatusBanner.tsx`
- `src/features/backup/BackupView.tsx`
- `tests/integration/safeRestoreAndRecovery.test.ts`
- `tests/unit/backupUiContracts.test.ts`
- `docs/reports/M6_3_3_SAFE_RESTORE_AND_BACKUP_UI_REPORT.md`

### Modified
- `src/app/App.tsx` — wired single `defaultBackupService` using `defaultDb` and `defaultCoordinator`; added `loadRecoveryStatus()` reading authoritative recovery state and checking stale mounted generation; passed `backupService` to `AppShell`.
- `src/app/AppShell.tsx` — accepts optional `backupService`, loads recovery status on mount/focus/visibilitychange, renders non-dismissible `RecoveryStatusBanner` across routes, renders `<BackupView>` on `#/backup`, updated storage honesty note to point to Backup & Restore.
- `tests/unit/coordinationCoverageAudit.test.ts` — added `src/data/backup/restoreService.ts` to approved production mutation files while keeping ordinary coordinated mutation files strictly at 18 (`dexieRepositories.ts`: 17, `schema.ts`: 1), and asserted `restoreService.ts` uses `runExclusiveLedgerOperation` for `'backup.fullReplacementRestore'` and `'backup.recoveryReplay'`, contains no `runCoordinatedMutation` or `localStorage.getItem`, and has exactly 4 total `'rw'` transactions.
- `docs/ROADMAP.md` — marked M6.3.2 formally closed and M6.3.3 complete awaiting owner review.
- `docs/CHANGELOG.md` — recorded M6.3.2 closure and M6.3.3 entries.

### Explicitly Unchanged
- Production Dexie schema `v2` (`src/data/database/schema.ts` structure unchanged; no schema bump or migration added)
- Backup Format v2 types, canonical JSON, checksum, validator, exporter, and importer behavior
- M3–M5 financial business logic and balance engine
- `package.json`, `bun.lock`, and installed dependencies
- Android workspace files and CI configuration

---

## 3. Restore Service & Atomic Transaction Architecture

`src/data/backup/restoreService.ts` implements `executeFullReplacementRestore()` and `replayRecoverySnapshot()` using `coordinator.runExclusiveLedgerOperation(...)` (never `runCoordinatedMutation`).

### Preconditions (before acquiring lock)
- Require `closeOtherTabsConfirmed === true`.
- Require exact typed confirmation `confirmationText === 'REPLACE'` (`RESTORE_CONFIRMATION_PHRASE`).
- Require `isWebLocksSupported()` (`navigator.locks` present); otherwise throw `WebLocksUnavailableError`.
- Exclusive Web Lock is NOT held during backup file review/preview.
- Under exclusive lock, reject stale mounted generation (`StaleTabSessionError`) and busy lock contention (`RestoreLockBusyError`).

### Restore Phases
1. **Phase 1A — Snapshot Capture:** Captures all 7 production stores in one read-only `'r'` transaction (`readAllSevenStoresReadOnly`), deterministically sorted by `id`, computes `computeRecoverySnapshotChecksum()` (canonical JSON omitting mutable top-level `status` and `integrity`), and saves to `recoveryDb.snapshots['latest']` with initial `status: 'FAILED'`. `QuotaExceededError` aborts cleanly before activating the barrier or touching production data.
2. **Phase 1B — Read-Back Verification:** Reads snapshot back from `recoveryDb.snapshots`, validates structure, matching `snapshotId`/`restoreId`, matching 7-store `recordCounts`, and recomputed SHA-256. Only after verification passes is the snapshot promoted to `'READY'`.
3. **Phase 1C — Durable Active-Restore Barrier:** Single atomic recovery DB `'rw'` transaction (`[snapshots, meta]`) confirms `READY` snapshot, matching IDs, inactive metadata, and unchanged generation, then sets `activeRestore = true`, `activeRestoreId`, `activeSnapshotId`, and `updatedAt`.
4. **Phase 2 — Atomic Seven-Store Replacement:** Single atomic production `db.transaction('rw', ...)` covering all 7 stores: clears child→parent (`expenseParticipants`, `settlements`, `expenses`, `tripFriends`, `friends`, `trips`, `categories`), `bulkAdd`s parent→child, and verifies all 7 `.count()` values in-transaction. Any failure rolls back the entire transaction atomically.
5. **Phase 3 — Independent Verification:** Re-reads all 7 stores in a separate `'r'` transaction outside Phase 2, verifies all 7 record counts, canonical `id`-sorted data digest, and full `validateBackupV2Object(...)` (including M3 split validators and M4 `calculateTripBalances` invariants).
6. **Atomic Finalization:** Single atomic recovery DB `'rw'` transaction (`[snapshots, meta]`) increments `restoreGeneration`, records `lastRestoreId`/`updatedAt`, sets `activeRestore = false`, resets `activeRestoreId = null` and `activeSnapshotId = null`, and marks snapshot `'COMPLETED'`.
7. **Post-Commit Cache Mirror:** Only after atomic finalization commits does `mirrorRestoreGenerationToCache(...)` update the write-only `localStorage` generation mirror. `coordinator.mountedGeneration` is not mutated so an un-reloaded older tab rejects subsequent ordinary writes with `StaleTabSessionError`.

### Barrier Retention & Controlled Recovery Replay
- On any failure during Phase 2, Phase 3, or finalization, `markSnapshotFailedPreservingBarrier()` marks the snapshot `'FAILED'` while **retaining** `activeRestore = true` and active IDs, throwing `RestoreExecutionError` with `barrierRetained: true`. Generation is NOT incremented.
- Ordinary coordinated writes remain blocked with `RestoreRecoveryRequiredError` while the barrier is active.
- `replayRecoverySnapshot()` requires `closeOtherTabsConfirmed === true` and `isWebLocksSupported()`, acquires the exclusive lock with `{ allowActiveRestoreBarrier: true }`, validates active barrier references, recomputes SHA-256 against `snapshot.integrity.sha256`, and replays through the identical Phase 2 → Phase 3 → Atomic Finalization path (`isRecoveryReplay: true`).

---

## 4. Backup & Recovery UI

- **`src/features/backup/RecoveryStatusBanner.tsx`:** Non-dismissible global banner for:
  - `recovery_required` (displays `activeSnapshotId` / `snapshotStatus` and `Open Recovery` button)
  - `metadata_unavailable` (displays exact `RECOVERY_METADATA_PAUSED_MESSAGE`, plus `Export Backup` and `Refresh` buttons)
  - `stale_session` (displays `STALE_TAB_SESSION_MESSAGE` and `Reload Page` button)
  - Returns `null` when status is `ok`.
- **`src/features/backup/BackupView.tsx`:**
  - Read-only backup export always enabled (Blob download; zero `window.alert` / `window.open`).
  - Fail-closed warning when Web Locks are unavailable, disabling restore and recovery replay.
  - Controlled Recovery Replay panel when `recovery_required`.
  - File import preparation, validation issue listing, 7-store Current vs Backup impact preview, archived/deleted counts, explicit `"Export Current Data First"` reminder, close-other-tabs/PWAs honest disclosure (`cannot guarantee detection of every suspended, older, or uncontrolled tab`) & checkbox, and exact typed `REPLACE` confirmation.

---

## 5. Verification Results (Actual Commands Run)

All checks below were executed directly in `/app/applet` after the final test fix:

| Command | Exit | Actual Result |
| --- | --- | --- |
| `bun run lint` (`tsc --noEmit`) | `0` | Passed (0 errors) |
| `bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`) | `0` | Passed (0 errors) |
| `bunx vitest run tests/integration/safeRestoreAndRecovery.test.ts tests/unit/backupUiContracts.test.ts tests/unit/coordinationCoverageAudit.test.ts` | `0` | **3/3 test files passed, 12/12 tests passed** (`safeRestoreAndRecovery`: 6/6, `coordinationCoverageAudit`: 3/3, `backupUiContracts`: 3/3) |
| `bun run test:integrity` | `0` | **2/2 test files passed, 21/21 tests passed** (`m3m5IntegrityHardening`: 12/12, `m3m5FinalConsistencyPatch`: 9/9) |
| `bun run build` (`vite build`) | `0` | Passed (`vite v8.4.6`, built in `1.18s`; `dist/index.html` 1.00 kB, `dist/assets/index-CJgoB5lS.css` 34.03 kB, `dist/assets/index-gYXkEFRK.js` 859.12 kB) |
| `bun run test` (`vitest run`) | `1` | **19/21 test files passed, 117/117 executed tests passed**; **2 pre-existing suite failures** (`tests/unit/appShell.test.tsx`, `tests/unit/tripsAndFriendsUi.test.tsx`, 0 tests executed) due to missing `@testing-library/react` in `package.json` |

### Test Fix Made During Verification
Initial `typecheck:tests` and test run caught three test-only issues in `tests/integration/safeRestoreAndRecovery.test.ts` (zero production code defects):
1. Cast Dexie `mockImplementation` callbacks to original method types to satisfy `PromiseExtended` under `tsconfig.test.json`.
2. In the Phase 1B checksum/count mismatch tests, targeted call #2 on `recoveryDb.snapshots.get` (because `runExclusiveLedgerOperation` performs a pre-flight `snapshots.get` call #1 before Phase 1B read-back).
3. In the finalization failure test, asserted the `localStorage` generation mirror stayed at `'0'` (initialized on mount) instead of `null`, confirming generation was not incremented to `'1'`.

---

## 6. Test Coverage Highlights

- **Round-trip & stale tab rejection:** 7-store export → post-backup mutation → restore round-trip preserving IDs, archived friends, soft-deleted records, custom categories, and legacy `Friend.tripId`; verifies generation bumped to `1`, snapshot `'COMPLETED'`, barrier cleared, `localStorage` mirror updated after commit, and old coordinator rejected with `StaleTabSessionError`.
- **Preconditions & contention:** Enforces `closeOtherTabsConfirmed`, exact `REPLACE` phrase, Web Locks availability for restore and replay, and `RestoreLockBusyError` under shared-lock contention.
- **Pre-barrier aborts:** Verifies `QuotaExceededError`, read-back checksum mismatch, and read-back count mismatch all abort cleanly with inactive barrier and untouched production DB.
- **Phase 2 atomic rollback & replay:** Injects mid-Phase 2 `settlements.bulkAdd` failure; verifies all 3 pre-restore trips survive intact, barrier remains active, snapshot is `'FAILED'`, ordinary writes throw `RestoreRecoveryRequiredError`, and `replayRecoverySnapshot()` succeeds, clears barrier, increments generation, and marks `'COMPLETED'`.
- **Phase 3 & finalization failure:** Verifies Phase 3 share corruption and finalization `recoveryDb.meta.put` failure retain active barrier, keep `restoreGeneration = 0`, do not bump `localStorage` mirror, and recover cleanly on subsequent replay.
- **Missing/tampered replay snapshot:** Verifies tampered snapshot payload fails closed retaining barrier (`phase: 'RECOVERY_REPLAY'`), and deleted snapshot fails closed (`RecoveryMetadataUnavailableError`) retaining barrier.
- **Coordination coverage audit (`tests/unit/coordinationCoverageAudit.test.ts`):** All 3/3 audit tests pass, confirming all 18 ordinary mutation paths remain coordinated and `restoreService.ts` exclusively uses `runExclusiveLedgerOperation` for its 4 `'rw'` transactions with zero direct/uncoordinated production mutations.
- **UI contracts (`tests/unit/backupUiContracts.test.ts`):** SSR (`renderToStaticMarkup`) + static checks confirm non-dismissible banners, exact `RECOVERY_METADATA_PAUSED_MESSAGE`, Web Locks disabled state, recovery replay UI, `"Export Current Data First"`, exact `REPLACE`, `closeOtherTabsConfirmed`, honest tab-detection disclosure, and zero `window.alert`/`window.open`/`localStorage.getItem`.

---

## 7. Known Limitations & Environment Notes

- **Pre-existing test dependency gap (not changed):** `@testing-library/react` is absent from `package.json`, so `tests/unit/appShell.test.tsx` and `tests/unit/tripsAndFriendsUi.test.tsx` fail import resolution during `bun run test`.
- **Pre-existing non-blocking Vite build warnings:** `__dirname` in `vite.config.ts:8:32` (`configLoader: 'native'` warning) and JS bundle > 500 kB (`dist/assets/index-gYXkEFRK.js` 859.12 kB).
- **Manual/device verification pending:** Real browser multi-tab, suspended tab, installed PWA, and Android/Capacitor file export/import checks are not available in this automated environment and remain deferred to M6.3.4 / M7.
- **No Git repository:** `/app/applet` has no `.git` directory; no commits or pushes were performed.

---

## 8. Milestone Boundary Statement

M6.3.3 is complete and **awaiting owner review**. **M6 is NOT claimed complete**, and **M6.3.4 has NOT started**. No further work will proceed without separate owner authorization.
