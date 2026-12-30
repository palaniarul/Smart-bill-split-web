import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { calculateTripBalances } from '../../src/domain/balances/balanceEngine';
import { MAX_AMOUNT_MINOR, type Expense, type ExpenseParticipant, type Settlement } from '../../src/domain/entities/types';
import { computeTripReports } from '../../src/domain/reports/tripReports';
import { createDatabase, ensureSeedCategories, type SmartSplitBillsDB } from '../../src/data/database/schema';
import {
  DexieExpenseRepository,
  DexieFriendRepository,
  DexieSettlementRepository,
  DexieTripRepository,
} from '../../src/data/repositories/dexieRepositories';
import { RepositoryValidationError } from '../../src/data/repositories/interfaces';

const createdDbs: SmartSplitBillsDB[] = [];
const createdDbNames: string[] = [];
const NOW = '2026-12-24T12:00:00.000Z';

function nextDbName(): string {
  const name = `ssb-hardening-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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
    name: 'Goa Trip',
    currencyCode: 'INR',
    currencyExponent: 2,
    startDate: '2026-12-01',
    endDate: '2026-12-05',
  });
  const otherTrip = await trips.create({
    name: 'Tokyo Trip',
    currencyCode: 'JPY',
    currencyExponent: 0,
    startDate: '2026-12-10',
  });

  const { friend: fA } = await friends.createAndAddToTrip(trip.id, { displayName: 'Asha' });
  const { friend: fB } = await friends.createAndAddToTrip(trip.id, { displayName: 'Bala' });
  const { friend: fOutsider } = await friends.createAndAddToTrip(otherTrip.id, {
    displayName: 'Kenji',
  });

  return { db, trips, friends, expenses, settlements, trip, otherTrip, fA, fB, fOutsider };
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

describe('DEF-1: Trip currency immutability after ledger history', () => {
  it('1. rejects changing currency on a trip with an active expense', async () => {
    const { db, trips, expenses, trip, fA, fB } = await setupFixture();
    await expenses.create({
      tripId: trip.id,
      description: 'Dinner',
      totalAmountMinor: 10000,
      currencyCode: 'INR',
      payerFriendId: fA.id,
      expenseDate: '2026-12-01',
      splitMethod: 'EQUAL',
      categoryId: 'cat_food',
      participants: [{ friendId: fA.id }, { friendId: fB.id }],
    });

    await expect(trips.hasLedgerHistory(trip.id)).resolves.toBe(true);
    await expect(
      trips.update(trip.id, { name: trip.name, currencyCode: 'USD', currencyExponent: 2 }),
    ).rejects.toThrow(RepositoryValidationError);
    await expect(
      trips.update(trip.id, { name: trip.name, currencyCode: 'INR', currencyExponent: 3 }),
    ).rejects.toThrow(RepositoryValidationError);
    db.close();
  });

  it('2. rejects changing currency on a trip with only a soft-deleted expense', async () => {
    const { db, trips, expenses, trip, fA } = await setupFixture();
    const created = await expenses.create({
      tripId: trip.id,
      description: 'Temp',
      totalAmountMinor: 5000,
      currencyCode: 'INR',
      payerFriendId: fA.id,
      expenseDate: '2026-12-01',
      splitMethod: 'EQUAL',
      categoryId: null,
      participants: [{ friendId: fA.id }],
    });
    await expenses.softDelete(created.expense.id);

    await expect(trips.hasLedgerHistory(trip.id)).resolves.toBe(true);
    await expect(
      trips.update(trip.id, { name: trip.name, currencyCode: 'EUR', currencyExponent: 2 }),
    ).rejects.toThrow(RepositoryValidationError);
    db.close();
  });

  it('3. rejects changing currency on a trip with a settlement (active or soft-deleted)', async () => {
    const { db, trips, settlements, trip, fA, fB } = await setupFixture();
    const created = await settlements.create({
      tripId: trip.id,
      fromFriendId: fB.id,
      toFriendId: fA.id,
      amountMinor: 2500,
      currencyCode: 'INR',
      settlementDate: '2026-12-02',
      paymentMethod: 'UPI',
    });
    await expect(
      trips.update(trip.id, { name: trip.name, currencyCode: 'USD', currencyExponent: 2 }),
    ).rejects.toThrow(RepositoryValidationError);

    await settlements.softDelete(created.id);
    await expect(
      trips.update(trip.id, { name: trip.name, currencyCode: 'USD', currencyExponent: 2 }),
    ).rejects.toThrow(RepositoryValidationError);
    db.close();
  });

  it('4. allows changing currency on an empty trip', async () => {
    const { db, trips, trip } = await setupFixture();
    await expect(trips.hasLedgerHistory(trip.id)).resolves.toBe(false);
    const updated = await trips.update(trip.id, {
      name: trip.name,
      currencyCode: 'USD',
      currencyExponent: 2,
    });
    expect(updated.currencyCode).toBe('USD');
    db.close();
  });

  it('5. allows editing other trip fields when currency is locked', async () => {
    const { db, trips, expenses, trip, fA } = await setupFixture();
    await expenses.create({
      tripId: trip.id,
      description: 'Hotel',
      totalAmountMinor: 80000,
      currencyCode: 'INR',
      payerFriendId: fA.id,
      expenseDate: '2026-12-01',
      splitMethod: 'EQUAL',
      categoryId: 'cat_stay',
      participants: [{ friendId: fA.id }],
    });

    const updated = await trips.update(trip.id, {
      name: 'Goa Beach Weekend',
      description: 'Updated description',
      currencyCode: 'INR',
      currencyExponent: 2,
      startDate: '2026-12-01',
      endDate: '2026-12-06',
    });
    expect(updated.name).toBe('Goa Beach Weekend');
    expect(updated.description).toBe('Updated description');
    expect(updated.currencyCode).toBe('INR');
    db.close();
  });
});

describe('DEF-2: Active record counts exclude invalid/mismatched records', () => {
  it('6. invalid currency expense does not increase activeExpenseCount or distort averageExpenseMinor', async () => {
    const { db, trip, fA } = await setupFixture();
    const valid: Expense = {
      id: 'e-valid',
      tripId: trip.id,
      description: 'Valid',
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
    const invalidCurrency: Expense = {
      ...valid,
      id: 'e-usd',
      description: 'Wrong currency',
      currencyCode: 'USD',
      totalAmountMinor: 500,
    };
    const participants: ExpenseParticipant[] = [
      { id: 'p-1', expenseId: 'e-valid', friendId: fA.id, shareAmountMinor: 10000 },
      { id: 'p-2', expenseId: 'e-usd', friendId: fA.id, shareAmountMinor: 500 },
    ];

    const report = computeTripReports({
      trip,
      friends: [fA],
      categories: [],
      expenses: [valid, invalidCurrency],
      expenseParticipants: participants,
      settlements: [],
    });

    expect(report.balanceSummary.activeExpenseCount).toBe(1);
    expect(report.balanceSummary.totalSpentMinor).toBe(10000);
    expect(report.averageExpenseMinor).toBe(10000);
    expect(report.balanceSummary.invariants.allPassed).toBe(false);
    expect(report.balanceSummary.issues.length).toBeGreaterThan(0);
    db.close();
  });

  it('7. invalid settlements do not increase activeSettlementCount', async () => {
    const { db, trip, fA, fB } = await setupFixture();
    const valid: Settlement = {
      id: 's-valid',
      tripId: trip.id,
      fromFriendId: fB.id,
      toFriendId: fA.id,
      amountMinor: 2000,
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
    const wrongCurrency: Settlement = { ...valid, id: 's-usd', currencyCode: 'USD' };
    const selfSettlement: Settlement = { ...valid, id: 's-self', toFriendId: fB.id };

    const summary = calculateTripBalances({
      trip,
      friends: [fA, fB],
      expenses: [],
      expenseParticipants: [],
      settlements: [valid, wrongCurrency, selfSettlement],
    });

    expect(summary.activeSettlementCount).toBe(1);
    expect(summary.totalSettlementsMinor).toBe(2000);
    expect(summary.invariants.settlementConservationHolds).toBe(false);
    expect(summary.issues.length).toBeGreaterThanOrEqual(2);
    db.close();
  });
});

describe('DEF-3: Consistent validation in saveAtomic and save', () => {
  it('8. saveAtomic rejects cross-trip participants', async () => {
    const { db, expenses, trip, fA, fOutsider } = await setupFixture();
    const exp: Expense = {
      id: 'e-cross',
      tripId: trip.id,
      description: 'Cross-trip test',
      totalAmountMinor: 1000,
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
    await expect(
      expenses.saveAtomic({
        expense: exp,
        participants: [{ id: 'p-x', expenseId: exp.id, friendId: fOutsider.id, shareAmountMinor: 1000 }],
      }),
    ).rejects.toThrow(RepositoryValidationError);
    db.close();
  });

  it('9. saveAtomic rejects currency mismatch', async () => {
    const { db, expenses, trip, fA } = await setupFixture();
    const exp: Expense = {
      id: 'e-curr',
      tripId: trip.id,
      description: 'USD on INR trip',
      totalAmountMinor: 1000,
      currencyCode: 'USD',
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
    await expect(
      expenses.saveAtomic({
        expense: exp,
        participants: [{ id: 'p-c', expenseId: exp.id, friendId: fA.id, shareAmountMinor: 1000 }],
      }),
    ).rejects.toThrow(RepositoryValidationError);
    db.close();
  });

  it('10. saveAtomic rejects invalid dates and amounts exceeding approved limits', async () => {
    const { db, expenses, trip, fA } = await setupFixture();
    const badDate: Expense = {
      id: 'e-date',
      tripId: trip.id,
      description: 'Bad date',
      totalAmountMinor: 1000,
      currencyCode: 'INR',
      payerFriendId: fA.id,
      expenseDate: '2026-02-30',
      splitMethod: 'EQUAL',
      paymentMode: null,
      categoryId: null,
      notes: null,
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
    };
    await expect(
      expenses.saveAtomic({
        expense: badDate,
        participants: [{ id: 'p-d', expenseId: badDate.id, friendId: fA.id, shareAmountMinor: 1000 }],
      }),
    ).rejects.toThrow(RepositoryValidationError);

    const tooBig: Expense = {
      ...badDate,
      id: 'e-big',
      expenseDate: '2026-12-01',
      totalAmountMinor: MAX_AMOUNT_MINOR + 1,
    };
    await expect(
      expenses.saveAtomic({
        expense: tooBig,
        participants: [
          { id: 'p-b', expenseId: tooBig.id, friendId: fA.id, shareAmountMinor: MAX_AMOUNT_MINOR + 1 },
        ],
      }),
    ).rejects.toThrow(RepositoryValidationError);
    db.close();
  });

  it('11. save rejects archived friends for new settlements while preserving existing historical edits', async () => {
    const { db, friends, settlements, trip, fA, fB } = await setupFixture();
    const existing = await settlements.create({
      tripId: trip.id,
      fromFriendId: fB.id,
      toFriendId: fA.id,
      amountMinor: 1500,
      currencyCode: 'INR',
      settlementDate: '2026-12-02',
      paymentMethod: 'UPI',
    });

    await friends.archive(fB.id);

    // New settlement referencing archived friend must be rejected.
    await expect(
      settlements.save({
        ...existing,
        id: 's-new-archived',
        settlementDate: '2026-12-03',
      }),
    ).rejects.toThrow(RepositoryValidationError);

    // Existing historical settlement referencing archived friend remains editable/restorable.
    await expect(
      settlements.save({
        ...existing,
        notes: 'Historical note',
      }),
    ).resolves.toBeUndefined();
    db.close();
  });

  it('12. transaction rollback preserves prior expense and participant data after an invalid saveAtomic', async () => {
    const { db, expenses, trip, fA, fB } = await setupFixture();
    const created = await expenses.create({
      tripId: trip.id,
      description: 'Original Dinner',
      totalAmountMinor: 10000,
      currencyCode: 'INR',
      payerFriendId: fA.id,
      expenseDate: '2026-12-01',
      splitMethod: 'EQUAL',
      categoryId: 'cat_food',
      participants: [{ friendId: fA.id }, { friendId: fB.id }],
    });

    // Attempt invalid overwrite with wrong currency.
    await expect(
      expenses.saveAtomic({
        expense: {
          ...created.expense,
          description: 'Corrupted Update',
          currencyCode: 'USD',
        },
        participants: [
          { id: 'p-bad', expenseId: created.expense.id, friendId: fA.id, shareAmountMinor: 10000 },
        ],
      }),
    ).rejects.toThrow(RepositoryValidationError);

    const reloaded = await expenses.getWithParticipants(created.expense.id);
    expect(reloaded?.expense.description).toBe('Original Dinner');
    expect(reloaded?.expense.currencyCode).toBe('INR');
    expect(reloaded?.participants).toHaveLength(2);
    db.close();
  });
});
