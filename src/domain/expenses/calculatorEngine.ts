/**
 * Pure domain arithmetic calculator engine for SplitCircle (Stage 2).
 *
 * Guarantees:
 * - Zero React, DOM, Dexie, or network imports.
 * - Zero eval(), new Function(), or dynamic code execution (CSP-safe).
 * - Exact BigInt rational arithmetic reduced by GCD at every step.
 * - Unary minus implemented as a distinct right-associative operator (precedence 3),
 *   NEVER transformed into `0 - x`.
 * - No parentheses support (by Stage 2 design).
 * - Half-up rounding to integer minor units using existing project bounds & exponents.
 */

import {
  DEFAULT_CURRENCY_EXPONENT,
  MAX_AMOUNT_MINOR,
  MIN_AMOUNT_MINOR,
  type CurrencyExponent,
} from '../entities/types';
import { isValidCurrencyExponent } from '../validation/guards';

export const MAX_EXPRESSION_LENGTH = 64;
export const MAX_TOKENS = 32;
export const MAX_RATIONAL_DIGITS = 128;

export interface Rational {
  readonly num: bigint;
  readonly den: bigint; // strictly > 0n
}

export type CalculatorErrorCode =
  | 'EMPTY'
  | 'INVALID_CHARACTER'
  | 'MALFORMED_EXPRESSION'
  | 'EXPRESSION_TOO_LONG'
  | 'DIVISION_BY_ZERO'
  | 'NON_POSITIVE_RESULT'
  | 'AMOUNT_OVERFLOW'
  | 'UNSUPPORTED_EXPONENT';

export interface CalculatorError {
  readonly ok: false;
  readonly code: CalculatorErrorCode;
  readonly message: string;
  readonly rational?: Rational;
}

export type ExactRationalResult =
  | {
      readonly ok: true;
      readonly rational: Rational;
      readonly normalizedExpression: string;
    }
  | CalculatorError;

export type CalculatorResult =
  | {
      readonly ok: true;
      readonly amountMinor: number;
      readonly rational: Rational;
      readonly wasRounded: boolean;
      readonly exactPreview: string;
      readonly normalizedExpression: string;
    }
  | CalculatorError;

type BinaryOp = '+' | '-' | '*' | '/';

type Token =
  | { readonly kind: 'number'; readonly raw: string; readonly rational: Rational }
  | { readonly kind: 'op'; readonly op: BinaryOp }
  | { readonly kind: 'neg' };

function absBigInt(value: bigint): bigint {
  return value < 0n ? -value : value;
}

function gcdBigInt(a: bigint, b: bigint): bigint {
  let x = absBigInt(a);
  let y = absBigInt(b);
  while (y !== 0n) {
    const temp = x % y;
    x = y;
    y = temp;
  }
  return x === 0n ? 1n : x;
}

function digitCount(value: bigint): number {
  return absBigInt(value).toString().length;
}

function pow10BigInt(exponent: number): bigint {
  let result = 1n;
  for (let i = 0; i < exponent; i += 1) {
    result *= 10n;
  }
  return result;
}

function makeRational(num: bigint, den: bigint): { readonly ok: true; readonly rational: Rational } | CalculatorError {
  if (den === 0n) {
    return { ok: false, code: 'DIVISION_BY_ZERO', message: 'Cannot divide by zero.' };
  }
  let n = num;
  let d = den;
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  if (n === 0n) {
    return { ok: true, rational: { num: 0n, den: 1n } };
  }
  const divisor = gcdBigInt(n, d);
  n /= divisor;
  d /= divisor;
  if (digitCount(n) > MAX_RATIONAL_DIGITS || digitCount(d) > MAX_RATIONAL_DIGITS) {
    return {
      ok: false,
      code: 'AMOUNT_OVERFLOW',
      message: 'Amount exceeds the maximum supported single-entry limit.',
    };
  }
  return { ok: true, rational: { num: n, den: d } };
}

function parseDecimalToRational(raw: string): { readonly ok: true; readonly rational: Rational } | CalculatorError {
  if (raw === '.' || raw.length === 0) {
    return { ok: false, code: 'MALFORMED_EXPRESSION', message: 'Enter a complete calculation.' };
  }
  const dotIndex = raw.indexOf('.');
  if (dotIndex === -1) {
    return makeRational(BigInt(raw), 1n);
  }
  if (raw.indexOf('.', dotIndex + 1) !== -1) {
    return { ok: false, code: 'MALFORMED_EXPRESSION', message: 'Enter a complete calculation.' };
  }
  const wholePart = raw.slice(0, dotIndex);
  const fracPart = raw.slice(dotIndex + 1);
  if (wholePart.length === 0 && fracPart.length === 0) {
    return { ok: false, code: 'MALFORMED_EXPRESSION', message: 'Enter a complete calculation.' };
  }
  const digits = `${wholePart}${fracPart}`;
  const scale = pow10BigInt(fracPart.length);
  return makeRational(BigInt(digits), scale);
}

/**
 * Normalizes display operators (×, ÷, −, x/X) to canonical ASCII operators.
 */
export function normalizeCalculatorExpression(rawExpression: string): string {
  return rawExpression
    .replaceAll('−', '-')
    .replaceAll('×', '*')
    .replaceAll('x', '*')
    .replaceAll('X', '*')
    .replaceAll('÷', '/')
    .trim();
}

function isDigit(char: string): boolean {
  return char >= '0' && char <= '9';
}

function tokenizeExpression(
  normalized: string,
): { readonly ok: true; readonly tokens: readonly Token[] } | CalculatorError {
  if (normalized.length === 0) {
    return { ok: false, code: 'EMPTY', message: 'Enter an amount or calculation.' };
  }
  if (normalized.length > MAX_EXPRESSION_LENGTH) {
    return { ok: false, code: 'EXPRESSION_TOO_LONG', message: 'Calculation is too long.' };
  }

  const tokens: Token[] = [];
  let i = 0;

  while (i < normalized.length) {
    const ch = normalized[i];
    if (ch === undefined) break;

    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i += 1;
      continue;
    }

    if (isDigit(ch) || ch === '.') {
      let end = i;
      let dotCount = 0;
      while (end < normalized.length) {
        const next = normalized[end];
        if (next === undefined) break;
        if (isDigit(next)) {
          end += 1;
        } else if (next === '.') {
          dotCount += 1;
          if (dotCount > 1) {
            return {
              ok: false,
              code: 'MALFORMED_EXPRESSION',
              message: 'Enter a complete calculation.',
            };
          }
          end += 1;
        } else {
          break;
        }
      }
      const rawNum = normalized.slice(i, end);
      const parsed = parseDecimalToRational(rawNum);
      if (!parsed.ok) return parsed;
      tokens.push({ kind: 'number', raw: rawNum, rational: parsed.rational });
      if (tokens.length > MAX_TOKENS) {
        return { ok: false, code: 'EXPRESSION_TOO_LONG', message: 'Calculation is too long.' };
      }
      i = end;
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      const prev = tokens[tokens.length - 1];
      const expectsValue = prev === undefined || prev.kind === 'op' || prev.kind === 'neg';

      if (ch === '-' && expectsValue) {
        // Distinct unary negation operator (right-associative, higher precedence than * and /).
        tokens.push({ kind: 'neg' });
      } else if (expectsValue) {
        return { ok: false, code: 'MALFORMED_EXPRESSION', message: 'Enter a complete calculation.' };
      } else {
        tokens.push({ kind: 'op', op: ch });
      }

      if (tokens.length > MAX_TOKENS) {
        return { ok: false, code: 'EXPRESSION_TOO_LONG', message: 'Calculation is too long.' };
      }
      i += 1;
      continue;
    }

    return {
      ok: false,
      code: 'INVALID_CHARACTER',
      message: 'Only numbers, decimal points, and + − × ÷ are allowed.',
    };
  }

  if (tokens.length === 0) {
    return { ok: false, code: 'EMPTY', message: 'Enter an amount or calculation.' };
  }

  return { ok: true, tokens };
}

function negateRational(value: Rational): { readonly ok: true; readonly rational: Rational } | CalculatorError {
  return makeRational(-value.num, value.den);
}

function applyBinaryOp(
  op: BinaryOp,
  left: Rational,
  right: Rational,
): { readonly ok: true; readonly rational: Rational } | CalculatorError {
  switch (op) {
    case '+':
      return makeRational(left.num * right.den + right.num * left.den, left.den * right.den);
    case '-':
      return makeRational(left.num * right.den - right.num * left.den, left.den * right.den);
    case '*':
      return makeRational(left.num * right.num, left.den * right.den);
    case '/':
      if (right.num === 0n) {
        return { ok: false, code: 'DIVISION_BY_ZERO', message: 'Cannot divide by zero.' };
      }
      return makeRational(left.num * right.den, left.den * right.num);
  }
}

/**
 * Recursive-descent parser matching exact grammar:
 *   expr   := term ( ('+' | '-') term )*
 *   term   := unary ( ('*' | '/') unary )*
 *   unary  := '-' unary | number
 *
 * Unary minus is evaluated strictly as a distinct right-associative operator with higher
 * precedence than multiplication and division (never rewritten to `0 - x`).
 */
export function evaluateExactRational(rawExpression: string): ExactRationalResult {
  const normalized = normalizeCalculatorExpression(rawExpression);
  const tokenized = tokenizeExpression(normalized);
  if (!tokenized.ok) return tokenized;

  const { tokens } = tokenized;
  let cursor = 0;

  const peek = (): Token | undefined => tokens[cursor];
  const consume = (): Token | undefined => {
    const token = tokens[cursor];
    cursor += 1;
    return token;
  };

  const parseUnary = (): { readonly ok: true; readonly rational: Rational } | CalculatorError => {
    const token = peek();
    if (!token) {
      return { ok: false, code: 'MALFORMED_EXPRESSION', message: 'Enter a complete calculation.' };
    }
    if (token.kind === 'neg') {
      consume();
      const operand = parseUnary();
      if (!operand.ok) return operand;
      return negateRational(operand.rational);
    }
    if (token.kind === 'number') {
      consume();
      return { ok: true, rational: token.rational };
    }
    return { ok: false, code: 'MALFORMED_EXPRESSION', message: 'Enter a complete calculation.' };
  };

  const parseTerm = (): { readonly ok: true; readonly rational: Rational } | CalculatorError => {
    let left = parseUnary();
    if (!left.ok) return left;

    while (true) {
      const token = peek();
      if (!token || token.kind !== 'op' || (token.op !== '*' && token.op !== '/')) {
        break;
      }
      consume();
      const right = parseUnary();
      if (!right.ok) return right;
      left = applyBinaryOp(token.op, left.rational, right.rational);
      if (!left.ok) return left;
    }

    return left;
  };

  const parseExpr = (): { readonly ok: true; readonly rational: Rational } | CalculatorError => {
    let left = parseTerm();
    if (!left.ok) return left;

    while (true) {
      const token = peek();
      if (!token || token.kind !== 'op' || (token.op !== '+' && token.op !== '-')) {
        break;
      }
      consume();
      const right = parseTerm();
      if (!right.ok) return right;
      left = applyBinaryOp(token.op, left.rational, right.rational);
      if (!left.ok) return left;
    }

    return left;
  };

  const result = parseExpr();
  if (!result.ok) return result;

  if (cursor !== tokens.length) {
    return { ok: false, code: 'MALFORMED_EXPRESSION', message: 'Enter a complete calculation.' };
  }

  return {
    ok: true,
    rational: result.rational,
    normalizedExpression: normalized,
  };
}

/**
 * Formats an exact rational strictly via BigInt long division (zero floating point).
 * Appends `…` when a non-zero remainder exists past maxFractionDigits.
 */
export function formatRationalDecimal(
  rational: Rational,
  maxFractionDigits: number,
  trimTrailingZeros: boolean,
): string {
  const isNegative = rational.num < 0n;
  const absNum = absBigInt(rational.num);
  const den = rational.den;
  const whole = absNum / den;
  let remainder = absNum % den;

  if (remainder === 0n && trimTrailingZeros) {
    return `${isNegative ? '-' : ''}${whole.toString()}`;
  }

  let frac = '';
  for (let i = 0; i < maxFractionDigits; i += 1) {
    if (remainder === 0n && trimTrailingZeros) {
      break;
    }
    remainder *= 10n;
    const digit = remainder / den;
    remainder %= den;
    frac += digit.toString();
  }

  if (trimTrailingZeros) {
    frac = frac.replace(/0+$/, '');
  }

  const ellipsis = remainder !== 0n ? '…' : '';
  const sign = isNegative && (whole !== 0n || frac.length > 0) ? '-' : '';
  if (frac.length === 0) {
    return `${sign}${whole.toString()}${ellipsis}`;
  }
  return `${sign}${whole.toString()}.${frac}${ellipsis}`;
}

/**
 * Evaluates a user calculator expression strictly using exact BigInt rational arithmetic
 * and converts the positive final result to integer minor units using half-up rounding.
 */
export function evaluateCalculatorExpression(
  rawExpression: string,
  exponent: CurrencyExponent = DEFAULT_CURRENCY_EXPONENT,
): CalculatorResult {
  if (!isValidCurrencyExponent(exponent)) {
    return {
      ok: false,
      code: 'UNSUPPORTED_EXPONENT',
      message: 'Unsupported currency decimal precision.',
    };
  }

  const exact = evaluateExactRational(rawExpression);
  if (!exact.ok) return exact;

  const { rational, normalizedExpression } = exact;

  if (rational.num <= 0n) {
    return {
      ok: false,
      code: 'NON_POSITIVE_RESULT',
      message: 'Final amount must be greater than zero.',
      rational,
    };
  }

  const scale = pow10BigInt(exponent);
  const scaledNum = rational.num * scale;
  const quotient = scaledNum / rational.den;
  const remainder = scaledNum % rational.den;
  const wasRounded = remainder !== 0n;
  const roundedBig = remainder * 2n >= rational.den ? quotient + 1n : quotient;

  if (roundedBig < BigInt(MIN_AMOUNT_MINOR)) {
    return {
      ok: false,
      code: 'NON_POSITIVE_RESULT',
      message: 'Final amount must be greater than zero.',
      rational,
    };
  }

  if (roundedBig > BigInt(MAX_AMOUNT_MINOR)) {
    return {
      ok: false,
      code: 'AMOUNT_OVERFLOW',
      message: 'Amount exceeds the maximum supported single-entry limit.',
      rational,
    };
  }

  const amountMinor = Number(roundedBig);
  if (!Number.isSafeInteger(amountMinor)) {
    return {
      ok: false,
      code: 'AMOUNT_OVERFLOW',
      message: 'Amount exceeds safe integer precision.',
      rational,
    };
  }

  const exactPreview = formatRationalDecimal(
    rational,
    exponent + 4,
    true,
  );

  return {
    ok: true,
    amountMinor,
    rational,
    wasRounded,
    exactPreview,
    normalizedExpression,
  };
}

/**
 * Checks whether appending a decimal point to the current expression starts a valid decimal token.
 */
export function canAppendDecimal(expression: string): boolean {
  let i = expression.length - 1;
  while (i >= 0) {
    const ch = expression[i];
    if (ch === undefined) break;
    if (ch === '.') return false;
    if (isDigit(ch)) {
      i -= 1;
      continue;
    }
    break;
  }
  return true;
}
