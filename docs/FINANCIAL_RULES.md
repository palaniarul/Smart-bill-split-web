# Financial Rules & Invariants — Smart Split Bills

**Status:** Owner-Approved Baseline Policies (M0 Formal Sign-Off — 2026-12-24)  
**Priority:** CRITICAL — Zero tolerance for rounding drift, floating-point errors, or silent balance corruption.

---

## 1. Monetary Precision & Currency Representation

1. **Integer minor units only:** All monetary values in storage, domain calculations, and backup JSON are stored and computed as **safe integers** in the currency's minor unit.
   - For `INR` (exponent `2`): `₹125.50` → `12550` paise; `₹1.00` → `100` paise; `₹0.01` → `1` paisa.
   - Safe integer range in TypeScript/JSON: strictly within `[-9007199254740991, 9007199254740991]`. Individual expense and settlement amounts are strictly `>= 1` and `<= 99999999999` paise (`≈ ₹99.99 crore`, `ASSUMP-004`, owner-approved). All aggregate and intermediate arithmetic must be independently validated with `Number.isSafeInteger(...)`.
2. **No floating-point arithmetic:** Never use floating-point division or multiplication on currency amounts during splitting, summing, or balance calculation. Use `Math.trunc` / `Math.floor` only on validated non-negative safe integers, and guard every sum with `Number.isSafeInteger(...)`.
3. **Input parsing:** Convert decimal user input strings (e.g., `"125.5"`, `"125.50"`, `"125"`) to minor units using exact string parsing (integer part × `10^exponent` + right-padded fractional part). Reject inputs with more fractional digits than the currency supports (e.g., `"10.125"` for `INR`).
4. **Single currency per trip (MVP):** Every expense and settlement within a trip must use the trip's `currencyCode`. Default trip currency is `INR` (ISO 4217, `ASSUMP-006`, owner-approved). Cross-currency FX is deferred to M8+.

---

## 2. Sign Convention & Balance Formula

Use **one consistent sign convention** everywhere (domain engine, reports, charts, and UI):

| Value | Meaning | UI Wording |
|---|---|---|
| `netBalanceMinor > 0` | Friend is owed money by the group | **To receive** (`+₹X.XX`) |
| `netBalanceMinor < 0` | Friend owes money to the group | **Owes** (`−₹X.XX`) |
| `netBalanceMinor == 0` | Friend is completely settled | **Settled** (`₹0.00`) |

### Per-Friend Accounting Formula

For a given trip and friend $f$, considering only **non-deleted** (`deletedAt === null`) expenses and settlements:

- $\text{totalPaidMinor}(f) = \sum_{\substack{e \in \text{Expenses} \\ e.\text{payerFriendId} = f}} e.\text{totalAmountMinor}$
- $\text{totalShareMinor}(f) = \sum_{\substack{p \in \text{expenseParticipants} \\ p.\text{friendId} = f}} p.\text{shareAmountMinor}$
- $\text{settlementsSentMinor}(f) = \sum_{\substack{s \in \text{Settlements} \\ s.\text{fromFriendId} = f}} s.\text{amountMinor}$
- $\text{settlementsReceivedMinor}(f) = \sum_{\substack{s \in \text{Settlements} \\ s.\text{toFriendId} = f}} s.\text{amountMinor}$

$$\text{netBalanceMinor}(f) = \text{totalPaidMinor}(f) - \text{totalShareMinor}(f) + \text{settlementsSentMinor}(f) - \text{settlementsReceivedMinor}(f)$$

### Derived Display Fields
- $\text{amountToReceiveMinor}(f) = \max(0,\; \text{netBalanceMinor}(f))$
- $\text{amountOwedMinor}(f) = \max(0,\; -\text{netBalanceMinor}(f))$

### Trip-Level Zero-Sum Proof
- $\sum_f \text{totalPaidMinor}(f) = \sum_e e.\text{totalAmountMinor} = \sum_f \text{totalShareMinor}(f)$ (by Invariant 1)
- $\sum_f \text{settlementsSentMinor}(f) = \sum_s s.\text{amountMinor} = \sum_f \text{settlementsReceivedMinor}(f)$
- Therefore: $\sum_f \text{netBalanceMinor}(f) = 0$ identically.

---

## 3. Expense Splitting Policies

### 3.1 Equal Split (`EQUAL`)
Given `totalAmountMinor` ($T > 0$) and a non-empty list of unique participant `friendId`s ($n \ge 1$):

1. Base share: $q = \lfloor T / n \rfloor$ (integer floor division).
2. Remainder: $r = T - (q \times n)$, where $0 \le r < n$.
3. **Deterministic remainder policy (`ASSUMP-001` — owner-approved 2026-12-24):**
   - Sort unique participants by **`friendId` ascending** using deterministic code-unit comparison (`a < b ? -1 : a > b ? 1 : 0` — never `localeCompare`).
   - Assign `q + 1` minor units to the first `r` participants.
   - Assign `q` minor units to the remaining `n - r` participants.
   - Immune to checkbox tap order, friend renames, and locale differences.
4. **Worked example:** `10001` paise (`₹100.01`) split equally among `["f-a", "f-b", "f-c"]`:
   - $q = 3333$, $r = 2$.
   - Sorted: `f-a → 3334`, `f-b → 3334`, `f-c → 3333`.
   - Sum = `3334 + 3334 + 3333 = 10001` paise. Exact!

### 3.2 Custom Amount Split (`CUSTOM`)
Given `totalAmountMinor` ($T > 0$) and user-entered participant shares $(f_i, s_i)$:

1. Reject duplicate `friendId` entries.
2. Reject empty participant list ($n = 0$).
3. Reject zero or negative shares (`s_i <= 0`; `ASSUMP-002` — owner-approved 2026-12-24). If a friend owes nothing, uncheck them as a participant.
4. Require exact equality: $\sum_{i=1}^{n} s_i = T$.
5. **Reject mismatches.** Even a `1` minor-unit difference (`10000` vs `10001`) is rejected with an explicit delta message (`+₹0.01` over / `−₹0.01` remaining). **Never silently adjust user-entered amounts.**

---

## 4. Payer Independence & Editing Rules

1. **Payer ≠ Participant allowed:** `payerFriendId` and `participants[]` are stored separately.
2. **Archived friends:**
   - Remain visible in historical expenses, balances, and reports (badged *Archived*).
   - Never silently removed from historical expenses.
   - New expenses default to active friends only.
3. **Atomic expense editing:** Changing amount, payer, date, split method, or participants updates `expenses` and replaces `expenseParticipants` inside one `db.transaction('rw', ...)`.
4. **Removing a participant during edit:** Must never silently reallocate without explicit manager preview/confirmation (`EQUAL` preview or valid `CUSTOM` entry summing to total).
5. **Soft deletion:** Setting `deletedAt` with confirmation dialog preserves auditability and excludes deleted records from balance and report calculations.

---

## 5. Settlement Rules

1. **Independent record:** Stored in `settlements`, separate from `expenses`.
2. **Distinct same-trip friends:** `fromFriendId !== toFriendId`, both in the same `tripId`.
3. **Positive amount:** `1 <= amountMinor <= 99999999999`.
4. **Single effect:** Credits `fromFriendId` (`+amountMinor`) and debits `toFriendId` (`-amountMinor`) **exactly once**.
5. **No auto-confirmation on UPI handoff:** Opening a `upi://` link, copying instructions, or sharing a reminder NEVER creates or modifies a settlement record.
6. **Duplicate prevention:** Confirmation prompt + warning when an identical `(tripId, fromFriendId, toFriendId, amountMinor, settlementDate)` already exists + idempotent client-generated UUID `id`.
7. **Suggested settlements (reports):** Greedy minimum-transfer match (largest debtor with largest creditor, deterministic tie-break by `friendId` code-unit ascending). Advisory only.
8. **Editing expenses after settlements:** Recalculates net balances from the full ledger cleanly; settlements remain untouched as actual recorded payments.

---

## 6. Validation Reject Rules

| Rule | Invalid Input | Required Outcome |
|---|---|---|
| Amount | `0`, negative, NaN, float/extra decimals, `> 99999999999` | Reject with clear message |
| Custom split sum | `sum(shares) !== totalAmountMinor` (even ±1 minor unit) | Reject; show exact delta |
| Zero custom share | `shareAmountMinor === 0` | Reject (`ASSUMP-002`) |
| Duplicate participant | Same `friendId` listed twice | Reject |
| Empty participants | `participants.length === 0` | Reject |
| Cross-trip reference | Payer, participant, or settlement friend from another trip | Reject |
| Self-settlement | `fromFriendId === toFriendId` | Reject |
| Currency mismatch | Expense/settlement `currencyCode !== trip.currencyCode` | Reject |
| Date format | Non-`YYYY-MM-DD` or invalid calendar date (e.g., `2026-02-30`) | Reject |
| Pre-trip date | Expense dated before `trip.startDate` | **ALLOW** (confirmed requirement) |

---

## 7. Mandatory Financial Invariants (Automated Test Suite)

1. **Share sum invariant:** For every expense, $\sum p.\text{shareAmountMinor} = e.\text{totalAmountMinor}$.
2. **Zero-sum invariant:** For every trip, $\sum_f \text{netBalanceMinor}(f) = 0$.
3. **Settlement conservation:** Recording any valid settlement preserves zero-sum and shifts sender by `+A` and receiver by `−A` only.
4. **Edit recalculation invariant:** Editing an expense updates affected balances accurately with zero stale totals.
5. **Explicit reallocation invariant:** Removing a participant reallocates shares only via explicit user-approved split.
6. **Historical immutability invariant:** Unrelated historical expenses remain unchanged when adding/editing/deleting an expense or archiving a friend.
7. **Precision invariant:** Repeated splits, sums, and large amounts never lose or create a single minor unit.
8. **Invalid input rejection invariant:** Invalid amounts, shares, duplicates, self-settlements, and bad dates reject with zero side effects.
9. **Idempotency / non-duplication invariant:** Repeated/retried operations with the same ID do not create duplicate entries.

---

## 8. Date Handling Rules

- Date-only fields (`startDate`, `endDate`, `expenseDate`, `settlementDate`): strictly `YYYY-MM-DD` validated against the Gregorian calendar.
- Default date: local calendar date via `getFullYear()`, `getMonth() + 1`, `getDate()` — **never** `new Date().toISOString().slice(0, 10)` (UTC shift bug!).
- Display formats calendar components directly without timezone conversion.
- Audit timestamps (`createdAt`, `updatedAt`, `archivedAt`, `deletedAt`): UTC ISO-8601 instant strings.
