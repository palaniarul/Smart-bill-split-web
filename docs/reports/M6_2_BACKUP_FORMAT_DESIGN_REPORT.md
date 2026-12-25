# M6.2 Detailed Technical Design Report (Rev 4 — Final Safety Corrections)

**Date:** 2026-12-25  
**Revision:** **Rev 4**  
**M6.1 Status:** **CLOSED (2026-12-24)**  
**M6.2 Status:** **OPEN (Awaiting Final Owner Review)**  
**M6.3 Status:** **NOT STARTED — BLOCKED** *(no implementation authorized)*  
**Task Type:** Documentation-only.

### Revision History
- **Rev 1 (2026-12-25):** Initial M6.2 design draft (`backupSchemaVersion: 2`, SHA-256 canonicalization, legacy v1 assessment, validation pipeline, atomic replacement, UX flow, test strategy, `M6.2-OD-01`–`08`).
- **Rev 2 (2026-12-25):** Owner approvals `OD-05` & `OD-09`; dedicated recovery DB; 3-phase atomic transaction; revised `APP_VERSION` policy; strengthened cross-tab detection.
- **Rev 3 (2026-12-25):** Cross-tab Web Locks shared/exclusive coordination, 18-path repository scope, dual-source `restoreGeneration`, consistent 7-store `'r'` capture & `READY` gate, independent recovery snapshot envelope, owner-approved `APP_VERSION = "0.0.0"` dev-version policy.
- **Rev 4 (2026-12-25):** Final safety corrections:
  1. **Fail closed without `navigator.locks`** (disable replacement restore & recovery replay; no best-effort fallback).
  2. **Durable active-restore barrier** in recovery DB `meta['restoreState']` with atomic barrier commit before Phase 2, atomic finalization transaction after Phase 3, recovery replay/failure transitions, and 6-boundary crash analysis.
  3. **Precise cross-tab guarantee boundary** (coordinated M6.3 tabs only; automated test/static audit enforcing `runCoordinatedMutation()` for existing and future mutation paths).
  4. **Full consistency review** across all M6.2 documentation.

---

## 1. Decision Status: Owner-Approved vs. Rev 4 Proposed Refinements

- **Preserved Owner-Approved Design Decisions *(design only — NOT implementation authorization)*:**
  - **`M6.2-OD-05` (Option A):** 25 MB max file size (`26,214,400` bytes); 100,000 max total records; 50,000 max records per individual store (enforced independently).
  - **`M6.2-OD-09` (Option A):** Automatic temporary local pre-restore recovery snapshot stored in separate recovery database **`smart-split-bills-recovery-db`** (`recoverySchemaVersion: 1`).
  - **`M6.2-OD-03` Clarification:** **`APP_VERSION = "0.0.0"`** (current `package.json` version) used verbatim as the dev build version until a genuine release version is assigned. No arbitrary bump (e.g., `"0.6.0"`).
- **Retained Policy Baseline (`M6.2-OD-01`, `02`, `04`, `06`, `07`):** Hard reject missing/invalid SHA-256; reject legacy `v1` backups (`docs/schemas/backup-format-v1.schema.json` remains frozen); strict `additionalProperties: false`; typed **`REPLACE`** confirmation; full `window.location.reload()` after verified finalization.
- **Proposed Rev 4 Technical Refinements *(PROPOSED / NOT APPROVED / NOT IMPLEMENTED)*:** Fail-closed Web Locks policy, durable active-restore barrier (`meta['restoreState']`), atomic finalization transaction, recovery replay/failure transitions, 6-boundary crash analysis, and M6.3 automated `runCoordinatedMutation()` enforcement audit.

---

## 2. Fail-Closed Policy Without Web Locks *(Rev 4 Correction 1)*

Rev 3's unsupported-environment fallback left a race window between reading `meta['restoreState']` and opening the production IndexedDB write transaction. Rev 4 replaces that fallback with a **fail-closed** policy:
- If **`navigator.locks` is unavailable**, **DISABLE backup replacement restore AND snapshot recovery replay**.
- Do **NOT** attempt a best-effort restore using `localStorage`, `BroadcastChannel`, or generation checks alone.
- Display a clear notice stating that the environment does not provide the required cross-tab coordination guarantee for safe full-replacement restore.
- Leave `smart-split-bills-db` **completely untouched**.
- Ordinary application use and **read-only backup exports** may continue normally.

---

## 3. Durable Active-Restore Barrier & State Transitions *(Rev 4 Correction 2)*

### Authoritative `meta['restoreState']` Schema (`smart-split-bills-recovery-db`, key `'restoreState'`)
```json
{
  "restoreGeneration": 0,
  "lastRestoreId": null,
  "lastCompletedAt": null,
  "activeRestoreId": null,
  "activeRestoreStatus": "IDLE",
  "activeSnapshotId": null,
  "activeUpdatedAt": null
}
```
- **Exact allowed `activeRestoreStatus` values:** `'IDLE' | 'PHASE2_PENDING' | 'RESTORE_FAILED' | 'RECOVERY_IN_PROGRESS' | 'RECOVERY_FAILED'`.
- **Dual write guard *inside* shared Web Lock `'ssb-ledger-mutation'`:** Every coordinated ordinary mutation checks **both**:
  1. `mountedRestoreGeneration === meta.restoreGeneration` → else throw **`StaleTabSessionError`** (zero DB write; prompt/force reload).
  2. `meta.activeRestoreStatus === 'IDLE' && meta.activeRestoreId === null` → else throw **`RestoreRecoveryRequiredError`** (zero DB write). **Dismissing the recovery warning must NOT resume writes** while the barrier is active.
- `localStorage` caches `restoreGeneration` only as a fast mirror *after* the atomic finalization commit resolves; `meta['restoreState']` always wins if cleared or out of sync.

### Exact Allowed State Transitions (`snapshots.status` & `meta['restoreState']`)
| Transition | Transaction Scope | Effect |
|---|---|---|
| `CREATING` → `READY` | Recovery DB `rw` (`[snapshots]`) | Only after durable commit #1 + read-back count & SHA-256 verification. `meta` remains `'IDLE'`. |
| `CREATING` → `VALIDATION_FAILED` | Recovery DB `rw` (`[snapshots]`) | Safe to clean; Phase 2 never started. `meta` remains `'IDLE'`. |
| `READY` → `RESTORE_IN_PROGRESS` **+** `meta`: `IDLE` → `PHASE2_PENDING` | **One atomic** recovery DB `rw` (`[snapshots, meta]`) | Durable barrier committed **before** Phase 2 opens on `smart-split-bills-db`. |
| `RESTORE_IN_PROGRESS` → `POST_COMMIT_VERIFIED` **+** `meta`: `restoreGeneration += 1`, `lastRestoreId`/`lastCompletedAt` set, barrier → `IDLE` | **One atomic** recovery DB `rw` (`[snapshots, meta]`) | Only after Phase 3 verification passes. Then mirror `localStorage`, release lock, broadcast, reload. |
| `RESTORE_IN_PROGRESS` → `RESTORE_FAILED` **+** `meta`: `PHASE2_PENDING` → `RESTORE_FAILED` | **One atomic** recovery DB `rw` (`[snapshots, meta]`) | On Phase 2 abort or Phase 3 failure. `activeRestoreId` & `activeSnapshotId` retained; barrier stays **closed**. |
| `RESTORE_FAILED` / `RESTORE_IN_PROGRESS` / `RECOVERY_FAILED` → `RECOVERY_IN_PROGRESS` **+** `meta`: → `RECOVERY_IN_PROGRESS` | **One atomic** recovery DB `rw` (`[snapshots, meta]`) | Recovery replay started (requires `navigator.locks` + exclusive lock + validated snapshot). Barrier stays **closed**. |
| `RECOVERY_IN_PROGRESS` → `POST_COMMIT_VERIFIED` **+** `meta`: `restoreGeneration += 1`, `lastRestoreId`/`lastCompletedAt` set, barrier → `IDLE` | **One atomic** recovery DB `rw` (`[snapshots, meta]`) | Only after recovery Phase 2 + independent Phase 3 succeed. Then mirror `localStorage`, release lock, broadcast, reload. |
| `RECOVERY_IN_PROGRESS` → `RECOVERY_FAILED` **+** `meta`: `RECOVERY_IN_PROGRESS` → `RECOVERY_FAILED` | **One atomic** recovery DB `rw` (`[snapshots, meta]`) | Recovery Phase 2 abort or Phase 3 failure. Barrier stays **closed**; snapshot preserved for retry/manual export. |

*(Recovery snapshot SHA-256 continues to exclude mutable `status`, `statusUpdatedAt`, and `integrity` so lifecycle transitions never break checksum verification.)*

---

## 4. Exact 6-Boundary Crash Analysis

| # | Crash Boundary | Production DB (`smart-split-bills-db`) | `meta['restoreState']` & Snapshot | Coordinated Ordinary Writes | Startup Recovery Behavior |
|---|---|---|---|---|---|
| 1 | **Before barrier commit** *(capture, `CREATING`, read-back verify, or `READY`)* | Untouched (pre-restore) | `IDLE`; snapshot `CREATING` / `VALIDATION_FAILED` / unstarted `READY` | **Allowed** normally | Clean up unstarted snapshot; no recovery needed. |
| 2 | **After barrier commit, before Phase 2 starts** | Untouched (pre-restore) | `PHASE2_PENDING`; snapshot `RESTORE_IN_PROGRESS` | **Blocked** (`RestoreRecoveryRequiredError`) | Mandatory recovery banner; offer pre-restore snapshot replay (requires Web Locks). |
| 3 | **During Phase 2** *(before `rw` commit resolves)* | Atomically rolled back by IndexedDB (pre-restore) | `PHASE2_PENDING`; snapshot `RESTORE_IN_PROGRESS` | **Blocked** (`RestoreRecoveryRequiredError`) | Mandatory recovery banner; replay snapshot through Phase 2 + Phase 3 + atomic finalization. |
| 4 | **After Phase 2 commit, before Phase 3 finishes** | **New restored data (unverified)** | `PHASE2_PENDING` (or `RESTORE_FAILED`); `restoreGeneration` **NOT** incremented | **Blocked** (`RestoreRecoveryRequiredError`) — **closes Rev 3 window** | Mandatory recovery banner; writes blocked even after reload or `localStorage` wipe; offer snapshot replay. |
| 5 | **During final recovery DB `rw` transaction** (`[snapshots, meta]`) | Restored data (Phase 3 passed, finalization aborted) | Atomically rolled back to `PHASE2_PENDING` / `RECOVERY_IN_PROGRESS`; `restoreGeneration` unchanged | **Blocked** (`RestoreRecoveryRequiredError`) | Conservative safe startup: mandatory recovery banner; snapshot preserved; no silent auto-resume. |
| 6 | **After final recovery DB `rw` commit, before reload / broadcast / `localStorage` mirror** | Restored & verified | `IDLE`; `restoreGeneration` **incremented**; snapshot `POST_COMMIT_VERIFIED` | **Stale tabs blocked** (`StaleTabSessionError`); **reloaded tabs allowed** | Stale tabs fail generation check on next write and reload; fresh tabs operate normally. |

---

## 5. Precise Cross-Tab Guarantee Boundary & 18-Path Scope *(Rev 4 Correction 3)*

- **Guarantee boundary:** Web Locks (`'ssb-ledger-mutation'`) protect **only** tabs running the coordinated M6.3 protocol (`runCoordinatedMutation()`). They do **NOT** protect against older already-open pre-M6.3 tabs, direct IndexedDB writers (DevTools/extensions), or code bypassing `runCoordinatedMutation()`.
- **Pre-restore close-other-tabs warning** remains mandatory in the confirmation UX.
- **All 18 existing mutation paths (mandatory M6.3 scope — NOT modified now):**
  - `DexieTripRepository` (2): `create`, `update`
  - `DexieFriendRepository` (6): `create`, `update`, `archive`, `restore`, `addToTrip`, `createAndAddToTrip`
  - `DexieExpenseRepository` (5): `create`, `update`, `softDelete`, `restore`, `saveAtomic`
  - `DexieSettlementRepository` (4): `create`, `softDelete`, `restore`, `save`
  - `src/data/database/schema.ts` (1): `ensureSeedCategories` (called by `DexieDatabaseHealthRepository.getHealthSnapshot()`)
  - Plus future `DexieBackupRepository` restore/recovery operations.
- **Mandatory M6.3 enforcement:** Add an **automated test and/or static audit** confirming every repository mutation path uses `runCoordinatedMutation()`. **Any future mutation path** added after M6.3 must join this contract.

---

## 6. Consistency Review Confirmation *(Rev 4 Correction 4)*

All items verified consistent across `docs/BACKUP_RESTORE.md`, `docs/DECISIONS_AND_ASSUMPTIONS.md`, `docs/ROADMAP.md`, `docs/CHANGELOG.md`, and this report:
- Single `'r'` 7-store snapshot capture inside exclusive Web Lock.
- Exclusive Web Lock `'ssb-ledger-mutation'` held across capture → `CREATING` → read-back verify → `READY` → atomic barrier commit → Phase 2 → Phase 3 → atomic finalization tx (never held during user review / typing `REPLACE`).
- `READY` set **only** after durable write + read-back count & SHA-256 verification.
- Active-restore barrier committed in recovery DB `rw` tx (`[snapshots, meta]`) **before** Phase 2.
- Atomic finalization tx (`[snapshots, meta]`) advances `restoreGeneration`, sets `lastRestoreId`/`lastCompletedAt`, clears barrier (`'IDLE'`), and marks snapshot `POST_COMMIT_VERIFIED`.
- Fail closed without `navigator.locks` (replacement restore & recovery replay disabled).
- Production Dexie schema remains **`v2`**.
- `APP_VERSION` remains **`"0.0.0"`** (no arbitrary bump).
- All four versions remain independent: `APP_VERSION` (`"0.0.0"`), `backupSchemaVersion` (`2`), `recoverySchemaVersion` (`1`), Dexie schema version (`2`).

---

## 7. Remaining Technical Limitations

- Web Locks coordination protects coordinated M6.3 tabs only (not older pre-M6.3 tabs or direct IndexedDB writers).
- Environments without `navigator.locks` cannot perform backup replacement restore or recovery replay (fail closed).
- Shared browser origin quota between `smart-split-bills-db` and `smart-split-bills-recovery-db` (clearing site data or device loss wipes both).
- ~3–5× peak memory overhead on 25 MB backups in mobile WebViews.
- Unkeyed SHA-256 detects corruption only — **not** authenticity/origin.
- Plaintext JSON exports contain sensitive trip financial data.
- No automatic post-commit rollback in IndexedDB; recovery relies on the retained pre-restore snapshot or an external backup file.

---

## 8. Exact Documentation Files Modified

- `docs/BACKUP_RESTORE.md` *(Rev 4)*
- `docs/DECISIONS_AND_ASSUMPTIONS.md` *(Rev 4)*
- `docs/ROADMAP.md` *(Rev 4)*
- `docs/CHANGELOG.md` *(Rev 4)*
- `docs/reports/M6_2_BACKUP_FORMAT_DESIGN_REPORT.md` *(Rev 4 — this report)*

*(No production `.schema.json` file created. Frozen `docs/schemas/backup-format-v1.schema.json` untouched.)*

---

## 9. Verification of Scope & Git Status

- **Zero implementation changes:** No application source code, React components, Dexie schema (`v2`), migrations, Web Locks, `BroadcastChannel`, recovery snapshots, backup/restore code, `package.json`, `bun.lock`, dependencies, tests, M3–M5 logic, or Android workspace files were modified.
- **No tests or builds were executed.**
- **Git status:** **NOT AVAILABLE** — `/app/applet` has no `.git` directory; no Git commands, commits, or pushes were performed.

---

## 10. Milestone Gate

**M6.2 remains OPEN pending final owner review of Rev 4.**  
**M6.3 remains NOT STARTED and BLOCKED.** No implementation is authorized. Stopping here for owner review.
