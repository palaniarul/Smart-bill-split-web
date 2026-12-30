import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAX_AMOUNT_MINOR, type CurrencyExponent } from '../../src/domain/entities/types';
import {
  canAppendDecimal,
  evaluateCalculatorExpression,
  evaluateExactRational,
  MAX_EXPRESSION_LENGTH,
  MAX_TOKENS,
} from '../../src/domain/expenses/calculatorEngine';

describe('Stage 2 — calculatorEngine (BigInt rational arithmetic)', () => {
  describe('mandatory unary minus operator (distinct right-associative operator)', () => {
    it.each([
      { expr: '2 * -3', num: -6n, den: 1n },
      { expr: '-2 * -3', num: 6n, den: 1n },
      { expr: '10 + -5', num: 5n, den: 1n },
      { expr: '2 - -3', num: 5n, den: 1n },
      { expr: '-5 + 10', num: 5n, den: 1n },
      { expr: '--5', num: 5n, den: 1n },
      { expr: '10 / -2 + 8', num: 3n, den: 1n },
      { expr: '-10 * -2.5', num: 25n, den: 1n },
    ])('evaluates $expr exactly as $num/$den', ({ expr, num, den }) => {
      const result = evaluateExactRational(expr);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.rational).toEqual({ num, den });
      }
    });

    it('rejects negative final result -2 * 3 when converting to expense amount', () => {
      const res = evaluateCalculatorExpression('2 * -3', 2);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe('NON_POSITIVE_RESULT');
        expect(res.rational).toEqual({ num: -6n, den: 1n });
      }
    });

    it('accepts positive final result from unary-minus multiplication -2 * -3', () => {
      const res = evaluateCalculatorExpression('-2 * -3', 2);
      expect(res).toMatchObject({
        ok: true,
        amountMinor: 600,
        wasRounded: false,
      });
    });

    it('accepts 10 + -5, 2 - -3, and -5 + 10 as 500 paise', () => {
      for (const expr of ['10 + -5', '2 - -3', '-5 + 10']) {
        const res = evaluateCalculatorExpression(expr, 2);
        expect(res).toMatchObject({
          ok: true,
          amountMinor: 500,
          wasRounded: false,
        });
      }
    });
  });

  describe('parentheses explicitly unsupported', () => {
    it.each(['(2 + 3) * 4', '(5)', '10 / (2 + 3)'])('rejects %s as INVALID_CHARACTER', (expr) => {
      const res = evaluateCalculatorExpression(expr, 2);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe('INVALID_CHARACTER');
      }
    });
  });

  describe('precedence, associativity, display operators, and exact decimals', () => {
    it('evaluates exact BigInt decimals with zero IEEE-754 drift', () => {
      expect(evaluateCalculatorExpression('0.1 + 0.2', 2)).toMatchObject({
        ok: true,
        amountMinor: 30,
        wasRounded: false,
        exactPreview: '0.3',
      });
      expect(evaluateCalculatorExpression('1250 + 850 + 300', 2)).toMatchObject({
        ok: true,
        amountMinor: 240000,
        wasRounded: false,
        exactPreview: '2400',
      });
    });

    it('respects operator precedence and left associativity', () => {
      expect(evaluateCalculatorExpression('2 + 3 * 4', 2)).toMatchObject({
        ok: true,
        amountMinor: 1400,
      });
      expect(evaluateCalculatorExpression('20 - 12 / 3', 2)).toMatchObject({
        ok: true,
        amountMinor: 1600,
      });
      expect(evaluateCalculatorExpression('10 - 3 - 2', 2)).toMatchObject({
        ok: true,
        amountMinor: 500,
      });
      expect(evaluateCalculatorExpression('24 / 6 / 2', 2)).toMatchObject({
        ok: true,
        amountMinor: 200,
      });
    });

    it('normalizes display and keyboard operators (×, ÷, −, x, X)', () => {
      expect(evaluateCalculatorExpression('100 ÷ 4 × 2 − 10', 2)).toMatchObject({
        ok: true,
        amountMinor: 4000,
      });
      expect(evaluateCalculatorExpression('5x3 + 2X4', 2)).toMatchObject({
        ok: true,
        amountMinor: 2300,
      });
    });

    it('supports leading-dot decimals and intermediate negative/large values', () => {
      expect(evaluateCalculatorExpression('.5 + .25', 2)).toMatchObject({
        ok: true,
        amountMinor: 75,
      });
      expect(evaluateCalculatorExpression('100 - 200 + 500', 2)).toMatchObject({
        ok: true,
        amountMinor: 40000,
      });
      expect(evaluateCalculatorExpression('1000000000 * 2 / 4', 2)).toMatchObject({
        ok: true,
        amountMinor: 50000000000,
      });
    });
  });

  describe('half-up rounding and currency exponents', () => {
    it('rounds repeating division half-up with transparent preview', () => {
      expect(evaluateCalculatorExpression('100 / 3', 2)).toMatchObject({
        ok: true,
        amountMinor: 3333,
        wasRounded: true,
        exactPreview: '33.333333…',
      });
      expect(evaluateCalculatorExpression('200 / 3', 2)).toMatchObject({
        ok: true,
        amountMinor: 6667,
        wasRounded: true,
        exactPreview: '66.666666…',
      });
    });

    it('applies half-up boundary cleanly at 0.005 (accepted) vs 0.004 (rejected)', () => {
      expect(evaluateCalculatorExpression('1 / 200', 2)).toMatchObject({
        ok: true,
        amountMinor: 1,
        wasRounded: true,
        exactPreview: '0.005',
      });
      const res = evaluateCalculatorExpression('1 / 250', 2);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe('NON_POSITIVE_RESULT');
      }
    });

    it('supports all configured currency exponents (0, 2, 3, 4)', () => {
      expect(evaluateCalculatorExpression('100 / 3', 0)).toMatchObject({
        ok: true,
        amountMinor: 33,
        wasRounded: true,
      });
      expect(evaluateCalculatorExpression('10.123', 3)).toMatchObject({
        ok: true,
        amountMinor: 10123,
        wasRounded: false,
      });
      expect(evaluateCalculatorExpression('1.2345', 4)).toMatchObject({
        ok: true,
        amountMinor: 12345,
        wasRounded: false,
      });
    });

    it('rejects unsupported currency exponent', () => {
      const res = evaluateCalculatorExpression('10', 5 as unknown as CurrencyExponent);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe('UNSUPPORTED_EXPONENT');
      }
    });
  });

  describe('bounds, overflow, malformed input, and security', () => {
    it('accepts MAX_AMOUNT_MINOR exactly and rejects post-rounding overflow', () => {
      expect(evaluateCalculatorExpression('999999999.99', 2)).toMatchObject({
        ok: true,
        amountMinor: MAX_AMOUNT_MINOR,
        wasRounded: false,
      });
      const overflow = evaluateCalculatorExpression('999999999.995', 2);
      expect(overflow.ok).toBe(false);
      if (!overflow.ok) {
        expect(overflow.code).toBe('AMOUNT_OVERFLOW');
      }
    });

    it('rejects division by zero, zero results, and malformed/malicious inputs', () => {
      expect(evaluateCalculatorExpression('100 / 0', 2)).toMatchObject({
        ok: false,
        code: 'DIVISION_BY_ZERO',
      });
      expect(evaluateCalculatorExpression('10 / 0.0', 2)).toMatchObject({
        ok: false,
        code: 'DIVISION_BY_ZERO',
      });
      expect(evaluateCalculatorExpression('0', 2)).toMatchObject({
        ok: false,
        code: 'NON_POSITIVE_RESULT',
      });
      expect(evaluateCalculatorExpression('', 2)).toMatchObject({
        ok: false,
        code: 'EMPTY',
      });
      expect(evaluateCalculatorExpression('   ', 2)).toMatchObject({
        ok: false,
        code: 'EMPTY',
      });
      for (const expr of ['10+', '*5', '+5', '1.2.3', '10 * / 2', '.', '10 / -']) {
        expect(evaluateCalculatorExpression(expr, 2)).toMatchObject({
          ok: false,
          code: 'MALFORMED_EXPRESSION',
        });
      }
      expect(evaluateCalculatorExpression('alert(1)', 2)).toMatchObject({
        ok: false,
        code: 'INVALID_CHARACTER',
      });
    });

    it('enforces expression length, token count, and intermediate BigInt digit caps', () => {
      expect(evaluateCalculatorExpression('1'.repeat(MAX_EXPRESSION_LENGTH + 1), 2)).toMatchObject({
        ok: false,
        code: 'EXPRESSION_TOO_LONG',
      });
      const tooManyTokens = Array.from({ length: MAX_TOKENS }, () => '1').join('+');
      expect(evaluateCalculatorExpression(tooManyTokens, 2)).toMatchObject({
        ok: false,
        code: 'EXPRESSION_TOO_LONG',
      });
      const huge = '999999999999999999999999999999';
      expect(`${huge}*${huge}`.length).toBeLessThanOrEqual(MAX_EXPRESSION_LENGTH);
      expect(evaluateCalculatorExpression(`${huge}*${huge}`, 2)).toMatchObject({
        ok: false,
        code: 'AMOUNT_OVERFLOW',
      });
      expect(evaluateCalculatorExpression(`${huge}*${huge}*${huge}`, 2)).toMatchObject({
        ok: false,
        code: 'EXPRESSION_TOO_LONG',
      });
    });

    it('validates canAppendDecimal per current token', () => {
      expect(canAppendDecimal('')).toBe(true);
      expect(canAppendDecimal('12')).toBe(true);
      expect(canAppendDecimal('12.3')).toBe(false);
      expect(canAppendDecimal('12.3+4')).toBe(true);
      expect(canAppendDecimal('12.3+4.5')).toBe(false);
    });

    it('contains zero eval() or new Function() usage', () => {
      const source = readFileSync(
        resolve(process.cwd(), 'src/domain/expenses/calculatorEngine.ts'),
        'utf8',
      );
      const codeOnly = source
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      expect(codeOnly).not.toMatch(/\beval\s*\(/);
      expect(codeOnly).not.toMatch(/new\s+Function\s*\(/);
    });
  });
});
