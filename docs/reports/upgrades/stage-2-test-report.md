# SplitCircle — Stage 2 Test Report
## Expense Calculator

- **Date:** 2026-12-30
- **Design Baseline:** `docs/reports/upgrades/stage-2-design-report.md`
- **Implementation Report:** `docs/reports/upgrades/stage-2-implementation-report.md`
- **Project Root:** `/app/applet` (no `.git` metadata; `fatal: not a git repository (or any of the parent directories): .git`)
- **Pre-Stage 2 Baseline (from `stage-1-acceptance.md`):** `26` test files, `179` tests passed
- **Post-Stage 2 Total:** `28` test files, `212` tests passed (`+2` files, `+33` tests)

---

## 1. Automated Verification Summary

All four required checks were executed in `/app/applet` after resolving the initial test-run issues described in Section 3:

| Command | Exit Code | Result |
| --- | --- | --- |
| `bun run lint` (`tsc --noEmit`) | `0` | Passed, zero errors |
| `bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`) | `0` | Passed, zero errors |
| `bun run test` (Vitest) | `0` | `28 passed (28)` test files, `212 passed (212)` tests (`51.05s`) |
| `bun run build` (`vite build`) | `0` | Built in `2.05s` (`1738 modules transformed`) |

### Build Artifact Highlights
- `dist/index.html` — `1.35 kB │ gzip: 0.55 kB`
- `dist/assets/index-BuHpWMiy.css` — `36.14 kB │ gzip: 7.20 kB`
- `dist/assets/ExpensesView-DqPl2cwh.js` — `69.21 kB │ gzip: 14.35 kB`
- `dist/assets/index-BmIbjyLN.js` — `1,348.94 kB │ gzip: 390.65 kB`

---

## 2. Stage 2 Test Coverage Breakdown

### 2.1 `tests/unit/calculatorEngine.test.ts` — 27 tests (all passed)
- **Mandatory unary minus operator (distinct right-associative operator, 11 tests):**
  - Exact rational `it.each` cases (8 tests):
    - `2 * -3` = `-6/1`
    - `-2 * -3` = `6/1`
    - `10 + -5` = `5/1`
    - `2 - -3` = `5/1`
    - `-5 + 10` = `5/1`
    - `--5` = `5/1`
    - `10 / -2 + 8` = `3/1`
    - `-10 * -2.5` = `25/1`
  - Rejects negative final result (`2 * -3`) with `NON_POSITIVE_RESULT` while preserving rational `-6/1`.
  - Accepts positive final result `-2 * -3` as `600` minor units (`wasRounded: false`).
  - Accepts `10 + -5`, `2 - -3`, and `-5 + 10` as `500` minor units (`wasRounded: false`).
- **Parentheses explicitly unsupported (3 tests):**
  - Rejects `(2 + 3) * 4`, `(5)`, and `10 / (2 + 3)` as `INVALID_CHARACTER`.
- **Precedence, associativity, display operators, and exact decimals (4 tests):**
  - Exact BigInt decimals with zero IEEE-754 drift (`0.1 + 0.2 = 30`, `exactPreview: '0.3'`; `1250 + 850 + 300 = 240000`).
  - Operator precedence and left-associativity.
  - Display/keyboard operator normalization (`×`, `÷`, `−`, `x`, `X`).
  - Leading-dot decimals and intermediate negative/large values.
- **Half-up rounding and currency exponents (4 tests):**
  - Repeating division half-up with transparent `exponent + 4` preview: `100 / 3` → `3333` (`wasRounded: true`, `exactPreview: '33.333333…'`), `200 / 3` → `6667` (`wasRounded: true`, `exactPreview: '66.666666…'`).
  - Half-up boundary: `1 / 200` (`0.005`) accepted as `1` minor unit (`wasRounded: true`); `1 / 250` (`0.004`) rejected as `NON_POSITIVE_RESULT`.
  - Configured currency exponents `0`, `2`, `3`, and `4`.
  - Rejects unsupported exponent `5` as `UNSUPPORTED_EXPONENT`.
- **Bounds, overflow, malformed input, and security (5 tests):**
  - Accepts `MAX_AMOUNT_MINOR` (`999999999.99` at exponent `2`) and rejects post-rounding overflow (`999999999.995`) with `AMOUNT_OVERFLOW`.
  - Rejects division by zero (`100 / 0`, `10 / 0.0`), zero (`0`), empty/whitespace, malformed syntax (`10+`, `*5`, `+5`, `1.2.3`, `10 * / 2`, `.`, `10 / -`), and malicious input (`alert(1)` → `INVALID_CHARACTER`).
  - Enforces `MAX_EXPRESSION_LENGTH` (64), `MAX_TOKENS` (32), `AMOUNT_OVERFLOW` on a 61-char `huge * huge` product, and `EXPRESSION_TOO_LONG` on `huge * huge * huge`.
  - Validates `canAppendDecimal` per current numeric token.
  - Static source check (comments stripped) confirms zero `eval()` or `new Function()` usage.

### 2.2 `tests/unit/amountCalculatorModal.test.tsx` — 6 tests (all passed)
Uses a local `SimulatedHistory` harness and `GuardedFormHarness` (`ExpenseForm` + `useUnsavedChangesGuard` + `ConfirmDialog`):
1. Pre-seeds valid current amount (`1250.00`) in Edit Expense, computes keypad operations (`1250.00 + 250 = 1500`), taps **Use Result**, closes dialog, updates only Amount (`1500.00`), restores focus to Amount input, preserves Description and Notes, and does not submit form.
2. Supports keyboard input, `Backspace`, `Clear` (`c`), and confirms `Enter` evaluates without submitting the parent `<form>`.
3. Shows rounding badge (`Exact: 33.333333…` and `Rounded half-up to ₹33.33`) before tapping **Use Result**, preserves `100÷3` in expression display after `Enter`, and applies `33.33` on **Use Result**.
4. Disables **Use Result** on division by zero (`50/0`), shows `Cannot divide by zero.`, and leaves form Amount unchanged (`450.00`) on Cancel.
5. Confirms `Escape`, backdrop click, and `Cancel` preserve all 9 ExpenseForm fields without opening the Stage 1 Discard `alertdialog`.
6. Confirms first browser Back closes **only** the calculator overlay (`ssbOverlay: 'expense-amount-calculator'`) while keeping the dirty form mounted, and second browser Back invokes the Stage 1 dirty-form Discard guard.

### 2.3 Existing Suite Regression Verification
All 26 pre-existing test files passed unchanged, including `tests/unit/navigationAndBack.test.tsx` after fixing the calculator button `aria-label` collision described below.

---

## 3. Failures Encountered in Initial Run & Resolution

| Run | Result | Root Cause | Resolution |
| --- | --- | --- | --- |
| Initial `bun run test` | `3 failed / 25 passed` files (`5 failed / 207 passed` tests) | (1) `aria-label="Open amount calculator"` matched `/amount/i` in `navigationAndBack.test.tsx:715`; (2–3) `exactPreview` tests expected 4 decimal digits instead of `exponent + 4` (6 at exponent 2); (4) `huge*huge*huge` exceeded `MAX_EXPRESSION_LENGTH` (64) returning `EXPRESSION_TOO_LONG` instead of `AMOUNT_OVERFLOW`; (5) static regex matched `eval()`/`new Function()` in JSDoc header comment. | Updated `ExpenseForm.tsx` `aria-label` to `"Open calculator"` and updated only the matching queries/expectations in `calculatorEngine.test.ts` and `amountCalculatorModal.test.tsx`. Re-ran all 4 checks (`lint`, `typecheck:tests`, `test`, `build`): all exited `0`. |

---

## 4. Non-Blocking Pre-Existing Warnings

- **React `act(...)` warnings** in `tests/unit/tripsAndFriendsUi.test.tsx` (pre-existing from Stage 1 baseline; unrelated to Stage 2).
- **Vite chunk size warning:** `dist/assets/index-BmIbjyLN.js` (`1,348.94 kB`) exceeds the `500 kB` threshold (pre-existing from Stage 1 baseline).

---

## 5. Static Security Check

```text
grep -rnE "\beval\s*\(|new\s+Function\s*\(" src/domain/expenses/calculatorEngine.ts src/features/expenses/AmountCalculatorModal.tsx
→ src/domain/expenses/calculatorEngine.ts:6: * - Zero eval(), new Function(), or dynamic code execution (CSP-safe).
```
Only the comment line matches; executable code contains zero `eval()` or `new Function()` calls.

---

## 6. Verification Limitations (Not Claimed Verified)

- **Git metadata unavailable:** `/app/applet` is not a Git repository; no branch, commit, or diff check could be run.
- **jsdom-only testing:** Real-device behavior was not verified in this environment, including mobile soft keyboard behavior, Android PWA hardware/gesture Back closing only the calculator overlay, bottom-sheet safe-area insets on notched screens, visual polish/contrast on physical devices, and iOS Safari focus restoration.
- **Prior deferred observations:** Stage 1/1.1 deferred items (`A-1`, `A-2`, `A-3`, `A-7–A-11`) remain deferred and are not represented as verified.
