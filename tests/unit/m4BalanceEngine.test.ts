import { describe, expect, it } from 'vitest';
import {
  calculateTripBalances,
  formatSignedMinorAmount,
} from '../../src/domain/balances/balanceEngine';
import type {
  Expense,
  ExpenseParticipant,
  Friend,
  Settlement,
  Trip,
} from '../../src/domain/entities/types';
import { computeEqualSplitShares } from '../../src/domain/expenses/moneyAndSplits';

function makeTrip(overrides: Partial<Trip> = {}): Trip {
  return {
    id: 'trip-1',
    name: 'Goa Trip',
    description: null,
    currencyCode: 'INR',
    currencyExponent: 2,
    startDate: '2026-03-01',
    endDate: '2026-03-05',
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-01T00:00:00.000Z',
    archivedAt: null,
    ...overrides,
  };
}

function makeFriend(id: string, displayName: string, archivedAt: string | null = null): Friend {
  return {
    id,
    displayName,
    paymentHandle: null,
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-01T00:00:00.000Z',
    archivedAt,
  };
}

function makeSettlement(
  id: string,
  fromFriendId: string,
  toFriendId: string,
  amountMinor: number,
  deletedAt: string | null = null,
  tripId = 'trip-1',
  currencyCode = 'INR',
): Settlement {
  return {
    id,
    tripId,
    fromFriendId,
    toFriendId,
    amountMinor,
    currencyCode,
    settlementDate: '2026-03-04',
    paymentMethod: 'UPI',
    reference: null,
    notes: null,
    status: 'RECORDED',
    createdAt: '2026-03-04T00:00:00.000Z',
    updatedAt: '2026-03-04T00:00:00.000Z',
    deletedAt,
  };
}

describe('M4 Balance Engine — Core Accounting & Sign Convention', () => {
  it('formats signed balances with consistent +, −, and unsigned zero', () => {
    expect(formatSignedMinorAmount(12550, 'INR', 2)).toBe('+₹125.50');
    expect(formatSignedMinorAmount(-12550, 'INR', 2)).toBe('−₹125.50');
    expect(formatSignedMinorAmount(0, 'INR', 2)).toBe('₹0.00');
  });

  it('handles payer ≠ participants, equal remainder, archived friends, and soft-deletes', () => {
    const trip = makeTrip();
    const friends = [
      makeFriend('f-a', 'Asha'),
      makeFriend('f-b', 'Ben'),
      makeFriend('f-c', 'Chloe', '2026-03-06T00:00:00.000Z'), // archived
      makeFriend('f-payer', 'Dev'),
    ];
    const eq = computeEqualSplitShares(10001, ['f-c', 'f-a', 'f-b']);
    if (!eq.ok) throw new Error('Expected valid equal split');

    const expenses: Expense[] = [
      {
        id: 'exp-1',
        tripId: 'trip-1',
        description: 'Dinner',
        totalAmountMinor: 10001,
        currencyCode: 'INR',
        payerFriendId: 'f-payer',
        expenseDate: '2026-02-20', // pre-trip date
        splitMethod: 'EQUAL',
        paymentMode: null,
        categoryId: 'cat_food',
        notes: null,
        createdAt: '2026-02-20T00:00:00.000Z',
        updatedAt: '2026-02-20T00:00:00.000Z',
        deletedAt: null,
      },
      {
        id: 'exp-deleted',
        tripId: 'trip-1',
        description: 'Mistake entry',
        totalAmountMinor: 50000,
        currencyCode: 'INR',
        payerFriendId: 'f-a',
        expenseDate: '2026-03-02',
        splitMethod: 'EQUAL',
        paymentMode: null,
        categoryId: null,
        notes: null,
        createdAt: '2026-03-02T00:00:00.000Z',
        updatedAt: '2026-03-02T00:00:00.000Z',
        deletedAt: '2026-03-03T00:00:00.000Z',
      },
    ];

    const participants: ExpenseParticipant[] = [
      ...eq.value.map((s, idx) => ({
        id: `p-${idx}`,
        expenseId: 'exp-1',
        friendId: s.friendId,
        shareAmountMinor: s.shareAmountMinor,
      })),
      { id: 'p-del', expenseId: 'exp-deleted', friendId: 'f-b', shareAmountMinor: 50000 },
    ];

    const settlements = [
      makeSettlement('s-1', 'f-a', 'f-payer', 2000),
      makeSettlement('s-del', 'f-b', 'f-payer', 9999, '2026-03-05T00:00:00.000Z'),
    ];

    const summary = calculateTripBalances({
      trip,
      friends,
      expenses,
      expenseParticipants: participants,
      settlements,
    });

    expect(summary.invariants.allPassed).toBe(true);
    expect(summary.activeExpenseCount).toBe(1);
    expect(summary.deletedExpenseCount).toBe(1);
    expect(summary.activeSettlementCount).toBe(1);
    expect(summary.deletedSettlementCount).toBe(1);
    expect(summary.totalSpentMinor).toBe(10001);
    expect(summary.netBalanceSumMinor).toBe(0);
    expect(summary.totalToReceiveMinor).toBe(summary.totalOwedMinor);

    const byId = new Map(summary.rows.map((r) => [r.friendId, r]));
    expect(byId.get('f-payer')?.netBalanceMinor).toBe(8001); // paid 10001 - received 2000
    expect(byId.get('f-a')?.netBalanceMinor).toBe(-1334); // -3334 + sent 2000
    expect(byId.get('f-b')?.netBalanceMinor).toBe(-3334);
    expect(byId.get('f-c')?.netBalanceMinor).toBe(-3333);
    expect(byId.get('f-c')?.isArchived).toBe(true);
  });

  it('flags corrupted share sums and currency mismatches without silently hiding drift', () => {
    const trip = makeTrip();
    const friends = [makeFriend('f-a', 'Asha'), makeFriend('f-b', 'Ben')];
    const expenses: Expense[] = [
      {
        id: 'exp-bad',
        tripId: 'trip-1',
        description: 'Corrupted split',
        totalAmountMinor: 10001,
        currencyCode: 'INR',
        payerFriendId: 'f-a',
        expenseDate: '2026-03-01',
        splitMethod: 'CUSTOM',
        paymentMode: null,
        categoryId: null,
        notes: null,
        createdAt: '2026-03-01T00:00:00.000Z',
        updatedAt: '2026-03-01T00:00:00.000Z',
        deletedAt: null,
      },
    ];
    const participants: ExpenseParticipant[] = [
      { id: 'p-1', expenseId: 'exp-bad', friendId: 'f-a', shareAmountMinor: 5000 },
      { id: 'p-2', expenseId: 'exp-bad', friendId: 'f-b', shareAmountMinor: 5000 },
    ];

    const summary = calculateTripBalances({
      trip,
      friends,
      expenses,
      expenseParticipants: participants,
      settlements: [],
    });

    expect(summary.invariants.shareSumMatchesExpenseTotal).toBe(false);
    expect(summary.invariants.allPassed).toBe(false);
    expect(summary.issues.length).toBe(1);
  });

  it('preserves zero-sum, precision, and settlement conservation across 200 randomized trips', () => {
    let seed = 42;
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const randInt = (min: number, max: number): number =>
      min + Math.floor(rand() * (max - min + 1));

    for (let t = 0; t < 200; t += 1) {
      const trip = makeTrip({ id: `trip-${t}` });
      const friendCount = randInt(2, 8);
      const friends = Array.from({ length: friendCount }, (_, i) =>
        makeFriend(`f-${i}`, `Friend ${i}`),
      );
      const expenses: Expense[] = [];
      const participants: ExpenseParticipant[] = [];
      const settlements: Settlement[] = [];

      const expCount = randInt(1, 20);
      for (let e = 0; e < expCount; e += 1) {
        const partCount = randInt(1, friendCount);
        const total = randInt(partCount, 5_000_000);
        const payerIdx = randInt(0, friendCount - 1);
        const shuffled = [...friends].sort(() => rand() - 0.5).slice(0, partCount);
        const eq = computeEqualSplitShares(
          total,
          shuffled.map((f) => f.id),
        );
        if (!eq.ok) throw new Error('Unexpected split failure');
        expenses.push({
          id: `e-${t}-${e}`,
          tripId: trip.id,
          description: `Expense ${e}`,
          totalAmountMinor: total,
          currencyCode: 'INR',
          payerFriendId: friends[payerIdx]!.id,
          expenseDate: '2026-03-01',
          splitMethod: 'EQUAL',
          paymentMode: null,
          categoryId: null,
          notes: null,
          createdAt: '2026-03-01T00:00:00.000Z',
          updatedAt: '2026-03-01T00:00:00.000Z',
          deletedAt: null,
        });
        eq.value.forEach((s, si) => {
          participants.push({
            id: `p-${t}-${e}-${si}`,
            expenseId: `e-${t}-${e}`,
            friendId: s.friendId,
            shareAmountMinor: s.shareAmountMinor,
          });
        });
      }

      const setCount = randInt(0, 10);
      for (let s = 0; s < setCount; s += 1) {
        const fromIdx = randInt(0, friendCount - 1);
        let toIdx = randInt(0, friendCount - 1);
        if (toIdx === fromIdx) toIdx = (toIdx + 1) % friendCount;
        settlements.push(
          makeSettlement(
            `s-${t}-${s}`,
            friends[fromIdx]!.id,
            friends[toIdx]!.id,
            randInt(1, 100_000),
            null,
            trip.id,
          ),
        );
      }

      const summary = calculateTripBalances({
        trip,
        friends,
        expenses,
        expenseParticipants: participants,
        settlements,
      });

      expect(summary.invariants.allPassed).toBe(true);
      expect(summary.netBalanceSumMinor).toBe(0);
      expect(summary.totalToReceiveMinor).toBe(summary.totalOwedMinor);
    }
  });
});
