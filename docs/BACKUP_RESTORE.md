# Backup and Restore Strategy — Smart Split Bills

**Status:** M0 Baseline  
**Canonical Schema:** [docs/schemas/backup-format-v1.schema.json](schemas/backup-format-v1.schema.json)

---

## 1. Purpose

In the MVP, data lives strictly in the device's local database (Room SQLite on Android or IndexedDB/Dexie on Web). **Android storage and Web storage are completely separate environments.** Manual versioned JSON backup/restore is the primary protection against device loss, accidental clear-data, and the initial bridge for transferring data between devices or platforms.

---

## 2. Backup File Format (`backup-format-v1`)

| Top-Level Field | Type | Description |
|---|---|---|
| `formatId` | String (`"smart-split-bills-backup"`) | Identifies the file as a Smart Split Bills financial record |
| `schemaVersion` | Integer (`1`) | Strict schema version for compatibility & rejection checks |
| `scope` | Enum (`"ALL_DATA"` \| `"SINGLE_TRIP"`) | Indicates whether the export contains all manager trips or one trip |
| `exportedAt` | String (ISO-8601 UTC) | Timestamp when export was generated |
| `appVersion` | String | Exporting application version (e.g., `"0.1.0"`) |
| `sourcePlatform` | Enum (`"ANDROID"` \| `"WEB"` \| `"UNKNOWN"`) | Informational metadata only |
| `categories` | Array\<Category\> | All referenced (and optionally default) categories |
| `trips` | Array\<Trip\> | One or more trips (exactly 1 when `scope == "SINGLE_TRIP"`) |
| `friends` | Array\<Friend\> | All friends belonging to exported trips (active and archived) |
| `expenses` | Array\<Expense\> | All expenses belonging to exported trips (including soft-deleted history if present) |
| `expenseParticipants` | Array\<ExpenseParticipant\> | All participant allocations for exported expenses |
| `settlements` | Array\<Settlement\> | All settlements belonging to exported trips |

**Recommended filename convention:**
- All data: `smart-split-bills-all-YYYY-MM-DD-HHmm.json`
- Single trip: `smart-split-bills-<trip-slug>-YYYY-MM-DD.json`

---

## 3. Export Flows

1. **Export All Manager Data:** Exports all categories, trips, friends, expenses, expense participants, and settlements into one `ALL_DATA` JSON file.
2. **Export Single Trip:** Exports one trip, its friends, its expenses, its participants, its settlements, and any categories referenced by those expenses into a `SINGLE_TRIP` JSON file.
3. **Delivery:**
   - Android: Android Storage Access Framework (`ACTION_CREATE_DOCUMENT`) or Share Sheet (no broad storage permissions required).
   - Web: File download (`Blob` + `<a download>`).
4. **Warning banner:** Remind the manager that backup files contain **financial trip records** and should be stored safely.

---

## 4. Import & Restore Safeguards (Mandatory 5-Step Pipeline)

Never modify existing database state before **all** checks pass and the manager explicitly confirms.

### Step 1 — Parse & Schema Check
- Reject non-JSON or oversized malformed files cleanly.
- Verify `formatId == "smart-split-bills-backup"`.
- Verify `schemaVersion` is a supported integer (`1`). Reject unknown/future versions with an explicit message (e.g., *"Unsupported backup schema version 2. Please update the app."*).
- Validate every field type, required property, enum value, integer bounds, and `YYYY-MM-DD` / ISO-8601 format against `backup-format-v1.schema.json`.

### Step 2 — Semantic & Referential Integrity Check
- No duplicate primary keys within any collection.
- `SINGLE_TRIP` backup must contain exactly 1 trip.
- Every `friend.tripId` exists in `trips`.
- Every `expense.tripId` exists in `trips`.
- Every `expense.payerFriendId` exists in `friends` **with the same `tripId`**.
- Every `expense.categoryId` (if non-null) exists in `categories`.
- Every `expense.currencyCode` matches its parent `trip.currencyCode`.
- Every `expenseParticipant.expenseId` exists in `expenses`, and `friendId` exists in `friends` **with the same `tripId`**.
- No duplicate `(expenseId, friendId)` pairs.
- Every expense has at least 1 participant, and `sum(shareAmountMinor) == expense.totalAmountMinor` exactly.
- Every `settlement.tripId` exists in `trips`, `fromFriendId != toFriendId`, both friends exist in `friends` with the same `tripId`, `amountMinor > 0`, and `currencyCode` matches parent `trip.currencyCode`.
- Computed trip net balance sum across all friends (active expenses + active settlements) equals `0`.
- Reject invalid dates (e.g., `2026-02-30`) and `trip.endDate < trip.startDate`.

### Step 3 — Preview Summary
Show the manager a plain-language preview **before** writing anything:
- Backup scope (`All data` vs. `Single trip`), export timestamp, app version, source platform.
- Count of trips, friends (active + archived), expenses, settlements.
- Trip names and date ranges.
- Explicit **replacement warning**: restoring replaces existing local data for the target scope (`ALL_DATA` replaces all local data).

### Step 4 — Explicit Confirmation
- Require an explicit destructive-action confirmation button (e.g., *"Replace All Local Data & Restore"*).
- Strongly recommend creating an export of current data before replacing (offer a quick *"Export Current Data First"* button in M6).
- **No automatic merging** in MVP (merge rules are complex and unapproved; see `OD-003`).

### Step 5 — Atomic Transactional Restore
- Execute all deletes and inserts inside **one database transaction**.
- If any constraint or write error occurs, roll back completely so existing data remains untouched.
- Report explicit success summary or clear error message with failure reason.

---

## 5. Android Auto-Backup Considerations

Note that Android's template `AndroidManifest.xml` currently has `android:allowBackup="true"` with empty sample `backup_rules.xml` and `data_extraction_rules.xml`. Before release (M6/M7), review and explicitly configure backup rules so local database restores behave predictably across app reinstalls without silently re-introducing stale state.

---

## 6. Future Cloud Backup & Sync (M8+ Only)

Requires a separate approved design covering:
- Manager authentication & identity
- Encryption in transit and at rest (consider optional user-managed E2EE passphrase)
- Cloud storage backend & cost/retention policy
- Conflict resolution & deterministic merge rules
- Device loss / account recovery
- Permanent data deletion & privacy policy
