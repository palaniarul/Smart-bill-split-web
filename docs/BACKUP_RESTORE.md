# Backup and Restore Requirements & Technical Design — Smart Split Bills

**M6.1 Status:** **Formally Approved & Closed (2026-12-24)**  
**M6.2 Status:** **Revised Design (Rev 2) — Awaiting Final Owner Review & Approval** *(M6.3 NOT STARTED — BLOCKED until explicit owner approval)*  
**Historical M0 Baseline Schema (frozen, unchanged):** [docs/schemas/backup-format-v1.schema.json](schemas/backup-format-v1.schema.json)

### Revision History
| Rev | Date | Summary |
|---|---|---|
| Rev 1 | 2026-12-25 | Initial M6.2 Detailed Technical Design draft (`backupSchemaVersion: 2`, SHA-256 canonicalization, legacy v1 assessment, validation pipeline, atomic replacement, UX flow, compatibility, test strategy, `M6.2-OD-01`–`08`). |
| Rev 2 | 2026-12-25 | Owner review corrections: recorded approved **`OD-05`** (25 MB / 100k total / 50k per store) and **`OD-09`** (Option A: automatic pre-restore recovery snapshot); added dedicated recovery DB architecture & lifecycle (Correction A); strengthened 3-phase atomic restore transaction & post-commit recovery (Correction B); replaced arbitrary `0.6.0` bump with build-time `APP_VERSION` release policy (Correction C); strengthened cross-tab safety with visibility/focus stale-state detection & restore generation token evaluation (Correction D). |

---

## Part I — Owner-Approved M6.1 Requirements (LOCKED)

### 1. Project Context & Architectural Constraints
- **Stack:** React 19 + TypeScript + Vite 8, Dexie + IndexedDB, Bun package manager, Web-first with future Capacitor Android packaging (`androidScheme: 'https'`).
- **Baseline:** M3–M5 formally closed. Production Dexie database schema is **`v2`** (`CURRENT_SCHEMA_VERSION = 2`).
- **Locked Constraints:**
  1. Production Dexie schema remains **`v2`** unless a separately justified migration is explicitly approved.
  2. Backup schema version is **independent** of the Dexie database schema version.
  3. **Full replacement restore only** in M6 MVP (no merge, partial restore, selective restore, or automatic duplicate resolution).
  4. **No implementation** until revised M6.2 technical design is formally approved.
  5. **No changes** to M3–M5 financial calculation rules or logic.
  6. **Offline-only** — zero external transmission of backup data.

### 2. Approved Backup Scope (All 7 Dexie v2 Stores)
`trips`, `friends` (including archived), `tripFriends`, `categories`, `expenses` (including soft-deleted), `expenseParticipants`, and `settlements` (including soft-deleted). Preserve original IDs, relationships, timestamps, currency settings, split methods, individual shares, archived states, and historical records without recalculation or identity merging.

### 3. Approved Restore Workflow & Safety
Select file → parse & validate completely → build normalized plan → display impact & require explicit confirmation (`REPLACE`) → create & validate temporary local pre-restore recovery snapshot (`OD-09`) → replace all persisted business data atomically (`all records or none`) → verify restored data post-commit → refresh application (`window.location.reload()`). Reject malformed/tampered/unsupported backups before touching the database.

### 4. Explicitly Out of Scope (M6 MVP)
Cloud backup/sync, automatic scheduled backups, multi-device sync, merge restoration, selective/single-trip restoration, friend accounts/login, and automatic Google Drive uploads.

---

## Part II — M6.2 Detailed Technical Design (Rev 2) *(PROPOSED / NOT APPROVED / NOT IMPLEMENTED)*

> **Notice:** Part II contains owner-approved design choices (`OD-05`, `OD-09`) alongside proposed technical specifications awaiting final M6.2 sign-off. **No application code, schema files, recovery snapshot code, checksum code, `APP_VERSION` constant, `BroadcastChannel`, or tests have been implemented.**

### 5. Legacy Schema Assessment (`docs/schemas/backup-format-v1.schema.json`)

The frozen M0 schema **is NOT compatible** with approved M6.1 requirements or current Dexie v2:

| Area | Frozen `backup-format-v1.schema.json` (M0) | Current Dexie v2 / M6.1 Requirement | Impact |
|---|---|---|---|
| Stores | 6 stores — **missing `tripFriends`** | **7 stores** (`tripFriends` is authoritative) | Incompatible |
| `scope` | `ALL_DATA` \| `SINGLE_TRIP` | Full application backup only | Incompatible |
| `Trip` fields | Missing `description` & `currencyExponent`; requires non-null `startDate` | `description: string \| null`, `currencyExponent: 0\|2\|3\|4`, `startDate: LocalDate \| null` | Incompatible |
| `Friend` fields | Requires non-null `tripId` | Global identities; `tripId?: EntityId \| null` legacy optional only | Incompatible |
| Length limits | `expense.notes` 1000, `settlement.reference` 100, `settlement.notes` 1000 | Domain constants: `500`, `80`, `500`, `Trip.description: 500` | Drift |
| Validation metadata | Missing `recordCounts` and `integrity` | Both explicitly required by M6.1 | Missing |

**Policy (`OD-02`):** Keep `docs/schemas/backup-format-v1.schema.json` permanently frozen as a historical M0 artifact. Introduce a new Draft 2020-12 schema artifact only in M6.3 after final approval. Explicitly reject legacy `schemaVersion: 1` files with a clear message — **never silently migrate**.

---

### 6. Proposed Backup JSON Structure *(PROPOSED / NOT APPROVED / NOT IMPLEMENTED)*

- **Format Identifier:** `"smart-split-bills-backup"`
- **Backup Schema Version:** `2` *(independent integer from Dexie schema version and `APP_VERSION`)*
- **JSON Schema Dialect:** Draft 2020-12 (`https://json-schema.org/draft/2020-12/schema`)
- **Suggested Filename:** `smart-split-bills-backup-YYYY-MM-DD.json` *(local calendar date)*

#### Top-Level Envelope (`additionalProperties: false`)

| Field | Type | Notes |
|---|---|---|
| `formatId` | `"smart-split-bills-backup"` | Required format identifier constant |
| `backupSchemaVersion` | `integer` (`2`) | Required independent backup schema version |
| `appVersion` | `string` (1–40 chars) | Build-time `APP_VERSION` representing actual release (Section 10; **no arbitrary version bump**) |
| `exportedAt` | `IsoUtcTimestamp` | `YYYY-MM-DDTHH:mm:ss(.sss)?Z` (UTC) |
| `sourcePlatform` | `"WEB" \| "ANDROID" \| "UNKNOWN"` | Informational metadata only |
| `recordCounts` | `RecordCounts` | Exact counts for all 7 stores |
| `data` | `BackupDataV2` | All 7 store arrays preserving exact Dexie v2 field names |
| `integrity` | `IntegrityMetadata` | `{ algorithm, canonicalization, sha256 }` (excluded from digest input) |

#### Seven Store Field Definitions (Verified Against `src/domain/entities/types.ts` & `src/data/database/schema.ts`)
1. `categories[]`: `id`, `name` (1–50), `iconKey` (1–50), `sortOrder` (int ≥ 0), `isDefault` (boolean).
2. `trips[]`: `id`, `name` (1–120), `description` (≤ 500 \| `null`), `currencyCode` (`^[A-Z]{3}$`), `currencyExponent` (`0\|2\|3\|4`), `startDate` (`LocalDate \| null`), `endDate` (`LocalDate \| null`), `createdAt`, `updatedAt`, `archivedAt` (`IsoUtcTimestamp \| null`).
3. `friends[]`: `id`, optional `tripId` (`EntityId \| null`, legacy v1 only), `displayName` (1–80), `paymentHandle` (≤ 120 \| `null`), `createdAt`, `updatedAt`, `archivedAt` (`IsoUtcTimestamp \| null`).
4. `tripFriends[]`: `id`, `tripId`, `friendId`, `createdAt`, `updatedAt`, `archivedAt` (`IsoUtcTimestamp \| null`). Unique `(tripId, friendId)`.
5. `expenses[]`: `id`, `tripId`, `description` (1–160), `totalAmountMinor` (`1..99_999_999_999`), `currencyCode`, `payerFriendId`, `expenseDate` (`LocalDate`), `splitMethod` (`"EQUAL"\|"CUSTOM"`), `categoryId` (`EntityId \| null`), `notes` (≤ 500 \| `null`), `createdAt`, `updatedAt`, `deletedAt` (`IsoUtcTimestamp \| null`).
6. `expenseParticipants[]`: `id`, `expenseId`, `friendId`, `shareAmountMinor` (`1..99_999_999_999`). Unique `(expenseId, friendId)`.
7. `settlements[]`: `id`, `tripId`, `fromFriendId`, `toFriendId`, `amountMinor` (`1..99_999_999_999`), `currencyCode`, `settlementDate` (`LocalDate`), `paymentMethod` (`"UPI"\|"CASH"\|"BANK_TRANSFER"\|"CARD"\|"OTHER"\|null`), `reference` (≤ 80 \| `null`), `notes` (≤ 500 \| `null`), `status` (`"RECORDED"`), `createdAt`, `updatedAt`, `deletedAt` (`IsoUtcTimestamp \| null`).

**Nullability & Unknown Fields (`OD-04`):** All entity fields required except legacy optional `Friend.tripId`. Nullable fields serialize explicitly as `null`. Reject unknown additional fields (`additionalProperties: false`) at all levels.

#### Approved Size & Record-Count Limits (`OD-05` — **OWNER APPROVED**)
- **Maximum backup file size:** **25 MB** (`26,214,400` bytes) — checked in **Phase 1, Step 2** *before* calling `file.text()` / `JSON.parse()`.
- **Maximum total records:** **100,000** across all 7 stores combined — checked in **Phase 1, Step 8** against both declared `recordCounts` and actual array lengths.
- **Maximum records in an individual store:** **50,000** — enforced both by Draft 2020-12 `maxItems` / `recordCounts` maximum (**Step 4**) and array length check (**Step 8**).
- **Independence rule:** File-size limit and record-count limits are **strictly independent** (e.g., a 10 MB file with 120,000 tiny rows fails the total-record limit; a 28 MB file with 500 note-heavy rows fails the file-size limit).
- **Memory overhead:** Parsing + canonicalization + cloning a 25 MB JSON file temporarily uses ~3–5× RAM (~75–125 MB); these caps protect mobile WebViews from out-of-memory crashes.
- **Failure presentation:** Clear, plain-language error showing the limit exceeded and the detected value (e.g., *"Backup file is 31.4 MB, exceeding the 25 MB limit."* or *"Backup contains 112,400 total records, exceeding the 100,000 record limit."*). Database remains untouched.

#### Proposed JSON Schema Outline *(PROPOSED / NOT APPROVED / NOT IMPLEMENTED)*
```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "PROPOSED — Smart Split Bills Backup Format v2 (NOT APPROVED / NOT IMPLEMENTED)",
  "type": "object",
  "additionalProperties": false,
  "required": ["formatId", "backupSchemaVersion", "appVersion", "exportedAt", "sourcePlatform", "recordCounts", "data", "integrity"],
  "properties": {
    "formatId": { "const": "smart-split-bills-backup" },
    "backupSchemaVersion": { "type": "integer", "const": 2 },
    "appVersion": { "type": "string", "minLength": 1, "maxLength": 40 },
    "exportedAt": { "$ref": "#/$defs/isoUtcTimestamp" },
    "sourcePlatform": { "enum": ["ANDROID", "WEB", "UNKNOWN"] },
    "recordCounts": {
      "type": "object",
      "additionalProperties": false,
      "required": ["categories", "trips", "friends", "tripFriends", "expenses", "expenseParticipants", "settlements"],
      "properties": {
        "categories": { "type": "integer", "minimum": 0, "maximum": 50000 },
        "trips": { "type": "integer", "minimum": 0, "maximum": 50000 },
        "friends": { "type": "integer", "minimum": 0, "maximum": 50000 },
        "tripFriends": { "type": "integer", "minimum": 0, "maximum": 50000 },
        "expenses": { "type": "integer", "minimum": 0, "maximum": 50000 },
        "expenseParticipants": { "type": "integer", "minimum": 0, "maximum": 50000 },
        "settlements": { "type": "integer", "minimum": 0, "maximum": 50000 }
      }
    },
    "data": {
      "type": "object",
      "additionalProperties": false,
      "required": ["categories", "trips", "friends", "tripFriends", "expenses", "expenseParticipants", "settlements"],
      "properties": {
        "categories": { "type": "array", "maxItems": 50000, "items": { "$ref": "#/$defs/category" } },
        "trips": { "type": "array", "maxItems": 50000, "items": { "$ref": "#/$defs/trip" } },
        "friends": { "type": "array", "maxItems": 50000, "items": { "$ref": "#/$defs/friend" } },
        "tripFriends": { "type": "array", "maxItems": 50000, "items": { "$ref": "#/$defs/tripFriend" } },
        "expenses": { "type": "array", "maxItems": 50000, "items": { "$ref": "#/$defs/expense" } },
        "expenseParticipants": { "type": "array", "maxItems": 50000, "items": { "$ref": "#/$defs/expenseParticipant" } },
        "settlements": { "type": "array", "maxItems": 50000, "items": { "$ref": "#/$defs/settlement" } }
      }
    },
    "integrity": {
      "type": "object",
      "additionalProperties": false,
      "required": ["algorithm", "canonicalization", "sha256"],
      "properties": {
        "algorithm": { "const": "SHA-256" },
        "canonicalization": { "const": "sorted-keys-utf8-no-ws-v1" },
        "sha256": { "type": "string", "pattern": "^[a-f0-9]{64}$" }
      }
    }
  }
}
```
*(No production `.schema.json` file is created in M6.2.)*

---

### 7. SHA-256 Integrity Verification *(Corruption Detection Only)*

- **Algorithm:** **SHA-256** via Web Crypto API (`crypto.subtle.digest('SHA-256', utf8Bytes)`), lowercase 64-char hex, zero new dependencies.
- **Canonicalization (`sorted-keys-utf8-no-ws-v1`):**
  1. Omit top-level `integrity` property.
  2. Sort all object keys recursively by UTF-16 code-unit ascending (`a < b ? -1 : a > b ? 1 : 0`).
  3. Preserve array order verbatim during verification (export sorts each store by `id` ascending for reproducibility).
  4. Compact JSON (no whitespace); reject `NaN`, `Infinity`, and `undefined` object values; encode as UTF-8.
- **Missing/malformed/mismatched checksum (`OD-01`):** **Hard reject** before any DB mutation.
- **Distinction:** Detects accidental corruption, truncation, or casual edits. **Does NOT prove authenticity or origin** (unkeyed checksum can be recomputed by anyone editing the file).
- **Secure context:** Supported on HTTPS, `localhost`, and Capacitor Android WebView (`androidScheme: 'https'`).

---

### 8. Pre-Restore Recovery Snapshot Architecture (`OD-09` = Option A — **OWNER APPROVED**)

#### A. Snapshot Contents
Complete copy of **all 7 production Dexie v2 stores** (`trips`, `friends` incl. archived, `tripFriends`, `categories`, `expenses` incl. soft-deleted, `expenseParticipants`, `settlements` incl. soft-deleted), preserving exact IDs, relationships, timestamps, shares, currency settings, and archived/deleted states — serialized as a validated `backupSchemaVersion: 2` payload with SHA-256 integrity metadata.

#### B. Storage Evaluation & Recommendation

| Storage Option | Evaluation | Verdict |
|---|---|---|
| In-memory JS object only | Lost on tab crash, reload, or OS kill during post-commit failure. | **Insufficient alone** |
| `localStorage` | Synchronous; ~5 MB typical cap — cannot hold backups up to the approved 25 MB limit. | **Rejected** |
| **Separate dedicated recovery IndexedDB DB** *(e.g. `smart-split-bills-recovery-db`, 1 store `snapshots`)* | Keeps production Dexie schema **strictly `v2`** (zero migration!); supports 25 MB+ subject to origin quota; survives reload/crash; isolated from production 7-store `.clear()`; works offline on Web & Capacitor WebView. | **Recommended** |
| Origin Private File System (OPFS) | Strong for huge binaries, but uneven support on older Android WebViews and adds unnecessary complexity. | Deferred |

**Honest limitations of the dedicated recovery DB:**
- Shares the **same origin storage quota** as `smart-split-bills-db` (temporarily needs space for **both** the current DB and the snapshot + replacement write). Before snapshot creation, advise checking `navigator.storage.estimate()` where supported.
- If the user clears site data, uninstalls the app, or loses the device, **both** DBs are wiped.
- Snapshot write itself can fail with `QuotaExceededError` — handled cleanly by cancelling restore before modifying production data.

#### C. Creation Sequence
Executed in **Phase 1, Step 12** (only *after* backup passes full validation, normalized in-memory restore plan is built, and user types `REPLACE`):
1. Read all 7 stores from `smart-split-bills-db` inside a single read-only (`r`) transaction for a consistent point-in-time capture.
2. Serialize into canonical envelope with record counts and SHA-256 digest.
3. Write to `smart-split-bills-recovery-db` with metadata `{ restoreId, createdAt, status: 'CREATING', recordCounts, sha256 }`.
4. Read back the saved snapshot, verify declared counts and SHA-256 integrity.
5. Update snapshot status to `'READY'`.
6. **If creation or validation fails:** delete incomplete `'CREATING'` entry if possible, **cancel restoration**, leave `smart-split-bills-db` completely untouched, display a clear error, and allow retry or cancel.

#### D. Retention, Interruption Detection & Cleanup Policy
- **Never delete the only known-good recovery snapshot** before Phase 3 post-commit verification completes.
- **State transitions:** `CREATING` → `READY` → `RESTORE_IN_PROGRESS` (set immediately before Phase 2) → either `POST_COMMIT_VERIFIED` (Phase 3 passes) or `RESTORE_FAILED` (Phase 2 abort or Phase 3 failure).
- **After successful restore (`POST_COMMIT_VERIFIED`):** Keep snapshot intact through the post-restore page reload so it remains available as a short-term safety net; eligible for cleanup only **after** verification succeeds and the user dismisses the recovery notice (or upon creating the next snapshot/manual export — exact grace period deferred to M6.3).
- **If restore fails (`RESTORE_FAILED`):** Retain snapshot indefinitely until user explicitly recovers or cancels; offer one-click **"Restore Pre-Restore Snapshot"**.
- **If app closes/crashes mid-restore:** On next startup, detect any snapshot stuck in `RESTORE_IN_PROGRESS` or `RESTORE_FAILED` and present a non-destructive recovery banner showing snapshot timestamp and counts.
- *(Note: An unverified `CREATING` record left by a crash before Phase 2 began is safe to flag/clean because Phase 2 never started.)*

#### E. Clear Distinction Between Three Recovery Layers
1. **Automatic IndexedDB transaction rollback:** Protects strictly against **pre-commit** failures inside Phase 2 (zero extra storage needed).
2. **Temporary local pre-restore snapshot (`OD-09`):** Protects against **post-commit** verification failures, accidental bad-timing restores, or interrupted recovery sessions within the same browser origin.
3. **Manual recovery from exported backup file:** The **only** protection against device loss, full browser storage wipe, `QuotaExceededError` preventing snapshot creation, or switching between Web and Android.

---

### 9. Strengthened 3-Phase Atomic Restore Transaction

#### Phase 1 — Pre-Transaction *(Zero Production DB Mutation)*
1. Read selected backup file metadata.
2. Validate file size (`≤ 25 MB`, `OD-05`) and parse JSON.
3. Validate `formatId === "smart-split-bills-backup"` and `backupSchemaVersion === 2` (explicitly reject `v1`, `OD-02`).
4. Validate JSON Schema (Draft 2020-12 strict; reject unknown fields, `OD-04`).
5. Validate all 7 stores (required fields, types, lengths, Gregorian dates, UTC timestamps, currency code/exponent).
6. Validate duplicate IDs, composite uniqueness (`(tripId, friendId)`, `(expenseId, friendId)`), and referential integrity across all 7 stores (archived friends permitted for historical records).
7. Validate financial invariants: exact positive minor units (`1..99_999_999_999`), deterministic `EQUAL` splits (`ASSUMP-001`), positive exact-sum `CUSTOM` splits (`ASSUMP-002`), settlement status `'RECORDED'` (`ASSUMP-003`), and active zero-sum balances (`calculateTripBalances`).
8. Validate declared `recordCounts` against actual array lengths AND independent limits (`≤ 100,000` total, `≤ 50,000` per store, `OD-05`).
9. Verify canonical SHA-256 checksum (`OD-01`).
10. Build normalized, immutable in-memory `ValidatedRestorePlan`.
11. Display impact summary & cross-tab warning; require explicit typed **`REPLACE`** confirmation (`OD-06`).
12. Create and validate the temporary pre-restore recovery snapshot (`OD-09`) and mark it `READY` → `RESTORE_IN_PROGRESS`.

*(Note: All slow CPU work — JSON parsing, schema checks, SHA-256, full balance simulation — happens strictly OUTSIDE the production IndexedDB transaction.)*

#### Phase 2 — Single Atomic Transaction (`smart-split-bills-db`)
Scope: One Dexie `readwrite` transaction covering **all 7 stores**: `[trips, friends, tripFriends, categories, expenses, expenseParticipants, settlements]`.
1. Clear all 7 stores (child-to-parent: `expenseParticipants`, `settlements`, `expenses`, `tripFriends`, `friends`, `trips`, `categories`).
2. Insert all records in dependency-safe parent-to-child order via **`bulkAdd`** (strictly rejects duplicate PKs and unique compound index violations `&[tripId+friendId]`, `&[expenseId+friendId]`): `categories`, `trips`, `friends`, `tripFriends`, `expenses`, `expenseParticipants`, `settlements`.
3. Verify `.count()` of all 7 stores inside the **same transaction** equals `plan.recordCounts`.
4. Run fast, lightweight in-transaction sanity checks where practical (e.g., spot-check critical PK presence / no unexpected extras) — **without** performing slow SHA-256, JSON serialization, or network calls inside the tx.
5. Abort (throw) on **any** error — IndexedDB rolls back all 7 stores atomically.
6. Commit **only** after every mandatory in-tx check passes.

#### Phase 3 — Post-Commit Verification & Recovery
1. Re-read restored records from `smart-split-bills-db`.
2. Verify all 7 record counts match `plan.recordCounts`.
3. Run independent `calculateTripBalances` financial checks per trip (`invariants.allPassed === true`, `netBalanceSumMinor === 0`).
4. Verify overall store consistency.
5. **Only after verification passes:** mark snapshot `POST_COMMIT_VERIFIED`, emit best-effort cross-tab reload notification (`OD-08`), record restore generation token, and execute full page reload (`window.location.reload()`, `OD-07`).

**Post-Commit Failure Recovery:** A committed IndexedDB transaction **cannot** automatically roll back. If Phase 3 fails:
1. Mark snapshot `RESTORE_FAILED`.
2. Display a critical recovery screen offering **"Restore Pre-Restore Snapshot"** (plus warning to keep the original backup file).
3. Recovery validates the retained pre-restore snapshot (Phase 1) and replays it through **the exact same 7-store single atomic Dexie transaction (Phase 2)** and **Phase 3** verification.

**Honest IndexedDB Guarantee Matrix:**
- *Transaction rollback:* Atomic before commit only.
- *Browser interruption / tab close / device shutdown:* Before commit → rolled back; after commit → new data persisted; recovery DB detects incomplete `RESTORE_IN_PROGRESS` on next open.
- *Concurrent operations (same tab):* Serialized by `rw` transaction + UI lock.
- *Storage quota failure (`QuotaExceededError`):* Before commit → transaction aborts cleanly, pre-restore data intact; during snapshot creation → restore cancelled before Phase 2.
- *Cross-tab operations:* IndexedDB serializes overlapping `rw` transactions so writes never interleave mid-tx; **however**, stale in-memory React state in other tabs is *not* prevented by IndexedDB alone (see Section 11).

---

### 10. Application Version Policy (`OD-03` — Revised)

- **Current arrangement (verified):** `package.json` has `"version": "0.0.0"`. `vite.config.ts` does not define a build-time version global, and no `APP_VERSION` constant exists in `src/`.
- **Revised Policy:** The previous proposal to arbitrarily bump `package.json` to `"0.6.0"` is **rejected by owner review**.
  1. Exported backups must populate `appVersion` from a single reliable **build-time `APP_VERSION` source** reflecting the **actual application release version** (recommended implementation in M6.3: Vite `define` reading `package.json`'s `version`).
  2. `backupSchemaVersion` (`2`) remains strictly independent of `APP_VERSION`.
  3. Production Dexie schema version (`2`) remains strictly independent of both.
  4. Do **not** invent or arbitrarily assign a release version merely for backup metadata.
  5. **Action before M6.3:** Confirm the real release versioning policy (e.g., keep `"0.0.0"` verbatim while pre-release vs. owner-approved milestone release tag). **No changes** to `package.json` or `APP_VERSION` are made in M6.2.

---

### 11. Cross-Tab Safety Design (`OD-08` — Strengthened)

Proportionate to an offline-first single-manager application:
1. **Pre-restore user warning:** Explicitly warn the manager before `REPLACE` confirmation to **close all other Smart Split Bills tabs**.
2. **Best-effort `BroadcastChannel` notification:** Post `{ type: 'BACKUP_RESTORED', restoreId, completedAt }` on `BroadcastChannel('smart-split-bills-restore')` after Phase 3 succeeds, instructing other tabs to invalidate state and reload.
   - *Limitation:* Do **not** assume every tab receives the message — suspended, backgrounded, bfcache-restored, or closed tabs may miss it, and older WebViews may differ.
3. **Stale-state detection on tab activation:** Store a tiny non-financial **restore generation token** (`{ restoreId, completedAt }`, < 100 bytes) in `localStorage` after Phase 3 completes. Each tab captures the token on mount and re-checks it on `visibilitychange`, `focus`, and `pageshow` (and optionally before write actions). If the token changed, the tab immediately shows a blocking reload prompt (or auto-reloads) before permitting any further writes.
4. **Optional lightweight coordination:** Evaluate **Web Locks API** (`navigator.locks.request('ssb-db-restore', ...)`) in M6.3 as an optional hint to prevent simultaneous restores from two tabs — falling back gracefully if unavailable (IndexedDB `rw` locking remains the primary write-atomicity guarantee).
5. *(No `BroadcastChannel`, locks, or listeners implemented in M6.2.)*

---

### 12. Proposed UX Flow (`#/backup` Route — Stubbed in `src/app/routes.ts`)

1. **Default / Export:** 7-store summary + **"Download Backup JSON"** (`smart-split-bills-backup-YYYY-MM-DD.json`) + financial-data & separate-storage reminder.
2. **Backup selection:** File picker (`accept="application/json,.json"`) — zero mutation on selection.
3. **Validation progress:** Indeterminate indicator; inputs disabled.
4. **Invalid backup / error display:** Actionable errors naming the failing step (size limit, record-count limit, JSON syntax, legacy v1 / unsupported version, SHA-256 mismatch, duplicate ID, broken reference, financial invariant). DB untouched.
5. **Replacement summary (preview):** Backup metadata + verified corruption-check badge (*"Integrity verified — not signed"*) + side-by-side **Current vs. Backup** table for all 7 stores (active vs. archived friends; active vs. soft-deleted expenses/settlements) + trip list + **"Export Current Data First"** shortcut + **other-tabs warning**.
6. **Destructive confirmation:** Must type **`REPLACE`** (`OD-06`) before enabling **"Replace All Local Data & Restore"**.
7. **Snapshot creation & restore progress:** Locked overlay (`isRestoring` guard prevents double submit; `beforeunload` warning while active), showing step progress (*Creating recovery snapshot → Replacing data → Verifying restored data*).
8. **Success state:** Summary of verified counts + full page reload (`window.location.reload()`, `OD-07`).
9. **Failure state:** Distinguishes pre-commit rollback (*"Previous data untouched"*), snapshot creation failure (*"Restore cancelled before modifying data"*), and post-commit failure (*"Offer one-click Restore Pre-Restore Snapshot"*).

---

### 13. Compatibility & Future M6.3+ Testing Strategy

- **Web & Capacitor Android (`androidScheme: 'https'`):** Pure offline client-side APIs (`File.text()`, `crypto.subtle`, `Blob`, Dexie/IndexedDB). Android export/import adapter (`@capacitor/filesystem` / Share Sheet) deferred beyond Web M6.3.
- **Future test coverage (do not write in M6.2):** Full 7-store round-trip; archived & soft-deleted preservation; malformed/oversized (> 25 MB) files; independent record-count caps (> 100k total / > 50k store); unsupported versions (`v1`, `v3`); missing/unknown fields; duplicate IDs & composite keys; broken references; invalid financial records; count mismatches; SHA-256 corruption; **pre-restore snapshot creation, validation failure cancellation, post-commit snapshot recovery, and abandoned-snapshot startup detection**; Phase 2 mid-transaction rollback; `QuotaExceededError` handling; concurrent same-tab writes; and cross-tab `BroadcastChannel` + stale-token detection.
