# M6.2 Detailed Technical Design Report (Rev 5 — Final Operational Safety Clarification)

**Date:** 2026-12-25  
**Revision:** **Rev 5**  
**M6.1 Status:** **CLOSED (2026-12-24)**  
**M6.2 Status:** **OPEN (Awaiting Final Owner Review)**  
**M6.3 Status:** **NOT STARTED — BLOCKED** *(no implementation authorized)*  
**Task Type:** Documentation-only.

### Revision History
- **Rev 1 (2026-12-25):** Initial M6.2 design draft (`backupSchemaVersion: 2`, SHA-256 canonicalization, legacy v1 assessment, validation pipeline, atomic replacement, UX flow, test strategy, `M6.2-OD-01`–`08`).
- **Rev 2 (2026-12-25):** Owner approvals `OD-05` & `OD-09`; dedicated recovery DB; 3-phase atomic transaction; revised `APP_VERSION` policy; strengthened cross-tab detection.
- **Rev 3 (2026-12-25):** Cross-tab Web Locks shared/exclusive coordination, 18-path repository scope, dual-source `restoreGeneration`, consistent 7-store `'r'` capture & `READY` gate, independent recovery snapshot envelope, owner-approved `APP_VERSION = "0.0.0"` dev-version policy.
- **Rev 4 (2026-12-25):** Fail closed without `navigator.locks`; durable active-restore barrier in `meta['restoreState']` with atomic finalization transaction, recovery replay/failure transitions, and 6-boundary crash analysis; coordinated-tab guarantee boundary & automated `runCoordinatedMutation()` audit.
- **Rev 5 (2026-12-25):** Final operational safety clarification:
  1. **Old-tab restore precondition** (mandatory close of all tabs/windows/installed PWA instances incl. older versions, explicit confirmation, best-effort active-client detection blocking start, close/reload broadcast, honest disclosure that detection cannot prove closure and no unconditional cross-tab safety is claimed).
  2. **Recovery metadata fail-closed policy** (reject coordinated ordinary mutations if recovery DB fails to open or `meta['restoreState']` is missing/unreadable/invalid; never fall back to `localStorage`; safe user-facing recovery/error message).

---

## 1. Old-Tab Restore Precondition *(Rev 5 Clarification 1)*

Web Locks (`'ssb-ledger-mutation'`) protect **only** tabs running the coordinated M6.3 protocol. **Unconditional cross-tab safety is NOT claimed.** An uncoordinated older tab remaining open can still write directly to `smart-split-bills-db` and compromise restore consistency.

Therefore, **before both replacement restore AND recovery replay**:
1. Require the manager to close **all other** Smart Split Bills tabs, browser windows, and installed PWA instances for the same origin, **including older app versions**.
2. Require an **explicit user confirmation** that all other instances have been closed (separate acknowledgment before proceeding, in addition to typed **`REPLACE`** for replacement restore).
3. Perform **best-effort active-client detection** (e.g., `BroadcastChannel` presence ping/pong and, where available, Service Worker `clients.matchAll({ type: 'window', includeUncontrolled: true })`) and **block restore or recovery replay while any detectable client remains active** (re-checked right before acquiring the exclusive lock in Phase 1 Step 12 and before recovery replay).
4. Broadcast a **close/reload request** on `BroadcastChannel('smart-split-bills-restore')` before starting restore or recovery replay as an additional safeguard.
5. **Honest limit disclosure:** Client detection is **best-effort** and **cannot prove** that every older, uncoordinated, suspended, or uncontrolled client has closed.

---

## 2. Recovery Metadata Fail-Closed Policy *(Rev 5 Clarification 2)*

For **every coordinated ordinary mutation** inside `runCoordinatedMutation()` (all 18 existing write paths + future mutation paths), while holding the shared Web Lock **`'ssb-ledger-mutation'`**:
1. **Failure to open `smart-split-bills-recovery-db`** → **REJECT** the mutation (`RecoveryMetadataUnavailableError`, zero production DB write).
2. **Missing, unreadable, or invalid `meta['restoreState']`** (missing key, unexpected schema, non-safe-integer/negative `restoreGeneration`, unknown `activeRestoreStatus`, or inconsistent `activeRestoreId`/`activeSnapshotId` nullability) → **REJECT** the mutation (`RecoveryMetadataUnavailableError`, zero production DB write).
3. **Never fall back to `localStorage`** as authoritative state. `localStorage` remains **strictly a non-authoritative cache** (updated only after atomic finalization commits).
4. **Initial bootstrap:** On first creation of `smart-split-bills-recovery-db` (schema v1 `on('populate')` / initial setup transaction), seed the valid initial `'IDLE'` `meta['restoreState']` record before any mutation runs. Subsequent absence, corruption, or read failure always fails closed.
5. **No ordinary ledger writes allowed** until authoritative `meta['restoreState']` is readable and valid. *(Read-only viewing and read-only backup export remain allowed.)*
6. **Safe user-facing recovery/error message:**
   > *"Changes are temporarily paused because Smart Split Bills could not verify recovery protection data. Your existing ledger has not been modified. Please refresh the app or export a backup before retrying."*

This sits alongside the preserved Rev 4 checks inside the shared lock:
- `mountedRestoreGeneration !== meta.restoreGeneration` → **`StaleTabSessionError`** (zero DB write; prompt/force reload).
- `meta.activeRestoreStatus !== 'IDLE' || meta.activeRestoreId !== null` → **`RestoreRecoveryRequiredError`** (zero DB write; dismissing UI warning never resumes writes).

---

## 3. Preserved Rev 4 Design & Consistency Check

Confirmed unchanged by Rev 5:
- **`M6.2-OD-05` (Owner Approved — Option A):** 25 MB max file size; 100,000 max total records; 50,000 max records per individual store (independent checks).
- **`M6.2-OD-09` (Owner Approved — Option A):** Automatic temporary local pre-restore recovery snapshot in separate recovery DB **`smart-split-bills-recovery-db`** (`recoverySchemaVersion: 1`).
- **`APP_VERSION = "0.0.0"`** (`M6.2-OD-03` Owner Approved Clarification — no arbitrary bump; independent of `backupSchemaVersion: 2`, `recoverySchemaVersion: 1`, and Dexie schema version `2`).
- **Seven-store backup and recovery payload** (`trips`, `friends`, `tripFriends`, `categories`, `expenses`, `expenseParticipants`, `settlements`).
- **Production Dexie schema `v2`** (no schema or migration changes).
- **Existing financial rules and M3–M5 behavior** (completely untouched).
- **Fail-closed policy when `navigator.locks` is unavailable** (disable replacement restore & recovery replay; no best-effort fallback; ordinary use & read-only exports allowed).
- **Durable active-restore barrier (`meta['restoreState']`)**, exact state transitions (`IDLE | PHASE2_PENDING | RESTORE_FAILED | RECOVERY_IN_PROGRESS | RECOVERY_FAILED`), single `'r'` 7-store capture & `READY` durability gate, atomic finalization transaction (`[snapshots, meta]`), recovery replay/failure transitions, and **all 6 crash boundaries**.
- **18 existing mutation paths + mandatory M6.3 automated test/static audit** enforcing `runCoordinatedMutation()` for existing and future mutation paths.

---

## 4. Exact Documentation Files Modified

- `docs/BACKUP_RESTORE.md` *(Rev 5)*
- `docs/DECISIONS_AND_ASSUMPTIONS.md` *(Rev 5)*
- `docs/ROADMAP.md` *(Rev 5)*
- `docs/CHANGELOG.md` *(Rev 5)*
- `docs/reports/M6_2_BACKUP_FORMAT_DESIGN_REPORT.md` *(Rev 5 — this report)*

*(No production `.schema.json` file created. Frozen `docs/schemas/backup-format-v1.schema.json` untouched.)*

---

## 5. Verification of Scope & Git Status

- **Zero implementation changes:** No source code, React components, tests, dependencies, `package.json`, `bun.lock`, Dexie schema (`v2`), migrations, Web Locks, `BroadcastChannel`, recovery snapshots, backup/restore code, M3–M5 logic, or Android workspace files were modified.
- **No tests or builds were run.**
- **Git status:** **NOT AVAILABLE** — `/app/applet` contains no `.git` directory; no Git commands, commits, or pushes were executed.

---

## 6. Milestone Gate

**M6.2 remains OPEN pending final owner review of Rev 5.**  
**M6.3 remains NOT STARTED and BLOCKED.** No implementation is authorized. Stopping here for owner review.
