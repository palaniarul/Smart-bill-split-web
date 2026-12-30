import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildFriendPoolAllocationKey,
  calculateFriendPoolBalance,
  calculateTripCashPoolSummary,
  evaluateTripFriendEligibility,
  isValidExpensePaymentMode,
  isValidFundingSourceType,
  sortAllocationsDeterministic,
  sortContributionsDeterministic,
  validateContributionInput,
  validateContributionUpdateInput,
  validateExpenseFunding,
} from '../../src/domain/cashPool/cashPoolEngine';
import {
  MAX_AMOUNT_MINOR,
  type CashPoolContribution,
  type ExpenseFundingAllocation,
  type Friend,
  type TripFriend,
} from '../../src/domain/entities/types';

const TS = '2026-12-10T10:00:00.000Z';

function makeFriend(id: string, archivedAt: string | null = null): Friend {
  return {
    id,
    displayName: `Friend ${id}`,
    paymentHandle: null,
    createdAt: TS,
    updatedAt: TS,
    archivedAt,
  };
}

function makeLink(tripId: string, friendId: string, archivedAt: string | null = null): TripFriend {
  return {
    id: `tf_${tripId}_${friendId}`,
    tripId,
    friendId,
    createdAt: TS,
    updatedAt: TS,
    archivedAt,
  };
}

function makeContribution(overrides: Partial<CashPoolContribution> = {}): CashPoolContribution {
  return {
    id: 'c1',
    tripId: 'trip_goa',
    friendId: 'f_vijay',
    amountMinor: 100000,
    currencyCode: 'INR',
    contributionDate: '2026-12-01',
    paymentMethod: 'CASH',
    notes: null,
    createdAt: TS,
    updatedAt: TS,
    deletedAt: null,
    ...overrides,
  };
}

function makeAllocation(
  overrides: Partial<ExpenseFundingAllocation> = {},
): ExpenseFundingAllocation {
  return {
    id: 'a1',
    expenseId: 'exp_1',
    tripId: 'trip_goa',
    sourceType: 'FRIEND_POOL',
    contributorFriendId: 'f_vijay',
    amountMinor: 40000,
    paymentMode: 'CASH',
    createdAt: TS,
    updatedAt: TS,
    ...overrides,
  };
}

const activeEligibility = () => ({ ok: true as const });

describe('Stage 3 Cash Pool pure domain engine', () => {
  it('stays strictly pure with zero React, DOM, Dexie, or network imports', () => {
    const source = readFileSync('src/domain/cashPool/cashPoolEngine.ts', 'utf8');
    expect(source).not.toMatch(/from\s+['"](?:react|dexie|firebase)/);
    expect(source).not.toMatch(/\b(?:window|document|indexedDB|fetch|localStorage)\b/);
  });

  it('validates expense payment modes and funding source types strictly', () => {
    expect(isValidExpensePaymentMode('CASH')).toBe(true);
    expect(isValidExpensePaymentMode('UPI')).toBe(true);
    expect(isValidExpensePaymentMode('CREDIT_CARD')).toBe(true);
    expect(isValidExpensePaymentMode('BANK_TRANSFER')).toBe(false);
    expect(isValidExpensePaymentMode(null)).toBe(false);

    expect(isValidFundingSourceType('FRIEND_POOL')).toBe(true);
    expect(isValidFundingSourceType('PERSONAL')).toBe(true);
    expect(isValidFundingSourceType('OTHER')).toBe(false);
  });

  it('enforces dual archive eligibility matrix (Friend.archivedAt AND TripFriend.archivedAt)', () => {
    const activeFriend = makeFriend('f1', null);
    const archivedFriend = makeFriend('f1', TS);
    const activeLink = makeLink('t1', 'f1', null);
    const archivedLink = makeLink('t1', 'f1', TS);

    expect(evaluateTripFriendEligibility(undefined, activeLink).isEligibleForNewFunding).toBe(false);
    expect(evaluateTripFriendEligibility(activeFriend, undefined).isEligibleForNewFunding).toBe(false);
    expect(evaluateTripFriendEligibility(archivedFriend, activeLink)).toMatchObject({
      isEligibleForNewFunding: false,
      friendArchived: true,
      linkArchived: false,
    });
    expect(evaluateTripFriendEligibility(activeFriend, archivedLink)).toMatchObject({
      isEligibleForNewFunding: false,
      friendArchived: false,
      linkArchived: true,
    });
    expect(evaluateTripFriendEligibility(archivedFriend, archivedLink)).toMatchObject({
      isEligibleForNewFunding: false,
      friendArchived: true,
      linkArchived: true,
    });
    expect(evaluateTripFriendEligibility(activeFriend, activeLink)).toMatchObject({
      isEligibleForNewFunding: true,
      friendArchived: false,
      linkArchived: false,
      reason: null,
    });
  });

  it('validates contribution creation and update inputs strictly', () => {
    const eligible = evaluateTripFriendEligibility(makeFriend('f1'), makeLink('t1', 'f1'));
    const valid = validateContributionInput(
      {
        tripId: 't1',
        friendId: 'f1',
        amountMinor: 50000,
        currencyCode: 'inr',
        contributionDate: '2026-12-01',
        paymentMethod: null,
        notes: '  Initial cash  ',
      },
      { tripCurrencyCode: 'INR', eligibility: eligible },
    );
    expect(valid).toEqual({
      ok: true,
      value: {
        tripId: 't1',
        friendId: 'f1',
        amountMinor: 50000,
        currencyCode: 'INR',
        contributionDate: '2026-12-01',
        paymentMethod: null,
        notes: 'Initial cash',
      },
    });

    const invalid = validateContributionInput(
      {
        tripId: 't1',
        friendId: 'f1',
        amountMinor: 0,
        currencyCode: 'USD',
        contributionDate: '2026-02-30',
        paymentMethod: 'CRYPTO' as unknown as null,
        notes: 'x'.repeat(501),
      },
      {
        tripCurrencyCode: 'INR',
        eligibility: evaluateTripFriendEligibility(makeFriend('f1', TS), makeLink('t1', 'f1')),
      },
    );
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.errors.friendId).toBeDefined();
      expect(invalid.errors.amountMinor).toBeDefined();
      expect(invalid.errors.currencyCode).toBeDefined();
      expect(invalid.errors.contributionDate).toBeDefined();
      expect(invalid.errors.paymentMethod).toBeDefined();
      expect(invalid.errors.notes).toBeDefined();
    }

    expect(
      validateContributionUpdateInput({
        amountMinor: -10,
        contributionDate: '2026-12-01',
        paymentMethod: 'UPI',
        notes: 'bad',
      }).ok,
    ).toBe(false);

    expect(
      validateContributionUpdateInput({
        amountMinor: 25000,
        contributionDate: '2026-12-02',
        paymentMethod: 'CREDIT_CARD',
        notes: '   ',
      }),
    ).toEqual({
      ok: true,
      value: {
        amountMinor: 25000,
        contributionDate: '2026-12-02',
        paymentMethod: 'CREDIT_CARD',
        notes: null,
      },
    });
  });

  it('D3 Option B: permits multiple FRIEND_POOL rows for the same contributor across distinct payment modes', () => {
    expect(buildFriendPoolAllocationKey('e1', 'f_vijay', null)).not.toBe(
      buildFriendPoolAllocationKey('e1', 'f_vijay', 'CASH'),
    );

    const res = validateExpenseFunding({
      expenseId: 'exp_lunch',
      expenseTotalAmountMinor: 120000,
      expensePaymentMode: null,
      allocations: [
        { sourceType: 'FRIEND_POOL', contributorFriendId: 'f_vijay', amountMinor: 40000, paymentMode: 'CASH' },
        { sourceType: 'FRIEND_POOL', contributorFriendId: 'f_vijay', amountMinor: 30000, paymentMode: 'UPI' },
        { sourceType: 'FRIEND_POOL', contributorFriendId: 'f_vijay', amountMinor: 20000, paymentMode: null },
        { sourceType: 'FRIEND_POOL', contributorFriendId: 'f_arun', amountMinor: 30000, paymentMode: 'CASH' },
      ],
      availablePoolByFriendId: new Map([
        ['f_vijay', 90000],
        ['f_arun', 30000],
      ]),
      checkFriendEligibility: activeEligibility,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.paymentMode).toBeNull();
      expect(res.value.allocations).toHaveLength(4);
      expect(res.value.allocations.map((a) => a.paymentMode)).toEqual([
        'CASH',
        'UPI',
        null,
        'CASH',
      ]);
    }
  });

  it('D3 Option B: rejects duplicate (expenseId, contributorFriendId, paymentMode) including duplicate null', () => {
    const dupCash = validateExpenseFunding({
      expenseId: 'exp_lunch',
      expenseTotalAmountMinor: 70000,
      expensePaymentMode: null,
      allocations: [
        { sourceType: 'FRIEND_POOL', contributorFriendId: 'f_vijay', amountMinor: 40000, paymentMode: 'CASH' },
        { sourceType: 'FRIEND_POOL', contributorFriendId: 'f_vijay', amountMinor: 30000, paymentMode: 'CASH' },
      ],
      availablePoolByFriendId: new Map([['f_vijay', 100000]]),
      checkFriendEligibility: activeEligibility,
    });
    expect(dupCash.ok).toBe(false);
    if (!dupCash.ok) {
      expect(dupCash.errors['fundingAllocations[1].paymentMode']).toMatch(/Duplicate Cash Pool/i);
    }

    const dupNull = validateExpenseFunding({
      expenseId: 'exp_lunch',
      expenseTotalAmountMinor: 70000,
      expensePaymentMode: null,
      allocations: [
        { sourceType: 'FRIEND_POOL', contributorFriendId: 'f_vijay', amountMinor: 40000, paymentMode: null },
        { sourceType: 'FRIEND_POOL', contributorFriendId: 'f_vijay', amountMinor: 30000, paymentMode: null },
      ],
      availablePoolByFriendId: new Map([['f_vijay', 100000]]),
      checkFriendEligibility: activeEligibility,
    });
    expect(dupNull.ok).toBe(false);
    if (!dupNull.ok) {
      expect(dupNull.errors['fundingAllocations[1].paymentMode']).toMatch(/Unspecified/i);
    }
  });

  it('D3 Option B: aggregates all payment-mode slices for one contributor against available pool balance', () => {
    const res = validateExpenseFunding({
      expenseId: 'exp_lunch',
      expenseTotalAmountMinor: 70001,
      expensePaymentMode: null,
      allocations: [
        { sourceType: 'FRIEND_POOL', contributorFriendId: 'f_vijay', amountMinor: 40000, paymentMode: 'CASH' },
        { sourceType: 'FRIEND_POOL', contributorFriendId: 'f_vijay', amountMinor: 30001, paymentMode: 'UPI' },
      ],
      availablePoolByFriendId: new Map([['f_vijay', 70000]]),
      checkFriendEligibility: activeEligibility,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.fundingAllocations).toMatch(/Insufficient Cash Pool balance/i);
    }
  });

  it('enforces payment-mode non-contradiction and exact sum invariants', () => {
    // Ordinary expense allows explicit expense-level paymentMode.
    expect(
      validateExpenseFunding({
        expenseId: 'exp_ord',
        expenseTotalAmountMinor: 5000,
        expensePaymentMode: 'UPI',
        allocations: [],
        availablePoolByFriendId: new Map(),
        checkFriendEligibility: activeEligibility,
      }),
    ).toEqual({ ok: true, value: { paymentMode: 'UPI', allocations: [] } });

    // Allocations + non-null expense.paymentMode MUST fail.
    const contradiction = validateExpenseFunding({
      expenseId: 'exp_mix',
      expenseTotalAmountMinor: 5000,
      expensePaymentMode: 'CASH',
      allocations: [
        { sourceType: 'PERSONAL', contributorFriendId: null, amountMinor: 5000, paymentMode: 'CASH' },
      ],
      availablePoolByFriendId: new Map(),
      checkFriendEligibility: activeEligibility,
    });
    expect(contradiction.ok).toBe(false);
    if (!contradiction.ok) {
      expect(contradiction.errors.paymentMode).toMatch(/must set expense-level paymentMode to null/i);
    }

    // Off-by-1 under/over sums MUST fail.
    for (const amountMinor of [4999, 5001]) {
      const sumMismatch = validateExpenseFunding({
        expenseId: 'exp_sum',
        expenseTotalAmountMinor: 5000,
        expensePaymentMode: null,
        allocations: [
          { sourceType: 'PERSONAL', contributorFriendId: null, amountMinor, paymentMode: null },
        ],
        availablePoolByFriendId: new Map(),
        checkFriendEligibility: activeEligibility,
      });
      expect(sumMismatch.ok).toBe(false);
      if (!sumMismatch.ok) {
        expect(sumMismatch.errors.fundingAllocations).toMatch(/must exactly equal/i);
      }
    }
  });

  it('allows anonymous PERSONAL allocations and enforces eligibility on identified PERSONAL allocations', () => {
    const anonPersonal = validateExpenseFunding({
      expenseId: 'exp_p',
      expenseTotalAmountMinor: 10000,
      expensePaymentMode: null,
      allocations: [
        { sourceType: 'PERSONAL', contributorFriendId: null, amountMinor: 4000, paymentMode: 'CASH' },
        { sourceType: 'PERSONAL', contributorFriendId: null, amountMinor: 6000, paymentMode: 'CASH' },
      ],
      availablePoolByFriendId: new Map(),
      checkFriendEligibility: () => ({ ok: false, reason: 'should not be called for null friendId' }),
    });
    expect(anonPersonal.ok).toBe(true);

    const archivedPersonal = validateExpenseFunding({
      expenseId: 'exp_p2',
      expenseTotalAmountMinor: 10000,
      expensePaymentMode: null,
      allocations: [
        { sourceType: 'PERSONAL', contributorFriendId: 'f_old', amountMinor: 10000, paymentMode: 'UPI' },
      ],
      availablePoolByFriendId: new Map(),
      checkFriendEligibility: () => ({ ok: false, reason: 'Friend is archived.' }),
    });
    expect(archivedPersonal.ok).toBe(false);
  });

  it('derives trip and friend pool balances purely without mutating inputs or counting soft-deleted rows', () => {
    const contributions: CashPoolContribution[] = [
      makeContribution({ id: 'c1', friendId: 'f_vijay', amountMinor: 100000 }),
      makeContribution({ id: 'c2', friendId: 'f_vijay', amountMinor: 50000, deletedAt: TS }),
      makeContribution({ id: 'c3', friendId: 'f_arun', amountMinor: 40000 }),
      makeContribution({ id: 'c4', tripId: 'other_trip', friendId: 'f_vijay', amountMinor: 99999 }),
      makeContribution({ id: 'c5', currencyCode: 'USD', friendId: 'f_vijay', amountMinor: 99999 }),
    ];
    const expenses = [
      { id: 'exp_1', tripId: 'trip_goa', currencyCode: 'INR', deletedAt: null },
      { id: 'exp_del', tripId: 'trip_goa', currencyCode: 'INR', deletedAt: TS },
    ];
    const allocations: ExpenseFundingAllocation[] = [
      makeAllocation({ id: 'a1', expenseId: 'exp_1', contributorFriendId: 'f_vijay', amountMinor: 40000, paymentMode: 'CASH' }),
      makeAllocation({ id: 'a2', expenseId: 'exp_1', contributorFriendId: 'f_vijay', amountMinor: 30000, paymentMode: 'UPI' }),
      makeAllocation({ id: 'a3', expenseId: 'exp_1', sourceType: 'PERSONAL', contributorFriendId: 'f_arun', amountMinor: 20000 }),
      makeAllocation({ id: 'a4', expenseId: 'exp_del', contributorFriendId: 'f_vijay', amountMinor: 25000 }),
    ];

    const summary = calculateTripCashPoolSummary({
      trip: { id: 'trip_goa', currencyCode: 'INR' },
      contributions,
      expenses,
      allocations,
    });

    expect(summary.totalContributedMinor).toBe(140000);
    expect(summary.totalAllocatedMinor).toBe(70000);
    expect(summary.totalAvailableMinor).toBe(70000);
    expect(summary.rows.map((r) => r.friendId)).toEqual(['f_arun', 'f_vijay']);
    expect(summary.balancesByFriendId.get('f_vijay')).toEqual({
      tripId: 'trip_goa',
      friendId: 'f_vijay',
      currencyCode: 'INR',
      totalContributedMinor: 100000,
      totalAllocatedMinor: 70000,
      availableMinor: 30000,
    });

    // excludeExpenseId releases exp_1 allocations during atomic edit checks.
    const forEdit = calculateFriendPoolBalance(
      {
        trip: { id: 'trip_goa', currencyCode: 'INR' },
        contributions,
        expenses,
        allocations,
        excludeExpenseId: 'exp_1',
      },
      'f_vijay',
    );
    expect(forEdit.availableMinor).toBe(100000);

    // excludeContributionId reflects soft-delete / replacement check.
    const withoutC1 = calculateFriendPoolBalance(
      {
        trip: { id: 'trip_goa', currencyCode: 'INR' },
        contributions,
        expenses,
        allocations,
        excludeContributionId: 'c1',
      },
      'f_vijay',
    );
    expect(withoutC1.availableMinor).toBe(-70000);
  });

  it('rejects safe-integer overflow during balance derivation', () => {
    const countToOverflow = Math.floor(Number.MAX_SAFE_INTEGER / MAX_AMOUNT_MINOR) + 2;
    const base = makeContribution({ amountMinor: MAX_AMOUNT_MINOR });
    const contributions = Array.from({ length: countToOverflow }, (_, idx) => ({
      ...base,
      id: `c_${idx}`,
    }));
    expect(() =>
      calculateTripCashPoolSummary({
        trip: { id: 'trip_goa', currencyCode: 'INR' },
        contributions,
        expenses: [],
        allocations: [],
      }),
    ).toThrow(/safe-integer/i);
  });

  it('sorts contributions and allocations deterministically', () => {
    const sortedContribs = sortContributionsDeterministic([
      makeContribution({ id: 'c_b', contributionDate: '2026-12-01', createdAt: TS }),
      makeContribution({ id: 'c_a', contributionDate: '2026-12-01', createdAt: TS }),
      makeContribution({ id: 'c_new', contributionDate: '2026-12-05', createdAt: TS }),
    ]);
    expect(sortedContribs.map((c) => c.id)).toEqual(['c_new', 'c_a', 'c_b']);

    const sortedAllocs = sortAllocationsDeterministic([
      makeAllocation({ id: 'a4', sourceType: 'PERSONAL', contributorFriendId: null, paymentMode: null }),
      makeAllocation({ id: 'a3', sourceType: 'FRIEND_POOL', contributorFriendId: 'f_vijay', paymentMode: 'UPI' }),
      makeAllocation({ id: 'a2', sourceType: 'FRIEND_POOL', contributorFriendId: 'f_vijay', paymentMode: 'CASH' }),
      makeAllocation({ id: 'a1', sourceType: 'FRIEND_POOL', contributorFriendId: 'f_vijay', paymentMode: null }),
    ]);
    expect(sortedAllocs.map((a) => a.id)).toEqual(['a1', 'a2', 'a3', 'a4']);
  });
});
