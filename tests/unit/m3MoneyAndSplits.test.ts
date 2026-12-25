import { describe, expect, it } from 'vitest';
import {
  computeEqualSplitShares,
  formatMinorAmount,
  formatMinorToInputString,
  parseAmountToMinor,
  validateCustomSplitShares,
  validateExpenseInput,
} from '../../src/domain/expenses/moneyAndSplits';

describe('M3 money parsing & formatting (zero floating-point math)', () => {
  it('parses valid decimal inputs into exact integer minor units across exponents', () => {
    expect(parseAmountToMinor('125.5', 2)).toEqual({ ok: true, amountMinor: 12550 });
    expect(parseAmountToMinor('125.50', 2)).toEqual({ ok: true, amountMinor: 12550 });
    expect(parseAmountToMinor('19.99', 2)).toEqual({ ok: true, amountMinor: 1999 });
    expect(parseAmountToMinor('1,000', 0)).toEqual({ ok: true, amountMinor: 1000 });
    expect(parseAmountToMinor('1.250', 3)).toEqual({ ok: true, amountMinor: 1250 });
  });

  it('rejects extra decimals, zero, negative, non-numeric, and overflow amounts', () => {
    expect(parseAmountToMinor('10.125', 2).ok).toBe(false);
    expect(parseAmountToMinor('10.5', 0).ok).toBe(false);
    expect(parseAmountToMinor('0', 2).ok).toBe(false);
    expect(parseAmountToMinor('-10', 2).ok).toBe(false);
    expect(parseAmountToMinor('abc', 2).ok).toBe(false);
    expect(parseAmountToMinor('999999999999', 2).ok).toBe(false);
  });

  it('formats minor units using BigInt division with Indian and standard grouping', () => {
    expect(formatMinorAmount(12500050, 'INR', 2)).toBe('₹1,25,000.50');
    expect(formatMinorAmount(10001, 'INR', 2)).toBe('₹100.01');
    expect(formatMinorAmount(123456, 'USD', 2)).toBe('$1,234.56');
    expect(formatMinorAmount(1000, 'JPY', 0)).toBe('¥1,000');
    expect(formatMinorToInputString(10001, 2)).toBe('100.01');
  });
});

describe('M3 deterministic equal & custom splits', () => {
  it('distributes remainder deterministically by friendId code-unit ascending', () => {
    const r1 = computeEqualSplitShares(10001, ['f-c', 'f-a', 'f-b']);
    const r2 = computeEqualSplitShares(10001, ['f-b', 'f-c', 'f-a']);
    expect(r1).toEqual({
      ok: true,
      value: [
        { friendId: 'f-a', shareAmountMinor: 3334 },
        { friendId: 'f-b', shareAmountMinor: 3334 },
        { friendId: 'f-c', shareAmountMinor: 3333 },
      ],
    });
    expect(r2).toEqual(r1);
  });

  it('rejects equal split when total < participant count or duplicates exist', () => {
    expect(computeEqualSplitShares(2, ['f-a', 'f-b', 'f-c']).ok).toBe(false);
    expect(computeEqualSplitShares(100, ['f-a', 'f-a']).ok).toBe(false);
    expect(computeEqualSplitShares(100, []).ok).toBe(false);
  });

  it('rejects custom split mismatches (even ±1 minor unit), zero shares, and duplicates', () => {
    expect(
      validateCustomSplitShares(
        10001,
        [
          { friendId: 'f-a', shareAmountMinor: 6001 },
          { friendId: 'f-b', shareAmountMinor: 4000 },
        ],
        'INR',
        2,
      ).ok,
    ).toBe(true);

    const under = validateCustomSplitShares(
      10001,
      [
        { friendId: 'f-a', shareAmountMinor: 6000 },
        { friendId: 'f-b', shareAmountMinor: 4000 },
      ],
      'INR',
      2,
    );
    expect(under.ok).toBe(false);
    if (!under.ok) expect(under.errors.shares).toMatch(/remaining/);

    const over = validateCustomSplitShares(
      10000,
      [
        { friendId: 'f-a', shareAmountMinor: 6001 },
        { friendId: 'f-b', shareAmountMinor: 4000 },
      ],
      'INR',
      2,
    );
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.errors.shares).toMatch(/over/);

    expect(
      validateCustomSplitShares(
        1000,
        [
          { friendId: 'f-a', shareAmountMinor: 1000 },
          { friendId: 'f-b', shareAmountMinor: 0 },
        ],
        'INR',
        2,
      ).ok,
    ).toBe(false);
  });
});

describe('M3 expense input validation', () => {
  it('allows independent payer and pre-trip historical dates', () => {
    const result = validateExpenseInput(
      {
        tripId: 't1',
        description: 'Pre-trip flight tickets',
        totalAmountMinor: 10001,
        currencyCode: 'INR',
        payerFriendId: 'f-payer',
        expenseDate: '2026-01-10',
        splitMethod: 'EQUAL',
        categoryId: 'cat_transport',
        participants: [{ friendId: 'f-b' }, { friendId: 'f-a' }],
      },
      {
        tripCurrencyCode: 'INR',
        tripCurrencyExponent: 2,
        allowedTripFriendIds: new Set(['f-payer', 'f-a', 'f-b']),
        validCategoryIds: new Set(['cat_transport']),
      },
    );
    expect(result.ok).toBe(true);
  });

  it('rejects invalid calendar dates, currency mismatches, and cross-trip friends', () => {
    expect(
      validateExpenseInput(
        {
          tripId: 't1',
          description: 'Hotel',
          totalAmountMinor: 5000,
          currencyCode: 'INR',
          payerFriendId: 'f-a',
          expenseDate: '2026-02-30',
          splitMethod: 'EQUAL',
          categoryId: null,
          participants: [{ friendId: 'f-a' }],
        },
        {
          tripCurrencyCode: 'INR',
          tripCurrencyExponent: 2,
          allowedTripFriendIds: new Set(['f-a']),
        },
      ).ok,
    ).toBe(false);

    expect(
      validateExpenseInput(
        {
          tripId: 't1',
          description: 'Hotel',
          totalAmountMinor: 5000,
          currencyCode: 'USD',
          payerFriendId: 'f-a',
          expenseDate: '2026-03-01',
          splitMethod: 'EQUAL',
          categoryId: null,
          participants: [{ friendId: 'f-a' }],
        },
        {
          tripCurrencyCode: 'INR',
          tripCurrencyExponent: 2,
          allowedTripFriendIds: new Set(['f-a']),
        },
      ).ok,
    ).toBe(false);
  });
});
