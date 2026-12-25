# Testing Strategy — Smart Split Bills (Web-First)

**Status:** M0 Baseline (Option B)

Our definition of done requires **verifiable evidence from executed tests**—not just checking that screens appear to render.

---

## 1. Test Frameworks (Web-First & Future Capacitor)

| Test Layer | Tooling | Purpose |
|---|---|---|
| Documentation & Backup Schema | `python3 scripts/validate-docs-and-schema.py` | Required files, internal links, Draft 2020-12 schema, semantic rules |
| Pure Domain & Financial Invariants | **Vitest** (Node environment — zero DOM/React/Dexie deps) | Money parsing, splits, balances, settlement suggestions, dates, UPI URI builder |
| IndexedDB / Repository Integration | **Vitest** + **`fake-indexeddb`** | Multi-trip isolation, transactions, rollback on error, migrations, backup round-trips |
| UI & Component Flows | **Vitest** + **React Testing Library** | Fast expense entry, payer/participant independence, custom mismatch errors, confirmations |
| End-to-End / Responsive *(M7)* | **Playwright** *(Web)* + **Real Android device** *(Capacitor)* | Browser refresh persistence, offline mode, mobile layout, UPI intent handoff |

---

## 2. Test Pyramid

### 2.1 Unit Tests (`tests/unit/`, `tests/financial/`)
- Minor-unit string parsing & formatting (INR paise; extra decimals rejected)
- Equal split algorithm (even & uneven remainders, deterministic code-unit `friendId` ordering)
- Custom split validator (exact match, ±1 paisa rejection, `0` and negative rejected, duplicates rejected)
- Net balance formula & trip zero-sum check (including randomized property-style sequences)
- Suggested settlement greedy solver (deterministic tie-breaks, settled trips)
- Date-only `YYYY-MM-DD` validation & local-date default (explicitly asserting no UTC shift)
- UPI URI builder & URL-encoding safety
- Backup JSON serializer, schema validator, and semantic referential validator

### 2.2 Integration Tests (`tests/integration/`)
- Trip & friend CRUD + strict multi-trip isolation (zero cross-trip leakage)
- Friend archival preserves historical expenses & balances
- Atomic expense creation (expense + participants committed together)
- Atomic expense edit (amount, payer, participants, split method; full rollback on injected failure)
- Soft delete excludes expense/settlement from balances and reports while preserving audit record
- Settlement recording updates balances once; duplicate detection works
- Non-destructive Dexie migrations (`v1 → vN`) on populated fixtures
- Backup export → wipe → import round-trip preserves exact minor units, dates, archive/delete flags
- Invalid/future-version backup rejection leaves existing IndexedDB data untouched

### 2.3 UI / Journey Tests
- Create trip → add friends → record equal & custom expenses → verify balances & legend
- Payer excluded from participants → verify sign convention (`To receive` / `Owes` / `Settled`)
- Edit historical expense (amount & remove participant) → confirm explicit reallocation required
- Select historical date before trip start date
- Record settlement → verify balance update; click UPI handoff → verify NO settlement auto-created
- Export backup → preview invalid/valid backup → confirm replacement restore

---

## 3. Mandatory 20 Edge-Case Matrix

| # | Edge Case | Expected Result | Target Milestone |
|---|---|---|---|
| 1 | One participant | Single participant gets 100% of `totalAmountMinor` | M3 / M4 |
| 2 | Many participants (e.g., 17 friends, `10000` paise) | Sum == `10000`; first `r` code-unit-sorted `friendId`s get `+1` paisa | M4 |
| 3 | Payer excluded from participants | Payer `+T`, participants sum to `-T`, net sum `0` | M3 / M4 |
| 4 | Payer included in participants | Payer `+(T - payerShare)`, net sum `0` | M3 / M4 |
| 5 | Uneven equal split (`10001` ÷ 3) | `[3334, 3334, 3333]` deterministically by `friendId` asc | M4 |
| 6 | Custom split with 1 paisa mismatch | Rejected with exact `±₹0.01` delta; no silent adjustment | M3 / M4 |
| 7 | Zero amount (`0` paise) | Rejected for expenses, custom shares, and settlements | M3 / M4 |
| 8 | Negative amount (`-500` paise) | Rejected for expenses, custom shares, and settlements | M3 / M4 |
| 9 | Very large amount (`99999999999` paise) | Safe integer preserved; zero precision loss or overflow | M4 |
| 10 | Expense edited after settlement activity | Balances recalculate cleanly; existing settlement untouched | M4 / M5 |
| 11 | Friend archived after historical expenses | Historical expenses & balances unchanged; badged Archived | M2 / M4 |
| 12 | Duplicate settlement attempt | UI warning + idempotency check prevents accidental double entry | M5 |
| 13 | Interrupted / failed IndexedDB write | `db.transaction('rw', ...)` aborts; zero partial rows | M3 / M6 |
| 14 | Invalid backup (bad schema, broken FK, wrong sum) | Rejected cleanly with reason; existing data untouched | M6 |
| 15 | Empty trip (0 friends, 0 expenses, 0 settlements) | Total spent `0`, clean empty state, charts render safely | M2 / M5 |
| 16 | Expense dated before trip start date | Allowed and displayed accurately with zero UTC shift | M3 |
| 17 | Browser refresh during normal use (Web) | Data persists in IndexedDB with zero loss | M1 / M7 |
| 18 | Capacitor Android app restart | Data persists in WebView IndexedDB with zero loss | M7 |
| 19 | Offline operation | All CRUD, balance, report, and backup flows work offline | M7 |
| 20 | Export/import on a second device (Web ↔ Android) | Exact round-trip fidelity; zero rounding or date shift | M6 / M7 |

---

## 4. Reporting Standards (Zero Hidden Tests)

Every milestone report MUST list exact counts from executed test output:
- **Executed**, **Passed**, **Failed**, **Skipped**, **Blocked** (never hide skipped or blocked tests).
