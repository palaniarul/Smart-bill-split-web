import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { calculateTripBalances } from '../../src/domain/balances/balanceEngine';
import { calculateTripCashPoolSummary } from '../../src/domain/cashPool/cashPoolEngine';
import { suggestMinimumTransfers } from '../../src/domain/settlements/settlementEngine';
import { createLedgerCoordinator } from '../../src/data/coordination/ledgerCoordinator';
import {
  createRecoveryDatabase,
  type RecoveryDatabase,
} from '../../src/data/database/recoverySchema';
import {
  createDatabase,
  ensureSeedCategories,
  V1_STORES,
  V2_STORES,
  type SmartSplitBillsDB,
} from '../../src/data/database/schema';
import {
  DexieCashPoolRepository,
  DexieExpenseRepository,
  DexieFriendRepository,
  DexieTripRepository,
} from '../../src/data/repositories/dexieRepositories';
import { RepositoryValidationError } from '../../src/data/repositories/interfaces';
import { installInMemoryWebLocks } from '../helpers/inMemoryWebLocks';

const createdProdDbs: SmartSplitBillsDB[] = [];
const createdRecoveryDbs: RecoveryDatabase[] = [];
const createdDbNames: string[] = [];

function nextName(prefix: string): string {
  const name = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  createdDbNames.push(name);
  return name;
}

async function setupFixture() {
  const db = createDatabase(nextName('ssb-cp-prod'));
  const recoveryDb = createRecoveryDatabase(nextName('ssb-cp-rec'));
  createdProdDbs.push(db);
  createdRecoveryDbs.push(recoveryDb);
  await db.open();
  await recoveryDb.open();

  const coordinator = createLedgerCoordinator({ recoveryDb });
  await ensureSeedCategories(db, coordinator);

  const trips = new DexieTripRepository(db, coordinator);
  const friends = new DexieFriendRepository(db, coordinator);
  const expenses = new DexieExpenseRepository(db, coordinator);
  const cashPool = new DexieCashPoolRepository(db, coordinator);

  const trip = await trips.create({
    name: 'Goa Trip',
    currencyCode: 'INR',
    currencyExponent: 2,
    startDate: '2026-12-01',
    endDate: '2026-12-05',
  });
  const { friend: fVijay } = await friends.createAndAddToTrip(trip.id, { displayName: 'Vijay' });
  const { friend: fArun } = await friends.createAndAddToTrip(trip.id, { displayName: 'Arun' });
  const { friend: fKarthik } = await friends.createAndAddToTrip(trip.id, { displayName: 'Karthik' });

  return { db, recoveryDb, coordinator, trips, friends, expenses, cashPool, trip, fVijay, fArun, fKarthik };
}

afterEach(async () => {
  while (createdProdDbs.length > 0) {
    const db = createdProdDbs.pop();
    if (db?.isOpen()) db.close();
  }
  while (createdRecoveryDbs.length > 0) {
    const db = createdRecoveryDbs.pop();
    if (db?.isOpen()) db.close();
  }
  while (createdDbNames.length > 0) {
    const name = createdDbNames.pop();
    if (name) await Dexie.delete(name);
  }
});

describe('Stage 3 Dexie v3 schema migrations & null-key safety', () => {
  it('migrates a populated Dexie v2 database to v3 losslessly with explicit paymentMode: null', async () => {
    const dbName = nextName('ssb-v2-to-v3');
    const legacyV2 = new Dexie(dbName);
    legacyV2.version(1).stores(V1_STORES);
    legacyV2.version(2).stores(V2_STORES);
    await legacyV2.open();

    const ts = '2026-12-01T10:00:00.000Z';
    await legacyV2.table('trips').put({
      id: 'trip_goa',
      name: 'Goa',
      description: null,
      currencyCode: 'INR',
      currencyExponent: 2,
      startDate: '2026-12-01',
      endDate: null,
      createdAt: ts,
      updatedAt: ts,
      archivedAt: null,
    });
    await legacyV2.table('expenses').put({
      id: 'exp_legacy',
      tripId: 'trip_goa',
      description: 'Legacy Taxi',
      totalAmountMinor: 50000,
      currencyCode: 'INR',
      payerFriendId: 'f1',
      expenseDate: '2026-12-01',
      splitMethod: 'EQUAL',
      categoryId: null,
      notes: null,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    });
    legacyV2.close();

    const v3 = createDatabase(dbName);
    createdProdDbs.push(v3);
    await v3.open();

    expect(v3.verno).toBe(3);
    const migrated = await v3.expenses.get('exp_legacy');
    expect(migrated?.totalAmountMinor).toBe(50000);
    expect(migrated?.paymentMode).toBeNull();
    expect(Object.prototype.hasOwnProperty.call(migrated, 'paymentMode')).toBe(true);
    expect(await v3.cashPoolContributions.count()).toBe(0);
    expect(await v3.expenseFundingAllocations.count()).toBe(0);
    v3.close();
  });

  it('migrates a chained v1 -> v2 -> v3 database losslessly', async () => {
    const dbName = nextName('ssb-v1-to-v3');
    const legacyV1 = new Dexie(dbName);
    legacyV1.version(1).stores(V1_STORES);
    await legacyV1.open();

    const ts = '2026-11-01T10:00:00.000Z';
    await legacyV1.table('trips').put({
      id: 't1',
      name: 'Coorg',
      currencyCode: 'INR',
      startDate: '2026-11-01',
      endDate: null,
      createdAt: ts,
      updatedAt: ts,
      archivedAt: null,
    });
    await legacyV1.table('friends').put({
      id: 'f1',
      tripId: 't1',
      displayName: 'Meera',
      paymentHandle: null,
      createdAt: ts,
      updatedAt: ts,
      archivedAt: null,
    });
    await legacyV1.table('expenses').put({
      id: 'e1',
      tripId: 't1',
      description: 'Coffee',
      totalAmountMinor: 25000,
      currencyCode: 'INR',
      payerFriendId: 'f1',
      expenseDate: '2026-11-01',
      splitMethod: 'EQUAL',
      categoryId: null,
      notes: null,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    });
    legacyV1.close();

    const v3 = createDatabase(dbName);
    createdProdDbs.push(v3);
    await v3.open();

    expect(v3.verno).toBe(3);
    expect((await v3.trips.get('t1'))?.currencyExponent).toBe(2);
    expect(await v3.tripFriends.count()).toBe(1);
    expect((await v3.expenses.get('e1'))?.paymentMode).toBeNull();
    expect(await v3.cashPoolContributions.count()).toBe(0);
    expect(await v3.expenseFundingAllocations.count()).toBe(0);
    v3.close();
  });

  it('handles null fields safely across IndexedDB queries (no nullable compound keys)', async () => {
    const { cashPool, expenses, trip, fVijay } = await setupFixture();
    await cashPool.createContribution({
      tripId: trip.id,
      friendId: fVijay.id,
      amountMinor: 50000,
      currencyCode: 'INR',
      contributionDate: '2026-12-01',
      paymentMethod: null,
      notes: null,
    });
    const created = await expenses.create(
      {
        tripId: trip.id,
        description: 'Anonymous personal snack',
        totalAmountMinor: 20000,
        currencyCode: 'INR',
        payerFriendId: fVijay.id,
        expenseDate: '2026-12-01',
        splitMethod: 'EQUAL',
        categoryId: null,
        participants: [{ friendId: fVijay.id }],
      },
      {
        paymentMode: null,
        fundingAllocations: [
          { sourceType: 'PERSONAL', contributorFriendId: null, amountMinor: 20000, paymentMode: null },
        ],
      },
    );

    const contribs = await cashPool.listContributionsByTrip(trip.id, false);
    expect(contribs).toHaveLength(1);
    expect(contribs[0]?.deletedAt).toBeNull();
    expect(contribs[0]?.paymentMethod).toBeNull();

    const allocs = await cashPool.listAllocationsByExpense(created.expense.id);
    expect(allocs).toHaveLength(1);
    expect(allocs[0]?.contributorFriendId).toBeNull();
    expect(allocs[0]?.paymentMode).toBeNull();
  });
});

describe('Stage 3 Cash Pool repository integration, D2, D3, and concurrency', () => {
  it('supports idempotent contribution creation and rejects duplicate idempotency IDs with nothing duplicated', async () => {
    const { cashPool, trip, fVijay } = await setupFixture();
    const first = await cashPool.createContribution(
      {
        tripId: trip.id,
        friendId: fVijay.id,
        amountMinor: 100000,
        currencyCode: 'INR',
        contributionDate: '2026-12-01',
        paymentMethod: 'CASH',
        notes: 'Handed cash',
      },
      'idem-cp-1',
    );
    const replay = await cashPool.createContribution(
      {
        tripId: trip.id,
        friendId: fVijay.id,
        amountMinor: 100000,
        currencyCode: 'INR',
        contributionDate: '2026-12-01',
        paymentMethod: 'CASH',
        notes: 'Handed cash',
      },
      'idem-cp-1',
    );
    expect(replay.id).toBe(first.id);
    expect(await cashPool.listContributionsByTrip(trip.id, true)).toHaveLength(1);
  });

  it('Goa Lunch ₹1,200 with D3 Option B same-contributor multi-mode leaves balanceEngine & settlementEngine unchanged', async () => {
    const { db, expenses, cashPool, trip, fVijay, fArun, fKarthik } = await setupFixture();

    await cashPool.createContribution({
      tripId: trip.id,
      friendId: fVijay.id,
      amountMinor: 100000,
      currencyCode: 'INR',
      contributionDate: '2026-12-01',
      paymentMethod: 'CASH',
    });
    await cashPool.createContribution({
      tripId: trip.id,
      friendId: fArun.id,
      amountMinor: 50000,
      currencyCode: 'INR',
      contributionDate: '2026-12-01',
      paymentMethod: 'UPI',
    });

    const created = await expenses.create(
      {
        tripId: trip.id,
        description: 'Goa Lunch',
        totalAmountMinor: 120000, // ₹1,200.00
        currencyCode: 'INR',
        payerFriendId: fKarthik.id,
        expenseDate: '2026-12-02',
        splitMethod: 'EQUAL',
        categoryId: 'cat_food',
        participants: [{ friendId: fVijay.id }, { friendId: fArun.id }, { friendId: fKarthik.id }],
      },
      {
        paymentMode: null,
        fundingAllocations: [
          // D3 Option B: Vijay contributes twice on the same expense using DISTINCT modes.
          { sourceType: 'FRIEND_POOL', contributorFriendId: fVijay.id, amountMinor: 40000, paymentMode: 'CASH' },
          { sourceType: 'FRIEND_POOL', contributorFriendId: fVijay.id, amountMinor: 30000, paymentMode: 'UPI' },
          { sourceType: 'FRIEND_POOL', contributorFriendId: fArun.id, amountMinor: 30000, paymentMode: 'CREDIT_CARD' },
          { sourceType: 'PERSONAL', contributorFriendId: null, amountMinor: 20000, paymentMode: null },
        ],
      },
    );

    expect(created.expense.paymentMode).toBeNull();
    const allocs = await cashPool.listAllocationsByExpense(created.expense.id);
    expect(allocs).toHaveLength(4);
    expect(allocs.filter((a) => a.contributorFriendId === fVijay.id).map((a) => a.paymentMode)).toEqual([
      'CASH',
      'UPI',
    ]);

    const summary = calculateTripCashPoolSummary({
      trip,
      contributions: await cashPool.listContributionsByTrip(trip.id, true),
      expenses: await expenses.listByTrip(trip.id, true),
      allocations: await cashPool.listAllocationsByTrip(trip.id),
    });
    expect(summary.balancesByFriendId.get(fVijay.id)?.availableMinor).toBe(30000);
    expect(summary.balancesByFriendId.get(fArun.id)?.availableMinor).toBe(20000);

    // Balance & Settlement math MUST be completely unaffected by Cash Pool!
    const balances = calculateTripBalances({
      trip,
      friends: [fVijay, fArun, fKarthik],
      expenses: await db.expenses.toArray(),
      expenseParticipants: await db.expenseParticipants.toArray(),
      settlements: [],
    });
    expect(balances.invariants.allPassed).toBe(true);
    const byId = new Map(balances.rows.map((r) => [r.friendId, r.netBalanceMinor]));
    expect(byId.get(fKarthik.id)).toBe(80000); // paid 120000 - share 40000
    expect(byId.get(fVijay.id)).toBe(-40000);
    expect(byId.get(fArun.id)).toBe(-40000);
    expect(suggestMinimumTransfers(balances.rows)).toHaveLength(2);
  });

  it('rejects duplicate (expenseId, contributorFriendId, paymentMode) and exact-overspend atomically', async () => {
    const { db, expenses, cashPool, trip, fVijay } = await setupFixture();
    await cashPool.createContribution({
      tripId: trip.id,
      friendId: fVijay.id,
      amountMinor: 50000,
      currencyCode: 'INR',
      contributionDate: '2026-12-01',
      paymentMethod: 'CASH',
    });

    // Duplicate same mode rejected with zero writes.
    await expect(
      expenses.create(
        {
          tripId: trip.id,
          description: 'Duplicate mode',
          totalAmountMinor: 40000,
          currencyCode: 'INR',
          payerFriendId: fVijay.id,
          expenseDate: '2026-12-01',
          splitMethod: 'EQUAL',
          categoryId: null,
          participants: [{ friendId: fVijay.id }],
        },
        {
          paymentMode: null,
          fundingAllocations: [
            { sourceType: 'FRIEND_POOL', contributorFriendId: fVijay.id, amountMinor: 20000, paymentMode: 'CASH' },
            { sourceType: 'FRIEND_POOL', contributorFriendId: fVijay.id, amountMinor: 20000, paymentMode: 'CASH' },
          ],
        },
      ),
    ).rejects.toThrow(RepositoryValidationError);
    expect(await db.expenses.count()).toBe(0);
    expect(await db.expenseFundingAllocations.count()).toBe(0);

    // Overspend by 1 minor unit rejected with zero writes.
    await expect(
      expenses.create(
        {
          tripId: trip.id,
          description: 'Overspend',
          totalAmountMinor: 50001,
          currencyCode: 'INR',
          payerFriendId: fVijay.id,
          expenseDate: '2026-12-01',
          splitMethod: 'EQUAL',
          categoryId: null,
          participants: [{ friendId: fVijay.id }],
        },
        {
          paymentMode: null,
          fundingAllocations: [
            { sourceType: 'FRIEND_POOL', contributorFriendId: fVijay.id, amountMinor: 50001, paymentMode: 'CASH' },
          ],
        },
      ),
    ).rejects.toThrow(RepositoryValidationError);
    expect(await db.expenses.count()).toBe(0);

    // Exact exhaustion allowed (available === 0).
    await expenses.create(
      {
        tripId: trip.id,
        description: 'Exact spend',
        totalAmountMinor: 50000,
        currencyCode: 'INR',
        payerFriendId: fVijay.id,
        expenseDate: '2026-12-01',
        splitMethod: 'EQUAL',
        categoryId: null,
        participants: [{ friendId: fVijay.id }],
      },
      {
        paymentMode: null,
        fundingAllocations: [
          { sourceType: 'FRIEND_POOL', contributorFriendId: fVijay.id, amountMinor: 50000, paymentMode: 'CASH' },
        ],
      },
    );
    expect(await db.expenses.count()).toBe(1);
    expect(await db.expenseFundingAllocations.count()).toBe(1);
  });

  it('serializes concurrent overspend attempts via Web Lock so balance never goes negative', async () => {
    const prevLocksDescriptor = Object.getOwnPropertyDescriptor(globalThis.navigator, 'locks');
    installInMemoryWebLocks();
    try {
      const { db, expenses, cashPool, trip, fVijay } = await setupFixture();
      await cashPool.createContribution({
        tripId: trip.id,
        friendId: fVijay.id,
        amountMinor: 100000,
        currencyCode: 'INR',
        contributionDate: '2026-12-01',
        paymentMethod: 'CASH',
      });

      const makeSpend = (desc: string) =>
        expenses.create(
          {
            tripId: trip.id,
            description: desc,
            totalAmountMinor: 60000,
            currencyCode: 'INR',
            payerFriendId: fVijay.id,
            expenseDate: '2026-12-02',
            splitMethod: 'EQUAL',
            categoryId: null,
            participants: [{ friendId: fVijay.id }],
          },
          {
            paymentMode: null,
            fundingAllocations: [
              { sourceType: 'FRIEND_POOL', contributorFriendId: fVijay.id, amountMinor: 60000, paymentMode: 'CASH' },
            ],
          },
        );

      const results = await Promise.allSettled([makeSpend('A'), makeSpend('B')]);
      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);

      const summary = calculateTripCashPoolSummary({
        trip,
        contributions: await cashPool.listContributionsByTrip(trip.id, true),
        expenses: await expenses.listByTrip(trip.id, true),
        allocations: await cashPool.listAllocationsByTrip(trip.id),
      });
      expect(summary.balancesByFriendId.get(fVijay.id)?.availableMinor).toBe(40000);
      expect(await db.expenses.count()).toBe(1);
      expect(await db.expenseFundingAllocations.count()).toBe(1);
    } finally {
      if (prevLocksDescriptor) {
        Object.defineProperty(globalThis.navigator, 'locks', prevLocksDescriptor);
      } else {
        delete (globalThis.navigator as { locks?: unknown }).locks;
      }
    }
  });

  it('D2 Option A: guards contribution update, soft-delete, and restore without touching existing expenses', async () => {
    const { expenses, cashPool, trip, fVijay } = await setupFixture();
    const contrib = await cashPool.createContribution({
      tripId: trip.id,
      friendId: fVijay.id,
      amountMinor: 100000,
      currencyCode: 'INR',
      contributionDate: '2026-12-01',
      paymentMethod: 'CASH',
    });

    const exp = await expenses.create(
      {
        tripId: trip.id,
        description: 'Dinner',
        totalAmountMinor: 70000,
        currencyCode: 'INR',
        payerFriendId: fVijay.id,
        expenseDate: '2026-12-02',
        splitMethod: 'EQUAL',
        categoryId: null,
        participants: [{ friendId: fVijay.id }],
      },
      {
        paymentMode: null,
        fundingAllocations: [
          { sourceType: 'FRIEND_POOL', contributorFriendId: fVijay.id, amountMinor: 70000, paymentMode: 'CASH' },
        ],
      },
    );

    // Reducing below 70000 rejected.
    await expect(
      cashPool.updateContribution(contrib.id, {
        amountMinor: 69999,
        contributionDate: '2026-12-01',
        paymentMethod: 'CASH',
      }),
    ).rejects.toThrow(RepositoryValidationError);

    // Soft-delete rejected while 70000 is allocated.
    await expect(cashPool.softDeleteContribution(contrib.id)).rejects.toThrow(
      RepositoryValidationError,
    );

    // Reducing to exact 70000 succeeds.
    const edited = await cashPool.updateContribution(contrib.id, {
      amountMinor: 70000,
      contributionDate: '2026-12-01',
      paymentMethod: 'UPI',
      notes: 'Corrected amount',
    });
    expect(edited.amountMinor).toBe(70000);
    expect(edited.paymentMethod).toBe('UPI');

    // Soft-deleting the expense releases the funds, allowing contribution soft-delete & restore.
    await expenses.softDelete(exp.expense.id);
    const deleted = await cashPool.softDeleteContribution(contrib.id);
    expect(deleted.deletedAt).not.toBeNull();

    // Idempotent soft-delete & edit blocked on soft-deleted contribution.
    const deletedAgain = await cashPool.softDeleteContribution(contrib.id);
    expect(deletedAgain.deletedAt).toBe(deleted.deletedAt);
    await expect(
      cashPool.updateContribution(contrib.id, {
        amountMinor: 80000,
        contributionDate: '2026-12-01',
        paymentMethod: 'UPI',
      }),
    ).rejects.toThrow(RepositoryValidationError);

    // Restoring the expense while contribution is soft-deleted MUST be rejected!
    await expect(expenses.restore(exp.expense.id)).rejects.toThrow(RepositoryValidationError);

    // Restore contribution (and verify idempotency), then expense restore succeeds!
    const restored = await cashPool.restoreContribution(contrib.id);
    expect(restored.deletedAt).toBeNull();
    const restoredAgain = await cashPool.restoreContribution(contrib.id);
    expect(restoredAgain.deletedAt).toBeNull();

    const restoredExp = await expenses.restore(exp.expense.id);
    expect(restoredExp.deletedAt).toBeNull();
    expect(await cashPool.listAllocationsByExpense(exp.expense.id)).toHaveLength(1);
  });

  it('handles expense.update preservation, replacement, historical archived slices, and clearing', async () => {
    const { db, friends, expenses, cashPool, trip, fVijay, fArun } = await setupFixture();
    await cashPool.createContribution({
      tripId: trip.id,
      friendId: fVijay.id,
      amountMinor: 100000,
      currencyCode: 'INR',
      contributionDate: '2026-12-01',
      paymentMethod: 'CASH',
    });

    const created = await expenses.create(
      {
        tripId: trip.id,
        description: 'Ferry',
        totalAmountMinor: 80000,
        currencyCode: 'INR',
        payerFriendId: fVijay.id,
        expenseDate: '2026-12-02',
        splitMethod: 'EQUAL',
        categoryId: null,
        participants: [{ friendId: fVijay.id }, { friendId: fArun.id }],
      },
      {
        paymentMode: null,
        fundingAllocations: [
          { sourceType: 'FRIEND_POOL', contributorFriendId: fVijay.id, amountMinor: 80000, paymentMode: 'CASH' },
        ],
      },
    );

    // Omitting fundingOptions preserves existing allocations when totalAmountMinor is unchanged.
    await expenses.update(created.expense.id, {
      tripId: trip.id,
      description: 'Ferry (renamed)',
      totalAmountMinor: 80000,
      currencyCode: 'INR',
      payerFriendId: fVijay.id,
      expenseDate: '2026-12-02',
      splitMethod: 'EQUAL',
      categoryId: null,
      participants: [{ friendId: fVijay.id }, { friendId: fArun.id }],
    });
    expect(await cashPool.listAllocationsByExpense(created.expense.id)).toHaveLength(1);

    // Changing totalAmountMinor while omitting fundingOptions MUST reject.
    await expect(
      expenses.update(created.expense.id, {
        tripId: trip.id,
        description: 'Ferry changed',
        totalAmountMinor: 90000,
        currencyCode: 'INR',
        payerFriendId: fVijay.id,
        expenseDate: '2026-12-02',
        splitMethod: 'EQUAL',
        categoryId: null,
        participants: [{ friendId: fVijay.id }, { friendId: fArun.id }],
      }),
    ).rejects.toThrow(RepositoryValidationError);

    // Archive Vijay: editing his existing (FRIEND_POOL, fVijay, CASH) slice is preserved,
    // while adding a NEW UPI slice for archived Vijay is blocked!
    await friends.archive(fVijay.id);
    await expect(
      expenses.update(
        created.expense.id,
        {
          tripId: trip.id,
          description: 'Ferry edited',
          totalAmountMinor: 80000,
          currencyCode: 'INR',
          payerFriendId: fVijay.id,
          expenseDate: '2026-12-02',
          splitMethod: 'EQUAL',
          categoryId: null,
          participants: [{ friendId: fVijay.id }, { friendId: fArun.id }],
        },
        {
          paymentMode: null,
          fundingAllocations: [
            { sourceType: 'FRIEND_POOL', contributorFriendId: fVijay.id, amountMinor: 80000, paymentMode: 'CASH' },
          ],
        },
      ),
    ).resolves.toBeDefined();

    await expect(
      expenses.update(
        created.expense.id,
        {
          tripId: trip.id,
          description: 'Ferry new mode on archived friend',
          totalAmountMinor: 80000,
          currencyCode: 'INR',
          payerFriendId: fVijay.id,
          expenseDate: '2026-12-02',
          splitMethod: 'EQUAL',
          categoryId: null,
          participants: [{ friendId: fVijay.id }, { friendId: fArun.id }],
        },
        {
          paymentMode: null,
          fundingAllocations: [
            { sourceType: 'FRIEND_POOL', contributorFriendId: fVijay.id, amountMinor: 40000, paymentMode: 'CASH' },
            { sourceType: 'FRIEND_POOL', contributorFriendId: fVijay.id, amountMinor: 40000, paymentMode: 'UPI' },
          ],
        },
      ),
    ).rejects.toThrow(RepositoryValidationError);

    // Clearing allocations back to an ordinary expense with explicit paymentMode works.
    const cleared = await expenses.update(
      created.expense.id,
      {
        tripId: trip.id,
        description: 'Ferry ordinary',
        totalAmountMinor: 80000,
        currencyCode: 'INR',
        payerFriendId: fVijay.id,
        expenseDate: '2026-12-02',
        splitMethod: 'EQUAL',
        categoryId: null,
        participants: [{ friendId: fVijay.id }, { friendId: fArun.id }],
      },
      { paymentMode: 'UPI', fundingAllocations: [] },
    );
    expect(cleared.expense.paymentMode).toBe('UPI');
    expect(await db.expenseFundingAllocations.count()).toBe(0);
  });

  it('enforces dual archive flag (TripFriend.archivedAt) and trip currency lock on soft-deleted contribution', async () => {
    const { db, trips, cashPool, trip, fVijay } = await setupFixture();
    const contrib = await cashPool.createContribution({
      tripId: trip.id,
      friendId: fVijay.id,
      amountMinor: 25000,
      currencyCode: 'INR',
      contributionDate: '2026-12-01',
      paymentMethod: 'CASH',
    });
    await cashPool.softDeleteContribution(contrib.id);

    // Even with only a soft-deleted contribution, trip currency is locked.
    await expect(trips.hasLedgerHistory(trip.id)).resolves.toBe(true);
    await expect(
      trips.update(trip.id, { name: trip.name, currencyCode: 'USD', currencyExponent: 2 }),
    ).rejects.toThrow(RepositoryValidationError);

    // Archive ONLY the TripFriend link (global Friend remains active).
    const link = await db.tripFriends.where('[tripId+friendId]').equals([trip.id, fVijay.id]).first();
    await db.tripFriends.update(link!.id, { archivedAt: '2026-12-02T00:00:00.000Z' });

    await expect(
      cashPool.createContribution({
        tripId: trip.id,
        friendId: fVijay.id,
        amountMinor: 10000,
        currencyCode: 'INR',
        contributionDate: '2026-12-03',
        paymentMethod: 'UPI',
      }),
    ).rejects.toThrow(RepositoryValidationError);
  });

  it('enforces payment-mode consistency in saveAtomic and rejects missing entities on restoreContribution', async () => {
    const { db, expenses, cashPool, trip, fVijay } = await setupFixture();
    const contrib = await cashPool.createContribution({
      tripId: trip.id,
      friendId: fVijay.id,
      amountMinor: 50000,
      currencyCode: 'INR',
      contributionDate: '2026-12-01',
      paymentMethod: 'CASH',
    });
    const ts = '2026-12-02T00:00:00.000Z';
    // Contradiction: non-null expense.paymentMode with allocations.
    await expect(
      expenses.saveAtomic(
        {
          expense: {
            id: 'exp_atomic',
            tripId: trip.id,
            description: 'Bad atomic',
            totalAmountMinor: 20000,
            currencyCode: 'INR',
            payerFriendId: fVijay.id,
            expenseDate: '2026-12-02',
            splitMethod: 'EQUAL',
            paymentMode: 'CASH',
            categoryId: null,
            notes: null,
            createdAt: ts,
            updatedAt: ts,
            deletedAt: null,
          },
          participants: [{ id: 'ep_a', expenseId: 'exp_atomic', friendId: fVijay.id, shareAmountMinor: 20000 }],
        },
        [{ sourceType: 'FRIEND_POOL', contributorFriendId: fVijay.id, amountMinor: 20000, paymentMode: 'CASH' }],
      ),
    ).rejects.toThrow(RepositoryValidationError);
    expect(await db.expenses.count()).toBe(0);

    // Valid saveAtomic with allocations succeeds.
    await expenses.saveAtomic(
      {
        expense: {
          id: 'exp_atomic',
          tripId: trip.id,
          description: 'Good atomic',
          totalAmountMinor: 20000,
          currencyCode: 'INR',
          payerFriendId: fVijay.id,
          expenseDate: '2026-12-02',
          splitMethod: 'EQUAL',
          paymentMode: null,
          categoryId: null,
          notes: null,
          createdAt: ts,
          updatedAt: ts,
          deletedAt: null,
        },
        participants: [{ id: 'ep_a', expenseId: 'exp_atomic', friendId: fVijay.id, shareAmountMinor: 20000 }],
      },
      [{ sourceType: 'FRIEND_POOL', contributorFriendId: fVijay.id, amountMinor: 20000, paymentMode: 'CASH' }],
    );
    expect(await cashPool.listAllocationsByExpense('exp_atomic')).toHaveLength(1);

    // restoreContribution rejects if referenced friend is deleted from store.
    await expenses.softDelete('exp_atomic');
    await cashPool.softDeleteContribution(contrib.id);
    await db.friends.delete(fVijay.id);
    await expect(cashPool.restoreContribution(contrib.id)).rejects.toThrow(
      RepositoryValidationError,
    );
  });
});
