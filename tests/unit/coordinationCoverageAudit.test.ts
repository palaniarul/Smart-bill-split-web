import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BACKUP_CANONICALIZATION_ID,
  BACKUP_INTEGRITY_ALGORITHM,
} from '../../src/domain/backup/backupV2Types';
import {
  RECOVERY_FORMAT_ID,
  RECOVERY_LATEST_SNAPSHOT_KEY,
  RECOVERY_META_KEY,
  RECOVERY_SCHEMA_VERSION,
  RecoveryMetadataUnavailableError,
  RestoreRecoveryRequiredError,
  WebLocksUnavailableError,
} from '../../src/domain/backup/recoveryTypes';
import { createLedgerCoordinator } from '../../src/data/coordination/ledgerCoordinator';
import {
  createRecoveryDatabase,
  type RecoveryDatabase,
} from '../../src/data/database/recoverySchema';
import {
  createDatabase,
  CURRENT_SCHEMA_VERSION,
  ensureSeedCategories,
  V2_STORES,
  type SmartSplitBillsDB,
} from '../../src/data/database/schema';
import {
  DexieDatabaseHealthRepository,
  DexieExpenseRepository,
  DexieFriendRepository,
  DexieSettlementRepository,
  DexieTripRepository,
} from '../../src/data/repositories/dexieRepositories';
import { DEFAULT_CATEGORIES } from '../../src/domain/entities/types';
import { removeWebLocks } from '../helpers/inMemoryWebLocks';

const EXPECTED_COORDINATED_OPERATIONS = [
  'trip.create',
  'trip.update',
  'friend.create',
  'friend.update',
  'friend.archive',
  'friend.restore',
  'friend.addToTrip',
  'friend.createAndAddToTrip',
  'expense.create',
  'expense.update',
  'expense.softDelete',
  'expense.restore',
  'expense.saveAtomic',
  'settlement.create',
  'settlement.softDelete',
  'settlement.restore',
  'settlement.save',
  'database.ensureSeedCategories',
] as const;

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      out.push(...walkTsFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

const prodDbs: SmartSplitBillsDB[] = [];
const recDbs: RecoveryDatabase[] = [];
let seq = 0;

async function deleteDb(name: string): Promise<void> {
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

afterEach(async () => {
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

describe('M6.3.2 automated mutation coverage audit (all 18 paths)', () => {
  it('verifies statically that all 18 mutation paths use runCoordinatedMutation with zero uncoordinated rw transactions or localStorage reads', () => {
    const repoSource = readFileSync('src/data/repositories/dexieRepositories.ts', 'utf8');
    const schemaSource = readFileSync('src/data/database/schema.ts', 'utf8');
    const combined = `${repoSource}\n${schemaSource}`;

    // Every single one of the 18 named coordinated mutation calls must be present.
    for (const opName of EXPECTED_COORDINATED_OPERATIONS) {
      expect(
        combined,
        `Missing coordinated wrapper for "${opName}"`,
      ).toContain(`runCoordinatedMutation('${opName}'`);
    }
    expect(EXPECTED_COORDINATED_OPERATIONS).toHaveLength(18);

    // Every .transaction('rw', ...) across the entire src/ tree must reside strictly in
    // dexieRepositories.ts (17) or schema.ts (1) — preventing future uncoordinated write paths.
    const srcFiles = walkTsFiles('src');
    let rwCount = 0;
    for (const file of srcFiles) {
      const rel = relative(process.cwd(), file).replace(/\\/g, '/');
      const text = readFileSync(file, 'utf8');
      const matches = text.match(/\.transaction\(\s*['"]rw['"]/g) ?? [];
      if (matches.length > 0) {
        expect(
          ['src/data/repositories/dexieRepositories.ts', 'src/data/database/schema.ts'],
          `Unexpected uncoordinated rw transaction found in ${rel}`,
        ).toContain(rel);
        rwCount += matches.length;
      }
    }
    expect(rwCount).toBe(18);

    // Strictly zero localStorage reads in coordinator or recovery schema.
    const coordSource = readFileSync('src/data/coordination/ledgerCoordinator.ts', 'utf8');
    const recoverySchemaSource = readFileSync('src/data/database/recoverySchema.ts', 'utf8');
    expect(coordSource).not.toContain('localStorage.getItem');
    expect(recoverySchemaSource).not.toContain('localStorage.getItem');

    // Single canonical coordinator file only.
    const coordinatorFiles = srcFiles
      .map((f) => relative(process.cwd(), f).replace(/\\/g, '/'))
      .filter((f) => f.toLowerCase().includes('coordinator'));
    expect(coordinatorFiles).toEqual(['src/data/coordination/ledgerCoordinator.ts']);

    // Production Dexie schema remains v2 with exact 7 approved stores.
    expect(CURRENT_SCHEMA_VERSION).toBe(2);
    expect(Object.keys(V2_STORES).sort()).toEqual([
      'categories',
      'expenseParticipants',
      'expenses',
      'friends',
      'settlements',
      'tripFriends',
      'trips',
    ]);
  });

  it('verifies behaviorally that ALL 18 mutation paths reject on active barrier, missing metadata, and absent Web Locks with zero writes', async () => {
    seq += 1;
    const prodDb = createDatabase(`ssb_audit_prod_${Date.now()}_${seq}`);
    const recoveryDb = createRecoveryDatabase(`ssb_audit_rec_${Date.now()}_${seq}`);
    prodDbs.push(prodDb);
    recDbs.push(recoveryDb);
    await prodDb.open();
    await recoveryDb.open();

    const coordinator = createLedgerCoordinator({ recoveryDb });
    const trips = new DexieTripRepository(prodDb, coordinator);
    const friends = new DexieFriendRepository(prodDb, coordinator);
    const expenses = new DexieExpenseRepository(prodDb, coordinator);
    const settlements = new DexieSettlementRepository(prodDb, coordinator);
    const health = new DexieDatabaseHealthRepository(prodDb, coordinator);

    const invokeAll18 = (): Array<readonly [string, () => Promise<unknown>]> => [
      [
        'trip.create',
        () =>
          trips.create({
            name: 'Goa',
            description: null,
            currencyCode: 'INR',
            currencyExponent: 2,
            startDate: null,
            endDate: null,
          }),
      ],
      [
        'trip.update',
        () =>
          trips.update('t1', {
            name: 'Goa 2',
            description: null,
            currencyCode: 'INR',
            currencyExponent: 2,
            startDate: null,
            endDate: null,
          }),
      ],
      ['friend.create', () => friends.create({ displayName: 'Alice', paymentHandle: null })],
      ['friend.update', () => friends.update('f1', { displayName: 'Alice 2', paymentHandle: null })],
      ['friend.archive', () => friends.archive('f1')],
      ['friend.restore', () => friends.restore('f1')],
      ['friend.addToTrip', () => friends.addToTrip('t1', 'f1')],
      [
        'friend.createAndAddToTrip',
        () => friends.createAndAddToTrip('t1', { displayName: 'Bob', paymentHandle: null }),
      ],
      [
        'expense.create',
        () =>
          expenses.create({
            tripId: 't1',
            description: 'Tea',
            totalAmountMinor: 100,
            currencyCode: 'INR',
            payerFriendId: 'f1',
            expenseDate: '2026-12-01',
            splitMethod: 'EQUAL',
            categoryId: DEFAULT_CATEGORIES[0]!.id,
            notes: null,
            participants: [{ friendId: 'f1', shareAmountMinor: 100 }],
          }),
      ],
      [
        'expense.update',
        () =>
          expenses.update('e1', {
            tripId: 't1',
            description: 'Tea 2',
            totalAmountMinor: 100,
            currencyCode: 'INR',
            payerFriendId: 'f1',
            expenseDate: '2026-12-01',
            splitMethod: 'EQUAL',
            categoryId: DEFAULT_CATEGORIES[0]!.id,
            notes: null,
            participants: [{ friendId: 'f1', shareAmountMinor: 100 }],
          }),
      ],
      ['expense.softDelete', () => expenses.softDelete('e1')],
      ['expense.restore', () => expenses.restore('e1')],
      [
        'expense.saveAtomic',
        () =>
          expenses.saveAtomic({
            expense: {
              id: 'e1',
              tripId: 't1',
              description: 'Tea',
              totalAmountMinor: 100,
              currencyCode: 'INR',
              payerFriendId: 'f1',
              expenseDate: '2026-12-01',
              splitMethod: 'EQUAL',
              categoryId: DEFAULT_CATEGORIES[0]!.id,
              notes: null,
              createdAt: '2026-12-25T00:00:00.000Z',
              updatedAt: '2026-12-25T00:00:00.000Z',
              deletedAt: null,
            },
            participants: [{ id: 'ep1', expenseId: 'e1', friendId: 'f1', shareAmountMinor: 100 }],
          }),
      ],
      [
        'settlement.create',
        () =>
          settlements.create({
            tripId: 't1',
            fromFriendId: 'f2',
            toFriendId: 'f1',
            amountMinor: 50,
            currencyCode: 'INR',
            settlementDate: '2026-12-02',
            paymentMethod: null,
            reference: null,
            notes: null,
          }),
      ],
      ['settlement.softDelete', () => settlements.softDelete('s1')],
      ['settlement.restore', () => settlements.restore('s1')],
      [
        'settlement.save',
        () =>
          settlements.save({
            id: 's1',
            tripId: 't1',
            fromFriendId: 'f2',
            toFriendId: 'f1',
            amountMinor: 50,
            currencyCode: 'INR',
            settlementDate: '2026-12-02',
            paymentMethod: null,
            reference: null,
            notes: null,
            status: 'RECORDED',
            createdAt: '2026-12-25T00:00:00.000Z',
            updatedAt: '2026-12-25T00:00:00.000Z',
            deletedAt: null,
          }),
      ],
      ['database.ensureSeedCategories', () => ensureSeedCategories(prodDb, coordinator)],
    ];

    // 1. Active restore barrier rejects all 18 paths
    await recoveryDb.snapshots.put({
      key: RECOVERY_LATEST_SNAPSHOT_KEY,
      value: {
        recoveryFormatId: RECOVERY_FORMAT_ID,
        recoverySchemaVersion: RECOVERY_SCHEMA_VERSION,
        snapshotId: 'snap_audit',
        restoreId: 'rest_audit',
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
          sha256: 'd'.repeat(64),
        },
      },
    });
    await recoveryDb.meta.put({
      key: RECOVERY_META_KEY,
      value: {
        restoreGeneration: 0,
        activeRestore: true,
        activeRestoreId: 'rest_audit',
        activeSnapshotId: 'snap_audit',
        lastRestoreId: null,
        updatedAt: '2026-12-25T03:00:00.000Z',
      },
    });

    for (const [name, fn] of invokeAll18()) {
      await expect(fn(), `${name} must reject on active barrier`).rejects.toBeInstanceOf(
        RestoreRecoveryRequiredError,
      );
    }

    // Read-only health check remains available during active restore barrier!
    const snapshot = await health.getHealthSnapshot();
    expect(snapshot.counts.trips).toBe(0);

    // 2. Missing recovery metadata rejects all 18 paths
    await recoveryDb.meta.delete(RECOVERY_META_KEY);
    for (const [name, fn] of invokeAll18()) {
      await expect(fn(), `${name} must reject on missing metadata`).rejects.toBeInstanceOf(
        RecoveryMetadataUnavailableError,
      );
    }

    // 3. Absent navigator.locks rejects all 18 paths
    const restoreLocks = removeWebLocks();
    try {
      for (const [name, fn] of invokeAll18()) {
        await expect(fn(), `${name} must reject without Web Locks`).rejects.toBeInstanceOf(
          WebLocksUnavailableError,
        );
      }
    } finally {
      restoreLocks();
    }

    // Confirm zero writes across all 7 production stores.
    expect(await prodDb.trips.count()).toBe(0);
    expect(await prodDb.friends.count()).toBe(0);
    expect(await prodDb.tripFriends.count()).toBe(0);
    expect(await prodDb.categories.count()).toBe(DEFAULT_CATEGORIES.length);
    expect(await prodDb.expenses.count()).toBe(0);
    expect(await prodDb.expenseParticipants.count()).toBe(0);
    expect(await prodDb.settlements.count()).toBe(0);
  });
});
