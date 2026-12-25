import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CURRENCY_CODE,
  DEFAULT_CURRENCY_EXPONENT,
  inferDefaultCurrencyExponent,
  type Friend,
} from '../../src/domain/entities/types';
import {
  findPotentialDuplicateFriends,
  isValidCurrencyExponent,
  isValidDateRange,
  looksLikeSensitiveCredential,
  validateFriendInput,
  validateTripInput,
} from '../../src/domain/validation/guards';

describe('M2 domain validation — trips, currencies, dates, friends', () => {
  it('applies INR and exponent 2 defaults for trips and allows optional fields', () => {
    const result = validateTripInput({ name: '  Goa Trip  ' });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual({
        name: 'Goa Trip',
        description: null,
        currencyCode: DEFAULT_CURRENCY_CODE,
        currencyExponent: DEFAULT_CURRENCY_EXPONENT,
        startDate: null,
        endDate: null,
      });
    }
  });

  it('supports valid custom currency codes and exponents and rejects invalid ones', () => {
    expect(inferDefaultCurrencyExponent('JPY')).toBe(0);
    expect(inferDefaultCurrencyExponent('KWD')).toBe(3);
    expect(inferDefaultCurrencyExponent('INR')).toBe(2);
    expect(isValidCurrencyExponent(0)).toBe(true);
    expect(isValidCurrencyExponent(2)).toBe(true);
    expect(isValidCurrencyExponent(3)).toBe(true);
    expect(isValidCurrencyExponent(4)).toBe(true);
    expect(isValidCurrencyExponent(1)).toBe(false);
    expect(isValidCurrencyExponent(5)).toBe(false);
    expect(isValidCurrencyExponent(-1)).toBe(false);

    const invalid = validateTripInput({
      name: 'Euro Trip',
      currencyCode: 'EU',
      currencyExponent: 7,
    });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.errors.currencyCode).toBeTruthy();
      expect(invalid.errors.currencyExponent).toBeTruthy();
    }
  });

  it('rejects end dates earlier than start dates and malformed dates', () => {
    expect(isValidDateRange(null, null)).toBe(true);
    expect(isValidDateRange('2026-12-01', null)).toBe(true);
    expect(isValidDateRange(null, '2026-12-05')).toBe(true);
    expect(isValidDateRange('2026-12-05', '2026-12-05')).toBe(true);
    expect(isValidDateRange('2026-12-05', '2026-12-04')).toBe(false);
    expect(isValidDateRange('2026-02-30', null)).toBe(false);

    const invalid = validateTripInput({
      name: 'Bad Dates',
      startDate: '2026-12-10',
      endDate: '2026-12-01',
    });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.errors.endDate).toMatch(/earlier/i);
    }
  });

  it('validates friend names and rejects credential-like payment handles', () => {
    expect(validateFriendInput({ displayName: '   ' }).ok).toBe(false);

    const ok = validateFriendInput({
      displayName: '  Priya Nair ',
      paymentHandle: ' priya@upi ',
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.value).toEqual({
        displayName: 'Priya Nair',
        paymentHandle: 'priya@upi',
      });
    }

    expect(looksLikeSensitiveCredential('arjun@upi')).toBe(false);
    expect(looksLikeSensitiveCredential('Pays via bank transfer')).toBe(false);
    expect(looksLikeSensitiveCredential('UPI PIN 1234')).toBe(true);
    expect(looksLikeSensitiveCredential('otp: 445566')).toBe(true);
    expect(looksLikeSensitiveCredential('password=secret')).toBe(true);

    const badHandle = validateFriendInput({
      displayName: 'Rahul',
      paymentHandle: 'UPI PIN 9876',
    });
    expect(badHandle.ok).toBe(false);
    if (!badHandle.ok) {
      expect(badHandle.errors.paymentHandle).toMatch(/PIN|OTP|password/i);
    }
  });

  it('flags potential duplicate display names case-insensitively without merging identities', () => {
    const friends: readonly Friend[] = [
      {
        id: 'f-1',
        displayName: 'Arjun Kumar',
        paymentHandle: 'arjun1@upi',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        archivedAt: null,
      },
      {
        id: 'f-2',
        displayName: 'Meera',
        paymentHandle: null,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        archivedAt: null,
      },
    ];

    const matches = findPotentialDuplicateFriends(friends, '  arjun   kumar ');
    expect(matches.map((f) => f.id)).toEqual(['f-1']);
    expect(findPotentialDuplicateFriends(friends, 'Arjun Kumar', 'f-1')).toEqual([]);
    expect(friends).toHaveLength(2);
  });
});
