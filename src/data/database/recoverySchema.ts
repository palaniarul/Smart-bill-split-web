/**
 * Separate Recovery Database schema for Smart Split Bills (M6.3.2 — Rev 3).
 *
 * Database name: `smart-split-bills-recovery-db`
 * Independent recovery schema version: `1`
 *
 * Strict initialization & fail-closed rules:
 * - First-time inactive `meta['restoreState']` initialization occurs ONLY inside `on('populate')`.
 * - Missing, corrupt, or invalid metadata on an existing recovery database is NEVER
 *   automatically recreated or silently repaired — callers must fail closed.
 * - Never falls back to `localStorage` as authoritative metadata.
 */

import Dexie, { type Table } from 'dexie';
import {
  createInitialRestoreState,
  RECOVERY_DATABASE_NAME,
  RECOVERY_LATEST_SNAPSHOT_KEY,
  RECOVERY_META_KEY,
  RECOVERY_METADATA_PAUSED_MESSAGE,
  RECOVERY_SCHEMA_VERSION,
  RecoveryMetadataUnavailableError,
  validateActiveBarrierReference,
  validateRestoreState,
  type RecoverySnapshotV1,
  type RestoreState,
} from '../../domain/backup/recoveryTypes';

export const DEFAULT_RECOVERY_DATABASE_NAME = RECOVERY_DATABASE_NAME;
export const CURRENT_RECOVERY_SCHEMA_VERSION = RECOVERY_SCHEMA_VERSION;

export const RECOVERY_V1_STORES = {
  meta: 'key',
  snapshots: 'key',
} as const;

export interface RecoveryMetaRecord {
  readonly key: typeof RECOVERY_META_KEY;
  readonly value: RestoreState;
}

export interface RecoverySnapshotRecord {
  readonly key: typeof RECOVERY_LATEST_SNAPSHOT_KEY;
  readonly value: RecoverySnapshotV1;
}

export class RecoveryDatabase extends Dexie {
  meta!: Table<RecoveryMetaRecord, string>;
  snapshots!: Table<RecoverySnapshotRecord, string>;

  constructor(databaseName: string = DEFAULT_RECOVERY_DATABASE_NAME) {
    super(databaseName);

    this.version(CURRENT_RECOVERY_SCHEMA_VERSION).stores(RECOVERY_V1_STORES);

    // ONLY first-time creation initializes `meta['restoreState']`.
    // Missing or corrupt metadata on an existing database is NEVER recreated.
    this.on('populate', async (tx) => {
      await tx.table('meta').add({
        key: RECOVERY_META_KEY,
        value: createInitialRestoreState(),
      });
    });
  }
}

export function createRecoveryDatabase(
  databaseName: string = DEFAULT_RECOVERY_DATABASE_NAME,
): RecoveryDatabase {
  return new RecoveryDatabase(databaseName);
}

export interface AuthoritativeRecoveryState {
  readonly state: RestoreState;
  readonly latestSnapshot: RecoverySnapshotV1 | undefined;
}

/**
 * Strictly opens (if needed), reads, and validates authoritative recovery metadata
 * in a single read-only transaction. Fails closed on ANY error, missing record,
 * corrupt shape, or inconsistent active-barrier snapshot reference.
 */
export async function readAuthoritativeRecoveryState(
  recoveryDb: RecoveryDatabase,
): Promise<AuthoritativeRecoveryState> {
  try {
    if (!recoveryDb.isOpen()) {
      await recoveryDb.open();
    }
  } catch (error) {
    throw new RecoveryMetadataUnavailableError(
      RECOVERY_METADATA_PAUSED_MESSAGE,
      error instanceof Error ? `Recovery database open failed: ${error.message}` : 'Recovery database open failed.',
    );
  }

  let metaRecord: RecoveryMetaRecord | undefined;
  let snapshotRecord: RecoverySnapshotRecord | undefined;
  try {
    const result = await recoveryDb.transaction(
      'r',
      [recoveryDb.meta, recoveryDb.snapshots],
      async () => {
        const [meta, snapshot] = await Promise.all([
          recoveryDb.meta.get(RECOVERY_META_KEY),
          recoveryDb.snapshots.get(RECOVERY_LATEST_SNAPSHOT_KEY),
        ]);
        return { meta, snapshot };
      },
    );
    metaRecord = result.meta;
    snapshotRecord = result.snapshot;
  } catch (error) {
    throw new RecoveryMetadataUnavailableError(
      RECOVERY_METADATA_PAUSED_MESSAGE,
      error instanceof Error ? `Recovery metadata read failed: ${error.message}` : 'Recovery metadata read failed.',
    );
  }

  if (!metaRecord) {
    throw new RecoveryMetadataUnavailableError(
      RECOVERY_METADATA_PAUSED_MESSAGE,
      'Missing meta["restoreState"] record in recovery database.',
    );
  }

  const stateResult = validateRestoreState(metaRecord.value);
  if (!stateResult.ok) {
    throw new RecoveryMetadataUnavailableError(
      RECOVERY_METADATA_PAUSED_MESSAGE,
      stateResult.reason,
    );
  }

  const state = stateResult.value;
  if (state.activeRestore) {
    const barrierCheck = validateActiveBarrierReference(state, snapshotRecord?.value);
    if (!barrierCheck.ok) {
      throw new RecoveryMetadataUnavailableError(
        RECOVERY_METADATA_PAUSED_MESSAGE,
        barrierCheck.reason,
      );
    }
    return {
      state,
      latestSnapshot: barrierCheck.snapshot,
    };
  }

  return {
    state,
    latestSnapshot: snapshotRecord?.value,
  };
}
