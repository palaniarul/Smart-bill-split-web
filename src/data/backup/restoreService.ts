/**
 * Safe Full-Replacement Restore & Controlled Recovery Replay Service (M6.3.3 — Rev 3).
 *
 * Strictly enforces:
 * - Exclusive Web Lock (`ssb-ledger-mutation`, `ifAvailable: true`) acquired ONLY AFTER
 *   preview review and explicit user confirmation (typed `REPLACE` + close-other-tabs ack).
 * - Fails closed when `navigator.locks` is unavailable (zero fallback lock).
 * - Phase 1: Single read-only 7-store snapshot capture -> durable write -> read-back
 *   count & SHA-256 verification -> mark `READY` -> atomic active-restore barrier commit.
 * - Phase 2: Single atomic 7-store production `'rw'` transaction (clear child->parent,
 *   bulkAdd parent->child, in-transaction count verification).
 * - Phase 3: Independent post-restore 7-store read-back, count verification, canonical
 *   payload digest check, and full `validateBackupV2Object` + `calculateTripBalances`
 *   financial invariant verification.
 * - Finalization: Single atomic recovery DB `'rw'` transaction (`[snapshots, meta]`)
 *   incrementing `restoreGeneration`, setting `lastRestoreId`/`updatedAt`, clearing active
 *   restore barrier, and marking snapshot `COMPLETED`.
 * - ONLY AFTER finalization commits: update `localStorage` mirror cache, release exclusive
 *   lock, and return result so UI reloads the app.
 * - On ANY Phase 2, Phase 3, or finalization error: snapshot is preserved (marked `FAILED`)
 *   and the active-restore barrier stays engaged for controlled recovery replay.
 */

import {
  BACKUP_CANONICALIZATION_ID,
  BACKUP_FORMAT_ID,
  BACKUP_INTEGRITY_ALGORITHM,
  BACKUP_V2_SCHEMA_VERSION,
  type BackupEnvelopeV2,
} from '../../domain/backup/backupV2Types';
import { validateBackupV2Object } from '../../domain/backup/backupV2Validator';
import {
  BACKUP_V3_SCHEMA_VERSION,
  BACKUP_V3_STORE_NAMES,
  type BackupEnvelopeV3,
  type BackupV3RecordCounts,
  type BackupV3StoreData,
  type ValidatedRestorePlan,
} from '../../domain/backup/backupV3Types';
import {
  normalizeV2EnvelopeToV3,
  validateBackupV3Object,
} from '../../domain/backup/backupV3Validator';
import { compareRecordIds, serializeCanonicalJson } from '../../domain/backup/canonicalJson';
import {
  RECOVERY_FORMAT_ID,
  RECOVERY_LATEST_SNAPSHOT_KEY,
  RECOVERY_META_KEY,
  RECOVERY_METADATA_PAUSED_MESSAGE,
  RECOVERY_SCHEMA_VERSION,
  RecoveryMetadataUnavailableError,
  StaleTabSessionError,
  validateActiveBarrierReference,
  validateRecoverySnapshotStructure,
  validateRestoreState,
  WebLocksUnavailableError,
  type RecoverySnapshotV1,
  type RestoreState,
} from '../../domain/backup/recoveryTypes';
import {
  isWebLocksSupported,
  mirrorRestoreGenerationToCache,
  type LedgerCoordinator,
} from '../coordination/ledgerCoordinator';
import type { RecoveryDatabase } from '../database/recoverySchema';
import type { SmartSplitBillsDB } from '../database/schema';
import { getAppVersion } from './backupExporter';
import { computeBackupEnvelopeChecksum, computeUtf8Sha256Hex } from './checksum';

export const RESTORE_CONFIRMATION_PHRASE = 'REPLACE' as const;

export type RestoreFailurePhase =
  | 'PRECONDITION'
  | 'PHASE_1_SNAPSHOT'
  | 'PHASE_1_BARRIER'
  | 'PHASE_2_REPLACE'
  | 'PHASE_3_VERIFY'
  | 'FINALIZE'
  | 'RECOVERY_REPLAY';

export class RestorePreconditionError extends Error {
  public readonly phase: RestoreFailurePhase = 'PRECONDITION';

  constructor(message: string) {
    super(message);
    this.name = 'RestorePreconditionError';
  }
}

export class RecoverySnapshotVerificationError extends Error {
  public readonly phase: RestoreFailurePhase = 'PHASE_1_SNAPSHOT';

  constructor(message: string) {
    super(message);
    this.name = 'RecoverySnapshotVerificationError';
  }
}

export class RestoreExecutionError extends Error {
  constructor(
    message: string,
    public readonly phase: RestoreFailurePhase,
    public readonly restoreId: string | null = null,
    public readonly snapshotId: string | null = null,
    public readonly barrierRetained: boolean = false,
    public readonly causeError?: unknown,
  ) {
    super(message);
    this.name = 'RestoreExecutionError';
  }
}

export interface ExecuteRestoreOptions {
  readonly confirmationText: string;
  readonly closeOtherTabsConfirmed: boolean;
  readonly onAfterFinalize?: (result: RestoreCompletionResult) => void;
}

export interface ReplayRecoveryOptions {
  readonly closeOtherTabsConfirmed: boolean;
  readonly onAfterFinalize?: (result: RestoreCompletionResult) => void;
}

export interface RestoreCompletionResult {
  readonly restoreId: string;
  readonly snapshotId: string;
  readonly restoreGeneration: number;
  readonly recordCounts: BackupV3RecordCounts;
  readonly completedAt: string;
  readonly isRecoveryReplay: boolean;
}

function nowUtcIso(): string {
  return new Date().toISOString();
}

function generateOperationId(prefix: 'restore' | 'snapshot'): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}_${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function sortById<T extends { readonly id: string }>(items: readonly T[]): readonly T[] {
  return [...items].sort((a, b) => compareRecordIds(a.id, b.id));
}

function sortAllStoreData(data: BackupV3StoreData): BackupV3StoreData {
  return {
    categories: sortById(data.categories),
    trips: sortById(data.trips),
    friends: sortById(data.friends),
    tripFriends: sortById(data.tripFriends),
    expenses: sortById(data.expenses),
    expenseParticipants: sortById(data.expenseParticipants),
    settlements: sortById(data.settlements),
    cashPoolContributions: sortById(data.cashPoolContributions),
    expenseFundingAllocations: sortById(data.expenseFundingAllocations),
  };
}

function countsFromData(data: BackupV3StoreData): BackupV3RecordCounts {
  return {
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
}

function countsEqual(a: BackupV3RecordCounts, b: BackupV3RecordCounts): boolean {
  for (const store of BACKUP_V3_STORE_NAMES) {
    if (a[store] !== b[store]) return false;
  }
  return true;
}

/**
 * Computes the canonical SHA-256 digest of a RecoverySnapshotV1 excluding top-level
 * mutable `status` and `integrity` fields.
 */
export async function computeRecoverySnapshotChecksum(snapshot: object): Promise<string> {
  const canonical = serializeCanonicalJson(snapshot, {
    omitTopLevelKeys: ['integrity', 'status'],
  });
  return computeUtf8Sha256Hex(canonical);
}

/**
 * Computes the canonical SHA-256 digest over all 9 store arrays sorted deterministically by ID.
 * Used during independent Phase 3 verification to prove byte-exact fidelity.
 */
async function computeNormalizedDataDigest(data: BackupV3StoreData): Promise<string> {
  const sorted = sortAllStoreData(data);
  const canonical = serializeCanonicalJson(sorted);
  return computeUtf8Sha256Hex(canonical);
}

async function readAllNineStoresReadOnly(db: SmartSplitBillsDB): Promise<BackupV3StoreData> {
  if (!db.isOpen()) {
    await db.open();
  }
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
  return sortAllStoreData(snapshot);
}

async function markSnapshotFailedPreservingBarrier(
  recoveryDb: RecoveryDatabase,
  expectedRestoreId: string,
  expectedSnapshotId: string,
): Promise<void> {
  try {
    await recoveryDb.transaction(
      'rw',
      [recoveryDb.snapshots, recoveryDb.meta],
      async () => {
        const snapRec = await recoveryDb.snapshots.get(RECOVERY_LATEST_SNAPSHOT_KEY);
        if (
          snapRec &&
          snapRec.value.snapshotId === expectedSnapshotId &&
          snapRec.value.restoreId === expectedRestoreId &&
          snapRec.value.status !== 'COMPLETED'
        ) {
          await recoveryDb.snapshots.put({
            key: RECOVERY_LATEST_SNAPSHOT_KEY,
            value: {
              ...snapRec.value,
              status: 'FAILED',
            },
          });
        }
      },
    );
  } catch {
    // Preserve original failure error; active barrier remains intact in recovery DB.
  }
}

async function runPhase2Phase3AndFinalize(params: {
  readonly db: SmartSplitBillsDB;
  readonly recoveryDb: RecoveryDatabase;
  readonly restoreId: string;
  readonly snapshotId: string;
  readonly targetData: BackupV3StoreData;
  readonly targetCounts: BackupV3RecordCounts;
  readonly isRecoveryReplay: boolean;
}): Promise<RestoreCompletionResult> {
  const { db, recoveryDb, restoreId, snapshotId, targetData, targetCounts, isRecoveryReplay } =
    params;

  const expectedDataDigest = await computeNormalizedDataDigest(targetData);

  // PHASE 2 — Single atomic 9-store production read-write transaction.
  // Clear child stores before parent stores; add parent stores before child stores.
  try {
    if (!db.isOpen()) {
      await db.open();
    }
    await db.transaction(
      'rw',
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
        // Clear child -> parent across all 9 stores (prevents orphan Cash Pool rows on legacy v2 restore)
        await db.expenseFundingAllocations.clear();
        await db.expenseParticipants.clear();
        await db.settlements.clear();
        await db.cashPoolContributions.clear();
        await db.expenses.clear();
        await db.tripFriends.clear();
        await db.friends.clear();
        await db.trips.clear();
        await db.categories.clear();

        // Add parent -> child across all 9 stores
        if (targetData.categories.length > 0) {
          await db.categories.bulkAdd([...targetData.categories]);
        }
        if (targetData.trips.length > 0) {
          await db.trips.bulkAdd([...targetData.trips]);
        }
        if (targetData.friends.length > 0) {
          await db.friends.bulkAdd([...targetData.friends]);
        }
        if (targetData.tripFriends.length > 0) {
          await db.tripFriends.bulkAdd([...targetData.tripFriends]);
        }
        if (targetData.cashPoolContributions.length > 0) {
          await db.cashPoolContributions.bulkAdd([...targetData.cashPoolContributions]);
        }
        if (targetData.expenses.length > 0) {
          await db.expenses.bulkAdd([...targetData.expenses]);
        }
        if (targetData.expenseParticipants.length > 0) {
          await db.expenseParticipants.bulkAdd([...targetData.expenseParticipants]);
        }
        if (targetData.expenseFundingAllocations.length > 0) {
          await db.expenseFundingAllocations.bulkAdd([...targetData.expenseFundingAllocations]);
        }
        if (targetData.settlements.length > 0) {
          await db.settlements.bulkAdd([...targetData.settlements]);
        }

        // In-transaction count verification across all 9 stores — abort entire transaction on any mismatch.
        const [
          categoriesCount,
          tripsCount,
          friendsCount,
          tripFriendsCount,
          expensesCount,
          expenseParticipantsCount,
          settlementsCount,
          cashPoolContributionsCount,
          expenseFundingAllocationsCount,
        ] = await Promise.all([
          db.categories.count(),
          db.trips.count(),
          db.friends.count(),
          db.tripFriends.count(),
          db.expenses.count(),
          db.expenseParticipants.count(),
          db.settlements.count(),
          db.cashPoolContributions.count(),
          db.expenseFundingAllocations.count(),
        ]);

        const actualCounts: BackupV3RecordCounts = {
          categories: categoriesCount,
          trips: tripsCount,
          friends: friendsCount,
          tripFriends: tripFriendsCount,
          expenses: expensesCount,
          expenseParticipants: expenseParticipantsCount,
          settlements: settlementsCount,
          cashPoolContributions: cashPoolContributionsCount,
          expenseFundingAllocations: expenseFundingAllocationsCount,
        };

        if (!countsEqual(actualCounts, targetCounts)) {
          throw new Error(
            'In-transaction record count verification failed after replacement. Transaction rolled back.',
          );
        }
      },
    );
  } catch (error) {
    await markSnapshotFailedPreservingBarrier(recoveryDb, restoreId, snapshotId);
    throw new RestoreExecutionError(
      error instanceof Error
        ? `Replacement failed and was rolled back: ${error.message}`
        : 'Replacement failed and was rolled back.',
      'PHASE_2_REPLACE',
      restoreId,
      snapshotId,
      true,
      error,
    );
  }

  // PHASE 3 — Independent post-restore verification outside the Phase 2 transaction.
  try {
    const postData = await readAllNineStoresReadOnly(db);
    const postCounts = countsFromData(postData);

    if (!countsEqual(postCounts, targetCounts)) {
      throw new Error('Independent post-restore record count verification failed.');
    }

    const postDigest = await computeNormalizedDataDigest(postData);
    if (postDigest !== expectedDataDigest) {
      throw new Error('Independent post-restore data integrity digest mismatch.');
    }

    const unsignedEnvelope = {
      formatId: BACKUP_FORMAT_ID,
      backupSchemaVersion: BACKUP_V3_SCHEMA_VERSION,
      appVersion: getAppVersion(),
      exportedAt: nowUtcIso(),
      sourcePlatform: 'WEB' as const,
      recordCounts: postCounts,
      data: postData,
    };
    const envelopeSha256 = await computeBackupEnvelopeChecksum(unsignedEnvelope);
    const syntheticEnvelope: BackupEnvelopeV3 = {
      ...unsignedEnvelope,
      integrity: {
        algorithm: BACKUP_INTEGRITY_ALGORITHM,
        canonicalization: BACKUP_CANONICALIZATION_ID,
        sha256: envelopeSha256,
      },
    };

    // Re-runs strict v3 schema, referential integrity, split accuracy, balance, and Cash Pool invariants.
    const validation = validateBackupV3Object(syntheticEnvelope);
    if (!validation.ok) {
      const firstIssue = validation.issues[0]?.message ?? 'Financial invariant check failed.';
      throw new Error(`Independent post-restore validation failed: ${firstIssue}`);
    }
  } catch (error) {
    await markSnapshotFailedPreservingBarrier(recoveryDb, restoreId, snapshotId);
    throw new RestoreExecutionError(
      error instanceof Error
        ? `Post-restore verification failed. Recovery barrier retained: ${error.message}`
        : 'Post-restore verification failed. Recovery barrier retained.',
      'PHASE_3_VERIFY',
      restoreId,
      snapshotId,
      true,
      error,
    );
  }

  // FINALIZATION — One atomic recovery DB transaction (`[snapshots, meta]`).
  // Never clear the active restore barrier before Phase 3 succeeds and this commits.
  const completedAt = nowUtcIso();
  let nextGeneration = 0;

  try {
    await recoveryDb.transaction(
      'rw',
      [recoveryDb.snapshots, recoveryDb.meta],
      async () => {
        const [metaRec, snapRec] = await Promise.all([
          recoveryDb.meta.get(RECOVERY_META_KEY),
          recoveryDb.snapshots.get(RECOVERY_LATEST_SNAPSHOT_KEY),
        ]);
        if (!metaRec) {
          throw new RecoveryMetadataUnavailableError(
            RECOVERY_METADATA_PAUSED_MESSAGE,
            'Missing meta["restoreState"] during restore finalization.',
          );
        }
        const stateCheck = validateRestoreState(metaRec.value);
        if (!stateCheck.ok) {
          throw new RecoveryMetadataUnavailableError(
            RECOVERY_METADATA_PAUSED_MESSAGE,
            stateCheck.reason,
          );
        }
        const currentState = stateCheck.value;
        if (
          !currentState.activeRestore ||
          currentState.activeRestoreId !== restoreId ||
          currentState.activeSnapshotId !== snapshotId
        ) {
          throw new Error('Active restore barrier mismatch during finalization.');
        }

        const barrierCheck = validateActiveBarrierReference(currentState, snapRec?.value);
        if (!barrierCheck.ok || !barrierCheck.snapshot) {
          throw new Error(
            barrierCheck.ok
              ? 'Missing recovery snapshot during finalization.'
              : barrierCheck.reason,
          );
        }

        nextGeneration = currentState.restoreGeneration + 1;
        if (!Number.isSafeInteger(nextGeneration)) {
          throw new Error('Restore generation overflow.');
        }

        const completedSnapshot: RecoverySnapshotV1 = {
          ...barrierCheck.snapshot,
          status: 'COMPLETED',
        };
        const finalizedState: RestoreState = {
          restoreGeneration: nextGeneration,
          activeRestore: false,
          activeRestoreId: null,
          activeSnapshotId: null,
          lastRestoreId: restoreId,
          updatedAt: completedAt,
        };

        await recoveryDb.snapshots.put({
          key: RECOVERY_LATEST_SNAPSHOT_KEY,
          value: completedSnapshot,
        });
        await recoveryDb.meta.put({
          key: RECOVERY_META_KEY,
          value: finalizedState,
        });
      },
    );
  } catch (error) {
    await markSnapshotFailedPreservingBarrier(recoveryDb, restoreId, snapshotId);
    throw new RestoreExecutionError(
      error instanceof Error
        ? `Restore finalization failed. Recovery barrier retained: ${error.message}`
        : 'Restore finalization failed. Recovery barrier retained.',
      'FINALIZE',
      restoreId,
      snapshotId,
      true,
      error,
    );
  }

  // ONLY AFTER atomic finalization commits: update non-authoritative localStorage mirror.
  mirrorRestoreGenerationToCache(recoveryDb.name, nextGeneration);

  return {
    restoreId,
    snapshotId,
    restoreGeneration: nextGeneration,
    recordCounts: targetCounts,
    completedAt,
    isRecoveryReplay,
  };
}

/**
 * Executes a full-replacement restore from an already validated, deeply frozen
 * `ValidatedRestorePlan`. Must be called ONLY after preview review and explicit
 * user confirmation (`closeOtherTabsConfirmed === true` and `confirmationText === 'REPLACE'`).
 */
export async function executeFullReplacementRestore(
  db: SmartSplitBillsDB,
  coordinator: LedgerCoordinator,
  plan: ValidatedRestorePlan,
  options: ExecuteRestoreOptions,
): Promise<RestoreCompletionResult> {
  if (!options.closeOtherTabsConfirmed) {
    throw new RestorePreconditionError(
      'You must confirm that all other Smart Split Bills tabs, windows, and PWA instances are closed before restoring.',
    );
  }
  if (options.confirmationText !== RESTORE_CONFIRMATION_PHRASE) {
    throw new RestorePreconditionError(
      `Type "${RESTORE_CONFIRMATION_PHRASE}" exactly to confirm full-replacement restore.`,
    );
  }
  if (!isWebLocksSupported()) {
    throw new WebLocksUnavailableError();
  }

  const result = await coordinator.runExclusiveLedgerOperation(
    'backup.fullReplacementRestore',
    async ({ state, recoveryDb }) => {
      const mountedGen = coordinator.getMountedGeneration();
      if (mountedGen !== null && mountedGen !== state.restoreGeneration) {
        throw new StaleTabSessionError(undefined, mountedGen, state.restoreGeneration);
      }

      const restoreId = generateOperationId('restore');
      const snapshotId = generateOperationId('snapshot');
      const createdAt = nowUtcIso();

      // PHASE 1A — Capture all 9 production stores in one read-only transaction.
      let capturedData: BackupV3StoreData;
      let capturedCounts: BackupV3RecordCounts;
      let snapshotSha256: string;
      let pendingSnapshot: RecoverySnapshotV1;

      try {
        capturedData = await readAllNineStoresReadOnly(db);
        capturedCounts = countsFromData(capturedData);

        const unsignedSnapshot = {
          recoveryFormatId: RECOVERY_FORMAT_ID,
          recoverySchemaVersion: RECOVERY_SCHEMA_VERSION,
          snapshotId,
          restoreId,
          createdAt,
          sourceAppVersion: getAppVersion(),
          sourceDexieSchemaVersion: 3 as const,
          status: 'FAILED' as const, // Never READY until read-back verification succeeds.
          recordCounts: capturedCounts,
          data: capturedData,
        };
        snapshotSha256 = await computeRecoverySnapshotChecksum(unsignedSnapshot);
        pendingSnapshot = {
          ...unsignedSnapshot,
          integrity: {
            algorithm: BACKUP_INTEGRITY_ALGORITHM,
            canonicalization: BACKUP_CANONICALIZATION_ID,
            sha256: snapshotSha256,
          },
        };

        // Durably persist recovery snapshot before touching production data.
        await recoveryDb.snapshots.put({
          key: RECOVERY_LATEST_SNAPSHOT_KEY,
          value: pendingSnapshot,
        });
      } catch (error) {
        const isQuota =
          error instanceof DOMException &&
          (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED');
        throw new RestoreExecutionError(
          isQuota
            ? 'Not enough local storage space to save a pre-restore recovery snapshot. Export an external backup first. Your existing ledger has not been modified.'
            : error instanceof Error
              ? `Failed to create pre-restore recovery snapshot: ${error.message}`
              : 'Failed to create pre-restore recovery snapshot.',
          'PHASE_1_SNAPSHOT',
          restoreId,
          snapshotId,
          false,
          error,
        );
      }

      // PHASE 1B — Read back persisted snapshot and verify counts + SHA-256 before marking READY.
      let readySnapshot: RecoverySnapshotV1;
      try {
        const readBackRecord = await recoveryDb.snapshots.get(RECOVERY_LATEST_SNAPSHOT_KEY);
        if (!readBackRecord) {
          throw new RecoverySnapshotVerificationError(
            'Recovery snapshot could not be read back after saving.',
          );
        }
        const structCheck = validateRecoverySnapshotStructure(readBackRecord.value);
        if (!structCheck.ok) {
          throw new RecoverySnapshotVerificationError(
            `Recovery snapshot read-back validation failed: ${structCheck.reason}`,
          );
        }
        const readBack = structCheck.value;
        if (readBack.snapshotId !== snapshotId || readBack.restoreId !== restoreId) {
          throw new RecoverySnapshotVerificationError(
            'Recovery snapshot read-back IDs did not match the active restore operation.',
          );
        }
        if (
          readBack.sourceDexieSchemaVersion !== 3 ||
          !countsEqual(readBack.recordCounts, capturedCounts)
        ) {
          throw new RecoverySnapshotVerificationError(
            'Recovery snapshot read-back record counts did not match captured production counts.',
          );
        }
        const recomputedSha = await computeRecoverySnapshotChecksum(readBack);
        if (recomputedSha !== readBack.integrity.sha256 || recomputedSha !== snapshotSha256) {
          throw new RecoverySnapshotVerificationError(
            'Recovery snapshot read-back SHA-256 checksum mismatch.',
          );
        }

        readySnapshot = {
          ...readBack,
          status: 'READY',
        };
        await recoveryDb.snapshots.put({
          key: RECOVERY_LATEST_SNAPSHOT_KEY,
          value: readySnapshot,
        });
      } catch (error) {
        if (error instanceof RecoverySnapshotVerificationError) {
          throw error;
        }
        throw new RecoverySnapshotVerificationError(
          error instanceof Error
            ? `Recovery snapshot verification failed: ${error.message}`
            : 'Recovery snapshot verification failed.',
        );
      }

      // PHASE 1C — Atomically commit active restore barrier in recovery DB.
      try {
        await recoveryDb.transaction(
          'rw',
          [recoveryDb.snapshots, recoveryDb.meta],
          async () => {
            const [metaRec, snapRec] = await Promise.all([
              recoveryDb.meta.get(RECOVERY_META_KEY),
              recoveryDb.snapshots.get(RECOVERY_LATEST_SNAPSHOT_KEY),
            ]);
            if (!metaRec) {
              throw new RecoveryMetadataUnavailableError(
                RECOVERY_METADATA_PAUSED_MESSAGE,
                'Missing meta["restoreState"] while setting active restore barrier.',
              );
            }
            const stateCheck = validateRestoreState(metaRec.value);
            if (!stateCheck.ok) {
              throw new RecoveryMetadataUnavailableError(
                RECOVERY_METADATA_PAUSED_MESSAGE,
                stateCheck.reason,
              );
            }
            const current = stateCheck.value;
            if (current.activeRestore) {
              throw new Error('Another active restore barrier is already set.');
            }
            if (current.restoreGeneration !== state.restoreGeneration) {
              throw new StaleTabSessionError(undefined, state.restoreGeneration, current.restoreGeneration);
            }
            if (
              !snapRec ||
              snapRec.value.status !== 'READY' ||
              snapRec.value.snapshotId !== snapshotId ||
              snapRec.value.restoreId !== restoreId
            ) {
              throw new Error('Verified READY recovery snapshot is required before setting barrier.');
            }

            await recoveryDb.meta.put({
              key: RECOVERY_META_KEY,
              value: {
                ...current,
                activeRestore: true,
                activeRestoreId: restoreId,
                activeSnapshotId: snapshotId,
                updatedAt: nowUtcIso(),
              },
            });
          },
        );
      } catch (error) {
        if (error instanceof RecoveryMetadataUnavailableError || error instanceof StaleTabSessionError) {
          throw error;
        }
        throw new RestoreExecutionError(
          error instanceof Error
            ? `Failed to commit recovery barrier. Production database was not modified: ${error.message}`
            : 'Failed to commit recovery barrier. Production database was not modified.',
          'PHASE_1_BARRIER',
          restoreId,
          snapshotId,
          false,
          error,
        );
      }

      // PHASE 2 -> PHASE 3 -> ATOMIC FINALIZATION
      return runPhase2Phase3AndFinalize({
        db,
        recoveryDb,
        restoreId,
        snapshotId,
        targetData: plan.data,
        targetCounts: plan.recordCounts,
        isRecoveryReplay: false,
      });
    },
    { allowActiveRestoreBarrier: false },
  );

  options.onAfterFinalize?.(result);
  return result;
}

/**
 * Replays the verified pre-restore recovery snapshot through the exact same
 * Phase 2, Phase 3, and atomic finalization logic.
 */
export async function replayRecoverySnapshot(
  db: SmartSplitBillsDB,
  coordinator: LedgerCoordinator,
  options: ReplayRecoveryOptions,
): Promise<RestoreCompletionResult> {
  if (!options.closeOtherTabsConfirmed) {
    throw new RestorePreconditionError(
      'You must confirm that all other Smart Split Bills tabs, windows, and PWA instances are closed before running recovery.',
    );
  }
  if (!isWebLocksSupported()) {
    throw new WebLocksUnavailableError();
  }

  const result = await coordinator.runExclusiveLedgerOperation(
    'backup.recoveryReplay',
    async ({ state, latestSnapshot, recoveryDb }) => {
      if (!state.activeRestore || !state.activeRestoreId || !state.activeSnapshotId) {
        throw new RestorePreconditionError('No active restore recovery barrier is currently set.');
      }

      const barrierCheck = validateActiveBarrierReference(state, latestSnapshot);
      if (!barrierCheck.ok || !barrierCheck.snapshot) {
        throw new RestoreExecutionError(
          barrierCheck.ok
            ? 'Missing recovery snapshot for replay.'
            : `Recovery snapshot cannot be replayed: ${barrierCheck.reason}`,
          'RECOVERY_REPLAY',
          state.activeRestoreId,
          state.activeSnapshotId,
          true,
        );
      }

      const snapshot = barrierCheck.snapshot;

      // Recompute canonical SHA-256 of the retained recovery snapshot before replaying.
      let computedSha: string;
      try {
        computedSha = await computeRecoverySnapshotChecksum(snapshot);
      } catch (error) {
        throw new RestoreExecutionError(
          error instanceof Error
            ? `Failed to verify recovery snapshot checksum: ${error.message}`
            : 'Failed to verify recovery snapshot checksum.',
          'RECOVERY_REPLAY',
          state.activeRestoreId,
          state.activeSnapshotId,
          true,
          error,
        );
      }

      if (computedSha !== snapshot.integrity.sha256) {
        throw new RestoreExecutionError(
          'Recovery snapshot integrity checksum mismatch. Cannot replay a corrupted snapshot.',
          'RECOVERY_REPLAY',
          state.activeRestoreId,
          state.activeSnapshotId,
          true,
        );
      }

      // Resolve target 9-store v3 data:
      // - For legacy pre-Stage-4 snapshots (sourceDexieSchemaVersion === 2), strictly validate
      //   the raw 7-store v2 payload (rejecting hybrid records) and normalize ONLY AFTER the
      //   original recovery snapshot checksum above has passed.
      // - For current snapshots (sourceDexieSchemaVersion === 3), use the 9-store data directly.
      let targetV3Counts: BackupV3RecordCounts;
      let targetV3Data: BackupV3StoreData;

      if (snapshot.sourceDexieSchemaVersion === 2) {
        const legacyEnvelopeForCheck: BackupEnvelopeV2 = {
          formatId: BACKUP_FORMAT_ID,
          backupSchemaVersion: BACKUP_V2_SCHEMA_VERSION,
          appVersion: snapshot.sourceAppVersion,
          exportedAt: snapshot.createdAt,
          sourcePlatform: 'WEB',
          recordCounts: snapshot.recordCounts,
          data: snapshot.data,
          integrity: {
            algorithm: BACKUP_INTEGRITY_ALGORITHM,
            canonicalization: BACKUP_CANONICALIZATION_ID,
            sha256: '0'.repeat(64),
          },
        };
        const legacyValidation = validateBackupV2Object(legacyEnvelopeForCheck);
        if (!legacyValidation.ok) {
          const firstIssue =
            legacyValidation.issues[0]?.message ?? 'Legacy recovery snapshot failed v2 validation.';
          throw new RestoreExecutionError(
            `Recovery snapshot validation failed before replay. Production database was not modified: ${firstIssue}`,
            'RECOVERY_REPLAY',
            state.activeRestoreId,
            state.activeSnapshotId,
            true,
          );
        }
        const normalizedV3 = normalizeV2EnvelopeToV3(legacyValidation.envelope);
        targetV3Counts = normalizedV3.recordCounts;
        targetV3Data = normalizedV3.data;
      } else {
        targetV3Counts = snapshot.recordCounts;
        targetV3Data = snapshot.data;
      }

      // Build a strict Backup Format v3 envelope containing ONLY the 8 approved
      // Backup v3 fields (zero recovery-only or mutable `status` fields)
      // and compute its SHA-256 using the Backup Format v3 checksum contract.
      const unsignedEnvelope = {
        formatId: BACKUP_FORMAT_ID,
        backupSchemaVersion: BACKUP_V3_SCHEMA_VERSION,
        appVersion: snapshot.sourceAppVersion,
        exportedAt: nowUtcIso(),
        sourcePlatform: 'WEB' as const,
        recordCounts: targetV3Counts,
        data: targetV3Data,
      };
      let envelopeSha256: string;
      try {
        envelopeSha256 = await computeBackupEnvelopeChecksum(unsignedEnvelope);
      } catch (error) {
        throw new RestoreExecutionError(
          error instanceof Error
            ? `Failed to compute Backup Format v3 checksum before replay: ${error.message}`
            : 'Failed to compute Backup Format v3 checksum before replay.',
          'RECOVERY_REPLAY',
          state.activeRestoreId,
          state.activeSnapshotId,
          true,
          error,
        );
      }

      const syntheticEnvelope: BackupEnvelopeV3 = {
        ...unsignedEnvelope,
        integrity: {
          algorithm: BACKUP_INTEGRITY_ALGORITHM,
          canonicalization: BACKUP_CANONICALIZATION_ID,
          sha256: envelopeSha256,
        },
      };

      // Run complete Backup Format v3 validation (schema, field types, duplicate IDs &
      // composite keys, referential integrity, currency/dates/safe integers, split rules,
      // M4 calculateTripBalances invariants, and Stage 3 Cash Pool invariants)
      // BEFORE Phase 2 touches production data.
      const validation = validateBackupV3Object(syntheticEnvelope);
      if (!validation.ok) {
        const firstIssue =
          validation.issues[0]?.message ?? 'Recovery snapshot failed Backup Format v3 validation.';
        throw new RestoreExecutionError(
          `Recovery snapshot validation failed before replay. Production database was not modified: ${firstIssue}`,
          'RECOVERY_REPLAY',
          state.activeRestoreId,
          state.activeSnapshotId,
          true,
        );
      }

      // Independently verify the validated Backup Format v3 envelope checksum (since
      // validateBackupV3Object() is synchronous and checks digest format only).
      let verifiedEnvelopeSha256: string;
      try {
        verifiedEnvelopeSha256 = await computeBackupEnvelopeChecksum(validation.envelope);
      } catch (error) {
        throw new RestoreExecutionError(
          error instanceof Error
            ? `Failed to verify Backup Format v3 checksum before replay: ${error.message}`
            : 'Failed to verify Backup Format v3 checksum before replay.',
          'RECOVERY_REPLAY',
          state.activeRestoreId,
          state.activeSnapshotId,
          true,
          error,
        );
      }

      if (verifiedEnvelopeSha256 !== validation.envelope.integrity.sha256) {
        throw new RestoreExecutionError(
          'Backup Format v3 envelope checksum mismatch before replay. Production database was not modified.',
          'RECOVERY_REPLAY',
          state.activeRestoreId,
          state.activeSnapshotId,
          true,
        );
      }

      return runPhase2Phase3AndFinalize({
        db,
        recoveryDb,
        restoreId: state.activeRestoreId,
        snapshotId: state.activeSnapshotId,
        targetData: validation.envelope.data,
        targetCounts: validation.envelope.recordCounts,
        isRecoveryReplay: true,
      });
    },
    { allowActiveRestoreBarrier: true },
  );

  options.onAfterFinalize?.(result);
  return result;
}
