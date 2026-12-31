/**
 * Pure domain types, constants, typed errors, and strict validators for
 * Smart Split Bills Recovery Database v1 & Ledger Coordination (M6.3.2 — Rev 3).
 *
 * Strictly zero imports from React, DOM, Dexie, or Capacitor.
 *
 * Independent version identifiers:
 * - APP_VERSION (build-time from package.json, currently "0.0.0")
 * - BACKUP_V3_SCHEMA_VERSION (3; legacy read-only import supports version 2)
 * - RECOVERY_SCHEMA_VERSION (1)
 * - Dexie production schema version (3)
 */

import {
  BACKUP_CANONICALIZATION_ID,
  BACKUP_INTEGRITY_ALGORITHM,
  BACKUP_STORE_NAMES,
  type BackupRecordCounts,
  type BackupStoreData,
  type BackupStoreName,
} from './backupV2Types';
import {
  BACKUP_V3_STORE_NAMES,
  type BackupV3RecordCounts,
  type BackupV3StoreData,
  type BackupV3StoreName,
} from './backupV3Types';
import { isValidLocalDateString } from '../validation/guards';
import type { IsoUtcTimestamp } from '../entities/types';

export const RECOVERY_DATABASE_NAME = 'smart-split-bills-recovery-db' as const;
export const RECOVERY_FORMAT_ID = 'smart-split-bills-recovery' as const;
export const RECOVERY_SCHEMA_VERSION = 1 as const;
export const RECOVERY_META_KEY = 'restoreState' as const;
export const RECOVERY_LATEST_SNAPSHOT_KEY = 'latest' as const;
export const LEDGER_MUTATION_LOCK_NAME = 'ssb-ledger-mutation' as const;

export const RECOVERY_METADATA_PAUSED_MESSAGE =
  'Changes are temporarily paused because Smart Split Bills could not verify recovery protection data. Your existing ledger has not been modified. Please refresh the app or export a backup before retrying.' as const;

export const WEB_LOCKS_UNAVAILABLE_MESSAGE =
  'This browser environment does not provide the required cross-tab coordination guarantee (Web Locks API). Changes and restore operations are disabled to protect your ledger. Your existing database has not been modified.' as const;

export const STALE_TAB_SESSION_MESSAGE =
  'This tab is out of date after a backup restore. Please reload the page before making changes.' as const;

export const RESTORE_RECOVERY_REQUIRED_MESSAGE =
  'A previous restore did not complete. Ordinary changes are paused until recovery is completed.' as const;

export const RESTORE_LOCK_BUSY_MESSAGE =
  'Another ledger operation is currently in progress. Please wait a moment or close other tabs and try again.' as const;

export type SnapshotStatus = 'READY' | 'FAILED' | 'COMPLETED';

export const VALID_SNAPSHOT_STATUSES: readonly SnapshotStatus[] = [
  'READY',
  'FAILED',
  'COMPLETED',
] as const;

const SNAPSHOT_STATUS_SET = new Set<string>(VALID_SNAPSHOT_STATUSES);

export interface RestoreState {
  readonly restoreGeneration: number;
  readonly activeRestore: boolean;
  readonly activeRestoreId: string | null;
  readonly activeSnapshotId: string | null;
  readonly lastRestoreId: string | null;
  readonly updatedAt: IsoUtcTimestamp;
}

export interface RecoverySnapshotIntegrity {
  readonly algorithm: typeof BACKUP_INTEGRITY_ALGORITHM;
  readonly canonicalization: typeof BACKUP_CANONICALIZATION_ID;
  readonly sha256: string;
}

interface RecoverySnapshotV1Base {
  readonly recoveryFormatId: typeof RECOVERY_FORMAT_ID;
  readonly recoverySchemaVersion: typeof RECOVERY_SCHEMA_VERSION;
  readonly snapshotId: string;
  readonly restoreId: string;
  readonly createdAt: IsoUtcTimestamp;
  readonly sourceAppVersion: string;
  readonly status: SnapshotStatus;
  readonly integrity: RecoverySnapshotIntegrity;
}

export interface RecoverySnapshotV1FromDexieV2 extends RecoverySnapshotV1Base {
  readonly sourceDexieSchemaVersion: 2;
  readonly recordCounts: BackupRecordCounts;
  readonly data: BackupStoreData;
}

export interface RecoverySnapshotV1FromDexieV3 extends RecoverySnapshotV1Base {
  readonly sourceDexieSchemaVersion: 3;
  readonly recordCounts: BackupV3RecordCounts;
  readonly data: BackupV3StoreData;
}

export type RecoverySnapshotV1 =
  | RecoverySnapshotV1FromDexieV2
  | RecoverySnapshotV1FromDexieV3;

export type RecoveryErrorCode =
  | 'RECOVERY_METADATA_UNAVAILABLE'
  | 'RESTORE_RECOVERY_REQUIRED'
  | 'STALE_TAB_SESSION'
  | 'RESTORE_LOCK_BUSY'
  | 'WEB_LOCKS_UNAVAILABLE'
  | 'REENTRANT_LEDGER_OPERATION';

export class RecoveryMetadataUnavailableError extends Error {
  public readonly code: RecoveryErrorCode = 'RECOVERY_METADATA_UNAVAILABLE';

  constructor(
    message: string = RECOVERY_METADATA_PAUSED_MESSAGE,
    public readonly reason?: string,
  ) {
    super(message);
    this.name = 'RecoveryMetadataUnavailableError';
  }
}

export class RestoreRecoveryRequiredError extends Error {
  public readonly code: RecoveryErrorCode = 'RESTORE_RECOVERY_REQUIRED';

  constructor(
    message: string = RESTORE_RECOVERY_REQUIRED_MESSAGE,
    public readonly activeRestoreId: string | null = null,
    public readonly activeSnapshotId: string | null = null,
  ) {
    super(message);
    this.name = 'RestoreRecoveryRequiredError';
  }
}

export class StaleTabSessionError extends Error {
  public readonly code: RecoveryErrorCode = 'STALE_TAB_SESSION';

  constructor(
    message: string = STALE_TAB_SESSION_MESSAGE,
    public readonly mountedGeneration: number | null = null,
    public readonly authoritativeGeneration: number | null = null,
  ) {
    super(message);
    this.name = 'StaleTabSessionError';
  }
}

export class RestoreLockBusyError extends Error {
  public readonly code: RecoveryErrorCode = 'RESTORE_LOCK_BUSY';

  constructor(message: string = RESTORE_LOCK_BUSY_MESSAGE) {
    super(message);
    this.name = 'RestoreLockBusyError';
  }
}

export class WebLocksUnavailableError extends Error {
  public readonly code: RecoveryErrorCode = 'WEB_LOCKS_UNAVAILABLE';

  constructor(message: string = WEB_LOCKS_UNAVAILABLE_MESSAGE) {
    super(message);
    this.name = 'WebLocksUnavailableError';
  }
}

export class ReentrantLedgerOperationError extends Error {
  public readonly code: RecoveryErrorCode = 'REENTRANT_LEDGER_OPERATION';

  constructor(message: string = 'Nested or re-entrant coordinated ledger operations are not allowed.') {
    super(message);
    this.name = 'ReentrantLedgerOperationError';
  }
}

const FORBIDDEN_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype']);
const RESTORE_STATE_KEYS = new Set<string>([
  'restoreGeneration',
  'activeRestore',
  'activeRestoreId',
  'activeSnapshotId',
  'lastRestoreId',
  'updatedAt',
]);
const SNAPSHOT_KEYS = new Set<string>([
  'recoveryFormatId',
  'recoverySchemaVersion',
  'snapshotId',
  'restoreId',
  'createdAt',
  'sourceAppVersion',
  'sourceDexieSchemaVersion',
  'status',
  'recordCounts',
  'data',
  'integrity',
]);
const INTEGRITY_KEYS = new Set<string>(['algorithm', 'canonicalization', 'sha256']);
const V2_STORE_KEYS = new Set<string>(BACKUP_STORE_NAMES);
const V3_STORE_KEYS = new Set<string>(BACKUP_V3_STORE_NAMES);
const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/;
const ISO_UTC_TIMESTAMP_REGEX = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{3})?Z$/;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function hasExactKeys(record: Record<string, unknown>, allowed: ReadonlySet<string>): boolean {
  const keys = Object.keys(record);
  if (keys.length !== allowed.size) {
    return false;
  }
  for (const key of keys) {
    if (FORBIDDEN_KEYS.has(key) || !allowed.has(key)) {
      return false;
    }
  }
  for (const reqKey of allowed) {
    if (!Object.prototype.hasOwnProperty.call(record, reqKey)) {
      return false;
    }
  }
  return true;
}

function isValidNonEmptyId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.trim() === value;
}

function isValidIsoUtcTimestamp(value: unknown): value is IsoUtcTimestamp {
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

export function createInitialRestoreState(
  updatedAt: IsoUtcTimestamp = new Date().toISOString(),
): RestoreState {
  return {
    restoreGeneration: 0,
    activeRestore: false,
    activeRestoreId: null,
    activeSnapshotId: null,
    lastRestoreId: null,
    updatedAt,
  };
}

export type RestoreStateValidationResult =
  | { readonly ok: true; readonly value: RestoreState }
  | { readonly ok: false; readonly reason: string };

/**
 * Strictly validates `meta['restoreState']`.
 * Enforces Rev 3 invariants:
 * - Inactive (`activeRestore === false`): both `activeRestoreId` and `activeSnapshotId` MUST be `null`.
 * - Active (`activeRestore === true`): both `activeRestoreId` and `activeSnapshotId` MUST be valid non-empty strings.
 * - Rejects missing, malformed, extra/forbidden fields, unsafe generations, and invalid UTC timestamps.
 */
export function validateRestoreState(raw: unknown): RestoreStateValidationResult {
  if (!isPlainRecord(raw)) {
    return { ok: false, reason: 'Restore metadata must be a plain object.' };
  }
  if (!hasExactKeys(raw, RESTORE_STATE_KEYS)) {
    return { ok: false, reason: 'Restore metadata has missing or unexpected fields.' };
  }

  const {
    restoreGeneration,
    activeRestore,
    activeRestoreId,
    activeSnapshotId,
    lastRestoreId,
    updatedAt,
  } = raw;

  if (typeof restoreGeneration !== 'number' || !Number.isSafeInteger(restoreGeneration) || restoreGeneration < 0) {
    return { ok: false, reason: 'restoreGeneration must be a non-negative safe integer.' };
  }

  if (typeof activeRestore !== 'boolean') {
    return { ok: false, reason: 'activeRestore must be a boolean.' };
  }

  if (activeRestore) {
    if (!isValidNonEmptyId(activeRestoreId)) {
      return {
        ok: false,
        reason: 'activeRestoreId must be a valid non-empty string when activeRestore is true.',
      };
    }
    if (!isValidNonEmptyId(activeSnapshotId)) {
      return {
        ok: false,
        reason: 'activeSnapshotId must be a valid non-empty string when activeRestore is true.',
      };
    }
  } else {
    if (activeRestoreId !== null) {
      return {
        ok: false,
        reason: 'activeRestoreId must be null when activeRestore is false.',
      };
    }
    if (activeSnapshotId !== null) {
      return {
        ok: false,
        reason: 'activeSnapshotId must be null when activeRestore is false.',
      };
    }
  }

  if (lastRestoreId !== null && !isValidNonEmptyId(lastRestoreId)) {
    return { ok: false, reason: 'lastRestoreId must be null or a valid non-empty string.' };
  }

  if (!isValidIsoUtcTimestamp(updatedAt)) {
    return { ok: false, reason: 'updatedAt must be a valid ISO-8601 UTC timestamp.' };
  }

  return {
    ok: true,
    value: {
      restoreGeneration,
      activeRestore,
      activeRestoreId: activeRestoreId as string | null,
      activeSnapshotId: activeSnapshotId as string | null,
      lastRestoreId: lastRestoreId as string | null,
      updatedAt,
    },
  };
}

export type RecoverySnapshotValidationResult =
  | { readonly ok: true; readonly value: RecoverySnapshotV1 }
  | { readonly ok: false; readonly reason: string };

/**
 * Strictly validates the structure of a `RecoverySnapshotV1` record stored in `snapshots['latest']`.
 * Does not recompute the SHA-256 digest (performed separately via Web Crypto during restore/replay).
 */
export function validateRecoverySnapshotStructure(raw: unknown): RecoverySnapshotValidationResult {
  if (!isPlainRecord(raw)) {
    return { ok: false, reason: 'Recovery snapshot must be a plain object.' };
  }
  if (!hasExactKeys(raw, SNAPSHOT_KEYS)) {
    return { ok: false, reason: 'Recovery snapshot has missing or unexpected fields.' };
  }
  if (raw.recoveryFormatId !== RECOVERY_FORMAT_ID) {
    return { ok: false, reason: `Unsupported recovery formatId "${String(raw.recoveryFormatId)}".` };
  }
  if (raw.recoverySchemaVersion !== RECOVERY_SCHEMA_VERSION) {
    return {
      ok: false,
      reason: `Unsupported recoverySchemaVersion "${String(raw.recoverySchemaVersion)}".`,
    };
  }
  if (!isValidNonEmptyId(raw.snapshotId)) {
    return { ok: false, reason: 'Recovery snapshot snapshotId must be a valid non-empty string.' };
  }
  if (!isValidNonEmptyId(raw.restoreId)) {
    return { ok: false, reason: 'Recovery snapshot restoreId must be a valid non-empty string.' };
  }
  if (!isValidIsoUtcTimestamp(raw.createdAt)) {
    return { ok: false, reason: 'Recovery snapshot createdAt must be a valid ISO-8601 UTC timestamp.' };
  }
  if (typeof raw.sourceAppVersion !== 'string' || raw.sourceAppVersion.trim().length === 0) {
    return { ok: false, reason: 'Recovery snapshot sourceAppVersion must be a non-empty string.' };
  }
  if (raw.sourceDexieSchemaVersion !== 2 && raw.sourceDexieSchemaVersion !== 3) {
    return {
      ok: false,
      reason: `Unsupported sourceDexieSchemaVersion "${String(raw.sourceDexieSchemaVersion)}".`,
    };
  }
  if (typeof raw.status !== 'string' || !SNAPSHOT_STATUS_SET.has(raw.status)) {
    return { ok: false, reason: `Invalid recovery snapshot status "${String(raw.status)}".` };
  }

  const expectedStoreKeys = raw.sourceDexieSchemaVersion === 2 ? V2_STORE_KEYS : V3_STORE_KEYS;
  const expectedStoreNames: readonly (BackupStoreName | BackupV3StoreName)[] =
    raw.sourceDexieSchemaVersion === 2 ? BACKUP_STORE_NAMES : BACKUP_V3_STORE_NAMES;
  const expectedCountLabel = raw.sourceDexieSchemaVersion === 2 ? 7 : 9;

  if (!isPlainRecord(raw.recordCounts) || !hasExactKeys(raw.recordCounts, expectedStoreKeys)) {
    return {
      ok: false,
      reason: `Recovery snapshot recordCounts must contain exact ${expectedCountLabel} approved stores for sourceDexieSchemaVersion ${raw.sourceDexieSchemaVersion}.`,
    };
  }
  if (!isPlainRecord(raw.data) || !hasExactKeys(raw.data, expectedStoreKeys)) {
    return {
      ok: false,
      reason: `Recovery snapshot data must contain exact ${expectedCountLabel} approved stores for sourceDexieSchemaVersion ${raw.sourceDexieSchemaVersion}.`,
    };
  }

  for (const store of expectedStoreNames) {
    const count = raw.recordCounts[store];
    const list = raw.data[store];
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
      return { ok: false, reason: `Recovery snapshot recordCounts.${store} must be a non-negative safe integer.` };
    }
    if (!Array.isArray(list)) {
      return { ok: false, reason: `Recovery snapshot data.${store} must be an array.` };
    }
    if (count !== list.length) {
      return { ok: false, reason: `Recovery snapshot count mismatch for store "${store}".` };
    }
  }

  if (!isPlainRecord(raw.integrity) || !hasExactKeys(raw.integrity, INTEGRITY_KEYS)) {
    return { ok: false, reason: 'Recovery snapshot integrity metadata is missing or malformed.' };
  }
  if (raw.integrity.algorithm !== BACKUP_INTEGRITY_ALGORITHM) {
    return { ok: false, reason: 'Recovery snapshot integrity algorithm must be SHA-256.' };
  }
  if (raw.integrity.canonicalization !== BACKUP_CANONICALIZATION_ID) {
    return { ok: false, reason: 'Recovery snapshot integrity canonicalization is unsupported.' };
  }
  if (typeof raw.integrity.sha256 !== 'string' || !SHA256_HEX_REGEX.test(raw.integrity.sha256)) {
    return { ok: false, reason: 'Recovery snapshot integrity sha256 must be a 64-character lowercase hex string.' };
  }

  return { ok: true, value: raw as unknown as RecoverySnapshotV1 };
}

export type ActiveBarrierValidationResult =
  | { readonly ok: true; readonly snapshot?: RecoverySnapshotV1 }
  | { readonly ok: false; readonly reason: string };

/**
 * Verifies that an active restore barrier (`activeRestore === true`) references
 * a valid, matching recovery snapshot record whose status permits recovery (`READY` or `FAILED`).
 */
export function validateActiveBarrierReference(
  state: RestoreState,
  rawSnapshot: unknown,
): ActiveBarrierValidationResult {
  if (!state.activeRestore) {
    return { ok: true };
  }
  if (rawSnapshot === undefined || rawSnapshot === null) {
    return {
      ok: false,
      reason: 'Active restore barrier is missing its referenced recovery snapshot.',
    };
  }
  const snapshotResult = validateRecoverySnapshotStructure(rawSnapshot);
  if (!snapshotResult.ok) {
    return {
      ok: false,
      reason: `Active restore barrier references an invalid snapshot: ${snapshotResult.reason}`,
    };
  }
  const snapshot = snapshotResult.value;
  if (snapshot.snapshotId !== state.activeSnapshotId) {
    return {
      ok: false,
      reason: 'Active restore barrier activeSnapshotId does not match stored snapshotId.',
    };
  }
  if (snapshot.restoreId !== state.activeRestoreId) {
    return {
      ok: false,
      reason: 'Active restore barrier activeRestoreId does not match stored restoreId.',
    };
  }
  if (snapshot.status === 'COMPLETED') {
    return {
      ok: false,
      reason: 'Active restore barrier cannot reference a COMPLETED recovery snapshot.',
    };
  }
  return { ok: true, snapshot };
}

export function isCoordinationError(
  error: unknown,
): error is
  | RecoveryMetadataUnavailableError
  | RestoreRecoveryRequiredError
  | StaleTabSessionError
  | RestoreLockBusyError
  | WebLocksUnavailableError
  | ReentrantLedgerOperationError {
  return (
    error instanceof RecoveryMetadataUnavailableError ||
    error instanceof RestoreRecoveryRequiredError ||
    error instanceof StaleTabSessionError ||
    error instanceof RestoreLockBusyError ||
    error instanceof WebLocksUnavailableError ||
    error instanceof ReentrantLedgerOperationError
  );
}
