import { describe, expect, it } from 'vitest';
import { calculateTripBalances } from '../../src/domain/balances/balanceEngine';
import type {
  Category,
  Expense,
  ExpenseParticipant,
  Friend,
  Settlement,
  Trip,
} from '../../src/domain/entities/types';
import {
  computeTripReports,
  formatBasisPointsPercent,
} from '../../src/domain/reports/tripReports';
import {
  buildPaymentReminderText,
  buildUpiPaymentLink,
  findDuplicateSettlements,
  isLikelyUpiVpa,
  suggestMinimumTransfers,
  validateSettlementInput,
} from '../../src/domain/settlements/settlementEngine';

const NOW = '2026-12-01T10:00:00.000Z';

function makeTrip(overrides: Partial<Trip> = {}): Trip {
  return {
    id: 'trip-1',
    name: 'Goa Trip',
    description: null,
    currencyCode: 'INR',
    currencyExponent: 2,
    startDate: '2026-12-01',
    endDate: '2026-12-05',
    createdAt: NOW,
    updatedAt: NOW,
    archivedAt: null,
    ...overrides,
  };
}

function makeFriend(id: string, displayName: string, paymentHandle: string | null = null): Friend {
  return {
    id,
    displayName,
    paymentHandle,
    createdAt: NOW,
    updatedAt: NOW,
    archivedAt: null,
  };
}

function makeSettlement(overrides: Partial<Settlement> = {}): Settlement {
  return {
    id: 'stl-1',
    tripId: 'trip-1',
    fromFriendId: 'f-b',
    toFriendId: 'f-a',
    amountMinor: 50000,
    currencyCode: 'INR',
    settlementDate: '2026-12-03',
    paymentMethod: 'UPI',
    reference: null,
    notes: null,
    status: 'RECORDED',
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    ...overrides,
  };
}

describe('M5 settlement validation and duplicate detection', () => {
  it('accepts valid settlement input and normalizes optional text', () => {
    const res = validateSettlementInput(
      {
        tripId: 'trip-1',
        fromFriendId: 'f-b',
        toFriendId: 'f-a',
        amountMinor: 12500,
        currencyCode: 'inr',
        settlementDate: '2026-12-03',
        paymentMethod: 'UPI',
        reference: '  UTR123  ',
        notes: '   ',
      },
      {
        tripCurrencyCode: 'INR',
        allowedTripFriendIds: new Set(['f-a', 'f-b']),
      },
    );

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.currencyCode).toBe('INR');
      expect(res.value.reference).toBe('UTR123');
      expect(res.value.notes).toBeNull();
    }
  });

  it('rejects self-settlement, cross-trip friends, currency mismatch, and zero/negative amounts', () => {
    const res = validateSettlementInput(
      {
        tripId: 'trip-1',
        fromFriendId: 'f-a',
        toFriendId: 'f-a',
        amountMinor: 0,
        currencyCode: 'USD',
        settlementDate: '2026-13-40',
        paymentMethod: 'UPI',
      },
      {
        tripCurrencyCode: 'INR',
        allowedTripFriendIds: new Set(['f-a']),
      },
    );

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.toFriendId).toBeDefined();
      expect(res.errors.amount).toBeDefined();
      expect(res.errors.currencyCode).toBeDefined();
      expect(res.errors.settlementDate).toBeDefined();
    }

    const outsider = validateSettlementInput(
      {
        tripId: 'trip-1',
        fromFriendId: 'f-outsider',
        toFriendId: 'f-a',
        amountMinor: 500,
        currencyCode: 'INR',
        settlementDate: '2026-12-03',
        paymentMethod: 'CASH',
      },
      {
        tripCurrencyCode: 'INR',
        allowedTripFriendIds: new Set(['f-a', 'f-b']),
      },
    );
    expect(outsider.ok).toBe(false);
  });

  it('detects active duplicates and ignores soft-deleted settlements', () => {
    const active = makeSettlement({ id: 'stl-active', deletedAt: null });
    const deleted = makeSettlement({ id: 'stl-deleted', deletedAt: NOW });
    const matches = findDuplicateSettlements([active, deleted], {
      tripId: 'trip-1',
      fromFriendId: 'f-b',
      toFriendId: 'f-a',
      amountMinor: 50000,
      settlementDate: '2026-12-03',
    });

    expect(matches).toHaveLength(1);
    expect(matches[0]?.id).toBe('stl-active');
  });
});

describe('M5 minimum-transfer settlement solver', () => {
  it('deterministically settles all balances to zero', () => {
    const trip = makeTrip();
    const friends = [
      makeFriend('f-a', 'Asha', 'asha@upi'),
      makeFriend('f-b', 'Bala'),
      makeFriend('f-c', 'Chitra'),
    ];
    const expenses: Expense[] = [
      {
        id: 'e-1',
        tripId: trip.id,
        description: 'Hotel',
        totalAmountMinor: 90000,
        currencyCode: 'INR',
        payerFriendId: 'f-a',
        expenseDate: '2026-12-01',
        splitMethod: 'EQUAL',
        paymentMode: null,
        categoryId: 'cat-stay',
        notes: null,
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null,
      },
    ];
    const participants: ExpenseParticipant[] = [
      { id: 'p-1', expenseId: 'e-1', friendId: 'f-a', shareAmountMinor: 30000 },
      { id: 'p-2', expenseId: 'e-1', friendId: 'f-b', shareAmountMinor: 30000 },
      { id: 'p-3', expenseId: 'e-1', friendId: 'f-c', shareAmountMinor: 30000 },
    ];

    const summary = calculateTripBalances({
      trip,
      friends,
      expenses,
      expenseParticipants: participants,
      settlements: [],
    });

    const transfers = suggestMinimumTransfers(summary.rows);
    expect(transfers).toHaveLength(2);
    expect(transfers[0]).toMatchObject({ fromFriendId: 'f-b', toFriendId: 'f-a', amountMinor: 30000 });
    expect(transfers[1]).toMatchObject({ fromFriendId: 'f-c', toFriendId: 'f-a', amountMinor: 30000 });

    const recorded: Settlement[] = transfers.map((t, index) =>
      makeSettlement({
        id: `s-${index}`,
        fromFriendId: t.fromFriendId,
        toFriendId: t.toFriendId,
        amountMinor: t.amountMinor,
      }),
    );

    const after = calculateTripBalances({
      trip,
      friends,
      expenses,
      expenseParticipants: participants,
      settlements: recorded,
    });
    expect(after.rows.every((row) => row.netBalanceMinor === 0)).toBe(true);
    expect(after.invariants.allPassed).toBe(true);
  });
});

describe('M5 UPI payment link and reminder helpers', () => {
  it('builds upi://pay links only for INR and valid VPAs', () => {
    expect(isLikelyUpiVpa('asha.k@okicici')).toBe(true);
    expect(isLikelyUpiVpa('not-a-vpa')).toBe(false);

    const valid = buildUpiPaymentLink({
      payeeVpa: 'asha.k@okicici',
      payeeName: 'Asha',
      amountMinor: 12345,
      currencyCode: 'INR',
      currencyExponent: 2,
      note: 'Goa Trip',
    });
    expect(valid).toContain('upi://pay?');
    expect(valid).toContain('am=123.45');
    expect(valid).toContain('cu=INR');

    expect(
      buildUpiPaymentLink({
        payeeVpa: 'asha.k@okicici',
        payeeName: 'Asha',
        amountMinor: 12345,
        currencyCode: 'USD',
        currencyExponent: 2,
        note: 'Goa Trip',
      }),
    ).toBeNull();

    expect(
      buildUpiPaymentLink({
        payeeVpa: 'invalid',
        payeeName: 'Asha',
        amountMinor: 12345,
        currencyCode: 'INR',
        currencyExponent: 2,
        note: 'Goa Trip',
      }),
    ).toBeNull();
  });

  it('formats payment reminder text cleanly with optional handle', () => {
    const text = buildPaymentReminderText({
      tripName: 'Goa Trip',
      fromName: 'Bala',
      toName: 'Asha',
      amountMinor: 50000,
      currencyCode: 'INR',
      currencyExponent: 2,
      paymentHandle: 'asha@upi',
    });
    expect(text).toContain('Bala');
    expect(text).toContain('Asha');
    expect(text).toContain('Goa Trip');
    expect(text).toContain('asha@upi');
  });
});

describe('M5 ledger-derived reports', () => {
  it('reconciles category totals, paid, share, and settlement summaries with M4 balances', () => {
    const trip = makeTrip();
    const friends = [makeFriend('f-a', 'Asha'), makeFriend('f-b', 'Bala')];
    const categories: Category[] = [
      { id: 'cat-food', name: 'Food', iconKey: 'utensils', isDefault: true, sortOrder: 1 },
      { id: 'cat-stay', name: 'Stay', iconKey: 'bed', isDefault: true, sortOrder: 2 },
    ];
    const expenses: Expense[] = [
      {
        id: 'e-1',
        tripId: trip.id,
        description: 'Dinner',
        totalAmountMinor: 10000,
        currencyCode: 'INR',
        payerFriendId: 'f-a',
        expenseDate: '2026-12-01',
        splitMethod: 'EQUAL',
        paymentMode: null,
        categoryId: 'cat-food',
        notes: null,
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null,
      },
      {
        id: 'e-2',
        tripId: trip.id,
        description: 'Deleted misc',
        totalAmountMinor: 99999,
        currencyCode: 'INR',
        payerFriendId: 'f-a',
        expenseDate: '2026-12-01',
        splitMethod: 'EQUAL',
        paymentMode: null,
        categoryId: null,
        notes: null,
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: NOW,
      },
      {
        id: 'e-3',
        tripId: trip.id,
        description: 'Cab',
        totalAmountMinor: 5000,
        currencyCode: 'INR',
        payerFriendId: 'f-b',
        expenseDate: '2026-12-02',
        splitMethod: 'EQUAL',
        paymentMode: null,
        categoryId: null,
        notes: null,
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null,
      },
    ];
    const participants: ExpenseParticipant[] = [
      { id: 'p-1', expenseId: 'e-1', friendId: 'f-a', shareAmountMinor: 5000 },
      { id: 'p-2', expenseId: 'e-1', friendId: 'f-b', shareAmountMinor: 5000 },
      { id: 'p-3', expenseId: 'e-3', friendId: 'f-a', shareAmountMinor: 2500 },
      { id: 'p-4', expenseId: 'e-3', friendId: 'f-b', shareAmountMinor: 2500 },
    ];

    const report = computeTripReports({
      trip,
      friends,
      categories,
      expenses,
      expenseParticipants: participants,
      settlements: [],
    });

    expect(report.balanceSummary.totalSpentMinor).toBe(15000);
    expect(report.categoryTotalMinor).toBe(15000);
    expect(report.categoryTotalMatchesSpend).toBe(true);
    expect(report.largestExpenseMinor).toBe(10000);
    expect(report.averageExpenseMinor).toBe(7500);
    expect(report.outstandingCreditors).toHaveLength(1);
    expect(report.outstandingDebtors).toHaveLength(1);
    expect(report.settledFriends).toHaveLength(0);
    expect(formatBasisPointsPercent(6666)).toBe('66.6%');
  });
});
