# SplitCircle — Stage 2 Implementation Report
## Expense Calculator

- **Date:** 2026-12-30
- **Design Baseline:** `docs/reports/upgrades/stage-2-design-report.md`
- **Authorization Scope:** Stage 2 implementation only (no Stage 3 work, no acceptance sign-off)
- **Status:** Implemented and automated verification passed — awaiting owner review
- **Project Root:** `/app/applet`
- **Git Status:** `/app/applet` contains no `.git` metadata (`fatal: not a git repository (or any of the parent directories): .git`). No branch name, commit hash, or Git diff can be claimed or fabricated.
- **Git Commit / Push / Vercel Deployment:** Not performed (not authorized).

---

## 1. Authorized File Changes

Only the five authorized code/test files (plus the two Stage 2 report documents) were created or modified:

| Action | File | Purpose |
| --- | --- | --- |
| Created | `src/domain/expenses/calculatorEngine.ts` | Pure BigInt rational parser, evaluator, exact decimal formatter, half-up rounding, and bounds enforcement |
| Created | `src/features/expenses/AmountCalculatorModal.tsx` | Mobile-first modal/bottom-sheet calculator with keypad, keyboard capture handler, live preview, and rounding badge |
| Modified | `src/features/expenses/ExpenseForm.tsx` | Added calculator trigger button (`aria-label="Open calculator"`), `useOverlayBackState('expense-amount-calculator')` integration, modal mount, and focus return ref |
| Created | `tests/unit/calculatorEngine.test.ts` | 27 unit tests covering unary minus, unsupported parentheses, BigInt exactness, rounding, exponents, bounds, and static `eval`/`new Function` check |
| Created | `tests/unit/amountCalculatorModal.test.tsx` | 6 integration tests covering Edit Expense pre-seed, keypad/keyboard input, `Enter` non-submit, rounding badge, div-by-zero disablement, Cancel/Escape/backdrop field preservation, and overlay Back ordering |

### Deliverables Not Created / Out of Scope
- `docs/reports/upgrades/stage-2-acceptance.md` was **not** created (acceptance requires separate owner approval).
- All 12 pre-existing documents in `docs/reports/upgrades/` were preserved untouched.
- No dependencies were added or updated (`package.json` and `bun.lock` untouched).
- Protected files were **not** modified: `src/app/navigation.ts`, `src/app/routes.ts`, `src/domain/expenses/moneyAndSplits.ts`, `src/domain/balances/balanceEngine.ts`, `src/domain/settlements/settlementEngine.ts`, `src/data/database/*`, `src/data/repositories/*`, `src/domain/backup/*`, `src/data/backup/*`, `src/data/firebase/*`, `src/data/cloud/*`, `firebase-applet-config.json`, `firestore.rules`, `.env.example`, `vercel.json`.

---

## 2. Implementation Summary

### 2.1 Pure Arithmetic Engine (`src/domain/expenses/calculatorEngine.ts`)
- **Zero side effects / CSP-safe:** Zero React, DOM, Dexie, or network imports; zero `eval()` or `new Function()` usage (only mentioned in the header JSDoc comment).
- **Exact BigInt rational arithmetic:** All values are represented as reduced `{ num: bigint, den: bigint }` with `den > 0n` reduced via Euclidean `gcdBigInt` at every step. Zero IEEE-754 floating-point arithmetic during evaluation or decimal formatting.
- **Distinct unary minus operator (mandatory correction):**
  - Tokenized as `{ kind: 'neg' }` whenever `-` appears where a value is expected (`prev === undefined`, binary `op`, or prior `neg`).
  - Never rewritten to `0 - x`.
  - Evaluated via recursive-descent grammar with unary negation as the highest-precedence right-associative operator (precedence 3):
    ```
    expr  := term  ( ('+' | '-') term  )*
    term  := unary ( ('*' | '/') unary )*
    unary := '-' unary | number
    ```
  - Supports chained unary negation (`--5 = 5`), negative operands in multiplication/division (`2 * -3 = -6`, `-2 * -3 = 6`, `10 / -2 + 8 = 3`), and addition/subtraction (`10 + -5 = 5`, `2 - -3 = 5`, `-5 + 10 = 5`).
  - Intermediate negative values are valid; negative or zero **final** expense amounts are rejected with `NON_POSITIVE_RESULT` (while exposing the exact rational on the error result).
- **Parentheses explicitly unsupported:** `(` and `)` are rejected as `INVALID_CHARACTER`.
- **Operator normalization:** `−` → `-`, `×` / `x` / `X` → `*`, `÷` → `/`.
- **Resource & safety caps:**
  - `MAX_EXPRESSION_LENGTH = 64`
  - `MAX_TOKENS = 32`
  - `MAX_RATIONAL_DIGITS = 128`
  - Enforces existing currency bounds from `src/domain/entities/types.ts`: `MIN_AMOUNT_MINOR = 1`, `MAX_AMOUNT_MINOR = 99_999_999_999`, `DEFAULT_CURRENCY_EXPONENT = 2`, and validates exponents via `isValidCurrencyExponent` from `src/domain/validation/guards.ts`.
  - Half-up rounding to integer minor units: `remainder * 2n >= rational.den ? quotient + 1n : quotient`.
  - `exactPreview` formatted strictly via BigInt long division (`formatRationalDecimal`) to `exponent + 4` fractional digits with trailing `…` when a non-zero remainder remains (e.g., `33.333333…` for `100 / 3` at exponent `2`).
  - `canAppendDecimal(expression)` prevents multiple `.` within a single numeric token.

### 2.2 Modal / Bottom Sheet (`src/features/expenses/AmountCalculatorModal.tsx`)
- Mobile-first dialog (`role="dialog"`, `aria-modal="true"`) anchored as a bottom sheet on narrow viewports and centered card on `sm:` and above, with `min-h-[48px]` keypad controls and `font-mono tabular-nums` readout.
- Pre-seeds valid current `amountRaw` via `parseAmountToMinor` and `formatMinorToInputString` from `src/domain/expenses/moneyAndSplits.ts`; otherwise starts empty.
- Reuses `formatMinorAmount` from `src/domain/expenses/moneyAndSplits.ts` for currency display without duplicating money formatting logic.
- Displays live evaluation result and a transparent rounding badge (`data-testid="calculator-rounding-badge"`) showing `Exact: <exactPreview> · Rounded half-up to <formattedResult>` before the user taps **Use Result**.
- Pressing `=` or `Enter` replaces the expression with the exact decimal only when `!wasRounded`; when `wasRounded === true`, the original expression is preserved so rounding transparency remains visible.
- Capture-phase `window` `keydown` listener ensures:
  - `Escape` closes only the calculator (`preventDefault` + `stopPropagation`) without affecting any background `ConfirmDialog`.
  - `Tab` / `Shift+Tab` traps focus inside the dialog.
  - `Enter` never submits the parent `<form>` (allows focused `Use Result` / `Cancel` buttons with `data-calc-action` to activate naturally; otherwise triggers `handleEquals()`).
  - Supports `0–9`, `.`, `+`, `-`, `*`/`x`/`X`, `/`, `=`, `Backspace`, and `Delete`/`c`/`C`.
- **Use Result** is disabled when `evaluation === null || !evaluation.ok`.
- Backdrop click closes without modifying `ExpenseForm`.

### 2.3 `ExpenseForm` Integration (`src/features/expenses/ExpenseForm.tsx`)
- Placed a `48×48` calculator icon button (`type="button"`, `aria-label="Open calculator"`) beside the Amount input.
- Wired visibility to `useOverlayBackState('expense-amount-calculator')` from `src/app/navigation.ts` so the first browser Back closes only the calculator overlay (`ssbOverlay: 'expense-amount-calculator'`), leaving the dirty form intact for the second Back to invoke the Stage 1 Discard guard.
- Added `amountInputRef` + `calcWasOpenRef` effect to restore focus to the Amount input whenever the calculator closes via any path (Use Result, Cancel, Escape, backdrop, or browser Back).
- `onApply` calls only `setAmountRaw(formattedAmount)`; all other form fields remain untouched.

---

## 3. Issue Found & Resolved During Verification

During the initial Stage 2 test run, one real integration regression and three test-expectation issues were identified and fixed strictly within the authorized file list:

1. **Accessible-name collision (`ExpenseForm.tsx` & `amountCalculatorModal.test.tsx`):** The initial button label `"Open amount calculator"` matched `/amount/i`, causing the existing Stage 1 test `tests/unit/navigationAndBack.test.tsx:715` (`screen.getByLabelText(/amount/i)`) to fail with multiple matches. Renamed `aria-label` to `"Open calculator"` in `ExpenseForm.tsx` and updated the matching queries in `tests/unit/amountCalculatorModal.test.tsx`. No Stage 1 test file was modified.
2. **Preview precision expectation (`calculatorEngine.test.ts` & `amountCalculatorModal.test.tsx`):** `exponent + 4` at exponent `2` yields 6 fractional digits (`33.333333…`, `66.666666…`). Updated the test expectations from 4 digits to 6 digits to match the implemented precision.
3. **Overflow vs. length-cap test input (`calculatorEngine.test.ts`):** The test concatenated three 49-digit numbers (`149` characters), which tripped `EXPRESSION_TOO_LONG` (`> 64`) before reaching `AMOUNT_OVERFLOW`. Adjusted to a 61-character two-factor product (`huge * huge`) for `AMOUNT_OVERFLOW` and kept `huge * huge * huge` asserting `EXPRESSION_TOO_LONG`.
4. **Static `eval()` / `new Function()` check (`calculatorEngine.test.ts`):** Stripped `/* ... */` and `// ...` comments before applying regex assertions so the explanatory JSDoc comment on line 6 does not trigger a false positive.

*(Note: With `MAX_EXPRESSION_LENGTH = 64` and only `+`, `-`, `*`, `/` operators, rational numerator/denominator digit counts are mathematically bounded below `MAX_RATIONAL_DIGITS = 128`, so `MAX_RATIONAL_DIGITS` acts as a defensive invariant.)*

---

## 4. Verification Status & Known Limitations

- Automated verification passed: `bun run lint` (exit `0`), `bun run typecheck:tests` (exit `0`), `bun run test` (`28/28` files, `212/212` tests, exit `0`), `bun run build` (exit `0`). Full details are in `docs/reports/upgrades/stage-2-test-report.md`.
- **Unverified items (explicitly not claimed as verified):**
  - Git baseline, branch, commit history, and diff verification (no `.git` metadata in `/app/applet`).
  - Real-device mobile/PWA QA: soft keyboard suppression/interaction, Android hardware/gesture Back closing only the calculator overlay, bottom-sheet safe-area padding, visual contrast/layout on physical viewports, and iOS Safari focus restoration.
  - Pre-existing Stage 1/1.1 deferred items (`A-1`, `A-2`, `A-3`, `A-7–A-11`) remain deferred as recorded in `docs/reports/upgrades/stage-1-acceptance.md`.

---

## 5. Next Step

Stop for owner review of Stage 2 implementation and test reports. Do **not** begin Stage 3, commit, push, deploy, or create `stage-2-acceptance.md` without explicit owner authorization.
