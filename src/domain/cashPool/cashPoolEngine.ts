/**
 * Pure domain Cash Pool engine for SplitCircle (Stage 3 — Revision 3.1).
 *
 * Guarantees:
 * - Zero React, DOM, Dexie, or network imports.
 * - Zero floating-point monetary arithmetic; all sums/differences guarded with Number.isSafeInteger.
 * - Zero mutable cached balances — all pool totals are strictly derived from ledger records.
 * - Strictly separate from Expense payer, Expense participants, balanceEngine, and settlementEngine.
 * - Implements Owner Decision D3 (Option B):
 *   Multiple FRIEND_POOL allocations for the same contributor on the same expense are allowed
 *   when their paymentMode values differ; duplicate (expenseId, contributorFriendId, paymentMode)
 *   rows are strictly rejected (with null treated as its own distinct mode value).
 */

import {
  MAX_EXPENSE_NOTES_LENGTH,
  type CashPoolContribution,
  type CurrencyCode,
  type EntityId,
  type Expense,
  type ExpenseFundingAllocation,
  type ExpensePaymentMode,
  type Friend,
  type FundingSourceType,
  type LocalDate,
  type Trip,
  type TripFriend,
} from '../entities/types';
import { compareFriendIds } from '../expenses/moneyAndSplits';
import {
  assertSafeIntegerResult,
  isValidCurrencyCode,
  isValidLocalDateString,
  isValidMinorAmount,
  type ValidationResult,
} from '../validation/guards';

export const EXPENSE_PAYMENT_MODES: readonly ExpensePaymentMode[] = [
  'CASH',
  'UPI',
  'CREDIT_CARD',
] as const;

export const FUNDING_SOURCE_TYPES: readonly FundingSourceType[] = [
  'FRIEND_POOL',
  'PERSONAL',
] as const;

const VALID_EXPENSE_PAYMENT_MODE_SET = new Set<string>(EXPENSE_PAYMENT_MODES);
const VALID_FUNDING_SOURCE_TYPE_SET = new Set<string>(FUNDING_SOURCE_TYPES);

export function isValidExpensePaymentMode(value: unknown): value is ExpensePaymentMode {
  return typeof value === 'string' && VALID_EXPENSE_PAYMENT_MODE_SET.has(value);
}

export function isValidFundingSourceType(value: unknown): value is FundingSourceType {
  return typeof value === 'string' && VALID_FUNDING_SOURCE_TYPE_SET.has(value);
}

export interface CashPoolContributionInput {
  readonly tripId: EntityId;
  readonly friendId: EntityId;
  readonly amountMinor: number;
  readonly currencyCode: CurrencyCode;
  readonly contributionDate: LocalDate;
  readonly paymentMethod: ExpensePaymentMode | null;
  readonly notes?: string | null;
}

export interface CashPoolContributionUpdateInput {
  readonly amountMinor: number;
  readonly contributionDate: LocalDate;
  readonly paymentMethod: ExpensePaymentMode | null;
  readonly notes?: string | null;
}

export interface NormalizedCashPoolContributionInput {
  readonly tripId: EntityId;
  readonly friendId: EntityId;
  readonly amountMinor: number;
  readonly currencyCode: CurrencyCode;
  readonly contributionDate: LocalDate;
  readonly paymentMethod: ExpensePaymentMode | null;
  readonly notes: string | null;
}

export interface NormalizedCashPoolContributionUpdateInput {
  readonly amountMinor: number;
  readonly contributionDate: LocalDate;
  readonly paymentMethod: ExpensePaymentMode | null;
  readonly notes: string | null;
}

export interface ExpenseFundingAllocationInput {
  readonly sourceType: FundingSourceType;
  readonly contributorFriendId: EntityId | null;
  readonly amountMinor: number;
  readonly paymentMode: ExpensePaymentMode | null;
}

export interface NormalizedExpenseFundingAllocationInput {
  readonly sourceType: FundingSourceType;
  readonly contributorFriendId: EntityId | null;
  readonly amountMinor: number;
  readonly paymentMode: ExpensePaymentMode | null;
}

export interface TripFriendEligibility {
  readonly friendExists: boolean;
  readonly linkExists: boolean;
  readonly friendArchived: boolean;
  readonly linkArchived: boolean;
  readonly isEligibleForNewFunding: boolean;
  readonly reason: string | null;
}

/**
 * Evaluates dual archive eligibility for NEW Cash Pool contributions, NEW FRIEND_POOL
 * allocations, and NEW identified PERSONAL allocations.
 * Requires BOTH Friend.archivedAt === null AND TripFriend.archivedAt === null.
 */
export function evaluateTripFriendEligibility(
  friend: Friend | undefined,
  link: TripFriend | undefined,
): TripFriendEligibility {
  if (!friend) {
    return {
      friendExists: false,
      linkExists: Boolean(link),
      friendArchived: false,
      linkArchived: link ? link.archivedAt !== null : false,
      isEligibleForNewFunding: false,
      reason: 'Friend does not exist.',
    };
  }
  if (!link) {
    return {
      friendExists: true,
      linkExists: false,
      friendArchived: friend.archivedAt !== null,
      linkArchived: false,
      isEligibleForNewFunding: false,
      reason: 'Friend is not linked to this trip.',
    };
  }
  if (friend.archivedAt !== null) {
    return {
      friendExists: true,
      linkExists: true,
      friendArchived: true,
      linkArchived: link.archivedAt !== null,
      isEligibleForNewFunding: false,
      reason: 'Archived friends cannot be used for new Cash Pool contributions or funding. Restore the friend first.',
    };
  }
  if (link.archivedAt !== null) {
    return {
      friendExists: true,
      linkExists: true,
      friendArchived: false,
      linkArchived: true,
      isEligibleForNewFunding: false,
      reason: 'Friends archived from this trip cannot be used for new Cash Pool contributions or funding.',
    };
  }
  return {
    friendExists: true,
    linkExists: true,
    friendArchived: false,
    linkArchived: false,
    isEligibleForNewFunding: true,
    reason: null,
  };
}

export interface FriendPoolBalance {
  readonly tripId: EntityId;
  readonly friendId: EntityId;
  readonly currencyCode: CurrencyCode;
  readonly totalContributedMinor: number;
  readonly totalAllocatedMinor: number;
  readonly availableMinor: number;
}

export interface TripCashPoolSummary {
  readonly tripId: EntityId;
  readonly currencyCode: CurrencyCode;
  readonly totalContributedMinor: number;
  readonly totalAllocatedMinor: number;
  readonly totalAvailableMinor: number;
  readonly balancesByFriendId: ReadonlyMap<EntityId, FriendPoolBalance>;
  readonly rows: readonly FriendPoolBalance[];
}

function safeAdd(a: number, b: number, context: string): number {
  return assertSafeIntegerResult(a + b, context);
}

/**
 * Deterministic canonical key for D3 Option B uniqueness checks on FRIEND_POOL rows.
 * Distinct mode values including explicit null never collide.
 */
export function buildFriendPoolAllocationKey(
  expenseId: EntityId,
  contributorFriendId: EntityId,
  paymentMode: ExpensePaymentMode | null,
): string {
  const modeKey = paymentMode === null ? '__NULL__' : `MODE:${paymentMode}`;
  return `${expenseId}\u0000${contributorFriendId}\u0000${modeKey}`;
}

/**
 * Deterministic sort for contributions: newest contributionDate, then newest createdAt, then id ascending.
 */
export function sortContributionsDeterministic(
  contributions: readonly CashPoolContribution[],
): readonly CashPoolContribution[] {
  return [...contributions].sort((a, b) => {
    if (a.contributionDate !== b.contributionDate) {
      return b.contributionDate.localeCompare(a.contributionDate);
    }
    if (a.createdAt !== b.createdAt) {
      return b.createdAt.localeCompare(a.createdAt);
    }
    return compareFriendIds(a.id, b.id);
  });
}

/**
 * Deterministic sort for funding allocations: sourceType, contributorFriendId (null first),
 * paymentMode (null first), then id ascending.
 */
export function sortAllocationsDeterministic(
  allocations: readonly ExpenseFundingAllocation[],
): readonly ExpenseFundingAllocation[] {
  return [...allocations].sort((a, b) => {
    if (a.sourceType !== b.sourceType) {
      return a.sourceType === 'FRIEND_POOL' ? -1 : 1;
    }
    const aFriend = a.contributorFriendId ?? '';
    const bFriend = b.contributorFriendId ?? '';
    if (aFriend !== bFriend) {
      return compareFriendIds(aFriend, bFriend);
    }
    const aMode = a.paymentMode ?? '';
    const bMode = b.paymentMode ?? '';
    if (aMode !== bMode) {
      return compareFriendIds(aMode, bMode);
    }
    return compareFriendIds(a.id, b.id);
  });
}

function normalizeNotes(
  rawNotes: string | null | undefined,
  errors: Record<string, string>,
): string | null {
  if (rawNotes === undefined || rawNotes === null) return null;
  if (typeof rawNotes !== 'string') {
    errors.notes = 'Notes must be text.';
    return null;
  }
  const trimmed = rawNotes.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > MAX_EXPENSE_NOTES_LENGTH) {
    errors.notes = `Notes must be ${MAX_EXPENSE_NOTES_LENGTH} characters or fewer.`;
    return null;
  }
  return trimmed;
}

export function validateContributionInput(
  input: CashPoolContributionInput,
  context: {
    readonly tripCurrencyCode: CurrencyCode;
    readonly eligibility: TripFriendEligibility;
  },
): ValidationResult<NormalizedCashPoolContributionInput> {
  const errors: Record<string, string> = {};

  if (typeof input.tripId !== 'string' || input.tripId.trim().length === 0) {
    errors.tripId = 'Select a trip for this contribution.';
  }
  if (typeof input.friendId !== 'string' || input.friendId.trim().length === 0) {
    errors.friendId = 'Select a contributor.';
  } else if (!context.eligibility.isEligibleForNewFunding) {
    errors.friendId = context.eligibility.reason ?? 'Contributor is not eligible for new funding.';
  }

  if (!isValidMinorAmount(input.amountMinor)) {
    errors.amountMinor = 'Enter a valid contribution amount greater than zero.';
  }

  const currencyCode = (input.currencyCode ?? '').trim().toUpperCase();
  if (!isValidCurrencyCode(currencyCode) || currencyCode !== context.tripCurrencyCode) {
    errors.currencyCode = `Contribution currency must match the trip currency (${context.tripCurrencyCode}).`;
  }

  const contributionDate = (input.contributionDate ?? '').trim();
  if (!isValidLocalDateString(contributionDate)) {
    errors.contributionDate = 'Enter a valid calendar date (YYYY-MM-DD).';
  }

  if (input.paymentMethod !== null && !isValidExpensePaymentMode(input.paymentMethod)) {
    errors.paymentMethod = 'Select a valid contribution payment method.';
  }

  const notes = normalizeNotes(input.notes, errors);

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      tripId: input.tripId,
      friendId: input.friendId,
      amountMinor: input.amountMinor,
      currencyCode,
      contributionDate,
      paymentMethod: input.paymentMethod,
      notes,
    },
  };
}

export function validateContributionUpdateInput(
  input: CashPoolContributionUpdateInput,
): ValidationResult<NormalizedCashPoolContributionUpdateInput> {
  const errors: Record<string, string> = {};

  if (!isValidMinorAmount(input.amountMinor)) {
    errors.amountMinor = 'Enter a valid contribution amount greater than zero.';
  }

  const contributionDate = (input.contributionDate ?? '').trim();
  if (!isValidLocalDateString(contributionDate)) {
    errors.contributionDate = 'Enter a valid calendar date (YYYY-MM-DD).';
  }

  if (input.paymentMethod !== null && !isValidExpensePaymentMode(input.paymentMethod)) {
    errors.paymentMethod = 'Select a valid contribution payment method.';
  }

  const notes = normalizeNotes(input.notes, errors);

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      amountMinor: input.amountMinor,
      contributionDate,
      paymentMethod: input.paymentMethod,
      notes,
    },
  };
}

export interface CalculateCashPoolInput {
  readonly trip: Pick<Trip, 'id' | 'currencyCode'>;
  readonly contributions: readonly CashPoolContribution[];
  readonly expenses: readonly Pick<Expense, 'id' | 'tripId' | 'currencyCode' | 'deletedAt'>[];
  readonly allocations: readonly ExpenseFundingAllocation[];
  /** Optional expenseId whose existing FRIEND_POOL allocations are excluded (for atomic edit checks). */
  readonly excludeExpenseId?: EntityId;
  /** Optional contributionId excluded (for soft-delete / update checks). */
  readonly excludeContributionId?: EntityId;
}

/**
 * Derives exact trip-wide and per-friend Cash Pool balances purely from ledger records.
 * Never mutates inputs; zero floating-point arithmetic.
 */
export function calculateTripCashPoolSummary(
  input: CalculateCashPoolInput,
): TripCashPoolSummary {
  const { trip, contributions, expenses, allocations, excludeExpenseId, excludeContributionId } =
    input;

  const activeExpenseIds = new Set<EntityId>();
  for (const expense of expenses) {
    if (
      expense.tripId === trip.id &&
      expense.deletedAt === null &&
      expense.currencyCode === trip.currencyCode &&
      expense.id !== excludeExpenseId
    ) {
      activeExpenseIds.add(expense.id);
    }
  }

  const contributedByFriend = new Map<EntityId, number>();
  const allocatedByFriend = new Map<EntityId, number>();

  for (const contribution of contributions) {
    if (
      contribution.tripId !== trip.id ||
      contribution.deletedAt !== null ||
      contribution.currencyCode !== trip.currencyCode ||
      contribution.id === excludeContributionId
    ) {
      continue;
    }
    if (!isValidMinorAmount(contribution.amountMinor)) {
      continue;
    }
    const prev = contributedByFriend.get(contribution.friendId) ?? 0;
    contributedByFriend.set(
      contribution.friendId,
      safeAdd(prev, contribution.amountMinor, 'calculateTripCashPoolSummary.contributed'),
    );
  }

  for (const allocation of allocations) {
    if (
      allocation.tripId !== trip.id ||
      allocation.sourceType !== 'FRIEND_POOL' ||
      allocation.contributorFriendId === null ||
      !activeExpenseIds.has(allocation.expenseId)
    ) {
      continue;
    }
    if (!isValidMinorAmount(allocation.amountMinor)) {
      continue;
    }
    const prev = allocatedByFriend.get(allocation.contributorFriendId) ?? 0;
    allocatedByFriend.set(
      allocation.contributorFriendId,
      safeAdd(prev, allocation.amountMinor, 'calculateTripCashPoolSummary.allocated'),
    );
  }

  const allFriendIds = new Set<EntityId>([
    ...contributedByFriend.keys(),
    ...allocatedByFriend.keys(),
  ]);
  const sortedFriendIds = [...allFriendIds].sort(compareFriendIds);

  const balancesByFriendId = new Map<EntityId, FriendPoolBalance>();
  const rows: FriendPoolBalance[] = [];
  let totalContributedMinor = 0;
  let totalAllocatedMinor = 0;
  let totalAvailableMinor = 0;

  for (const friendId of sortedFriendIds) {
    const contributed = contributedByFriend.get(friendId) ?? 0;
    const allocated = allocatedByFriend.get(friendId) ?? 0;
    const available = assertSafeIntegerResult(
      contributed - allocated,
      'calculateTripCashPoolSummary.available',
    );
    const row: FriendPoolBalance = {
      tripId: trip.id,
      friendId,
      currencyCode: trip.currencyCode,
      totalContributedMinor: contributed,
      totalAllocatedMinor: allocated,
      availableMinor: available,
    };
    balancesByFriendId.set(friendId, row);
    rows.push(row);
    totalContributedMinor = safeAdd(
      totalContributedMinor,
      contributed,
      'calculateTripCashPoolSummary.totalContributed',
    );
    totalAllocatedMinor = safeAdd(
      totalAllocatedMinor,
      allocated,
      'calculateTripCashPoolSummary.totalAllocated',
    );
    totalAvailableMinor = assertSafeIntegerResult(
      totalAvailableMinor + available,
      'calculateTripCashPoolSummary.totalAvailable',
    );
  }

  return {
    tripId: trip.id,
    currencyCode: trip.currencyCode,
    totalContributedMinor,
    totalAllocatedMinor,
    totalAvailableMinor,
    balancesByFriendId,
    rows,
  };
}

export function calculateFriendPoolBalance(
  input: CalculateCashPoolInput,
  friendId: EntityId,
): FriendPoolBalance {
  const summary = calculateTripCashPoolSummary(input);
  return (
    summary.balancesByFriendId.get(friendId) ?? {
      tripId: input.trip.id,
      friendId,
      currencyCode: input.trip.currencyCode,
      totalContributedMinor: 0,
      totalAllocatedMinor: 0,
      availableMinor: 0,
    }
  );
}

export interface ValidateExpenseFundingContext {
  readonly expenseId: EntityId;
  readonly expenseTotalAmountMinor: number;
  readonly expensePaymentMode: ExpensePaymentMode | null;
  readonly allocations: readonly ExpenseFundingAllocationInput[];
  readonly availablePoolByFriendId: ReadonlyMap<EntityId, number>;
  /**
   * Evaluates eligibility for a friendId on this expense (for new vs historical allocations).
   */
  readonly checkFriendEligibility: (
    friendId: EntityId,
    sourceType: FundingSourceType,
    paymentMode: ExpensePaymentMode | null,
  ) => { readonly ok: true } | { readonly ok: false; readonly reason: string };
}

export interface ValidatedExpenseFunding {
  readonly paymentMode: ExpensePaymentMode | null;
  readonly allocations: readonly NormalizedExpenseFundingAllocationInput[];
}

/**
 * Validates expense-level paymentMode, funding allocation rows, exact sum invariant,
 * D3 Option B duplicate (expenseId, contributorFriendId, paymentMode) rule for FRIEND_POOL,
 * dual-archive eligibility (via callback), and non-negative derived pool balances.
 */
export function validateExpenseFunding(
  context: ValidateExpenseFundingContext,
): ValidationResult<ValidatedExpenseFunding> {
  const errors: Record<string, string> = {};
  const { expenseId, expenseTotalAmountMinor, expensePaymentMode, allocations } = context;

  if (expensePaymentMode !== null && !isValidExpensePaymentMode(expensePaymentMode)) {
    errors.paymentMode = 'Select a valid expense payment mode.';
  }

  // Ordinary expense (zero allocation rows).
  if (allocations.length === 0) {
    if (Object.keys(errors).length > 0) {
      return { ok: false, errors };
    }
    return {
      ok: true,
      value: {
        paymentMode: expensePaymentMode ?? null,
        allocations: [],
      },
    };
  }

  // Payment-mode non-contradiction rule: allocations exist => expense.paymentMode MUST be null.
  if (expensePaymentMode !== null) {
    errors.paymentMode =
      'An expense with funding allocations must set expense-level paymentMode to null so payment-mode reporting cannot contradict allocation payment modes.';
  }

  const normalized: NormalizedExpenseFundingAllocationInput[] = [];
  const seenFriendPoolKeys = new Set<string>();
  const requestedPoolByFriend = new Map<EntityId, number>();
  let totalAllocated = 0;

  for (let index = 0; index < allocations.length; index += 1) {
    const row = allocations[index]!;
    const fieldPrefix = `fundingAllocations[${index}]`;

    if (!isValidFundingSourceType(row.sourceType)) {
      errors[`${fieldPrefix}.sourceType`] = 'Select a valid funding source type.';
      continue;
    }

    if (!isValidMinorAmount(row.amountMinor)) {
      errors[`${fieldPrefix}.amountMinor`] =
        'Allocation amount must be a positive safe integer within supported limits.';
      continue;
    }

    if (row.paymentMode !== null && !isValidExpensePaymentMode(row.paymentMode)) {
      errors[`${fieldPrefix}.paymentMode`] = 'Select a valid allocation payment mode.';
      continue;
    }

    if (row.sourceType === 'FRIEND_POOL') {
      if (typeof row.contributorFriendId !== 'string' || row.contributorFriendId.trim().length === 0) {
        errors[`${fieldPrefix}.contributorFriendId`] =
          'Select a contributor for Cash Pool funding.';
        continue;
      }

      const eligibility = context.checkFriendEligibility(
        row.contributorFriendId,
        'FRIEND_POOL',
        row.paymentMode,
      );
      if (!eligibility.ok) {
        errors[`${fieldPrefix}.contributorFriendId`] = eligibility.reason;
        continue;
      }

      // D3 Option B: allow same contributor across distinct payment modes; reject exact tuple duplicates.
      const dedupeKey = buildFriendPoolAllocationKey(
        expenseId,
        row.contributorFriendId,
        row.paymentMode,
      );
      if (seenFriendPoolKeys.has(dedupeKey)) {
        const modeLabel = row.paymentMode ?? 'Unspecified';
        errors[`${fieldPrefix}.paymentMode`] =
          `Duplicate Cash Pool allocation for the same contributor with payment mode "${modeLabel}".`;
        continue;
      }
      seenFriendPoolKeys.add(dedupeKey);

      const prevRequested = requestedPoolByFriend.get(row.contributorFriendId) ?? 0;
      requestedPoolByFriend.set(
        row.contributorFriendId,
        safeAdd(prevRequested, row.amountMinor, 'validateExpenseFunding.requestedPool'),
      );
    } else if (row.contributorFriendId !== null) {
      if (typeof row.contributorFriendId !== 'string' || row.contributorFriendId.trim().length === 0) {
        errors[`${fieldPrefix}.contributorFriendId`] =
          'Personal funding contributor must be a valid friend or null.';
        continue;
      }
      const eligibility = context.checkFriendEligibility(
        row.contributorFriendId,
        'PERSONAL',
        row.paymentMode,
      );
      if (!eligibility.ok) {
        errors[`${fieldPrefix}.contributorFriendId`] = eligibility.reason;
        continue;
      }
    }

    totalAllocated = safeAdd(totalAllocated, row.amountMinor, 'validateExpenseFunding.total');
    normalized.push({
      sourceType: row.sourceType,
      contributorFriendId: row.contributorFriendId,
      amountMinor: row.amountMinor,
      paymentMode: row.paymentMode,
    });
  }

  // Exact allocation sum invariant.
  if (normalized.length === allocations.length && totalAllocated !== expenseTotalAmountMinor) {
    errors.fundingAllocations = `Funding allocations total (${totalAllocated}) must exactly equal the expense total (${expenseTotalAmountMinor}).`;
  }

  // Non-negative Cash Pool balance invariant per contributor (aggregates multiple D3 payment-mode slices).
  for (const [friendId, requestedMinor] of requestedPoolByFriend.entries()) {
    const availableMinor = context.availablePoolByFriendId.get(friendId) ?? 0;
    const remaining = assertSafeIntegerResult(
      availableMinor - requestedMinor,
      'validateExpenseFunding.remaining',
    );
    if (remaining < 0) {
      errors.fundingAllocations =
        errors.fundingAllocations ??
        `Insufficient Cash Pool balance for contributor "${friendId}" (available: ${availableMinor}, requested: ${requestedMinor}).`;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      paymentMode: null,
      allocations: normalized,
    },
  };
}
