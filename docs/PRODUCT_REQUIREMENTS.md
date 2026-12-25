# Product Requirements — Smart Split Bills

**Status:** M0 Baseline  
**Source:** Master Project Blueprint (`public/assets/aistudio/Paste_December_25__2026_-_4_41AM_acf5f847`)  
**Philosophy:** *One manager. Multiple friends. One trustworthy trip ledger.*

---

## 1. Product Vision & User Model

Smart Split Bills is a simple, offline-first shared-expense manager for trips and outings.

- **Single Trip Manager (MVP):** One person manages all trips, friends, expenses, settlements, and backups on their device.
- **No Friend Accounts (MVP):** Friends do not sign up, log in, or install the app in the MVP.
- **Fast Entry:** Recording a typical expense must take only a few seconds.
- **Trustworthy Accounting:** Accuracy, determinism, and historical data preservation take priority over decorative features.

---

## 2. Confirmed Owner Decisions

| ID | Area | Confirmed Decision |
|---|---|---|
| CD-01 | Platform | Both Android and Web |
| CD-02 | Initial data protection | Local database and manual backup |
| CD-03 | Future data protection | Automatic backup / cloud capabilities later |
| CD-04 | User model | One trip manager; friends do not require accounts |
| CD-05 | Trip model | Multiple independent trips supported |
| CD-06 | Expenses | Payer and participants are independently selectable |
| CD-07 | Expense editing | Amount, payer, date, and participants must be editable |
| CD-08 | Expense dates | Historical dates supported; default to today's local date |
| CD-09 | Settlements | Track explicit payments between friends |
| CD-10 | Payment assistance | UPI / mobile-money payment handoff where available |
| CD-11 | Reports | Balances, settlement summaries, and expense charts |
| CD-12 | Delivery approach | Incremental milestone-based implementation |
| CD-13 | Documentation | Markdown reports for every milestone |
| CD-14 | Source control | GitHub; attempt safe automatic push after each authorized commit |

---

## 3. MVP Functional Requirements

### FR-1: Trip Management
- Create a trip with name, configurable currency (default `INR`), start date (`YYYY-MM-DD`), and optional end date (`YYYY-MM-DD`).
- Edit trip details.
- List all trips (distinguishing active vs. archived).
- Open an existing trip.
- Archive a completed trip without deleting historical data.
- Each trip owns an isolated set of friends, expenses, and settlements.

### FR-2: Friend Management
- Add a friend by display name within a specific trip.
- Edit a friend's display name.
- View active and archived friends in a trip.
- Archive a friend when no longer active in new expenses.
- **Constraints:**
  - Never permanently delete a friend who has historical expense, participant, or settlement records.
  - Archiving a friend must never alter historical expense participation or balances.
  - Never automatically merge two friend identities.

### FR-3: Expense Management
- Required fields: title/description, total amount (positive integer minor units), currency code (must match trip currency in MVP), payer friend, expense date (`YYYY-MM-DD`), participating friends (at least 1), split method (`EQUAL` or `CUSTOM`).
- Optional fields: category, notes.
- Actions: add, edit (amount, payer, participants, date, split method, category, notes), delete with confirmation, view expense history and detail.
- **Payer independence:** The payer does **not** have to be a participant (e.g., Friend A pays for a taxi shared only by B, C, and D).
- **Atomicity:** Editing an expense updates the expense row and all participant share rows in a single atomic transaction.

### FR-4: Expense & Trip Dates
- Default expense date to the device's current **local** calendar date.
- Allow selecting historical dates, including dates **before** the trip start date.
- Store date-only values as `YYYY-MM-DD` strings.
- Never convert date-only values to UTC timestamps (avoids timezone day-shift bugs).

### FR-5: Expense Splitting
- **Equal split (`EQUAL`):** Integer division with deterministic remainder allocation (see `docs/FINANCIAL_RULES.md`).
- **Custom amount split (`CUSTOM`):** Manager enters exact minor-unit amounts per participant; sum must equal total exactly. Invalid splits are rejected — never silently adjusted.
- **Deferred (M8+):** Percentage split, weighted/shares split, selective split presets.

### FR-6: Balance Dashboard
- Per friend: total paid, total expense share, total settlements sent, total settlements received, net balance, amount owed, amount to receive.
- Clear UI legend explaining sign convention:
  - **Positive (`+`):** To receive (group owes friend).
  - **Negative (`−`):** Amount owed (friend owes group).
  - **Zero (`0`):** Settled.
- Trip-wide invariant display: sum of all friends' net balances equals `0`.

### FR-7: Settlements
- Record an explicit payment between two distinct friends in the same trip.
- Fields: paying friend (`fromFriendId`), receiving friend (`toFriendId`), positive amount (minor units), settlement date (`YYYY-MM-DD`), optional payment method, optional reference, optional note.
- Prevent accidental duplicates via confirmation dialog and idempotency/transaction safeguards.
- **Critical rule:** Opening a UPI payment link must **never** automatically record or confirm a settlement.

### FR-8: UPI & Payment Assistance
- Display payment instructions clearly (amount, recipient, trip reference).
- Generate/launch supported UPI payment intent (Android intent / URI link) where available and when receiver payment identifier is explicitly provided by the manager (not stored as banking credentials or PIN).
- Copy formatted payment instructions to clipboard.
- Share payment reminder via OS/Web share sheet.
- Clearly label handoff as *not proof of payment*. Automatic bank reconciliation is out of MVP scope.

### FR-9: Expense Reports & Charts
- Total trip spending.
- Spending by category.
- Spending by friend (paid vs. share).
- Expense history timeline.
- Individual contribution summary.
- Settlement summary (recorded + suggested minimum-transfer directions derived from net balances).
- Outstanding balances.
- All charts and totals must be derived dynamically from the ledger, never stored as authoritative cached totals.

### FR-10: Notifications & Reminders
- **MVP:** In-app display of outstanding balances and manual sharing of payment reminders. Do **not** promise push notifications to friends without accounts/registered devices.
- **Future (M8+):** Manager-device reminders, registered friend notifications, cloud push.

### FR-11: Manual Backup & Restore
- Export a single trip or all manager data to versioned JSON (`backup-format-v1`).
- Import backup: validate full file first (schema version, structure, foreign keys, monetary totals, currencies), display preview summary, require explicit confirmation with replacement warning, restore transactionally.
- Reject invalid/unsupported backups cleanly without touching existing data.
- Automatic merging is **out of MVP scope**.

---

## 4. Non-Functional Requirements

- **Accuracy:** Zero floating-point math in domain financial logic.
- **Durability & Atomicity:** Transactional writes for expense + participant edits and backup restores.
- **Offline-first:** All MVP features work without network connectivity (except external UPI app execution and sharing).
- **Accessibility:** Readable typography, clear positive/negative labels (not color-only), minimum `48dp` interactive touch targets on Android.
- **Responsive UI:** Works cleanly across compact phones and larger screens (tablets/desktop web when Web target is implemented).
- **Performance:** Smooth scrolling and fast balance calculation for trips with hundreds of expenses.

---

## 5. Explicit MVP Non-Goals (M8+ Candidates)

The following are **excluded** from MVP unless explicitly approved by the owner:
- Cloud backup and automatic cross-device sync
- Manager authentication and multi-manager editing
- Friend accounts and friend-facing views
- Push notifications
- Live payment provider APIs / bank reconciliation
- Percentage or weighted splits
- Multi-currency conversion within a single trip
- Receipt photo attachments / OCR
- Recurring expenses
- Automatic backup merging
- AI / LLM assistant features
