# Backup and Restore Requirements & Technical Design — Smart Split Bills

**M6.1 Status:** **Formally Approved & Closed (2026-12-24)**  
**M6.2 Status:** **Technical Design Proposed — Awaiting Owner Review & Approval** *(NO implementation authorized until M6.2 is explicitly approved)*  
**Historical M0 Baseline Schema (frozen, unchanged):** [docs/schemas/backup-format-v1.schema.json](schemas/backup-format-v1.schema.json)

---

## Part I — Owner-Approved M6.1 Requirements (LOCKED)

### 1. Project Context & Architectural Constraints
- **Stack:** React 19 + TypeScript + Vite 8, Dexie + IndexedDB, Bun package manager, Web-first with future Capacitor Android packaging (`androidScheme: 'https'`).
- **Baseline:** M3–M5 formally closed. Dexie database schema is **`v2`** (`CURRENT_SCHEMA_VERSION = 2`).
- **Locked Constraints:**
  1. Dexie schema remains **`v2`** unless a separately justified migration is explicitly approved.
  2. Backup schema version is **independent** of the Dexie database schema version.
  3. **Full replacement restore only** in M6 MVP (no merge, partial restore, selective restore, or automatic duplicate resolution).
  4. **No implementation** until M6.2 technical design is formally approved.
  5. **No changes** to M3–M5 financial calculation rules or logic.
  6. **Offline-only** — zero external transmission of backup data.

### 2. Approved Backup Scope (All 7 Dexie v2 Stores)
`trips`, `friends` (including archived), `tripFriends`, `categories`, `expenses` (including soft-deleted), `expenseParticipants`, and `settlements` (including soft-deleted). Preserve original IDs, relationships, timestamps, currency settings, split methods, individual shares, archived states, and historical records without recalculation or identity merging.

### 3. Approved Restore Workflow & Safety
Select file → parse & validate completely → display backup details & replacement impact → require explicit user confirmation → replace all persisted business data atomically (`all records or none`) → verify restored data → refresh application. Reject malformed/tampered/unsupported backups before touching the database.

### 4. Explicitly Out of Scope (M6 MVP)
Cloud backup/sync, automatic scheduled backups, multi-device sync, merge restoration, selective/single-trip restoration, friend accounts/login, and automatic Google Drive uploads.

---

## Part II — M6.2 Detailed Technical Design *(PROPOSED / NOT APPROVED / NOT IMPLEMENTED)*

> **Notice:** Everything in Part II is a **technical design proposal** awaiting owner review and explicit sign-off before M6.3 implementation begins. No application code, schema files, checksum code, or tests have been implemented.

### 5. Legacy Schema Assessment (`docs/schemas/backup-format-v1.schema.json`)

The frozen M0 schema **is NOT compatible** with the approved M6.1 backup requirements and current Dexie v2 database:

| Area | Frozen `backup-format-v1.schema.json` (M0) | Current Dexie v2 / M6.1 Requirement | Impact |
|---|---|---|---|
| Stores | 6 stores — **missing `tripFriends`** | **7 stores** (`tripFriends` is authoritative for trip membership) | Incompatible |
| `scope` | `ALL_DATA` \| `SINGLE_TRIP` | Full application backup only (no selective/single-trip restore) | Incompatible |
| `Trip` fields | Missing `description` & `currencyExponent`; requires non-null `startDate` | `description: string \| null`, `currencyExponent: 0\|2\|3\|4`, `startDate: LocalDate \| null` | Incompatible |
| `Friend` fields | Requires non-null `tripId` | Global identities; `tripId?: EntityId \| null` is optional legacy only | Incompatible |
| Length limits | `expense.notes` max 1000, `settlement.reference` max 100, `settlement.notes` max 1000 | Domain constants: `MAX_EXPENSE_NOTES_LENGTH = 500`, `MAX_SETTLEMENT_REFERENCE_LENGTH = 80`, `MAX_SETTLEMENT_NOTES_LENGTH = 500`, `MAX_TRIP_DESCRIPTION_LENGTH = 500` | Drift |
| Validation metadata | No `recordCounts`, no `integrity` object | Both explicitly required by M6.1 | Missing |

**Recommended Versioning Policy:**
- Keep `docs/schemas/backup-format-v1.schema.json` **permanently frozen** as a historical M0 artifact.
- Introduce a **new** Draft 2020-12 schema file (only during M6.3 after approval) for the independent M6 backup format, provisionally `docs/schemas/backup-format-v2.schema.json`, using `backupSchemaVersion: 2` (avoiding collision with v1's `schemaVersion: 1`).
- Do **not** implement silent v1 auto-migration in M6 MVP; detect `schemaVersion === 1` and show a clear explicit unsupported-format message (see pending decision `M6.2-OD-02`).

---

### 6. Proposed Backup JSON Structure *(PROPOSED / NOT APPROVED / NOT IMPLEMENTED)*

- **Format Identifier:** `"smart-split-bills-backup"`
- **Backup Schema Version:** `2` *(independent integer from Dexie schema version; recommended over `1` to avoid ambiguity with frozen `backup-format-v1`)*
- **JSON Schema Dialect:** JSON Schema **Draft 2020-12** (`https://json-schema.org/draft/2020-12/schema`)
- **Suggested Filename:** `smart-split-bills-backup-YYYY-MM-DD.json` *(local calendar date)*
- **Top-Level Object (`additionalProperties: false`):**

| Top-Level Field | Type | Notes |
|---|---|---|
| `formatId` | `"smart-split-bills-backup"` | Required constant identifying Smart Split Bills backup |
| `backupSchemaVersion` | `integer` (`2`) | Required independent backup format version |
| `appVersion` | `string` (1–40 chars) | Currently `package.json` is `"0.0.0"`; see `M6.2-OD-03` |
| `exportedAt` | `IsoUtcTimestamp` | `YYYY-MM-DDTHH:mm:ss(.sss)?Z` (UTC) |
| `sourcePlatform` | `"WEB" \| "ANDROID" \| "UNKNOWN"` | Informational metadata only |
| `recordCounts` | `RecordCounts` | Exact count for each of the 7 stores |
| `data` | `BackupDataV2` | Contains all 7 store arrays matching exact Dexie v2 field names |
| `integrity` | `IntegrityMetadata` | `{ algorithm, canonicalization, sha256 }` (excluded from digest input) |

#### Exact Store Field Mapping (Verified Against `src/domain/entities/types.ts` & `src/data/database/schema.ts`)

1. **`data.categories[]` (`Category`):** `id`, `name` (1–50), `iconKey` (1–50), `sortOrder` (int ≥ 0), `isDefault` (boolean).
2. **`data.trips[]` (`Trip`):** `id`, `name` (1–120), `description` (string ≤ 500 \| `null`), `currencyCode` (`^[A-Z]{3}$`), `currencyExponent` (`0 \| 2 \| 3 \| 4`), `startDate` (`LocalDate \| null`), `endDate` (`LocalDate \| null`), `createdAt`, `updatedAt`, `archivedAt` (`IsoUtcTimestamp \| null`).
3. **`data.friends[]` (`Friend`):** `id`, optional `tripId` (`EntityId \| null`, legacy v1 preservation only), `displayName` (1–80), `paymentHandle` (string ≤ 120 \| `null`), `createdAt`, `updatedAt`, `archivedAt` (`IsoUtcTimestamp \| null`).
4. **`data.tripFriends[]` (`TripFriend`):** `id`, `tripId`, `friendId`, `createdAt`, `updatedAt`, `archivedAt` (`IsoUtcTimestamp \| null`). Unique compound key: `(tripId, friendId)`.
5. **`data.expenses[]` (`Expense`):** `id`, `tripId`, `description` (1–160), `totalAmountMinor` (int `1..99_999_999_999`), `currencyCode`, `payerFriendId`, `expenseDate` (`LocalDate`), `splitMethod` (`"EQUAL" \| "CUSTOM"`), `categoryId` (`EntityId \| null`), `notes` (string ≤ 500 \| `null`), `createdAt`, `updatedAt`, `deletedAt` (`IsoUtcTimestamp \| null`).
6. **`data.expenseParticipants[]` (`ExpenseParticipant`):** `id`, `expenseId`, `friendId`, `shareAmountMinor` (int `1..99_999_999_999`). Unique compound key: `(expenseId, friendId)`.
7. **`data.settlements[]` (`Settlement`):** `id`, `tripId`, `fromFriendId`, `toFriendId`, `amountMinor` (int `1..99_999_999_999`), `currencyCode`, `settlementDate` (`LocalDate`), `paymentMethod` (`"UPI" \| "CASH" \| "BANK_TRANSFER" \| "CARD" \| "OTHER" \| null`), `reference` (string ≤ 80 \| `null`), `notes` (string ≤ 500 \| `null`), `status` (`"RECORDED"`), `createdAt`, `updatedAt`, `deletedAt` (`IsoUtcTimestamp \| null`).

#### Nullability, Optional Fields & Unknown-Field Rules
- All entity fields are **required** except `Friend.tripId` (optional legacy field, allowed as omitted, `null`, or string `EntityId`).
- All nullable audit/optional text fields must be explicitly serialized as `null` when absent (not omitted).
- **Unknown fields:** Reject (`additionalProperties: false`) at top level, `recordCounts`, `data`, `integrity`, and every entity object so malformed/unexpected payloads fail loudly rather than dropping data silently (pending `M6.2-OD-04`).
- **Date & timestamp representation:** Date-only values strictly `YYYY-MM-DD` (validated against Gregorian calendar without UTC conversion via existing `isValidLocalDateString`); audit timestamps strictly ISO-8601 UTC `YYYY-MM-DDTHH:mm:ss(.sss)?Z`.

#### Proposed Size & Record-Count Safeguards *(Pending `M6.2-OD-05`)*
- **Maximum file size:** **25 MB** (`26,214,400` bytes) — ample for ~50,000+ expense/settlement records (~500 bytes/record JSON) while protecting mobile WebView memory during `file.text()`, `JSON.parse()`, and validation cloning.
- **Maximum total records:** **100,000** across all 7 stores (per-store hard ceiling **50,000**) — prevents pathological memory/transaction stalls in IndexedDB.

#### Proposed Minimal Backup JSON Example *(PROPOSED / NOT APPROVED / NOT IMPLEMENTED)*
```json
{
  "formatId": "smart-split-bills-backup",
  "backupSchemaVersion": 2,
  "appVersion": "0.6.0",
  "exportedAt": "2026-12-24T19:00:00.000Z",
  "sourcePlatform": "WEB",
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
    "categories": [
      { "id": "cat_food", "name": "Food & Dining", "iconKey": "utensils", "sortOrder": 0, "isDefault": true }
    ],
    "trips": [
      {
        "id": "trip-1",
        "name": "Munnar Trip",
        "description": null,
        "currencyCode": "INR",
        "currencyExponent": 2,
        "startDate": "2026-12-01",
        "endDate": "2026-12-05",
        "createdAt": "2026-12-01T08:00:00.000Z",
        "updatedAt": "2026-12-01T08:00:00.000Z",
        "archivedAt": null
      }
    ],
    "friends": [
      { "id": "f-a", "displayName": "Asha", "paymentHandle": "asha@upi", "createdAt": "2026-12-01T08:01:00.000Z", "updatedAt": "2026-12-01T08:01:00.000Z", "archivedAt": null },
      { "id": "f-b", "displayName": "Bala", "paymentHandle": null, "createdAt": "2026-12-01T08:02:00.000Z", "updatedAt": "2026-12-01T08:02:00.000Z", "archivedAt": null }
    ],
    "tripFriends": [
      { "id": "tf-1", "tripId": "trip-1", "friendId": "f-a", "createdAt": "2026-12-01T08:01:00.000Z", "updatedAt": "2026-12-01T08:01:00.000Z", "archivedAt": null },
      { "id": "tf-2", "tripId": "trip-1", "friendId": "f-b", "createdAt": "2026-12-01T08:02:00.000Z", "updatedAt": "2026-12-01T08:02:00.000Z", "archivedAt": null }
    ],
    "expenses": [
      {
        "id": "exp-1",
        "tripId": "trip-1",
        "description": "Dinner",
        "totalAmountMinor": 1001,
        "currencyCode": "INR",
        "payerFriendId": "f-a",
        "expenseDate": "2026-12-01",
        "splitMethod": "EQUAL",
        "categoryId": "cat_food",
        "notes": null,
        "createdAt": "2026-12-01T20:00:00.000Z",
        "updatedAt": "2026-12-01T20:00:00.000Z",
        "deletedAt": null
      }
    ],
    "expenseParticipants": [
      { "id": "ep-1", "expenseId": "exp-1", "friendId": "f-a", "shareAmountMinor": 501 },
      { "id": "ep-2", "expenseId": "exp-1", "friendId": "f-b", "shareAmountMinor": 500 }
    ],
    "settlements": []
  },
  "integrity": {
    "algorithm": "SHA-256",
    "canonicalization": "sorted-keys-utf8-no-ws-v1",
    "sha256": "<64 lowercase hex characters — computed over envelope without integrity field>"
  }
}
```

#### Proposed Draft 2020-12 JSON Schema Outline *(PROPOSED / NOT APPROVED / NOT IMPLEMENTED)*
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
*(Full `$defs` mirror the exact field lengths, types, enums, and `positiveMinorAmount` bounds in Section 6.)*

---

### 7. Integrity Verification Design *(Corruption Detection Only)*

- **Recommended algorithm:** **SHA-256** via native browser **Web Crypto API** (`crypto.subtle.digest('SHA-256', bytes)`).
  - Zero new npm dependencies; native fast execution in modern browsers, Node 22 (Vitest), and Capacitor Android WebView (`androidScheme: 'https'` provides a secure context).
- **Canonical serialization (`sorted-keys-utf8-no-ws-v1`):**
  1. Take the envelope object with the top-level `integrity` property **omitted**.
  2. Recursively emit JSON with **no extra whitespace**.
  3. **Object keys** sorted strictly by UTF-16 code-unit ascending (`a < b ? -1 : a > b ? 1 : 0`).
  4. **Array order is preserved verbatim** during verification (never re-sorted during verify — ensures tampering with array ordering is detected). On export, sort each store deterministically by `id` ascending (code-unit) so exports are reproducible.
  5. Reject non-finite numbers (`NaN`, `Infinity`) and `undefined` object values during serialization.
  6. Encode result as **UTF-8 bytes** via `TextEncoder`.
- **Encoding:** Lowercase 64-character hexadecimal string (`[a-f0-9]{64}`).
- **Verification sequence:** Check `integrity` object presence → verify `algorithm === "SHA-256"` and `canonicalization === "sorted-keys-utf8-no-ws-v1"` → verify hex pattern → canonicalize parsed envelope without `integrity` → compute SHA-256 → compare exact string equality.
- **Failure behaviour:**
  - Missing `integrity`, malformed hex, unknown algorithm/canonicalization, or mismatched digest → **HARD REJECT** before touching IndexedDB, with a clear plain-language error distinguishing *corrupted/modified file* from *unsupported version* (see `M6.2-OD-01` regarding strict reject vs warning override; **recommendation: hard reject**).
- **Security distinction (CRITICAL):** An unkeyed SHA-256 checksum detects **accidental corruption, truncation, or casual edits** — it does **NOT** provide cryptographic authenticity, origin proof, or tamper resistance against someone who modifies the file and recomputes the SHA-256. Never describe a checksum as proving a backup came from a trusted person or device.

---

### 8. Ordered Validation Pipeline (All Before Any Database Write)

Every step runs **strictly in memory** with zero IndexedDB writes. On full pass, it returns an immutable, typed `ValidatedRestorePlan` (containing exact cloned arrays for all 7 stores, metadata summary, and trip previews):

1. **File size & basic JSON parsing:** Check `file.size <= 25 MB`, read UTF-8 text, `JSON.parse()` cleanly.
2. **Format identifier:** Require `root.formatId === "smart-split-bills-backup"`.
3. **Backup schema version:** Require integer `backupSchemaVersion === 2` (if `schemaVersion === 1`, report clear legacy-format error; reject all other values).
4. **Integrity structure & checksum:** Verify `integrity` metadata shape and SHA-256 over canonical JSON without `integrity` *(note: running checksum right after structural parse catches truncated/corrupted payloads immediately; also verified again after schema check if preferred — exact position: reject invalid syntax first, then verify checksum before semantic validation so errors are clear)*.
5. **Strict schema, required fields & types:** Validate top-level fields, `recordCounts`, `data`, every store item's exact fields, types, enums, string lengths, `LocalDate` Gregorian validity (`isValidLocalDateString`), `IsoUtcTimestamp` format, `currencyCode` (`isValidCurrencyCode`), `currencyExponent` (`isValidCurrencyExponent`), `additionalProperties: false`.
6. **Record counts:** Verify `data[store].length === recordCounts[store]` for all 7 stores and total records ≤ `100,000`.
7. **Duplicate IDs & composite uniqueness:** No duplicate `id` within any store; no duplicate `(tripId, friendId)` in `tripFriends`; no duplicate `(expenseId, friendId)` in `expenseParticipants`.
8. **Referential integrity:**
   - Every `tripFriend.tripId` ∈ `trips` and `tripFriend.friendId` ∈ `friends`.
   - Every `expense.tripId` ∈ `trips`; `expense.payerFriendId` ∈ `friends` AND has matching `(tripId, payerFriendId)` in `tripFriends` (archived friends allowed for historical fidelity).
   - Every non-null `expense.categoryId` ∈ `categories`.
   - Every `expenseParticipant.expenseId` ∈ `expenses`; `friendId` ∈ `friends` AND has matching `(parentExpense.tripId, friendId)` in `tripFriends`.
   - Every `settlement.tripId` ∈ `trips`; `fromFriendId !== toFriendId`; both ∈ `friends` AND linked in `tripFriends` for that `tripId`.
9. **Financial invariants (pure domain reuse — zero recalculation or mutation):**
   - Trip `endDate >= startDate` when both non-null.
   - Expense/settlement `currencyCode === parentTrip.currencyCode`.
   - Positive safe-integer bounds (`isValidMinorAmount`: `1..99_999_999_999`).
   - Expense has ≥ 1 participant; shares strictly positive; exact sum equals `totalAmountMinor`.
   - For `splitMethod === 'EQUAL'`, stored `(friendId, shareAmountMinor)` sorted by `compareFriendIds` matches `computeEqualSplitShares(totalAmountMinor, participantFriendIds)` exactly (`ASSUMP-001`).
   - For `splitMethod === 'CUSTOM'`, `validateCustomSplitShares(...)` passes (`ASSUMP-002`).
   - Settlement `status === 'RECORDED'` (`ASSUMP-003`).
   - Run `calculateTripBalances(...)` per trip (with active `deletedAt === null` records only) and assert `invariants.allPassed === true` and `netBalanceSumMinor === 0` (`ASSUMP-004` safe-integer checks included).
10. **Build `ValidatedRestorePlan`:** Return immutable restore plan with preview counts (including active vs. archived friends and active vs. soft-deleted expenses/settlements) and trip summaries. **Existing database has not been touched.**

---

### 9. Atomic Replacement Design & Technical Feasibility

- **Verified Dexie v2 support:** `SmartSplitBillsDB` (`src/data/database/schema.ts`) uses Dexie `4.4.7` over IndexedDB with 7 stores: `trips`, `friends`, `tripFriends`, `categories`, `expenses`, `expenseParticipants`, `settlements`.
- **Single atomic transaction scope:**
  ```
  db.transaction('rw', [
    db.trips, db.friends, db.tripFriends, db.categories,
    db.expenses, db.expenseParticipants, db.settlements
  ], async () => { ... })
  ```
- **Delete-then-insert ordering inside the single `rw` transaction:**
  1. Clear child-to-parent: `expenseParticipants.clear()`, `settlements.clear()`, `expenses.clear()`, `tripFriends.clear()`, `friends.clear()`, `trips.clear()`, `categories.clear()`.
  2. Insert parent-to-child using **`bulkAdd`** (strictly throws `ConstraintError` on duplicate PK or unique compound index `&[tripId+friendId]` / `&[expenseId+friendId]`): `categories`, `trips`, `friends`, `tripFriends`, `expenses`, `expenseParticipants`, `settlements`.
  3. **In-transaction verification (before commit):** Call `.count()` on all 7 stores inside the same transaction and assert exact equality with `plan.recordCounts`. If any mismatch or error occurs, throw — IndexedDB automatically aborts and rolls back all 7 stores to their exact pre-restore state.
- **Post-commit verification (after commit resolves):** Re-read counts and verify `calculateTripBalances` invariants across restored trips. *Honest limitation:* if an extreme IndexedDB engine anomaly causes post-commit verification to fail after commit succeeded, rollback is no longer automatic — the UI must immediately show a critical recovery alert directing the user to keep/re-import their backup file and/or pre-restore export.
- **Concurrent operations (same tab):** Disable all navigation/actions while restore is running; Dexie's `rw` transaction across all 7 stores serializes any in-flight repository call on the singleton `defaultDb`.
- **Other browser tabs open:** IndexedDB guarantees transaction-level isolation (another tab cannot interleave writes mid-restore). *However*, another tab holding stale React state in memory will **not** automatically refresh! Recommend warning the user to close other tabs before confirming restore, and optionally broadcasting a `BroadcastChannel('smart-split-bills-restore')` notification post-restore so other open tabs reload automatically (`M6.2-OD-08`).
- **App interruption (tab closed / crash / power loss):** If interrupted *before* the IndexedDB transaction commits, IndexedDB guarantees rollback to the pre-restore state. If interrupted *after* commit, the complete new dataset is already durably persisted.

---

### 10. Proposed UX Flow (`#/backup` Route — Already Stubbed in `src/app/routes.ts`)

Mobile-first states inside `#/backup`:
1. **Default / Export section:** Current local DB summary (7 store counts) + **"Download Backup JSON"** button (offline Blob download as `smart-split-bills-backup-YYYY-MM-DD.json`) + honest reminder that backups contain financial records and Web/Android storage are separate.
2. **Backup selection:** File picker (`accept="application/json,.json"`) + clear note that selecting a file does **not** modify data yet.
3. **Validation progress:** Indeterminate progress indicator with disabled file picker ("Validating backup file offline…").
4. **Invalid backup / error display:** Actionable error list categorized by step (file size, JSON syntax, unsupported version, integrity mismatch, duplicate ID, missing reference, financial invariant, record count mismatch) with **"Choose Another File"** button. DB untouched.
5. **Replacement summary (preview):** Shows backup metadata (`exportedAt`, `appVersion`, `sourcePlatform`, `backupSchemaVersion`, verified checksum badge `"Integrity verified — not signed"`), side-by-side table of **Current Data vs. Backup Data** across all 7 stores (highlighting active vs. archived friends and active vs. soft-deleted expenses/settlements), trip names/date ranges/currencies, and a prominent **"Export Current Data First"** shortcut button.
6. **Explicit destructive-action confirmation:** Modal/inline danger card requiring an explicit typed confirmation phrase — **`REPLACE`** *(recommended; see `M6.2-OD-06`)* — before enabling **"Replace All Local Data & Restore"**. Cancel leaves data unchanged.
7. **Restore progress:** Locking overlay/disabled state preventing double submission (`isRestoring` ref + disabled buttons; `beforeunload` warning while transaction is in flight).
8. **Success state:** Summary of restored counts + **"Reload App Now"** button (and automatic `window.location.reload()` after short confirmation or direct button click — see `M6.2-OD-07`).
9. **Failure state:** Clear rollback confirmation (*"Restore failed — your previous local data was left unchanged."*) with failure reason.

**Why full page reload (`window.location.reload()`) is safer than manual React state sync:** `src/app/App.tsx` instantiates module-level singleton repositories and views store loaded records in local `useState`. Reloading cleanly resets all mounted React state, health snapshots, and any unsaved form state directly from the newly committed IndexedDB state.

---

### 11. Compatibility & Future Android Support (Capacitor)

- **Web offline operation:** Pure client-side `File.text()`, `crypto.subtle.digest`, `Blob` + `<a download>`, and Dexie/IndexedDB — works 100% offline with zero network calls. Note: `public/sw.js` excludes `*.json` caching, unaffected.
- **Large backups / memory:** Reading + parsing + canonicalizing + validating a 25 MB JSON file temporarily uses ~3–5× memory (~75–125 MB). Acceptable on modern phones/desktops; the 25 MB / 100k-record cap guards low-memory WebViews.
- **Future Android (Capacitor):** `capacitor.config.ts` already sets `androidScheme: 'https'`, so `crypto.subtle` is available in Android WebView. Exporting via Android Share Sheet / Storage Access Framework (`@capacitor/filesystem` + `@capacitor/share` in a future phase) will replace `<a download>` behind an export-delivery adapter without changing the backup format or validation core.

---

### 12. Future M6.3+ Testing Strategy & Acceptance Criteria *(Do Not Write Tests in M6.2)*

Required test categories once M6.2 is approved:
1. Full 7-store export → wipe → restore round-trip preserving exact IDs, timestamps, currency settings, split methods, shares, and category customization.
2. Archived friends and soft-deleted expenses & settlements preserved verbatim (and excluded from active balance totals).
3. Malformed JSON, empty file, oversized file (> 25 MB), and wrong `formatId`.
4. Unsupported `backupSchemaVersion` (e.g., `1`, `3`, `99`, `"2"`, missing) rejected with zero DB mutation.
5. Missing required fields, wrong types, invalid calendar dates (`2026-02-30`), invalid timestamps, unknown extra fields (`additionalProperties: false`).
6. Duplicate primary keys and duplicate composite keys (`(tripId, friendId)`, `(expenseId, friendId)`).
7. Broken referential integrity across all 7 stores (orphan `tripFriend`, missing `payerFriendId`, unlinked participant, invalid `categoryId`, self-settlement).
8. Invalid financial records (wrong currency, negative/zero/over-limit amount, uneven `EQUAL` split vs `ASSUMP-001`, zero/mismatched `CUSTOM` split, non-`RECORDED` settlement status, balance zero-sum failure).
9. Declared `recordCounts` mismatch against actual array lengths.
10. Checksum corruption (1-byte flip, truncated hex, missing `integrity`, wrong algorithm, reordered array).
11. Atomic transaction rollback (injected failure mid-`bulkAdd` leaves all 7 pre-restore stores intact).
12. Interrupted/concurrent restore behaviour and simulated cross-tab notification (`BroadcastChannel`, if adopted).
13. Post-restore verification matching counts and balance invariants.
14. Offline-mode confirmation (zero network requests).

---

### 13. Pending Owner Decisions & Open Questions

See full decision table in [docs/DECISIONS_AND_ASSUMPTIONS.md](DECISIONS_AND_ASSUMPTIONS.md) (`M6.2-OD-01` through `M6.2-OD-08`). Implementation (**M6.3**) remains blocked until the owner reviews and approves M6.2.
