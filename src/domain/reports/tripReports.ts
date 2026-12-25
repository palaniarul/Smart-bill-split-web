/**
 * Pure domain trip report aggregations derived strictly from the ledger (M5).
 * Reconciles 100% with the M4 balance engine. Zero floating-point monetary arithmetic.
 */

import {
  calculateTripBalances,
  type FriendBalanceRow,
  type TripBalanceSummary,
} from '../balances/balanceEngine';
import type {
  Category,
  EntityId,
  Expense,
  ExpenseParticipant,
  Friend,
  Settlement,
  Trip,
} from '../entities/types';
import { compareFriendIds } from '../expenses/moneyAndSplits';
import { assertSafeIntegerResult } from '../validation/guards';

export interface CategorySpendSummary {
  readonly categoryId: EntityId | null;
  readonly categoryName: string;
  readonly expenseCount: number;
  readonly totalMinor: number;
  /** Integer basis points (0..10000), computed via BigInt math to avoid floating-point errors. */
  readonly shareBasisPoints: number;
}

export interface FriendSpendSummary {
  readonly friendId: EntityId;
  readonly displayName: string;
  readonly isArchived: boolean;
  readonly paidMinor: number;
  readonly shareMinor: number;
  readonly settlementsSentMinor: number;
  readonly settlementsReceivedMinor: number;
  readonly netBalanceMinor: number;
  readonly paidShareBasisPoints: number;
}

export interface TripReportSummary {
  readonly balanceSummary: TripBalanceSummary;
  readonly categories: readonly CategorySpendSummary[];
  readonly categoryTotalMinor: number;
  readonly friends: readonly FriendSpendSummary[];
  readonly outstandingCreditors: readonly FriendBalanceRow[];
  readonly outstandingDebtors: readonly FriendBalanceRow[];
  readonly settledFriends: readonly FriendBalanceRow[];
  readonly largestExpenseMinor: number;
  readonly averageExpenseMinor: number;
  readonly categoryTotalMatchesSpend: boolean;
}

export interface ComputeTripReportsInput {
  readonly trip: Trip;
  readonly friends: readonly Friend[];
  readonly categories: readonly Category[];
  readonly expenses: readonly Expense[];
  readonly expenseParticipants: readonly ExpenseParticipant[];
  readonly settlements: readonly Settlement[];
}

function toBasisPoints(partMinor: number, totalMinor: number): number {
  if (totalMinor <= 0 || partMinor <= 0) return 0;
  return Number((BigInt(partMinor) * 10000n) / BigInt(totalMinor));
}

export function formatBasisPointsPercent(basisPoints: number): string {
  const safe = Math.max(0, Math.min(10000, Math.trunc(basisPoints)));
  const whole = Math.floor(safe / 100);
  const tenth = Math.floor((safe % 100) / 10);
  return `${whole}.${tenth}%`;
}

export function computeTripReports(input: ComputeTripReportsInput): TripReportSummary {
  const { trip, friends, categories, expenses, expenseParticipants, settlements } = input;
  const balanceSummary = calculateTripBalances({
    trip,
    friends,
    expenses,
    expenseParticipants,
    settlements,
  });

  const categoryNameById = new Map<EntityId, string>(
    categories.map((cat) => [cat.id, cat.name]),
  );

  const categoryTotals = new Map<string, { categoryId: EntityId | null; name: string; count: number; totalMinor: number }>();
  let largestExpenseMinor = 0;

  for (const expense of expenses) {
    if (expense.tripId !== trip.id || expense.deletedAt !== null) continue;
    if (expense.currencyCode !== trip.currencyCode) continue;

    if (expense.totalAmountMinor > largestExpenseMinor) {
      largestExpenseMinor = expense.totalAmountMinor;
    }

    const key = expense.categoryId ?? '__UNCATEGORIZED__';
    const existing = categoryTotals.get(key) ?? {
      categoryId: expense.categoryId,
      name:
        expense.categoryId !== null
          ? (categoryNameById.get(expense.categoryId) ?? 'Unknown Category')
          : 'Uncategorized',
      count: 0,
      totalMinor: 0,
    };
    existing.count += 1;
    existing.totalMinor = assertSafeIntegerResult(
      existing.totalMinor + expense.totalAmountMinor,
      'computeTripReports.categoryTotal',
    );
    categoryTotals.set(key, existing);
  }

  let categoryTotalMinor = 0;
  const categoryRows: CategorySpendSummary[] = [...categoryTotals.values()]
    .map((entry) => {
      categoryTotalMinor = assertSafeIntegerResult(
        categoryTotalMinor + entry.totalMinor,
        'computeTripReports.categoryTotalMinor',
      );
      return {
        categoryId: entry.categoryId,
        categoryName: entry.name,
        expenseCount: entry.count,
        totalMinor: entry.totalMinor,
        shareBasisPoints: toBasisPoints(entry.totalMinor, balanceSummary.totalSpentMinor),
      };
    })
    .sort((a, b) => {
      if (b.totalMinor !== a.totalMinor) return b.totalMinor - a.totalMinor;
      return a.categoryName.localeCompare(b.categoryName);
    });

  const friendRows: FriendSpendSummary[] = [...balanceSummary.rows]
    .map((row) => ({
      friendId: row.friendId,
      displayName: row.displayName,
      isArchived: row.isArchived,
      paidMinor: row.totalPaidMinor,
      shareMinor: row.totalShareMinor,
      settlementsSentMinor: row.settlementsSentMinor,
      settlementsReceivedMinor: row.settlementsReceivedMinor,
      netBalanceMinor: row.netBalanceMinor,
      paidShareBasisPoints: toBasisPoints(row.totalPaidMinor, balanceSummary.totalSpentMinor),
    }))
    .sort((a, b) => {
      if (b.paidMinor !== a.paidMinor) return b.paidMinor - a.paidMinor;
      if (b.shareMinor !== a.shareMinor) return b.shareMinor - a.shareMinor;
      return compareFriendIds(a.friendId, b.friendId);
    });

  const averageExpenseMinor =
    balanceSummary.activeExpenseCount > 0
      ? Number(BigInt(balanceSummary.totalSpentMinor) / BigInt(balanceSummary.activeExpenseCount))
      : 0;

  return {
    balanceSummary,
    categories: categoryRows,
    categoryTotalMinor,
    friends: friendRows,
    outstandingCreditors: balanceSummary.rows.filter((row) => row.status === 'TO_RECEIVE'),
    outstandingDebtors: balanceSummary.rows.filter((row) => row.status === 'OWES'),
    settledFriends: balanceSummary.rows.filter((row) => row.status === 'SETTLED'),
    largestExpenseMinor,
    averageExpenseMinor,
    categoryTotalMatchesSpend: categoryTotalMinor === balanceSummary.totalSpentMinor,
  };
}
