# Backup and Restore Requirements & Technical Design — Smart Split Bills

**M6.1 Status:** **Formally Approved & Closed (2026-12-24)**  
**M6.2 Status:** **Rev 5 — Final Operational Safety Clarification (OPEN — Awaiting Final Owner Review)**  
**M6.3 Status:** **NOT STARTED — BLOCKED** *(design approvals do not authorize implementation)*  
**Historical M0 Baseline Schema (frozen, unchanged):** [docs/schemas/backup-format-v1.schema.json](schemas/backup-format-v1.schema.json)

### Revision History
| Rev | Date | Summary |
|---|---|---|
| Rev 1 | 2026-12-25 | Initial M6.2 draft (`backupSchemaVersion: 2`, SHA-256 canonicalization, legacy v1 assessment, validation pipeline, atomic replacement, UX flow, test strategy, `M6.2-OD-01`–`08`). |
| Rev 2 | 2026-12-25 | Owner approvals `OD-05` (25 MB / 100k / 50k) & `OD-09` (Option A: pre-restore snapshot); dedicated recovery DB; 3-phase atomic transaction; revised `APP_VERSION` policy; strengthened cross-tab detection. |
| Rev 3 | 2026-12-25 | Cross-tab Web Locks shared/exclusive coordination, 18-path repo scope, dual-source `restoreGeneration`, consistent 7-store `'r'` capture & `READY` gate, independent recovery envelope, owner-approved `APP_VERSION = "0.0.0"` dev policy. |
| Rev 4 | 2026-12-25 | Final safety corrections: (1) **fail closed** when `navigator.locks` is unavailable (disable replacement restore & recovery replay); (2) **durable active-restore barrier** in recovery DB `meta` with atomic finalization tx, recovery replay transitions, and 6-boundary crash analysis; (3) **precise cross-tab guarantee boundary** (applies to coordinated M6.3 tabs only; automated audit/test enforcing `runCoordinatedMutation()`); (4) full consistency verification. |
| Rev 5 | 2026-12-25 | Final operational safety clarification: (1) **old-tab restore precondition** (close all tabs/windows/PWA instances incl. older versions, explicit confirmation, best-effort active-client detection blocking start, close/reload broadcast, honest limits); (2) **recovery metadata fail-closed policy** (reject ordinary writes on recovery DB open failure or missing/unreadable/invalid `meta['restoreState']`; never fall back to `localStorage`; safe recovery/error message). |

---

## Part I — Owner-Approved M6.1 Requirements (LOCKED)

### 1. Project Context & Architectural Constraints
- **Stack:** React 19 + TypeScript + Vite 8, Dexie + IndexedDB, Bun package manager, Web-first with future Capacitor Android packaging (`androidScheme: 'https'`).
- **Baseline:** M3–M5 formally closed. Production Dexie database schema is **`v2`** (`CURRENT_SCHEMA_VERSION = 2`).
- **Locked Constraints:**
  1. Production Dexie schema remains **`v2`** unless a separately justified migration is explicitly approved.
  2. Four versions remain strictly independent: **`APP_VERSION`**, **`backupSchemaVersion`**, **`recoverySchemaVersion`**, and **Dexie schema version**.
  3. **Full replacement restore only** in M6 MVP (no merge, partial restore, selective restore, or automatic duplicate resolution).
  4. **No implementation** until final M6.2 approval.
  5. **No changes** to M3–M5 financial calculation rules or logic.
  6. **Offline-only** — zero external transmission of backup data.

### 2. Approved Backup Scope (All 7 Dexie v2 Stores)
`trips`, `friends` (including archived), `tripFriends`, `categories`, `expenses` (including soft-deleted), `expenseParticipants`, and `settlements` (including soft-deleted). Preserve original IDs, relationships, timestamps, currency settings, split methods, individual shares, archived states, and historical records without recalculation or identity merging.

### 3. Explicitly Out of Scope (M6 MVP)
Cloud backup/sync, automatic scheduled backups, multi-device sync, merge restoration, selective/single-trip restoration, friend accounts/login, and automatic Google Drive uploads.

---

## Part II — M6.2 Detailed Technical Design (Rev 5) *(PROPOSED / NOT APPROVED / NOT IMPLEMENTED)*

> **Notice:** `OD-05`, `OD-09`, and the `APP_VERSION = "0.0.0"` dev-version clarification are owner-approved **design decisions only**. Technical designs in Part II (including Rev 4 & Rev 5 safety refinements) are **PROPOSED / NOT APPROVED / NOT IMPLEMENTED**. Zero application code, schema files, Web Locks, `BroadcastChannel`, snapshot logic, `APP_VERSION` wiring, or tests have been implemented.

### 4. Legacy Schema Assessment (`docs/schemas/backup-format-v1.schema.json`)
Frozen M0 artifact (`backup-format-v1.schema.json`) **is NOT compatible** with M6.1 / Dexie v2 (only 6 stores — missing `tripFriends`; has `SINGLE_TRIP` scope; missing `Trip.description`, `Trip.currencyExponent`, `recordCounts`, `integrity`; requires non-null `Trip.startDate` and `Friend.tripId`; length drift on `notes` 1000 vs 500 and `reference` 100 vs 80). **Policy (`OD-02`):** Keep permanently frozen; explicitly reject `schemaVersion: 1` files with no silent auto-migration.

---

### 5. Main Backup Format (`backupSchemaVersion: 2`) *(PROPOSED / NOT APPROVED / NOT IMPLEMENTED)*

- **Format Identifier:** `"smart-split-bills-backup"`
- **Backup Schema Version:** `2` (independent integer)
- **JSON Schema Dialect:** Draft 2020-12 (`additionalProperties: false` at all levels — `OD-04`)
- **Suggested Filename:** `smart-split-bills-backup-YYYY-MM-DD.json`
- **Top-Level Fields:** `formatId`, `backupSchemaVersion`, `appVersion`, `exportedAt` (`IsoUtcTimestamp`), `sourcePlatform` (`"WEB"|"ANDROID"|"UNKNOWN"`), `recordCounts` (all 7 stores), `data` (all 7 Dexie v2 store arrays matching exact field names/types), `integrity` (`{ algorithm: "SHA-256", canonicalization: "sorted-keys-utf8-no-ws-v1", sha256 }`).
- **Approved `OD-05` Independent Limits:** Max file size **25 MB** (`26,214,400` bytes, checked before `file.text()`/`JSON.parse()`); max **100,000 total records**; max **50,000 records per individual store**. File-size and record-count caps are enforced independently with clear plain-language failure messages. Memory overhead is ~3–5× during parsing/canonicalization/cloning.
- **Canonicalization & SHA-256 (`OD-01`):** Omit top-level `integrity`; recursively sort object keys by UTF-16 code-unit ascending; preserve array order during verification (sort each store by `id` ascending on export); compact UTF-8 JSON (no whitespace); reject `NaN`/`Infinity`/`undefined`; lowercase 64-char hex via Web Crypto `crypto.subtle.digest('SHA-256', bytes)`. Missing/malformed/mismatched checksum → **hard reject** before DB write. **Detects corruption only — NOT authenticity or origin.**

*(No production `.schema.json` file is created in M6.2.)*

---

### 6. Application Version Policy (`OD-03` — Owner-Approved Clarification)

- Current `package.json` version is **`"0.0.0"`** (verified).
- **Approved policy:** Use the actual current package version (**`"0.0.0"`**) as the development build version until a genuine application release version is assigned. Do **not** invent `"0.6.0"` or any arbitrary release version. Future genuine releases may update `package.json`.
- Keep all versions strictly independent:
  - `APP_VERSION` (currently `"0.0.0"`, build-time from `package.json` — wired in M6.3)
  - `backupSchemaVersion` (`2`)
  - `recoverySchemaVersion` (`1`)
  - Dexie production schema version (`2`)
- `package.json` is **not** modified in M6.2.

---

### 7. Cross-Tab Write Safety & Fail-Closed Policy (`OD-08` — Rev 5)

> **Honest baseline finding:** Warning banners, `BroadcastChannel`, `localStorage` tokens, and `visibilitychange`/`focus`/`pageshow` listeners are **reactive/advisory**. They do **not** independently prevent a stale tab from writing outdated state after restore. Likewise, **IndexedDB transaction serialization alone does NOT prevent stale writes** — it prevents interleaving *inside* one transaction, but once restore commits, a stale tab's queued write runs in a new transaction and can silently corrupt post-restore state. **This design does NOT claim unconditional cross-tab safety.**

#### A. Web Locks API Coordination Design *(PROPOSED / NOT IMPLEMENTED)*
Use a single named lock **`'ssb-ledger-mutation'`**:
- **Ordinary application mutations:** Acquire **`mode: 'shared'`** so multiple normal operations remain concurrent (IndexedDB still serializes overlapping writes).
- **Restore & snapshot-recovery operations:** Acquire **`mode: 'exclusive'`** spanning **Phase 1 Step 12 (snapshot capture) → durable active-restore barrier commit → Phase 2 (atomic replace) → Phase 3 (post-commit verification) → atomic finalization transaction**. *Never hold the lock while waiting on user confirmation / typing `REPLACE`.*
- **Concurrent restore/recovery attempts:** Request `{ mode: 'exclusive', ifAvailable: true }` — a second tab attempting restore or recovery fails immediately with *"Another tab is currently restoring a backup."*
- **Three-part write guard *inside* the shared lock:** Immediately after acquiring the `'shared'` lock (and before opening any production IndexedDB write transaction), open/read authoritative `meta['restoreState']` from `smart-split-bills-recovery-db` and enforce **ALL THREE** checks:
  1. **Recovery metadata readable & valid *(Rev 5)*:** Opening `smart-split-bills-recovery-db` must succeed and `meta['restoreState']` must exist and pass strict structural validation (finite non-negative safe-integer `restoreGeneration`, allowed `activeRestoreStatus`, consistent `activeRestoreId`/`activeSnapshotId` nullability). On any failure, abort with typed **`RecoveryMetadataUnavailableError`** (zero DB write). **Never fall back to `localStorage` as authoritative state.**
  2. **Generation match:** `mountedRestoreGeneration === meta.restoreGeneration` — on mismatch abort with typed **`StaleTabSessionError`** (zero DB write) and prompt/force reload.
  3. **No unfinished active restore:** `meta.activeRestoreStatus === 'IDLE'` and `meta.activeRestoreId === null` — on any non-`IDLE` status abort with typed **`RestoreRecoveryRequiredError`** (zero DB write). **Dismissing the recovery warning must NOT resume writes** while the durable barrier is active.

#### B. Fail-Closed Policy When `navigator.locks` Is Unavailable *(Rev 4 Correction 1)*
Without `navigator.locks`, a race remains between reading `meta['restoreState']` and opening the production IndexedDB write transaction. Therefore:
- If `navigator.locks` is unavailable, **DISABLE backup replacement restore AND snapshot recovery replay** completely.
- Do **NOT** attempt a best-effort restore using `localStorage`, `BroadcastChannel`, or generation checks alone.
- Display a clear plain-language notice explaining that this browser/WebView environment does not provide the required cross-tab coordination guarantee for safe full-replacement restore.
- Leave the production database (`smart-split-bills-db`) **completely untouched**.
- Ordinary application use **and read-only backup exports** may continue normally.

#### C. Cross-Tab Guarantee Boundary, Old-Tab Restore Precondition & Repository Scope *(Rev 4 / Rev 5)*
Web Locks coordination protects **only** tabs running the coordinated M6.3 protocol (`runCoordinatedMutation()`). It does **NOT** protect against:
- Older already-open pre-M6.3 tabs loaded before deployment;
- Direct IndexedDB writers (browser DevTools, extensions, or injected scripts);
- Any future code path that writes to `smart-split-bills-db` outside `runCoordinatedMutation()`.

**An uncoordinated old tab remaining open can still write to `smart-split-bills-db` and compromise restore consistency.** Therefore, unconditional cross-tab safety is **not** claimed.

**Mandatory Old-Tab Restore Precondition *(Rev 5 — applies before replacement restore AND recovery replay)*:**
1. Require the manager to close **all other** Smart Split Bills tabs, browser windows, and installed PWA instances for the same origin, **including older app versions**.
2. Require an **explicit user confirmation** that all other instances have been closed (separate acknowledgment before proceeding, in addition to typed **`REPLACE`** for replacement restore).
3. Perform **best-effort active-client detection** (e.g., `BroadcastChannel` presence ping/pong and, where available, Service Worker `clients.matchAll({ type: 'window', includeUncontrolled: true })`) and **block restore or recovery replay while any detectable client remains active**.
4. Broadcast a **close/reload request** on `BroadcastChannel('smart-split-bills-restore')` before starting restore or recovery replay as an additional safeguard.
5. **Honest limit disclosure:** Clearly state in the UI and docs that client detection is **best-effort** and **cannot prove** that every older, uncoordinated, suspended, or uncontrolled client has closed.

Verified against `src/data/repositories/dexieRepositories.ts` and `src/data/database/schema.ts`, all **18 existing mutation paths** MUST be routed through `runCoordinatedMutation()` in M6.3:
- `DexieTripRepository` (2): `create`, `update`
- `DexieFriendRepository` (6): `create`, `update`, `archive`, `restore`, `addToTrip`, `createAndAddToTrip`
- `DexieExpenseRepository` (5): `create`, `update`, `softDelete`, `restore`, `saveAtomic`
- `DexieSettlementRepository` (4): `create`, `softDelete`, `restore`, `save`
- `src/data/database/schema.ts` (1): `ensureSeedCategories` (called by `DexieDatabaseHealthRepository.getHealthSnapshot()`)
- Plus future `DexieBackupRepository` restore/recovery operations.

**Mandatory M6.3 Enforcement Contract:**
- M6.3 MUST include an **automated test and/or static audit** verifying every repository mutation path uses `runCoordinatedMutation()`.
- **Any future mutation path** added after M6.3 MUST join this `runCoordinatedMutation()` contract.

#### D. Authoritative Restore State (`meta['restoreState']`) & Recovery Metadata Fail-Closed Policy *(Rev 5)*
- `localStorage` alone is **insufficient** because it can be cleared or unavailable independently of IndexedDB.
- Store the **authoritative state** inside `smart-split-bills-recovery-db` store **`meta`** under key **`'restoreState'`**, keeping production Dexie **`v2`** untouched:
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
- **Allowed `activeRestoreStatus` values (exact set):** `'IDLE' | 'PHASE2_PENDING' | 'RESTORE_FAILED' | 'RECOVERY_IN_PROGRESS' | 'RECOVERY_FAILED'`.
- **Bootstrap:** On initial creation of `smart-split-bills-recovery-db` (schema v1 `on('populate')` / initial setup transaction), seed `meta['restoreState']` with the valid initial `'IDLE'` record before any mutation runs.
- **Fail-closed policy for every coordinated ordinary mutation *(Rev 5)*:**
  - If `smart-split-bills-recovery-db` **cannot be opened**, **REJECT** the mutation (`RecoveryMetadataUnavailableError`, zero production DB write).
  - If `meta['restoreState']` is **missing, unreadable, or invalid** (unexpected schema, non-safe-integer/negative `restoreGeneration`, unknown `activeRestoreStatus`, or inconsistent barrier field nullability), **REJECT** the mutation (`RecoveryMetadataUnavailableError`, zero production DB write).
  - **NEVER fall back to `localStorage`** as authoritative state. `localStorage` remains **strictly a non-authoritative cache** (fast UI hint updated only after atomic finalization commits).
  - **Do NOT allow ordinary ledger writes** until authoritative `meta['restoreState']` is readable and valid.
  - **Safe user-facing recovery/error message:**
    > *"Changes are temporarily paused because Smart Split Bills could not verify recovery protection data. Your existing ledger has not been modified. Please refresh the app or export a backup before retrying."*
  - *(Note: Read-only viewing and read-only backup export remain permitted so the manager can still inspect or save their ledger externally.)*

#### E. Race Condition Mitigation Summary
| Race Condition | How Addressed (Rev 5) |
|---|---|
| Stale tab writes right after restore | Exclusive→shared Web Lock ordering + authoritative `restoreGeneration` check inside lock → `StaleTabSessionError` before IndexedDB tx |
| Write attempted while restore/recovery is unfinished | Durable `meta['restoreState']` barrier (`activeRestoreStatus !== 'IDLE'`) checked inside lock → `RestoreRecoveryRequiredError` before IndexedDB tx (dismissing UI warning never resumes writes) |
| Recovery DB fails to open or `meta['restoreState']` missing/unreadable/invalid | **Fail closed** — reject ordinary ledger write (`RecoveryMetadataUnavailableError`); never fall back to `localStorage`; safe recovery/error message shown |
| Detectable other open tab/window/PWA before restore or recovery | Best-effort active-client detection blocks start + close/reload broadcast + explicit user confirmation to close all instances incl. older versions |
| Undetected older/uncoordinated open tab | **Honest residual risk** — cannot be proven closed or blocked by Web Locks; may still write and compromise restore consistency |
| Tab misses `BroadcastChannel` | Caught on next `visibilitychange`/`focus`/`pageshow` **and** before next write inside `runCoordinatedMutation()` |
| Tab wakes from suspension / `bfcache` | `pageshow` (`persisted`) & `visibilitychange` compare generation token + barrier state immediately; writes rejected if stale/blocked |
| Concurrent restore/recovery attempts | Exclusive lock with `ifAvailable: true` rejects second attempt immediately |
| Environment lacks `navigator.locks` | **Fail closed** — replacement restore and recovery replay disabled; production DB untouched; ordinary use & read-only exports allowed |

---

### 8. Recovery Snapshot Consistency & Separate Database (`OD-09` = Option A — **OWNER APPROVED**)

Dedicated separate recovery IndexedDB database: **`smart-split-bills-recovery-db`** (Dexie schema v1, independent of production `smart-split-bills-db` v2):
- Store `snapshots`: primary key `snapshotId`, indexed by `restoreId`, `status`, `createdAt`.
- Store `meta`: key `'restoreState'` holding `{ restoreGeneration, lastRestoreId, lastCompletedAt, activeRestoreId, activeRestoreStatus, activeSnapshotId, activeUpdatedAt }`.

#### Consistent 7-Store Capture Protocol
1. *(Verify `navigator.locks` is available; acquire exclusive Web Lock `'ssb-ledger-mutation'` with `ifAvailable: true`.)* Open **one read-only (`'r'`) Dexie transaction** covering all 7 production stores: `[trips, friends, tripFriends, categories, expenses, expenseParticipants, settlements]`.
2. Read all 7 stores inside that single `'r'` transaction (`toArray()`). IndexedDB guarantees a **consistent point-in-time read** across all 7 stores (no concurrent `rw` commit can split the snapshot across stores).
3. Close the production read transaction *before* CPU-intensive work: assemble snapshot payload, compute `recordCounts`, and compute canonical SHA-256 digest in memory.
4. Open a **separate `rw` transaction** on `smart-split-bills-recovery-db` and durably persist the snapshot with **`status: 'CREATING'`** (durable commit #1).
5. In a **separate `'r'` transaction** on `smart-split-bills-recovery-db`, read back the stored snapshot and verify: all 7 stores present, all 7 declared `recordCounts` match actual array lengths, and recomputed SHA-256 matches `integrity.sha256`.
6. **ONLY after steps 1–5 succeed AND step 4 durably committed:** transition `status` → **`'READY'`** inside a recovery DB `rw` transaction (durable commit #2) and verify commit resolves.
7. **Before Phase 2 begins:** in **ONE atomic recovery DB `rw` transaction (`[snapshots, meta]`)**, transition snapshot `READY` → **`'RESTORE_IN_PROGRESS'`** AND commit the durable active-restore barrier on `meta['restoreState']` (`activeRestoreId = restoreId`, `activeRestoreStatus = 'PHASE2_PENDING'`, `activeSnapshotId = snapshotId`, `activeUpdatedAt = now`).

#### Failure, Quota Exhaustion & Interruption Handling
- *Capture error (1–2):* Cancel restore; no `READY` record created; barrier stays `'IDLE'`; production DB untouched.
- *`QuotaExceededError` (4):* Recovery tx aborts automatically; attempt best-effort cleanup of any partial `CREATING` record; cancel restore with explicit storage-space message; barrier stays `'IDLE'`; production DB untouched.
- *Validation failure (5):* Mark `VALIDATION_FAILED` (or delete unverified `CREATING` row); never mark `READY`; cancel restore; barrier stays `'IDLE'`; production DB untouched.
- *Crash/close before barrier commit (7):* Startup scan detects `CREATING` / `VALIDATION_FAILED` (or unstarted `READY` while `meta.activeRestoreStatus === 'IDLE'`) — Phase 2 never began; safe to remove cleanly.

---

### 9. Recovery Snapshot Envelope & State Transitions *(PROPOSED / NOT APPROVED / NOT IMPLEMENTED)*

Completely independent of `backupSchemaVersion` (`2`), Dexie schema version (`2`), and `APP_VERSION` (`"0.0.0"`):

```json
{
  "recoveryFormatId": "smart-split-bills-recovery-snapshot",
  "recoverySchemaVersion": 1,
  "snapshotId": "<UUIDv4 — unique primary key>",
  "restoreId": "<UUIDv4 — ties snapshot to restore attempt>",
  "createdAt": "2026-12-25T01:40:00.000Z",
  "sourceAppVersion": "<build-time APP_VERSION, currently 0.0.0>",
  "sourceDexieSchemaVersion": 2,
  "status": "READY",
  "statusUpdatedAt": "2026-12-25T01:40:02.000Z",
  "recordCounts": {
    "categories": 1,
    "trips": 1,
    "friends": 2,
    "tripFriends": 2,
    "expenses": 1,
    "expenseParticipants": 2,
    "settlements": 0
  },
  "data": {
    "categories": [],
    "trips": [],
    "friends": [],
    "tripFriends": [],
    "expenses": [],
    "expenseParticipants": [],
    "settlements": []
  },
  "integrity": {
    "algorithm": "SHA-256",
    "canonicalization": "sorted-keys-utf8-no-ws-v1",
    "sha256": "<64 lowercase hex — excludes integrity, status, and statusUpdatedAt>"
  }
}
```

- **Canonicalization & mutable-field exclusion:** Same `sorted-keys-utf8-no-ws-v1` rules, excluding **`integrity`**, **`status`**, and **`statusUpdatedAt`** from the hashed object so lifecycle transitions never break the SHA-256 digest of the immutable 7-store snapshot payload.
- **Uniqueness:** `snapshotId` and `restoreId` generated via `crypto.randomUUID()` (fallback random helper matching repo conventions).

#### Exact Allowed State Transitions (`snapshots.status` & `meta['restoreState'].activeRestoreStatus`)
| Transition | Transaction Scope | Effect |
|---|---|---|
| `CREATING` → `READY` | Recovery DB `rw` (`[snapshots]`) | Only after durable commit #1 + read-back count & SHA-256 verify. `meta` remains `'IDLE'`. |
| `CREATING` → `VALIDATION_FAILED` | Recovery DB `rw` (`[snapshots]`) | Safe to clean; Phase 2 never started. `meta` remains `'IDLE'`. |
| `READY` → `RESTORE_IN_PROGRESS` **+** `meta`: `IDLE` → `PHASE2_PENDING` | **One atomic** recovery DB `rw` (`[snapshots, meta]`) | Durable barrier committed **before** Phase 2 opens on production DB. |
| `RESTORE_IN_PROGRESS` → `POST_COMMIT_VERIFIED` **+** `meta`: `restoreGeneration += 1`, `lastRestoreId`/`lastCompletedAt` set, barrier → `IDLE` | **One atomic** recovery DB `rw` (`[snapshots, meta]`) | Only after Phase 3 verification succeeds. Then mirror `localStorage`, release lock, broadcast, reload. |
| `RESTORE_IN_PROGRESS` → `RESTORE_FAILED` **+** `meta`: `PHASE2_PENDING` → `RESTORE_FAILED` | **One atomic** recovery DB `rw` (`[snapshots, meta]`) | On Phase 2 abort or Phase 3 failure. `activeRestoreId` & `activeSnapshotId` retained; barrier stays **closed**. |
| `RESTORE_FAILED` / `RESTORE_IN_PROGRESS` / `RECOVERY_FAILED` → `RECOVERY_IN_PROGRESS` **+** `meta`: → `RECOVERY_IN_PROGRESS` | **One atomic** recovery DB `rw` (`[snapshots, meta]`) | Recovery replay started (requires `navigator.locks` + exclusive lock + validated snapshot). Barrier stays **closed**. |
| `RECOVERY_IN_PROGRESS` → `POST_COMMIT_VERIFIED` **+** `meta`: `restoreGeneration += 1`, `lastRestoreId`/`lastCompletedAt` set, barrier → `IDLE` | **One atomic** recovery DB `rw` (`[snapshots, meta]`) | Only after recovery Phase 2 + independent Phase 3 succeed. Then mirror `localStorage`, release lock, broadcast, reload. |
| `RECOVERY_IN_PROGRESS` → `RECOVERY_FAILED` **+** `meta`: `RECOVERY_IN_PROGRESS` → `RECOVERY_FAILED` | **One atomic** recovery DB `rw` (`[snapshots, meta]`) | Recovery Phase 2 abort or Phase 3 failure. Barrier stays **closed**; snapshot preserved for retry/manual export. |

- **Abandoned snapshot / barrier detection:** On startup, read `meta['restoreState']` and scan `snapshots`. Any non-`'IDLE'` barrier (`PHASE2_PENDING`, `RESTORE_FAILED`, `RECOVERY_IN_PROGRESS`, `RECOVERY_FAILED`) triggers a mandatory non-dismissible recovery banner and blocks all coordinated ordinary writes until recovery succeeds.
- **Retention & cleanup:** Never delete the only known-good snapshot until the atomic finalization transaction commits `POST_COMMIT_VERIFIED`. Keep `POST_COMMIT_VERIFIED` snapshot temporarily through reload until user dismisses or next snapshot/manual export replaces it (exact retention grace period finalized in M6.3).
- **Three distinct recovery layers:** (1) Automatic IndexedDB pre-commit rollback, (2) Temporary local pre-restore snapshot (`OD-09`), (3) Manual external backup file (sole protection against device loss, origin wipe, or quota failure preventing snapshot creation).

---

### 10. Final 3-Phase Atomic Restore Sequence & 6 Crash Boundaries

#### Phase 1 — Pre-Transaction *(Zero Production DB Mutation)*
1. Verify `navigator.locks` is available; if unavailable, **fail closed** (disable replacement restore & recovery replay; stop).
2. Read backup file metadata; check `file.size <= 25 MB` (`OD-05`).
3. Parse JSON cleanly.
4. Validate `formatId === "smart-split-bills-backup"` and `backupSchemaVersion === 2` (reject `v1`, `OD-02`).
5. Validate Draft 2020-12 schema strictly (`additionalProperties: false`, `OD-04`).
6. Validate all 7 stores (fields, types, lengths, Gregorian dates, UTC timestamps, currency code/exponent).
7. Validate duplicate IDs, composite uniqueness (`(tripId, friendId)`, `(expenseId, friendId)`), and referential integrity (archived friends permitted for historical records).
8. Validate financial invariants (`ASSUMP-001`–`004`, `calculateTripBalances` zero-sum).
9. Validate declared `recordCounts` vs. actual array lengths and independent `OD-05` caps (`≤ 100k` total, `≤ 50k` per store).
10. Verify canonical SHA-256 checksum (`OD-01`) and build immutable in-memory `ValidatedRestorePlan`.
11. Show impact summary + **"Export Current Data First"** shortcut + **old-tab restore precondition** (require closing all other tabs, windows, and installed PWA instances for the same origin, including older app versions; disclose best-effort detection limit; broadcast close/reload request; block if any detectable client remains active; require **explicit confirmation** that all other instances are closed) + require explicit typed **`REPLACE`** confirmation (`OD-06`). *(Lock NOT held here.)*
12. Re-run best-effort active-client check (block if any client detected), then acquire exclusive Web Lock `'ssb-ledger-mutation'` (`ifAvailable: true`), capture consistent 7-store snapshot (`'r'` tx), durably commit `CREATING`, read-back validate count + SHA-256, durably commit `READY`, then atomically commit `[snapshots, meta]` (`READY → RESTORE_IN_PROGRESS` + `activeRestoreStatus = 'PHASE2_PENDING'`).

#### Phase 2 — Single Atomic Transaction (`smart-split-bills-db`)
One Dexie `readwrite` transaction covering all 7 stores `[trips, friends, tripFriends, categories, expenses, expenseParticipants, settlements]`:
1. Clear child-to-parent (`expenseParticipants`, `settlements`, `expenses`, `tripFriends`, `friends`, `trips`, `categories`).
2. `bulkAdd` parent-to-child (`categories`, `trips`, `friends`, `tripFriends`, `expenses`, `expenseParticipants`, `settlements`) — enforces PKs and unique compound indexes `&[tripId+friendId]`, `&[expenseId+friendId]`.
3. Verify `.count()` of all 7 stores inside the **same** transaction equals `plan.recordCounts`.
4. Run fast lightweight in-tx sanity checks only (no hashing, JSON serialization, or network calls inside tx).
5. Abort (throw) on any error.
6. Commit only when every mandatory in-tx check passes.

#### Phase 3 — Independent Post-Commit Verification & Atomic Finalization
1. Re-read all 7 stores from `smart-split-bills-db`.
2. Verify all 7 counts match `plan.recordCounts`.
3. Run independent `calculateTripBalances` checks per trip (`allPassed === true`, `netBalanceSumMinor === 0`).
4. Verify overall store consistency.
5. **Only after Phase 3 passes:** execute **ONE atomic recovery DB `rw` transaction (`[snapshots, meta]`)** that increments `restoreGeneration`, sets `lastRestoreId`/`lastCompletedAt`, clears active barrier (`activeRestoreId = null`, `activeRestoreStatus = 'IDLE'`, `activeSnapshotId = null`, `activeUpdatedAt = now`), and marks snapshot `POST_COMMIT_VERIFIED`.
6. **Only after that atomic commit resolves:** mirror `restoreGeneration` to `localStorage`, release exclusive Web Lock, post best-effort `BroadcastChannel` reload notice, and execute `window.location.reload()` (`OD-07`).

**If Phase 2 or Phase 3 fails (NO post-commit auto-rollback!):**
- Preserve snapshot; commit atomic `[snapshots, meta]` setting `RESTORE_FAILED` on both (keeping `activeRestoreId` & `activeSnapshotId` populated — barrier stays **closed**).
- Display critical non-dismissible recovery alert (ordinary coordinated writes blocked with `RestoreRecoveryRequiredError`).
- Offer **"Restore Pre-Restore Snapshot"** (requires `navigator.locks`, **the same old-tab precondition** — explicit confirmation that all other tabs/windows/PWA instances incl. older versions are closed, close/reload broadcast, best-effort active-client check blocking while any detectable client remains active — and exclusive Web Lock): validate retained snapshot (Phase 1), atomically set `RECOVERY_IN_PROGRESS` on `[snapshots, meta]`, replay through **the exact same 7-store single atomic Dexie transaction (Phase 2)**, run **independent Phase 3 verification**, then either atomically finalize (`POST_COMMIT_VERIFIED`, `restoreGeneration += 1`, barrier → `'IDLE'`) or transition both to `RECOVERY_FAILED` (barrier stays **closed**, snapshot preserved).

#### 6 Exact Crash-Boundary Analysis *(Rev 4 Correction 2)*
| # | Crash Boundary | Production DB (`smart-split-bills-db`) | `meta['restoreState']` & Snapshot | Coordinated Ordinary Writes | Startup Recovery Behavior |
|---|---|---|---|---|---|
| 1 | **Before barrier commit** *(capture, `CREATING`, read-back verify, or `READY`)* | Untouched (pre-restore) | `IDLE`; snapshot `CREATING` / `VALIDATION_FAILED` / unstarted `READY` | **Allowed** normally | Cleanup unstarted snapshot; no recovery needed. |
| 2 | **After barrier commit, before Phase 2 starts** | Untouched (pre-restore) | `PHASE2_PENDING`; snapshot `RESTORE_IN_PROGRESS` | **Blocked** (`RestoreRecoveryRequiredError`) | Mandatory recovery banner; offer pre-restore snapshot replay (requires Web Locks). |
| 3 | **During Phase 2** *(before `rw` commit resolves)* | Rolled back atomically by IndexedDB (pre-restore) | `PHASE2_PENDING`; snapshot `RESTORE_IN_PROGRESS` | **Blocked** (`RestoreRecoveryRequiredError`) | Mandatory recovery banner; replay snapshot through Phase 2 + Phase 3 + atomic finalization. |
| 4 | **After Phase 2 commit, before Phase 3 finishes** | **Contains new restored data (unverified)** | `PHASE2_PENDING` (or `RESTORE_FAILED`); `restoreGeneration` **NOT** incremented | **Blocked** (`RestoreRecoveryRequiredError`) — **closes Rev 3 crash window** | Mandatory recovery banner; ordinary writes blocked even after reload or `localStorage` wipe; offer snapshot replay. |
| 5 | **During final recovery DB `rw` transaction** (`[snapshots, meta]`) | Contains restored data (Phase 3 passed, finalization aborted) | Atomically rolled back to `PHASE2_PENDING` / `RECOVERY_IN_PROGRESS`; `restoreGeneration` unchanged | **Blocked** (`RestoreRecoveryRequiredError`) | Conservative safe startup: mandatory recovery banner; snapshot preserved; no silent auto-resume of writes. |
| 6 | **After final recovery DB `rw` commit, before reload / broadcast / `localStorage` mirror** | Restored & verified | `IDLE`; `restoreGeneration` **incremented**; snapshot `POST_COMMIT_VERIFIED` | **Stale tabs blocked** (`StaleTabSessionError`); **reloaded tabs allowed** | Any stale tab fails generation check on next write and reloads; fresh tabs run normally. |

#### IndexedDB Guarantees vs. Application-Level Safeguards
| Guaranteed by IndexedDB | Provided by Application Safeguards |
|---|---|
| Single-tx atomicity & rollback **before commit** (both production Phase 2 and recovery DB `[snapshots, meta]` txs) | Web Locks shared/exclusive coordination (**coordinated M6.3 tabs only**) |
| Primary-key & unique compound index enforcement | Fail-closed disabling of restore/recovery when `navigator.locks` is unavailable |
| Overlapping `rw` transaction serialization | Triple write guard inside lock: recovery DB/metadata valid (`RecoveryMetadataUnavailableError`), `restoreGeneration` match (`StaleTabSessionError`), + durable `activeRestoreStatus === 'IDLE'` barrier (`RestoreRecoveryRequiredError`) |
| Consistent point-in-time single `'r'` tx snapshot | Best-effort active-client detection, close/reload broadcast, & explicit all-instances-closed confirmation + `visibilitychange`/`focus`/`pageshow` detection |
| Durability once commit resolves (subject to OS/device) | SHA-256 corruption check, separate recovery DB snapshot (`OD-09`), & Phase 3 verification |

---

### 11. Proposed UX Flow (`#/backup`) & Future Test Coverage
UX states remain unchanged from Rev 2–4 **plus** Rev 5 additions: (a) **Environment Unsupported** (no `navigator.locks` — replacement restore & recovery replay disabled; export & ordinary use enabled), (b) **Non-Dismissible Recovery Banner** (`meta.activeRestoreStatus !== 'IDLE'`), (c) **Active Other-Client Block + Explicit All-Instances-Closed Confirmation** (before both replacement restore and recovery replay, clearly disclosing best-effort detection limit), and (d) **Recovery Metadata Unavailable Banner** (ordinary ledger writes paused with the safe recovery message above; no `localStorage` fallback; read-only viewing & export allowed). Future M6.3+ tests must cover all Rev 2–4 cases **plus**: rejecting ordinary mutations when recovery DB fails to open or when `meta['restoreState']` is missing/unreadable/invalid (verifying zero DB write and no `localStorage` fallback), blocking restore/recovery when a detectable client responds, close/reload broadcast emission, and explicit all-instances-closed confirmation gating.
