/**
 * Pure UI formatting, badge summarization, and repository error translation helpers
 * for Cash Pool and Expense Payment Mode / Funding Allocation screens (Stage 5).
 *
 * Strictly zero React, DOM, Dexie, or network imports.
 * Never duplicates financial invariants from `src/domain/cashPool/cashPoolEngine.ts`.
 */

import type {
  CurrencyCode,
  CurrencyExponent,
  EntityId,
  Expense,
  ExpenseFundingAllocation,
  ExpensePaymentMode,
  Friend,
  FundingSourceType,
} from '../../domain/entities/types';
import { formatMinorAmount } from '../../domain/expenses/moneyAndSplits';

export interface PaymentModeOption {
  readonly value: ExpensePaymentMode | '';
  readonly label: string;
}

export const PAYMENT_MODE_LABELS: Readonly<Record<ExpensePaymentMode, string>> = {
  CASH: 'Cash',
  UPI: 'UPI',
  CREDIT_CARD: 'Credit Card',
};

export const FUNDING_SOURCE_LABELS: Readonly<Record<FundingSourceType, string>> = {
  FRIEND_POOL: 'Cash Pool',
  PERSONAL: 'Personal',
};

export const PAYMENT_MODE_OPTIONS: readonly PaymentModeOption[] = [
  { value: '', label: 'Unspecified' },
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CREDIT_CARD', label: 'Credit Card' },
] as const;

export function formatPaymentModeLabel(
  mode: ExpensePaymentMode | null,
  emptyLabel = 'Unspecified',
): string {
  if (mode === null) return emptyLabel;
  return PAYMENT_MODE_LABELS[mode] ?? emptyLabel;
}

export function formatFundingSourceLabel(sourceType: FundingSourceType): string {
  return FUNDING_SOURCE_LABELS[sourceType] ?? sourceType;
}

/**
 * Concise metadata badge for ExpensesPanel list rows.
 * Never shows a single ordinary payment mode when funding allocations exist.
 */
export function summarizeExpenseFunding(
  expense: Pick<Expense, 'paymentMode'>,
  allocations: readonly Pick<ExpenseFundingAllocation, 'sourceType'>[],
): string | null {
  if (allocations.length > 0) {
    let hasPool = false;
    let hasPersonal = false;
    for (const row of allocations) {
      if (row.sourceType === 'FRIEND_POOL') hasPool = true;
      else if (row.sourceType === 'PERSONAL') hasPersonal = true;
    }
    if (hasPool && hasPersonal) return 'Mixed funding';
    if (hasPool) return 'Cash Pool';
    if (hasPersonal) return 'Personal funding';
    return 'Mixed funding';
  }
  if (expense.paymentMode !== null) {
    return PAYMENT_MODE_LABELS[expense.paymentMode];
  }
  return null;
}

/**
 * Translates raw friendId UUIDs and integer minor-unit figures emitted by repository
 * or domain error messages into readable friend display names and formatted currency.
 */
export function formatFundingErrorMessage(
  rawMessage: string,
  friendMap: ReadonlyMap<EntityId, Pick<Friend, 'displayName'>>,
  currencyCode: CurrencyCode,
  currencyExponent: CurrencyExponent,
): string {
  const fmtMinor = (digits: string): string => {
    const parsed = Number(digits);
    if (!Number.isSafeInteger(parsed) || parsed < 0) return digits;
    return formatMinorAmount(parsed, currencyCode, currencyExponent);
  };

  const resolveFriend = (friendId: string): string => {
    const match = friendMap.get(friendId);
    return match ? match.displayName : 'this contributor';
  };

  // Match ExpenseFunding validation error:
  // `Insufficient Cash Pool balance for contributor "<id>" (available: <n>, requested: <n>).`
  const insufficientReqMatch = rawMessage.match(
    /Insufficient Cash Pool balance for contributor "([^"]+)" \(available:\s*(-?\d+),\s*requested:\s*(\d+)\)\.?/i,
  );
  if (insufficientReqMatch) {
    const [, fid, avail, req] = insufficientReqMatch;
    return `Insufficient Cash Pool balance for ${resolveFriend(fid ?? '')} (available: ${fmtMinor(avail ?? '0')}, requested: ${fmtMinor(req ?? '0')}).`;
  }

  // Match Expense restore error:
  // `Cannot restore expense because Cash Pool balance for contributor "<id>" is insufficient (available: <n>, required: <n>).`
  const insufficientRestoreMatch = rawMessage.match(
    /Cannot restore expense because Cash Pool balance for contributor "([^"]+)" is insufficient \(available:\s*(-?\d+),\s*required:\s*(\d+)\)\.?/i,
  );
  if (insufficientRestoreMatch) {
    const [, fid, avail, req] = insufficientRestoreMatch;
    return `Cannot restore expense because Cash Pool balance for ${resolveFriend(fid ?? '')} is insufficient (available: ${fmtMinor(avail ?? '0')}, required: ${fmtMinor(req ?? '0')}).`;
  }

  // Match contribution update error:
  // `Cannot reduce contribution below active Cash Pool spend (committed: <n>, remaining with edit: <n>).`
  const reduceMatch = rawMessage.match(
    /Cannot reduce contribution below active Cash Pool spend \(committed:\s*(\d+),\s*remaining with edit:\s*(-?\d+)\)\.?/i,
  );
  if (reduceMatch) {
    const [, committed, remaining] = reduceMatch;
    return `Cannot reduce contribution below active Cash Pool spend (allocated: ${fmtMinor(committed ?? '0')}, total with this edit: ${fmtMinor(remaining ?? '0')}).`;
  }

  // Match contribution delete error:
  // `Cannot delete contribution because active Cash Pool expenses depend on it (committed: <n>, remaining contributions: <n>).`
  const deleteMatch = rawMessage.match(
    /Cannot delete contribution because active Cash Pool expenses depend on it \(committed:\s*(\d+),\s*remaining contributions:\s*(-?\d+)\)\.?/i,
  );
  if (deleteMatch) {
    const [, committed, remaining] = deleteMatch;
    return `Cannot delete contribution because active Cash Pool expenses depend on it (allocated: ${fmtMinor(committed ?? '0')}, remaining contributions: ${fmtMinor(remaining ?? '0')}).`;
  }

  // Match allocation sum mismatch error:
  // `Funding allocations total (<n>) must exactly equal the expense total (<n>).`
  const sumMatch = rawMessage.match(
    /Funding allocations total \((\d+)\) must exactly equal the expense total \((\d+)\)\.?/i,
  );
  if (sumMatch) {
    const [, allocated, total] = sumMatch;
    return `Funding allocations total (${fmtMinor(allocated ?? '0')}) must exactly equal the expense total (${fmtMinor(total ?? '0')}).`;
  }

  // Match update total mismatch error:
  // `Expense total (<n>) does not match existing funding allocations (<n>). ...`
  const updateMismatchMatch = rawMessage.match(
    /Expense total \((\d+)\) does not match existing funding allocations \((\d+)\)\./i,
  );
  if (updateMismatchMatch) {
    const [, total, existingSum] = updateMismatchMatch;
    return `Expense total (${fmtMinor(total ?? '0')}) does not match existing funding allocations (${fmtMinor(existingSum ?? '0')}). Provide updated funding allocations.`;
  }

  // Fallback: replace any quoted known friend IDs cleanly without exposing raw IDs.
  let cleaned = rawMessage;
  for (const [id, friend] of friendMap.entries()) {
    if (cleaned.includes(id)) {
      cleaned = cleaned.split(id).join(friend.displayName);
    }
  }
  return cleaned;
}

export interface PaymentModeBreakdownRow {
  readonly key: ExpensePaymentMode | 'UNSPECIFIED' | 'ALLOCATED';
  readonly label: string;
  readonly expenseCount: number;
  readonly totalMinor: number;
}

/**
 * Strictly non-double-counting summary of ACTIVE trip expenses matching trip currency.
 * Separates ordinary payment modes from expenses funded via allocation rows.
 */
export function computePaymentModeBreakdown(
  expenses: readonly Pick<Expense, 'id' | 'tripId' | 'currencyCode' | 'deletedAt' | 'paymentMode' | 'totalAmountMinor'>[],
  allocations: readonly Pick<ExpenseFundingAllocation, 'expenseId'>[],
  tripId: EntityId,
  currencyCode: CurrencyCode,
): readonly PaymentModeBreakdownRow[] {
  const allocatedExpenseIds = new Set<EntityId>();
  for (const row of allocations) {
    allocatedExpenseIds.add(row.expenseId);
  }

  const buckets = new Map<
    ExpensePaymentMode | 'UNSPECIFIED' | 'ALLOCATED',
    { count: number; totalMinor: number }
  >([
    ['CASH', { count: 0, totalMinor: 0 }],
    ['UPI', { count: 0, totalMinor: 0 }],
    ['CREDIT_CARD', { count: 0, totalMinor: 0 }],
    ['UNSPECIFIED', { count: 0, totalMinor: 0 }],
    ['ALLOCATED', { count: 0, totalMinor: 0 }],
  ]);

  for (const expense of expenses) {
    if (
      expense.tripId !== tripId ||
      expense.deletedAt !== null ||
      expense.currencyCode !== currencyCode
    ) {
      continue;
    }
    const bucketKey: ExpensePaymentMode | 'UNSPECIFIED' | 'ALLOCATED' = allocatedExpenseIds.has(
      expense.id,
    )
      ? 'ALLOCATED'
      : expense.paymentMode ?? 'UNSPECIFIED';
    const entry = buckets.get(bucketKey)!;
    entry.count += 1;
    entry.totalMinor += expense.totalAmountMinor;
  }

  const order: readonly {
    readonly key: ExpensePaymentMode | 'UNSPECIFIED' | 'ALLOCATED';
    readonly label: string;
  }[] = [
    { key: 'CASH', label: 'Cash' },
    { key: 'UPI', label: 'UPI' },
    { key: 'CREDIT_CARD', label: 'Credit Card' },
    { key: 'UNSPECIFIED', label: 'Unspecified' },
    { key: 'ALLOCATED', label: 'Allocated / Multi-mode' },
  ];

  return order.map(({ key, label }) => {
    const entry = buckets.get(key)!;
    return {
      key,
      label,
      expenseCount: entry.count,
      totalMinor: entry.totalMinor,
    };
  });
}
