/**
 * Pure domain financial balance engine for Smart Split Bills (M4).
 * ZERO React, DOM, Dexie, or Capacitor imports.
 * ZERO floating-point monetary arithmetic — every sum/difference is guarded with Number.isSafeInteger.
 */

import type {
  CurrencyCode,
  CurrencyExponent,
  EntityId,
  Expense,
  ExpenseParticipant,
  Friend,
  Settlement,
  Trip,
} from '../entities/types';
import { compareFriendIds, formatMinorAmount } from '../expenses/moneyAndSplits';
import { assertSafeIntegerResult, isValidMinorAmount } from '../validation/guards';

export type FriendBalanceStatus = 'TO_RECEIVE' | 'OWES' | 'SETTLED';

export interface FriendBalanceRow {
  readonly friendId: EntityId;
  readonly displayName: string;
  readonly isArchived: boolean;
  readonly totalPaidMinor: number;
  readonly totalShareMinor: number;
  readonly settlementsSentMinor: number;
  readonly settlementsReceivedMinor: number;
  /**
   * netBalanceMinor = totalPaidMinor - totalShareMinor + settlementsSentMinor - settlementsReceivedMinor
   * > 0 => To receive (+), < 0 => Owes (−), === 0 => Settled
   */
  readonly netBalanceMinor: number;
  readonly amountToReceiveMinor: number;
  readonly amountOwedMinor: number;
  readonly status: FriendBalanceStatus;
}

export interface TripBalanceInvariants {
  readonly shareSumMatchesExpenseTotal: boolean;
  readonly paidSumMatchesShareSum: boolean;
  readonly netBalanceSumIsZero: boolean;
  readonly receivablesMatchPayables: boolean;
  readonly settlementConservationHolds: boolean;
  readonly allPassed: boolean;
}

export interface TripBalanceSummary {
  readonly tripId: EntityId;
  readonly currencyCode: CurrencyCode;
  readonly currencyExponent: CurrencyExponent;
  readonly activeExpenseCount: number;
  readonly deletedExpenseCount: number;
  readonly activeSettlementCount: number;
  readonly deletedSettlementCount: number;
  readonly totalSpentMinor: number;
  readonly totalPaidMinor: number;
  readonly totalShareMinor: number;
  readonly totalSettlementsMinor: number;
  readonly totalToReceiveMinor: number;
  readonly totalOwedMinor: number;
  readonly netBalanceSumMinor: number;
  readonly rows: readonly FriendBalanceRow[];
  readonly invariants: TripBalanceInvariants;
  readonly issues: readonly string[];
}

export interface CalculateTripBalancesInput {
  readonly trip: Trip;
  /** All friends linked to the trip or referenced historically (including archived). */
  readonly friends: readonly Friend[];
  readonly expenses: readonly Expense[];
  readonly expenseParticipants: readonly ExpenseParticipant[];
  readonly settlements: readonly Settlement[];
}

export function formatSignedMinorAmount(
  amountMinor: number,
  currencyCode: CurrencyCode,
  exponent: CurrencyExponent,
): string {
  assertSafeIntegerResult(amountMinor, 'formatSignedMinorAmount');
  if (amountMinor > 0) {
    return `+${formatMinorAmount(amountMinor, currencyCode, exponent)}`;
  }
  if (amountMinor < 0) {
    return formatMinorAmount(amountMinor, currencyCode, exponent); // already prefixed with '−'
  }
  return formatMinorAmount(0, currencyCode, exponent);
}

export function getBalanceStatusLabel(status: FriendBalanceStatus): string {
  switch (status) {
    case 'TO_RECEIVE':
      return 'To receive';
    case 'OWES':
      return 'Owes';
    case 'SETTLED':
      return 'Settled';
  }
}

interface MutableAccumulator {
  totalPaidMinor: number;
  totalShareMinor: number;
  settlementsSentMinor: number;
  settlementsReceivedMinor: number;
}

function emptyAccumulator(): MutableAccumulator {
  return {
    totalPaidMinor: 0,
    totalShareMinor: 0,
    settlementsSentMinor: 0,
    settlementsReceivedMinor: 0,
  };
}

function safeAdd(a: number, b: number, context: string): number {
  return assertSafeIntegerResult(a + b, context);
}

/**
 * Computes exact ledger-derived net balances and verifies all zero-sum invariants.
 * Only non-deleted (`deletedAt === null`) expenses and settlements for `trip.id` contribute.
 * Historical archived friends referenced in the ledger are always retained in `rows`.
 */
export function calculateTripBalances(input: CalculateTripBalancesInput): TripBalanceSummary {
  const { trip, friends, expenses, expenseParticipants, settlements } = input;
  const issues: string[] = [];

  const friendInfoById = new Map<EntityId, { displayName: string; isArchived: boolean }>();
  const accumulators = new Map<EntityId, MutableAccumulator>();

  const ensureFriend = (friendId: EntityId): MutableAccumulator => {
    let acc = accumulators.get(friendId);
    if (!acc) {
      acc = emptyAccumulator();
      accumulators.set(friendId, acc);
    }
    if (!friendInfoById.has(friendId)) {
      friendInfoById.set(friendId, {
        displayName: `Unknown (${friendId.slice(0, 8)})`,
        isArchived: false,
      });
    }
    return acc;
  };

  for (const friend of friends) {
    friendInfoById.set(friend.id, {
      displayName: friend.displayName,
      isArchived: friend.archivedAt !== null,
    });
    if (!accumulators.has(friend.id)) {
      accumulators.set(friend.id, emptyAccumulator());
    }
  }

  // Index participants by expenseId for O(1) lookup.
  const participantsByExpense = new Map<EntityId, ExpenseParticipant[]>();
  for (const participant of expenseParticipants) {
    const list = participantsByExpense.get(participant.expenseId) ?? [];
    list.push(participant);
    participantsByExpense.set(participant.expenseId, list);
  }

  let activeExpenseCount = 0;
  let deletedExpenseCount = 0;
  let totalSpentMinor = 0;
  let shareSumMatchesExpenseTotal = true;

  const tripExpenses = expenses.filter((expense) => expense.tripId === trip.id);
  for (const expense of tripExpenses) {
    if (expense.deletedAt !== null) {
      deletedExpenseCount += 1;
      continue;
    }

    activeExpenseCount += 1;

    if (expense.currencyCode !== trip.currencyCode) {
      shareSumMatchesExpenseTotal = false;
      issues.push(
        `Expense "${expense.description}" currency (${expense.currencyCode}) does not match trip currency (${trip.currencyCode}).`,
      );
      continue;
    }

    if (!isValidMinorAmount(expense.totalAmountMinor)) {
      shareSumMatchesExpenseTotal = false;
      issues.push(`Expense "${expense.description}" has an invalid total amount.`);
      continue;
    }

    const parts = participantsByExpense.get(expense.id) ?? [];
    if (parts.length === 0) {
      shareSumMatchesExpenseTotal = false;
      issues.push(`Expense "${expense.description}" has no participants recorded.`);
      continue;
    }

    const seenParticipants = new Set<EntityId>();
    let expenseShareSum = 0;
    let expenseParticipantsValid = true;

    for (const part of parts) {
      if (seenParticipants.has(part.friendId)) {
        expenseParticipantsValid = false;
        issues.push(`Expense "${expense.description}" contains a duplicate participant.`);
        break;
      }
      seenParticipants.add(part.friendId);

      if (!isValidMinorAmount(part.shareAmountMinor)) {
        expenseParticipantsValid = false;
        issues.push(`Expense "${expense.description}" contains a non-positive or invalid share.`);
        break;
      }
      expenseShareSum = safeAdd(
        expenseShareSum,
        part.shareAmountMinor,
        'calculateTripBalances.expenseShareSum',
      );
    }

    if (!expenseParticipantsValid || expenseShareSum !== expense.totalAmountMinor) {
      shareSumMatchesExpenseTotal = false;
      if (expenseParticipantsValid) {
        issues.push(
          `Expense "${expense.description}" share sum (${expenseShareSum}) does not equal total (${expense.totalAmountMinor}).`,
        );
      }
      continue;
    }

    totalSpentMinor = safeAdd(
      totalSpentMinor,
      expense.totalAmountMinor,
      'calculateTripBalances.totalSpentMinor',
    );

    const payerAcc = ensureFriend(expense.payerFriendId);
    payerAcc.totalPaidMinor = safeAdd(
      payerAcc.totalPaidMinor,
      expense.totalAmountMinor,
      'calculateTripBalances.totalPaidMinor',
    );

    for (const part of parts) {
      const partAcc = ensureFriend(part.friendId);
      partAcc.totalShareMinor = safeAdd(
        partAcc.totalShareMinor,
        part.shareAmountMinor,
        'calculateTripBalances.totalShareMinor',
      );
    }
  }

  let activeSettlementCount = 0;
  let deletedSettlementCount = 0;
  let totalSettlementsMinor = 0;
  let totalSettlementsSent = 0;
  let totalSettlementsReceived = 0;
  let settlementConservationHolds = true;

  const tripSettlements = settlements.filter((settlement) => settlement.tripId === trip.id);
  for (const settlement of tripSettlements) {
    if (settlement.deletedAt !== null) {
      deletedSettlementCount += 1;
      continue;
    }

    activeSettlementCount += 1;

    if (settlement.currencyCode !== trip.currencyCode) {
      settlementConservationHolds = false;
      issues.push(
        `Settlement (${settlement.id.slice(0, 8)}) currency (${settlement.currencyCode}) does not match trip currency (${trip.currencyCode}).`,
      );
      continue;
    }

    if (settlement.fromFriendId === settlement.toFriendId) {
      settlementConservationHolds = false;
      issues.push(`Settlement (${settlement.id.slice(0, 8)}) has identical sender and receiver.`);
      continue;
    }

    if (!isValidMinorAmount(settlement.amountMinor)) {
      settlementConservationHolds = false;
      issues.push(`Settlement (${settlement.id.slice(0, 8)}) has an invalid amount.`);
      continue;
    }

    totalSettlementsMinor = safeAdd(
      totalSettlementsMinor,
      settlement.amountMinor,
      'calculateTripBalances.totalSettlementsMinor',
    );

    const senderAcc = ensureFriend(settlement.fromFriendId);
    senderAcc.settlementsSentMinor = safeAdd(
      senderAcc.settlementsSentMinor,
      settlement.amountMinor,
      'calculateTripBalances.settlementsSentMinor',
    );
    totalSettlementsSent = safeAdd(
      totalSettlementsSent,
      settlement.amountMinor,
      'calculateTripBalances.totalSettlementsSent',
    );

    const receiverAcc = ensureFriend(settlement.toFriendId);
    receiverAcc.settlementsReceivedMinor = safeAdd(
      receiverAcc.settlementsReceivedMinor,
      settlement.amountMinor,
      'calculateTripBalances.settlementsReceivedMinor',
    );
    totalSettlementsReceived = safeAdd(
      totalSettlementsReceived,
      settlement.amountMinor,
      'calculateTripBalances.totalSettlementsReceived',
    );
  }

  if (totalSettlementsSent !== totalSettlementsReceived) {
    settlementConservationHolds = false;
  }

  const sortedFriendIds = [...accumulators.keys()].sort(compareFriendIds);
  let totalPaidMinor = 0;
  let totalShareMinor = 0;
  let totalToReceiveMinor = 0;
  let totalOwedMinor = 0;
  let netBalanceSumMinor = 0;

  const rows: FriendBalanceRow[] = sortedFriendIds.map((friendId) => {
    const acc = accumulators.get(friendId) ?? emptyAccumulator();
    const info = friendInfoById.get(friendId) ?? {
      displayName: `Unknown (${friendId.slice(0, 8)})`,
      isArchived: false,
    };

    const expenseDelta = assertSafeIntegerResult(
      acc.totalPaidMinor - acc.totalShareMinor,
      'calculateTripBalances.expenseDelta',
    );
    const settlementDelta = assertSafeIntegerResult(
      acc.settlementsSentMinor - acc.settlementsReceivedMinor,
      'calculateTripBalances.settlementDelta',
    );
    const netBalanceMinor = assertSafeIntegerResult(
      expenseDelta + settlementDelta,
      'calculateTripBalances.netBalanceMinor',
    );

    const amountToReceiveMinor = netBalanceMinor > 0 ? netBalanceMinor : 0;
    const amountOwedMinor = netBalanceMinor < 0 ? -netBalanceMinor : 0;
    const status: FriendBalanceStatus =
      netBalanceMinor > 0 ? 'TO_RECEIVE' : netBalanceMinor < 0 ? 'OWES' : 'SETTLED';

    totalPaidMinor = safeAdd(totalPaidMinor, acc.totalPaidMinor, 'calculateTripBalances.paidSum');
    totalShareMinor = safeAdd(
      totalShareMinor,
      acc.totalShareMinor,
      'calculateTripBalances.shareSum',
    );
    totalToReceiveMinor = safeAdd(
      totalToReceiveMinor,
      amountToReceiveMinor,
      'calculateTripBalances.toReceiveSum',
    );
    totalOwedMinor = safeAdd(totalOwedMinor, amountOwedMinor, 'calculateTripBalances.owedSum');
    netBalanceSumMinor = safeAdd(
      netBalanceSumMinor,
      netBalanceMinor,
      'calculateTripBalances.netSum',
    );

    return {
      friendId,
      displayName: info.displayName,
      isArchived: info.isArchived,
      totalPaidMinor: acc.totalPaidMinor,
      totalShareMinor: acc.totalShareMinor,
      settlementsSentMinor: acc.settlementsSentMinor,
      settlementsReceivedMinor: acc.settlementsReceivedMinor,
      netBalanceMinor,
      amountToReceiveMinor,
      amountOwedMinor,
      status,
    };
  });

  // Sort display order: largest creditor -> largest debtor -> settled, deterministic friendId tie-break.
  rows.sort((a, b) => {
    if (b.netBalanceMinor !== a.netBalanceMinor) {
      return b.netBalanceMinor - a.netBalanceMinor;
    }
    return compareFriendIds(a.friendId, b.friendId);
  });

  const paidSumMatchesShareSum = totalPaidMinor === totalShareMinor && totalPaidMinor === totalSpentMinor;
  const netBalanceSumIsZero = netBalanceSumMinor === 0;
  const receivablesMatchPayables = totalToReceiveMinor === totalOwedMinor;

  const invariants: TripBalanceInvariants = {
    shareSumMatchesExpenseTotal,
    paidSumMatchesShareSum,
    netBalanceSumIsZero,
    receivablesMatchPayables,
    settlementConservationHolds,
    allPassed:
      shareSumMatchesExpenseTotal &&
      paidSumMatchesShareSum &&
      netBalanceSumIsZero &&
      receivablesMatchPayables &&
      settlementConservationHolds,
  };

  return {
    tripId: trip.id,
    currencyCode: trip.currencyCode,
    currencyExponent: trip.currencyExponent,
    activeExpenseCount,
    deletedExpenseCount,
    activeSettlementCount,
    deletedSettlementCount,
    totalSpentMinor,
    totalPaidMinor,
    totalShareMinor,
    totalSettlementsMinor,
    totalToReceiveMinor,
    totalOwedMinor,
    netBalanceSumMinor,
    rows,
    invariants,
    issues,
  };
}
