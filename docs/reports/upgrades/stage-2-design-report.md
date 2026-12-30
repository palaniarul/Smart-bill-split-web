# SplitCircle — Stage 2 Design Report: Expense Calculator

| Field | Value |
| --- | --- |
| Document | `docs/reports/upgrades/stage-2-design-report.md` |
| Stage | Stage 2 — Expense Calculator |
| Date | `2026-12-30` |
| Design Baseline | Revision 3.1 Final Technical Design Review §8 & Accepted Stage 1/1.1 Navigation |
| Status | **DESIGN & TECHNICAL PREPARATION ONLY — NO IMPLEMENTATION** |
| Owner Approval for Implementation | **Pending** (requires separate explicit approval) |
| Protected Areas Modified | **None** |
| New Dependencies | **None** |

---

## 1. User Interaction Flow

1. User opens **Add Expense** (`#/expenses/trip/:tripId/new`) or **Edit Expense** (`#/expenses/:expenseId/edit`).
2. User fills any combination of fields (description, date, payer, category, split method, participants, custom shares, notes, amount).
3. Beside the **Amount** input (`ExpenseForm.tsx`), user taps the **Calculator** icon button (`aria-label="Open amount calculator"`).
4. `AmountCalculatorModal` opens as an in-place modal/bottom sheet overlay on the same route (no new tab, no new hash route).
   - If current `amountRaw` parses cleanly via `parseAmountToMinor(amountRaw, trip.currencyExponent)`, the calculator expression is pre-seeded with `formatMinorToInputString(parsed.amountMinor, trip.currencyExponent)` (e.g., `1250.00`).
   - Otherwise, the calculator starts empty (`""`).
5. User enters an expression via keypad buttons or physical keyboard (e.g., `1250 + 850 + 300`, `100 ÷ 3`, `450.5 × 2`), presses `=` (or `Enter`) to evaluate, optionally chains more operations, or uses `⌫` (Backspace) / `C` (Clear).
6. When the expression evaluates cleanly to a valid positive amount within bounds:
   - The preview displays the formatted result (e.g., `₹2,400.00`).
   - If exact rational division produced a fractional minor unit (`wasRounded === true`), a clear non-ambiguous hint badge displays the unrounded decimal prefix and the rounding rule **before** the user applies it (e.g., `Exact: 33.3333… · Rounded half-up to ₹33.33`).
   - **Use Result** button is enabled.
7. User chooses an outcome:
   - **Use Result:** Evaluates current expression if not already evaluated, validates final integer minor units (`MIN_AMOUNT_MINOR..MAX_AMOUNT_MINOR`, safe integer), closes the calculator overlay, sets `amountRaw = formatMinorToInputString(resultMinor, trip.currencyExponent)`, leaves the **Amount** input manually editable, triggers normal dirty-state detection and split-preview recalculation, and returns focus to the Amount input.
   - **Cancel / Backdrop / Escape / Browser or Android Back:** Closes **only** the calculator overlay, leaves `amountRaw` and **every** other `ExpenseForm` field untouched, does **not** trigger the unsaved-changes Discard dialog, and returns focus to the Amount input.
   - **Invalid / Error State:** Displays inline error inside the calculator and disables **Use Result**; `amountRaw` on the underlying form is never mutated.

---

## 2. Component Architecture & Integration Points

Minimal, strictly scoped architecture — reusing existing Stage 1 `useOverlayBackState` and existing `moneyAndSplits.ts` helpers without modifying protected domain engines:

```text
src/features/expenses/ExpenseForm.tsx
  ├── Existing Amount input (amountRaw, manual editing preserved)
  ├── Calculator trigger button (min-h-[48px], beside Amount input)
  ├── useOverlayBackState('expense-amount-calculator')   [from src/app/navigation.ts]
  └── <AmountCalculatorModal
        open={calcOverlay.isOpen}
        initialAmountRaw={amountRaw}
        currencyCode={trip.currencyCode}
        currencyExponent={trip.currencyExponent}
        onApply={(formattedAmount) => { ... }}
        onClose={calcOverlay.close}
      />
        └── calls pure evaluateCalculatorExpression(...) [src/domain/expenses/calculatorEngine.ts]
```

### Key Integration Decisions
- **No new route or tab:** All 6 `APP_ROUTES` tabs and hash routing in `src/app/routes.ts` remain untouched.
- **Zero state lift required:** `ExpenseForm` keeps all 9 form field states mounted in place underneath the modal, guaranteeing 100% preservation of description, amount (on Cancel), date, payer, category, split method, selected participants, custom share inputs, notes, field errors, and `initialSnapshot`.
- **Single-source formatting:** Reuses existing `parseAmountToMinor`, `formatMinorToInputString`, and `formatMinorAmount` from `src/domain/expenses/moneyAndSplits.ts` without modifying `moneyAndSplits.ts`.
- **No persistence:** Calculator expressions and history are strictly ephemeral React state — nothing is saved to IndexedDB, Backup v2, Recovery DB v1, or Firebase.
- **No dependencies:** Pure TypeScript + existing `lucide-react` icons + Tailwind CSS matching `ConfirmDialog.tsx` styling tokens.

---

## 3. Expression Grammar & Evaluation Strategy

### 3.1 Pure Engine (`src/domain/expenses/calculatorEngine.ts`)
- **Zero DOM, React, Dexie, or network imports.**
- **Strictly zero `eval()`, `new Function()`, or dynamic code execution** (CSP-safe with `script-src 'self'`).
- **Exact `BigInt` rational arithmetic:**
  ```ts
  interface Rational {
    readonly num: bigint;
    readonly den: bigint; // strictly > 0n, reduced by gcd(|num|, den)
  }
  ```
- **Limits (DoS & memory bounds):**
  - `MAX_EXPRESSION_LENGTH = 64` characters
  - `MAX_TOKENS = 32` tokens
  - `MAX_RATIONAL_DIGITS = 128` digits (absolute numerator or denominator length checked after each arithmetic step; returns explicit overflow error before unbounded `BigInt` growth)

### 3.2 Accepted Tokens & Grammar
To keep the mobile keypad clean and unambiguous, Stage 2 supports the four basic operators, decimals, and optional unary minus (no parentheses in Stage 2):

- **Digits & decimal literals:** `\d+`, `\d+\.\d+`, `\.\d+` (rejects bare `.` and multiple decimals like `1.2.3`).
- **Display/input operator normalization:**
  - Addition: `+`
  - Subtraction: `-`, `−` (U+2212)
  - Multiplication: `*`, `×` (U+00D7), `x`/`X` (keyboard normalization)
  - Division: `/`, `÷` (U+00F7)
- **Whitespace:** Ignored around tokens.
- **Grammar (EBNF):**
  ```ebnf
  expr   := term ( ('+' | '-') term )*
  term   := unary ( ('*' | '/') unary )*
  unary  := '-' unary | number
  number := [0-9]+ ('.' [0-9]+)? | '.' [0-9]+
  ```
- **Evaluation algorithm:**
  1. **Tokenizer:** Scans normalized string character-by-character; rejects any unrecognized character, double decimal (`1.2.3`), trailing operator (`10+`), consecutive invalid binary operators (`10 * / 2`), empty string, or length/token cap violation.
  2. **Shunting-yard parser (unary `-` handled as `0 - x` or signed atom):** Produces RPN obeying standard precedence (`×` / `÷` before `+` / `−`, left-associative).
  3. **Exact `BigInt` RPN evaluator:**
     - `a + b = (a.num * b.den + b.num * a.den) / (a.den * b.den)`
     - `a - b = (a.num * b.den - b.num * a.den) / (a.den * b.den)`
     - `a * b = (a.num * b.num) / (a.den * b.den)`
     - `a / b`: if `b.num === 0n` → immediate `DIVISION_BY_ZERO` error; else `(a.num * b.den) / (a.den * b.num)`
     - Normalize sign so `den > 0n`, reduce via Euclidean `gcd`, and enforce `MAX_RATIONAL_DIGITS`.
  4. **Intermediate values:** Negative or temporarily large intermediate values are permitted (e.g., `100 - 200 + 500 = 400`, `1000000000 * 2 / 4 = 500000000`) as long as they stay within `MAX_RATIONAL_DIGITS`. Only the **final** result is checked against expense amount limits.

- **Exact decimal precision examples:**
  - `0.1 + 0.2` → `3n / 10n` → `30` paise (`₹0.30`, `wasRounded: false`)
  - `1250 + 850 + 300` → `2400n / 1n` → `240000` paise (`₹2,400.00`, `wasRounded: false`)
  - `2 + 3 * 4` → `14n / 1n` → `1400` paise (`₹14.00`, precedence respected)

---

## 4. Exact Paise Conversion & Rounding Rules

Uses existing project constants from `src/domain/entities/types.ts`:
- `DEFAULT_CURRENCY_EXPONENT = 2` (INR paise: `10n ** 2n = 100n`)
- Also honors `trip.currencyExponent` from `SUPPORTED_CURRENCY_EXPONENTS = [0, 2, 3, 4]` for multi-currency trips without duplicating logic
- `MIN_AMOUNT_MINOR = 1` (strictly positive minor units; `₹0.01` for INR)
- `MAX_AMOUNT_MINOR = 99_999_999_999` (≈ ₹99.99 crore for INR)

### Conversion Algorithm (`rationalToMinorUnits`)
Given reduced rational `p / q` with `q > 0n` and `exponent` in `[0, 2, 3, 4]`:
1. If `p <= 0n`: reject with `NON_POSITIVE_RESULT` (*"Amount must be greater than zero."*).
2. `scale = 10n ** BigInt(exponent)` (`100n` for INR paise).
3. `scaledNum = p * scale`.
4. `quotient = scaledNum / q`.
5. `remainder = scaledNum % q`.
6. **Rounding policy — Half-Up (`ROUND_HALF_UP`) for positive final results:**
   - `wasRounded = remainder !== 0n`
   - `roundedBig = remainder * 2n >= q ? quotient + 1n : quotient`
7. **Post-rounding bounds & safe-integer checks:**
   - If `roundedBig < BigInt(MIN_AMOUNT_MINOR)` → reject with `NON_POSITIVE_RESULT` (e.g., `0.004` rounds half-up to `0` paise → rejected!).
   - If `roundedBig > BigInt(MAX_AMOUNT_MINOR)` → reject with `AMOUNT_OVERFLOW` (e.g., `999999999.995` rounds half-up to `100_000_000_000` paise → rejected!).
   - `amountMinor = Number(roundedBig)`; assert `Number.isSafeInteger(amountMinor)` (note: `MAX_AMOUNT_MINOR` is well below `Number.MAX_SAFE_INTEGER = 9_007_199_254_740_991`, providing defense-in-depth).
8. **Exact display string for repeating/rounded decimals:**
   - When `wasRounded === true`, compute decimal string truncated to `exponent + 4` digits via `BigInt` long division (e.g., `100 ÷ 3` → `exactPreview = "33.3333…"`), and show: **"Rounded half-up to ₹33.33"** before the user taps **Use Result**.

### Concrete Rounding Examples (INR, `exponent = 2`)
| Expression | Exact Rational | Unrounded Decimal | Rounded Paise | `wasRounded` | Outcome |
| --- | --- | --- | --- | --- | --- |
| `100 / 3` | `100 / 3` | `33.3333…` | `3333` (`₹33.33`) | `true` | Accepted with half-up badge |
| `200 / 3` | `200 / 3` | `66.6666…` | `6667` (`₹66.67`) | `true` | Accepted with half-up badge |
| `1 / 200` | `1 / 200` | `0.005` | `1` (`₹0.01`) | `true` | Accepted (half-up rounds `.5` up) |
| `1 / 250` | `1 / 250` | `0.004` | `0` | `true` | **Rejected** (`< MIN_AMOUNT_MINOR = 1`) |
| `999999999.995` | `199999999999 / 200` | `999999999.995` | `100000000000` | `true` | **Rejected** (`> MAX_AMOUNT_MINOR`) |
| `0.1 + 0.2` | `3 / 10` | `0.30` | `30` (`₹0.30`) | `false` | Accepted exact |

---

## 5. Validation & Error Handling

Every failure returns a discriminated union result `{ ok: false, code, message }` (never throws, never produces `NaN`/`Infinity`, never mutates `ExpenseForm` `amountRaw`):

| Error Code | Trigger Example | User-Facing Message | Use Result State |
| --- | --- | --- | --- |
| `EMPTY` | `""` or whitespace | `Enter an amount or calculation.` | Disabled |
| `INVALID_CHARACTER` | `10 + a` or `alert(1)` | `Only numbers, decimal points, and + − × ÷ are allowed.` | Disabled |
| `MALFORMED_EXPRESSION` | `10+`, `*5`, `1.2.3`, `10 * / 2`, `.` | `Enter a complete calculation.` | Disabled |
| `EXPRESSION_TOO_LONG` | `> 64` chars or `> 32` tokens | `Calculation is too long.` | Disabled |
| `DIVISION_BY_ZERO` | `100 / 0` or `50 / (2-2)` equivalent `50 / 0.0` | `Cannot divide by zero.` | Disabled |
| `NON_POSITIVE_RESULT` | `0`, `10 - 20`, `1 / 250` | `Final amount must be greater than zero.` | Disabled |
| `AMOUNT_OVERFLOW` | `> MAX_AMOUNT_MINOR` or `> 128`-digit intermediate | `Amount exceeds the maximum supported single-entry limit.` | Disabled |
| `UNSUPPORTED_EXPONENT` | Invalid currency exponent | `Unsupported currency decimal precision.` | Disabled |

- **Non-destructive guarantee:** While the modal is open, `amountRaw` is only touched inside `onApply(formattedAmount)` after `evaluateCalculatorExpression` returns `{ ok: true }`.
- **Chaining after `=`:** Pressing `=` replaces the display expression with the clean exact result string (when exact) or rounded minor-unit string? **Decision:** display the rounded formatted string for preview and **keep the exact expression editable** until **Use Result** is pressed; if the user presses an operator right after `=` on a valid rounded result, wait — to avoid surprising double-rounding, pressing `=` stores the exact `Rational` / formatted minor string? Simplest safe UX: pressing `=` replaces the expression with the exact decimal representation when `wasRounded === false` (e.g., `2400`), and shows the rounded preview + badge when `wasRounded === true` (leaving the original expression in place so the user sees why it rounded before pressing **Use Result**, or continuing with `+`/`-`/`*`/`/` seamlessly from the exact expression!). Zero hidden precision loss!

---

## 6. Keyboard & Accessibility Behaviour

### 6.1 Physical Keyboard Support (Scoped to Modal)
| Key(s) | Action | Propagation / Form Safety |
| --- | --- | --- |
| `0`–`9` | Append digit | Handled inside modal listener |
| `.` | Append decimal point | Guarded against double dot in current number token |
| `+`, `-`, `*`, `/`, `x`, `X` | Append normalized operator | Handled inside modal listener |
| `Enter` or `=` | Evaluate expression (`=`) | `event.preventDefault()` so parent `<form>` **never** submits |
| `Backspace` | Delete last character | Handled inside modal listener |
| `Delete` or `c`/`C` | Clear expression (`C`) | Handled inside modal listener |
| `Escape` | Cancel & close calculator only | `event.preventDefault()` + `event.stopPropagation()` so background dialogs (e.g., `ConfirmDialog`) do not react |

### 6.2 Accessibility
- `role="dialog"`, `aria-modal="true"`, `aria-labelledby="amount-calculator-title"`, `aria-describedby="amount-calculator-preview"`.
- Mobile-first bottom-sheet layout (`items-end sm:items-center`) matching thumb ergonomics; all keypad buttons `min-h-[48px]` with clear `aria-label`s (e.g., `"Divide"`, `"Multiply"`, `"Subtract"`, `"Add"`, `"Backspace"`, `"Clear"`, `"Equals"`).
- Result/error area uses `aria-live="polite"` (errors use `role="alert"`).
- Focus moves to the calculator dialog/first interactive control on open, cycles within the modal (Tab trap), and returns cleanly to the **Calculator trigger / Amount input** on close (**Use Result**, **Cancel**, `Escape`, or Back).
- Backdrop click cancels without modifying `amountRaw`.
- Visual display uses `font-mono tabular-nums` consistent with `ExpenseForm.tsx`.

---

## 7. Overlay Back / Cancel Behaviour

Integrates directly with accepted Stage 1 `useOverlayBackState` (`src/app/navigation.ts:698–768`):

1. **Opening Calculator:** Calls `calcOverlay.open()`, pushing same-hash entry `{ ssbEntryId: <same form ssbEntryId>, ssbIndex: cur + 1, ssbHash: <same form hash>, ssbOverlay: 'expense-amount-calculator' }`.
2. **Browser / Android Back while Calculator is open:**
   - `handleGlobalPopState` (`navigation.ts:162–178`) pops the overlay entry and calls `closeFromPop()` → sets `isOpen = false`.
   - `dirtyGuards` is **NOT** fired (no Discard dialog!).
   - Form remains mounted at `ssbEntryId` with every entered value preserved.
   - Pressing Back a **second** time now invokes the normal Stage 1 dirty-form guard if the form is dirty.
3. **Cancel / Backdrop / Escape / Use Result:**
   - Calls `calcOverlay.close()`, which pops the overlay history slot via `window.history.back()` only if it is the topmost matching overlay (`navigation.ts:746–758`), preventing double-pop or accidental route exit.
4. **Dirty-state interaction:**
   - Opening and cancelling the calculator does **not** mark a clean form dirty.
   - Pressing **Use Result** with the **same** amount as `initialSnapshot.amountRaw` leaves dirty state unchanged; changing the amount marks the form dirty as normal and updates equal/custom split previews automatically via existing `ExpenseForm` memos.
5. **ConfirmDialog coexistence:** While Calculator is open on a dirty form, pressing Escape closes only Calculator (`stopPropagation`), never triggering Discard.

---

## 8. Test Plan (Planned for Stage 2 Implementation)

### 8.1 Unit Tests — `tests/unit/calculatorEngine.test.ts` (New)
- Basic operations (`+`, `-`, `−`, `*`, `×`, `/`, `÷`), decimals (`.5`, `0.5`, `12.34`), leading unary minus (`-5 + 10`, `10 + -5`).
- Operator precedence (`2 + 3 * 4 = 14`, `20 - 12 / 3 = 16`, chained left-associative `10 - 3 - 2 = 5`, `24 / 6 / 2 = 2`).
- Exact `BigInt` decimal arithmetic (`0.1 + 0.2 === 30` paise, `1250 + 850 + 300 === 240000` paise, `wasRounded: false`).
- Rounding half-up (`100 / 3 → 3333` with `wasRounded: true` & `exactPreview`, `200 / 3 → 6667`, `1 / 200 → 1` accepted, `1 / 250 → 0` rejected).
- Bounds & safe-integer checks (`MAX_AMOUNT_MINOR = 99_999_999_999` accepted, `999999999.995` rejected, `0` and negative final results rejected, >128-digit intermediate rejected).
- Multi-exponent support (`exponent = 0`, `2`, `3`, `4`).
- Malformed/malicious input rejections (empty, whitespace, `10+`, `*5`, `1.2.3`, `10 * / 2`, `.`, `10/0`, `10/0.0`, `alert(1)`, `>64` chars, `>32` tokens).
- Static check confirming zero `eval` / `new Function` in `calculatorEngine.ts`.

### 8.2 Component & Integration Tests — `tests/unit/amountCalculatorModal.test.tsx` (New)
- Opens from both Add Expense and Edit Expense; pre-seeds valid `amountRaw`; leaves invalid/empty `amountRaw` blank.
- Keypad actions (`0–9`, `.`, `+ − × ÷`, `C`, `⌫`, `=`, **Use Result**, **Cancel**).
- Physical keyboard input (`0–9`, `.`, `+ - * / x`, `Enter`, `=`, `Backspace`, `Delete`/`C`, `Escape`).
- Pressing `Enter` evaluates `=` and **never** submits parent `<form>`.
- Pressing `Escape` closes **only** the calculator and preserves background dirty state without opening `ConfirmDialog`.
- Rounded division badge (`"Rounded half-up to ₹33.33"`) shown **before** tapping **Use Result**.
- Invalid expression / division by zero disables **Use Result** and leaves `amountRaw` unchanged.
- **Full form-state preservation:** description, date, payer, category, split method, selected participants, custom shares, and notes are 100% preserved across open, evaluate, cancel, and apply.
- **Overlay Back integration:** opening Calculator pushes one same-hash overlay entry; browser Back closes **only** Calculator without firing dirty-form Discard dialog; a second Back triggers the dirty-form Discard dialog as expected.
- **No regression on Stage 1/1.1:** full `bun run test` (`26+` files, `179+` existing tests), `bun run lint`, `bun run typecheck:tests`, and `bun run build` remain green.

---

## 9. Exact Files Expected to Change During Stage 2 Implementation

| Action | File Path | Purpose |
| --- | --- | --- |
| Create | `src/domain/expenses/calculatorEngine.ts` | Pure `BigInt` rational parser, evaluator, half-up converter, and error taxonomy. |
| Create | `src/features/expenses/AmountCalculatorModal.tsx` | Accessible mobile-first calculator modal/bottom sheet with keyboard & `useOverlayBackState` integration. |
| Modify | `src/features/expenses/ExpenseForm.tsx` | Add Calculator trigger button beside Amount input, mount `AmountCalculatorModal` with `useOverlayBackState('expense-amount-calculator')`, wire `onApply` to `setAmountRaw` + focus return. |
| Create | `tests/unit/calculatorEngine.test.ts` | Unit tests for grammar, precedence, `BigInt` precision, rounding, bounds, errors, and security. |
| Create | `tests/unit/amountCalculatorModal.test.tsx` | Component & integration tests for UI, keyboard, accessibility, form preservation, and Back overlay dismissal. |

### Protected Files Explicitly **Not** Changed
- `src/app/routes.ts` (6 tabs unchanged, no new route)
- `src/app/navigation.ts` (reused as-is)
- `src/domain/expenses/moneyAndSplits.ts`
- `src/domain/balances/balanceEngine.ts`
- `src/domain/settlements/settlementEngine.ts`
- `src/data/database/*` & `src/data/repositories/*`
- `src/domain/backup/*` & `src/data/backup/*`
- `src/data/firebase/*`, `src/data/cloud/*`, `firebase-applet-config.json`, `firestore.rules`
- `package.json`, `bun.lock`, `vercel.json`

---

## 10. Non-Implementation Confirmation

**Explicit confirmation:** Zero application source files, test files, configuration files, schemas, or dependencies were created or modified as part of this Stage 2 design report. **Stage 2 implementation has NOT started** and awaits separate explicit owner approval.
