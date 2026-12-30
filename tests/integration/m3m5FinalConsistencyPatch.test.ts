import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import {
  type Expense,
  type ExpenseParticipant,
  type Settlement,
} from '../../src/domain/entities/types';
import { compareFriendIds } from '../../src/domain/expenses/moneyAndSplits';
import {
  createDatabase,
  ensureSeedCategories,
  type SmartSplitBillsDB,
} from '../../src/data/database/schema';
import {
  DexieExpenseRepository,
  DexieFriendRepository,
  DexieSettlementRepository,
  DexieTripRepository,
} from '../../src/data/repositories/dexieRepositories';
import { RepositoryValidationError } from '../../src/data/repositories/interfaces';

const createdDbs: SmartSplitBillsDB[] = [];
const createdDbNames: string[] = [];
const NOW = '2026-12-24T17:45:00.000Z';

function nextDbName(): string {
  const name = `ssb-consistency-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  createdDbNames.push(name);
  return name;
}

async function setupFixture() {
  const db: SmartSplitBillsDB = createDatabase(nextDbName());
  createdDbs.push(db);
  await db.open();
  await ensureSeedCategories(db);
  const trips = new DexieTripRepository(db);
  const friends = new DexieFriendRepository(db);
  const expenses = new DexieExpenseRepository(db);
  const settlements = new DexieSettlementRepository(db);

  const trip = await trips.create({
    name: 'Munnar Trip',
    currencyCode: 'INR',
    currencyExponent: 2,
    startDate: '2026-12-01',
    endDate: '2026-12-05',
  });
  const { friend: fA } = await friends.createAndAddToTrip(trip.id, { displayName: 'Asha' });
  const { friend: fB } = await friends.createAndAddToTrip(trip.id, { displayName: 'Bala' });

  return { db, trips, friends, expenses, settlements, trip, fA, fB };
}

afterEach(async () => {
  while (createdDbs.length > 0) {
    const db = createdDbs.pop();
    if (db?.isOpen()) {
      db.close();
    }
  }
  while (createdDbNames.length > 0) {
    const name = createdDbNames.pop();
    if (name) {
      await Dexie.delete(name);
    }
  }
});

describe('Finding A: Archived-trip validation consistency', () => {
  it('1. Expense create rejects an archived trip', async () => {
    const { db, expenses, trip, fA, fB } = await setupFixture();
    await db.trips.update(trip.id, { archivedAt: NOW });

    await expect(
      expenses.create({
        tripId: trip.id,
        description: 'Blocked expense',
        totalAmountMinor: 1000,
        currencyCode: 'INR',
        payerFriendId: fA.id,
        expenseDate: '2026-12-02',
        splitMethod: 'EQUAL',
        categoryId: 'cat_food',
        participants: [{ friendId: fA.id }, { friendId: fB.id }],
      }),
    ).rejects.toThrow(RepositoryValidationError);

    expect(await db.expenses.where('tripId').equals(trip.id).count()).toBe(0);
    expect(await db.expenseParticipants.count()).toBe(0);
    db.close();
  });

  it('2. Settlement create rejects an archived trip', async () => {
    const { db, settlements, trip, fA, fB } = await setupFixture();
    await db.trips.update(trip.id, { archivedAt: NOW });

    await expect(
      settlements.create({
        tripId: trip.id,
        fromFriendId: fB.id,
        toFriendId: fA.id,
        amountMinor: 500,
        currencyCode: 'INR',
        settlementDate: '2026-12-02',
        paymentMethod: 'UPI',
      }),
    ).rejects.toThrow(RepositoryValidationError);

    expect(await db.settlements.where('tripId').equals(trip.id).count()).toBe(0);
    db.close();
  });

  it('3. saveAtomic rejects a new expense on an archived trip', async () => {
    const { db, expenses, trip, fA, fB } = await setupFixture();
    await db.trips.update(trip.id, { archivedAt: NOW });

    const newExpense: Expense = {
      id: 'exp-archived-new',
      tripId: trip.id,
      description: 'New on archived',
      totalAmountMinor: 1000,
      currencyCode: 'INR',
      payerFriendId: fA.id,
      expenseDate: '2026-12-02',
      splitMethod: 'EQUAL',
      paymentMode: null,
      categoryId: null,
      notes: null,
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
    };
    const participants: ExpenseParticipant[] = [
      { id: 'p-1', expenseId: newExpense.id, friendId: fA.id, shareAmountMinor: 500 },
      { id: 'p-2', expenseId: newExpense.id, friendId: fB.id, shareAmountMinor: 500 },
    ];

    await expect(expenses.saveAtomic({ expense: newExpense, participants })).rejects.toThrow(
      RepositoryValidationError,
    );

    expect(await db.expenses.where('tripId').equals(trip.id).count()).toBe(0);
    expect(await db.expenseParticipants.count()).toBe(0);
    db.close();
  });

  it('4. save rejects a new settlement on an archived trip', async () => {
    const { db, settlements, trip, fA, fB } = await setupFixture();
    await db.trips.update(trip.id, { archivedAt: NOW });

    const newSettlement: Settlement = {
      id: 'set-archived-new',
      tripId: trip.id,
      fromFriendId: fB.id,
      toFriendId: fA.id,
      amountMinor: 500,
      currencyCode: 'INR',
      settlementDate: '2026-12-02',
      paymentMethod: 'UPI',
      reference: null,
      notes: null,
      status: 'RECORDED',
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
    };

    await expect(settlements.save(newSettlement)).rejects.toThrow(RepositoryValidationError);
    expect(await db.settlements.where('tripId').equals(trip.id).count()).toBe(0);
    db.close();
  });

  it('5. Existing historical records retain permitted edit/restore behaviour on an archived trip', async () => {
    const { db, expenses, settlements, trip, fA, fB } = await setupFixture();
    const exp = await expenses.create({
      tripId: trip.id,
      description: 'Pre-archive dinner',
      totalAmountMinor: 1000,
      currencyCode: 'INR',
      payerFriendId: fA.id,
      expenseDate: '2026-12-01',
      splitMethod: 'EQUAL',
      categoryId: 'cat_food',
      participants: [{ friendId: fA.id }, { friendId: fB.id }],
    });
    const set = await settlements.create(
      {
        tripId: trip.id,
        fromFriendId: fB.id,
        toFriendId: fA.id,
        amountMinor: 500,
        currencyCode: 'INR',
        settlementDate: '2026-12-02',
        paymentMethod: 'UPI',
      },
      'idem-hist-1',
    );

    await expenses.softDelete(exp.expense.id);
    await settlements.softDelete(set.id);
    await db.trips.update(trip.id, { archivedAt: NOW });

    // Readable
    expect(await expenses.getWithParticipants(exp.expense.id)).toBeDefined();
    expect(await settlements.getById(set.id)).toBeDefined();

    // Idempotent replay of an existing settlement remains permitted
    const replayed = await settlements.create(
      {
        tripId: trip.id,
        fromFriendId: fB.id,
        toFriendId: fA.id,
        amountMinor: 500,
        currencyCode: 'INR',
        settlementDate: '2026-12-02',
        paymentMethod: 'UPI',
      },
      'idem-hist-1',
    );
    expect(replayed.id).toBe(set.id);

    // Restore permitted
    const restoredExp = await expenses.restore(exp.expense.id);
    const restoredSet = await settlements.restore(set.id);
    expect(restoredExp.deletedAt).toBeNull();
    expect(restoredSet.deletedAt).toBeNull();

    // Editing existing records via update / saveAtomic / save remains permitted
    const edited = await expenses.update(exp.expense.id, {
      tripId: trip.id,
      description: 'Updated historical dinner',
      totalAmountMinor: 1000,
      currencyCode: 'INR',
      payerFriendId: fA.id,
      expenseDate: '2026-12-01',
      splitMethod: 'EQUAL',
      categoryId: 'cat_food',
      participants: [{ friendId: fA.id }, { friendId: fB.id }],
    });
    expect(edited.expense.description).toBe('Updated historical dinner');

    await expect(
      expenses.saveAtomic({
        expense: { ...edited.expense, notes: 'Atomic note' },
        participants: [...edited.participants],
      }),
    ).resolves.toBeUndefined();

    await expect(
      settlements.save({ ...restoredSet, notes: 'Settlement historical note' }),
    ).resolves.toBeUndefined();
    db.close();
  });
});

describe('Finding B: Deterministic equal-split normalization in saveAtomic', () => {
  it('6. Equal split with two participants and an odd minor-unit total allocates remainder deterministically', async () => {
    const { db, expenses, trip, fA, fB } = await setupFixture();
    const sortedIds = [fA.id, fB.id].sort(compareFriendIds);
    const firstId = sortedIds[0]!;
    const secondId = sortedIds[1]!;

    const expense: Expense = {
      id: 'exp-odd-equal',
      tripId: trip.id,
      description: 'Tea & snacks',
      totalAmountMinor: 1001,
      currencyCode: 'INR',
      payerFriendId: fA.id,
      expenseDate: '2026-12-01',
      splitMethod: 'EQUAL',
      paymentMode: null,
      categoryId: 'cat_food',
      notes: null,
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
    };

    // Pass reversed order with placeholder zero shares to verify sorting & derivation.
    await expenses.saveAtomic({
      expense,
      participants: [
        { id: 'p-second', expenseId: expense.id, friendId: secondId, shareAmountMinor: 0 },
        { id: 'p-first', expenseId: expense.id, friendId: firstId, shareAmountMinor: 0 },
      ],
    });

    const reloaded = await expenses.getWithParticipants(expense.id);
    expect(reloaded?.participants).toEqual([
      { id: 'p-first', expenseId: expense.id, friendId: firstId, shareAmountMinor: 501 },
      { id: 'p-second', expenseId: expense.id, friendId: secondId, shareAmountMinor: 500 },
    ]);
    db.close();
  });

  it('7. Equal split ignores caller-supplied uneven shares and persists correct derived shares', async () => {
    const { db, expenses, trip, fA, fB } = await setupFixture();
    const sortedIds = [fA.id, fB.id].sort(compareFriendIds);
    const firstId = sortedIds[0]!;
    const secondId = sortedIds[1]!;

    const expense: Expense = {
      id: 'exp-uneven-equal',
      tripId: trip.id,
      description: 'Uneven payload equal split',
      totalAmountMinor: 10000,
      currencyCode: 'INR',
      payerFriendId: fA.id,
      expenseDate: '2026-12-01',
      splitMethod: 'EQUAL',
      paymentMode: null,
      categoryId: 'cat_food',
      notes: null,
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
    };

    await expenses.saveAtomic({
      expense,
      participants: [
        { id: 'p-1', expenseId: expense.id, friendId: firstId, shareAmountMinor: 9000 },
        { id: 'p-2', expenseId: expense.id, friendId: secondId, shareAmountMinor: 1000 },
      ],
    });

    const reloaded = await expenses.getWithParticipants(expense.id);
    expect(reloaded?.participants).toEqual([
      { id: 'p-1', expenseId: expense.id, friendId: firstId, shareAmountMinor: 5000 },
      { id: 'p-2', expenseId: expense.id, friendId: secondId, shareAmountMinor: 5000 },
    ]);
    db.close();
  });

  it('8. Custom splits continue to preserve valid caller-supplied shares', async () => {
    const { db, expenses, trip, fA, fB } = await setupFixture();
    const sortedIds = [fA.id, fB.id].sort(compareFriendIds);
    const firstId = sortedIds[0]!;
    const secondId = sortedIds[1]!;

    const expense: Expense = {
      id: 'exp-custom-valid',
      tripId: trip.id,
      description: 'Custom split dinner',
      totalAmountMinor: 10000,
      currencyCode: 'INR',
      payerFriendId: fA.id,
      expenseDate: '2026-12-01',
      splitMethod: 'CUSTOM',
      paymentMode: null,
      categoryId: 'cat_food',
      notes: null,
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
    };

    await expenses.saveAtomic({
      expense,
      participants: [
        { id: 'p-first', expenseId: expense.id, friendId: firstId, shareAmountMinor: 7250 },
        { id: 'p-second', expenseId: expense.id, friendId: secondId, shareAmountMinor: 2750 },
      ],
    });

    const reloaded = await expenses.getWithParticipants(expense.id);
    expect(reloaded?.participants).toEqual([
      { id: 'p-first', expenseId: expense.id, friendId: firstId, shareAmountMinor: 7250 },
      { id: 'p-second', expenseId: expense.id, friendId: secondId, shareAmountMinor: 2750 },
    ]);
    db.close();
  });

  it('9. Invalid equal-split inputs do not partially persist expense or participant records', async () => {
    const { db, expenses, trip, fA, fB } = await setupFixture();
    const base: Expense = {
      id: 'exp-invalid-equal',
      tripId: trip.id,
      description: 'Invalid equal split',
      totalAmountMinor: 100,
      currencyCode: 'INR',
      payerFriendId: fA.id,
      expenseDate: '2026-12-01',
      splitMethod: 'EQUAL',
      paymentMode: null,
      categoryId: null,
      notes: null,
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
    };

    // Empty participants
    await expect(expenses.saveAtomic({ expense: base, participants: [] })).rejects.toThrow(
      RepositoryValidationError,
    );
    // Duplicate participants
    await expect(
      expenses.saveAtomic({
        expense: base,
        participants: [
          { id: 'p-a', expenseId: base.id, friendId: fA.id, shareAmountMinor: 50 },
          { id: 'p-b', expenseId: base.id, friendId: fA.id, shareAmountMinor: 50 },
        ],
      }),
    ).rejects.toThrow(RepositoryValidationError);
    // Amount too small (< participant count, cannot give >= 1 minor unit each)
    await expect(
      expenses.saveAtomic({
        expense: { ...base, totalAmountMinor: 1 },
        participants: [
          { id: 'p-a', expenseId: base.id, friendId: fA.id, shareAmountMinor: 1 },
          { id: 'p-b', expenseId: base.id, friendId: fB.id, shareAmountMinor: 0 },
        ],
      }),
    ).rejects.toThrow(RepositoryValidationError);
    // Unsafe integer amount
    await expect(
      expenses.saveAtomic({
        expense: { ...base, totalAmountMinor: Number.MAX_SAFE_INTEGER + 1 },
        participants: [
          { id: 'p-a', expenseId: base.id, friendId: fA.id, shareAmountMinor: 1 },
        ],
      }),
    ).rejects.toThrow(RepositoryValidationError);

    expect(await db.expenses.where('tripId').equals(trip.id).count()).toBe(0);
    expect(await db.expenseParticipants.count()).toBe(0);
    db.close();
  });
});
