# M2 Trip and Friend Management Report — Smart Split Bills

**Status:** Complete — Awaiting Independent ChatGPT Review & Owner Acceptance  
**Milestone:** M2 — Trip and Friend Management (Web-First / Option B)  
**Prior Reports Preserved Unedited:** `M0_*`, `M1_APPLICATION_FOUNDATION_REPORT.md`, `M1_FINAL_VERIFICATION_REPORT.md`  
**Scope Guard:** No M3+ features were implemented. Preserved `/app/applet` Android workspace was not modified.

---

## 1. Implementation Summary

M2 implements trip management, global friend management, and a many-to-many trip–friend relationship in the existing React + strict TypeScript + Vite + Dexie/IndexedDB Web-first repository (`smart-split-bills-web/`):

- **Trips:** Create, list, open detail view, and edit multiple independent trips with configurable per-trip currency code and minor-unit exponent (defaulting to `INR` / exponent `2`), optional description, optional start date, and optional end date (validated so `endDate >= startDate`). Trip archive/deletion UI is intentionally omitted pending lifecycle definition (`OD-007`).
- **Friends:** Add, list (Active / Archived views with counts), edit, archive (with confirmation), and restore (with confirmation) global friend records with optional payment handles. Hard-deletion of friends is not provided. Duplicate display names emit an advisory warning and are **never** automatically merged. Payment handles include an explicit privacy notice and reject credential-like patterns (`UPI PIN`, `OTP`, `password`, `CVV`, etc.).
- **Multi-Trip Friend Participation:** Dedicated `tripFriends` join store with unique compound index `&[tripId+friendId]` allows one friend identity to join multiple trips without duplicating friend records or losing historical links. Archived friends remain visible on existing trip histories and are excluded/blocked from selection for new trip participation.

---

## 2. Database Schema & Relationship Design (Schema v2)

### Why a Many-to-Many `tripFriends` Join Store?
In M1 (v1), `friends.tripId` assumed a friend belonged exclusively to one trip. M2 explicitly requires supporting friends participating in multiple trips without creating accidental duplicate identities or losing historical associations.

| Store | Schema v2 Indexes | Change from v1 |
|---|---|---|
| `trips` | `'id, archivedAt, startDate, [archivedAt+startDate], currencyCode'` | Added `description: string \| null`, `currencyExponent: 0 \| 2 \| 3 \| 4`, made `startDate` nullable, added `currencyCode` index |
| `friends` | `'id, tripId, displayName, archivedAt, [tripId+archivedAt]'` | Added `displayName` index; `tripId` retained as optional legacy field on migrated v1 rows only |
| **`tripFriends`** | `'id, tripId, friendId, &[tripId+friendId], [tripId+archivedAt]'` | **New join store** enforcing unique `(tripId, friendId)` links |
| `categories` | `'id, sortOrder, isDefault'` | Unchanged (8 default categories preserved) |
| `expenses` | `'id, tripId, payerFriendId, categoryId, expenseDate, deletedAt, [tripId+deletedAt+expenseDate]'` | Unchanged |
| `expenseParticipants` | `'id, expenseId, friendId, &[expenseId+friendId]'` | Unchanged |
| `settlements` | `'id, tripId, fromFriendId, toFriendId, settlementDate, deletedAt, [tripId+deletedAt+settlementDate], [tripId+fromFriendId+toFriendId+amountMinor+settlementDate]'` | Unchanged |

---

## 3. Migration Details (`v1 -> v2`, Additive & Non-Destructive)

- `CURRENT_SCHEMA_VERSION` bumped from `1` to `2` in `src/data/database/schema.ts`.
- `V1_STORES` remains verbatim under `this.version(1).stores(V1_STORES)`.
- `this.version(2).stores(V2_STORES).upgrade(async (tx) => ...)` performs strictly additive backfills:
  1. Sets `description: null` if missing (`undefined`) on existing `trips` rows.
  2. Sets `currencyExponent: inferDefaultCurrencyExponent(trip.currencyCode)` if missing on existing `trips` rows (e.g., `INR -> 2`, `JPY -> 0`, `KWD -> 3`).
  3. For every legacy `friends` row with a non-empty `tripId`, inserts `{ id: 'tf_' + friend.id, tripId, friendId, createdAt, updatedAt, archivedAt }` into `tripFriends` if not already linked.
  4. Leaves legacy `friends.tripId`, `categories` (including custom categories), `expenses`, `expenseParticipants`, and `settlements` untouched.
- Verified with real populated M1 `v1 -> v2` migration test and `v2 -> v3` failing-migration rollback test in `fake-indexeddb`.

---

## 4. UI Workflows Implemented

- **Hash routes (`src/app/routes.ts`):** `#/trips`, `#/trips/<tripId>`, `#/friends` (plus existing `#/expenses`, `#/balances`, `#/settlements`, `#/reports`, `#/backup` and 404 recovery).
- **Trips panel (`src/features/trips/TripsPanel.tsx`):** Empty state, currency badge (`CODE · N dec`), optional dates & description, friend count per trip, `+ New Trip` button.
- **Trip form (`src/features/trips/TripForm.tsx`):** Create/edit trip with quick currency presets (`INR` default, `USD`, `EUR`, `GBP`, `AED`, `SGD`, `JPY`), custom ISO 4217 3-letter code input, supported exponent selector (`0`, `2`, `3`, `4`), optional description & dates, inline validation.
- **Trip detail view (`src/features/trips/TripDetailView.tsx`):** Metadata summary, `Edit Trip`, linked active & archived friends (`Archived (Preserved for History)` section), `Add Existing` dropdown (**active unlinked friends only**), `New Friend` inline atomic creation & link, edit/archive/restore with confirmation dialogs.
- **Friends directory (`src/features/friends/FriendsPanel.tsx`):** `Active` / `Archived` tabs with counts, payment handle display, clickable trip badges linking to each trip detail view, edit/archive/restore with confirmation dialogs, empty states.
- **Friend form (`src/features/friends/FriendForm.tsx`):** Live non-blocking duplicate-name warning (explicitly noting records are never merged automatically), optional payment handle field with explicit privacy note and credential-pattern rejection.
- **Confirmation dialog (`src/features/shared/ConfirmDialog.tsx`):** Accessible `role="alertdialog"`, Escape-to-cancel, `min-h-[48px]` touch targets.
- **Live DB health card (`src/app/AppShell.tsx`):** Refreshes automatically on mutations and displays `v2`, `tripFriends` link count, and all ledger table counts.

---

## 5. Files Created, Modified, and Deleted

**Created (11 files):**
- `src/features/shared/ConfirmDialog.tsx`
- `src/features/trips/TripForm.tsx`
- `src/features/trips/TripsPanel.tsx`
- `src/features/trips/TripDetailView.tsx`
- `src/features/trips/TripsAndFriendsView.tsx`
- `src/features/friends/FriendForm.tsx`
- `src/features/friends/FriendsPanel.tsx`
- `tests/unit/m2Validation.test.ts`
- `tests/integration/tripsAndFriends.test.ts`
- `tests/unit/tripsAndFriendsUi.test.tsx`
- `docs/reports/M2_TRIP_AND_FRIEND_MANAGEMENT_REPORT.md` *(11th file — this report)*

**Modified (14 files):**
- `src/domain/entities/types.ts`
- `src/domain/validation/guards.ts`
- `src/data/database/schema.ts`
- `src/data/repositories/interfaces.ts`
- `src/data/repositories/dexieRepositories.ts`
- `src/app/routes.ts`
- `src/app/AppShell.tsx`
- `src/app/App.tsx`
- `tests/integration/database.test.ts`
- `tests/unit/appShell.test.tsx`
- `docs/DATABASE_SCHEMA.md`
- `docs/DECISIONS_AND_ASSUMPTIONS.md`
- `docs/ROADMAP.md`
- `docs/CHANGELOG.md` *(14th modified file)*

**Deleted:** None.

**Preserved `/app/applet` Android workspace:** Untouched (verified by Android `validate-docs-and-schema.py`: `14/14 PASS`).

---

## 6. Test Suites & Exact Results

| Test File | Tests | Result | Coverage |
|---|---|---|---|
| `tests/unit/guards.test.ts` | 6 | **PASS** | M1 domain constants, minor amounts, ISO currency, local dates, safe-integer guard |
| `tests/unit/m2Validation.test.ts` | 5 | **PASS** | INR/exp-2 defaults, custom currencies/exponents, date range validation, credential rejection, duplicate-name warning without merge |
| `tests/unit/serviceWorker.test.ts` | 5 | **PASS** | M1 SW isolation, scoped cache cleanup, excluded paths, cache-first hashed assets, offline fallback |
| `tests/unit/appShell.test.tsx` | 6 | **PASS** | Routes (`#/trips`, `#/trips/<id>`, `#/friends`, 404), storage disclaimer, v2 DB card, DB error, ErrorBoundary |
| `tests/unit/tripsAndFriendsUi.test.tsx` | 4 | **PASS** | Empty states, validation, create/edit trip (JPY), duplicate warning, privacy notice, archive/restore confirm dialogs, multi-trip linking excluding archived friends |
| `tests/integration/database.test.ts` | 5 | **PASS** | Production v2 schema, idempotent category seed, unique compound indexes, populated M1 `v1 -> v2` migration, `v2 -> v3` rollback |
| `tests/integration/tripsAndFriends.test.ts` | 5 | **PASS** | Trip CRUD/defaults/custom currency/reopen persistence, shared multi-trip friend, duplicate link rejection, duplicate names without merge, archive/restore & new-trip block, `createAndAddToTrip` rollback |

**Total:** **7 test files passed (7), 36 tests passed (36), 0 failed, 0 skipped** (duration 6.21s).  
*(Note: `tripsAndFriendsUi.test.tsx` emitted non-blocking React `act(...)` stderr warnings from async health/list refreshes completing during teardown — all assertions passed cleanly.)*

---

## 7. TypeScript, Lint, Formatting, Build, and Docs Validation

| Command | Exit | Exact Result |
|---|---|---|
| `npm --prefix smart-split-bills-web run format:check` | 0 | **PASS** — `All matched files use Prettier code style!` |
| `npm --prefix smart-split-bills-web run typecheck` | 0 | **PASS** — `tsc -b --noEmit` (0 errors) |
| `npm --prefix smart-split-bills-web run lint` | 0 | **PASS** — `eslint .` (0 errors, 0 warnings; `src/domain/` isolation enforced) |
| `npm --prefix smart-split-bills-web run test` | 0 | **PASS** — 7 files, **36/36 passed** |
| `npm --prefix smart-split-bills-web run build` | 0 | **PASS** — built in 3.49s (`index.html` 0.77 kB; CSS 25.94 kB / gzip 5.55 kB; JS 652.05 kB / gzip 182.94 kB) |
| `npm --prefix smart-split-bills-web run validate:docs` | 0 | **PASS** — `executed=13, passed=13, failed=0` *(re-run after writing report)* |
| `python3 scripts/validate-docs-and-schema.py` (`/app/applet`) | 0 | **PASS** — `executed=14, passed=14, failed=0` |

---

## 8. Git Commit & Push Status

- **Branch:** `main` (inside `smart-split-bills-web/`)
- **Previous HEAD (M1 accepted):** `fc581340c8bcc13ecb54164037bd7f2625d62f9d`
- **M2 Commit Hash & Clean Status:** Recorded directly in the handover summary immediately after committing locally.
- **Remote & Push Status:** **No remote configured (`OD-002` open). Not pushed.** No remote URL was invented and no force-push was executed.

---

## 9. Known Limitations & Open Decisions

1. **Bundle size advisory (non-blocking):** JS bundle is `652.05 kB` raw (`182.94 kB` gzip), triggering Rollup's `>500 kB` warning. Candidate for `manualChunks` splitting in M3/M7.
2. **Test stderr noise (non-blocking):** React `act(...)` warnings logged during `tripsAndFriendsUi.test.tsx` async refreshes; can be tidied in a follow-up test polish pass.
3. **Manual browser/mobile testing pending:** Real browser IndexedDB reopen persistence and mobile layout check remain recommended once hosted or run interactively.
4. **Open decisions:**
   - `OD-002`: GitHub remote configuration & Vercel link (needed before remote push/deploy).
   - `OD-003`: `SINGLE_TRIP` restore mode policy (before M6).
   - **`OD-006` (New):** Formalize `backup-format-v2.schema.json` (adding `tripFriends`, `Trip.description`, `Trip.currencyExponent`, nullable `Trip.startDate`, and global `friends` with v1 import compatibility) before M6.
   - **`OD-007` (New):** Trip archiving/deletion lifecycle policy (omitted from M2 UI per owner direction; `Trip.archivedAt` column preserved).

---

## 10. Evidence That M3+ Features Were Not Implemented

- Zero expense creation/editing/listing forms or repositories (`ExpenseRepository` remains interface-only).
- Zero expense participant assignment UI, equal/custom split calculators, or balance engines.
- Zero settlement recording forms, UPI intent launchers, reports/charts, backup export/import UI, cloud sync, auth, or push notifications.
- `Expenses`, `Balances`, `Settlements`, `Reports & Charts`, and `Backup & Restore` navigation routes continue to display honest *Scheduled for M3–M6* placeholders.

---

## Stop Condition

**M2 is complete and ready for independent ChatGPT review and owner acceptance.**  
**M3 — Expense Management has NOT been started.**
