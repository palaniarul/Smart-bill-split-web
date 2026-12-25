/**
 * Pure domain types and constants for Smart Split Bills.
 * Strictly zero imports from React, DOM, Dexie, or Capacitor.
 *
 * Monetary values MUST be stored and manipulated strictly as safe integers
 * representing minor units (e.g., INR paise: ₹125.50 = 12550).
 * Date-only values use local Gregorian calendar strings (YYYY-MM-DD).
 * Audit timestamps use ISO-8601 UTC strings.
 */

export type EntityId = string;
export type LocalDate = string; // YYYY-MM-DD
export type IsoUtcTimestamp = string; // YYYY-MM-DDTHH:mm:ss.sssZ
export type CurrencyCode = string; // Uppercase ISO 4217 3-letter code

export type SplitMethod = 'EQUAL' | 'CUSTOM';
export type PaymentMethod = 'UPI' | 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'OTHER';
export type SettlementStatus = 'RECORDED'; // ASSUMP-003 (owner-approved)

export const DEFAULT_CURRENCY_CODE: CurrencyCode = 'INR'; // ASSUMP-006
export const DEFAULT_CURRENCY_EXPONENT = 2;
export const SUPPORTED_CURRENCY_EXPONENTS = [0, 2, 3, 4] as const;
export type CurrencyExponent = (typeof SUPPORTED_CURRENCY_EXPONENTS)[number];

export const MAX_AMOUNT_MINOR = 99_999_999_999; // ASSUMP-004 (≈ ₹99.99 crore)
export const MIN_AMOUNT_MINOR = 1; // ASSUMP-002 (strictly positive shares/amounts)

export const MAX_TRIP_NAME_LENGTH = 120;
export const MAX_TRIP_DESCRIPTION_LENGTH = 500;
export const MAX_FRIEND_NAME_LENGTH = 80;
export const MAX_PAYMENT_HANDLE_LENGTH = 120;
export const MAX_EXPENSE_DESCRIPTION_LENGTH = 160;
export const MAX_EXPENSE_NOTES_LENGTH = 500;

export interface CurrencyPreset {
  readonly code: CurrencyCode;
  readonly label: string;
  readonly exponent: CurrencyExponent;
}

export const COMMON_CURRENCY_PRESETS: readonly CurrencyPreset[] = [
  { code: 'INR', label: 'Indian Rupee (INR)', exponent: 2 },
  { code: 'USD', label: 'US Dollar (USD)', exponent: 2 },
  { code: 'EUR', label: 'Euro (EUR)', exponent: 2 },
  { code: 'GBP', label: 'British Pound (GBP)', exponent: 2 },
  { code: 'AED', label: 'UAE Dirham (AED)', exponent: 2 },
  { code: 'SGD', label: 'Singapore Dollar (SGD)', exponent: 2 },
  { code: 'THB', label: 'Thai Baht (THB)', exponent: 2 },
  { code: 'JPY', label: 'Japanese Yen (JPY)', exponent: 0 },
  { code: 'KRW', label: 'South Korean Won (KRW)', exponent: 0 },
  { code: 'KWD', label: 'Kuwaiti Dinar (KWD)', exponent: 3 },
  { code: 'BHD', label: 'Bahraini Dinar (BHD)', exponent: 3 },
  { code: 'AUD', label: 'Australian Dollar (AUD)', exponent: 2 },
  { code: 'CAD', label: 'Canadian Dollar (CAD)', exponent: 2 },
] as const;

export function inferDefaultCurrencyExponent(code: string): CurrencyExponent {
  const normalized = code.trim().toUpperCase();
  const preset = COMMON_CURRENCY_PRESETS.find((item) => item.code === normalized);
  return preset?.exponent ?? DEFAULT_CURRENCY_EXPONENT;
}

export interface Trip {
  readonly id: EntityId;
  readonly name: string;
  readonly description: string | null;
  readonly currencyCode: CurrencyCode;
  readonly currencyExponent: CurrencyExponent;
  readonly startDate: LocalDate | null;
  readonly endDate: LocalDate | null;
  readonly createdAt: IsoUtcTimestamp;
  readonly updatedAt: IsoUtcTimestamp;
  readonly archivedAt: IsoUtcTimestamp | null;
}

export interface Friend {
  readonly id: EntityId;
  /**
   * Legacy optional field retained exclusively for lossless M1 (v1) migration preservation.
   * Authoritative trip memberships live in the `tripFriends` join table (schema v2+).
   */
  readonly tripId?: EntityId | null;
  readonly displayName: string;
  /** Optional UPI VPA or payment note. Never store credentials or PINs (ASSUMP-007). */
  readonly paymentHandle: string | null;
  readonly createdAt: IsoUtcTimestamp;
  readonly updatedAt: IsoUtcTimestamp;
  readonly archivedAt: IsoUtcTimestamp | null;
}

/**
 * Explicit many-to-many association between trips and global friend identities.
 * Enforces unique `(tripId, friendId)` in Dexie via `&[tripId+friendId]`.
 */
export interface TripFriend {
  readonly id: EntityId;
  readonly tripId: EntityId;
  readonly friendId: EntityId;
  readonly createdAt: IsoUtcTimestamp;
  readonly updatedAt: IsoUtcTimestamp;
  readonly archivedAt: IsoUtcTimestamp | null;
}

export interface Category {
  readonly id: EntityId;
  readonly name: string;
  readonly iconKey: string;
  readonly sortOrder: number;
  readonly isDefault: boolean;
}

export interface Expense {
  readonly id: EntityId;
  readonly tripId: EntityId;
  readonly description: string;
  readonly totalAmountMinor: number;
  readonly currencyCode: CurrencyCode;
  readonly payerFriendId: EntityId;
  readonly expenseDate: LocalDate;
  readonly splitMethod: SplitMethod;
  readonly categoryId: EntityId | null;
  readonly notes: string | null;
  readonly createdAt: IsoUtcTimestamp;
  readonly updatedAt: IsoUtcTimestamp;
  readonly deletedAt: IsoUtcTimestamp | null; // ASSUMP-005 (soft delete)
}

export interface ExpenseParticipant {
  readonly id: EntityId;
  readonly expenseId: EntityId;
  readonly friendId: EntityId;
  readonly shareAmountMinor: number; // Strictly > 0 (ASSUMP-002)
}

export interface Settlement {
  readonly id: EntityId;
  readonly tripId: EntityId;
  readonly fromFriendId: EntityId;
  readonly toFriendId: EntityId;
  readonly amountMinor: number;
  readonly currencyCode: CurrencyCode;
  readonly settlementDate: LocalDate;
  readonly paymentMethod: PaymentMethod | null;
  readonly reference: string | null;
  readonly notes: string | null;
  readonly status: SettlementStatus; // 'RECORDED' only in MVP (ASSUMP-003)
  readonly createdAt: IsoUtcTimestamp;
  readonly updatedAt: IsoUtcTimestamp;
  readonly deletedAt: IsoUtcTimestamp | null; // ASSUMP-005 (soft delete)
}

export const DEFAULT_CATEGORIES: readonly Category[] = [
  { id: 'cat_food', name: 'Food & Dining', iconKey: 'utensils', sortOrder: 0, isDefault: true },
  { id: 'cat_transport', name: 'Transport', iconKey: 'car', sortOrder: 1, isDefault: true },
  { id: 'cat_stay', name: 'Accommodation', iconKey: 'bed', sortOrder: 2, isDefault: true },
  { id: 'cat_activities', name: 'Activities', iconKey: 'ticket', sortOrder: 3, isDefault: true },
  { id: 'cat_shopping', name: 'Shopping', iconKey: 'shopping-bag', sortOrder: 4, isDefault: true },
  {
    id: 'cat_groceries',
    name: 'Groceries',
    iconKey: 'shopping-cart',
    sortOrder: 5,
    isDefault: true,
  },
  { id: 'cat_utilities', name: 'Utilities', iconKey: 'zap', sortOrder: 6, isDefault: true },
  { id: 'cat_other', name: 'Other', iconKey: 'tag', sortOrder: 7, isDefault: true },
] as const;

export type BackupScope = 'ALL_DATA' | 'SINGLE_TRIP';
export type BackupSourcePlatform = 'ANDROID' | 'WEB' | 'UNKNOWN';

export interface BackupEnvelopeV1 {
  readonly formatId: 'smart-split-bills-backup';
  readonly schemaVersion: 1;
  readonly scope: BackupScope;
  readonly exportedAt: IsoUtcTimestamp;
  readonly appVersion: string;
  readonly sourcePlatform: BackupSourcePlatform;
  readonly categories: readonly Category[];
  readonly trips: readonly Trip[];
  readonly friends: readonly Friend[];
  readonly expenses: readonly Expense[];
  readonly expenseParticipants: readonly ExpenseParticipant[];
  readonly settlements: readonly Settlement[];
}
