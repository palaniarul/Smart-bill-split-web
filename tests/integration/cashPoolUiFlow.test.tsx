import Dexie from 'dexie';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { calculateTripBalances } from '../../src/domain/balances/balanceEngine';
import { calculateTripCashPoolSummary } from '../../src/domain/cashPool/cashPoolEngine';
import { computeTripReports } from '../../src/domain/reports/tripReports';
import { suggestMinimumTransfers } from '../../src/domain/settlements/settlementEngine';
import {
  exportBackupV3,
  serializeBackupV3ForDownload,
} from '../../src/data/backup/backupExporter';
import { prepareBackupImportFromText } from '../../src/data/backup/backupImporter';
import {
  executeFullReplacementRestore,
  RESTORE_CONFIRMATION_PHRASE,
} from '../../src/data/backup/restoreService';
import { createLedgerCoordinator } from '../../src/data/coordination/ledgerCoordinator';
import {
  createRecoveryDatabase,
  type RecoveryDatabase,
} from '../../src/data/database/recoverySchema';
import {
  createDatabase,
  ensureSeedCategories,
  type SmartSplitBillsDB,
} from '../../src/data/database/schema';
import {
  DexieCashPoolRepository,
  DexieCategoryRepository,
  DexieDatabaseHealthRepository,
  DexieExpenseRepository,
  DexieFriendRepository,
  DexieTripRepository,
} from '../../src/data/repositories/dexieRepositories';
import { AppShell } from '../../src/app/AppShell';
import { formatFundingErrorMessage } from '../../src/features/cashPool/cashPoolLabels';
import { installInMemoryWebLocks, removeWebLocks } from '../helpers/inMemoryWebLocks';

const prodDbs: SmartSplitBillsDB[] = [];
const recDbs: RecoveryDatabase[] = [];
const dbNames: string[] = [];

function nextName(prefix: string): string {
  const name = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  dbNames.push(name);
  return name;
}

async function setupEnv() {
  const db = createDatabase(nextName('ssb-s5-prod'));
  const recoveryDb = createRecoveryDatabase(nextName('ssb-s5-rec'));
  prodDbs.push(db);
  recDbs.push(recoveryDb);
  await db.open();
  await recoveryDb.open();

  const coordinator = createLedgerCoordinator({ recoveryDb });
  await ensureSeedCategories(db, coordinator);

  const healthRepo = new DexieDatabaseHealthRepository(db, coordinator);
  const trips = new DexieTripRepository(db, coordinator);
  const friends = new DexieFriendRepository(db, coordinator);
  const categories = new DexieCategoryRepository(db, coordinator);
  const expenses = new DexieExpenseRepository(db, coordinator);
  const cashPool = new DexieCashPoolRepository(db, coordinator);

  return { db, recoveryDb, coordinator, healthRepo, trips, friends, categories, expenses, cashPool };
}

beforeEach(() => {
  installInMemoryWebLocks();
});

afterEach(async () => {
  window.location.hash = '';
  removeWebLocks();
  while (prodDbs.length > 0) {
    const db = prodDbs.pop();
    if (db?.isOpen()) db.close();
  }
  while (recDbs.length > 0) {
    const rec = recDbs.pop();
    if (rec?.isOpen()) rec.close();
  }
  while (dbNames.length > 0) {
    const name = dbNames.pop();
    if (name) await Dexie.delete(name);
  }
});

describe('Stage 5 Cash Pool UI & Backup v3 end-to-end integration', () => {
  it('runs Cash Pool contribution create/edit with dirty-guard protection and Backup v3 round-trip', async () => {
    const { db, recoveryDb, coordinator, healthRepo, trips, friends, categories, expenses, cashPool } =
      await setupEnv();

    const trip = await trips.create({
      name: 'Munnar Trip',
      currencyCode: 'INR',
      currencyExponent: 2,
      startDate: '2026-12-10',
      endDate: '2026-12-14',
    });
    const { friend: arun } = await friends.createAndAddToTrip(trip.id, { displayName: 'Arun' });
    const { friend: vijay } = await friends.createAndAddToTrip(trip.id, { displayName: 'Vijay' });
    const allCats = await categories.listAll();
    const foodCat = allCats[0]!;

    // Baseline balances/settlements/reports with NO Cash Pool funding
    const funded = await expenses.create(
      {
        tripId: trip.id,
        description: 'Resort Booking',
        totalAmountMinor: 60000,
        currencyCode: 'INR',
        payerFriendId: arun.id,
        expenseDate: '2026-12-11',
        splitMethod: 'EQUAL',
        categoryId: foodCat.id,
        participants: [{ friendId: arun.id }, { friendId: vijay.id }],
      },
      { paymentMode: 'UPI', fundingAllocations: [] },
    );

    const baselineBalances = calculateTripBalances({
      trip,
      friends: [arun, vijay],
      expenses: [funded.expense],
      expenseParticipants: funded.participants,
      settlements: [],
    });
    const baselineTransfers = suggestMinimumTransfers(baselineBalances.rows);
    const baselineReport = computeTripReports({
      trip,
      friends: [arun, vijay],
      categories: allCats,
      expenses: [funded.expense],
      expenseParticipants: funded.participants,
      settlements: [],
    });

    // Add Cash Pool contributions and upgrade expense to D3 multi-mode funding
    await cashPool.createContribution({
      tripId: trip.id,
      friendId: arun.id,
      amountMinor: 100000,
      currencyCode: 'INR',
      contributionDate: '2026-12-10',
      paymentMethod: 'CASH',
      notes: 'Seed pool',
    });

    const updatedFunded = await expenses.update(
      funded.expense.id,
      {
        tripId: trip.id,
        description: 'Resort Booking',
        totalAmountMinor: 60000,
        currencyCode: 'INR',
        payerFriendId: arun.id,
        expenseDate: '2026-12-11',
        splitMethod: 'EQUAL',
        categoryId: foodCat.id,
        participants: [{ friendId: arun.id }, { friendId: vijay.id }],
      },
      {
        paymentMode: null,
        fundingAllocations: [
          { sourceType: 'FRIEND_POOL', contributorFriendId: arun.id, amountMinor: 25000, paymentMode: 'CASH' },
          { sourceType: 'FRIEND_POOL', contributorFriendId: arun.id, amountMinor: 35000, paymentMode: 'UPI' },
        ],
      },
    );
    expect(updatedFunded.expense.paymentMode).toBeNull();

    // Financial outputs MUST remain identical after adding Cash Pool & funding allocations
    const afterBalances = calculateTripBalances({
      trip,
      friends: [arun, vijay],
      expenses: [updatedFunded.expense],
      expenseParticipants: updatedFunded.participants,
      settlements: [],
    });
    const afterTransfers = suggestMinimumTransfers(afterBalances.rows);
    const afterReport = computeTripReports({
      trip,
      friends: [arun, vijay],
      categories: allCats,
      expenses: [updatedFunded.expense],
      expenseParticipants: updatedFunded.participants,
      settlements: [],
    });
    expect(afterBalances).toEqual(baselineBalances);
    expect(afterTransfers).toEqual(baselineTransfers);
    expect(afterReport).toEqual(baselineReport);

    // Soft-delete funded expense, allocate freed funds, verify restore fails with friendly message
    await expenses.softDelete(funded.expense.id);
    await expenses.create(
      {
        tripId: trip.id,
        description: 'Car Rental',
        totalAmountMinor: 80000,
        currencyCode: 'INR',
        payerFriendId: vijay.id,
        expenseDate: '2026-12-12',
        splitMethod: 'EQUAL',
        categoryId: foodCat.id,
        participants: [{ friendId: arun.id }, { friendId: vijay.id }],
      },
      {
        paymentMode: null,
        fundingAllocations: [
          { sourceType: 'FRIEND_POOL', contributorFriendId: arun.id, amountMinor: 80000, paymentMode: 'CASH' },
        ],
      },
    );

    const friendMap = new Map([
      [arun.id, arun],
      [vijay.id, vijay],
    ]);
    await expect(expenses.restore(funded.expense.id)).rejects.toThrow(/insufficient/i);
    try {
      await expenses.restore(funded.expense.id);
    } catch (error) {
      const msg = formatFundingErrorMessage(
        error instanceof Error ? error.message : '',
        friendMap,
        'INR',
        2,
      );
      expect(msg).toContain('Arun');
      expect(msg).not.toContain(arun.id);
      expect(msg).toContain('200.00');
      expect(msg).toContain('600.00');
    }

    // Export Backup v3 -> validate -> restore into fresh DB and confirm preservation
    const exported = await exportBackupV3(db);
    const jsonText = serializeBackupV3ForDownload(exported);
    const prepared = await prepareBackupImportFromText(jsonText);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) throw new Error('Expected valid Backup v3 export');

    const restoredDb = createDatabase(nextName('ssb-s5-restored'));
    const restoredRec = createRecoveryDatabase(nextName('ssb-s5-restored-rec'));
    prodDbs.push(restoredDb);
    recDbs.push(restoredRec);
    await restoredDb.open();
    await restoredRec.open();
    const restoredCoord = createLedgerCoordinator({ recoveryDb: restoredRec });
    await ensureSeedCategories(restoredDb, restoredCoord);

    await executeFullReplacementRestore(
      restoredDb,
      restoredCoord,
      prepared.plan,
      {
        confirmationText: RESTORE_CONFIRMATION_PHRASE,
        closeOtherTabsConfirmed: true,
      },
    );

    const restoredCashPool = new DexieCashPoolRepository(restoredDb, restoredCoord);
    const restoredExpenses = new DexieExpenseRepository(restoredDb, restoredCoord);
    const restoredContribs = await restoredCashPool.listContributionsByTrip(trip.id, true);
    const restoredAllocs = await restoredCashPool.listAllocationsByTrip(trip.id);
    const restoredExp = await restoredExpenses.getWithParticipants(funded.expense.id);

    expect(restoredContribs).toHaveLength(1);
    expect(restoredAllocs).toHaveLength(3);
    expect(restoredExp?.expense.paymentMode).toBeNull();

    const summary = calculateTripCashPoolSummary({
      trip,
      contributions: restoredContribs,
      expenses: await restoredExpenses.listByTrip(trip.id, true),
      allocations: restoredAllocs,
    });
    expect(summary.totalContributedMinor).toBe(100000);
    expect(summary.totalAllocatedMinor).toBe(80000);
    expect(summary.totalAvailableMinor).toBe(20000);

    // Mount AppShell on Cash Pool create route and verify dirty-guard protection
    render(
      <AppShell
        loadHealthSnapshot={() => healthRepo.getHealthSnapshot()}
        tripRepository={trips}
        friendRepository={friends}
        categoryRepository={categories}
        expenseRepository={expenses}
        cashPoolRepository={cashPool}
        initialHash={`#/trips/${encodeURIComponent(trip.id)}/cash-pool/new`}
      />,
    );

    const amountInput = await screen.findByLabelText(/amount \(inr\)/i);
    fireEvent.change(amountInput, { target: { value: '123.45' } });
    fireEvent.click(screen.getByRole('button', { name: /back to cash pool/i }));

    expect(await screen.findByRole('alertdialog')).toBeVisible();
    expect(screen.getByText(/discard unsaved changes\?/i)).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: /discard/i }));
    await waitFor(() =>
      expect(screen.getByText(/available = contributed − allocated/i)).toBeVisible(),
    );
  });
});
