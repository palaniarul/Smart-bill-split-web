/**
 * Pure domain types and constants for Smart Split Bills Backup Format v2 (M6.3.1).
 * Strictly zero imports from React, DOM, Dexie, or Capacitor.
 *
 * All four version identifiers remain strictly independent:
 * - APP_VERSION (build-time from package.json, currently "0.0.0")
 * - BACKUP_SCHEMA_VERSION (2)
 * - recoverySchemaVersion (1, deferred to M6.3.2)
 * - Dexie production schema version (2)
 */

import type {
  Category,
  Expense,
  ExpenseParticipant,
  Friend,
  IsoUtcTimestamp,
  Settlement,
  Trip,
  TripFriend,
} from '../entities/types';

export const BACKUP_FORMAT_ID = 'smart-split-bills-backup' as const;
export const BACKUP_SCHEMA_VERSION = 2 as const;
export const BACKUP_V2_SCHEMA_VERSION = 2 as const;
export const BACKUP_INTEGRITY_ALGORITHM = 'SHA-256' as const;
export const BACKUP_CANONICALIZATION_ID = 'sorted-keys-utf8-no-ws-v1' as const;

/** Owner-approved OD-05 independent limits. */
export const MAX_BACKUP_FILE_BYTES = 25 * 1024 * 1024; // 26,214,400 bytes
export const MAX_BACKUP_TOTAL_RECORDS = 100_000;
export const MAX_BACKUP_STORE_RECORDS = 50_000;

export const BACKUP_STORE_NAMES = [
  'categories',
  'trips',
  'friends',
  'tripFriends',
  'expenses',
  'expenseParticipants',
  'settlements',
] as const;

export type BackupStoreName = (typeof BACKUP_STORE_NAMES)[number];

export type BackupV2SourcePlatform = 'WEB' | 'ANDROID' | 'UNKNOWN';

export const VALID_BACKUP_SOURCE_PLATFORMS: readonly BackupV2SourcePlatform[] = [
  'WEB',
  'ANDROID',
  'UNKNOWN',
] as const;

export interface BackupRecordCounts {
  readonly categories: number;
  readonly trips: number;
  readonly friends: number;
  readonly tripFriends: number;
  readonly expenses: number;
  readonly expenseParticipants: number;
  readonly settlements: number;
}

/**
 * Strict legacy Backup Format v2 Expense record (exact 13 keys — omits Dexie v3 `paymentMode`).
 */
export type ExpenseV2 = Omit<Expense, 'paymentMode'>;

export interface BackupStoreData {
  readonly categories: readonly Category[];
  readonly trips: readonly Trip[];
  readonly friends: readonly Friend[];
  readonly tripFriends: readonly TripFriend[];
  readonly expenses: readonly ExpenseV2[];
  readonly expenseParticipants: readonly ExpenseParticipant[];
  readonly settlements: readonly Settlement[];
}

export interface BackupIntegrity {
  readonly algorithm: typeof BACKUP_INTEGRITY_ALGORITHM;
  readonly canonicalization: typeof BACKUP_CANONICALIZATION_ID;
  readonly sha256: string; // Lowercase 64-char hex digest (excludes top-level `integrity`)
}

export interface BackupEnvelopeV2 {
  readonly formatId: typeof BACKUP_FORMAT_ID;
  readonly backupSchemaVersion: typeof BACKUP_SCHEMA_VERSION;
  readonly appVersion: string;
  readonly exportedAt: IsoUtcTimestamp;
  readonly sourcePlatform: BackupV2SourcePlatform;
  readonly recordCounts: BackupRecordCounts;
  readonly data: BackupStoreData;
  readonly integrity: BackupIntegrity;
}

export type BackupValidationErrorCode =
  | 'FILE_TOO_LARGE'
  | 'INVALID_JSON'
  | 'LEGACY_V1_UNSUPPORTED'
  | 'UNSUPPORTED_VERSION'
  | 'INVALID_FORMAT_ID'
  | 'UNKNOWN_FIELD'
  | 'SCHEMA_VIOLATION'
  | 'RECORD_COUNT_MISMATCH'
  | 'STORE_LIMIT_EXCEEDED'
  | 'TOTAL_LIMIT_EXCEEDED'
  | 'DUPLICATE_ID'
  | 'DUPLICATE_COMPOSITE_KEY'
  | 'BROKEN_REFERENCE'
  | 'INVALID_DATE'
  | 'INVALID_CURRENCY'
  | 'INVALID_SPLIT'
  | 'INVALID_SETTLEMENT'
  | 'UNSAFE_INTEGER'
  | 'FINANCIAL_INVARIANT_FAILED'
  | 'INVALID_CASH_POOL'
  | 'INVALID_FUNDING_ALLOCATION'
  | 'NEGATIVE_POOL_BALANCE'
  | 'INVALID_CHECKSUM'
  | 'CHECKSUM_UNAVAILABLE';

export interface BackupValidationIssue {
  readonly code: BackupValidationErrorCode;
  readonly path: string;
  readonly message: string;
}

/**
 * Deeply frozen, validated backup import plan ready for M6.3.3 restore preview & execution.
 * Constructing this object NEVER writes to IndexedDB.
 */
export interface ValidatedRestorePlan {
  readonly formatId: typeof BACKUP_FORMAT_ID;
  readonly backupSchemaVersion: typeof BACKUP_SCHEMA_VERSION;
  readonly appVersion: string;
  readonly exportedAt: IsoUtcTimestamp;
  readonly sourcePlatform: BackupV2SourcePlatform;
  readonly recordCounts: BackupRecordCounts;
  readonly totalRecords: number;
  readonly byteSize: number;
  readonly sha256: string;
  readonly data: BackupStoreData;
  readonly archivedTripCount: number;
  readonly archivedFriendCount: number;
  readonly deletedExpenseCount: number;
  readonly deletedSettlementCount: number;
}

export type BackupValidationResult =
  | {
      readonly ok: true;
      readonly envelope: BackupEnvelopeV2;
      readonly totalRecords: number;
    }
  | {
      readonly ok: false;
      readonly issues: readonly BackupValidationIssue[];
    };

export type BackupImportResult =
  | {
      readonly ok: true;
      readonly plan: ValidatedRestorePlan;
    }
  | {
      readonly ok: false;
      readonly issues: readonly BackupValidationIssue[];
    };
