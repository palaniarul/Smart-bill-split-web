import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildBackupFilename,
  exportBackupV2,
  serializeBackupV2ForDownload,
} from '../../src/data/backup/backupExporter';
import {
  prepareBackupImportFromFile,
  prepareBackupImportFromText,
} from '../../src/data/backup/backupImporter';
import { createDatabase, ensureSeedCategories, type SmartSplitBillsDB } from '../../src/data/database/schema';
import { MAX_BACKUP_FILE_BYTES } from '../../src/domain/backup/backupV2Types';
import { DEFAULT_CATEGORIES } from '../../src/domain/entities/types';

let seq = 0;
const openedDbs: SmartSplitBillsDB[] = [];

function createTestDb(): SmartSplitBillsDB {
  seq += 1;
  const db = createDatabase(`ssb_m631_test_${Date.now()}_${seq}`);
  openedDbs.push(db);
  return db;
}

afterEach(async () => {
  while (openedDbs.length > 0) {
    const db = openedDbs.pop()!;
    const name = db.name;
    db.close();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  }
});

async function seedRichLedger(db: SmartSplitBillsDB): Promise<void> {
  await ensureSeedCategories(db);
  const ts = '2026-12-25T03:00:00.000Z';

  await db.transaction(
    'rw',
    [db.trips, db.friends, db.tripFriends, db.expenses, db.expenseParticipants, db.settlements],
    async () => {
      // Insert records intentionally out of ID order to verify deterministic sorting on export.
      await db.trips.bulkAdd([
        {
          id: 'trip_z_jpy',
          name: 'Tokyo',
          description: null,
          currencyCode: 'JPY',
          currencyExponent: 0,
          startDate: null,
          endDate: null,
          createdAt: ts,
          updatedAt: ts,
          archivedAt: '2026-12-20T00:00:00.000Z',
        },
        {
          id: 'trip_a_inr',
          name: 'Goa',
          description: 'Beach trip',
          currencyCode: 'INR',
          currencyExponent: 2,
          startDate: '2026-12-01',
          endDate: '2026-12-05',
          createdAt: ts,
          updatedAt: ts,
          archivedAt: null,
        },
      ]);

      await db.friends.bulkAdd([
        {
          id: 'f_c',
          displayName: 'Charlie',
          paymentHandle: null,
          createdAt: ts,
          updatedAt: ts,
          archivedAt: null,
        },
        {
          id: 'f_a',
          displayName: 'Alice',
          paymentHandle: 'alice@upi',
          createdAt: ts,
          updatedAt: ts,
          archivedAt: null,
        },
        {
          id: 'f_b',
          tripId: 'trip_a_inr',
          displayName: 'Bob',
          paymentHandle: null,
          createdAt: ts,
          updatedAt: ts,
          archivedAt: '2026-12-15T00:00:00.000Z',
        },
      ]);

      await db.tripFriends.bulkAdd([
        { id: 'tf_3', tripId: 'trip_a_inr', friendId: 'f_c', createdAt: ts, updatedAt: ts, archivedAt: null },
        { id: 'tf_1', tripId: 'trip_a_inr', friendId: 'f_a', createdAt: ts, updatedAt: ts, archivedAt: null },
        { id: 'tf_2', tripId: 'trip_a_inr', friendId: 'f_b', createdAt: ts, updatedAt: ts, archivedAt: null },
      ]);

      await db.expenses.bulkAdd([
        {
          id: 'exp_2',
          tripId: 'trip_a_inr',
          description: 'Deleted item',
          totalAmountMinor: 100,
          currencyCode: 'INR',
          payerFriendId: 'f_b',
          expenseDate: '2026-12-02',
          splitMethod: 'EQUAL',
          categoryId: DEFAULT_CATEGORIES[0]!.id,
          notes: null,
          createdAt: ts,
          updatedAt: ts,
          deletedAt: '2026-12-03T00:00:00.000Z',
        },
        {
          id: 'exp_1',
          tripId: 'trip_a_inr',
          description: 'Cab',
          totalAmountMinor: 100, // 34, 33, 33 deterministic remainder
          currencyCode: 'INR',
          payerFriendId: 'f_a',
          expenseDate: '2026-12-01',
          splitMethod: 'EQUAL',
          categoryId: DEFAULT_CATEGORIES[0]!.id,
          notes: 'Airport cab',
          createdAt: ts,
          updatedAt: ts,
          deletedAt: null,
        },
        {
          id: 'exp_3',
          tripId: 'trip_z_jpy',
          description: 'Ramen',
          totalAmountMinor: 1500,
          currencyCode: 'JPY',
          payerFriendId: 'f_a',
          expenseDate: '2026-11-10',
          splitMethod: 'CUSTOM',
          categoryId: null,
          notes: null,
          createdAt: ts,
          updatedAt: ts,
          deletedAt: null,
        },
      ]);

      await db.expenseParticipants.bulkAdd([
        { id: 'ep_3', expenseId: 'exp_1', friendId: 'f_c', shareAmountMinor: 33 },
        { id: 'ep_1', expenseId: 'exp_1', friendId: 'f_a', shareAmountMinor: 34 },
        { id: 'ep_2', expenseId: 'exp_1', friendId: 'f_b', shareAmountMinor: 33 },
        { id: 'ep_4', expenseId: 'exp_2', friendId: 'f_b', shareAmountMinor: 100 },
        { id: 'ep_5', expenseId: 'exp_3', friendId: 'f_a', shareAmountMinor: 1000 },
        { id: 'ep_6', expenseId: 'exp_3', friendId: 'f_c', shareAmountMinor: 500 },
      ]);

      await db.settlements.bulkAdd([
        {
          id: 'set_2',
          tripId: 'trip_a_inr',
          fromFriendId: 'f_b',
          toFriendId: 'f_a',
          amountMinor: 50,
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
        {
          id: 'set_1',
          tripId: 'trip_a_inr',
          fromFriendId: 'f_c',
          toFriendId: 'f_a',
          amountMinor: 33,
          currencyCode: 'INR',
          settlementDate: '2026-12-04',
          paymentMethod: 'UPI',
          reference: 'UTR999',
          notes: 'Paid back',
          status: 'RECORDED',
          createdAt: ts,
          updatedAt: ts,
          deletedAt: null,
        },
      ]);
    },
  );
}

describe('M6.3.1 backup export & import preparation integration', () => {
  it('exports all 7 stores deterministically, preserves archived/soft-deleted data, and prepares a valid immutable import plan', async () => {
    const db = createTestDb();
    await seedRichLedger(db);

    const fixedExportedAt = '2026-12-25T03:05:00.000Z';
    const export1 = await exportBackupV2(db, { exportedAt: fixedExportedAt });
    const export2 = await exportBackupV2(db, { exportedAt: fixedExportedAt });

    expect(export1.formatId).toBe('smart-split-bills-backup');
    expect(export1.backupSchemaVersion).toBe(2);
    expect(export1.appVersion).toBe('0.0.0');
    expect(export1.sourcePlatform).toBe('WEB');
    expect(buildBackupFilename(fixedExportedAt)).toBe('smart-split-bills-backup-2026-12-25.json');

    // Deterministic sorting by ID & identical serialized output + checksum.
    expect(export1.data.trips.map((t) => t.id)).toEqual(['trip_a_inr', 'trip_z_jpy']);
    expect(export1.data.friends.map((f) => f.id)).toEqual(['f_a', 'f_b', 'f_c']);
    expect(export1.data.expenses.map((e) => e.id)).toEqual(['exp_1', 'exp_2', 'exp_3']);
    expect(export1.data.settlements.map((s) => s.id)).toEqual(['set_1', 'set_2']);
    expect(export1.integrity.sha256).toBe(export2.integrity.sha256);
    expect(serializeBackupV2ForDownload(export1)).toBe(serializeBackupV2ForDownload(export2));

    // Pretty-printed download text passes canonical SHA-256 verification.
    const rawText = serializeBackupV2ForDownload(export1);
    const importResult = await prepareBackupImportFromText(rawText);
    expect(importResult.ok).toBe(true);
    if (!importResult.ok) return;

    const { plan } = importResult;
    expect(plan.backupSchemaVersion).toBe(2);
    expect(plan.sha256).toBe(export1.integrity.sha256);
    expect(plan.archivedTripCount).toBe(1);
    expect(plan.archivedFriendCount).toBe(1);
    expect(plan.deletedExpenseCount).toBe(1);
    expect(plan.deletedSettlementCount).toBe(1);
    expect(plan.recordCounts).toEqual({
      categories: DEFAULT_CATEGORIES.length,
      trips: 2,
      friends: 3,
      tripFriends: 3,
      expenses: 3,
      expenseParticipants: 6,
      settlements: 2,
    });
    expect(plan.data.friends.find((f) => f.id === 'f_b')?.tripId).toBe('trip_a_inr');

    // ValidatedRestorePlan is deeply frozen / immutable.
    expect(Object.isFrozen(plan)).toBe(true);
    expect(Object.isFrozen(plan.recordCounts)).toBe(true);
    expect(Object.isFrozen(plan.data)).toBe(true);
    expect(Object.isFrozen(plan.data.trips)).toBe(true);
    expect(Object.isFrozen(plan.data.trips[0])).toBe(true);
  });

  it('rejects tampered backup payloads via SHA-256 mismatch', async () => {
    const db = createTestDb();
    await seedRichLedger(db);
    const exported = await exportBackupV2(db, { exportedAt: '2026-12-25T03:05:00.000Z' });
    const tamperedText = serializeBackupV2ForDownload(exported).replace('Airport cab', 'Airport bus');

    const result = await prepareBackupImportFromText(tamperedText);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((i) => i.code === 'INVALID_CHECKSUM')).toBe(true);
    }
  });

  it('checks file.size BEFORE calling file.text() and rejects files over 25 MB', async () => {
    const textSpy = vi.fn(async () => '{}');
    const oversizedFile = {
      size: MAX_BACKUP_FILE_BYTES + 1,
      text: textSpy,
    } as unknown as File;

    const result = await prepareBackupImportFromFile(oversizedFile);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues[0]?.code).toBe('FILE_TOO_LARGE');
    }
    expect(textSpy).not.toHaveBeenCalled();
  });

  it('performs zero production database writes during both export and import preparation', async () => {
    const sourceDb = createTestDb();
    await seedRichLedger(sourceDb);
    const exported = await exportBackupV2(sourceDb, { exportedAt: '2026-12-25T03:05:00.000Z' });
    const rawText = serializeBackupV2ForDownload(exported);

    // Import preparation runs against a completely untouched empty database — verify zero writes.
    const emptyDb = createTestDb();
    await emptyDb.open();
    const beforeCounts = {
      trips: await emptyDb.trips.count(),
      friends: await emptyDb.friends.count(),
      tripFriends: await emptyDb.tripFriends.count(),
      expenses: await emptyDb.expenses.count(),
      expenseParticipants: await emptyDb.expenseParticipants.count(),
      settlements: await emptyDb.settlements.count(),
    };

    const result = await prepareBackupImportFromText(rawText);
    expect(result.ok).toBe(true);

    const afterCounts = {
      trips: await emptyDb.trips.count(),
      friends: await emptyDb.friends.count(),
      tripFriends: await emptyDb.tripFriends.count(),
      expenses: await emptyDb.expenses.count(),
      expenseParticipants: await emptyDb.expenseParticipants.count(),
      settlements: await emptyDb.settlements.count(),
    };

    expect(afterCounts).toEqual(beforeCounts);
    expect(afterCounts).toEqual({
      trips: 0,
      friends: 0,
      tripFriends: 0,
      expenses: 0,
      expenseParticipants: 0,
      settlements: 0,
    });
  });
});
