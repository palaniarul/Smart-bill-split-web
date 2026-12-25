import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CURRENCY_CODE,
  DEFAULT_CURRENCY_EXPONENT,
  MAX_AMOUNT_MINOR,
  MIN_AMOUNT_MINOR,
} from '../../src/domain/entities/types';
import {
  assertSafeIntegerResult,
  getTodayLocalDate,
  isValidCurrencyCode,
  isValidLocalDateString,
  isValidMinorAmount,
} from '../../src/domain/validation/guards';

describe('M1 foundational domain constants & guards', () => {
  it('matches owner-approved currency and amount bounds (ASSUMP-002, ASSUMP-004, ASSUMP-006)', () => {
    expect(DEFAULT_CURRENCY_CODE).toBe('INR');
    expect(DEFAULT_CURRENCY_EXPONENT).toBe(2);
    expect(MIN_AMOUNT_MINOR).toBe(1);
    expect(MAX_AMOUNT_MINOR).toBe(99_999_999_999);
    expect(Number.isSafeInteger(MAX_AMOUNT_MINOR)).toBe(true);
  });

  it('validates safe integer minor amounts strictly', () => {
    expect(isValidMinorAmount(1)).toBe(true);
    expect(isValidMinorAmount(12550)).toBe(true);
    expect(isValidMinorAmount(MAX_AMOUNT_MINOR)).toBe(true);

    expect(isValidMinorAmount(0)).toBe(false);
    expect(isValidMinorAmount(-100)).toBe(false);
    expect(isValidMinorAmount(12.5)).toBe(false);
    expect(isValidMinorAmount(MAX_AMOUNT_MINOR + 1)).toBe(false);
    expect(isValidMinorAmount(Number.NaN)).toBe(false);
    expect(isValidMinorAmount('100')).toBe(false);
  });

  it('validates ISO 4217 uppercase 3-letter currency codes', () => {
    expect(isValidCurrencyCode('INR')).toBe(true);
    expect(isValidCurrencyCode('USD')).toBe(true);
    expect(isValidCurrencyCode('inr')).toBe(false);
    expect(isValidCurrencyCode('IN')).toBe(false);
    expect(isValidCurrencyCode('INRR')).toBe(false);
  });

  it('validates Gregorian local YYYY-MM-DD dates including leap years', () => {
    expect(isValidLocalDateString('2026-12-24')).toBe(true);
    expect(isValidLocalDateString('2024-02-29')).toBe(true);

    expect(isValidLocalDateString('2026-02-29')).toBe(false);
    expect(isValidLocalDateString('2026-02-30')).toBe(false);
    expect(isValidLocalDateString('2026-13-01')).toBe(false);
    expect(isValidLocalDateString('24-12-2026')).toBe(false);
    expect(isValidLocalDateString('2026-12-24T00:00:00Z')).toBe(false);
  });

  it('formats today local date as YYYY-MM-DD matching local getters', () => {
    const today = getTodayLocalDate();
    expect(isValidLocalDateString(today)).toBe(true);
  });

  it('rejects values outside JavaScript safe integer range', () => {
    expect(assertSafeIntegerResult(42, 'test')).toBe(42);
    expect(() => assertSafeIntegerResult(Number.MAX_SAFE_INTEGER + 1, 'overflow')).toThrow(
      RangeError,
    );
  });
});
