import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportBackupV3, serializeBackupV3ForDownload } from '../../src/data/backup/backupExporter';
import { prepareBackupImportFromText } from '../../src/data/backup/backupImporter';
import * as checksumModule from '../../src/data/backup/checksum';
import {
  computeRecoverySnapshotChecksum,
  executeFullReplacementRestore,
  RecoverySnapshotVerificationError,
  replayRecoverySnapshot,
  RESTORE_CONFIRMATION_PHRASE,
  RestoreExecutionError,
  RestorePreconditionError,
} from '../../src/data/backup/restoreService';
import {
  createLedgerCoordinator,
  getRestoreGenerationCacheKey,
} from '../../src/data/coordination/ledgerCoordinator';
import {
  createRecoveryDatabase,
  type RecoveryDatabase,
} from '../../src/data/database/recoverySchema';
import {
  createDatabase,
  ensureSeedCategories,
  type SmartSplitBillsDB,
} from '../../src/data/database/schema';
import { DexieTripRepository } from '../../src/data/repositories/dexieRepositories';
import {
  BACKUP_CANONICALIZATION_ID,
  BACKUP_FORMAT_ID,
  BACKUP_INTEGRITY_ALGORITHM,
  BACKUP_V2_SCHEMA_VERSION,
  type BackupEnvelopeV2,
} from '../../src/domain/backup/backupV2Types';
import {
  RECOVERY_FORMAT_ID,
  RECOVERY_LATEST_SNAPSHOT_KEY,
  RECOVERY_META_KEY,
  RECOVERY_SCHEMA_VERSION,
  RestoreLockBusyError,
  RestoreRecoveryRequiredError,
  StaleTabSessionError,
  WebLocksUnavailableError,
  type RecoverySnapshotV1FromDexieV2,
} from '../../src/domain/backup/recoveryTypes';
import { DEFAULT_CATEGORIES } from '../../src/domain/entities/types';
import {
  createInMemoryLockManager,
  installInMemoryWebLocks,
  removeWebLocks,
  type InMemoryLockManager,
} from '../helpers/inMemoryWebLocks';

let seq = 0;
const prodDbs: SmartSplitBillsDB[] = [];
const recDbs: RecoveryDatabase[] = [];
let lockManager: InMemoryLockManager;

function setupEnv() {
  seq += 1;
  const prodDb = createDatabase(`ssb_m633_prod_${Date.now()}_${seq}`);
  const recoveryDb = createRecoveryDatabase(`ssb_m633_rec_${Date.now()}_${seq}`);
  prodDbs.push(prodDb);
  recDbs.push(recoveryDb);
  const coordinator = createLedgerCoordinator({ recoveryDb });
  const trips = new DexieTripRepository(prodDb, coordinator);
  return { prodDb, recoveryDb, coordinator, trips };
}

async function seedSourceLedger(
  db: SmartSplitBillsDB,
  coordinator: ReturnType<typeof createLedgerCoordinator>,
): Promise<void> {
  await ensureSeedCategories(db, coordinator);
  const ts = '2026-12-25T03:00:00.000Z';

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
      await db.categories.add({
        id: 'cat_custom_ferry',
        name: 'Ferry',
        iconKey: 'ship',
        sortOrder: 99,
        isDefault: false,
      });
      await db.trips.bulkAdd([
        {
          id: 'trip_goa',
          name: 'Goa',
          description: 'Beach',
          currencyCode: 'INR',
          currencyExponent: 2,
          startDate: '2026-12-01',
          endDate: '2026-12-05',
          createdAt: ts,
          updatedAt: ts,
          archivedAt: null,
        },
        {
          id: 'trip_old',
          name: 'Archived Tokyo',
          description: null,
          currencyCode: 'JPY',
          currencyExponent: 0,
          startDate: null,
          endDate: null,
          createdAt: ts,
          updatedAt: ts,
          archivedAt: '2026-11-01T00:00:00.000Z',
        },
      ]);
      await db.friends.bulkAdd([
        { id: 'f_a', displayName: 'Alice', paymentHandle: 'alice@upi', createdAt: ts, updatedAt: ts, archivedAt: null },
        { id: 'f_b', tripId: 'trip_goa', displayName: 'Bob', paymentHandle: null, createdAt: ts, updatedAt: ts, archivedAt: '2026-12-10T00:00:00.000Z' },
        { id: 'f_c', displayName: 'Charlie', paymentHandle: null, createdAt: ts, updatedAt: ts, archivedAt: null },
      ]);
      await db.tripFriends.bulkAdd([
        { id: 'tf_1', tripId: 'trip_goa', friendId: 'f_a', createdAt: ts, updatedAt: ts, archivedAt: null },
        { id: 'tf_2', tripId: 'trip_goa', friendId: 'f_b', createdAt: ts, updatedAt: ts, archivedAt: null },
        { id: 'tf_3', tripId: 'trip_goa', friendId: 'f_c', createdAt: ts, updatedAt: ts, archivedAt: null },
      ]);
      await db.expenses.bulkAdd([
        {
          id: 'exp_1',
          tripId: 'trip_goa',
          description: 'Ferry tickets',
          totalAmountMinor: 100, // EQUAL 34, 33, 33
          currencyCode: 'INR',
          payerFriendId: 'f_a',
          expenseDate: '2026-12-02',
          splitMethod: 'EQUAL',
          paymentMode: null,
          categoryId: 'cat_custom_ferry',
          notes: 'Round trip',
          createdAt: ts,
          updatedAt: ts,
          deletedAt: null,
        },
        {
          id: 'exp_del',
          tripId: 'trip_goa',
          description: 'Deleted snack',
          totalAmountMinor: 50,
          currencyCode: 'INR',
          payerFriendId: 'f_c',
          expenseDate: '2026-12-03',
          splitMethod: 'EQUAL',
          paymentMode: null,
          categoryId: DEFAULT_CATEGORIES[0]!.id,
          notes: null,
          createdAt: ts,
          updatedAt: ts,
          deletedAt: '2026-12-04T00:00:00.000Z',
        },
      ]);
      await db.expenseParticipants.bulkAdd([
        { id: 'ep_1', expenseId: 'exp_1', friendId: 'f_a', shareAmountMinor: 34 },
        { id: 'ep_2', expenseId: 'exp_1', friendId: 'f_b', shareAmountMinor: 33 },
        { id: 'ep_3', expenseId: 'exp_1', friendId: 'f_c', shareAmountMinor: 33 },
        { id: 'ep_4', expenseId: 'exp_del', friendId: 'f_c', shareAmountMinor: 50 },
      ]);
      await db.settlements.bulkAdd([
        {
          id: 'set_1',
          tripId: 'trip_goa',
          fromFriendId: 'f_c',
          toFriendId: 'f_a',
          amountMinor: 33,
          currencyCode: 'INR',
          settlementDate: '2026-12-04',
          paymentMethod: 'UPI',
          reference: 'REF123',
          notes: null,
          status: 'RECORDED',
          createdAt: ts,
          updatedAt: ts,
          deletedAt: null,
        },
        {
          id: 'set_del',
          tripId: 'trip_goa',
          fromFriendId: 'f_b',
          toFriendId: 'f_a',
          amountMinor: 10,
          currencyCode: 'INR',
          settlementDate: '2026-12-04',
          paymentMethod: null,
          reference: null,
          notes: null,
          status: 'RECORDED',
          createdAt: ts,
          updatedAt: ts,
          deletedAt: '2026-12-05T00:00:00.000Z',
        },
      ]);
      await db.cashPoolContributions.bulkAdd([
        {
          id: 'cpc_1',
          tripId: 'trip_goa',
          friendId: 'f_b',
          amountMinor: 500,
          currencyCode: 'INR',
          contributionDate: '2026-12-01',
          paymentMethod: 'CASH',
          notes: 'Goa pool',
          createdAt: ts,
          updatedAt: ts,
          deletedAt: null,
        },
        {
          id: 'cpc_del',
          tripId: 'trip_goa',
          friendId: 'f_c',
          amountMinor: 200,
          currencyCode: 'INR',
          contributionDate: '2026-12-01',
          paymentMethod: 'UPI',
          notes: null,
          createdAt: ts,
          updatedAt: ts,
          deletedAt: '2026-12-02T00:00:00.000Z',
        },
      ]);
      await db.expenseFundingAllocations.bulkAdd([
        {
          id: 'efa_1',
          expenseId: 'exp_1',
          tripId: 'trip_goa',
          sourceType: 'FRIEND_POOL',
          contributorFriendId: 'f_b',
          amountMinor: 40,
          paymentMode: 'CASH',
          createdAt: ts,
          updatedAt: ts,
        },
        {
          id: 'efa_2',
          expenseId: 'exp_1',
          tripId: 'trip_goa',
          sourceType: 'FRIEND_POOL',
          contributorFriendId: 'f_b',
          amountMinor: 25,
          paymentMode: 'UPI',
          createdAt: ts,
          updatedAt: ts,
        },
        {
          id: 'efa_3',
          expenseId: 'exp_1',
          tripId: 'trip_goa',
          sourceType: 'PERSONAL',
          contributorFriendId: null,
          amountMinor: 35,
          paymentMode: 'CREDIT_CARD',
          createdAt: ts,
          updatedAt: ts,
        },
      ]);
    },
  );
}

type BackupV2UnsignedEnvelope = Omit<BackupEnvelopeV2, 'integrity'>;

async function buildSignedLegacyV2Backup(): Promise<BackupEnvelopeV2> {
  const ts = '2026-12-25T03:00:00.000Z';
  const unsigned: BackupV2UnsignedEnvelope = {
    formatId: BACKUP_FORMAT_ID,
    backupSchemaVersion: BACKUP_V2_SCHEMA_VERSION,
    appVersion: '0.0.0',
    exportedAt: '2026-12-25T03:30:00.000Z',
    sourcePlatform: 'WEB',
    recordCounts: {
      categories: 1,
      trips: 1,
      friends: 2,
      tripFriends: 2,
      expenses: 1,
      expenseParticipants: 2,
      settlements: 0,
    },
    data: {
      categories: [{ id: 'cat_food', name: 'Food & Dining', iconKey: 'utensils', sortOrder: 0, isDefault: true }],
      trips: [
        {
          id: 'trip_v2',
          name: 'Legacy V2 Trip',
          description: null,
          currencyCode: 'INR',
          currencyExponent: 2,
          startDate: '2026-12-01',
          endDate: '2026-12-03',
          createdAt: ts,
          updatedAt: ts,
          archivedAt: null,
        },
      ],
      friends: [
        { id: 'f_v2_a', displayName: 'Alice', paymentHandle: null, createdAt: ts, updatedAt: ts, archivedAt: null },
        { id: 'f_v2_b', displayName: 'Bob', paymentHandle: null, createdAt: ts, updatedAt: ts, archivedAt: null },
      ],
      tripFriends: [
        { id: 'tf_v2_1', tripId: 'trip_v2', friendId: 'f_v2_a', createdAt: ts, updatedAt: ts, archivedAt: null },
        { id: 'tf_v2_2', tripId: 'trip_v2', friendId: 'f_v2_b', createdAt: ts, updatedAt: ts, archivedAt: null },
      ],
      expenses: [
        {
          id: 'exp_v2_1',
          tripId: 'trip_v2',
          description: 'Legacy lunch',
          totalAmountMinor: 100,
          currencyCode: 'INR',
          payerFriendId: 'f_v2_a',
          expenseDate: '2026-12-01',
          splitMethod: 'EQUAL',
          categoryId: 'cat_food',
          notes: null,
          createdAt: ts,
          updatedAt: ts,
          deletedAt: null,
        },
      ],
      expenseParticipants: [
        { id: 'ep_v2_1', expenseId: 'exp_v2_1', friendId: 'f_v2_a', shareAmountMinor: 50 },
        { id: 'ep_v2_2', expenseId: 'exp_v2_1', friendId: 'f_v2_b', shareAmountMinor: 50 },
      ],
      settlements: [],
    },
  };
  const sha256 = await checksumModule.computeBackupEnvelopeChecksum(unsigned);
  return {
    ...unsigned,
    integrity: {
      algorithm: BACKUP_INTEGRITY_ALGORITHM,
      canonicalization: BACKUP_CANONICALIZATION_ID,
      sha256,
    },
  };
}

async function buildSignedLegacyV2Snapshot(): Promise<RecoverySnapshotV1FromDexieV2> {
  const backup = await buildSignedLegacyV2Backup();
  const unsigned: Omit<RecoverySnapshotV1FromDexieV2, 'integrity'> = {
    recoveryFormatId: RECOVERY_FORMAT_ID,
    recoverySchemaVersion: RECOVERY_SCHEMA_VERSION,
    snapshotId: 'snap_legacy_v2',
    restoreId: 'rest_legacy_v2',
    createdAt: '2026-12-25T03:45:00.000Z',
    sourceAppVersion: '0.0.0',
    sourceDexieSchemaVersion: 2,
    status: 'FAILED',
    recordCounts: backup.recordCounts,
    data: backup.data,
  };
  const sha256 = await computeRecoverySnapshotChecksum({
    ...unsigned,
    integrity: {
      algorithm: BACKUP_INTEGRITY_ALGORITHM,
      canonicalization: BACKUP_CANONICALIZATION_ID,
      sha256: '0'.repeat(64),
    },
  });
  return {
    ...unsigned,
    integrity: {
      algorithm: BACKUP_INTEGRITY_ALGORITHM,
      canonicalization: BACKUP_CANONICALIZATION_ID,
      sha256,
    },
  };
}

async function buildPlanFromDb(db: SmartSplitBillsDB) {
  const envelope = await exportBackupV3(db, { exportedAt: '2026-12-25T03:30:00.000Z' });
  const text = serializeBackupV3ForDownload(envelope);
  const prepared = await prepareBackupImportFromText(text);
  if (!prepared.ok) {
    throw new Error(`Expected valid backup plan: ${JSON.stringify(prepared.issues)}`);
  }
  return { envelope, text, plan: prepared.plan };
}

async function deleteDb(name: string): Promise<void> {
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

beforeEach(() => {
  localStorage.clear();
  lockManager = createInMemoryLockManager();
  installInMemoryWebLocks(lockManager);
});

afterEach(async () => {
  vi.restoreAllMocks();
  localStorage.clear();
  while (prodDbs.length > 0) {
    const db = prodDbs.pop()!;
    const name = db.name;
    db.close();
    await deleteDb(name);
  }
  while (recDbs.length > 0) {
    const db = recDbs.pop()!;
    const name = db.name;
    db.close();
    await deleteDb(name);
  }
});

describe('M6.3.3 safe full-replacement restore & recovery replay', () => {
  it('performs full 9-store export -> modify -> restore round-trip, finalizes atomically, increments generation, and rejects stale tab writes', async () => {
    const { prodDb, recoveryDb, coordinator, trips } = setupEnv();
    await seedSourceLedger(prodDb, coordinator);
    await coordinator.initializeMountedGeneration();

    const { envelope, plan } = await buildPlanFromDb(prodDb);

    // Mutate production ledger after backup so restore demonstrably replaces everything.
    const extraTrip = await trips.create({
      name: 'Post-backup Trip',
      description: null,
      currencyCode: 'USD',
      currencyExponent: 2,
      startDate: '2026-12-20',
      endDate: '2026-12-21',
    });
    expect(extraTrip.name).toBe('Post-backup Trip');
    expect(await prodDb.trips.count()).toBe(3);

    const onAfterFinalize = vi.fn();
    const result = await executeFullReplacementRestore(prodDb, coordinator, plan, {
      confirmationText: RESTORE_CONFIRMATION_PHRASE,
      closeOtherTabsConfirmed: true,
      onAfterFinalize,
    });

    expect(result.restoreGeneration).toBe(1);
    expect(result.isRecoveryReplay).toBe(false);
    expect(onAfterFinalize).toHaveBeenCalledTimes(1);

    // All 9 stores restored with exact fidelity (including archived, soft-deleted, custom category, legacy Friend.tripId, cash pool).
    const afterRestore = await exportBackupV3(prodDb, { exportedAt: '2026-12-25T03:30:00.000Z' });
    expect(afterRestore.integrity.sha256).toBe(envelope.integrity.sha256);
    expect(afterRestore.recordCounts).toEqual(envelope.recordCounts);
    expect(afterRestore.data.friends.find((f) => f.id === 'f_b')?.tripId).toBe('trip_goa');
    expect(afterRestore.data.categories.some((c) => c.id === 'cat_custom_ferry')).toBe(true);
    expect(afterRestore.data.cashPoolContributions).toHaveLength(2);
    expect(afterRestore.data.expenseFundingAllocations).toHaveLength(3);

    // Recovery DB finalized atomically: barrier cleared, generation incremented, snapshot COMPLETED.
    const metaRec = await recoveryDb.meta.get(RECOVERY_META_KEY);
    const snapRec = await recoveryDb.snapshots.get(RECOVERY_LATEST_SNAPSHOT_KEY);
    expect(metaRec?.value.restoreGeneration).toBe(1);
    expect(metaRec?.value.activeRestore).toBe(false);
    expect(metaRec?.value.activeRestoreId).toBeNull();
    expect(metaRec?.value.activeSnapshotId).toBeNull();
    expect(metaRec?.value.lastRestoreId).toBe(result.restoreId);
    expect(snapRec?.value.status).toBe('COMPLETED');
    expect(snapRec?.value.snapshotId).toBe(result.snapshotId);
    expect(snapRec?.value.recordCounts.trips).toBe(3); // Pre-restore snapshot captured the 3 trips!

    // localStorage cache mirror updated strictly after finalization.
    expect(localStorage.getItem(getRestoreGenerationCacheKey(recoveryDb.name))).toBe('1');

    // Old coordinator (mounted at generation 0) is rejected as stale on subsequent writes.
    await expect(
      trips.create({
        name: 'Stale Write',
        description: null,
        currencyCode: 'INR',
        currencyExponent: 2,
        startDate: null,
        endDate: null,
      }),
    ).rejects.toBeInstanceOf(StaleTabSessionError);
    expect(await prodDb.trips.count()).toBe(2);
  });

  it('enforces user confirmation preconditions, Web Locks availability, and exclusive lock contention before touching DB', async () => {
    const { prodDb, coordinator, trips } = setupEnv();
    await seedSourceLedger(prodDb, coordinator);
    const { plan } = await buildPlanFromDb(prodDb);
    await coordinator.initializeMountedGeneration();

    await expect(
      executeFullReplacementRestore(prodDb, coordinator, plan, {
        confirmationText: 'REPLACE',
        closeOtherTabsConfirmed: false,
      }),
    ).rejects.toBeInstanceOf(RestorePreconditionError);

    for (const badPhrase of ['', 'replace', 'DELETE', 'REPLACE ']) {
      await expect(
        executeFullReplacementRestore(prodDb, coordinator, plan, {
          confirmationText: badPhrase,
          closeOtherTabsConfirmed: true,
        }),
      ).rejects.toBeInstanceOf(RestorePreconditionError);
    }

    // Absent Web Locks fails closed.
    const restoreLocks = removeWebLocks();
    try {
      await expect(
        executeFullReplacementRestore(prodDb, coordinator, plan, {
          confirmationText: 'REPLACE',
          closeOtherTabsConfirmed: true,
        }),
      ).rejects.toBeInstanceOf(WebLocksUnavailableError);

      await expect(
        replayRecoverySnapshot(prodDb, coordinator, { closeOtherTabsConfirmed: true }),
      ).rejects.toBeInstanceOf(WebLocksUnavailableError);
    } finally {
      restoreLocks();
    }

    // Multi-tab contention: shared lock held blocks exclusive restore immediately.
    let releaseShared!: () => void;
    const gate = new Promise<void>((r) => {
      releaseShared = r;
    });
    const hold = coordinator.runCoordinatedMutation('other-tab-write', async () => {
      await gate;
    });
    await new Promise((r) => setTimeout(r, 15));

    await expect(
      executeFullReplacementRestore(prodDb, coordinator, plan, {
        confirmationText: 'REPLACE',
        closeOtherTabsConfirmed: true,
      }),
    ).rejects.toBeInstanceOf(RestoreLockBusyError);

    releaseShared();
    await hold;
    expect(lockManager.callLog.some((e) => e.mode === 'exclusive' && e.ifAvailable === true && !e.granted)).toBe(true);
    expect(await trips.listAll()).toHaveLength(2);
  });

  it('aborts cleanly before barrier or Phase 2 on snapshot checksum mismatch, count mismatch, or quota failure', async () => {
    const { prodDb, recoveryDb, coordinator } = setupEnv();
    await seedSourceLedger(prodDb, coordinator);
    const { plan } = await buildPlanFromDb(prodDb);
    await coordinator.initializeMountedGeneration();

    // 1. QuotaExceededError on snapshot persist
    const putSpy = vi
      .spyOn(recoveryDb.snapshots, 'put')
      .mockRejectedValueOnce(new DOMException('Quota exceeded', 'QuotaExceededError'));
    await expect(
      executeFullReplacementRestore(prodDb, coordinator, plan, {
        confirmationText: 'REPLACE',
        closeOtherTabsConfirmed: true,
      }),
    ).rejects.toMatchObject({
      name: 'RestoreExecutionError',
      phase: 'PHASE_1_SNAPSHOT',
      barrierRetained: false,
    });
    putSpy.mockRestore();

    // 2. Read-back checksum mismatch (call 1 = coordinator pre-flight read, call 2 = Phase 1B read-back)
    const origGet = recoveryDb.snapshots.get.bind(recoveryDb.snapshots);
    let checksumGetCalls = 0;
    const checksumSpy = vi
      .spyOn(recoveryDb.snapshots, 'get')
      .mockImplementation((async (key: Parameters<typeof origGet>[0]) => {
        checksumGetCalls += 1;
        const rec = await origGet(key);
        if (!rec || checksumGetCalls !== 2) return rec;
        return {
          ...rec,
          value: {
            ...rec.value,
            integrity: { ...rec.value.integrity, sha256: '0'.repeat(64) },
          },
        };
      }) as typeof origGet);
    await expect(
      executeFullReplacementRestore(prodDb, coordinator, plan, {
        confirmationText: 'REPLACE',
        closeOtherTabsConfirmed: true,
      }),
    ).rejects.toBeInstanceOf(RecoverySnapshotVerificationError);
    expect(checksumGetCalls).toBeGreaterThanOrEqual(2);
    checksumSpy.mockRestore();

    // 3. Read-back count mismatch (call 1 = coordinator pre-flight read, call 2 = Phase 1B read-back)
    let countGetCalls = 0;
    const countSpy = vi
      .spyOn(recoveryDb.snapshots, 'get')
      .mockImplementation((async (key: Parameters<typeof origGet>[0]) => {
        countGetCalls += 1;
        const rec = await origGet(key);
        if (!rec || countGetCalls !== 2) return rec;
        return {
          ...rec,
          value: {
            ...rec.value,
            recordCounts: { ...rec.value.recordCounts, trips: 999 },
          },
        };
      }) as typeof origGet);
    await expect(
      executeFullReplacementRestore(prodDb, coordinator, plan, {
        confirmationText: 'REPLACE',
        closeOtherTabsConfirmed: true,
      }),
    ).rejects.toBeInstanceOf(RecoverySnapshotVerificationError);
    expect(countGetCalls).toBeGreaterThanOrEqual(2);
    countSpy.mockRestore();

    // Barrier remains inactive and production DB is untouched.
    const meta = await recoveryDb.meta.get(RECOVERY_META_KEY);
    expect(meta?.value.activeRestore).toBe(false);
    expect(meta?.value.restoreGeneration).toBe(0);
    expect(await prodDb.trips.count()).toBe(2);
  });

  it('rolls back Phase 2 transaction atomically, retains barrier + FAILED snapshot, blocks writes, and succeeds via recovery replay', async () => {
    const { prodDb, recoveryDb, coordinator, trips } = setupEnv();
    await seedSourceLedger(prodDb, coordinator);
    await coordinator.initializeMountedGeneration();

    const { plan } = await buildPlanFromDb(prodDb);
    const preRestoreTrip = await trips.create({
      name: 'Keep Me Safe',
      description: null,
      currencyCode: 'EUR',
      currencyExponent: 2,
      startDate: '2026-12-22',
      endDate: '2026-12-24',
    });
    expect(await prodDb.trips.count()).toBe(3);

    // Inject failure mid-Phase 2 after clears and earlier bulkAdds.
    const origBulkAdd = prodDb.settlements.bulkAdd.bind(prodDb.settlements);
    const bulkSpy = vi
      .spyOn(prodDb.settlements, 'bulkAdd')
      .mockRejectedValueOnce(new Error('Simulated IndexedDB write failure'));

    await expect(
      executeFullReplacementRestore(prodDb, coordinator, plan, {
        confirmationText: 'REPLACE',
        closeOtherTabsConfirmed: true,
      }),
    ).rejects.toMatchObject({
      name: 'RestoreExecutionError',
      phase: 'PHASE_2_REPLACE',
      barrierRetained: true,
    });
    bulkSpy.mockImplementation(origBulkAdd);

    // Production transaction rolled back atomically: all 3 trips still exist!
    expect(await prodDb.trips.count()).toBe(3);
    expect((await prodDb.trips.get(preRestoreTrip.id))?.name).toBe('Keep Me Safe');

    // Barrier stays active and snapshot is preserved with status FAILED.
    const metaAfterFail = await recoveryDb.meta.get(RECOVERY_META_KEY);
    const snapAfterFail = await recoveryDb.snapshots.get(RECOVERY_LATEST_SNAPSHOT_KEY);
    expect(metaAfterFail?.value.activeRestore).toBe(true);
    expect(metaAfterFail?.value.restoreGeneration).toBe(0);
    expect(snapAfterFail?.value.status).toBe('FAILED');
    expect(snapAfterFail?.value.recordCounts.trips).toBe(3);

    // Ordinary writes are strictly blocked while recovery is required.
    await expect(
      trips.create({
        name: 'Must Be Blocked',
        description: null,
        currencyCode: 'INR',
        currencyExponent: 2,
        startDate: null,
        endDate: null,
      }),
    ).rejects.toBeInstanceOf(RestoreRecoveryRequiredError);

    // Replay recovery snapshot succeeds, clears barrier, increments generation, and marks COMPLETED.
    const replayResult = await replayRecoverySnapshot(prodDb, coordinator, {
      closeOtherTabsConfirmed: true,
    });
    expect(replayResult.isRecoveryReplay).toBe(true);
    expect(replayResult.restoreGeneration).toBe(1);
    expect(await prodDb.trips.count()).toBe(3);
    expect((await prodDb.trips.get(preRestoreTrip.id))?.name).toBe('Keep Me Safe');

    const metaAfterReplay = await recoveryDb.meta.get(RECOVERY_META_KEY);
    const snapAfterReplay = await recoveryDb.snapshots.get(RECOVERY_LATEST_SNAPSHOT_KEY);
    expect(metaAfterReplay?.value.activeRestore).toBe(false);
    expect(metaAfterReplay?.value.activeRestoreId).toBeNull();
    expect(metaAfterReplay?.value.activeSnapshotId).toBeNull();
    expect(metaAfterReplay?.value.restoreGeneration).toBe(1);
    expect(snapAfterReplay?.value.status).toBe('COMPLETED');
  });

  it('retains barrier and does not increment generation on Phase 3 verification failure or finalization failure', async () => {
    const { prodDb, recoveryDb, coordinator } = setupEnv();
    await seedSourceLedger(prodDb, coordinator);
    await coordinator.initializeMountedGeneration();
    const { plan } = await buildPlanFromDb(prodDb);

    // 1. Force Phase 3 verification failure by returning a corrupt expense share during post-restore read.
    const origToArray = prodDb.expenseParticipants.toArray.bind(prodDb.expenseParticipants);
    let callIdx = 0;
    const phase3Spy = vi
      .spyOn(prodDb.expenseParticipants, 'toArray')
      .mockImplementation((async () => {
        callIdx += 1;
        const rows = await origToArray();
        // Call 1 = Phase 1 snapshot capture; Call 2 = Phase 3 independent verification.
        if (callIdx === 2) {
          return rows.map((row, idx) =>
            idx === 0 ? { ...row, shareAmountMinor: row.shareAmountMinor + 1 } : row,
          );
        }
        return rows;
      }) as typeof origToArray);

    await expect(
      executeFullReplacementRestore(prodDb, coordinator, plan, {
        confirmationText: 'REPLACE',
        closeOtherTabsConfirmed: true,
      }),
    ).rejects.toMatchObject({
      name: 'RestoreExecutionError',
      phase: 'PHASE_3_VERIFY',
      barrierRetained: true,
    });
    phase3Spy.mockRestore();

    const metaAfterP3 = await recoveryDb.meta.get(RECOVERY_META_KEY);
    expect(metaAfterP3?.value.activeRestore).toBe(true);
    expect(metaAfterP3?.value.restoreGeneration).toBe(0);

    // 2. Now simulate finalization failure during recovery replay.
    const origMetaPut = recoveryDb.meta.put.bind(recoveryDb.meta);
    const finalizeSpy = vi
      .spyOn(recoveryDb.meta, 'put')
      .mockRejectedValueOnce(new Error('Finalization write failed'));

    await expect(
      replayRecoverySnapshot(prodDb, coordinator, { closeOtherTabsConfirmed: true }),
    ).rejects.toMatchObject({
      name: 'RestoreExecutionError',
      phase: 'FINALIZE',
      barrierRetained: true,
    });
    finalizeSpy.mockImplementation(origMetaPut);

    const metaAfterFinFail = await recoveryDb.meta.get(RECOVERY_META_KEY);
    expect(metaAfterFinFail?.value.activeRestore).toBe(true);
    expect(metaAfterFinFail?.value.restoreGeneration).toBe(0);
    expect(localStorage.getItem(getRestoreGenerationCacheKey(recoveryDb.name))).toBe('0');

    // Subsequent clean replay succeeds!
    const ok = await replayRecoverySnapshot(prodDb, coordinator, {
      closeOtherTabsConfirmed: true,
    });
    expect(ok.restoreGeneration).toBe(1);
    expect((await recoveryDb.meta.get(RECOVERY_META_KEY))?.value.activeRestore).toBe(false);
  });

  it('rejects recovery replay when retained snapshot is missing, tampered, or mismatched', async () => {
    const { prodDb, recoveryDb, coordinator } = setupEnv();
    await seedSourceLedger(prodDb, coordinator);
    const { plan } = await buildPlanFromDb(prodDb);
    await coordinator.initializeMountedGeneration();

    // Create an active barrier with a valid snapshot by failing Phase 2 once.
    const bulkSpy = vi
      .spyOn(prodDb.settlements, 'bulkAdd')
      .mockRejectedValueOnce(new Error('Fail Phase 2'));
    await expect(
      executeFullReplacementRestore(prodDb, coordinator, plan, {
        confirmationText: 'REPLACE',
        closeOtherTabsConfirmed: true,
      }),
    ).rejects.toBeInstanceOf(RestoreExecutionError);
    bulkSpy.mockRestore();

    const savedSnap = (await recoveryDb.snapshots.get(RECOVERY_LATEST_SNAPSHOT_KEY))!;
    if (savedSnap.value.sourceDexieSchemaVersion !== 3) {
      throw new Error('Expected sourceDexieSchemaVersion === 3 snapshot');
    }

    // Verify helper computes valid checksum initially
    expect(await computeRecoverySnapshotChecksum(savedSnap.value)).toBe(
      savedSnap.value.integrity.sha256,
    );

    // Tamper with snapshot payload — replay must reject and keep barrier intact.
    await recoveryDb.snapshots.put({
      key: RECOVERY_LATEST_SNAPSHOT_KEY,
      value: {
        ...savedSnap.value,
        data: {
          ...savedSnap.value.data,
          trips: savedSnap.value.data.trips.map((t, i) =>
            i === 0 ? { ...t, name: 'Tampered Trip' } : t,
          ),
        },
      },
    });
    await expect(
      replayRecoverySnapshot(prodDb, coordinator, { closeOtherTabsConfirmed: true }),
    ).rejects.toMatchObject({
      name: 'RestoreExecutionError',
      phase: 'RECOVERY_REPLAY',
      barrierRetained: true,
    });

    // Delete snapshot — replay must fail closed.
    await recoveryDb.snapshots.delete(RECOVERY_LATEST_SNAPSHOT_KEY);
    await expect(
      replayRecoverySnapshot(prodDb, coordinator, { closeOtherTabsConfirmed: true }),
    ).rejects.toMatchObject({
      name: 'RecoveryMetadataUnavailableError',
    });

    expect((await recoveryDb.meta.get(RECOVERY_META_KEY))?.value.activeRestore).toBe(true);
  });

  it('runs full Backup Format v3 validation before Phase 2 on recovery replay even with matching SHA-256', async () => {
    const { prodDb, recoveryDb, coordinator } = setupEnv();
    await seedSourceLedger(prodDb, coordinator);
    const { plan } = await buildPlanFromDb(prodDb);
    await coordinator.initializeMountedGeneration();

    // Activate barrier with a valid retained snapshot via a forced Phase 2 failure.
    const bulkSpy = vi
      .spyOn(prodDb.settlements, 'bulkAdd')
      .mockRejectedValueOnce(new Error('Fail Phase 2 to activate barrier'));
    await expect(
      executeFullReplacementRestore(prodDb, coordinator, plan, {
        confirmationText: 'REPLACE',
        closeOtherTabsConfirmed: true,
      }),
    ).rejects.toBeInstanceOf(RestoreExecutionError);
    bulkSpy.mockRestore();

    const baselineProd = await exportBackupV3(prodDb, { exportedAt: '2026-12-25T03:30:00.000Z' });
    const baseMeta = (await recoveryDb.meta.get(RECOVERY_META_KEY))!.value;
    const baseSnap = (await recoveryDb.snapshots.get(RECOVERY_LATEST_SNAPSHOT_KEY))!.value;
    if (baseSnap.sourceDexieSchemaVersion !== 3) {
      throw new Error('Expected sourceDexieSchemaVersion === 3 snapshot');
    }
    expect(baseMeta.activeRestore).toBe(true);

    async function writeResignedSnapshot(mutated: typeof baseSnap): Promise<void> {
      const sha256 = await computeRecoverySnapshotChecksum(mutated);
      await recoveryDb.snapshots.put({
        key: RECOVERY_LATEST_SNAPSHOT_KEY,
        value: {
          ...mutated,
          integrity: { ...mutated.integrity, sha256 },
        },
      });
    }

    const cases: ReadonlyArray<{
      readonly name: string;
      readonly messageMatch: RegExp;
      readonly prepare: () => Promise<void>;
    }> = [
      {
        name: 'invalid record structure (extra field) with valid SHA-256',
        messageMatch: /validation failed before replay/i,
        prepare: async () => {
          const mutated = structuredClone(baseSnap) as unknown as {
            data: { trips: Array<Record<string, unknown>> };
          } & typeof baseSnap;
          mutated.data.trips[0]!['unexpectedExtraField'] = 'bad';
          await writeResignedSnapshot(mutated);
        },
      },
      {
        name: 'broken referential integrity with valid SHA-256',
        messageMatch: /validation failed before replay/i,
        prepare: async () => {
          const exp = baseSnap.data.expenses.find((e) => e.id === 'exp_1')!;
          await writeResignedSnapshot({
            ...baseSnap,
            data: {
              ...baseSnap.data,
              expenses: baseSnap.data.expenses.map((e) =>
                e.id === exp.id ? { ...e, categoryId: 'cat_missing_nonexistent' } : e,
              ),
            },
          });
        },
      },
      {
        name: 'invalid EQUAL split shares with valid SHA-256',
        messageMatch: /validation failed before replay/i,
        prepare: async () => {
          await writeResignedSnapshot({
            ...baseSnap,
            data: {
              ...baseSnap.data,
              expenseParticipants: baseSnap.data.expenseParticipants.map((ep) =>
                ep.id === 'ep_1' ? { ...ep, shareAmountMinor: ep.shareAmountMinor + 1 } : ep,
              ),
            },
          });
        },
      },
      {
        name: 'financial balance invariant failure (safe-integer sum overflow) with valid SHA-256',
        messageMatch: /validation failed before replay/i,
        prepare: async () => {
          const mutated = structuredClone(baseSnap);
          const ts = '2026-12-25T03:00:00.000Z';
          const overflowExpenses = [
            {
              id: 'exp_ovf_1',
              tripId: 'trip_goa',
              description: 'Overflow 1',
              totalAmountMinor: Number.MAX_SAFE_INTEGER,
              currencyCode: 'INR',
              payerFriendId: 'f_a',
              expenseDate: '2026-12-02',
              splitMethod: 'EQUAL' as const,
              paymentMode: null,
              categoryId: DEFAULT_CATEGORIES[0]!.id,
              notes: null,
              createdAt: ts,
              updatedAt: ts,
              deletedAt: null,
            },
            {
              id: 'exp_ovf_2',
              tripId: 'trip_goa',
              description: 'Overflow 2',
              totalAmountMinor: Number.MAX_SAFE_INTEGER,
              currencyCode: 'INR',
              payerFriendId: 'f_a',
              expenseDate: '2026-12-02',
              splitMethod: 'EQUAL' as const,
              paymentMode: null,
              categoryId: DEFAULT_CATEGORIES[0]!.id,
              notes: null,
              createdAt: ts,
              updatedAt: ts,
              deletedAt: null,
            },
          ];
          const overflowParticipants = [
            { id: 'ep_ovf_1', expenseId: 'exp_ovf_1', friendId: 'f_b', shareAmountMinor: Number.MAX_SAFE_INTEGER },
            { id: 'ep_ovf_2', expenseId: 'exp_ovf_2', friendId: 'f_b', shareAmountMinor: Number.MAX_SAFE_INTEGER },
          ];
          const expenses = [...mutated.data.expenses, ...overflowExpenses];
          const expenseParticipants = [...mutated.data.expenseParticipants, ...overflowParticipants];
          await writeResignedSnapshot({
            ...mutated,
            recordCounts: {
              ...mutated.recordCounts,
              expenses: expenses.length,
              expenseParticipants: expenseParticipants.length,
            },
            data: {
              ...mutated.data,
              expenses,
              expenseParticipants,
            },
          });
        },
      },
      {
        name: 'invalid Cash Pool state (negative derived pool balance) with valid SHA-256',
        messageMatch: /validation failed before replay/i,
        prepare: async () => {
          await writeResignedSnapshot({
            ...baseSnap,
            data: {
              ...baseSnap.data,
              cashPoolContributions: baseSnap.data.cashPoolContributions.map((c) =>
                c.id === 'cpc_1' ? { ...c, amountMinor: 10 } : c,
              ),
            },
          });
        },
      },
      {
        name: 'duplicate D3 Option B FRIEND_POOL allocation mode with valid SHA-256',
        messageMatch: /validation failed before replay/i,
        prepare: async () => {
          await writeResignedSnapshot({
            ...baseSnap,
            data: {
              ...baseSnap.data,
              expenseFundingAllocations: baseSnap.data.expenseFundingAllocations.map((a) =>
                a.id === 'efa_2' ? { ...a, paymentMode: 'CASH' as const } : a,
              ),
            },
          });
        },
      },
      {
        name: 'checksum mismatch',
        messageMatch: /checksum mismatch/i,
        prepare: async () => {
          // Intentionally keep old integrity.sha256.
          await recoveryDb.snapshots.put({
            key: RECOVERY_LATEST_SNAPSHOT_KEY,
            value: {
              ...baseSnap,
              data: {
                ...baseSnap.data,
                trips: baseSnap.data.trips.map((t, i) =>
                  i === 0 ? { ...t, name: 'Corrupted Name Without Resign' } : t,
                ),
              },
            },
          });
        },
      },
    ];

    for (const testCase of cases) {
      await testCase.prepare();

      const txSpy = vi.spyOn(prodDb, 'transaction');
      let thrown: unknown;
      try {
        await replayRecoverySnapshot(prodDb, coordinator, { closeOtherTabsConfirmed: true });
      } catch (err) {
        thrown = err;
      }

      const rwCalls = txSpy.mock.calls.filter((call) => call[0] === 'rw');
      txSpy.mockRestore();

      expect(thrown, testCase.name).toBeInstanceOf(RestoreExecutionError);
      const execErr = thrown as RestoreExecutionError;
      expect(execErr.phase, testCase.name).toBe('RECOVERY_REPLAY');
      expect(execErr.barrierRetained, testCase.name).toBe(true);
      expect(execErr.message, testCase.name).toMatch(testCase.messageMatch);
      expect(rwCalls, `${testCase.name}: must not start Phase 2 rw transaction`).toHaveLength(0);

      // Production DB must remain byte-for-byte untouched.
      const afterFailProd = await exportBackupV3(prodDb, { exportedAt: '2026-12-25T03:30:00.000Z' });
      expect(afterFailProd.integrity.sha256, testCase.name).toBe(baselineProd.integrity.sha256);

      // Active barrier metadata must remain intact and generation unchanged.
      const metaAfter = (await recoveryDb.meta.get(RECOVERY_META_KEY))!.value;
      expect(metaAfter.activeRestore, testCase.name).toBe(true);
      expect(metaAfter.activeRestoreId, testCase.name).toBe(baseMeta.activeRestoreId);
      expect(metaAfter.activeSnapshotId, testCase.name).toBe(baseMeta.activeSnapshotId);
      expect(metaAfter.restoreGeneration, testCase.name).toBe(0);
    }
  });

  it('uses distinct recovery snapshot and Backup Format v3 envelope checksum contracts with zero recovery-only fields in Backup v3 digest', async () => {
    const { prodDb, recoveryDb, coordinator } = setupEnv();
    await seedSourceLedger(prodDb, coordinator);
    const { plan } = await buildPlanFromDb(prodDb);
    await coordinator.initializeMountedGeneration();

    const bulkSpy = vi
      .spyOn(prodDb.settlements, 'bulkAdd')
      .mockRejectedValueOnce(new Error('Fail Phase 2 to activate barrier'));
    await expect(
      executeFullReplacementRestore(prodDb, coordinator, plan, {
        confirmationText: 'REPLACE',
        closeOtherTabsConfirmed: true,
      }),
    ).rejects.toBeInstanceOf(RestoreExecutionError);
    bulkSpy.mockRestore();

    const baselineProd = await exportBackupV3(prodDb, { exportedAt: '2026-12-25T03:30:00.000Z' });
    const baseMeta = (await recoveryDb.meta.get(RECOVERY_META_KEY))!.value;
    const baseSnap = (await recoveryDb.snapshots.get(RECOVERY_LATEST_SNAPSHOT_KEY))!.value;

    // 1. Recovery snapshot checksum ignores mutable status (`READY` vs `FAILED`).
    const shaFailed = await computeRecoverySnapshotChecksum({ ...baseSnap, status: 'FAILED' });
    const shaReady = await computeRecoverySnapshotChecksum({ ...baseSnap, status: 'READY' });
    expect(shaFailed).toBe(baseSnap.integrity.sha256);
    expect(shaReady).toBe(baseSnap.integrity.sha256);

    // 2. Capture inputs passed to computeBackupEnvelopeChecksum during replay:
    //    - Must NOT equal recovery snapshot checksum.
    //    - Must NOT contain any recovery-only or mutable `status` keys.
    //    - First call hashes unsigned 7-key envelope; second call re-verifies validated 8-key envelope.
    const capturedInputs: Array<Record<string, unknown>> = [];
    const origCompute = checksumModule.computeBackupEnvelopeChecksum;
    const envSpy = vi
      .spyOn(checksumModule, 'computeBackupEnvelopeChecksum')
      .mockImplementation(async (env) => {
        capturedInputs.push({ ...(env as Record<string, unknown>) });
        return origCompute(env);
      });

    // Inject a mismatch on the 2nd (post-validateBackupV3Object verification) call:
    // must reject before Phase 2, make zero prod 'rw' writes, and retain barrier.
    const txSpy = vi.spyOn(prodDb, 'transaction');
    let replayCalls = 0;
    envSpy.mockImplementation(async (env) => {
      replayCalls += 1;
      capturedInputs.push({ ...(env as Record<string, unknown>) });
      const realDigest = await origCompute(env);
      if (replayCalls === 2) {
        return 'f'.repeat(64);
      }
      return realDigest;
    });

    await expect(
      replayRecoverySnapshot(prodDb, coordinator, { closeOtherTabsConfirmed: true }),
    ).rejects.toMatchObject({
      name: 'RestoreExecutionError',
      phase: 'RECOVERY_REPLAY',
      barrierRetained: true,
      message: expect.stringMatching(/Backup Format v3 envelope checksum mismatch/i),
    });

    const rwCalls = txSpy.mock.calls.filter((call) => call[0] === 'rw');
    txSpy.mockRestore();
    envSpy.mockRestore();

    expect(rwCalls).toHaveLength(0);
    expect(capturedInputs).toHaveLength(2);
    const forbiddenRecoveryKeys = [
      'recoveryFormatId',
      'recoverySchemaVersion',
      'snapshotId',
      'restoreId',
      'createdAt',
      'sourceAppVersion',
      'sourceDexieSchemaVersion',
      'status',
    ];
    for (const input of capturedInputs) {
      for (const forbidden of forbiddenRecoveryKeys) {
        expect(Object.prototype.hasOwnProperty.call(input, forbidden)).toBe(false);
      }
    }
    expect(Object.keys(capturedInputs[0]!).sort()).toEqual([
      'appVersion',
      'backupSchemaVersion',
      'data',
      'exportedAt',
      'formatId',
      'recordCounts',
      'sourcePlatform',
    ]);
    expect(Object.keys(capturedInputs[1]!).sort()).toEqual([
      'appVersion',
      'backupSchemaVersion',
      'data',
      'exportedAt',
      'formatId',
      'integrity',
      'recordCounts',
      'sourcePlatform',
    ]);

    // Digest produced for Backup v3 envelope differs from recovery snapshot SHA-256.
    const backupV3Digest = await origCompute(capturedInputs[0]!);
    expect(backupV3Digest).not.toBe(baseSnap.integrity.sha256);

    // Production DB untouched and barrier still active.
    const afterFailProd = await exportBackupV3(prodDb, { exportedAt: '2026-12-25T03:30:00.000Z' });
    expect(afterFailProd.integrity.sha256).toBe(baselineProd.integrity.sha256);
    const metaAfter = (await recoveryDb.meta.get(RECOVERY_META_KEY))!.value;
    expect(metaAfter.activeRestore).toBe(true);
    expect(metaAfter.activeRestoreId).toBe(baseMeta.activeRestoreId);
    expect(metaAfter.activeSnapshotId).toBe(baseMeta.activeSnapshotId);
    expect(metaAfter.restoreGeneration).toBe(0);

    // Clean replay now succeeds end-to-end.
    const ok = await replayRecoverySnapshot(prodDb, coordinator, { closeOtherTabsConfirmed: true });
    expect(ok.isRecoveryReplay).toBe(true);
    expect(ok.restoreGeneration).toBe(1);
    expect((await recoveryDb.meta.get(RECOVERY_META_KEY))!.value.activeRestore).toBe(false);
  });

  it('restores a legacy Backup v2 over a Dexie v3 ledger and clears all pre-existing Cash Pool rows', async () => {
    const { prodDb, coordinator } = setupEnv();
    await seedSourceLedger(prodDb, coordinator);
    await coordinator.initializeMountedGeneration();

    expect(await prodDb.cashPoolContributions.count()).toBe(2);
    expect(await prodDb.expenseFundingAllocations.count()).toBe(3);

    const legacyV2 = await buildSignedLegacyV2Backup();
    const prepared = await prepareBackupImportFromText(JSON.stringify(legacyV2));
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    expect(prepared.plan.backupSchemaVersion).toBe(2);
    expect(prepared.plan.normalizedFromVersion).toBe(2);
    expect(prepared.plan.sha256).toBe(legacyV2.integrity.sha256);

    const result = await executeFullReplacementRestore(prodDb, coordinator, prepared.plan, {
      confirmationText: RESTORE_CONFIRMATION_PHRASE,
      closeOtherTabsConfirmed: true,
    });
    expect(result.restoreGeneration).toBe(1);

    expect(await prodDb.trips.count()).toBe(1);
    expect((await prodDb.trips.get('trip_v2'))?.name).toBe('Legacy V2 Trip');
    expect((await prodDb.expenses.get('exp_v2_1'))?.paymentMode).toBeNull();
    expect(await prodDb.cashPoolContributions.count()).toBe(0);
    expect(await prodDb.expenseFundingAllocations.count()).toBe(0);
  });

  it('replays a pre-Stage-4 sourceDexieSchemaVersion: 2 recovery snapshot after verifying its original v2 checksum and clears orphaned Cash Pool rows', async () => {
    const { prodDb, recoveryDb, coordinator } = setupEnv();
    await seedSourceLedger(prodDb, coordinator);
    await coordinator.initializeMountedGeneration();

    const baselineProd = await exportBackupV3(prodDb, { exportedAt: '2026-12-25T03:30:00.000Z' });
    const legacySnap = await buildSignedLegacyV2Snapshot();

    await recoveryDb.snapshots.put({
      key: RECOVERY_LATEST_SNAPSHOT_KEY,
      value: {
        ...legacySnap,
        data: {
          ...legacySnap.data,
          trips: legacySnap.data.trips.map((t) => ({ ...t, name: 'Tampered Legacy' })),
        },
      },
    });
    await recoveryDb.meta.put({
      key: RECOVERY_META_KEY,
      value: {
        restoreGeneration: 0,
        activeRestore: true,
        activeRestoreId: legacySnap.restoreId,
        activeSnapshotId: legacySnap.snapshotId,
        lastRestoreId: null,
        updatedAt: '2026-12-25T03:45:00.000Z',
      },
    });

    // Tampered v2 snapshot MUST fail original checksum verification before normalization & zero prod writes.
    await expect(
      replayRecoverySnapshot(prodDb, coordinator, { closeOtherTabsConfirmed: true }),
    ).rejects.toMatchObject({
      name: 'RestoreExecutionError',
      phase: 'RECOVERY_REPLAY',
      barrierRetained: true,
      message: expect.stringMatching(/checksum mismatch/i),
    });
    const afterTamper = await exportBackupV3(prodDb, { exportedAt: '2026-12-25T03:30:00.000Z' });
    expect(afterTamper.integrity.sha256).toBe(baselineProd.integrity.sha256);

    // Valid v2 snapshot normalizes to v3, replaces all 9 stores, clears orphaned Cash Pool rows, and clears barrier.
    await recoveryDb.snapshots.put({
      key: RECOVERY_LATEST_SNAPSHOT_KEY,
      value: legacySnap,
    });
    const ok = await replayRecoverySnapshot(prodDb, coordinator, { closeOtherTabsConfirmed: true });
    expect(ok.isRecoveryReplay).toBe(true);
    expect(ok.restoreGeneration).toBe(1);
    expect(await prodDb.trips.count()).toBe(1);
    expect((await prodDb.expenses.get('exp_v2_1'))?.paymentMode).toBeNull();
    expect(await prodDb.cashPoolContributions.count()).toBe(0);
    expect(await prodDb.expenseFundingAllocations.count()).toBe(0);
    expect((await recoveryDb.meta.get(RECOVERY_META_KEY))?.value.activeRestore).toBe(false);
  });
});
