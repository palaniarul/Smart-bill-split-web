/**
 * Pure domain types and constants for Smart Split Bills Backup Format v3 (Stage 4).
 * Strictly zero imports from React, DOM, Dexie, or Capacitor.
 *
 * All four version identifiers remain strictly independent:
 * - APP_VERSION (build-time from package.json, currently "0.0.0")
 * - BACKUP_V3_SCHEMA_VERSION (3; legacy read-only import supports version 2)
 * - RECOVERY_SCHEMA_VERSION (1)
 * - Dexie production schema version (3)
 */

import type {
  CashPoolContribution,
  Category,
  Expense,
  ExpenseFundingAllocation,
  ExpenseParticipant,
  Friend,
  IsoUtcTimestamp,
  Settlement,
  Trip,
  TripFriend,
} from '../entities/types';
import {
  BACKUP_CANONICALIZATION_ID,
  BACKUP_FORMAT_ID,
  BACKUP_INTEGRITY_ALGORITHM,
  MAX_BACKUP_FILE_BYTES,
  MAX_BACKUP_STORE_RECORDS,
  MAX_BACKUP_TOTAL_RECORDS,
  VALID_BACKUP_SOURCE_PLATFORMS,
  type BackupIntegrity,
  type BackupV2SourcePlatform,
  type BackupValidationIssue,
} from './backupV2Types';

export {
  BACKUP_CANONICALIZATION_ID,
  BACKUP_FORMAT_ID,
  BACKUP_INTEGRITY_ALGORITHM,
  MAX_BACKUP_FILE_BYTES,
  MAX_BACKUP_STORE_RECORDS,
  MAX_BACKUP_TOTAL_RECORDS,
  VALID_BACKUP_SOURCE_PLATFORMS,
};
export type { BackupIntegrity, BackupV2SourcePlatform, BackupValidationIssue };

export const BACKUP_V3_SCHEMA_VERSION = 3 as const;

export const BACKUP_V3_STORE_NAMES = [
  'categories',
  'trips',
  'friends',
  'tripFriends',
  'expenses',
  'expenseParticipants',
  'settlements',
  'cashPoolContributions',
  'expenseFundingAllocations',
] as const;

export type BackupV3StoreName = (typeof BACKUP_V3_STORE_NAMES)[number];

export interface BackupV3RecordCounts {
  readonly categories: number;
  readonly trips: number;
  readonly friends: number;
  readonly tripFriends: number;
  readonly expenses: number;
  readonly expenseParticipants: number;
  readonly settlements: number;
  readonly cashPoolContributions: number;
  readonly expenseFundingAllocations: number;
}

export interface BackupV3StoreData {
  readonly categories: readonly Category[];
  readonly trips: readonly Trip[];
  readonly friends: readonly Friend[];
  readonly tripFriends: readonly TripFriend[];
  readonly expenses: readonly Expense[];
  readonly expenseParticipants: readonly ExpenseParticipant[];
  readonly settlements: readonly Settlement[];
  readonly cashPoolContributions: readonly CashPoolContribution[];
  readonly expenseFundingAllocations: readonly ExpenseFundingAllocation[];
}

export interface BackupV3UnsignedEnvelope {
  readonly formatId: typeof BACKUP_FORMAT_ID;
  readonly backupSchemaVersion: typeof BACKUP_V3_SCHEMA_VERSION;
  readonly appVersion: string;
  readonly exportedAt: IsoUtcTimestamp;
  readonly sourcePlatform: BackupV2SourcePlatform;
  readonly recordCounts: BackupV3RecordCounts;
  readonly data: BackupV3StoreData;
}

export interface BackupEnvelopeV3 extends BackupV3UnsignedEnvelope {
  readonly integrity: BackupIntegrity;
}

/**
 * Deeply frozen, validated, normalized 9-store restore plan ready for preview & execution.
 * Per Owner Decision Q7:
 * - `backupSchemaVersion` retains the original imported file version (`2` or `3`).
 * - `normalizedFromVersion` is `2` when normalized from a verified legacy v2 backup, else `null`.
 * - `sha256` retains the verified SHA-256 digest of the ORIGINAL imported envelope.
 * - `recordCounts` and `data` ALWAYS contain the normalized 9-store Dexie v3 target state.
 * Constructing this object NEVER writes to IndexedDB.
 */
export interface ValidatedRestorePlan {
  readonly formatId: typeof BACKUP_FORMAT_ID;
  readonly backupSchemaVersion: 2 | 3;
  readonly normalizedFromVersion: 2 | null;
  readonly appVersion: string;
  readonly exportedAt: IsoUtcTimestamp;
  readonly sourcePlatform: BackupV2SourcePlatform;
  readonly recordCounts: BackupV3RecordCounts;
  readonly totalRecords: number;
  readonly byteSize: number;
  readonly sha256: string;
  readonly data: BackupV3StoreData;
  readonly archivedTripCount: number;
  readonly archivedFriendCount: number;
  readonly deletedExpenseCount: number;
  readonly deletedSettlementCount: number;
  readonly deletedContributionCount: number;
}

export type BackupV3ValidationResult =
  | {
      readonly ok: true;
      readonly envelope: BackupEnvelopeV3;
      readonly totalRecords: number;
    }
  | {
      readonly ok: false;
      readonly issues: readonly BackupValidationIssue[];
    };

export type BackupV3ImportResult =
  | {
      readonly ok: true;
      readonly plan: ValidatedRestorePlan;
    }
  | {
      readonly ok: false;
      readonly issues: readonly BackupValidationIssue[];
    };
