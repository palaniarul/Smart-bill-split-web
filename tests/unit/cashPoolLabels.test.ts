import { describe, expect, it } from 'vitest';
import type { Expense, ExpenseFundingAllocation, Friend } from '../../src/domain/entities/types';
import {
  computePaymentModeBreakdown,
  formatFundingErrorMessage,
  formatFundingSourceLabel,
  formatPaymentModeLabel,
  summarizeExpenseFunding,
} from '../../src/features/cashPool/cashPoolLabels';

const friends = new Map<string, Pick<Friend, 'displayName'>>([
  ['f-arun', { displayName: 'Arun' }],
  ['f-vijay', { displayName: 'Vijay' }],
]);

describe('Stage 5 cashPoolLabels helpers', () => {
  it('formats payment modes and funding sources consistently', () => {
    expect(formatPaymentModeLabel(null)).toBe('Unspecified');
    expect(formatPaymentModeLabel(null, 'Not specified')).toBe('Not specified');
    expect(formatPaymentModeLabel('CASH')).toBe('Cash');
    expect(formatPaymentModeLabel('UPI')).toBe('UPI');
    expect(formatPaymentModeLabel('CREDIT_CARD')).toBe('Credit Card');
    expect(formatFundingSourceLabel('FRIEND_POOL')).toBe('Cash Pool');
    expect(formatFundingSourceLabel('PERSONAL')).toBe('Personal');
  });

  it('summarizes expense funding without showing a single payment mode when allocations exist', () => {
    expect(summarizeExpenseFunding({ paymentMode: 'CASH' }, [])).toBe('Cash');
    expect(summarizeExpenseFunding({ paymentMode: null }, [])).toBeNull();
    expect(summarizeExpenseFunding({ paymentMode: 'UPI' }, [{ sourceType: 'FRIEND_POOL' }])).toBe(
      'Cash Pool',
    );
    expect(summarizeExpenseFunding({ paymentMode: null }, [{ sourceType: 'PERSONAL' }])).toBe(
      'Personal funding',
    );
    expect(
      summarizeExpenseFunding(
        { paymentMode: null },
        [{ sourceType: 'FRIEND_POOL' }, { sourceType: 'PERSONAL' }],
      ),
    ).toBe('Mixed funding');
  });

  it('translates raw UUIDs and minor-unit amounts in repository/domain errors', () => {
    const reqErr = formatFundingErrorMessage(
      'Insufficient Cash Pool balance for contributor "f-arun" (available: 15050, requested: 20000).',
      friends,
      'INR',
      2,
    );
    expect(reqErr).toContain('Arun');
    expect(reqErr).not.toContain('f-arun');
    expect(reqErr).toContain('150.50');
    expect(reqErr).toContain('200.00');

    const restoreErr = formatFundingErrorMessage(
      'Cannot restore expense because Cash Pool balance for contributor "f-vijay" is insufficient (available: 500, required: 1000).',
      friends,
      'INR',
      2,
    );
    expect(restoreErr).toContain('Vijay');
    expect(restoreErr).not.toContain('f-vijay');
    expect(restoreErr).toContain('5.00');
    expect(restoreErr).toContain('10.00');

    const reduceErr = formatFundingErrorMessage(
      'Cannot reduce contribution below active Cash Pool spend (committed: 12000, remaining with edit: 8000).',
      friends,
      'INR',
      2,
    );
    expect(reduceErr).toContain('120.00');
    expect(reduceErr).toContain('80.00');

    const deleteErr = formatFundingErrorMessage(
      'Cannot delete contribution because active Cash Pool expenses depend on it (committed: 5000, remaining contributions: 0).',
      friends,
      'INR',
      2,
    );
    expect(deleteErr).toContain('50.00');
    expect(deleteErr).toContain('0.00');

    const sumErr = formatFundingErrorMessage(
      'Funding allocations total (4500) must exactly equal the expense total (5000).',
      friends,
      'INR',
      2,
    );
    expect(sumErr).toContain('45.00');
    expect(sumErr).toContain('50.00');

    const updateErr = formatFundingErrorMessage(
      'Expense total (6000) does not match existing funding allocations (5000).',
      friends,
      'INR',
      2,
    );
    expect(updateErr).toContain('60.00');
    expect(updateErr).toContain('50.00');

    const unknownErr = formatFundingErrorMessage(
      'Insufficient Cash Pool balance for contributor "unknown-id" (available: 0, requested: 100).',
      friends,
      'INR',
      2,
    );
    expect(unknownErr).toContain('this contributor');
    expect(unknownErr).not.toContain('unknown-id');
  });

  it('computes strictly non-double-counting payment mode breakdown matching active trip spend', () => {
    const expenses: Pick<
      Expense,
      'id' | 'tripId' | 'currencyCode' | 'deletedAt' | 'paymentMode' | 'totalAmountMinor'
    >[] = [
      { id: 'e1', tripId: 't1', currencyCode: 'INR', deletedAt: null, paymentMode: 'CASH', totalAmountMinor: 10000 },
      { id: 'e2', tripId: 't1', currencyCode: 'INR', deletedAt: null, paymentMode: 'UPI', totalAmountMinor: 25000 },
      { id: 'e3', tripId: 't1', currencyCode: 'INR', deletedAt: null, paymentMode: 'CREDIT_CARD', totalAmountMinor: 30000 },
      { id: 'e4', tripId: 't1', currencyCode: 'INR', deletedAt: null, paymentMode: null, totalAmountMinor: 15000 },
      { id: 'e5', tripId: 't1', currencyCode: 'INR', deletedAt: null, paymentMode: null, totalAmountMinor: 40000 },
      // Excluded: soft-deleted
      { id: 'e6', tripId: 't1', currencyCode: 'INR', deletedAt: '2026-12-10T00:00:00.000Z', paymentMode: 'CASH', totalAmountMinor: 99999 },
      // Excluded: other trip
      { id: 'e7', tripId: 't2', currencyCode: 'INR', deletedAt: null, paymentMode: 'CASH', totalAmountMinor: 88888 },
    ];
    const allocations: Pick<ExpenseFundingAllocation, 'expenseId'>[] = [
      { expenseId: 'e5' },
      { expenseId: 'e5' }, // multiple slices for same expense must still count expense ONCE
    ];

    const breakdown = computePaymentModeBreakdown(expenses, allocations, 't1', 'INR');
    const byKey = new Map(breakdown.map((row) => [row.key, row]));

    expect(byKey.get('CASH')).toMatchObject({ expenseCount: 1, totalMinor: 10000 });
    expect(byKey.get('UPI')).toMatchObject({ expenseCount: 1, totalMinor: 25000 });
    expect(byKey.get('CREDIT_CARD')).toMatchObject({ expenseCount: 1, totalMinor: 30000 });
    expect(byKey.get('UNSPECIFIED')).toMatchObject({ expenseCount: 1, totalMinor: 15000 });
    expect(byKey.get('ALLOCATED')).toMatchObject({ expenseCount: 1, totalMinor: 40000 });

    const totalMinor = breakdown.reduce((acc, row) => acc + row.totalMinor, 0);
    const totalCount = breakdown.reduce((acc, row) => acc + row.expenseCount, 0);
    expect(totalMinor).toBe(120000);
    expect(totalCount).toBe(5);
  });
});
