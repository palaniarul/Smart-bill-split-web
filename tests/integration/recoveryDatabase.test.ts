import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BACKUP_CANONICALIZATION_ID,
  BACKUP_INTEGRITY_ALGORITHM,
} from '../../src/domain/backup/backupV2Types';
import {
  RECOVERY_DATABASE_NAME,
  RECOVERY_FORMAT_ID,
  RECOVERY_LATEST_SNAPSHOT_KEY,
  RECOVERY_META_KEY,
  RECOVERY_METADATA_PAUSED_MESSAGE,
  RECOVERY_SCHEMA_VERSION,
  RecoveryMetadataUnavailableError,
  type RecoverySnapshotV1FromDexieV2,
} from '../../src/domain/backup/recoveryTypes';
import {
  createRecoveryDatabase,
  readAuthoritativeRecoveryState,
  type RecoveryDatabase,
} from '../../src/data/database/recoverySchema';

let seq = 0;
const openedDbs: RecoveryDatabase[] = [];

function createTempRecoveryDb(name?: string): RecoveryDatabase {
  seq += 1;
  const db = createRecoveryDatabase(name ?? `ssb_recovery_test_${Date.now()}_${seq}`);
  openedDbs.push(db);
  return db;
}

function makeSnapshot(
  overrides: Partial<RecoverySnapshotV1FromDexieV2> = {},
): RecoverySnapshotV1FromDexieV2 {
  return {
    recoveryFormatId: RECOVERY_FORMAT_ID,
    recoverySchemaVersion: RECOVERY_SCHEMA_VERSION,
    snapshotId: 'snap_1',
    restoreId: 'rest_1',
    createdAt: '2026-12-25T03:00:00.000Z',
    sourceAppVersion: '0.0.0',
    sourceDexieSchemaVersion: 2,
    status: 'READY',
    recordCounts: {
      categories: 0,
      trips: 0,
      friends: 0,
      tripFriends: 0,
      expenses: 0,
      expenseParticipants: 0,
      settlements: 0,
    },
    data: {
      categories: [],
      trips: [],
      friends: [],
      tripFriends: [],
      expenses: [],
      expenseParticipants: [],
      settlements: [],
    },
    integrity: {
      algorithm: BACKUP_INTEGRITY_ALGORITHM,
      canonicalization: BACKUP_CANONICALIZATION_ID,
      sha256: 'b'.repeat(64),
    },
    ...overrides,
  };
}

async function deleteDb(name: string): Promise<void> {
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

afterEach(async () => {
  vi.restoreAllMocks();
  localStorage.clear();
  while (openedDbs.length > 0) {
    const db = openedDbs.pop()!;
    const name = db.name;
    db.close();
    await deleteDb(name);
  }
});

describe('M6.3.2 RecoveryDatabase foundation', () => {
  it('uses canonical DB name smart-split-bills-recovery-db, schema v1, and populates initial inactive metadata once', async () => {
    const defaultDb = createTempRecoveryDb(RECOVERY_DATABASE_NAME);
    expect(defaultDb.name).toBe('smart-split-bills-recovery-db');
    expect(defaultDb.verno || RECOVERY_SCHEMA_VERSION).toBe(1);

    const initial = await readAuthoritativeRecoveryState(defaultDb);
    expect(initial.state.restoreGeneration).toBe(0);
    expect(initial.state.activeRestore).toBe(false);
    expect(initial.state.activeRestoreId).toBeNull();
    expect(initial.state.activeSnapshotId).toBeNull();
    expect(initial.state.lastRestoreId).toBeNull();
    expect(initial.latestSnapshot).toBeUndefined();

    // Update generation, close, and reopen — existing metadata must be preserved.
    await defaultDb.meta.put({
      key: RECOVERY_META_KEY,
      value: {
        ...initial.state,
        restoreGeneration: 2,
        lastRestoreId: 'rest_prev',
      },
    });
    defaultDb.close();

    const reopened = createRecoveryDatabase(RECOVERY_DATABASE_NAME);
    openedDbs.push(reopened);
    const afterReopen = await readAuthoritativeRecoveryState(reopened);
    expect(afterReopen.state.restoreGeneration).toBe(2);
    expect(afterReopen.state.lastRestoreId).toBe('rest_prev');
  });

  it('never silently recreates deleted metadata on an existing recovery database', async () => {
    const db = createTempRecoveryDb();
    const name = db.name;
    await db.open();
    await db.meta.delete(RECOVERY_META_KEY);
    db.close();

    const reopened = createRecoveryDatabase(name);
    openedDbs.push(reopened);

    await expect(readAuthoritativeRecoveryState(reopened)).rejects.toMatchObject({
      name: 'RecoveryMetadataUnavailableError',
      message: RECOVERY_METADATA_PAUSED_MESSAGE,
    });

    // Confirm metadata was NOT recreated.
    const raw = await reopened.meta.get(RECOVERY_META_KEY);
    expect(raw).toBeUndefined();
  });

  it('fails closed on corrupt metadata and never repairs it', async () => {
    const db = createTempRecoveryDb();
    await db.open();
    await db.meta.put({
      key: RECOVERY_META_KEY,
      value: { restoreGeneration: 'corrupt' } as never,
    });

    await expect(readAuthoritativeRecoveryState(db)).rejects.toBeInstanceOf(
      RecoveryMetadataUnavailableError,
    );

    const raw = await db.meta.get(RECOVERY_META_KEY);
    expect(raw?.value).toEqual({ restoreGeneration: 'corrupt' });
  });

  it('fails closed when active barrier references a missing, mismatched, or COMPLETED snapshot', async () => {
    const db = createTempRecoveryDb();
    await db.open();

    // Missing snapshot
    await db.meta.put({
      key: RECOVERY_META_KEY,
      value: {
        restoreGeneration: 1,
        activeRestore: true,
        activeRestoreId: 'rest_1',
        activeSnapshotId: 'snap_1',
        lastRestoreId: null,
        updatedAt: '2026-12-25T03:00:00.000Z',
      },
    });
    await expect(readAuthoritativeRecoveryState(db)).rejects.toBeInstanceOf(
      RecoveryMetadataUnavailableError,
    );

    // Mismatched snapshot ID
    await db.snapshots.put({
      key: RECOVERY_LATEST_SNAPSHOT_KEY,
      value: makeSnapshot({ snapshotId: 'snap_wrong' }),
    });
    await expect(readAuthoritativeRecoveryState(db)).rejects.toBeInstanceOf(
      RecoveryMetadataUnavailableError,
    );

    // COMPLETED snapshot while barrier is active
    await db.snapshots.put({
      key: RECOVERY_LATEST_SNAPSHOT_KEY,
      value: makeSnapshot({ status: 'COMPLETED' }),
    });
    await expect(readAuthoritativeRecoveryState(db)).rejects.toBeInstanceOf(
      RecoveryMetadataUnavailableError,
    );

    // Valid FAILED snapshot passes authoritative validation and is returned
    const failedSnap = makeSnapshot({ status: 'FAILED' });
    await db.snapshots.put({
      key: RECOVERY_LATEST_SNAPSHOT_KEY,
      value: failedSnap,
    });
    const valid = await readAuthoritativeRecoveryState(db);
    expect(valid.state.activeRestore).toBe(true);
    expect(valid.latestSnapshot?.snapshotId).toBe('snap_1');
    expect(valid.latestSnapshot?.status).toBe('FAILED');
  });

  it('fails closed when recovery DB open fails even if localStorage cache is populated', async () => {
    const db = createTempRecoveryDb();
    localStorage.setItem(`ssb:cache:restoreGeneration:${db.name}`, '0');
    vi.spyOn(db, 'open').mockRejectedValue(new Error('IndexedDB unavailable'));

    await expect(readAuthoritativeRecoveryState(db)).rejects.toMatchObject({
      name: 'RecoveryMetadataUnavailableError',
      message: RECOVERY_METADATA_PAUSED_MESSAGE,
    });
  });
});
