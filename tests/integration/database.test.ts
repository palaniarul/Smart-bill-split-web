import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES } from '../../src/domain/entities/types';
import {
  CURRENT_SCHEMA_VERSION,
  SCHEMA_MIGRATIONS,
  V1_STORES,
  V2_STORES,
  createDatabase,
  ensureSeedCategories,
  type SmartSplitBillsDB,
} from '../../src/data/database/schema';
import {
  DexieCategoryRepository,
  DexieDatabaseHealthRepository,
} from '../../src/data/repositories/dexieRepositories';

const createdDbNames: string[] = [];

function nextDbName(): string {
  const name = `ssb-db-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  createdDbNames.push(name);
  return name;
}

afterEach(async () => {
  while (createdDbNames.length > 0) {
    const name = createdDbNames.pop();
    if (name) {
      await Dexie.delete(name);
    }
  }
});

describe('M1/M2 Dexie database foundation & migrations', () => {
  it('opens production v2 schema with all 7 stores and seeds default categories', async () => {
    const db: SmartSplitBillsDB = createDatabase(nextDbName());
    const healthRepo = new DexieDatabaseHealthRepository(db);
    const categoryRepo = new DexieCategoryRepository(db);

    const snapshot = await healthRepo.getHealthSnapshot();
    expect(snapshot.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(CURRENT_SCHEMA_VERSION).toBe(2);
    expect(SCHEMA_MIGRATIONS.map((entry) => entry.version)).toEqual([1, 2]);
    expect(snapshot.counts).toEqual({
      trips: 0,
      friends: 0,
      tripFriends: 0,
      categories: DEFAULT_CATEGORIES.length,
      expenses: 0,
      expenseParticipants: 0,
      settlements: 0,
    });

    const categories = await categoryRepo.listAll();
    expect(categories.map((c) => c.id)).toEqual(DEFAULT_CATEGORIES.map((c) => c.id));
    db.close();
  });

  it('seeds missing default categories idempotently without overwriting customized names', async () => {
    const db = createDatabase(nextDbName());
    await db.open();
    await db.categories.update('cat_food', { name: 'Dining & Cafes' });
    await ensureSeedCategories(db);

    const food = await db.categories.get('cat_food');
    expect(food?.name).toBe('Dining & Cafes');
    expect(await db.categories.count()).toBe(DEFAULT_CATEGORIES.length);
    db.close();
  });

  it('enforces unique compound indexes on [expenseId+friendId] and [tripId+friendId]', async () => {
    const db = createDatabase(nextDbName());
    await db.open();

    await db.expenseParticipants.add({
      id: 'ep-1',
      expenseId: 'exp-1',
      friendId: 'f-1',
      shareAmountMinor: 5000,
    });

    await expect(
      db.expenseParticipants.add({
        id: 'ep-2',
        expenseId: 'exp-1',
        friendId: 'f-1',
        shareAmountMinor: 5000,
      }),
    ).rejects.toThrow();

    await db.tripFriends.add({
      id: 'tf-1',
      tripId: 'trip-1',
      friendId: 'f-1',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      archivedAt: null,
    });

    await expect(
      db.tripFriends.add({
        id: 'tf-2',
        tripId: 'trip-1',
        friendId: 'f-1',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        archivedAt: null,
      }),
    ).rejects.toThrow();

    db.close();
  });

  it('migrates a populated M1 v1 database to production v2 without losing any records', async () => {
    const dbName = nextDbName();
    const legacyV1 = new Dexie(dbName);
    legacyV1.version(1).stores(V1_STORES);
    await legacyV1.open();

    await legacyV1.table('categories').put({
      id: 'cat_custom',
      name: 'Surf Gear',
      iconKey: 'waves',
      sortOrder: 9,
      isDefault: false,
    });
    await legacyV1.table('trips').bulkPut([
      {
        id: 'trip-goa',
        name: 'Goa',
        currencyCode: 'INR',
        startDate: '2026-12-01',
        endDate: '2026-12-05',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        archivedAt: null,
      },
      {
        id: 'trip-tokyo',
        name: 'Tokyo',
        currencyCode: 'JPY',
        startDate: '2026-11-10',
        endDate: null,
        createdAt: '2026-11-10T00:00:00.000Z',
        updatedAt: '2026-11-10T00:00:00.000Z',
        archivedAt: null,
      },
    ]);
    await legacyV1.table('friends').bulkPut([
      {
        id: 'friend-a',
        tripId: 'trip-goa',
        displayName: 'Ananya',
        paymentHandle: 'ananya@upi',
        createdAt: '2026-12-01T01:00:00.000Z',
        updatedAt: '2026-12-01T01:00:00.000Z',
        archivedAt: null,
      },
      {
        id: 'friend-b',
        tripId: 'trip-goa',
        displayName: 'Vikram',
        paymentHandle: null,
        createdAt: '2026-12-01T02:00:00.000Z',
        updatedAt: '2026-12-02T02:00:00.000Z',
        archivedAt: '2026-12-02T02:00:00.000Z',
      },
    ]);
    await legacyV1.table('expenses').put({
      id: 'exp-1',
      tripId: 'trip-goa',
      description: 'Dinner',
      totalAmountMinor: 120000,
      currencyCode: 'INR',
      payerFriendId: 'friend-a',
      expenseDate: '2026-12-01',
      splitMethod: 'EQUAL',
      categoryId: 'cat_custom',
      notes: null,
      createdAt: '2026-12-01T20:00:00.000Z',
      updatedAt: '2026-12-01T20:00:00.000Z',
      deletedAt: null,
    });
    legacyV1.close();

    // Open with production M2 SmartSplitBillsDB (v2).
    const migrated = createDatabase(dbName);
    await migrated.open();
    expect(migrated.verno).toBe(2);

    const goa = await migrated.trips.get('trip-goa');
    expect(goa?.name).toBe('Goa');
    expect(goa?.description).toBeNull();
    expect(goa?.currencyCode).toBe('INR');
    expect(goa?.currencyExponent).toBe(2);
    expect(goa?.startDate).toBe('2026-12-01');

    const tokyo = await migrated.trips.get('trip-tokyo');
    expect(tokyo?.currencyCode).toBe('JPY');
    expect(tokyo?.currencyExponent).toBe(0);

    // Legacy friend rows preserved AND backfilled into tripFriends join store.
    const friendA = await migrated.friends.get('friend-a');
    const friendB = await migrated.friends.get('friend-b');
    expect(friendA?.displayName).toBe('Ananya');
    expect(friendA?.tripId).toBe('trip-goa');
    expect(friendB?.archivedAt).toBe('2026-12-02T02:00:00.000Z');

    const links = await migrated.tripFriends.toArray();
    expect(links).toHaveLength(2);
    expect(links.find((l) => l.friendId === 'friend-a')?.tripId).toBe('trip-goa');
    expect(links.find((l) => l.friendId === 'friend-b')?.archivedAt).toBe(
      '2026-12-02T02:00:00.000Z',
    );

    // Categories and expenses preserved verbatim.
    expect((await migrated.categories.get('cat_custom'))?.name).toBe('Surf Gear');
    expect((await migrated.expenses.get('exp-1'))?.totalAmountMinor).toBe(120000);
    migrated.close();
  });

  it('rolls back a failed future v2 -> v3 migration without losing v2 records', async () => {
    const dbName = nextDbName();
    const v2 = createDatabase(dbName);
    await v2.open();
    await v2.trips.put({
      id: 'trip-safe',
      name: 'Coorg',
      description: 'Coffee estate weekend',
      currencyCode: 'INR',
      currencyExponent: 2,
      startDate: '2026-12-10',
      endDate: null,
      createdAt: '2026-12-10T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
      archivedAt: null,
    });
    v2.close();

    const failingV3 = new Dexie(dbName);
    failingV3.version(1).stores(V1_STORES);
    failingV3.version(2).stores(V2_STORES);
    failingV3
      .version(3)
      .stores(V2_STORES)
      .upgrade(async () => {
        throw new Error('Simulated v3 migration failure');
      });

    await expect(failingV3.open()).rejects.toThrow('Simulated v3 migration failure');
    failingV3.close();

    const reopened = createDatabase(dbName);
    await reopened.open();
    expect(reopened.verno).toBe(2);
    const intactTrip = await reopened.trips.get('trip-safe');
    expect(intactTrip?.name).toBe('Coorg');
    expect(intactTrip?.description).toBe('Coffee estate weekend');
    reopened.close();
  });
});
