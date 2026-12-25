/**
 * Pure domain money parsing, formatting, deterministic splitting, and expense validation.
 * Zero React, DOM, Dexie, or Capacitor imports.
 * Zero floating-point monetary arithmetic during parsing, splitting, or summing.
 */

import {
  DEFAULT_CURRENCY_EXPONENT,
  MAX_AMOUNT_MINOR,
  MAX_EXPENSE_DESCRIPTION_LENGTH,
  MAX_EXPENSE_NOTES_LENGTH,
  MIN_AMOUNT_MINOR,
  type CurrencyCode,
  type CurrencyExponent,
  type EntityId,
  type LocalDate,
  type SplitMethod,
} from '../entities/types';
import {
  assertSafeIntegerResult,
  isValidCurrencyCode,
  isValidCurrencyExponent,
  isValidLocalDateString,
  isValidMinorAmount,
  type ValidationResult,
} from '../validation/guards';

const DECIMAL_INPUT_REGEX = /^(\d+)(?:\.(\d+))?$/;

const CURRENCY_SYMBOLS: Readonly<Record<string, string>> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
  JPY: '¥',
};

function pow10Integer(exponent: CurrencyExponent): number {
  switch (exponent) {
    case 0:
      return 1;
    case 2:
      return 100;
    case 3:
      return 1000;
    case 4:
      return 10000;
  }
}

/**
 * Deterministic code-unit ascending comparator for friend IDs (ASSUMP-001).
 * Never uses localeCompare so remainder ordering is identical across devices and locales.
 */
export function compareFriendIds(a: EntityId, b: EntityId): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Parses a decimal string strictly into positive integer minor units using string math only.
 * Rejects floating-point rounding, extra decimals, negative/zero amounts, and overflow.
 */
export function parseAmountToMinor(
  rawInput: string,
  exponent: CurrencyExponent = DEFAULT_CURRENCY_EXPONENT,
): { readonly ok: true; readonly amountMinor: number } | { readonly ok: false; readonly error: string } {
  if (!isValidCurrencyExponent(exponent)) {
    return { ok: false, error: 'Unsupported currency decimal precision.' };
  }

  const trimmed = rawInput.trim().replaceAll(',', '');
  if (trimmed.length === 0) {
    return { ok: false, error: 'Enter an amount.' };
  }

  if (trimmed.startsWith('-')) {
    return { ok: false, error: 'Amount must be greater than zero.' };
  }

  const match = DECIMAL_INPUT_REGEX.exec(trimmed);
  if (!match) {
    return {
      ok: false,
      error:
        exponent === 0
          ? 'Enter a whole number amount (no decimals).'
          : `Enter a valid number with up to ${exponent} decimal places.`,
    };
  }

  const wholePart = match[1] ?? '0';
  const fracPart = match[2] ?? '';

  if (fracPart.length > exponent) {
    return {
      ok: false,
      error:
        exponent === 0
          ? 'This currency does not support decimal places.'
          : `Enter at most ${exponent} decimal places.`,
    };
  }

  const factor = pow10Integer(exponent);
  const wholeDigits = BigInt(wholePart);
  const paddedFrac = exponent === 0 ? '' : fracPart.padEnd(exponent, '0');
  const fracDigits = paddedFrac.length > 0 ? BigInt(paddedFrac) : 0n;
  const totalBig = wholeDigits * BigInt(factor) + fracDigits;

  if (totalBig < BigInt(MIN_AMOUNT_MINOR)) {
    return { ok: false, error: 'Amount must be greater than zero.' };
  }
  if (totalBig > BigInt(MAX_AMOUNT_MINOR)) {
    return { ok: false, error: 'Amount exceeds the maximum supported single-entry limit.' };
  }

  const amountMinor = Number(totalBig);
  if (!Number.isSafeInteger(amountMinor)) {
    return { ok: false, error: 'Amount exceeds safe integer precision.' };
  }

  return { ok: true, amountMinor };
}

/**
 * Converts a positive integer minor-unit amount into an editable decimal string (no grouping commas).
 */
export function formatMinorToInputString(
  amountMinor: number,
  exponent: CurrencyExponent = DEFAULT_CURRENCY_EXPONENT,
): string {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) return '';
  if (exponent === 0) return String(amountMinor);
  const factor = BigInt(pow10Integer(exponent));
  const value = BigInt(amountMinor);
  const whole = value / factor;
  const frac = (value % factor).toString().padStart(exponent, '0');
  return `${whole.toString()}.${frac}`;
}

function groupIndianDigits(digits: string): string {
  if (digits.length <= 3) return digits;
  const lastThree = digits.slice(-3);
  const remaining = digits.slice(0, -3);
  const groups: string[] = [];
  for (let i = remaining.length; i > 0; i -= 2) {
    groups.unshift(remaining.slice(Math.max(0, i - 2), i));
  }
  return `${groups.join(',')},${lastThree}`;
}

function groupStandardDigits(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Formats integer minor units strictly using BigInt division/modulo (zero floating-point division).
 */
export function formatMinorAmount(
  amountMinor: number,
  currencyCode: CurrencyCode,
  exponent: CurrencyExponent = DEFAULT_CURRENCY_EXPONENT,
): string {
  assertSafeIntegerResult(amountMinor, 'formatMinorAmount');
  const isNegative = amountMinor < 0;
  const absBig = isNegative ? -BigInt(amountMinor) : BigInt(amountMinor);
  const factor = BigInt(pow10Integer(exponent));
  const wholeRaw = (absBig / factor).toString();
  const wholeFormatted =
    currencyCode === 'INR' ? groupIndianDigits(wholeRaw) : groupStandardDigits(wholeRaw);
  const frac = exponent === 0 ? '' : `.${(absBig % factor).toString().padStart(exponent, '0')}`;
  const symbol = CURRENCY_SYMBOLS[currencyCode];
  const prefix = symbol ?? `${currencyCode} `;
  return `${isNegative ? '−' : ''}${prefix}${wholeFormatted}${frac}`;
}

export interface ComputedShare {
  readonly friendId: EntityId;
  readonly shareAmountMinor: number;
}

/**
 * Deterministic equal split (ASSUMP-001 & ASSUMP-002).
 * Assigns q = floor(T / n) to all unique participants sorted by friendId ascending,
 * and distributes remainder r = T - q*n (+1 minor unit) to the first r participants.
 */
export function computeEqualSplitShares(
  totalAmountMinor: number,
  participantFriendIds: readonly EntityId[],
): ValidationResult<readonly ComputedShare[]> {
  if (!isValidMinorAmount(totalAmountMinor)) {
    return {
      ok: false,
      errors: { amount: 'Total amount must be a positive safe integer within supported limits.' },
    };
  }

  if (participantFriendIds.length === 0) {
    return {
      ok: false,
      errors: { participants: 'Select at least one participant.' },
    };
  }

  const uniqueSet = new Set(participantFriendIds);
  if (uniqueSet.size !== participantFriendIds.length) {
    return {
      ok: false,
      errors: { participants: 'Duplicate participants are not allowed.' },
    };
  }

  const sortedIds = [...uniqueSet].sort(compareFriendIds);
  const count = sortedIds.length;

  // ASSUMP-002: every participant share must be strictly >= 1 minor unit.
  if (totalAmountMinor < count) {
    return {
      ok: false,
      errors: {
        participants:
          'Amount is too small to split equally among all selected participants with at least 1 minor unit each.',
      },
    };
  }

  const baseShare = Math.floor(totalAmountMinor / count);
  const remainder = assertSafeIntegerResult(
    totalAmountMinor - baseShare * count,
    'computeEqualSplitShares.remainder',
  );

  let runningSum = 0;
  const shares: ComputedShare[] = sortedIds.map((friendId, index) => {
    const shareAmountMinor = index < remainder ? baseShare + 1 : baseShare;
    runningSum = assertSafeIntegerResult(runningSum + shareAmountMinor, 'computeEqualSplitShares.sum');
    return { friendId, shareAmountMinor };
  });

  if (runningSum !== totalAmountMinor) {
    throw new Error('Equal split invariant failed: sum of shares does not match total.');
  }

  return { ok: true, value: shares };
}

export interface CustomShareInput {
  readonly friendId: EntityId;
  readonly shareAmountMinor: number;
}

export interface CustomSplitDelta {
  readonly assignedMinor: number;
  readonly deltaMinor: number; // assignedMinor - totalAmountMinor (>0 over, <0 remaining)
}

export function getCustomSplitDelta(
  totalAmountMinor: number,
  shares: readonly CustomShareInput[],
): CustomSplitDelta {
  let assignedMinor = 0;
  for (const share of shares) {
    if (Number.isSafeInteger(share.shareAmountMinor) && share.shareAmountMinor > 0) {
      assignedMinor = assertSafeIntegerResult(
        assignedMinor + share.shareAmountMinor,
        'getCustomSplitDelta',
      );
    }
  }
  const safeTotal = Number.isSafeInteger(totalAmountMinor) ? totalAmountMinor : 0;
  return {
    assignedMinor,
    deltaMinor: assertSafeIntegerResult(assignedMinor - safeTotal, 'getCustomSplitDelta.delta'),
  };
}

/**
 * Validates user-entered custom split shares strictly.
 * Rejects empty lists, duplicates, zero/negative shares, and any ±1 minor-unit mismatch.
 */
export function validateCustomSplitShares(
  totalAmountMinor: number,
  entries: readonly CustomShareInput[],
  currencyCode: CurrencyCode,
  exponent: CurrencyExponent,
): ValidationResult<readonly ComputedShare[]> {
  if (!isValidMinorAmount(totalAmountMinor)) {
    return {
      ok: false,
      errors: { amount: 'Total amount must be a positive safe integer within supported limits.' },
    };
  }

  if (entries.length === 0) {
    return {
      ok: false,
      errors: { participants: 'Select at least one participant.' },
    };
  }

  const seen = new Set<EntityId>();
  let sum = 0;

  for (const entry of entries) {
    if (seen.has(entry.friendId)) {
      return {
        ok: false,
        errors: { participants: 'Duplicate participants are not allowed.' },
      };
    }
    seen.add(entry.friendId);

    if (!isValidMinorAmount(entry.shareAmountMinor)) {
      return {
        ok: false,
        errors: {
          shares:
            'Every participant share must be greater than zero. Uncheck anyone who owes nothing.',
        },
      };
    }

    sum = assertSafeIntegerResult(sum + entry.shareAmountMinor, 'validateCustomSplitShares.sum');
  }

  const delta = assertSafeIntegerResult(sum - totalAmountMinor, 'validateCustomSplitShares.delta');
  if (delta !== 0) {
    const absLabel = formatMinorAmount(Math.abs(delta), currencyCode, exponent);
    const direction = delta > 0 ? `${absLabel} over` : `${absLabel} remaining`;
    return {
      ok: false,
      errors: {
        shares: `Custom shares must equal the expense total exactly (${direction}).`,
      },
    };
  }

  const normalized = [...entries]
    .sort((a, b) => compareFriendIds(a.friendId, b.friendId))
    .map((entry) => ({
      friendId: entry.friendId,
      shareAmountMinor: entry.shareAmountMinor,
    }));

  return { ok: true, value: normalized };
}

export interface ExpenseParticipantDraft {
  readonly friendId: EntityId;
  /** Required when splitMethod === 'CUSTOM'; ignored when splitMethod === 'EQUAL'. */
  readonly shareAmountMinor?: number;
}

export interface ExpenseInput {
  readonly tripId: EntityId;
  readonly description: string;
  readonly totalAmountMinor: number;
  readonly currencyCode: CurrencyCode;
  readonly payerFriendId: EntityId;
  readonly expenseDate: LocalDate;
  readonly splitMethod: SplitMethod;
  readonly categoryId: EntityId | null;
  readonly notes?: string | null;
  readonly participants: readonly ExpenseParticipantDraft[];
}

export interface NormalizedExpenseInput {
  readonly tripId: EntityId;
  readonly description: string;
  readonly totalAmountMinor: number;
  readonly currencyCode: CurrencyCode;
  readonly payerFriendId: EntityId;
  readonly expenseDate: LocalDate;
  readonly splitMethod: SplitMethod;
  readonly categoryId: EntityId | null;
  readonly notes: string | null;
  readonly shares: readonly ComputedShare[];
}

export interface ExpenseValidationContext {
  readonly tripCurrencyCode: CurrencyCode;
  readonly tripCurrencyExponent: CurrencyExponent;
  readonly allowedTripFriendIds: ReadonlySet<EntityId>;
  readonly validCategoryIds?: ReadonlySet<EntityId>;
}

/**
 * Full domain validation for creating or updating an expense.
 * Allows pre-trip historical dates (expenseDate < trip.startDate) per product requirements.
 * Keeps payerFriendId strictly independent of participants[].
 */
export function validateExpenseInput(
  input: ExpenseInput,
  context: ExpenseValidationContext,
): ValidationResult<NormalizedExpenseInput> {
  const errors: Record<string, string> = {};

  if (input.tripId.trim().length === 0) {
    errors.tripId = 'Select a trip for this expense.';
  }

  const description = input.description.trim();
  if (description.length === 0) {
    errors.description = 'Expense description is required.';
  } else if (description.length > MAX_EXPENSE_DESCRIPTION_LENGTH) {
    errors.description = `Description must be ${MAX_EXPENSE_DESCRIPTION_LENGTH} characters or fewer.`;
  }

  const rawNotes = input.notes ?? null;
  const notes =
    rawNotes === null ? null : rawNotes.trim().length > 0 ? rawNotes.trim() : null;
  if (notes !== null && notes.length > MAX_EXPENSE_NOTES_LENGTH) {
    errors.notes = `Notes must be ${MAX_EXPENSE_NOTES_LENGTH} characters or fewer.`;
  }

  if (!isValidMinorAmount(input.totalAmountMinor)) {
    errors.amount = 'Enter a valid expense amount greater than zero.';
  }

  const currencyCode = input.currencyCode.trim().toUpperCase();
  if (!isValidCurrencyCode(currencyCode) || currencyCode !== context.tripCurrencyCode) {
    errors.currencyCode = `Expense currency must match the trip currency (${context.tripCurrencyCode}).`;
  }

  if (input.payerFriendId.trim().length === 0) {
    errors.payerFriendId = 'Select who paid for this expense.';
  } else if (!context.allowedTripFriendIds.has(input.payerFriendId)) {
    errors.payerFriendId = 'The selected payer is not part of this trip.';
  }

  const expenseDate = input.expenseDate.trim();
  if (!isValidLocalDateString(expenseDate)) {
    errors.expenseDate = 'Enter a valid calendar date (YYYY-MM-DD).';
  }

  const categoryId =
    input.categoryId === null || input.categoryId.trim() === '' ? null : input.categoryId.trim();
  if (
    categoryId !== null &&
    context.validCategoryIds &&
    !context.validCategoryIds.has(categoryId)
  ) {
    errors.categoryId = 'Selected category does not exist.';
  }

  if (input.participants.length === 0) {
    errors.participants = 'Select at least one participant.';
  } else {
    const seenIds = new Set<EntityId>();
    for (const participant of input.participants) {
      if (seenIds.has(participant.friendId)) {
        errors.participants = 'Duplicate participants are not allowed.';
        break;
      }
      seenIds.add(participant.friendId);
      if (!context.allowedTripFriendIds.has(participant.friendId)) {
        errors.participants = 'All participants must belong to this trip.';
        break;
      }
    }
  }

  let shares: readonly ComputedShare[] = [];
  if (!errors.amount && !errors.participants) {
    if (input.splitMethod === 'EQUAL') {
      const equalResult = computeEqualSplitShares(
        input.totalAmountMinor,
        input.participants.map((p) => p.friendId),
      );
      if (!equalResult.ok) {
        Object.assign(errors, equalResult.errors);
      } else {
        shares = equalResult.value;
      }
    } else if (input.splitMethod === 'CUSTOM') {
      const customResult = validateCustomSplitShares(
        input.totalAmountMinor,
        input.participants.map((p) => ({
          friendId: p.friendId,
          shareAmountMinor: p.shareAmountMinor ?? 0,
        })),
        context.tripCurrencyCode,
        context.tripCurrencyExponent,
      );
      if (!customResult.ok) {
        Object.assign(errors, customResult.errors);
      } else {
        shares = customResult.value;
      }
    } else {
      errors.splitMethod = 'Unsupported split method.';
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      tripId: input.tripId,
      description,
      totalAmountMinor: input.totalAmountMinor,
      currencyCode,
      payerFriendId: input.payerFriendId,
      expenseDate,
      splitMethod: input.splitMethod,
      categoryId,
      notes,
      shares,
    },
  };
}
