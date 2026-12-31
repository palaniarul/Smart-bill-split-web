import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BACKUP_CANONICALIZATION_ID,
  BACKUP_INTEGRITY_ALGORITHM,
} from '../../src/domain/backup/backupV2Types';
import {
  LEDGER_MUTATION_LOCK_NAME,
  RECOVERY_FORMAT_ID,
  RECOVERY_LATEST_SNAPSHOT_KEY,
  RECOVERY_META_KEY,
  RECOVERY_METADATA_PAUSED_MESSAGE,
  RECOVERY_SCHEMA_VERSION,
  RecoveryMetadataUnavailableError,
  ReentrantLedgerOperationError,
  RestoreLockBusyError,
  RestoreRecoveryRequiredError,
  StaleTabSessionError,
  WEB_LOCKS_UNAVAILABLE_MESSAGE,
  WebLocksUnavailableError,
  type RecoverySnapshotV1FromDexieV2,
} from '../../src/domain/backup/recoveryTypes';
import {
  createLedgerCoordinator,
  getRestoreGenerationCacheKey,
} from '../../src/data/coordination/ledgerCoordinator';
import {
  createRecoveryDatabase,
  type RecoveryDatabase,
} from '../../src/data/database/recoverySchema';
import { createDatabase, type SmartSplitBillsDB } from '../../src/data/database/schema';
import { DexieTripRepository } from '../../src/data/repositories/dexieRepositories';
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

function setupPair() {
  seq += 1;
  const prodDb = createDatabase(`ssb_coord_prod_${Date.now()}_${seq}`);
  const recoveryDb = createRecoveryDatabase(`ssb_coord_rec_${Date.now()}_${seq}`);
  prodDbs.push(prodDb);
  recDbs.push(recoveryDb);
  const coordinator = createLedgerCoordinator({ recoveryDb });
  const trips = new DexieTripRepository(prodDb, coordinator);
  return { prodDb, recoveryDb, coordinator, trips };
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
      sha256: 'c'.repeat(64),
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

describe('M6.3.2 canonical LedgerCoordinator', () => {
  it('uses shared lock ssb-ledger-mutation for ordinary writes and allows concurrent shared access', async () => {
    const { coordinator } = setupPair();
    await coordinator.initializeMountedGeneration();

    let activeCount = 0;
    let maxConcurrent = 0;

    let releaseBoth!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseBoth = resolve;
    });

    const p1 = coordinator.runCoordinatedMutation('op1', async () => {
      activeCount += 1;
      maxConcurrent = Math.max(maxConcurrent, activeCount);
      await gate;
      activeCount -= 1;
      return 'one';
    });
    const p2 = coordinator.runCoordinatedMutation('op2', async () => {
      activeCount += 1;
      maxConcurrent = Math.max(maxConcurrent, activeCount);
      await gate;
      activeCount -= 1;
      return 'two';
    });

    // Wait briefly so both acquire the shared lock simultaneously.
    await new Promise((r) => setTimeout(r, 20));
    expect(maxConcurrent).toBe(2);
    releaseBoth();

    await expect(Promise.all([p1, p2])).resolves.toEqual(['one', 'two']);
    expect(lockManager.callLog.every((entry) => entry.name === LEDGER_MUTATION_LOCK_NAME)).toBe(true);
    expect(lockManager.callLog.every((entry) => entry.mode === 'shared')).toBe(true);
  });

  it('uses exclusive lock with ifAvailable: true and rejects when busy', async () => {
    const { coordinator } = setupPair();
    await coordinator.initializeMountedGeneration();

    let releaseShared!: () => void;
    const sharedHeld = new Promise<void>((resolve) => {
      releaseShared = resolve;
    });
    const sharedPromise = coordinator.runCoordinatedMutation('hold-shared', async () => {
      await sharedHeld;
    });

    await new Promise((r) => setTimeout(r, 15));

    await expect(
      coordinator.runExclusiveLedgerOperation('exclusive-attempt', async () => 'done'),
    ).rejects.toBeInstanceOf(RestoreLockBusyError);

    releaseShared();
    await sharedPromise;

    const result = await coordinator.runExclusiveLedgerOperation('exclusive-ok', async (ctx) => {
      expect(ctx.state.activeRestore).toBe(false);
      return 'ok';
    });
    expect(result).toBe('ok');
    expect(
      lockManager.callLog.some(
        (entry) =>
          entry.name === LEDGER_MUTATION_LOCK_NAME &&
          entry.mode === 'exclusive' &&
          entry.ifAvailable === true,
      ),
    ).toBe(true);
  });

  it('rejects re-entrant exclusive or coordinated calls inside an active exclusive operation', async () => {
    const { coordinator } = setupPair();
    await coordinator.initializeMountedGeneration();

    await coordinator.runExclusiveLedgerOperation('outer', async () => {
      await expect(
        coordinator.runExclusiveLedgerOperation('inner-exclusive', async () => undefined),
      ).rejects.toBeInstanceOf(ReentrantLedgerOperationError);

      await expect(
        coordinator.runCoordinatedMutation('inner-shared', async () => undefined),
      ).rejects.toBeInstanceOf(ReentrantLedgerOperationError);
    });
  });

  it('rejects stale tab sessions with StaleTabSessionError and performs zero production writes', async () => {
    const { prodDb, recoveryDb, coordinator, trips } = setupPair();
    await prodDb.open();
    await coordinator.initializeMountedGeneration();

    // Advance authoritative generation in recovery DB to simulate another tab completing restore.
    await recoveryDb.meta.put({
      key: RECOVERY_META_KEY,
      value: {
        restoreGeneration: 1,
        activeRestore: false,
        activeRestoreId: null,
        activeSnapshotId: null,
        lastRestoreId: 'rest_99',
        updatedAt: '2026-12-25T03:10:00.000Z',
      },
    });

    await expect(
      trips.create({
        name: 'Blocked Trip',
        description: null,
        currencyCode: 'INR',
        currencyExponent: 2,
        startDate: '2026-12-01',
        endDate: '2026-12-02',
      }),
    ).rejects.toBeInstanceOf(StaleTabSessionError);

    expect(await prodDb.trips.count()).toBe(0);
  });

  it('rejects ordinary writes when activeRestore barrier is set and permits exclusive recovery only with opt-in', async () => {
    const { prodDb, recoveryDb, coordinator, trips } = setupPair();
    await prodDb.open();
    await recoveryDb.open();

    await recoveryDb.snapshots.put({
      key: RECOVERY_LATEST_SNAPSHOT_KEY,
      value: makeSnapshot({ status: 'FAILED' }),
    });
    await recoveryDb.meta.put({
      key: RECOVERY_META_KEY,
      value: {
        restoreGeneration: 0,
        activeRestore: true,
        activeRestoreId: 'rest_1',
        activeSnapshotId: 'snap_1',
        lastRestoreId: null,
        updatedAt: '2026-12-25T03:10:00.000Z',
      },
    });

    await expect(
      trips.create({
        name: 'Barrier Trip',
        description: null,
        currencyCode: 'INR',
        currencyExponent: 2,
        startDate: null,
        endDate: null,
      }),
    ).rejects.toBeInstanceOf(RestoreRecoveryRequiredError);

    expect(await prodDb.trips.count()).toBe(0);

    // Default exclusive op also rejects active barrier
    await expect(
      coordinator.runExclusiveLedgerOperation('normal-exclusive', async () => 'nope'),
    ).rejects.toBeInstanceOf(RestoreRecoveryRequiredError);

    // Recovery exclusive op opts in explicitly and receives the validated snapshot
    const recovered = await coordinator.runExclusiveLedgerOperation(
      'recovery-replay',
      async (ctx) => ctx.latestSnapshot?.snapshotId,
      { allowActiveRestoreBarrier: true },
    );
    expect(recovered).toBe('snap_1');
  });

  it('fails closed on missing or corrupt recovery metadata and NEVER falls back to localStorage', async () => {
    const { prodDb, recoveryDb, trips } = setupPair();
    await prodDb.open();
    await recoveryDb.open();

    // Populate localStorage cache with a seemingly valid generation — must be ignored!
    localStorage.setItem(getRestoreGenerationCacheKey(recoveryDb.name), '0');

    // Missing metadata
    await recoveryDb.meta.delete(RECOVERY_META_KEY);
    await expect(
      trips.create({
        name: 'Missing Meta Trip',
        description: null,
        currencyCode: 'INR',
        currencyExponent: 2,
        startDate: null,
        endDate: null,
      }),
    ).rejects.toMatchObject({
      name: 'RecoveryMetadataUnavailableError',
      message: RECOVERY_METADATA_PAUSED_MESSAGE,
    });
    expect(await prodDb.trips.count()).toBe(0);
    // Confirm missing metadata was NOT silently recreated.
    expect(await recoveryDb.meta.get(RECOVERY_META_KEY)).toBeUndefined();

    // Corrupt metadata
    await recoveryDb.meta.put({
      key: RECOVERY_META_KEY,
      value: { bad: true } as never,
    });
    await expect(
      trips.create({
        name: 'Corrupt Meta Trip',
        description: null,
        currencyCode: 'INR',
        currencyExponent: 2,
        startDate: null,
        endDate: null,
      }),
    ).rejects.toBeInstanceOf(RecoveryMetadataUnavailableError);
    expect(await prodDb.trips.count()).toBe(0);
  });

  it('fails closed when navigator.locks is unavailable with zero fallback lock and zero production writes', async () => {
    const { prodDb, coordinator, trips } = setupPair();
    await prodDb.open();

    const restoreLocks = removeWebLocks();
    try {
      expect(coordinator.isWebLocksSupported()).toBe(false);

      await expect(
        trips.create({
          name: 'No Locks Trip',
          description: null,
          currencyCode: 'INR',
          currencyExponent: 2,
          startDate: null,
          endDate: null,
        }),
      ).rejects.toMatchObject({
        name: 'WebLocksUnavailableError',
        message: WEB_LOCKS_UNAVAILABLE_MESSAGE,
      });

      await expect(
        coordinator.runExclusiveLedgerOperation('no-locks-exclusive', async () => 'nope'),
      ).rejects.toBeInstanceOf(WebLocksUnavailableError);

      expect(await prodDb.trips.count()).toBe(0);
    } finally {
      restoreLocks();
    }
  });
});
