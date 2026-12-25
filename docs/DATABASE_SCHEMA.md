# Database Schema — Smart Split Bills (Dexie / IndexedDB)

**Status:** M2 Schema v2 Active (Web-First Option B)  
**Primary Storage Engine:** IndexedDB via **Dexie** behind repository interfaces (`src/data/repositories/`).  
**Canonical Backup Schema (v1 baseline):** [docs/schemas/backup-format-v1.schema.json](schemas/backup-format-v1.schema.json) *(see `OD-006` for `backup-format-v2` update before M6)*

Balances and chart totals are **never stored as authoritative fields**. They are always derived deterministically from the ledger (`expenses`, `expenseParticipants`, `settlements`).

> **Critical IndexedDB Rule:** Unlike SQLite/Room, IndexedDB does **not** enforce SQL foreign keys, `CHECK` constraints, or composite unique constraints natively. Every referential, cross-trip, uniqueness, currency, positive-amount, and share-sum invariant **MUST** be enforced in the application/repository layer inside the same `db.transaction('rw', ...)` before commit.

---

## 1. Entity Relationship Diagram (Schema v2)

```text
trips (1) ──────────< tripFriends (N) >────────── (1) friends   [many-to-many; unique (tripId, friendId)]
trips (1) ──────────< expenses (N)
trips (1) ──────────< settlements (N)

categories (1) ─────< expenses (N)              [optional: categoryId nullable]

friends (1) ────────< expenses (N)              [payerFriendId — independent]
expenses (1) ───────< expenseParticipants (N)   [cascade only on physical purge]
friends (1) ────────< expenseParticipants (N)   [RESTRICT — archive only]

friends (1) ────────< settlements (N)           [fromFriendId — RESTRICT]
friends (1) ────────< settlements (N)           [toFriendId — RESTRICT]
```

**Why `tripFriends` (Schema v2)?** In M1 (v1), `friends.tripId` assumed a friend belonged to only one trip. M2 requires a single friend identity to participate across multiple trips without duplicating records or losing historical associations. Introducing the `tripFriends` join table with unique compound index `&[tripId+friendId]` cleanly separates global friend identity from per-trip membership while keeping legacy `friends.tripId` readable for lossless v1 migrations.

---

## 2. Dexie Object Stores & Field Definitions (Schema v2)

### 2.1 `trips`
Dexie v2 index spec: `'id, archivedAt, startDate, [archivedAt+startDate], currencyCode'`

| Field | TS Type | Nullable | Constraints / Rules |
|---|---|---|---|
| `id` | `string` (UUID v4) | No | Primary Key |
| `name` | `string` | No | Trimmed, 1–120 chars |
| `description` | `string` | Yes | Added in v2; trimmed, max 500 chars |
| `currencyCode` | `string` | No | Uppercase ISO 4217 3-letter code; default `'INR'` |
| `currencyExponent` | `number` (`0 \| 2 \| 3 \| 4`) | No | Added in v2; minor-unit decimals; default `2` |
| `startDate` | `string` (`YYYY-MM-DD`) | Yes | Made nullable in v2; valid Gregorian local date |
| `endDate` | `string` (`YYYY-MM-DD`) | Yes | If both set, `endDate >= startDate` |
| `createdAt` | `string` (ISO-8601 UTC) | No | Audit creation timestamp |
| `updatedAt` | `string` (ISO-8601 UTC) | No | Audit update timestamp |
| `archivedAt` | `string` (ISO-8601 UTC) | Yes | Preserved column (`null` = active; trip archive/delete lifecycle deferred per `OD-007`) |

### 2.2 `friends`
Dexie v2 index spec: `'id, tripId, displayName, archivedAt, [tripId+archivedAt]'`

| Field | TS Type | Nullable | Constraints / Rules |
|---|---|---|---|
| `id` | `string` (UUID v4) | No | Primary Key |
| `tripId` | `string` (UUID v4) | Yes (legacy) | Retained only on migrated v1 rows for lossless preservation; authoritative memberships live in `tripFriends` |
| `displayName` | `string` | No | Trimmed, 1–80 chars (duplicates allowed with warning; never auto-merged) |
| `paymentHandle` | `string` | Yes | Optional UPI VPA / payment note, max 120 chars (never credentials/PINs/OTPs) |
| `createdAt` | `string` (ISO-8601 UTC) | No | Audit creation timestamp |
| `updatedAt` | `string` (ISO-8601 UTC) | No | Audit update timestamp |
| `archivedAt` | `string` (ISO-8601 UTC) | Yes | `null` = active; non-null = archived (preserved for history, blocked from new trip links) |

### 2.2a `tripFriends` *(Added in Schema v2)*
Dexie v2 index spec: `'id, tripId, friendId, &[tripId+friendId], [tripId+archivedAt]'`

| Field | TS Type | Nullable | Constraints / Rules |
|---|---|---|---|
| `id` | `string` (UUID v4 or `tf_<friendId>` on v1 backfill) | No | Primary Key |
| `tripId` | `string` (UUID v4) | No | Must exist in `trips` |
| `friendId` | `string` (UUID v4) | No | Must exist in `friends` (must be active when creating a new link) |
| `createdAt` | `string` (ISO-8601 UTC) | No | Audit creation timestamp |
| `updatedAt` | `string` (ISO-8601 UTC) | No | Audit update timestamp |
| `archivedAt` | `string` (ISO-8601 UTC) | Yes | Preserved link timestamp (`null` = active link) |

Unique compound index `&[tripId+friendId]` prevents accidental duplicate trip–friend memberships.

### 2.3 `categories`
Dexie index spec: `'id, sortOrder, isDefault'`

| Field | TS Type | Nullable | Constraints / Rules |
|---|---|---|---|
| `id` | `string` | No | Primary Key (stable slugs for defaults, e.g. `cat_food`, or UUID) |
| `name` | `string` | No | Trimmed, 1–50 chars |
| `iconKey` | `string` | No | Logical icon token (e.g., `utensils`, `car`) |
| `sortOrder` | `number` | No | Integer `>= 0` |
| `isDefault` | `boolean` | No | Seed default vs. custom category |

Default seed categories (M1/M3): `Food & Dining`, `Transport`, `Accommodation`, `Activities`, `Shopping`, `Groceries`, `Utilities`, `Other`.

### 2.4 `expenses`
Dexie index spec: `'id, tripId, payerFriendId, categoryId, expenseDate, deletedAt, [tripId+deletedAt+expenseDate]'`

| Field | TS Type | Nullable | Constraints / Rules |
|---|---|---|---|
| `id` | `string` (UUID v4) | No | Primary Key |
| `tripId` | `string` (UUID v4) | No | Must exist in `trips` |
| `description` | `string` | No | Trimmed, 1–160 chars |
| `totalAmountMinor` | `number` (safe int) | No | `1 <= totalAmountMinor <= 99999999999` |
| `currencyCode` | `string` | No | Must equal parent `trip.currencyCode` |
| `payerFriendId` | `string` (UUID v4) | No | Must exist in `friends` **with same `tripId`** |
| `expenseDate` | `string` (`YYYY-MM-DD`) | No | Valid local date; may precede `trip.startDate` |
| `splitMethod` | `'EQUAL' \| 'CUSTOM'` | No | MVP split mode |
| `categoryId` | `string` | Yes | If set, must exist in `categories` |
| `notes` | `string` | Yes | Max 1000 chars |
| `createdAt` | `string` (ISO-8601 UTC) | No | Audit creation timestamp |
| `updatedAt` | `string` (ISO-8601 UTC) | No | Audit update timestamp |
| `deletedAt` | `string` (ISO-8601 UTC) | Yes | Soft delete timestamp (`null` = active) |

### 2.5 `expenseParticipants`
Dexie index spec: `'id, expenseId, friendId, &[expenseId+friendId]'`

| Field | TS Type | Nullable | Constraints / Rules |
|---|---|---|---|
| `id` | `string` (UUID v4) | No | Primary Key |
| `expenseId` | `string` (UUID v4) | No | Must exist in `expenses` |
| `friendId` | `string` (UUID v4) | No | Must exist in `friends` **with same `tripId` as expense** |
| `shareAmountMinor` | `number` (safe int) | No | `1 <= shareAmountMinor <= 99999999999` (`ASSUMP-002` owner-approved) |

Unique compound index `&[expenseId+friendId]` prevents duplicate participant rows for the same expense.

### 2.6 `settlements`
Dexie index spec: `'id, tripId, fromFriendId, toFriendId, settlementDate, deletedAt, [tripId+deletedAt+settlementDate], [tripId+fromFriendId+toFriendId+amountMinor+settlementDate]'`

| Field | TS Type | Nullable | Constraints / Rules |
|---|---|---|---|
| `id` | `string` (UUID v4) | No | Primary Key |
| `tripId` | `string` (UUID v4) | No | Must exist in `trips` |
| `fromFriendId` | `string` (UUID v4) | No | Must exist in `friends` with same `tripId` |
| `toFriendId` | `string` (UUID v4) | No | Must exist in `friends` with same `tripId`; `toFriendId !== fromFriendId` |
| `amountMinor` | `number` (safe int) | No | `1 <= amountMinor <= 99999999999` |
| `currencyCode` | `string` | No | Must equal parent `trip.currencyCode` |
| `settlementDate` | `string` (`YYYY-MM-DD`) | No | Valid local date |
| `paymentMethod` | `'UPI' \| 'CASH' \| 'BANK_TRANSFER' \| 'CARD' \| 'OTHER'` | Yes | Optional |
| `reference` | `string` | Yes | Optional UTR / receipt ref (max 100 chars) |
| `notes` | `string` | Yes | Optional (max 1000 chars) |
| `status` | `'RECORDED'` | No | Single allowed MVP value (`ASSUMP-003` owner-approved) |
| `createdAt` | `string` (ISO-8601 UTC) | No | Audit creation timestamp |
| `updatedAt` | `string` (ISO-8601 UTC) | No | Audit update timestamp |
| `deletedAt` | `string` (ISO-8601 UTC) | Yes | Soft delete timestamp (`null` = active) |

---

## 3. Repository Transaction Boundaries

| Operation | Single `db.transaction('rw', ...)` Scope |
|---|---|
| Create expense | `trips`, `friends`, `categories`, `expenses`, `expenseParticipants` — validate FK/currency/sum, insert expense + participants |
| Edit expense | `trips`, `friends`, `categories`, `expenses`, `expenseParticipants` — validate FK/currency/sum, update expense, replace participants |
| Soft-delete expense | `expenses` — set `deletedAt` & `updatedAt` |
| Record settlement | `trips`, `friends`, `settlements` — validate distinct same-trip friends, check duplicate signature (warned in UI), insert settlement |
| Restore backup (`ALL_DATA`) | All 6 tables — after full validation & explicit confirmation: clear tables & bulkPut inside one atomic transaction |
| Restore backup (`SINGLE_TRIP`) | Per `OD-003` decision before M6 |

If any validation or write fails inside `db.transaction('rw', ...)`, IndexedDB aborts and rolls back completely.

---

## 4. Migration Strategy (Non-Destructive)

1. Start at `db.version(1)` in M1.
2. Every schema evolution increments the version integer (`db.version(2)`, etc.) and supplies an explicit `.upgrade(tx => ...)` function.
3. Never delete/recreate the database on version mismatch or silently drop historical user data.
4. Test every migration in Vitest with `fake-indexeddb` against realistic populated `v(N-1)` fixtures.
5. `backupFormatVersion` evolves independently from Dexie DB schema version.

---

## 5. Future Native SQLite Portability Note
Because all DB calls live behind `src/data/repositories/` interfaces, a future Capacitor native SQLite implementation (`@capacitor-community/sqlite`) can mirror these exact 6 tables, add SQL `FOREIGN KEY` and `CHECK` constraints, and plug in cleanly without changing `src/domain/` or UI features.
