# Backup and Restore Requirements & Technical Design — Smart Split Bills

**M6.1 Status:** **Formally Approved & Closed (2026-12-24)**  
**M6.2 Status:** **Rev 3 — Final Technical Design Refinement (OPEN — Awaiting Final Owner Approval)**  
**M6.3 Status:** **NOT STARTED — BLOCKED** *(design approvals do not authorize implementation)*  
**Historical M0 Baseline Schema (frozen, unchanged):** [docs/schemas/backup-format-v1.schema.json](schemas/backup-format-v1.schema.json)

### Revision History
| Rev | Date | Summary |
|---|---|---|
| Rev 1 | 2026-12-25 | Initial M6.2 draft (`backupSchemaVersion: 2`, SHA-256 canonicalization, legacy v1 assessment, validation pipeline, atomic replacement, UX flow, test strategy, `M6.2-OD-01`–`08`). |
| Rev 2 | 2026-12-25 | Owner approvals `OD-05` (25 MB / 100k / 50k) & `OD-09` (Option A: pre-restore snapshot); dedicated recovery DB; 3-phase atomic transaction; revised `APP_VERSION` policy; strengthened cross-tab detection. |
| Rev 3 | 2026-12-25 | Final technical refinements: (1) cross-tab write safety reassessment with Web Locks shared/exclusive coordination, 18-path repository integration scope, and dual-source restore generation marker; (2) strict recovery snapshot consistency protocol & `READY` gate; (3) complete independent recovery snapshot envelope (excluding mutable lifecycle fields from SHA-256); (4) owner-approved `APP_VERSION = "0.0.0"` dev-version policy; (5) sharpened IndexedDB guarantee vs. app-safeguard boundaries. |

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

## Part II — M6.2 Detailed Technical Design (Rev 3) *(PROPOSED / NOT APPROVED / NOT IMPLEMENTED)*

> **Notice:** `OD-05` and `OD-09` are owner-approved **design decisions only**. Technical designs in Part II are **PROPOSED / NOT APPROVED / NOT IMPLEMENTED**. Zero application code, schema files, Web Locks, `BroadcastChannel`, snapshot logic, `APP_VERSION` wiring, or tests have been implemented.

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

### 7. Cross-Tab Write Safety Reassessment (`OD-08` — Rev 3)

> **Honest baseline finding:** Warning banners, `BroadcastChannel`, `localStorage` tokens, and `visibilitychange`/`focus`/`pageshow` listeners are **reactive/advisory**. They do **not** independently prevent a stale tab from writing outdated state after restore. Likewise, **IndexedDB transaction serialization alone does NOT prevent stale writes** — it prevents interleaving *inside* one transaction, but once restore commits, a stale tab's queued write runs in a new transaction and can silently corrupt post-restore state.

#### A. Web Locks API Coordination Design *(PROPOSED / NOT IMPLEMENTED)*
Use a single named lock **`'ssb-ledger-mutation'`**:
- **Ordinary application mutations:** Acquire **`mode: 'shared'`** so multiple normal operations remain concurrent (IndexedDB still serializes overlapping writes).
- **Restore & snapshot-recovery operations:** Acquire **`mode: 'exclusive'`** spanning **Phase 1 Step 12 (snapshot capture) → Phase 2 (atomic replace) → Phase 3 (post-commit verification + generation bump)**. *Never hold the lock while waiting on user confirmation / typing `REPLACE`.*
- **Concurrent restore attempts:** Request `{ mode: 'exclusive', ifAvailable: true }` — a second tab attempting restore fails immediately with *"Another tab is currently restoring a backup."*
- **Stale-tab write check *inside* the lock:** Immediately after acquiring the `'shared'` lock (and before opening the IndexedDB write transaction), verify the tab's `mountedRestoreGeneration` equals the latest authoritative restore generation. On mismatch → abort with a typed `StaleTabSessionError` (zero DB write) and prompt/force reload.

#### B. Repository Integration Scope (Verified Against `src/data/repositories/dexieRepositories.ts`)
A **complete** stale-write guarantee requires routing all **18 existing write paths** through a shared coordination wrapper (proposed `runCoordinatedMutation()` — **M6.3 implementation scope; NOT modified now**):
- `DexieTripRepository` (2): `create`, `update`
- `DexieFriendRepository` (6): `create`, `update`, `archive`, `restore`, `addToTrip`, `createAndAddToTrip`
- `DexieExpenseRepository` (5): `create`, `update`, `softDelete`, `restore`, `saveAtomic`
- `DexieSettlementRepository` (4): `create`, `softDelete`, `restore`, `save`
- `src/data/database/schema.ts` (1): `ensureSeedCategories` (called by `DexieDatabaseHealthRepository.getHealthSnapshot()`)
- Plus future `DexieBackupRepository` restore/recovery operations.

Without updating these ordinary write paths in M6.3, stale tabs cannot be strictly blocked from writing after a restore.

#### C. Dual Source of Truth for Restore Generation
- `localStorage` alone is **insufficient** as the sole generation marker because it can be cleared or unavailable independently of IndexedDB.
- **Recommended:** Store the **authoritative monotonic marker** (`{ restoreGeneration: number, lastRestoreId, lastCompletedAt }`) inside `smart-split-bills-recovery-db` store **`meta`** (key `'restoreState'`), keeping production Dexie **`v2`** untouched. Mirror the value to `localStorage` only as a fast synchronous cache.
- If `localStorage` is cleared or disagrees, the recovery DB `meta` record wins.

#### D. Unsupported Environments (No `navigator.locks`)
If Web Locks API is unavailable (older browsers/WebViews):
1. Pre-restore warning to close all other tabs.
2. Pre-mutation authoritative generation check (`meta` + `localStorage`) inside `runCoordinatedMutation()`.
3. IndexedDB 7-store `rw` transaction serialization.
4. Best-effort `BroadcastChannel('smart-split-bills-restore')` + `visibilitychange`/`focus`/`pageshow` checks.
- *Residual limitation:* Without Web Locks, a narrow millisecond race window remains if a second tab passes its generation check immediately before restore commits.

#### E. Race Condition Mitigation Summary
| Race Condition | How Addressed (Rev 3) |
|---|---|
| Stale tab writes right after restore | Exclusive→shared Web Lock ordering + authoritative `restoreGeneration` check inside lock → `StaleTabSessionError` before IndexedDB tx |
| Tab misses `BroadcastChannel` | Caught on next `visibilitychange`/`focus`/`pageshow` **and** before next write inside `runCoordinatedMutation()` |
| Tab wakes from suspension / `bfcache` | `pageshow` (`persisted`) & `visibilitychange` compare generation token immediately; writes rejected if stale |
| Concurrent restore attempts | Exclusive lock with `ifAvailable: true` rejects second restore before snapshot creation |

---

### 8. Recovery Snapshot Consistency & Separate Database (`OD-09` = Option A — **OWNER APPROVED**)

Dedicated separate recovery IndexedDB database: **`smart-split-bills-recovery-db`** (Dexie schema v1, independent of production `smart-split-bills-db` v2):
- Store `snapshots`: primary key `snapshotId`, indexed by `restoreId`, `status`, `createdAt`.
- Store `meta`: key `'restoreState'` holding authoritative `{ restoreGeneration, lastRestoreId, lastCompletedAt }`.

#### Consistent 7-Store Capture Protocol
1. *(Under exclusive Web Lock `'ssb-ledger-mutation'`)* Open **one read-only (`'r'`) Dexie transaction** covering all 7 production stores: `[trips, friends, tripFriends, categories, expenses, expenseParticipants, settlements]`.
2. Read all 7 stores inside that single `'r'` transaction (`toArray()`). IndexedDB guarantees a **consistent point-in-time read** across all 7 stores (no concurrent `rw` commit can split the snapshot across stores).
3. Close the production read transaction *before* CPU-intensive work: assemble snapshot payload, compute `recordCounts`, and compute canonical SHA-256 digest in memory.
4. Open a **separate `rw` transaction** on `smart-split-bills-recovery-db` and durably persist the snapshot with **`status: 'CREATING'`** (durable commit #1).
5. In a **separate `'r'` transaction** on `smart-split-bills-recovery-db`, read back the stored snapshot and verify: all 7 stores present, all 7 declared `recordCounts` match actual array lengths, and recomputed SHA-256 matches `integrity.sha256`.
6. **ONLY after steps 1–5 succeed AND step 4 durably committed:** transition `status` → **`'READY'`** inside a recovery DB `rw` transaction (durable commit #2) and verify commit resolves.

#### Failure, Quota Exhaustion & Interruption Handling
- *Capture error (1–2):* Cancel restore; no `READY` record created; production DB untouched.
- *`QuotaExceededError` (4):* Recovery tx aborts automatically; attempt best-effort cleanup of any partial `CREATING` record; cancel restore with explicit storage-space message; production DB untouched.
- *Validation failure (5):* Mark `VALIDATION_FAILED` (or delete unverified `CREATING` row); never mark `READY`; cancel restore; production DB untouched.
- *Crash/close before `READY`:* Startup scan detects `CREATING` / `VALIDATION_FAILED` — never offered for recovery (Phase 2 never began); safe to remove cleanly.

---

### 9. Recovery Snapshot Envelope *(PROPOSED / NOT APPROVED / NOT IMPLEMENTED)*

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
- **Lifecycle transitions:**
  - `CREATING` → `READY` *(only after durable commit + read-back count & SHA-256 verify)*
  - `CREATING` → `VALIDATION_FAILED` *(safe to clean; Phase 2 never started)*
  - `READY` → `RESTORE_IN_PROGRESS` *(immediately before Phase 2)*
  - `RESTORE_IN_PROGRESS` → `POST_COMMIT_VERIFIED` *(only after Phase 3 verification passes)*
  - `RESTORE_IN_PROGRESS` → `RESTORE_FAILED` *(on Phase 2 abort or Phase 3 failure)*
- **Abandoned snapshot detection:** On startup, scan `snapshots` for `RESTORE_IN_PROGRESS` or `RESTORE_FAILED` and present a non-destructive recovery banner showing timestamp and counts.
- **Retention & cleanup:** Never delete the only known-good snapshot until Phase 3 succeeds. Keep `POST_COMMIT_VERIFIED` snapshot temporarily through reload until user dismisses or next snapshot/manual export replaces it (exact retention grace period finalized in M6.3).
- **Three distinct recovery layers:** (1) Automatic IndexedDB pre-commit rollback, (2) Temporary local pre-restore snapshot (`OD-09`), (3) Manual external backup file (sole protection against device loss, origin wipe, or quota failure preventing snapshot creation).

---

### 10. Final 3-Phase Atomic Restore Sequence

#### Phase 1 — Pre-Transaction *(Zero Production DB Mutation)*
1. Read backup file metadata; check `file.size <= 25 MB` (`OD-05`).
2. Parse JSON cleanly.
3. Validate `formatId === "smart-split-bills-backup"` and `backupSchemaVersion === 2` (reject `v1`, `OD-02`).
4. Validate Draft 2020-12 schema strictly (`additionalProperties: false`, `OD-04`).
5. Validate all 7 stores (fields, types, lengths, Gregorian dates, UTC timestamps, currency code/exponent).
6. Validate duplicate IDs, composite uniqueness (`(tripId, friendId)`, `(expenseId, friendId)`), and referential integrity (archived friends permitted for historical records).
7. Validate financial invariants (`ASSUMP-001`–`004`, `calculateTripBalances` zero-sum).
8. Validate declared `recordCounts` vs. actual array lengths and independent `OD-05` caps (`≤ 100k` total, `≤ 50k` per store).
9. Verify canonical SHA-256 checksum (`OD-01`).
10. Build immutable in-memory `ValidatedRestorePlan`.
11. Show impact summary + close-other-tabs warning + **"Export Current Data First"** shortcut; require explicit typed **`REPLACE`** confirmation (`OD-06`).
12. Acquire exclusive Web Lock `'ssb-ledger-mutation'` (`ifAvailable: true`), capture consistent 7-store snapshot (`'r'` tx), durably commit (`CREATING`), read-back validate count + SHA-256, transition → `READY` → `RESTORE_IN_PROGRESS`.

#### Phase 2 — Single Atomic Transaction (`smart-split-bills-db`)
One Dexie `readwrite` transaction covering all 7 stores `[trips, friends, tripFriends, categories, expenses, expenseParticipants, settlements]`:
1. Clear child-to-parent (`expenseParticipants`, `settlements`, `expenses`, `tripFriends`, `friends`, `trips`, `categories`).
2. `bulkAdd` parent-to-child (`categories`, `trips`, `friends`, `tripFriends`, `expenses`, `expenseParticipants`, `settlements`) — enforces PKs and unique compound indexes `&[tripId+friendId]`, `&[expenseId+friendId]`.
3. Verify `.count()` of all 7 stores inside the **same** transaction equals `plan.recordCounts`.
4. Run fast lightweight in-tx sanity checks only (no hashing, JSON serialization, or network calls inside tx).
5. Abort (throw) on any error.
6. Commit only when every mandatory in-tx check passes.

#### Phase 3 — Independent Post-Commit Verification & Recovery
1. Re-read all 7 stores from `smart-split-bills-db`.
2. Verify all 7 counts match `plan.recordCounts`.
3. Run independent `calculateTripBalances` checks per trip (`allPassed === true`, `netBalanceSumMinor === 0`).
4. Verify overall store consistency.
5. **Only after Phase 3 passes:** increment `restoreGeneration` in recovery DB `meta` (mirror to `localStorage`), mark snapshot `POST_COMMIT_VERIFIED`, release exclusive Web Lock, post best-effort `BroadcastChannel` reload notice, and execute `window.location.reload()` (`OD-07`).

**If Phase 3 fails (NO post-commit auto-rollback!):**
- Preserve snapshot, transition → `RESTORE_FAILED`, display critical recovery alert.
- Offer **"Restore Pre-Restore Snapshot"**: validates retained snapshot (Phase 1), replays it through **the exact same 7-store single atomic Dexie transaction (Phase 2)**, and runs **independent Phase 3 verification**.

#### IndexedDB Guarantees vs. Application-Level Safeguards
| Guaranteed by IndexedDB | Provided by Application Safeguards |
|---|---|
| Single-tx atomicity & rollback **before commit** | Web Locks shared/exclusive cross-tab coordination |
| Primary-key & unique compound index enforcement | Authoritative `restoreGeneration` check (blocks stale tabs) |
| Overlapping `rw` transaction serialization | `BroadcastChannel` + `visibilitychange`/`focus`/`pageshow` detection |
| Consistent point-in-time single `'r'` tx snapshot | SHA-256 checksum (corruption detection only) |
| Durability once commit resolves (subject to OS/device) | Separate recovery DB snapshot (`OD-09`) & Phase 3 verification |

---

### 11. Proposed UX Flow (`#/backup`) & Future Test Coverage
UX states remain unchanged from Rev 2 (default/export → file select → validate → error display → preview + other-tabs warning + export-first shortcut → typed `REPLACE` confirmation → locked snapshot/replace/verify progress → success reload → differentiated failure/snapshot-recovery states). Future M6.3+ tests must cover all Rev 2 cases **plus**: `runCoordinatedMutation` stale-tab rejection, `BroadcastChannel` missed-message fallback via `visibilitychange`/`pageshow`, concurrent restore rejection via Web Lock, `localStorage`-cleared fallback to recovery DB `meta`, and snapshot SHA-256 stability across `CREATING → READY → RESTORE_IN_PROGRESS → POST_COMMIT_VERIFIED` transitions.
