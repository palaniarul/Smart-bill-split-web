/// <reference path="../../vite-env.d.ts" />

/**
 * Read-only Backup Format v3 exporter for Smart Split Bills (Stage 4).
 *
 * Guarantees:
 * - Reads all 9 Dexie v3 stores in ONE read-only ('r') transaction for a consistent snapshot.
 * - Closes the transaction before sorting, canonicalizing, and computing SHA-256.
 * - Sorts every store array by `id` ascending (UTF-16 code-unit order) for deterministic output.
 * - Preserves archived trips/friends, soft-deleted expenses/settlements/contributions,
 *   original IDs, dates, timestamps, currency settings, split methods, individual shares,
 *   Expense.paymentMode, Cash Pool contributions, funding allocations, and legacy `Friend.tripId`.
 * - ZERO production database writes.
 */

import {
  BACKUP_CANONICALIZATION_ID,
  BACKUP_FORMAT_ID,
  BACKUP_INTEGRITY_ALGORITHM,
  BACKUP_V3_SCHEMA_VERSION,
  type BackupEnvelopeV3,
  type BackupV2SourcePlatform,
  type BackupV3RecordCounts,
  type BackupV3StoreData,
} from '../../domain/backup/backupV3Types';
import { compareRecordIds } from '../../domain/backup/canonicalJson';
import type { SmartSplitBillsDB } from '../database/schema';
import { computeBackupEnvelopeChecksum } from './checksum';

export function getAppVersion(): string {
  return typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim().length > 0
    ? __APP_VERSION__
    : '0.0.0';
}

export interface ExportBackupOptions {
  readonly appVersion?: string;
  readonly sourcePlatform?: BackupV2SourcePlatform;
  readonly exportedAt?: string;
}

export function buildBackupFilename(exportedAtIso: string): string {
  const datePart = /^\d{4}-\d{2}-\d{2}/.exec(exportedAtIso)?.[0] ?? new Date().toISOString().slice(0, 10);
  return `smart-split-bills-backup-${datePart}.json`;
}

function sortById<T extends { readonly id: string }>(items: readonly T[]): readonly T[] {
  return [...items].sort((a, b) => compareRecordIds(a.id, b.id));
}

/**
 * Exports all 9 Dexie v3 stores into a complete, checksummed BackupEnvelopeV3.
 */
export async function exportBackupV3(
  db: SmartSplitBillsDB,
  options: ExportBackupOptions = {},
): Promise<BackupEnvelopeV3> {
  if (!db.isOpen()) {
    await db.open();
  }

  // Capture all 9 stores in a single read-only transaction (point-in-time consistent read).
  const snapshot = await db.transaction(
    'r',
    [
      db.categories,
      db.trips,
      db.friends,
      db.tripFriends,
      db.expenses,
      db.expenseParticipants,
      db.settlements,
      db.cashPoolContributions,
      db.expenseFundingAllocations,
    ],
    async () => {
      const [
        categories,
        trips,
        friends,
        tripFriends,
        expenses,
        expenseParticipants,
        settlements,
        cashPoolContributions,
        expenseFundingAllocations,
      ] = await Promise.all([
        db.categories.toArray(),
        db.trips.toArray(),
        db.friends.toArray(),
        db.tripFriends.toArray(),
        db.expenses.toArray(),
        db.expenseParticipants.toArray(),
        db.settlements.toArray(),
        db.cashPoolContributions.toArray(),
        db.expenseFundingAllocations.toArray(),
      ]);
      return {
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
    },
  );

  // Transaction is now closed; perform deterministic sorting & SHA-256 outside the transaction.
  const data: BackupV3StoreData = {
    categories: sortById(snapshot.categories),
    trips: sortById(snapshot.trips),
    friends: sortById(snapshot.friends),
    tripFriends: sortById(snapshot.tripFriends),
    expenses: sortById(snapshot.expenses),
    expenseParticipants: sortById(snapshot.expenseParticipants),
    settlements: sortById(snapshot.settlements),
    cashPoolContributions: sortById(snapshot.cashPoolContributions),
    expenseFundingAllocations: sortById(snapshot.expenseFundingAllocations),
  };

  const recordCounts: BackupV3RecordCounts = {
    categories: data.categories.length,
    trips: data.trips.length,
    friends: data.friends.length,
    tripFriends: data.tripFriends.length,
    expenses: data.expenses.length,
    expenseParticipants: data.expenseParticipants.length,
    settlements: data.settlements.length,
    cashPoolContributions: data.cashPoolContributions.length,
    expenseFundingAllocations: data.expenseFundingAllocations.length,
  };

  const unsignedEnvelope = {
    formatId: BACKUP_FORMAT_ID,
    backupSchemaVersion: BACKUP_V3_SCHEMA_VERSION,
    appVersion: options.appVersion ?? getAppVersion(),
    exportedAt: options.exportedAt ?? new Date().toISOString(),
    sourcePlatform: options.sourcePlatform ?? 'WEB',
    recordCounts,
    data,
  } as const;

  const sha256 = await computeBackupEnvelopeChecksum(unsignedEnvelope);

  return {
    ...unsignedEnvelope,
    integrity: {
      algorithm: BACKUP_INTEGRITY_ALGORITHM,
      canonicalization: BACKUP_CANONICALIZATION_ID,
      sha256,
    },
  };
}

/**
 * Serializes a BackupEnvelopeV3 to formatted UTF-8 JSON for file download.
 * Note: Import checksum verification canonicalizes with sorted keys and no whitespace,
 * so pretty-printing for human-readable download files never invalidates the SHA-256 digest.
 */
export function serializeBackupV3ForDownload(envelope: BackupEnvelopeV3): string {
  return JSON.stringify(envelope, null, 2);
}
