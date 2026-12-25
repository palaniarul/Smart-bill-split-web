/**
 * Pure domain settlement validation, duplicate detection, deterministic minimum-transfer solver,
 * and safe UPI payment link / reminder builders (M5).
 * ZERO React, DOM, Dexie, or Capacitor imports.
 * ZERO floating-point monetary arithmetic.
 */

import type {
  CurrencyCode,
  CurrencyExponent,
  EntityId,
  LocalDate,
  PaymentMethod,
  Settlement,
} from '../entities/types';
import type { FriendBalanceRow } from '../balances/balanceEngine';
import {
  compareFriendIds,
  formatMinorAmount,
  formatMinorToInputString,
} from '../expenses/moneyAndSplits';
import {
  assertSafeIntegerResult,
  isValidCurrencyCode,
  isValidLocalDateString,
  isValidMinorAmount,
  type ValidationResult,
} from '../validation/guards';

export const MAX_SETTLEMENT_REFERENCE_LENGTH = 80;
export const MAX_SETTLEMENT_NOTES_LENGTH = 500;

export const PAYMENT_METHODS: readonly { readonly value: PaymentMethod; readonly label: string }[] = [
  { value: 'UPI', label: 'UPI' },
  { value: 'CASH', label: 'Cash' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'CARD', label: 'Card' },
  { value: 'OTHER', label: 'Other' },
] as const;

export interface SettlementInput {
  readonly tripId: EntityId;
  readonly fromFriendId: EntityId;
  readonly toFriendId: EntityId;
  readonly amountMinor: number;
  readonly currencyCode: CurrencyCode;
  readonly settlementDate: LocalDate;
  readonly paymentMethod: PaymentMethod | null;
  readonly reference?: string | null;
  readonly notes?: string | null;
}

export interface NormalizedSettlementInput {
  readonly tripId: EntityId;
  readonly fromFriendId: EntityId;
  readonly toFriendId: EntityId;
  readonly amountMinor: number;
  readonly currencyCode: CurrencyCode;
  readonly settlementDate: LocalDate;
  readonly paymentMethod: PaymentMethod | null;
  readonly reference: string | null;
  readonly notes: string | null;
}

export interface SettlementValidationContext {
  readonly tripCurrencyCode: CurrencyCode;
  readonly allowedTripFriendIds: ReadonlySet<EntityId>;
}

const VALID_PAYMENT_METHODS = new Set<string>(PAYMENT_METHODS.map((item) => item.value));

export function validateSettlementInput(
  input: SettlementInput,
  context: SettlementValidationContext,
): ValidationResult<NormalizedSettlementInput> {
  const errors: Record<string, string> = {};

  if (input.tripId.trim().length === 0) {
    errors.tripId = 'Select a trip for this settlement.';
  }

  if (input.fromFriendId.trim().length === 0) {
    errors.fromFriendId = 'Select who paid.';
  } else if (!context.allowedTripFriendIds.has(input.fromFriendId)) {
    errors.fromFriendId = 'The sender is not part of this trip.';
  }

  if (input.toFriendId.trim().length === 0) {
    errors.toFriendId = 'Select who received payment.';
  } else if (!context.allowedTripFriendIds.has(input.toFriendId)) {
    errors.toFriendId = 'The receiver is not part of this trip.';
  }

  if (
    input.fromFriendId.trim().length > 0 &&
    input.fromFriendId === input.toFriendId
  ) {
    errors.toFriendId = 'Sender and receiver must be different friends.';
  }

  if (!isValidMinorAmount(input.amountMinor)) {
    errors.amount = 'Enter a valid settlement amount greater than zero.';
  }

  const currencyCode = input.currencyCode.trim().toUpperCase();
  if (!isValidCurrencyCode(currencyCode) || currencyCode !== context.tripCurrencyCode) {
    errors.currencyCode = `Settlement currency must match the trip currency (${context.tripCurrencyCode}).`;
  }

  const settlementDate = input.settlementDate.trim();
  if (!isValidLocalDateString(settlementDate)) {
    errors.settlementDate = 'Enter a valid calendar date (YYYY-MM-DD).';
  }

  if (input.paymentMethod !== null && !VALID_PAYMENT_METHODS.has(input.paymentMethod)) {
    errors.paymentMethod = 'Select a valid payment method.';
  }

  const rawRef = input.reference ?? null;
  const reference = rawRef === null ? null : rawRef.trim().length > 0 ? rawRef.trim() : null;
  if (reference !== null && reference.length > MAX_SETTLEMENT_REFERENCE_LENGTH) {
    errors.reference = `Reference must be ${MAX_SETTLEMENT_REFERENCE_LENGTH} characters or fewer.`;
  }

  const rawNotes = input.notes ?? null;
  const notes = rawNotes === null ? null : rawNotes.trim().length > 0 ? rawNotes.trim() : null;
  if (notes !== null && notes.length > MAX_SETTLEMENT_NOTES_LENGTH) {
    errors.notes = `Notes must be ${MAX_SETTLEMENT_NOTES_LENGTH} characters or fewer.`;
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      tripId: input.tripId,
      fromFriendId: input.fromFriendId,
      toFriendId: input.toFriendId,
      amountMinor: input.amountMinor,
      currencyCode,
      settlementDate,
      paymentMethod: input.paymentMethod,
      reference,
      notes,
    },
  };
}

export interface DuplicateSettlementCandidate {
  readonly tripId: EntityId;
  readonly fromFriendId: EntityId;
  readonly toFriendId: EntityId;
  readonly amountMinor: number;
  readonly settlementDate: LocalDate;
}

/**
 * Finds active (non-deleted) settlements matching the exact duplicate tuple.
 */
export function findDuplicateSettlements(
  existingSettlements: readonly Settlement[],
  candidate: DuplicateSettlementCandidate,
): readonly Settlement[] {
  return existingSettlements.filter(
    (item) =>
      item.deletedAt === null &&
      item.tripId === candidate.tripId &&
      item.fromFriendId === candidate.fromFriendId &&
      item.toFriendId === candidate.toFriendId &&
      item.amountMinor === candidate.amountMinor &&
      item.settlementDate === candidate.settlementDate,
  );
}

export interface SuggestedTransfer {
  readonly fromFriendId: EntityId;
  readonly fromDisplayName: string;
  readonly toFriendId: EntityId;
  readonly toDisplayName: string;
  readonly amountMinor: number;
}

/**
 * Greedy minimum-transfer matcher (largest debtor ↔ largest creditor).
 * Deterministic tie-breaking by friendId code-unit ascending (ASSUMP-001).
 * Advisory only — never creates or confirms a settlement automatically.
 */
export function suggestMinimumTransfers(
  rows: readonly FriendBalanceRow[],
): readonly SuggestedTransfer[] {
  const debtors: { friendId: EntityId; displayName: string; remainingMinor: number }[] = [];
  const creditors: { friendId: EntityId; displayName: string; remainingMinor: number }[] = [];

  for (const row of rows) {
    if (row.netBalanceMinor < 0) {
      debtors.push({
        friendId: row.friendId,
        displayName: row.displayName,
        remainingMinor: assertSafeIntegerResult(-row.netBalanceMinor, 'suggestMinimumTransfers.debtor'),
      });
    } else if (row.netBalanceMinor > 0) {
      creditors.push({
        friendId: row.friendId,
        displayName: row.displayName,
        remainingMinor: assertSafeIntegerResult(row.netBalanceMinor, 'suggestMinimumTransfers.creditor'),
      });
    }
  }

  const sortByAmountDescThenId = (
    a: { remainingMinor: number; friendId: EntityId },
    b: { remainingMinor: number; friendId: EntityId },
  ): number => {
    if (b.remainingMinor !== a.remainingMinor) {
      return b.remainingMinor - a.remainingMinor;
    }
    return compareFriendIds(a.friendId, b.friendId);
  };

  const transfers: SuggestedTransfer[] = [];

  while (debtors.length > 0 && creditors.length > 0) {
    debtors.sort(sortByAmountDescThenId);
    creditors.sort(sortByAmountDescThenId);

    const debtor = debtors[0]!;
    const creditor = creditors[0]!;
    const transferMinor = Math.min(debtor.remainingMinor, creditor.remainingMinor);

    if (transferMinor <= 0) break;

    transfers.push({
      fromFriendId: debtor.friendId,
      fromDisplayName: debtor.displayName,
      toFriendId: creditor.friendId,
      toDisplayName: creditor.displayName,
      amountMinor: transferMinor,
    });

    debtor.remainingMinor = assertSafeIntegerResult(
      debtor.remainingMinor - transferMinor,
      'suggestMinimumTransfers.debtorRemaining',
    );
    creditor.remainingMinor = assertSafeIntegerResult(
      creditor.remainingMinor - transferMinor,
      'suggestMinimumTransfers.creditorRemaining',
    );

    if (debtor.remainingMinor === 0) debtors.shift();
    if (creditor.remainingMinor === 0) creditors.shift();
  }

  return transfers;
}

const BASIC_UPI_VPA_REGEX = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;

export function isLikelyUpiVpa(handle: string | null | undefined): handle is string {
  if (!handle) return false;
  return BASIC_UPI_VPA_REGEX.test(handle.trim());
}

export interface UpiLinkOptions {
  readonly payeeVpa: string;
  readonly payeeName: string;
  readonly amountMinor: number;
  readonly currencyCode: CurrencyCode;
  readonly currencyExponent: CurrencyExponent;
  readonly note: string;
}

/**
 * Builds a strict `upi://pay` deep link for INR when the receiver has a valid VPA.
 * Opening this link NEVER confirms or records a settlement automatically.
 */
export function buildUpiPaymentLink(options: UpiLinkOptions): string | null {
  if (options.currencyCode !== 'INR') return null;
  if (!isLikelyUpiVpa(options.payeeVpa)) return null;
  if (!isValidMinorAmount(options.amountMinor)) return null;

  const amountString = formatMinorToInputString(options.amountMinor, options.currencyExponent);
  const params = new URLSearchParams({
    pa: options.payeeVpa.trim(),
    pn: options.payeeName.trim().slice(0, 60),
    am: amountString,
    cu: 'INR',
    tn: options.note.trim().slice(0, 80),
  });
  return `upi://pay?${params.toString()}`;
}

export interface PaymentReminderOptions {
  readonly tripName: string;
  readonly fromName: string;
  readonly toName: string;
  readonly amountMinor: number;
  readonly currencyCode: CurrencyCode;
  readonly currencyExponent: CurrencyExponent;
  readonly paymentHandle: string | null;
}

export function buildPaymentReminderText(options: PaymentReminderOptions): string {
  const formattedAmount = formatMinorAmount(
    options.amountMinor,
    options.currencyCode,
    options.currencyExponent,
  );
  const base = `Hi ${options.fromName}, please settle ${formattedAmount} to ${options.toName} for "${options.tripName}".`;
  if (options.paymentHandle && options.paymentHandle.trim().length > 0) {
    return `${base} Payment details: ${options.paymentHandle.trim()}.`;
  }
  return base;
}
