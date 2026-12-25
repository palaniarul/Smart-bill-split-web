# Smart Split Bills — M3–M5 Independent Verification Audit

**Audit Date:** 2026-12-24  
**Audit Mode:** Strictly read-only verification (zero source, configuration, schema, or test files modified).  
**Dexie Schema Version:** `v2` (unchanged).  
**M6+ Status:** Not started (`BackupRepository` exists only as a TypeScript interface in `src/data/repositories/interfaces.ts:106-110`).

---

## 1. Executive Summary

The M3 (Expense Management), M4 (Financial Engine & Balances), and M5 (Settlements, Payment Handoff & Reports) implementations are architecturally clean, strictly isolated in `src/domain/`, and pass TypeScript strict checking (`tsc --noEmit`), Vite production build, domain-isolation checks, and targeted read-only verification probes. No M6+ implementation has leaked in, and Dexie remains at schema v2.

However, this independent audit identified **1 High-severity cross-milestone defect** (trip currency/exponent can still be edited after expenses/settlements exist), **3 Medium-severity defects/gaps** (no settlement edit UI/method, `activeExpenseCount` / `averageExpenseMinor` mismatch on corrupted currency records, and `DexieExpenseRepository.saveAtomic` / `DexieSettlementRepository.save` validation gaps), plus several **Low-severity** edge cases. Additionally, **real IndexedDB integration tests, Vitest, ESLint, and Prettier are BLOCKED** in this container because those packages are not installed.

---

## 2. Repository and Commit Details

- **Result:** **BLOCKED** (Git metadata unavailable in container) / **PASS** (milestone files & schema)
- **Evidence:**
  - `.git` directory check: `NO .git directory present in /app/applet` — exact branch, commit hash, and `git status` could **not** be independently verified from this workspace.
  - Prior reports present in `docs/reports/`: `M0_ANDROID_TEMPLATE_BASELINE_REPORT.md`, `M0_CORRECTION_REVIEW_REPORT.md`, `M0_DOCUMENTATION_BASELINE_REPORT.md`, `M1_APPLICATION_FOUNDATION_REPORT.md`, `M1_FINAL_VERIFICATION_REPORT.md`, `M2_TRIP_AND_FRIEND_MANAGEMENT_REPORT.md`, `M3_EXPENSE_MANAGEMENT_REPORT.md`, `M4_FINANCIAL_ENGINE_AND_BALANCES_REPORT.md`, `M5_SETTLEMENTS_AND_REPORTS_REPORT.md`, `REPORT_TEMPLATE.md`.
  - Dexie schema (`src/data/database/schema.ts:15`): `CURRENT_SCHEMA_VERSION = 2`. No v3 migration exists.
  - M6 check: `grep` for `DexieBackupRepository|BackupRepository|exportAll|exportTrip|restoreAllAtomic` matched **only** the pre-existing interface definition at `src/data/repositories/interfaces.ts:106-110`.
- **Severity:** **Medium** (Git provenance cannot be confirmed in this container).

---

## 3. M3 Expense Management Findings

### A. Expense Creation
- **Independent payer & participants / payer excluded:** **PASS** — `src/domain/expenses/moneyAndSplits.ts:394-516` (`validateExpenseInput`), `src/features/expenses/ExpenseForm.tsx:371-563`. Payer and participants are stored and validated independently. Confirmed in probe Scenario 6 (`fA` paid `10000`, participants `[fB, fC]` → `fA = +10000`).
- **Integer minor units & no float currency math:** **PASS with Low note** — `parseAmountToMinor` uses `BigInt` (`src/domain/expenses/moneyAndSplits.ts:106-124`), `formatMinorAmount` uses `BigInt` (`lines 161-177`). *Low note:* `computeEqualSplitShares` line 229 uses `Math.floor(totalAmountMinor / count)` (exact for safe integers up to `MAX_AMOUNT_MINOR`, though `BigInt` division would match the rest of the file).
- **Equal split remainder allocation:** **PASS** — `compareFriendIds` (`a < b ? -1 : a > b ? 1 : 0`) at `src/domain/expenses/moneyAndSplits.ts:55-59`, applied in `computeEqualSplitShares` (`lines 215-240`). Verified at `MAX_AMOUNT_MINOR - 1` across `['f-c','f-a','f-b']` → `f-a: 33333333333, f-b: 33333333333, f-c: 33333333332`.
- **Custom shares strictly positive & exact sum:** **PASS** — `validateCustomSplitShares` (`src/domain/expenses/moneyAndSplits.ts:283-348`). Zero share rejected (`PROBE zero custom share rejected: PASS`). ±1 minor-unit delta rejected explicitly.
- **Invalid amounts, participants, dates rejected:** **PASS with Low note** — `validateExpenseInput` rejects `0`, negative, `> MAX_AMOUNT_MINOR` (`99_999_999_999`), extra decimals, duplicates, empty participants, cross-trip friends, and invalid calendar dates (`2026-02-29` rejected; `2024-02-29` accepted). *Low note:* `parseAmountToMinor` line 73 runs `rawInput.trim().replaceAll(',', '')`, which silently accepts malformed grouping such as `"1,2,34"` → `123400` (`PROBE comma-quirk "1,2,34": {"ok":true,"amountMinor":123400}`).

### B. Expense Editing
- **Edit amount, payer, participants, date:** **PASS** — `src/features/expenses/ExpenseDetailView.tsx:68-94`, `src/data/repositories/dexieRepositories.ts:536-641` (`DexieExpenseRepository.update`). Historical archived friends remain selectable when already attached (`lines 572-593`).
- **Stale participant removal & atomic rollback:** **PASS (code inspection)** / **NOT VERIFIED (live IndexedDB)** — Lines 631–633 update `expenses`, delete existing `expenseParticipants` for `expenseId`, and `bulkAdd` replacements inside one `db.transaction('rw', [...])`. Live rollback execution against IndexedDB is blocked without `fake-indexeddb` / browser automation.

### C. Expense Deletion & Restoration
- **Soft deletion preserves history / excludes from balances & reports / restore:** **PASS** — `DexieExpenseRepository.softDelete` (`lines 643-661`) and `restore` (`lines 663-680`) are idempotent when called repeatedly (`if (existing.deletedAt !== null) return existing;`). Verified via domain probes (`totalSpentMinor: 0`, `deletedExpenseCount: 1`, `categoryTotalMinor: 0`, restored `totalSpentMinor: 10000`).

### D. Date Handling
- **YYYY-MM-DD local dates, pre-trip historical dates, no UTC shift:** **PASS** — `isValidLocalDateString` (`src/domain/validation/guards.ts:50-64`) and `getTodayLocalDate` (`lines 73-79`) use local `getFullYear()/getMonth()/getDate()`. Pre-trip date `2026-10-15` accepted for trip starting `2026-12-01` (`PROBE calendar date validation: PASS`).

---

## 4. M4 Financial Engine Findings

- **Formula & Sign Convention:** **PASS** — `src/domain/balances/balanceEngine.ts:346-362`:
  `netBalanceMinor = (totalPaidMinor - totalShareMinor) + (settlementsSentMinor - settlementsReceivedMinor)`.
  `> 0` → `TO_RECEIVE` (`+`), `< 0` → `OWES` (`−`), `=== 0` → `SETTLED`.
- **Deleted expenses & settlements excluded:** **PASS** — Lines 176–179 and 270–273 skip `deletedAt !== null` while counting them in `deletedExpenseCount` / `deletedSettlementCount`.
- **Archived friends with historical balances & zero-activity friends:** **PASS** — Lines 151–159 and 142–147 retain archived and zero-activity friends cleanly (`isArchived: true`, `SETTLED`). Verified in Probe Scenario 6+7.
- **Share sum, zero-sum, receivables = payables invariants:** **PASS** — Verified at `lines 405-421` (`shareSumMatchesExpenseTotal`, `paidSumMatchesShareSum`, `netBalanceSumIsZero`, `receivablesMatchPayables`, `settlementConservationHolds`).
- **Source-ledger derivation (no stored duplicate totals):** **PASS** — Zero balance fields exist on `Trip`, `Friend`, `Expense`, or `Settlement` in `src/domain/entities/types.ts`.
- **No floating-point arithmetic & safe-integer guards:** **PASS** — Every addition/subtraction uses `safeAdd` / `assertSafeIntegerResult` (`src/domain/validation/guards.ts:81-86`). Unsafe integer throws `RangeError` (`PROBE safe-integer RangeError guard: PASS`).
- **Defect — `activeExpenseCount` / `activeSettlementCount` incremented before validation skips:** **FAIL** — **Medium**  
  - File: `src/domain/balances/balanceEngine.ts:181, 275`  
  - Evidence: `activeExpenseCount += 1` executes before checking currency mismatch / invalid amount / missing participants, and `activeSettlementCount += 1` executes before checking currency mismatch / self-settlement / invalid amount. In our read-only probe with 1 valid INR expense (`10000`) + 1 mismatched USD expense (`500`), `balanceSummary.activeExpenseCount` was `2`, `totalSpentMinor` was `10000`, and `computeTripReports().averageExpenseMinor` became `5000` instead of `10000` (while `invariants.allPassed` properly returned `false`).

---

## 5. M5 Settlement Findings

### A. Settlement Creation
- **Distinct valid friends, positive integer minor units, approved limits (`1..99_999_999_999`), `RECORDED` status only:** **PASS** — `validateSettlementInput` (`src/domain/settlements/settlementEngine.ts:72-149`), `DexieSettlementRepository.create` (`src/data/repositories/dexieRepositories.ts:752-795`). Status is hardcoded to `'RECORDED'` (`ASSUMP-003`).
- **Duplicate warnings & idempotent client-generated UUID:** **PASS** — `findDuplicateSettlements` (`src/domain/settlements/settlementEngine.ts:162-175`) ignores soft-deleted entries and matches `[tripId, fromFriendId, toFriendId, amountMinor, settlementDate]`. UI requires explicit checkbox acknowledgment before submitting duplicates (`src/features/settlements/SettlementsPanel.tsx:644-670`). `DexieSettlementRepository.create` returns the existing row if `idempotencyId` already exists inside the transaction (`lines 759-764`).
- **Failed saves do not create partial records:** **PASS (code inspection)** — Single-table write inside `db.transaction('rw', [...])` after all validation passes.

### B. Settlement Editing, Deletion & Restoration
- **Soft deletion & restoration:** **PASS** — `DexieSettlementRepository.softDelete` and `restore` (`src/data/repositories/dexieRepositories.ts:835-872`) are idempotent and preserve history. UI uses `ConfirmDialog` (`src/features/settlements/SettlementsPanel.tsx:766-783`).
- **Settlement editing:** **FAIL (Not Implemented)** — **Low/Medium** (note: `docs/ROADMAP.md:77` scopes M5 as *"Record/list/soft-delete settlements"*, whereas the audit prompt asks to check editing). There is no `update()` method on `SettlementRepository` and no edit UI in `SettlementsPanel.tsx`.

### C. Payment Handoff
- **UPI link restricted to INR + valid VPA + encoded details:** **PASS with Low findings** — `buildUpiPaymentLink` (`src/domain/settlements/settlementEngine.ts:278-292`) returns `null` for non-INR currency, invalid VPA, or invalid amount, and builds `am` with `formatMinorToInputString`.  
  - *Low finding 1:* `URLSearchParams` encodes spaces as `+` rather than `%20` (`upi://pay?pa=asha%40okicici&pn=Asha+Kumar&am=123.45&cu=INR&tn=Goa+Trip+2026`). Some mobile UPI apps render `+` literally.  
  - *Low finding 2:* `BASIC_UPI_VPA_REGEX` (`line 258`) allows consecutive dots (`PROBE VPA double-dot "a..b@okicici": true`) and disallows digits in the PSP suffix (`PROBE VPA digit PSP "asha@okicici1": false`).
- **Never auto-confirms / never auto-creates settlement:** **PASS** — `Pay via UPI` is a plain `<a href={upiLink}>` (`src/features/settlements/SettlementsPanel.tsx:445-452`). Copy/Share handlers never invoke `onCreateSettlement`.
- **Reminders expose no unnecessary personal info:** **PASS** — Probe output: `Hi Bala, please settle ₹50.00 to Asha for "Audit Trip". Payment details: asha@okicici.` Only trip name, display names, amount, and optional public payment handle are included; credential patterns (PIN/OTP/CVV/password) are blocked at entry (`src/domain/validation/guards.ts:23-24, 92-94`).

---

## 6. M5 Reports and Charts Findings

- **Category, friend contribution, settlement & outstanding reconciliation:** **PASS** — `src/domain/reports/tripReports.ts:78-176` (`computeTripReports`) derives friend/settlement/outstanding rows directly from `calculateTripBalances`, and computes `categoryTotalMatchesSpend = (categoryTotalMinor === balanceSummary.totalSpentMinor)`.
- **Archived friends & deleted records:** **PASS** — Archived friends retain history with `Archived` badge (`ReportsPanel.tsx:310-314, 373`). Deleted expenses/settlements are excluded.
- **Charts agree with underlying data:** **PASS** — `ReportsPanel.tsx` renders SVG `<rect>` widths from `BigInt(value) * 1000n / BigInt(maxValue)` using the exact same `report.categories` and `report.friends` arrays displayed alongside them. Zero inline CSS `style` attributes.
- **Empty trips / zero-activity cases:** **PASS** — Confirmed via standalone probe (`totalSpentMinor: 0`, `categoryTotalMinor: 0`, `averageExpenseMinor: 0`, `largestExpenseMinor: 0`, `categoryTotalMatchesSpend: true`).
- **Notes (Low):** `shareBasisPoints` uses BigInt floor truncation, so equal thirds sum to `9999` (`33.3% × 3 = 99.9%`). `averageExpenseMinor` is affected by the `activeExpenseCount` issue noted in Part 4 if invalid-currency expenses ever exist.

---

## 7. Cross-Milestone Integration Findings

*Executed via pure domain read-only probe (`npx tsx`, no user DB touched). Live browser/IndexedDB persistence could not be executed in this container.*

| # | Scenario | Result | Evidence |
|---|---|---|---|
| 1 | Create expense, edit amount & participants | **PASS** (domain) | `PROBE Scenario 1: PASS` (`fA: 3000, fB: 1000, fC: 0, fD: -4000`, `allPassed: true`) |
| 2 | Soft-delete expense excludes from balances & category reports | **PASS** (domain) | `PROBE Scenario 2+3: PASS` (`totalSpentMinor: 0`, `categoryTotalMinor: 0`) |
| 3 | Restore expense returns exact single impact | **PASS** (domain) | `PROBE Scenario 2+3: PASS` (`totalSpentMinor: 10000`, `fA: 10000`) |
| 4 | Record settlement updates both balances | **PASS** (domain) | `PROBE Scenario 4+5: PASS` (`fA: 5000, fB: 0, fC: -5000`) |
| 5 | Delete & restore settlement | **PASS** (domain) | `PROBE Scenario 4+5: PASS` (`totalSettlementsMinor: 0`, `deletedSettlementCount: 1`) |
| 6 | Expense where payer is not a participant | **PASS** (domain) | `PROBE Scenario 6+7: PASS` (`fA: +10000`) |
| 7 | Archived friend with historical records | **PASS** (domain) | `PROBE Scenario 6+7: PASS` (`fC: -5000, isArchived: true`) |
| 8 | Uneven splits & settlements reconcile to zero | **PASS** (domain) | `PROBE Scenario 8: PASS` (2 suggested transfers reach exact `0` for all friends) |
| 9 | Near `MAX_AMOUNT_MINOR` & safe-integer boundaries | **PASS** (domain) | `MAX_AMOUNT_MINOR` accepted, `MAX+1` rejected, `formatMinorAmount(MAX_SAFE_INTEGER + 2)` throws `RangeError` |
| 10 | Refresh app & reopen trip (IndexedDB persistence) | **NOT VERIFIED / BLOCKED** | No browser automation or `fake-indexeddb` available in container |

---

## 8. Database Atomicity and Integrity

- **Dexie schema v2 intact & non-destructive:** **PASS** — `src/data/database/schema.ts:15, 51-61, 100-136`. No `delete()`, `clear()`, or version bumps.
- **Expense + participant write atomicity:** **PASS (code inspection)** — `DexieExpenseRepository.create`, `update`, and `saveAtomic` wrap `expenses` and `expenseParticipants` inside `this.db.transaction('rw', [...])`.
- **Settlement write atomicity:** **PASS (code inspection)** — `DexieSettlementRepository.create`, `softDelete`, `restore`, and `save` use `this.db.transaction('rw', [...])`.
- **Live rollback verification:** **BLOCKED** — `fake-indexeddb` is not installed (`node_modules` check returned `None installed`).
- **Defect 1 (High) — Trip currency/exponent mutable after ledger records exist:** **FAIL**  
  - Files: `src/data/repositories/dexieRepositories.ts:104-131` (`DexieTripRepository.update`), `src/features/trips/TripForm.tsx:194-293`  
  - Evidence: Editing a trip allows changing `currencyCode` and `currencyExponent` even when expenses/settlements already exist on that trip. Existing entries are **not** converted (nor should they be), which immediately triggers currency mismatch errors in `calculateTripBalances` and drops them from `computeTripReports` category totals.
- **Defect 2 (Medium) — Incomplete validation in `saveAtomic` / `save` methods:** **FAIL**  
  - `DexieExpenseRepository.saveAtomic` (`dexieRepositories.ts:682-716`) validates custom share sum only; it does not validate `expense.currencyCode === trip.currencyCode`, `expense.payerFriendId` membership, `participant.friendId` membership, or `expenseDate`.
  - `DexieSettlementRepository.save` (`dexieRepositories.ts:874-919`) allows inserting a brand-new settlement referencing an archived trip friend (unlike `create()`, which blocks archived friends on new settlements).

---

## 9. Automated Test Results

| Command / Tool | Status | Exit Code | Output / Notes |
|---|---|---|---|
| `npx tsc --noEmit` | **PASS** | `0` | Zero TypeScript errors |
| `npx vite build` | **PASS** | `0` | `✓ 1691 modules transformed`, `✓ built in 710ms`. Warnings: `__dirname` deprecation in `vite.config.ts:23` and main chunk `769.45 kB > 500 kB`. |
| Domain isolation grep (`src/domain`) | **PASS** | `0` | Zero UI/DB/framework imports and zero browser globals |
| `python3 scripts/validate-docs-and-schema.py` | **FAIL** | `1` | **11/13 passed, 2 failed:** missing `.github/workflows/ci.yml` & `.githooks/post-commit`, and `metadata.json` flagged as Android template artifact (container baseline artifacts). All JSON Schema & semantic backup checks passed. |
| `vitest` (unit + integration suites) | **BLOCKED** | N/A | Not installed in container |
| `eslint` | **BLOCKED** | N/A | Not installed in container |
| `prettier` | **BLOCKED** | N/A | Not installed in container |
| Read-only `npx tsx` probes (manual audit check, **not** a Vitest substitute) | Executed | `0` | Confirmed findings documented above |

---

## 10. Security and Privacy Findings

- **No unsafe HTML/eval/popups/network calls:** **PASS** — `grep` for `fetch(`, `XMLHttpRequest`, `axios`, `WebSocket`, `EventSource`, `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `eval(`, `new Function`, `window.open`, `window.alert`, `console.log`, `console.debug`, `localStorage`, `sessionStorage` returned `NONE FOUND` across `src/`.
- **Payment handle credential guard:** **PASS** — `looksLikeSensitiveCredential` blocks PIN/MPIN/OTP/password/passcode/CVV/CVC patterns (`src/domain/validation/guards.ts:23-24, 92-94`).
- **UPI URI construction:** **PASS with Low note** — Uses `upi://pay?` with `URLSearchParams` (no injection vector; length-bounded `pn` ≤ 60, `tn` ≤ 80). See Low note in Part 5C regarding `+` vs `%20` and VPA regex strictness.
- **No external APIs or unintended backup/sync code:** **PASS**.
- **Safe React rendering:** **PASS** — User-provided names, descriptions, references, and notes are rendered solely as escaped JSX text.

---

## 11. Defects and Risks

| ID | Severity | Status | Location | Summary |
|---|---|---|---|---|
| **DEF-1** | **High** | Open | `src/data/repositories/dexieRepositories.ts:104-131`, `src/features/trips/TripForm.tsx:194-293` | Editing an existing trip allows changing `currencyCode` / `currencyExponent` after expenses or settlements exist, silently breaking ledger reconciliation and reports. |
| **DEF-2** | **Medium** | Open | `src/domain/balances/balanceEngine.ts:181, 275` | `activeExpenseCount` / `activeSettlementCount` increment before skipping invalid/mismatched-currency entries, skewing `averageExpenseMinor` in `tripReports.ts`. |
| **DEF-3** | **Medium** | Open | `src/data/repositories/dexieRepositories.ts:682-716, 874-919` | `DexieExpenseRepository.saveAtomic` skips currency/date/FK validation, and `DexieSettlementRepository.save` does not block archived friends on new inserts (unlike `create`). |
| **DEF-4** | **Medium** | Open | `src/features/settlements/SettlementsPanel.tsx`, `src/data/repositories/interfaces.ts` | No settlement edit UI or `update()` method (note: M5 roadmap only requires record/list/soft-delete; flagged if editing is desired). |
| **DEF-5** | **Low** | Open | `src/domain/settlements/settlementEngine.ts:258, 284` | `URLSearchParams` emits `+` instead of `%20` in `upi://pay` links; `BASIC_UPI_VPA_REGEX` accepts consecutive dots (`a..b@okicici`) and rejects digit PSP suffixes. |
| **DEF-6** | **Low** | Open | `src/domain/expenses/moneyAndSplits.ts:73, 229` | `replaceAll(',', '')` accepts malformed comma grouping (`"1,2,34"` → `123400`); `Math.floor(total / count)` uses JS division instead of `BigInt` (exact within safe range). |
| **DEF-7** | **Low** | Open | `src/features/expenses/ExpenseDetailView.tsx:51`, `src/features/trips/TripDetailView.tsx:186` | Unguarded `.reduce` sum in display helper; stale UI note still reads *"arrive in milestones M4–M5"*; invalid `#/*/trip/<missing>` hash renders selector without explicit "Trip not found" notice; `copiedKey` timeout in `SettlementsPanel.tsx` lacks unmount cleanup. |
| **DEF-8** | **Low** | Open | `vite.config.ts:23` | Vite warns on `__dirname` (future native config loader) and chunk size `769.45 kB`. |

---

## 12. Missing or Blocked Verification

- **Git provenance:** No `.git` directory in container — branch, commit hash, and uncommitted diff cannot be verified here.
- **Vitest unit & integration suites:** **BLOCKED** (not installed).
- **`fake-indexeddb` / real IndexedDB persistence & rollback tests (including Scenario 10 refresh persistence):** **BLOCKED** (not installed; no headless browser tool available).
- **ESLint & Prettier:** **BLOCKED** (not installed).
- **Docs/schema validator:** Exit code `1` due to missing `.github/workflows/ci.yml`, `.githooks/post-commit`, and container-level `metadata.json`.

---

## 13. M3–M5 Acceptance Recommendation

### Final Verdicts
- **A. M3 Expense Management:** **PASS WITH MINOR NOTES** (core splitting, payer independence, dates, soft-delete/restore are solid; `DEF-1` affects trip currency immutability, `DEF-3` / `DEF-6` are hardening items).
- **B. M4 Financial Engine and Balances:** **PASS WITH CONDITIONS** (exact formula, sign convention, zero-sum invariants, and safe-integer guards pass; fix `DEF-2` counter increment timing).
- **C. M5 Settlements and Payment Handoff:** **PASS WITH MINOR NOTES** (validation, duplicate warning, idempotency, soft-delete/restore, and non-auto-confirming UPI handoff are sound; address `DEF-5` UPI encoding/VPA regex and confirm whether `DEF-4` settlement editing is needed).
- **D. M5 Reports and Charts:** **PASS WITH CONDITIONS** (reconciles cleanly with ledger on valid trips; affected by `DEF-1` and `DEF-2` only on mismatched-currency trips).
- **E. M3–M5 Cross-Milestone Integration:** **PASS (Domain Logic) / BLOCKED (Live IndexedDB Refresh)** (Scenarios 1–9 passed in pure-domain probes; Scenario 10 requires real browser/IndexedDB verification).
- **F. Overall M3–M5 Readiness:** **CONDITIONAL PASS — Fix `DEF-1` (and ideally `DEF-2`/`DEF-3`) before starting M6.**

### Explicit Summary Statements
- **Safe to accept as-is?** **Not unconditionally** — accept conditionally after fixing **DEF-1** (lock trip `currencyCode`/`currencyExponent` when ledger entries exist) and **DEF-2** (increment `activeExpenseCount` / `activeSettlementCount` only after per-record validation passes), and running the blocked Vitest / IndexedDB / ESLint checks locally or in CI.
- **Must fix before M6:** **DEF-1** (High — prevents silent currency corruption across M3/M4/M5 and future M6 backups), **DEF-2** (Medium), and **DEF-3** (Medium — especially important before M6 backup import calls `saveAtomic`/`save`).
- **Blocked tests:** Vitest unit/integration suites, live IndexedDB rollback & refresh persistence (Scenario 10), ESLint, Prettier, and Git commit verification.
- **Dexie schema v2 unchanged?** **YES** — `CURRENT_SCHEMA_VERSION = 2` with zero migrations added.
- **Safe to proceed to M6 right now?** **Wait until DEF-1–DEF-3 are fixed and owner/ChatGPT signs off**, since M6 backup/restore directly relies on rock-solid trip-currency immutability and `saveAtomic` / `save` validation.

*Audit complete. M6 has not been started. Awaiting ChatGPT's independent review and owner approval.*
