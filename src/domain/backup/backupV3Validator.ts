/**
 * Strict, zero-dependency pure-TypeScript validator for Smart Split Bills Backup Format v3 (Stage 4).
 * Strictly zero imports from React, DOM, Dexie, or Capacitor.
 * Zero `eval` / `new Function` — safe under strict CSP and Android WebView.
 *
 * Reuses existing M2–M5 and Stage 3 domain validators directly:
 * - `calculateTripBalances`
 * - `computeEqualSplitShares` / `validateCustomSplitShares`
 * - `isValidExpensePaymentMode`, `isValidFundingSourceType`, `buildFriendPoolAllocationKey`,
 *   `calculateTripCashPoolSummary` (D3 Option B & non-negative derived pool balances)
 */

import { calculateTripBalances } from '../balances/balanceEngine';
import {
  buildFriendPoolAllocationKey,
  calculateTripCashPoolSummary,
  isValidExpensePaymentMode,
  isValidFundingSourceType,
} from '../cashPool/cashPoolEngine';
import {
  MAX_EXPENSE_DESCRIPTION_LENGTH,
  MAX_EXPENSE_NOTES_LENGTH,
  MAX_FRIEND_NAME_LENGTH,
  MAX_PAYMENT_HANDLE_LENGTH,
  MAX_TRIP_DESCRIPTION_LENGTH,
  MAX_TRIP_NAME_LENGTH,
  type CashPoolContribution,
  type Category,
  type CurrencyExponent,
  type EntityId,
  type Expense,
  type ExpenseFundingAllocation,
  type ExpenseParticipant,
  type ExpensePaymentMode,
  type Friend,
  type FundingSourceType,
  type PaymentMethod,
  type Settlement,
  type SplitMethod,
  type Trip,
  type TripFriend,
} from '../entities/types';
import { computeEqualSplitShares, validateCustomSplitShares } from '../expenses/moneyAndSplits';
import {
  MAX_SETTLEMENT_NOTES_LENGTH,
  MAX_SETTLEMENT_REFERENCE_LENGTH,
  PAYMENT_METHODS,
} from '../settlements/settlementEngine';
import {
  assertSafeIntegerResult,
  isValidCurrencyCode,
  isValidCurrencyExponent,
  isValidDateRange,
  isValidLocalDateString,
  isValidMinorAmount,
} from '../validation/guards';
import type {
  BackupEnvelopeV2,
  BackupValidationErrorCode,
} from './backupV2Types';
import {
  BACKUP_CANONICALIZATION_ID,
  BACKUP_FORMAT_ID,
  BACKUP_INTEGRITY_ALGORITHM,
  BACKUP_V3_SCHEMA_VERSION,
  BACKUP_V3_STORE_NAMES,
  MAX_BACKUP_FILE_BYTES,
  MAX_BACKUP_STORE_RECORDS,
  MAX_BACKUP_TOTAL_RECORDS,
  VALID_BACKUP_SOURCE_PLATFORMS,
  type BackupEnvelopeV3,
  type BackupIntegrity,
  type BackupV2SourcePlatform,
  type BackupV3RecordCounts,
  type BackupV3StoreData,
  type BackupV3StoreName,
  type BackupV3UnsignedEnvelope,
  type BackupV3ValidationResult,
  type BackupValidationIssue,
  type ValidatedRestorePlan,
} from './backupV3Types';

const MAX_ISSUES = 50;
const ISO_UTC_TIMESTAMP_REGEX = /^([0-9]{4}-[0-9]{2}-[0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})\.([0-9]{3})Z$/;
const SHA256_LOWER_HEX_REGEX = /^[0-9a-f]{64}$/;
const VALID_PAYMENT_METHODS = new Set<string>(PAYMENT_METHODS.map((item) => item.value));
const VALID_SPLIT_METHODS = new Set<string>(['EQUAL', 'CUSTOM']);
const VALID_SOURCE_PLATFORMS = new Set<string>(VALID_BACKUP_SOURCE_PLATFORMS);
const FORBIDDEN_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype']);

const TOP_LEVEL_KEYS = new Set<string>([
  'formatId',
  'backupSchemaVersion',
  'appVersion',
  'exportedAt',
  'sourcePlatform',
  'recordCounts',
  'data',
  'integrity',
]);
const INTEGRITY_KEYS = new Set<string>(['algorithm', 'canonicalization', 'sha256']);
const STORE_KEYS = new Set<string>(BACKUP_V3_STORE_NAMES);
const CATEGORY_KEYS = new Set<string>(['id', 'name', 'iconKey', 'sortOrder', 'isDefault']);
const TRIP_KEYS = new Set<string>([
  'id',
  'name',
  'description',
  'currencyCode',
  'currencyExponent',
  'startDate',
  'endDate',
  'createdAt',
  'updatedAt',
  'archivedAt',
]);
const FRIEND_REQUIRED_KEYS = [
  'id',
  'displayName',
  'paymentHandle',
  'createdAt',
  'updatedAt',
  'archivedAt',
] as const;
const FRIEND_ALLOWED_KEYS = new Set<string>([...FRIEND_REQUIRED_KEYS, 'tripId']);
const TRIP_FRIEND_KEYS = new Set<string>([
  'id',
  'tripId',
  'friendId',
  'createdAt',
  'updatedAt',
  'archivedAt',
]);
const EXPENSE_V3_KEYS = new Set<string>([
  'id',
  'tripId',
  'description',
  'totalAmountMinor',
  'currencyCode',
  'payerFriendId',
  'expenseDate',
  'splitMethod',
  'categoryId',
  'notes',
  'paymentMode',
  'createdAt',
  'updatedAt',
  'deletedAt',
]);
const EXPENSE_PARTICIPANT_KEYS = new Set<string>([
  'id',
  'expenseId',
  'friendId',
  'shareAmountMinor',
]);
const SETTLEMENT_KEYS = new Set<string>([
  'id',
  'tripId',
  'fromFriendId',
  'toFriendId',
  'amountMinor',
  'currencyCode',
  'settlementDate',
  'paymentMethod',
  'reference',
  'notes',
  'status',
  'createdAt',
  'updatedAt',
  'deletedAt',
]);
const CASH_POOL_CONTRIBUTION_KEYS = new Set<string>([
  'id',
  'tripId',
  'friendId',
  'amountMinor',
  'currencyCode',
  'contributionDate',
  'paymentMethod',
  'notes',
  'createdAt',
  'updatedAt',
  'deletedAt',
]);
const EXPENSE_FUNDING_ALLOCATION_KEYS = new Set<string>([
  'id',
  'expenseId',
  'tripId',
  'sourceType',
  'contributorFriendId',
  'amountMinor',
  'paymentMode',
  'createdAt',
  'updatedAt',
]);

class IssueCollector {
  private readonly items: BackupValidationIssue[] = [];

  add(code: BackupValidationErrorCode, path: string, message: string): void {
    if (this.items.length < MAX_ISSUES) {
      this.items.push({ code, path, message });
    }
  }

  get hasErrors(): boolean {
    return this.items.length > 0;
  }

  get issues(): readonly BackupValidationIssue[] {
    return this.items;
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function checkExactKeys(
  record: Record<string, unknown>,
  requiredKeys: ReadonlySet<string>,
  allowedKeys: ReadonlySet<string>,
  path: string,
  collector: IssueCollector,
): boolean {
  let ok = true;
  const ownKeys = Object.keys(record);
  for (const key of ownKeys) {
    if (FORBIDDEN_KEYS.has(key) || !allowedKeys.has(key)) {
      collector.add('UNKNOWN_FIELD', `${path}.${key}`, `Unknown or disallowed field "${key}".`);
      ok = false;
    }
  }
  for (const reqKey of requiredKeys) {
    if (!Object.prototype.hasOwnProperty.call(record, reqKey)) {
      collector.add('SCHEMA_VIOLATION', `${path}.${reqKey}`, `Missing required field "${reqKey}".`);
      ok = false;
    }
  }
  return ok;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isValidIsoUtcTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = ISO_UTC_TIMESTAMP_REGEX.exec(value);
  if (!match) return false;
  const datePart = match[1]!;
  const hour = Number(match[2]);
  const minute = Number(match[3]);
  const second = Number(match[4]);
  if (!isValidLocalDateString(datePart)) return false;
  if (hour > 23 || minute > 59 || second > 59) return false;
  return Number.isFinite(Date.parse(value));
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function checkSafeNumberField(
  value: unknown,
  path: string,
  collector: IssueCollector,
): value is number {
  if (typeof value !== 'number') {
    collector.add('SCHEMA_VIOLATION', path, 'Expected a numeric value.');
    return false;
  }
  if (!Number.isSafeInteger(value)) {
    collector.add('UNSAFE_INTEGER', path, 'Numeric value must be a safe integer.');
    return false;
  }
  return true;
}

function checkNullableString(
  value: unknown,
  maxLength: number,
  path: string,
  collector: IssueCollector,
): value is string | null {
  if (value === null) return true;
  if (typeof value !== 'string') {
    collector.add('SCHEMA_VIOLATION', path, 'Expected a string or null.');
    return false;
  }
  if (value.length > maxLength) {
    collector.add(
      'SCHEMA_VIOLATION',
      path,
      `String exceeds maximum length of ${maxLength} characters.`,
    );
    return false;
  }
  return true;
}

function checkNullableTimestamp(
  value: unknown,
  path: string,
  collector: IssueCollector,
): value is string | null {
  if (value === null) return true;
  if (!isValidIsoUtcTimestamp(value)) {
    collector.add(
      'INVALID_DATE',
      path,
      'Expected a valid ISO-8601 UTC timestamp (YYYY-MM-DDTHH:mm:ss.sssZ) or null.',
    );
    return false;
  }
  return true;
}

function checkRequiredTimestamp(
  value: unknown,
  path: string,
  collector: IssueCollector,
): value is string {
  if (!isValidIsoUtcTimestamp(value)) {
    collector.add(
      'INVALID_DATE',
      path,
      'Expected a valid ISO-8601 UTC timestamp (YYYY-MM-DDTHH:mm:ss.sssZ).',
    );
    return false;
  }
  return true;
}

function checkRequiredId(value: unknown, path: string, collector: IssueCollector): value is EntityId {
  if (!isNonEmptyString(value)) {
    collector.add('SCHEMA_VIOLATION', path, 'Expected a non-empty identifier string.');
    return false;
  }
  return true;
}

function validateCategory(raw: unknown, path: string, collector: IssueCollector): Category | null {
  if (!isPlainRecord(raw)) {
    collector.add('SCHEMA_VIOLATION', path, 'Category record must be a plain object.');
    return null;
  }
  const keysOk = checkExactKeys(raw, CATEGORY_KEYS, CATEGORY_KEYS, path, collector);
  const idOk = checkRequiredId(raw.id, `${path}.id`, collector);
  const nameOk = isNonEmptyString(raw.name);
  if (!nameOk) {
    collector.add('SCHEMA_VIOLATION', `${path}.name`, 'Category name must be a non-empty string.');
  }
  const iconOk = isNonEmptyString(raw.iconKey);
  if (!iconOk) {
    collector.add('SCHEMA_VIOLATION', `${path}.iconKey`, 'Category iconKey must be a non-empty string.');
  }
  const sortNumOk = checkSafeNumberField(raw.sortOrder, `${path}.sortOrder`, collector);
  const sortOk = sortNumOk && (raw.sortOrder as number) >= 0;
  if (sortNumOk && !sortOk) {
    collector.add('SCHEMA_VIOLATION', `${path}.sortOrder`, 'Category sortOrder cannot be negative.');
  }
  const defaultOk = typeof raw.isDefault === 'boolean';
  if (!defaultOk) {
    collector.add('SCHEMA_VIOLATION', `${path}.isDefault`, 'Category isDefault must be a boolean.');
  }
  if (!keysOk || !idOk || !nameOk || !iconOk || !sortOk || !defaultOk) {
    return null;
  }
  return {
    id: raw.id as string,
    name: raw.name as string,
    iconKey: raw.iconKey as string,
    sortOrder: raw.sortOrder as number,
    isDefault: raw.isDefault as boolean,
  };
}

function validateTrip(raw: unknown, path: string, collector: IssueCollector): Trip | null {
  if (!isPlainRecord(raw)) {
    collector.add('SCHEMA_VIOLATION', path, 'Trip record must be a plain object.');
    return null;
  }
  const keysOk = checkExactKeys(raw, TRIP_KEYS, TRIP_KEYS, path, collector);
  const idOk = checkRequiredId(raw.id, `${path}.id`, collector);

  const nameOk = isNonEmptyString(raw.name) && (raw.name as string).length <= MAX_TRIP_NAME_LENGTH;
  if (!nameOk) {
    collector.add(
      'SCHEMA_VIOLATION',
      `${path}.name`,
      `Trip name must be a non-empty string of ${MAX_TRIP_NAME_LENGTH} characters or fewer.`,
    );
  }
  const descOk = checkNullableString(
    raw.description,
    MAX_TRIP_DESCRIPTION_LENGTH,
    `${path}.description`,
    collector,
  );
  const codeOk = isValidCurrencyCode(raw.currencyCode);
  if (!codeOk) {
    collector.add(
      'INVALID_CURRENCY',
      `${path}.currencyCode`,
      'Trip currencyCode must be a 3-letter uppercase ISO 4217 code.',
    );
  }
  const expOk = isValidCurrencyExponent(raw.currencyExponent);
  if (!expOk) {
    collector.add(
      'INVALID_CURRENCY',
      `${path}.currencyExponent`,
      'Trip currencyExponent must be one of 0, 2, 3, or 4.',
    );
  }

  const startOk = raw.startDate === null || isValidLocalDateString(raw.startDate);
  if (!startOk) {
    collector.add('INVALID_DATE', `${path}.startDate`, 'Trip startDate must be a valid YYYY-MM-DD date or null.');
  }
  const endOk = raw.endDate === null || isValidLocalDateString(raw.endDate);
  if (!endOk) {
    collector.add('INVALID_DATE', `${path}.endDate`, 'Trip endDate must be a valid YYYY-MM-DD date or null.');
  }
  const rangeOk =
    startOk &&
    endOk &&
    isValidDateRange(raw.startDate as string | null, raw.endDate as string | null);
  if (startOk && endOk && !rangeOk) {
    collector.add('INVALID_DATE', `${path}.endDate`, 'Trip endDate cannot be earlier than startDate.');
  }

  const createdOk = checkRequiredTimestamp(raw.createdAt, `${path}.createdAt`, collector);
  const updatedOk = checkRequiredTimestamp(raw.updatedAt, `${path}.updatedAt`, collector);
  const archivedOk = checkNullableTimestamp(raw.archivedAt, `${path}.archivedAt`, collector);

  if (
    !keysOk ||
    !idOk ||
    !nameOk ||
    !descOk ||
    !codeOk ||
    !expOk ||
    !rangeOk ||
    !createdOk ||
    !updatedOk ||
    !archivedOk
  ) {
    return null;
  }

  return {
    id: raw.id as string,
    name: raw.name as string,
    description: raw.description as string | null,
    currencyCode: raw.currencyCode as string,
    currencyExponent: raw.currencyExponent as CurrencyExponent,
    startDate: raw.startDate as string | null,
    endDate: raw.endDate as string | null,
    createdAt: raw.createdAt as string,
    updatedAt: raw.updatedAt as string,
    archivedAt: raw.archivedAt as string | null,
  };
}

function validateFriend(raw: unknown, path: string, collector: IssueCollector): Friend | null {
  if (!isPlainRecord(raw)) {
    collector.add('SCHEMA_VIOLATION', path, 'Friend record must be a plain object.');
    return null;
  }
  const keysOk = checkExactKeys(
    raw,
    new Set<string>(FRIEND_REQUIRED_KEYS),
    FRIEND_ALLOWED_KEYS,
    path,
    collector,
  );
  const idOk = checkRequiredId(raw.id, `${path}.id`, collector);

  let legacyTripIdOk = true;
  if (Object.prototype.hasOwnProperty.call(raw, 'tripId')) {
    if (raw.tripId !== null && !isNonEmptyString(raw.tripId)) {
      collector.add(
        'SCHEMA_VIOLATION',
        `${path}.tripId`,
        'Optional legacy Friend.tripId must be a non-empty string or null.',
      );
      legacyTripIdOk = false;
    }
  }

  const nameOk =
    isNonEmptyString(raw.displayName) && (raw.displayName as string).length <= MAX_FRIEND_NAME_LENGTH;
  if (!nameOk) {
    collector.add(
      'SCHEMA_VIOLATION',
      `${path}.displayName`,
      `Friend displayName must be a non-empty string of ${MAX_FRIEND_NAME_LENGTH} characters or fewer.`,
    );
  }
  const handleOk = checkNullableString(
    raw.paymentHandle,
    MAX_PAYMENT_HANDLE_LENGTH,
    `${path}.paymentHandle`,
    collector,
  );
  const createdOk = checkRequiredTimestamp(raw.createdAt, `${path}.createdAt`, collector);
  const updatedOk = checkRequiredTimestamp(raw.updatedAt, `${path}.updatedAt`, collector);
  const archivedOk = checkNullableTimestamp(raw.archivedAt, `${path}.archivedAt`, collector);

  if (!keysOk || !idOk || !legacyTripIdOk || !nameOk || !handleOk || !createdOk || !updatedOk || !archivedOk) {
    return null;
  }

  const friend: Friend = Object.prototype.hasOwnProperty.call(raw, 'tripId')
    ? {
        id: raw.id as string,
        tripId: raw.tripId as string | null,
        displayName: raw.displayName as string,
        paymentHandle: raw.paymentHandle as string | null,
        createdAt: raw.createdAt as string,
        updatedAt: raw.updatedAt as string,
        archivedAt: raw.archivedAt as string | null,
      }
    : {
        id: raw.id as string,
        displayName: raw.displayName as string,
        paymentHandle: raw.paymentHandle as string | null,
        createdAt: raw.createdAt as string,
        updatedAt: raw.updatedAt as string,
        archivedAt: raw.archivedAt as string | null,
      };
  return friend;
}

function validateTripFriend(raw: unknown, path: string, collector: IssueCollector): TripFriend | null {
  if (!isPlainRecord(raw)) {
    collector.add('SCHEMA_VIOLATION', path, 'TripFriend record must be a plain object.');
    return null;
  }
  const keysOk = checkExactKeys(raw, TRIP_FRIEND_KEYS, TRIP_FRIEND_KEYS, path, collector);
  const idOk = checkRequiredId(raw.id, `${path}.id`, collector);
  const tripIdOk = checkRequiredId(raw.tripId, `${path}.tripId`, collector);
  const friendIdOk = checkRequiredId(raw.friendId, `${path}.friendId`, collector);
  const createdOk = checkRequiredTimestamp(raw.createdAt, `${path}.createdAt`, collector);
  const updatedOk = checkRequiredTimestamp(raw.updatedAt, `${path}.updatedAt`, collector);
  const archivedOk = checkNullableTimestamp(raw.archivedAt, `${path}.archivedAt`, collector);

  if (!keysOk || !idOk || !tripIdOk || !friendIdOk || !createdOk || !updatedOk || !archivedOk) {
    return null;
  }
  return {
    id: raw.id as string,
    tripId: raw.tripId as string,
    friendId: raw.friendId as string,
    createdAt: raw.createdAt as string,
    updatedAt: raw.updatedAt as string,
    archivedAt: raw.archivedAt as string | null,
  };
}

function validateExpenseV3(raw: unknown, path: string, collector: IssueCollector): Expense | null {
  if (!isPlainRecord(raw)) {
    collector.add('SCHEMA_VIOLATION', path, 'Expense record must be a plain object.');
    return null;
  }
  const keysOk = checkExactKeys(raw, EXPENSE_V3_KEYS, EXPENSE_V3_KEYS, path, collector);
  const idOk = checkRequiredId(raw.id, `${path}.id`, collector);
  const tripIdOk = checkRequiredId(raw.tripId, `${path}.tripId`, collector);
  const payerOk = checkRequiredId(raw.payerFriendId, `${path}.payerFriendId`, collector);

  const descOk =
    isNonEmptyString(raw.description) &&
    (raw.description as string).length <= MAX_EXPENSE_DESCRIPTION_LENGTH;
  if (!descOk) {
    collector.add(
      'SCHEMA_VIOLATION',
      `${path}.description`,
      `Expense description must be a non-empty string of ${MAX_EXPENSE_DESCRIPTION_LENGTH} characters or fewer.`,
    );
  }

  const amountNumOk = checkSafeNumberField(raw.totalAmountMinor, `${path}.totalAmountMinor`, collector);
  const amountOk = amountNumOk && isValidMinorAmount(raw.totalAmountMinor);
  if (amountNumOk && !amountOk) {
    collector.add(
      'INVALID_SPLIT',
      `${path}.totalAmountMinor`,
      'Expense totalAmountMinor must be within the valid positive minor-unit range.',
    );
  }

  const codeOk = isValidCurrencyCode(raw.currencyCode);
  if (!codeOk) {
    collector.add(
      'INVALID_CURRENCY',
      `${path}.currencyCode`,
      'Expense currencyCode must be a 3-letter uppercase ISO 4217 code.',
    );
  }

  const dateOk = isValidLocalDateString(raw.expenseDate);
  if (!dateOk) {
    collector.add('INVALID_DATE', `${path}.expenseDate`, 'Expense expenseDate must be a valid YYYY-MM-DD date.');
  }

  const splitMethodOk =
    typeof raw.splitMethod === 'string' && VALID_SPLIT_METHODS.has(raw.splitMethod);
  if (!splitMethodOk) {
    collector.add(
      'INVALID_SPLIT',
      `${path}.splitMethod`,
      'Expense splitMethod must be "EQUAL" or "CUSTOM".',
    );
  }

  const catOk = raw.categoryId === null || isNonEmptyString(raw.categoryId);
  if (!catOk) {
    collector.add('SCHEMA_VIOLATION', `${path}.categoryId`, 'Expense categoryId must be a non-empty string or null.');
  }

  const notesOk = checkNullableString(raw.notes, MAX_EXPENSE_NOTES_LENGTH, `${path}.notes`, collector);

  const paymentModeOk =
    Object.prototype.hasOwnProperty.call(raw, 'paymentMode') &&
    (raw.paymentMode === null || isValidExpensePaymentMode(raw.paymentMode));
  if (Object.prototype.hasOwnProperty.call(raw, 'paymentMode') && !paymentModeOk) {
    collector.add(
      'SCHEMA_VIOLATION',
      `${path}.paymentMode`,
      'Expense paymentMode must be "CASH", "UPI", "CREDIT_CARD", or null.',
    );
  }

  const createdOk = checkRequiredTimestamp(raw.createdAt, `${path}.createdAt`, collector);
  const updatedOk = checkRequiredTimestamp(raw.updatedAt, `${path}.updatedAt`, collector);
  const deletedOk = checkNullableTimestamp(raw.deletedAt, `${path}.deletedAt`, collector);

  if (
    !keysOk ||
    !idOk ||
    !tripIdOk ||
    !payerOk ||
    !descOk ||
    !amountOk ||
    !codeOk ||
    !dateOk ||
    !splitMethodOk ||
    !catOk ||
    !notesOk ||
    !paymentModeOk ||
    !createdOk ||
    !updatedOk ||
    !deletedOk
  ) {
    return null;
  }

  return {
    id: raw.id as string,
    tripId: raw.tripId as string,
    description: raw.description as string,
    totalAmountMinor: raw.totalAmountMinor as number,
    currencyCode: raw.currencyCode as string,
    payerFriendId: raw.payerFriendId as string,
    expenseDate: raw.expenseDate as string,
    splitMethod: raw.splitMethod as SplitMethod,
    categoryId: raw.categoryId as string | null,
    notes: raw.notes as string | null,
    paymentMode: raw.paymentMode as ExpensePaymentMode | null,
    createdAt: raw.createdAt as string,
    updatedAt: raw.updatedAt as string,
    deletedAt: raw.deletedAt as string | null,
  };
}

function validateExpenseParticipant(
  raw: unknown,
  path: string,
  collector: IssueCollector,
): ExpenseParticipant | null {
  if (!isPlainRecord(raw)) {
    collector.add('SCHEMA_VIOLATION', path, 'ExpenseParticipant record must be a plain object.');
    return null;
  }
  const keysOk = checkExactKeys(
    raw,
    EXPENSE_PARTICIPANT_KEYS,
    EXPENSE_PARTICIPANT_KEYS,
    path,
    collector,
  );
  const idOk = checkRequiredId(raw.id, `${path}.id`, collector);
  const expenseIdOk = checkRequiredId(raw.expenseId, `${path}.expenseId`, collector);
  const friendIdOk = checkRequiredId(raw.friendId, `${path}.friendId`, collector);

  const shareNumOk = checkSafeNumberField(raw.shareAmountMinor, `${path}.shareAmountMinor`, collector);
  const shareOk = shareNumOk && isValidMinorAmount(raw.shareAmountMinor);
  if (shareNumOk && !shareOk) {
    collector.add(
      'INVALID_SPLIT',
      `${path}.shareAmountMinor`,
      'Participant shareAmountMinor must be a strictly positive minor-unit integer within bounds.',
    );
  }

  if (!keysOk || !idOk || !expenseIdOk || !friendIdOk || !shareOk) {
    return null;
  }

  return {
    id: raw.id as string,
    expenseId: raw.expenseId as string,
    friendId: raw.friendId as string,
    shareAmountMinor: raw.shareAmountMinor as number,
  };
}

function validateSettlement(raw: unknown, path: string, collector: IssueCollector): Settlement | null {
  if (!isPlainRecord(raw)) {
    collector.add('SCHEMA_VIOLATION', path, 'Settlement record must be a plain object.');
    return null;
  }
  const keysOk = checkExactKeys(raw, SETTLEMENT_KEYS, SETTLEMENT_KEYS, path, collector);
  const idOk = checkRequiredId(raw.id, `${path}.id`, collector);
  const tripIdOk = checkRequiredId(raw.tripId, `${path}.tripId`, collector);
  const fromOk = checkRequiredId(raw.fromFriendId, `${path}.fromFriendId`, collector);
  const toOk = checkRequiredId(raw.toFriendId, `${path}.toFriendId`, collector);

  const diffOk = !fromOk || !toOk || (raw.fromFriendId as string) !== (raw.toFriendId as string);
  if (!diffOk) {
    collector.add(
      'INVALID_SETTLEMENT',
      `${path}.toFriendId`,
      'Settlement sender and receiver must be different friends.',
    );
  }

  const amountNumOk = checkSafeNumberField(raw.amountMinor, `${path}.amountMinor`, collector);
  const amountOk = amountNumOk && isValidMinorAmount(raw.amountMinor);
  if (amountNumOk && !amountOk) {
    collector.add(
      'INVALID_SETTLEMENT',
      `${path}.amountMinor`,
      'Settlement amountMinor must be within the valid positive minor-unit range.',
    );
  }

  const codeOk = isValidCurrencyCode(raw.currencyCode);
  if (!codeOk) {
    collector.add(
      'INVALID_CURRENCY',
      `${path}.currencyCode`,
      'Settlement currencyCode must be a 3-letter uppercase ISO 4217 code.',
    );
  }

  const dateOk = isValidLocalDateString(raw.settlementDate);
  if (!dateOk) {
    collector.add(
      'INVALID_DATE',
      `${path}.settlementDate`,
      'Settlement settlementDate must be a valid YYYY-MM-DD date.',
    );
  }

  const methodOk =
    raw.paymentMethod === null ||
    (typeof raw.paymentMethod === 'string' && VALID_PAYMENT_METHODS.has(raw.paymentMethod));
  if (!methodOk) {
    collector.add('INVALID_SETTLEMENT', `${path}.paymentMethod`, 'Settlement paymentMethod is invalid.');
  }

  const refOk = checkNullableString(
    raw.reference,
    MAX_SETTLEMENT_REFERENCE_LENGTH,
    `${path}.reference`,
    collector,
  );
  const notesOk = checkNullableString(
    raw.notes,
    MAX_SETTLEMENT_NOTES_LENGTH,
    `${path}.notes`,
    collector,
  );
  const statusOk = raw.status === 'RECORDED';
  if (!statusOk) {
    collector.add('INVALID_SETTLEMENT', `${path}.status`, 'Settlement status must be "RECORDED".');
  }

  const createdOk = checkRequiredTimestamp(raw.createdAt, `${path}.createdAt`, collector);
  const updatedOk = checkRequiredTimestamp(raw.updatedAt, `${path}.updatedAt`, collector);
  const deletedOk = checkNullableTimestamp(raw.deletedAt, `${path}.deletedAt`, collector);

  if (
    !keysOk ||
    !idOk ||
    !tripIdOk ||
    !fromOk ||
    !toOk ||
    !diffOk ||
    !amountOk ||
    !codeOk ||
    !dateOk ||
    !methodOk ||
    !refOk ||
    !notesOk ||
    !statusOk ||
    !createdOk ||
    !updatedOk ||
    !deletedOk
  ) {
    return null;
  }

  return {
    id: raw.id as string,
    tripId: raw.tripId as string,
    fromFriendId: raw.fromFriendId as string,
    toFriendId: raw.toFriendId as string,
    amountMinor: raw.amountMinor as number,
    currencyCode: raw.currencyCode as string,
    settlementDate: raw.settlementDate as string,
    paymentMethod: raw.paymentMethod as PaymentMethod | null,
    reference: raw.reference as string | null,
    notes: raw.notes as string | null,
    status: 'RECORDED',
    createdAt: raw.createdAt as string,
    updatedAt: raw.updatedAt as string,
    deletedAt: raw.deletedAt as string | null,
  };
}

function validateCashPoolContribution(
  raw: unknown,
  path: string,
  collector: IssueCollector,
): CashPoolContribution | null {
  if (!isPlainRecord(raw)) {
    collector.add('INVALID_CASH_POOL', path, 'CashPoolContribution record must be a plain object.');
    return null;
  }
  const keysOk = checkExactKeys(
    raw,
    CASH_POOL_CONTRIBUTION_KEYS,
    CASH_POOL_CONTRIBUTION_KEYS,
    path,
    collector,
  );
  const idOk = checkRequiredId(raw.id, `${path}.id`, collector);
  const tripIdOk = checkRequiredId(raw.tripId, `${path}.tripId`, collector);
  const friendIdOk = checkRequiredId(raw.friendId, `${path}.friendId`, collector);

  const amountNumOk = checkSafeNumberField(raw.amountMinor, `${path}.amountMinor`, collector);
  const amountOk = amountNumOk && isValidMinorAmount(raw.amountMinor);
  if (amountNumOk && !amountOk) {
    collector.add(
      'INVALID_CASH_POOL',
      `${path}.amountMinor`,
      'Cash Pool contribution amountMinor must be within the valid positive minor-unit range.',
    );
  }

  const codeOk = isValidCurrencyCode(raw.currencyCode);
  if (!codeOk) {
    collector.add(
      'INVALID_CURRENCY',
      `${path}.currencyCode`,
      'Cash Pool contribution currencyCode must be a 3-letter uppercase ISO 4217 code.',
    );
  }

  const dateOk = isValidLocalDateString(raw.contributionDate);
  if (!dateOk) {
    collector.add(
      'INVALID_DATE',
      `${path}.contributionDate`,
      'Cash Pool contributionDate must be a valid YYYY-MM-DD date.',
    );
  }

  const paymentMethodOk =
    raw.paymentMethod === null || isValidExpensePaymentMode(raw.paymentMethod);
  if (!paymentMethodOk) {
    collector.add(
      'INVALID_CASH_POOL',
      `${path}.paymentMethod`,
      'Cash Pool paymentMethod must be "CASH", "UPI", "CREDIT_CARD", or null.',
    );
  }

  const notesOk = checkNullableString(raw.notes, MAX_EXPENSE_NOTES_LENGTH, `${path}.notes`, collector);
  const createdOk = checkRequiredTimestamp(raw.createdAt, `${path}.createdAt`, collector);
  const updatedOk = checkRequiredTimestamp(raw.updatedAt, `${path}.updatedAt`, collector);
  const deletedOk = checkNullableTimestamp(raw.deletedAt, `${path}.deletedAt`, collector);

  if (
    !keysOk ||
    !idOk ||
    !tripIdOk ||
    !friendIdOk ||
    !amountOk ||
    !codeOk ||
    !dateOk ||
    !paymentMethodOk ||
    !notesOk ||
    !createdOk ||
    !updatedOk ||
    !deletedOk
  ) {
    return null;
  }

  return {
    id: raw.id as string,
    tripId: raw.tripId as string,
    friendId: raw.friendId as string,
    amountMinor: raw.amountMinor as number,
    currencyCode: raw.currencyCode as string,
    contributionDate: raw.contributionDate as string,
    paymentMethod: raw.paymentMethod as ExpensePaymentMode | null,
    notes: raw.notes as string | null,
    createdAt: raw.createdAt as string,
    updatedAt: raw.updatedAt as string,
    deletedAt: raw.deletedAt as string | null,
  };
}

function validateExpenseFundingAllocation(
  raw: unknown,
  path: string,
  collector: IssueCollector,
): ExpenseFundingAllocation | null {
  if (!isPlainRecord(raw)) {
    collector.add(
      'INVALID_FUNDING_ALLOCATION',
      path,
      'ExpenseFundingAllocation record must be a plain object.',
    );
    return null;
  }
  const keysOk = checkExactKeys(
    raw,
    EXPENSE_FUNDING_ALLOCATION_KEYS,
    EXPENSE_FUNDING_ALLOCATION_KEYS,
    path,
    collector,
  );
  const idOk = checkRequiredId(raw.id, `${path}.id`, collector);
  const expenseIdOk = checkRequiredId(raw.expenseId, `${path}.expenseId`, collector);
  const tripIdOk = checkRequiredId(raw.tripId, `${path}.tripId`, collector);

  const sourceTypeOk = isValidFundingSourceType(raw.sourceType);
  if (!sourceTypeOk) {
    collector.add(
      'INVALID_FUNDING_ALLOCATION',
      `${path}.sourceType`,
      'Funding allocation sourceType must be "FRIEND_POOL" or "PERSONAL".',
    );
  }

  let contributorOk = true;
  if (sourceTypeOk && raw.sourceType === 'FRIEND_POOL') {
    if (!isNonEmptyString(raw.contributorFriendId)) {
      collector.add(
        'INVALID_FUNDING_ALLOCATION',
        `${path}.contributorFriendId`,
        'FRIEND_POOL funding allocation requires a non-empty contributorFriendId.',
      );
      contributorOk = false;
    }
  } else if (raw.contributorFriendId !== null && !isNonEmptyString(raw.contributorFriendId)) {
    collector.add(
      'INVALID_FUNDING_ALLOCATION',
      `${path}.contributorFriendId`,
      'Funding allocation contributorFriendId must be a non-empty string or null.',
    );
    contributorOk = false;
  }

  const amountNumOk = checkSafeNumberField(raw.amountMinor, `${path}.amountMinor`, collector);
  const amountOk = amountNumOk && isValidMinorAmount(raw.amountMinor);
  if (amountNumOk && !amountOk) {
    collector.add(
      'INVALID_FUNDING_ALLOCATION',
      `${path}.amountMinor`,
      'Funding allocation amountMinor must be within the valid positive minor-unit range.',
    );
  }

  const paymentModeOk = raw.paymentMode === null || isValidExpensePaymentMode(raw.paymentMode);
  if (!paymentModeOk) {
    collector.add(
      'INVALID_FUNDING_ALLOCATION',
      `${path}.paymentMode`,
      'Funding allocation paymentMode must be "CASH", "UPI", "CREDIT_CARD", or null.',
    );
  }

  const createdOk = checkRequiredTimestamp(raw.createdAt, `${path}.createdAt`, collector);
  const updatedOk = checkRequiredTimestamp(raw.updatedAt, `${path}.updatedAt`, collector);

  if (
    !keysOk ||
    !idOk ||
    !expenseIdOk ||
    !tripIdOk ||
    !sourceTypeOk ||
    !contributorOk ||
    !amountOk ||
    !paymentModeOk ||
    !createdOk ||
    !updatedOk
  ) {
    return null;
  }

  return {
    id: raw.id as string,
    expenseId: raw.expenseId as string,
    tripId: raw.tripId as string,
    sourceType: raw.sourceType as FundingSourceType,
    contributorFriendId: raw.contributorFriendId as string | null,
    amountMinor: raw.amountMinor as number,
    paymentMode: raw.paymentMode as ExpensePaymentMode | null,
    createdAt: raw.createdAt as string,
    updatedAt: raw.updatedAt as string,
  };
}

function checkUniqueIds<T extends { readonly id: string }>(
  records: readonly T[],
  store: BackupV3StoreName,
  collector: IssueCollector,
): Set<string> {
  const seen = new Set<string>();
  for (let i = 0; i < records.length; i += 1) {
    const id = records[i]!.id;
    if (seen.has(id)) {
      collector.add('DUPLICATE_ID', `$.data.${store}[${i}].id`, `Duplicate ID "${id}" in ${store}.`);
    } else {
      seen.add(id);
    }
  }
  return seen;
}

/**
 * Pure deterministic normalization of an already-verified legacy Backup Format v2 envelope
 * into an unsigned Backup Format v3 envelope.
 *
 * SECURITY: Callers MUST verify the original v2 SHA-256 checksum BEFORE calling this helper.
 */
export function normalizeV2EnvelopeToV3(v2Envelope: BackupEnvelopeV2): BackupV3UnsignedEnvelope {
  const expenses: readonly Expense[] = v2Envelope.data.expenses.map((expense) => ({
    ...expense,
    paymentMode: null,
  }));

  const data: BackupV3StoreData = {
    categories: v2Envelope.data.categories,
    trips: v2Envelope.data.trips,
    friends: v2Envelope.data.friends,
    tripFriends: v2Envelope.data.tripFriends,
    expenses,
    expenseParticipants: v2Envelope.data.expenseParticipants,
    settlements: v2Envelope.data.settlements,
    cashPoolContributions: [],
    expenseFundingAllocations: [],
  };

  const recordCounts: BackupV3RecordCounts = {
    categories: v2Envelope.recordCounts.categories,
    trips: v2Envelope.recordCounts.trips,
    friends: v2Envelope.recordCounts.friends,
    tripFriends: v2Envelope.recordCounts.tripFriends,
    expenses: v2Envelope.recordCounts.expenses,
    expenseParticipants: v2Envelope.recordCounts.expenseParticipants,
    settlements: v2Envelope.recordCounts.settlements,
    cashPoolContributions: 0,
    expenseFundingAllocations: 0,
  };

  return {
    formatId: BACKUP_FORMAT_ID,
    backupSchemaVersion: BACKUP_V3_SCHEMA_VERSION,
    appVersion: v2Envelope.appVersion,
    exportedAt: v2Envelope.exportedAt,
    sourcePlatform: v2Envelope.sourcePlatform,
    recordCounts,
    data,
  };
}

/**
 * Validates an already-parsed unknown JSON value against Backup Format v3 rules,
 * strict `additionalProperties: false`, OD-05 limits, referential integrity,
 * expense split correctness, M4 `calculateTripBalances` zero-sum invariants,
 * and Stage 3 Cash Pool invariants (D2 soft-delete, D3 Option B uniqueness,
 * payment-mode non-contradiction, exact allocation sums, and non-negative derived pool balances).
 *
 * NOTE: SHA-256 digest verification is async (Web Crypto) and runs in `backupImporter.ts`.
 */
export function validateBackupV3Object(parsed: unknown): BackupV3ValidationResult {
  const collector = new IssueCollector();

  if (!isPlainRecord(parsed)) {
    collector.add('SCHEMA_VIOLATION', '$', 'Backup root must be a plain JSON object.');
    return { ok: false, issues: collector.issues };
  }

  // Explicitly detect and reject legacy v1 backups before general key checking.
  const hasLegacySchemaVersion = Object.prototype.hasOwnProperty.call(parsed, 'schemaVersion');
  const hasBackupSchemaVersion = Object.prototype.hasOwnProperty.call(parsed, 'backupSchemaVersion');
  if (hasLegacySchemaVersion && parsed.schemaVersion === 1 && !hasBackupSchemaVersion) {
    collector.add(
      'LEGACY_V1_UNSUPPORTED',
      '$.schemaVersion',
      'Legacy backup format v1 (6-store schema) is not supported. Export a new v3 backup from the app.',
    );
    return { ok: false, issues: collector.issues };
  }

  if (parsed.formatId !== BACKUP_FORMAT_ID) {
    collector.add(
      'INVALID_FORMAT_ID',
      '$.formatId',
      `Invalid formatId. Expected "${BACKUP_FORMAT_ID}".`,
    );
    return { ok: false, issues: collector.issues };
  }

  if (hasBackupSchemaVersion && parsed.backupSchemaVersion !== BACKUP_V3_SCHEMA_VERSION) {
    collector.add(
      parsed.backupSchemaVersion === 1 ? 'LEGACY_V1_UNSUPPORTED' : 'UNSUPPORTED_VERSION',
      '$.backupSchemaVersion',
      `Unsupported backupSchemaVersion "${String(parsed.backupSchemaVersion)}". Expected version ${BACKUP_V3_SCHEMA_VERSION}.`,
    );
    return { ok: false, issues: collector.issues };
  }

  checkExactKeys(parsed, TOP_LEVEL_KEYS, TOP_LEVEL_KEYS, '$', collector);

  const appVersionOk = isNonEmptyString(parsed.appVersion);
  if (!appVersionOk) {
    collector.add('SCHEMA_VIOLATION', '$.appVersion', 'appVersion must be a non-empty string.');
  }

  const exportedAtOk = checkRequiredTimestamp(parsed.exportedAt, '$.exportedAt', collector);

  const platformOk =
    typeof parsed.sourcePlatform === 'string' && VALID_SOURCE_PLATFORMS.has(parsed.sourcePlatform);
  if (!platformOk) {
    collector.add(
      'SCHEMA_VIOLATION',
      '$.sourcePlatform',
      'sourcePlatform must be "WEB", "ANDROID", or "UNKNOWN".',
    );
  }

  // Validate integrity metadata shape
  let integrity: BackupIntegrity | null = null;
  if (!isPlainRecord(parsed.integrity)) {
    collector.add('INVALID_CHECKSUM', '$.integrity', 'Missing or malformed integrity metadata.');
  } else {
    const intKeysOk = checkExactKeys(
      parsed.integrity,
      INTEGRITY_KEYS,
      INTEGRITY_KEYS,
      '$.integrity',
      collector,
    );
    const algOk = parsed.integrity.algorithm === BACKUP_INTEGRITY_ALGORITHM;
    if (!algOk) {
      collector.add(
        'INVALID_CHECKSUM',
        '$.integrity.algorithm',
        `Integrity algorithm must be "${BACKUP_INTEGRITY_ALGORITHM}".`,
      );
    }
    const canonOk = parsed.integrity.canonicalization === BACKUP_CANONICALIZATION_ID;
    if (!canonOk) {
      collector.add(
        'INVALID_CHECKSUM',
        '$.integrity.canonicalization',
        `Integrity canonicalization must be "${BACKUP_CANONICALIZATION_ID}".`,
      );
    }
    const hashOk =
      typeof parsed.integrity.sha256 === 'string' &&
      SHA256_LOWER_HEX_REGEX.test(parsed.integrity.sha256);
    if (!hashOk) {
      collector.add(
        'INVALID_CHECKSUM',
        '$.integrity.sha256',
        'Integrity sha256 must be a 64-character lowercase hexadecimal digest.',
      );
    }
    if (intKeysOk && algOk && canonOk && hashOk) {
      integrity = {
        algorithm: BACKUP_INTEGRITY_ALGORITHM,
        canonicalization: BACKUP_CANONICALIZATION_ID,
        sha256: parsed.integrity.sha256 as string,
      };
    }
  }

  // Validate recordCounts shape & OD-05 caps before walking potentially huge arrays
  const declaredCounts: Partial<Record<BackupV3StoreName, number>> = {};
  if (!isPlainRecord(parsed.recordCounts)) {
    collector.add('SCHEMA_VIOLATION', '$.recordCounts', 'recordCounts must be a plain object.');
  } else {
    checkExactKeys(parsed.recordCounts, STORE_KEYS, STORE_KEYS, '$.recordCounts', collector);
    let declaredTotal = 0;
    for (const store of BACKUP_V3_STORE_NAMES) {
      const value = parsed.recordCounts[store];
      if (!isNonNegativeSafeInteger(value)) {
        if (typeof value === 'number' && !Number.isSafeInteger(value)) {
          collector.add('UNSAFE_INTEGER', `$.recordCounts.${store}`, 'Record count must be a safe integer.');
        } else {
          collector.add(
            'SCHEMA_VIOLATION',
            `$.recordCounts.${store}`,
            'Record count must be a non-negative integer.',
          );
        }
        continue;
      }
      declaredCounts[store] = value;
      if (value > MAX_BACKUP_STORE_RECORDS) {
        collector.add(
          'STORE_LIMIT_EXCEEDED',
          `$.recordCounts.${store}`,
          `Store "${store}" exceeds maximum limit of ${MAX_BACKUP_STORE_RECORDS.toLocaleString()} records.`,
        );
      }
      declaredTotal += value;
    }
    if (declaredTotal > MAX_BACKUP_TOTAL_RECORDS) {
      collector.add(
        'TOTAL_LIMIT_EXCEEDED',
        '$.recordCounts',
        `Backup exceeds maximum total limit of ${MAX_BACKUP_TOTAL_RECORDS.toLocaleString()} records.`,
      );
    }
  }

  // Validate data container shape & actual array lengths
  if (!isPlainRecord(parsed.data)) {
    collector.add('SCHEMA_VIOLATION', '$.data', 'data must be a plain object containing all 9 stores.');
    return { ok: false, issues: collector.issues };
  }
  checkExactKeys(parsed.data, STORE_KEYS, STORE_KEYS, '$.data', collector);

  let actualTotal = 0;
  let limitsExceeded = false;
  for (const store of BACKUP_V3_STORE_NAMES) {
    const arr = parsed.data[store];
    if (!Array.isArray(arr)) {
      collector.add('SCHEMA_VIOLATION', `$.data.${store}`, `Store "${store}" must be an array.`);
      continue;
    }
    if (arr.length > MAX_BACKUP_STORE_RECORDS) {
      collector.add(
        'STORE_LIMIT_EXCEEDED',
        `$.data.${store}`,
        `Store "${store}" contains ${arr.length.toLocaleString()} records, exceeding the ${MAX_BACKUP_STORE_RECORDS.toLocaleString()} limit.`,
      );
      limitsExceeded = true;
    }
    const declared = declaredCounts[store];
    if (declared !== undefined && declared !== arr.length) {
      collector.add(
        'RECORD_COUNT_MISMATCH',
        `$.recordCounts.${store}`,
        `Declared count (${declared}) does not match actual record count (${arr.length}) for "${store}".`,
      );
    }
    actualTotal += arr.length;
  }

  if (actualTotal > MAX_BACKUP_TOTAL_RECORDS) {
    collector.add(
      'TOTAL_LIMIT_EXCEEDED',
      '$.data',
      `Backup contains ${actualTotal.toLocaleString()} total records, exceeding the ${MAX_BACKUP_TOTAL_RECORDS.toLocaleString()} limit.`,
    );
    limitsExceeded = true;
  }

  if (limitsExceeded || (collector.hasErrors && !integrity)) {
    return { ok: false, issues: collector.issues };
  }

  // Validate every record across all 9 stores
  const categories: Category[] = [];
  const trips: Trip[] = [];
  const friends: Friend[] = [];
  const tripFriends: TripFriend[] = [];
  const expenses: Expense[] = [];
  const expenseParticipants: ExpenseParticipant[] = [];
  const settlements: Settlement[] = [];
  const cashPoolContributions: CashPoolContribution[] = [];
  const expenseFundingAllocations: ExpenseFundingAllocation[] = [];

  const rawCategories = Array.isArray(parsed.data.categories) ? parsed.data.categories : [];
  for (let i = 0; i < rawCategories.length; i += 1) {
    const rec = validateCategory(rawCategories[i], `$.data.categories[${i}]`, collector);
    if (rec) categories.push(rec);
  }
  const rawTrips = Array.isArray(parsed.data.trips) ? parsed.data.trips : [];
  for (let i = 0; i < rawTrips.length; i += 1) {
    const rec = validateTrip(rawTrips[i], `$.data.trips[${i}]`, collector);
    if (rec) trips.push(rec);
  }
  const rawFriends = Array.isArray(parsed.data.friends) ? parsed.data.friends : [];
  for (let i = 0; i < rawFriends.length; i += 1) {
    const rec = validateFriend(rawFriends[i], `$.data.friends[${i}]`, collector);
    if (rec) friends.push(rec);
  }
  const rawTripFriends = Array.isArray(parsed.data.tripFriends) ? parsed.data.tripFriends : [];
  for (let i = 0; i < rawTripFriends.length; i += 1) {
    const rec = validateTripFriend(rawTripFriends[i], `$.data.tripFriends[${i}]`, collector);
    if (rec) tripFriends.push(rec);
  }
  const rawExpenses = Array.isArray(parsed.data.expenses) ? parsed.data.expenses : [];
  for (let i = 0; i < rawExpenses.length; i += 1) {
    const rec = validateExpenseV3(rawExpenses[i], `$.data.expenses[${i}]`, collector);
    if (rec) expenses.push(rec);
  }
  const rawParticipants = Array.isArray(parsed.data.expenseParticipants)
    ? parsed.data.expenseParticipants
    : [];
  for (let i = 0; i < rawParticipants.length; i += 1) {
    const rec = validateExpenseParticipant(
      rawParticipants[i],
      `$.data.expenseParticipants[${i}]`,
      collector,
    );
    if (rec) expenseParticipants.push(rec);
  }
  const rawSettlements = Array.isArray(parsed.data.settlements) ? parsed.data.settlements : [];
  for (let i = 0; i < rawSettlements.length; i += 1) {
    const rec = validateSettlement(rawSettlements[i], `$.data.settlements[${i}]`, collector);
    if (rec) settlements.push(rec);
  }
  const rawContributions = Array.isArray(parsed.data.cashPoolContributions)
    ? parsed.data.cashPoolContributions
    : [];
  for (let i = 0; i < rawContributions.length; i += 1) {
    const rec = validateCashPoolContribution(
      rawContributions[i],
      `$.data.cashPoolContributions[${i}]`,
      collector,
    );
    if (rec) cashPoolContributions.push(rec);
  }
  const rawAllocations = Array.isArray(parsed.data.expenseFundingAllocations)
    ? parsed.data.expenseFundingAllocations
    : [];
  for (let i = 0; i < rawAllocations.length; i += 1) {
    const rec = validateExpenseFundingAllocation(
      rawAllocations[i],
      `$.data.expenseFundingAllocations[${i}]`,
      collector,
    );
    if (rec) expenseFundingAllocations.push(rec);
  }

  if (collector.hasErrors) {
    return { ok: false, issues: collector.issues };
  }

  // Unique IDs across all 9 stores
  const categoryIds = checkUniqueIds(categories, 'categories', collector);
  const tripIds = checkUniqueIds(trips, 'trips', collector);
  const friendIds = checkUniqueIds(friends, 'friends', collector);
  checkUniqueIds(tripFriends, 'tripFriends', collector);
  const expenseIds = checkUniqueIds(expenses, 'expenses', collector);
  checkUniqueIds(expenseParticipants, 'expenseParticipants', collector);
  checkUniqueIds(settlements, 'settlements', collector);
  checkUniqueIds(cashPoolContributions, 'cashPoolContributions', collector);
  checkUniqueIds(expenseFundingAllocations, 'expenseFundingAllocations', collector);

  // Composite uniqueness checks
  const tripFriendPairs = new Set<string>();
  for (let i = 0; i < tripFriends.length; i += 1) {
    const tf = tripFriends[i]!;
    const key = `${JSON.stringify(tf.tripId)}:${JSON.stringify(tf.friendId)}`;
    if (tripFriendPairs.has(key)) {
      collector.add(
        'DUPLICATE_COMPOSITE_KEY',
        `$.data.tripFriends[${i}]`,
        `Duplicate (tripId, friendId) membership for trip "${tf.tripId}" and friend "${tf.friendId}".`,
      );
    } else {
      tripFriendPairs.add(key);
    }
  }

  const expenseParticipantPairs = new Set<string>();
  for (let i = 0; i < expenseParticipants.length; i += 1) {
    const ep = expenseParticipants[i]!;
    const key = `${JSON.stringify(ep.expenseId)}:${JSON.stringify(ep.friendId)}`;
    if (expenseParticipantPairs.has(key)) {
      collector.add(
        'DUPLICATE_COMPOSITE_KEY',
        `$.data.expenseParticipants[${i}]`,
        `Duplicate (expenseId, friendId) participant for expense "${ep.expenseId}" and friend "${ep.friendId}".`,
      );
    } else {
      expenseParticipantPairs.add(key);
    }
  }

  // D3 Option B uniqueness on FRIEND_POOL allocations:
  // Allow same contributor on same expense with distinct paymentMode values (null treated distinctly);
  // reject exact (expenseId, contributorFriendId, paymentMode) duplicates.
  const friendPoolAllocationKeys = new Set<string>();
  for (let i = 0; i < expenseFundingAllocations.length; i += 1) {
    const allocation = expenseFundingAllocations[i]!;
    if (allocation.sourceType !== 'FRIEND_POOL' || allocation.contributorFriendId === null) {
      continue;
    }
    const dedupeKey = buildFriendPoolAllocationKey(
      allocation.expenseId,
      allocation.contributorFriendId,
      allocation.paymentMode,
    );
    if (friendPoolAllocationKeys.has(dedupeKey)) {
      const modeLabel = allocation.paymentMode ?? 'Unspecified';
      collector.add(
        'DUPLICATE_COMPOSITE_KEY',
        `$.data.expenseFundingAllocations[${i}]`,
        `Duplicate FRIEND_POOL allocation for expense "${allocation.expenseId}", contributor "${allocation.contributorFriendId}", paymentMode "${modeLabel}".`,
      );
    } else {
      friendPoolAllocationKeys.add(dedupeKey);
    }
  }

  // Build maps for referential & financial checks
  const tripById = new Map<EntityId, Trip>(trips.map((trip) => [trip.id, trip]));
  const expenseById = new Map<EntityId, Expense>(expenses.map((expense) => [expense.id, expense]));

  // Referential integrity (archived friends are explicitly permitted for historical records)
  for (let i = 0; i < friends.length; i += 1) {
    const friend = friends[i]!;
    if (typeof friend.tripId === 'string' && !tripIds.has(friend.tripId)) {
      collector.add(
        'BROKEN_REFERENCE',
        `$.data.friends[${i}].tripId`,
        `Legacy Friend.tripId "${friend.tripId}" does not reference an existing trip.`,
      );
    }
  }

  for (let i = 0; i < tripFriends.length; i += 1) {
    const tf = tripFriends[i]!;
    if (!tripIds.has(tf.tripId)) {
      collector.add(
        'BROKEN_REFERENCE',
        `$.data.tripFriends[${i}].tripId`,
        `TripFriend references missing trip "${tf.tripId}".`,
      );
    }
    if (!friendIds.has(tf.friendId)) {
      collector.add(
        'BROKEN_REFERENCE',
        `$.data.tripFriends[${i}].friendId`,
        `TripFriend references missing friend "${tf.friendId}".`,
      );
    }
  }

  for (let i = 0; i < expenses.length; i += 1) {
    const expense = expenses[i]!;
    const trip = tripById.get(expense.tripId);
    if (!trip) {
      collector.add(
        'BROKEN_REFERENCE',
        `$.data.expenses[${i}].tripId`,
        `Expense references missing trip "${expense.tripId}".`,
      );
    } else if (expense.currencyCode !== trip.currencyCode) {
      collector.add(
        'INVALID_CURRENCY',
        `$.data.expenses[${i}].currencyCode`,
        `Expense currency "${expense.currencyCode}" does not match trip currency "${trip.currencyCode}".`,
      );
    }
    if (!friendIds.has(expense.payerFriendId)) {
      collector.add(
        'BROKEN_REFERENCE',
        `$.data.expenses[${i}].payerFriendId`,
        `Expense references missing payer friend "${expense.payerFriendId}".`,
      );
    }
    if (expense.categoryId !== null && !categoryIds.has(expense.categoryId)) {
      collector.add(
        'BROKEN_REFERENCE',
        `$.data.expenses[${i}].categoryId`,
        `Expense references missing category "${expense.categoryId}".`,
      );
    }
  }

  const participantsByExpenseId = new Map<EntityId, ExpenseParticipant[]>();
  for (let i = 0; i < expenseParticipants.length; i += 1) {
    const ep = expenseParticipants[i]!;
    if (!expenseIds.has(ep.expenseId)) {
      collector.add(
        'BROKEN_REFERENCE',
        `$.data.expenseParticipants[${i}].expenseId`,
        `Participant references missing expense "${ep.expenseId}".`,
      );
    }
    if (!friendIds.has(ep.friendId)) {
      collector.add(
        'BROKEN_REFERENCE',
        `$.data.expenseParticipants[${i}].friendId`,
        `Participant references missing friend "${ep.friendId}".`,
      );
    }
    const list = participantsByExpenseId.get(ep.expenseId) ?? [];
    list.push(ep);
    participantsByExpenseId.set(ep.expenseId, list);
  }

  for (let i = 0; i < settlements.length; i += 1) {
    const settlement = settlements[i]!;
    const trip = tripById.get(settlement.tripId);
    if (!trip) {
      collector.add(
        'BROKEN_REFERENCE',
        `$.data.settlements[${i}].tripId`,
        `Settlement references missing trip "${settlement.tripId}".`,
      );
    } else if (settlement.currencyCode !== trip.currencyCode) {
      collector.add(
        'INVALID_CURRENCY',
        `$.data.settlements[${i}].currencyCode`,
        `Settlement currency "${settlement.currencyCode}" does not match trip currency "${trip.currencyCode}".`,
      );
    }
    if (!friendIds.has(settlement.fromFriendId)) {
      collector.add(
        'BROKEN_REFERENCE',
        `$.data.settlements[${i}].fromFriendId`,
        `Settlement references missing sender friend "${settlement.fromFriendId}".`,
      );
    }
    if (!friendIds.has(settlement.toFriendId)) {
      collector.add(
        'BROKEN_REFERENCE',
        `$.data.settlements[${i}].toFriendId`,
        `Settlement references missing receiver friend "${settlement.toFriendId}".`,
      );
    }
  }

  // Cash Pool contributions referential & currency integrity
  for (let i = 0; i < cashPoolContributions.length; i += 1) {
    const contribution = cashPoolContributions[i]!;
    const trip = tripById.get(contribution.tripId);
    if (!trip) {
      collector.add(
        'BROKEN_REFERENCE',
        `$.data.cashPoolContributions[${i}].tripId`,
        `Cash Pool contribution references missing trip "${contribution.tripId}".`,
      );
    } else if (contribution.currencyCode !== trip.currencyCode) {
      collector.add(
        'INVALID_CURRENCY',
        `$.data.cashPoolContributions[${i}].currencyCode`,
        `Cash Pool contribution currency "${contribution.currencyCode}" does not match trip currency "${trip.currencyCode}".`,
      );
    }
    if (!friendIds.has(contribution.friendId)) {
      collector.add(
        'BROKEN_REFERENCE',
        `$.data.cashPoolContributions[${i}].friendId`,
        `Cash Pool contribution references missing friend "${contribution.friendId}".`,
      );
    }
  }

  // Funding allocations referential & denormalized tripId consistency
  const allocationsByExpenseId = new Map<EntityId, ExpenseFundingAllocation[]>();
  for (let i = 0; i < expenseFundingAllocations.length; i += 1) {
    const allocation = expenseFundingAllocations[i]!;
    const expense = expenseById.get(allocation.expenseId);
    if (!expense) {
      collector.add(
        'BROKEN_REFERENCE',
        `$.data.expenseFundingAllocations[${i}].expenseId`,
        `Funding allocation references missing expense "${allocation.expenseId}".`,
      );
    }
    if (!tripIds.has(allocation.tripId)) {
      collector.add(
        'BROKEN_REFERENCE',
        `$.data.expenseFundingAllocations[${i}].tripId`,
        `Funding allocation references missing trip "${allocation.tripId}".`,
      );
    }
    if (expense && allocation.tripId !== expense.tripId) {
      collector.add(
        'INVALID_FUNDING_ALLOCATION',
        `$.data.expenseFundingAllocations[${i}].tripId`,
        `Funding allocation tripId "${allocation.tripId}" does not match expense tripId "${expense.tripId}".`,
      );
    }
    if (allocation.contributorFriendId !== null && !friendIds.has(allocation.contributorFriendId)) {
      collector.add(
        'BROKEN_REFERENCE',
        `$.data.expenseFundingAllocations[${i}].contributorFriendId`,
        `Funding allocation references missing contributor friend "${allocation.contributorFriendId}".`,
      );
    }
    const list = allocationsByExpenseId.get(allocation.expenseId) ?? [];
    list.push(allocation);
    allocationsByExpenseId.set(allocation.expenseId, list);
  }

  if (collector.hasErrors) {
    return { ok: false, issues: collector.issues };
  }

  // Expense split validation reusing M3 pure domain functions verbatim.
  for (let i = 0; i < expenses.length; i += 1) {
    const expense = expenses[i]!;
    const epList = participantsByExpenseId.get(expense.id) ?? [];
    if (epList.length === 0) {
      collector.add(
        'INVALID_SPLIT',
        `$.data.expenses[${i}]`,
        `Expense "${expense.id}" must have at least one participant share.`,
      );
      continue;
    }

    if (expense.splitMethod === 'EQUAL') {
      try {
        const equalResult = computeEqualSplitShares(
          expense.totalAmountMinor,
          epList.map((p) => p.friendId),
        );
        if (!equalResult.ok) {
          const firstMsg = Object.values(equalResult.errors)[0] ?? 'Invalid equal-split shares.';
          collector.add(
            'INVALID_SPLIT',
            `$.data.expenses[${i}]`,
            `Equal-split validation failed for expense "${expense.id}": ${firstMsg}`,
          );
          continue;
        }
        const expectedByFriend = new Map<EntityId, number>(
          equalResult.value.map((share) => [share.friendId, share.shareAmountMinor]),
        );
        for (const ep of epList) {
          const expectedAmount = expectedByFriend.get(ep.friendId);
          if (expectedAmount !== ep.shareAmountMinor) {
            collector.add(
              'INVALID_SPLIT',
              `$.data.expenses[${i}]`,
              `Equal-split share mismatch for expense "${expense.id}", friend "${ep.friendId}": expected ${String(expectedAmount)}, got ${ep.shareAmountMinor}.`,
            );
          }
        }
      } catch (error) {
        collector.add(
          'INVALID_SPLIT',
          `$.data.expenses[${i}]`,
          error instanceof Error ? error.message : 'Invalid equal-split shares.',
        );
      }
    } else {
      const trip = tripById.get(expense.tripId);
      if (!trip) {
        collector.add(
          'BROKEN_REFERENCE',
          `$.data.expenses[${i}].tripId`,
          `Expense references missing trip "${expense.tripId}".`,
        );
        continue;
      }
      const customResult = validateCustomSplitShares(
        expense.totalAmountMinor,
        epList.map((p) => ({
          friendId: p.friendId,
          shareAmountMinor: p.shareAmountMinor,
        })),
        trip.currencyCode,
        trip.currencyExponent,
      );
      if (!customResult.ok) {
        const firstMsg = Object.values(customResult.errors)[0] ?? 'Invalid custom-split shares.';
        collector.add(
          'INVALID_SPLIT',
          `$.data.expenses[${i}]`,
          `Custom-split validation failed for expense "${expense.id}": ${firstMsg}`,
        );
      }
    }

    // Funding allocation rules for active AND soft-deleted expenses:
    // 1. Payment-mode non-contradiction: allocations exist => expense.paymentMode MUST be null.
    // 2. Exact sum invariant: sum(allocation.amountMinor) === expense.totalAmountMinor.
    const allocList = allocationsByExpenseId.get(expense.id) ?? [];
    if (allocList.length > 0) {
      if (expense.paymentMode !== null) {
        collector.add(
          'INVALID_FUNDING_ALLOCATION',
          `$.data.expenses[${i}].paymentMode`,
          `Expense "${expense.id}" has funding allocations and must set expense-level paymentMode to null.`,
        );
      }
      try {
        let sumMinor = 0;
        for (const alloc of allocList) {
          sumMinor = assertSafeIntegerResult(
            sumMinor + alloc.amountMinor,
            'validateBackupV3Object.allocationSum',
          );
        }
        if (sumMinor !== expense.totalAmountMinor) {
          collector.add(
            'INVALID_FUNDING_ALLOCATION',
            `$.data.expenses[${i}]`,
            `Funding allocations total (${sumMinor}) for expense "${expense.id}" must equal expense totalAmountMinor (${expense.totalAmountMinor}).`,
          );
        }
      } catch (error) {
        collector.add(
          error instanceof RangeError ? 'UNSAFE_INTEGER' : 'INVALID_FUNDING_ALLOCATION',
          `$.data.expenses[${i}]`,
          error instanceof Error ? error.message : 'Funding allocation sum overflow.',
        );
      }
    }
  }

  if (collector.hasErrors) {
    return { ok: false, issues: collector.issues };
  }

  // Per-trip balance & Cash Pool invariant checks reusing M4 calculateTripBalances & Stage 3 calculateTripCashPoolSummary.
  const friendById = new Map<EntityId, Friend>(friends.map((friend) => [friend.id, friend]));
  const expensesByTrip = new Map<EntityId, Expense[]>();
  for (const expense of expenses) {
    const list = expensesByTrip.get(expense.tripId) ?? [];
    list.push(expense);
    expensesByTrip.set(expense.tripId, list);
  }
  const settlementsByTrip = new Map<EntityId, Settlement[]>();
  for (const settlement of settlements) {
    const list = settlementsByTrip.get(settlement.tripId) ?? [];
    list.push(settlement);
    settlementsByTrip.set(settlement.tripId, list);
  }
  const contributionsByTrip = new Map<EntityId, CashPoolContribution[]>();
  for (const contribution of cashPoolContributions) {
    const list = contributionsByTrip.get(contribution.tripId) ?? [];
    list.push(contribution);
    contributionsByTrip.set(contribution.tripId, list);
  }
  const allocationsByTrip = new Map<EntityId, ExpenseFundingAllocation[]>();
  for (const allocation of expenseFundingAllocations) {
    const list = allocationsByTrip.get(allocation.tripId) ?? [];
    list.push(allocation);
    allocationsByTrip.set(allocation.tripId, list);
  }
  const tripFriendIdsByTrip = new Map<EntityId, Set<EntityId>>();
  for (const tf of tripFriends) {
    const set = tripFriendIdsByTrip.get(tf.tripId) ?? new Set<EntityId>();
    set.add(tf.friendId);
    tripFriendIdsByTrip.set(tf.tripId, set);
  }

  for (let i = 0; i < trips.length; i += 1) {
    const trip = trips[i]!;
    const tripExpenses = expensesByTrip.get(trip.id) ?? [];
    const tripSettlements = settlementsByTrip.get(trip.id) ?? [];
    const tripContributions = contributionsByTrip.get(trip.id) ?? [];
    const tripAllocations = allocationsByTrip.get(trip.id) ?? [];
    const tripParticipants: ExpenseParticipant[] = [];
    const relevantFriendIds = new Set<EntityId>(tripFriendIdsByTrip.get(trip.id) ?? []);

    for (const expense of tripExpenses) {
      relevantFriendIds.add(expense.payerFriendId);
      const eps = participantsByExpenseId.get(expense.id) ?? [];
      for (const ep of eps) {
        tripParticipants.push(ep);
        relevantFriendIds.add(ep.friendId);
      }
    }
    for (const settlement of tripSettlements) {
      relevantFriendIds.add(settlement.fromFriendId);
      relevantFriendIds.add(settlement.toFriendId);
    }

    const tripFriendRecords: Friend[] = [];
    for (const fid of relevantFriendIds) {
      const friend = friendById.get(fid);
      if (friend) tripFriendRecords.push(friend);
    }

    try {
      const summary = calculateTripBalances({
        trip,
        friends: tripFriendRecords,
        expenses: tripExpenses,
        expenseParticipants: tripParticipants,
        settlements: tripSettlements,
      });
      if (!summary.invariants.allPassed || summary.netBalanceSumMinor !== 0 || summary.issues.length > 0) {
        collector.add(
          'FINANCIAL_INVARIANT_FAILED',
          `$.data.trips[${i}]`,
          `Financial invariants failed for trip "${trip.id}": ${summary.issues.join('; ') || `netBalanceSumMinor=${summary.netBalanceSumMinor}`}`,
        );
      }
    } catch (error) {
      collector.add(
        error instanceof RangeError ? 'UNSAFE_INTEGER' : 'FINANCIAL_INVARIANT_FAILED',
        `$.data.trips[${i}]`,
        error instanceof Error ? error.message : 'Balance calculation failed.',
      );
    }

    // Derived Cash Pool balance invariant: every friend's availableMinor must be >= 0.
    // Soft-deleted expenses & soft-deleted contributions are excluded automatically by calculateTripCashPoolSummary (Q3 Option A).
    try {
      const poolSummary = calculateTripCashPoolSummary({
        trip,
        contributions: tripContributions,
        expenses: tripExpenses,
        allocations: tripAllocations,
      });
      for (const row of poolSummary.rows) {
        if (row.availableMinor < 0) {
          collector.add(
            'NEGATIVE_POOL_BALANCE',
            `$.data.trips[${i}]`,
            `Derived Cash Pool balance is negative for trip "${trip.id}", friend "${row.friendId}" (contributed: ${row.totalContributedMinor}, allocated: ${row.totalAllocatedMinor}, available: ${row.availableMinor}).`,
          );
        }
      }
    } catch (error) {
      collector.add(
        error instanceof RangeError ? 'UNSAFE_INTEGER' : 'INVALID_CASH_POOL',
        `$.data.trips[${i}]`,
        error instanceof Error ? error.message : 'Cash Pool balance calculation failed.',
      );
    }
  }

  if (collector.hasErrors || !integrity || !appVersionOk || !exportedAtOk || !platformOk) {
    return { ok: false, issues: collector.issues };
  }

  const recordCounts: BackupV3RecordCounts = {
    categories: categories.length,
    trips: trips.length,
    friends: friends.length,
    tripFriends: tripFriends.length,
    expenses: expenses.length,
    expenseParticipants: expenseParticipants.length,
    settlements: settlements.length,
    cashPoolContributions: cashPoolContributions.length,
    expenseFundingAllocations: expenseFundingAllocations.length,
  };

  const data: BackupV3StoreData = {
    categories,
    trips,
    friends,
    tripFriends,
    expenses,
    expenseParticipants,
    settlements,
    cashPoolContributions,
    expenseFundingAllocations,
  };

  const envelope: BackupEnvelopeV3 = {
    formatId: BACKUP_FORMAT_ID,
    backupSchemaVersion: BACKUP_V3_SCHEMA_VERSION,
    appVersion: parsed.appVersion as string,
    exportedAt: parsed.exportedAt as string,
    sourcePlatform: parsed.sourcePlatform as BackupV2SourcePlatform,
    recordCounts,
    data,
    integrity,
  };

  return {
    ok: true,
    envelope,
    totalRecords: actualTotal,
  };
}

/**
 * Validates a normalized unsigned v3 envelope (produced from an already checksum-verified
 * legacy v2 backup) against the complete Backup v3 validator without overwriting or
 * conflating the caller's original verified v2 SHA-256 digest.
 */
export function validateNormalizedV3Envelope(
  unsignedEnvelope: BackupV3UnsignedEnvelope,
): BackupV3ValidationResult {
  const placeholderEnvelope: BackupEnvelopeV3 = {
    ...unsignedEnvelope,
    integrity: {
      algorithm: BACKUP_INTEGRITY_ALGORITHM,
      canonicalization: BACKUP_CANONICALIZATION_ID,
      sha256: '0'.repeat(64),
    },
  };
  return validateBackupV3Object(placeholderEnvelope);
}

/**
 * Parses raw JSON text (checking byte-size limit first) and runs full Backup v3 validation.
 */
export function validateBackupV3Text(rawText: string, byteSize: number): BackupV3ValidationResult {
  if (!Number.isFinite(byteSize) || byteSize < 0) {
    return {
      ok: false,
      issues: [
        {
          code: 'SCHEMA_VIOLATION',
          path: '$',
          message: 'Invalid backup file size.',
        },
      ],
    };
  }
  if (byteSize > MAX_BACKUP_FILE_BYTES) {
    return {
      ok: false,
      issues: [
        {
          code: 'FILE_TOO_LARGE',
          path: '$',
          message: `Backup file exceeds the maximum allowed size of 25 MB (${MAX_BACKUP_FILE_BYTES.toLocaleString()} bytes).`,
        },
      ],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      issues: [
        {
          code: 'INVALID_JSON',
          path: '$',
          message: 'The selected file is not valid JSON.',
        },
      ],
    };
  }

  return validateBackupV3Object(parsed);
}

function freezeArrayOfRecords<T extends object>(items: readonly T[]): readonly T[] {
  return Object.freeze(items.map((item) => Object.freeze({ ...item })));
}

export interface CreateRestorePlanParams {
  readonly envelope: BackupV3UnsignedEnvelope;
  readonly originalBackupSchemaVersion: 2 | 3;
  readonly normalizedFromVersion: 2 | null;
  readonly byteSize: number;
  readonly verifiedOriginalSha256: string;
  readonly totalRecords: number;
}

/**
 * Produces an immutable, deeply frozen 9-store `ValidatedRestorePlan`.
 * Per Owner Decision Q7, preserves the original file's `backupSchemaVersion` and
 * verified `sha256` digest while always storing normalized 9-store v3 target data.
 */
export function createImmutableRestorePlan(params: CreateRestorePlanParams): ValidatedRestorePlan {
  const {
    envelope,
    originalBackupSchemaVersion,
    normalizedFromVersion,
    byteSize,
    verifiedOriginalSha256,
    totalRecords,
  } = params;

  const frozenCounts: BackupV3RecordCounts = Object.freeze({ ...envelope.recordCounts });
  const frozenData: BackupV3StoreData = Object.freeze({
    categories: freezeArrayOfRecords(envelope.data.categories),
    trips: freezeArrayOfRecords(envelope.data.trips),
    friends: freezeArrayOfRecords(envelope.data.friends),
    tripFriends: freezeArrayOfRecords(envelope.data.tripFriends),
    expenses: freezeArrayOfRecords(envelope.data.expenses),
    expenseParticipants: freezeArrayOfRecords(envelope.data.expenseParticipants),
    settlements: freezeArrayOfRecords(envelope.data.settlements),
    cashPoolContributions: freezeArrayOfRecords(envelope.data.cashPoolContributions),
    expenseFundingAllocations: freezeArrayOfRecords(envelope.data.expenseFundingAllocations),
  });

  return Object.freeze({
    formatId: envelope.formatId,
    backupSchemaVersion: originalBackupSchemaVersion,
    normalizedFromVersion,
    appVersion: envelope.appVersion,
    exportedAt: envelope.exportedAt,
    sourcePlatform: envelope.sourcePlatform,
    recordCounts: frozenCounts,
    totalRecords,
    byteSize,
    sha256: verifiedOriginalSha256,
    data: frozenData,
    archivedTripCount: frozenData.trips.filter((trip) => trip.archivedAt !== null).length,
    archivedFriendCount: frozenData.friends.filter((friend) => friend.archivedAt !== null).length,
    deletedExpenseCount: frozenData.expenses.filter((exp) => exp.deletedAt !== null).length,
    deletedSettlementCount: frozenData.settlements.filter((s) => s.deletedAt !== null).length,
    deletedContributionCount: frozenData.cashPoolContributions.filter((c) => c.deletedAt !== null).length,
  });
}
