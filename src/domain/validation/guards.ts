/**
 * Pure domain validation guards for Smart Split Bills.
 * Split algorithms, balance computation, and settlement solvers belong to M3–M5.
 */

import {
  DEFAULT_CURRENCY_CODE,
  DEFAULT_CURRENCY_EXPONENT,
  MAX_AMOUNT_MINOR,
  MAX_FRIEND_NAME_LENGTH,
  MAX_PAYMENT_HANDLE_LENGTH,
  MAX_TRIP_DESCRIPTION_LENGTH,
  MAX_TRIP_NAME_LENGTH,
  MIN_AMOUNT_MINOR,
  SUPPORTED_CURRENCY_EXPONENTS,
  type CurrencyExponent,
  type EntityId,
  type Friend,
} from '../entities/types';

const LOCAL_DATE_REGEX = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
const CURRENCY_CODE_REGEX = /^[A-Z]{3}$/;
const SENSITIVE_CREDENTIAL_PATTERN =
  /\b(upi\s*pin|mpin|atm\s*pin|pin\s*[:=-]|otp\s*[:=-]?|password\s*[:=-]?|passcode\s*[:=-]?|cvv\s*[:=-]?|cvc\s*[:=-]?)\b/i;

export function isValidMinorAmount(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= MIN_AMOUNT_MINOR &&
    value <= MAX_AMOUNT_MINOR
  );
}

export function isValidCurrencyCode(value: unknown): value is string {
  return typeof value === 'string' && CURRENCY_CODE_REGEX.test(value);
}

export function isValidCurrencyExponent(value: unknown): value is CurrencyExponent {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    (SUPPORTED_CURRENCY_EXPONENTS as readonly number[]).includes(value)
  );
}

/**
 * Validates YYYY-MM-DD against the Gregorian calendar without UTC conversion.
 */
export function isValidLocalDateString(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = LOCAL_DATE_REGEX.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const candidate = new Date(year, month - 1, day);
  return (
    candidate.getFullYear() === year &&
    candidate.getMonth() === month - 1 &&
    candidate.getDate() === day
  );
}

export function isValidDateRange(startDate: string | null, endDate: string | null): boolean {
  if (startDate !== null && !isValidLocalDateString(startDate)) return false;
  if (endDate !== null && !isValidLocalDateString(endDate)) return false;
  if (startDate !== null && endDate !== null && endDate < startDate) return false;
  return true;
}

export function getTodayLocalDate(): string {
  const now = new Date();
  const y = String(now.getFullYear()).padStart(4, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function assertSafeIntegerResult(value: number, context: string): number {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Safe-integer boundary exceeded during ${context}: ${value}`);
  }
  return value;
}

export function normalizeTextForComparison(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function looksLikeSensitiveCredential(paymentHandle: string): boolean {
  return SENSITIVE_CREDENTIAL_PATTERN.test(paymentHandle);
}

export interface TripInput {
  readonly name: string;
  readonly description?: string | null;
  readonly currencyCode?: string;
  readonly currencyExponent?: number;
  readonly startDate?: string | null;
  readonly endDate?: string | null;
}

export interface NormalizedTripInput {
  readonly name: string;
  readonly description: string | null;
  readonly currencyCode: string;
  readonly currencyExponent: CurrencyExponent;
  readonly startDate: string | null;
  readonly endDate: string | null;
}

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly errors: Readonly<Record<string, string>> };

export function validateTripInput(input: TripInput): ValidationResult<NormalizedTripInput> {
  const errors: Record<string, string> = {};

  const name = input.name.trim();
  if (name.length === 0) {
    errors.name = 'Trip name is required.';
  } else if (name.length > MAX_TRIP_NAME_LENGTH) {
    errors.name = `Trip name must be ${MAX_TRIP_NAME_LENGTH} characters or fewer.`;
  }

  const rawDescription = input.description ?? null;
  const description =
    rawDescription === null
      ? null
      : rawDescription.trim().length > 0
        ? rawDescription.trim()
        : null;
  if (description !== null && description.length > MAX_TRIP_DESCRIPTION_LENGTH) {
    errors.description = `Description must be ${MAX_TRIP_DESCRIPTION_LENGTH} characters or fewer.`;
  }

  const currencyCode = (input.currencyCode ?? DEFAULT_CURRENCY_CODE).trim().toUpperCase();
  if (!isValidCurrencyCode(currencyCode)) {
    errors.currencyCode = 'Enter a valid 3-letter ISO 4217 currency code (e.g., INR, USD, JPY).';
  }

  const currencyExponent = input.currencyExponent ?? DEFAULT_CURRENCY_EXPONENT;
  if (!isValidCurrencyExponent(currencyExponent)) {
    errors.currencyExponent = `Currency exponent must be one of ${SUPPORTED_CURRENCY_EXPONENTS.join(', ')}.`;
  }

  const rawStart = input.startDate ?? null;
  const startDate = rawStart === null || rawStart.trim() === '' ? null : rawStart.trim();
  if (startDate !== null && !isValidLocalDateString(startDate)) {
    errors.startDate = 'Start date must be a valid calendar date (YYYY-MM-DD).';
  }

  const rawEnd = input.endDate ?? null;
  const endDate = rawEnd === null || rawEnd.trim() === '' ? null : rawEnd.trim();
  if (endDate !== null && !isValidLocalDateString(endDate)) {
    errors.endDate = 'End date must be a valid calendar date (YYYY-MM-DD).';
  }

  if (
    startDate !== null &&
    endDate !== null &&
    !errors.startDate &&
    !errors.endDate &&
    endDate < startDate
  ) {
    errors.endDate = 'End date cannot be earlier than the start date.';
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      name,
      description,
      currencyCode,
      currencyExponent: currencyExponent as CurrencyExponent,
      startDate,
      endDate,
    },
  };
}

export interface FriendInput {
  readonly displayName: string;
  readonly paymentHandle?: string | null;
}

export interface NormalizedFriendInput {
  readonly displayName: string;
  readonly paymentHandle: string | null;
}

export function validateFriendInput(input: FriendInput): ValidationResult<NormalizedFriendInput> {
  const errors: Record<string, string> = {};

  const displayName = input.displayName.trim();
  if (displayName.length === 0) {
    errors.displayName = 'Friend name is required.';
  } else if (displayName.length > MAX_FRIEND_NAME_LENGTH) {
    errors.displayName = `Friend name must be ${MAX_FRIEND_NAME_LENGTH} characters or fewer.`;
  }

  const rawHandle = input.paymentHandle ?? null;
  const paymentHandle =
    rawHandle === null ? null : rawHandle.trim().length > 0 ? rawHandle.trim() : null;
  if (paymentHandle !== null) {
    if (paymentHandle.length > MAX_PAYMENT_HANDLE_LENGTH) {
      errors.paymentHandle = `Payment handle must be ${MAX_PAYMENT_HANDLE_LENGTH} characters or fewer.`;
    } else if (looksLikeSensitiveCredential(paymentHandle)) {
      errors.paymentHandle =
        'Do not enter PINs, OTPs, passwords, or CVV numbers. Store only a public UPI VPA or short payment note.';
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      displayName,
      paymentHandle,
    },
  };
}

/**
 * Returns existing friends sharing the same normalized display name.
 * Advisory only — never merges friend identities automatically.
 */
export function findPotentialDuplicateFriends(
  existingFriends: readonly Friend[],
  candidateName: string,
  excludeFriendId?: EntityId,
): readonly Friend[] {
  const normalizedCandidate = normalizeTextForComparison(candidateName);
  if (normalizedCandidate.length === 0) return [];
  return existingFriends.filter(
    (friend) =>
      friend.id !== excludeFriendId &&
      normalizeTextForComparison(friend.displayName) === normalizedCandidate,
  );
}
