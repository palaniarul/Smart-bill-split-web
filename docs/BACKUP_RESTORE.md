# Backup and Restore Requirements & Design — Smart Split Bills

**Status:** **M6.1 — Formally Approved & Closed (2026-12-24)**  
**Next Milestone:** **M6.2** (Detailed Technical Design — no implementation until M6.2 design is approved)  
**Historical M0 Baseline Schema (frozen, unchanged):** [docs/schemas/backup-format-v1.schema.json](schemas/backup-format-v1.schema.json)

---

## 1. Purpose & Project Context

Smart Split Bills is a local-first expense-splitting application (React + TypeScript + Vite, Dexie + IndexedDB, Bun package manager, Web and future Android via Capacitor). One trip manager maintains expenses for friends without requiring friend accounts.

- **Database Baseline:** Existing Dexie schema is **v2** (`CURRENT_SCHEMA_VERSION = 2`).
- **Completed Baseline:** **M3–M5** are formally completed and closed.
- **Why Manual Backup Exists:** Browser IndexedDB and Android WebView IndexedDB are completely separate local storage environments with no automatic synchronization. Manual versioned JSON backup/restore protects against device loss, accidental data clearing, and enables offline backup/recovery.

---

## 2. Owner-Approved M6.1 Architectural Constraints

1. **Dexie schema remains `v2`** unless a separately justified migration is explicitly approved.
2. **Backup schema version is independent** of the Dexie database schema version.
3. **Full replacement restore only** in M6 MVP (no merge, partial, or selective restore).
4. **No implementation** until the **M6.2** design is formally approved.
5. **No changes** to M3–M5 financial calculation rules or logic during backup or restore.

---

## 3. Approved Backup Scope (Complete Application Backup)

Every backup covers **all persisted business data** across all 7 Dexie v2 stores:

| Store | Included Data |
|---|---|
| `trips` | All trips (including currency code, currency exponent, description, dates, archived state) |
| `friends` | All friends, **including archived friends** (optional payment handle, archived state) |
| `tripFriends` | All trip-friend membership links (many-to-many associations, archived state) |
| `categories` | All categories (default and custom) |
| `expenses` | All expenses, **including soft-deleted expenses** |
| `expenseParticipants` | All expense participant records and individual minor-unit shares |
| `settlements` | All settlements, **including soft-deleted settlements** |

**Fidelity Rules:**
- Preserve original IDs, relationships, timestamps (`createdAt`, `updatedAt`, `archivedAt`, `deletedAt`), currency settings (`currencyCode`, `currencyExponent`), split methods (`EQUAL` / `CUSTOM`), individual shares, archived states, and historical records.
- Do **not** recalculate financial records or merge identities during backup or restore.

---

## 4. Approved Backup Format (Versioned JSON)

Manual backup uses a versioned JSON file containing:

| Required Section / Field | Purpose |
|---|---|
| Format identifier | Uniquely identifies the file as a Smart Split Bills backup |
| Independent backup schema version | Integer version **independent** of the Dexie database schema version |
| Application version | Identifies the exporting application version |
| Export timestamp | ISO-8601 UTC timestamp when the backup was generated |
| Complete database contents | All 7 persisted stores listed in Section 3 |
| Record counts | Declared per-store record counts for strict pre-restore validation |
| Integrity metadata | Metadata verifying backup completeness and integrity (exact algorithm/shape to be finalized in M6.2) |

**Suggested filename:** `smart-split-bills-backup-YYYY-MM-DD.json`

*(Note: `docs/schemas/backup-format-v1.schema.json` remains preserved untouched as the frozen M0 historical baseline covering the pre-M2 single-trip/v1 schema. Formal alignment of the concrete M6 JSON Schema artifact and any legacy v1 compatibility decision belong to M6.2.)*

---

## 5. Approved Restore Strategy (Full Replacement Only)

**FULL REPLACEMENT ONLY** — No merge, partial restore, selective restore, or automatic duplicate resolution is included in M6 MVP.

Mandatory restore workflow:
1. **Select file:** Accept a backup JSON file from the manager.
2. **Parse & validate:** Parse and run the complete validation suite (Section 6) before touching the database.
3. **Preview impact:** Display backup details (format/version, app version, export timestamp, record counts, trip summaries) and clear replacement impact warning.
4. **Explicit confirmation:** Require explicit user confirmation acknowledging that all existing local business data will be replaced.
5. **Atomic replacement:** Replace all persisted business data inside a single atomic transaction (`all records or none`).
6. **Verify restored data:** Confirm the restored store contents and counts match the validated backup.
7. **Refresh application:** Refresh application state/view after restore succeeds.

---

## 6. Validation Requirements

Reject malformed, tampered, or unsupported backups **before modifying the database**. Validate:

- File format (valid JSON, non-corrupted structure, expected format identifier).
- Backup schema version (supported integer version; reject unknown/unsupported versions explicitly — no guesswork migration).
- Required fields and data types across all metadata and entity records.
- Duplicate IDs within every collection (and unique composite keys such as `[tripId+friendId]` and `[expenseId+friendId]`).
- Referential integrity across all 7 stores (`tripFriends`, `expenses`, `expenseParticipants`, `settlements`, `categories`).
- Expense participant and share consistency (non-empty participants, no duplicate `(expenseId, friendId)`, valid payer/participant membership).
- Equal-split deterministic rules (`ASSUMP-001`: ascending `friendId` code-unit order, `+1` minor unit to first `r` participants, total exact match).
- Positive custom shares (`> 0`, `ASSUMP-002`) and exact sum equal to `totalAmountMinor`.
- Settlement amounts (`> 0`), distinct sender/receiver, references, and MVP status (`'RECORDED'`, `ASSUMP-003`).
- Currency code and currency exponent consistency (trip vs. expense/settlement).
- Safe-integer financial arithmetic and approved maximum single-entry limits (`ASSUMP-004`).
- Declared record counts matching actual array lengths for every store.

*(Also reject invalid Gregorian calendar dates such as `2026-02-30` and verify `endDate >= startDate` where applicable.)*

---

## 7. Mandatory Safety Requirements

- **Atomic restore:** All records replaced or none (rollback leaves existing database completely unchanged).
- **No silent overwrites:** Existing data must never be overwritten without preview and explicit confirmation.
- **Zero mutation on failure:** Failed validation or failed restoration must leave existing data unchanged.
- **No unsupported-version guesswork:** Unknown/future backup versions are rejected cleanly with a clear error message.
- **Financial logic immutability:** No changes to M3–M5 financial calculations.
- **Offline-only:** Both backup export and restore must work completely offline.
- **No external transmission:** Backup data must never be transmitted to external services.
- **Schema protection:** No destructive database schema changes without separate explicit approval.

---

## 8. Explicitly Out of Scope (M6 MVP)

- Cloud backup and synchronization.
- Automatic scheduled backups.
- Multi-device synchronization.
- Merge restoration.
- Selective restoration (including single-trip partial restore).
- Friend accounts and login.
- Automatic Google Drive uploads.

---

## 9. Android Auto-Backup Consideration (Pre-Release M7)

Before Android release (M7), review Android's `backup_rules.xml` and `data_extraction_rules.xml` so platform auto-backup behaves predictably and does not silently re-introduce stale database state after manual restores.

---

## 10. Items Deferred to M6.2 Design

- Exact backup schema version number, format identifier constant, and concrete Draft 2020-12 JSON Schema file.
- Exact integrity metadata structure/checksum algorithm (offline browser/WebView compatible).
- Handling strategy (reject cleanly vs. read-only converter) for legacy M0 `backup-format-v1` JSON files.
- Exact UI flow, file-size limits, error messaging, and post-restore refresh mechanism.
