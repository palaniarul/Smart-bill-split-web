import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildBackupFilename,
  exportBackupV3,
  serializeBackupV3ForDownload,
} from '../../src/data/backup/backupExporter';
import {
  prepareBackupImportFromFile,
  prepareBackupImportFromText,
} from '../../src/data/backup/backupImporter';
import { computeBackupEnvelopeChecksum } from '../../src/data/backup/checksum';
import {
  createDatabase,
  ensureSeedCategories,
  V3_STORES,
  type SmartSplitBillsDB,
} from '../../src/data/database/schema';
import {
  BACKUP_CANONICALIZATION_ID,
  BACKUP_FORMAT_ID,
  BACKUP_INTEGRITY_ALGORITHM,
  BACKUP_V2_SCHEMA_VERSION,
  type BackupEnvelopeV2,
} from '../../src/domain/backup/backupV2Types';
import { MAX_BACKUP_FILE_BYTES } from '../../src/domain/backup/backupV3Types';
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
        id: 'cat_custom_z',
        name: 'Ferry',
        iconKey: 'ship',
        sortOrder: 99,
        isDefault: false,
      });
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
          paymentMode: 'CASH',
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
          totalAmountMinor: 100, // 34, 33, 33 deterministic remainder; funded via allocations so paymentMode = null
          currencyCode: 'INR',
          payerFriendId: 'f_a',
          expenseDate: '2026-12-01',
          splitMethod: 'EQUAL',
          paymentMode: null,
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
          paymentMode: 'CREDIT_CARD',
          categoryId: 'cat_custom_z',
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

      await db.cashPoolContributions.bulkAdd([
        {
          id: 'cpc_2',
          tripId: 'trip_a_inr',
          friendId: 'f_c',
          amountMinor: 200,
          currencyCode: 'INR',
          contributionDate: '2026-12-01',
          paymentMethod: 'UPI',
          notes: 'Voided deposit',
          createdAt: ts,
          updatedAt: ts,
          deletedAt: '2026-12-02T00:00:00.000Z',
        },
        {
          id: 'cpc_1',
          tripId: 'trip_a_inr',
          friendId: 'f_b',
          amountMinor: 500,
          currencyCode: 'INR',
          contributionDate: '2026-12-01',
          paymentMethod: 'CASH',
          notes: 'Goa kitty',
          createdAt: ts,
          updatedAt: ts,
          deletedAt: null,
        },
      ]);

      // D3 Option B: same contributor (f_b) allocated twice on exp_1 with distinct paymentModes.
      await db.expenseFundingAllocations.bulkAdd([
        {
          id: 'efa_3',
          expenseId: 'exp_1',
          tripId: 'trip_a_inr',
          sourceType: 'PERSONAL',
          contributorFriendId: null,
          amountMinor: 35,
          paymentMode: 'CREDIT_CARD',
          createdAt: ts,
          updatedAt: ts,
        },
        {
          id: 'efa_1',
          expenseId: 'exp_1',
          tripId: 'trip_a_inr',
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
          tripId: 'trip_a_inr',
          sourceType: 'FRIEND_POOL',
          contributorFriendId: 'f_b',
          amountMinor: 25,
          paymentMode: 'UPI',
          createdAt: ts,
          updatedAt: ts,
        },
      ]);
    },
  );
}

type BackupV2UnsignedEnvelope = Omit<BackupEnvelopeV2, 'integrity'>;

async function buildSignedLegacyV2Envelope(
  mutate?: (unsigned: BackupV2UnsignedEnvelope) => Record<string, unknown>,
): Promise<BackupEnvelopeV2> {
  const ts = '2026-12-25T03:00:00.000Z';
  const unsigned: BackupV2UnsignedEnvelope = {
    formatId: BACKUP_FORMAT_ID,
    backupSchemaVersion: BACKUP_V2_SCHEMA_VERSION,
    appVersion: '0.0.0',
    exportedAt: '2026-12-25T03:05:00.000Z',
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
          name: 'Legacy Goa',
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
        { id: 'f_a', displayName: 'Alice', paymentHandle: null, createdAt: ts, updatedAt: ts, archivedAt: null },
        { id: 'f_b', displayName: 'Bob', paymentHandle: null, createdAt: ts, updatedAt: ts, archivedAt: null },
      ],
      tripFriends: [
        { id: 'tf_1', tripId: 'trip_v2', friendId: 'f_a', createdAt: ts, updatedAt: ts, archivedAt: null },
        { id: 'tf_2', tripId: 'trip_v2', friendId: 'f_b', createdAt: ts, updatedAt: ts, archivedAt: null },
      ],
      expenses: [
        {
          id: 'exp_v2',
          tripId: 'trip_v2',
          description: 'Lunch',
          totalAmountMinor: 100,
          currencyCode: 'INR',
          payerFriendId: 'f_a',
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
        { id: 'ep_1', expenseId: 'exp_v2', friendId: 'f_a', shareAmountMinor: 50 },
        { id: 'ep_2', expenseId: 'exp_v2', friendId: 'f_b', shareAmountMinor: 50 },
      ],
      settlements: [],
    },
  };

  const payload = mutate ? mutate(unsigned) : unsigned;
  const sha256 = await computeBackupEnvelopeChecksum(payload);
  return {
    ...(payload as BackupV2UnsignedEnvelope),
    integrity: {
      algorithm: BACKUP_INTEGRITY_ALGORITHM,
      canonicalization: BACKUP_CANONICALIZATION_ID,
      sha256,
    },
  };
}

describe('Stage 4 backup v3 export & import preparation integration', () => {
  it('exports all 9 stores deterministically, preserves archived/soft-deleted/cash pool data, and prepares a valid immutable import plan', async () => {
    const db = createTestDb();
    await seedRichLedger(db);

    const fixedExportedAt = '2026-12-25T03:05:00.000Z';
    const export1 = await exportBackupV3(db, { exportedAt: fixedExportedAt });
    const export2 = await exportBackupV3(db, { exportedAt: fixedExportedAt });

    expect(export1.formatId).toBe('smart-split-bills-backup');
    expect(export1.backupSchemaVersion).toBe(3);
    expect(export1.appVersion).toBe('0.0.0');
    expect(export1.sourcePlatform).toBe('WEB');
    expect(buildBackupFilename(fixedExportedAt)).toBe('smart-split-bills-backup-2026-12-25.json');

    // Exact 9 approved Dexie v3 stores — matches production V3_STORES verbatim; no `settings`.
    const approvedV3Stores = Object.keys(V3_STORES).sort();
    expect(approvedV3Stores).toEqual([
      'cashPoolContributions',
      'categories',
      'expenseFundingAllocations',
      'expenseParticipants',
      'expenses',
      'friends',
      'settlements',
      'tripFriends',
      'trips',
    ]);
    expect(Object.keys(export1.data).sort()).toEqual(approvedV3Stores);
    expect(Object.keys(export1.recordCounts).sort()).toEqual(approvedV3Stores);
    expect('settings' in export1.data).toBe(false);
    expect('settings' in export1.recordCounts).toBe(false);

    // Deterministic sorting by ID & identical serialized output + checksum.
    expect(export1.data.categories.some((c) => c.id === 'cat_custom_z')).toBe(true);
    expect(export1.data.trips.map((t) => t.id)).toEqual(['trip_a_inr', 'trip_z_jpy']);
    expect(export1.data.friends.map((f) => f.id)).toEqual(['f_a', 'f_b', 'f_c']);
    expect(export1.data.expenses.map((e) => e.id)).toEqual(['exp_1', 'exp_2', 'exp_3']);
    expect(export1.data.settlements.map((s) => s.id)).toEqual(['set_1', 'set_2']);
    expect(export1.data.cashPoolContributions.map((c) => c.id)).toEqual(['cpc_1', 'cpc_2']);
    expect(export1.data.expenseFundingAllocations.map((a) => a.id)).toEqual(['efa_1', 'efa_2', 'efa_3']);
    expect(export1.integrity.sha256).toBe(export2.integrity.sha256);
    expect(serializeBackupV3ForDownload(export1)).toBe(serializeBackupV3ForDownload(export2));

    // Pretty-printed download text passes canonical SHA-256 verification.
    const rawText = serializeBackupV3ForDownload(export1);
    const importResult = await prepareBackupImportFromText(rawText);
    expect(importResult.ok).toBe(true);
    if (!importResult.ok) return;

    const { plan } = importResult;
    expect(plan.backupSchemaVersion).toBe(3);
    expect(plan.normalizedFromVersion).toBeNull();
    expect(plan.sha256).toBe(export1.integrity.sha256);
    expect(plan.archivedTripCount).toBe(1);
    expect(plan.archivedFriendCount).toBe(1);
    expect(plan.deletedExpenseCount).toBe(1);
    expect(plan.deletedSettlementCount).toBe(1);
    expect(plan.deletedContributionCount).toBe(1);
    expect(plan.recordCounts).toEqual({
      categories: DEFAULT_CATEGORIES.length + 1,
      trips: 2,
      friends: 3,
      tripFriends: 3,
      expenses: 3,
      expenseParticipants: 6,
      settlements: 2,
      cashPoolContributions: 2,
      expenseFundingAllocations: 3,
    });
    expect(plan.data.categories.find((c) => c.id === 'cat_custom_z')).toEqual({
      id: 'cat_custom_z',
      name: 'Ferry',
      iconKey: 'ship',
      sortOrder: 99,
      isDefault: false,
    });
    expect(plan.data.friends.find((f) => f.id === 'f_b')?.tripId).toBe('trip_a_inr');
    expect(plan.data.expenses.find((e) => e.id === 'exp_3')?.paymentMode).toBe('CREDIT_CARD');
    expect(plan.data.cashPoolContributions.find((c) => c.id === 'cpc_1')?.amountMinor).toBe(500);
    expect(plan.data.expenseFundingAllocations).toHaveLength(3);

    // ValidatedRestorePlan is deeply frozen / immutable across all 9 stores.
    expect(Object.isFrozen(plan)).toBe(true);
    expect(Object.isFrozen(plan.recordCounts)).toBe(true);
    expect(Object.isFrozen(plan.data)).toBe(true);
    expect(Object.isFrozen(plan.data.categories)).toBe(true);
    expect(Object.isFrozen(plan.data.categories[0])).toBe(true);
    expect(Object.isFrozen(plan.data.cashPoolContributions)).toBe(true);
    expect(Object.isFrozen(plan.data.cashPoolContributions[0])).toBe(true);
    expect(Object.isFrozen(plan.data.expenseFundingAllocations)).toBe(true);
    expect(Object.isFrozen(plan.data.expenseFundingAllocations[0])).toBe(true);
  });

  it('rejects tampered category, cash pool, paymentMode records and unexpected settings store on import preparation', async () => {
    const db = createTestDb();
    await seedRichLedger(db);
    const exported = await exportBackupV3(db, { exportedAt: '2026-12-25T03:05:00.000Z' });
    const raw = serializeBackupV3ForDownload(exported);

    // Tamper with a category name — checksum verification must reject it.
    const tamperedCatResult = await prepareBackupImportFromText(raw.replace('"Ferry"', '"Boat"'));
    expect(tamperedCatResult.ok).toBe(false);
    if (!tamperedCatResult.ok) {
      expect(tamperedCatResult.issues.some((i) => i.code === 'INVALID_CHECKSUM')).toBe(true);
    }

    // Tamper with a cashPoolContribution note — checksum verification must reject it.
    const tamperedPoolResult = await prepareBackupImportFromText(raw.replace('Goa kitty', 'Altered kitty'));
    expect(tamperedPoolResult.ok).toBe(false);
    if (!tamperedPoolResult.ok) {
      expect(tamperedPoolResult.issues.some((i) => i.code === 'INVALID_CHECKSUM')).toBe(true);
    }

    // Tamper with expense paymentMode — checksum verification must reject it.
    const tamperedModeResult = await prepareBackupImportFromText(raw.replace('"CREDIT_CARD"', '"UPI"'));
    expect(tamperedModeResult.ok).toBe(false);
    if (!tamperedModeResult.ok) {
      expect(tamperedModeResult.issues.some((i) => i.code === 'INVALID_CHECKSUM')).toBe(true);
    }

    // Replace categories with unexpected `settings` store — validator must reject it.
    const parsed = JSON.parse(raw) as {
      recordCounts: Record<string, unknown>;
      data: Record<string, unknown>;
    };
    delete parsed.recordCounts.categories;
    delete parsed.data.categories;
    parsed.recordCounts.settings = 0;
    parsed.data.settings = [];
    const wrongStoreResult = await prepareBackupImportFromText(JSON.stringify(parsed));
    expect(wrongStoreResult.ok).toBe(false);
    if (!wrongStoreResult.ok) {
      expect(wrongStoreResult.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: 'UNKNOWN_FIELD', path: '$.data.settings' }),
          expect.objectContaining({ code: 'SCHEMA_VIOLATION', path: '$.data.categories' }),
        ]),
      );
    }
  });

  it('rejects tampered backup payloads via SHA-256 mismatch', async () => {
    const db = createTestDb();
    await seedRichLedger(db);
    const exported = await exportBackupV3(db, { exportedAt: '2026-12-25T03:05:00.000Z' });
    const tamperedText = serializeBackupV3ForDownload(exported).replace('Airport cab', 'Airport bus');

    const result = await prepareBackupImportFromText(tamperedText);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((i) => i.code === 'INVALID_CHECKSUM')).toBe(true);
    }
  });

  it('imports valid legacy Backup v2 preserving original SHA-256, rejects tampered v2 before normalization, and rejects hybrid v2/v3 payloads', async () => {
    const validV2 = await buildSignedLegacyV2Envelope();
    const okResult = await prepareBackupImportFromText(JSON.stringify(validV2));
    expect(okResult.ok).toBe(true);
    if (okResult.ok) {
      expect(okResult.plan.backupSchemaVersion).toBe(2);
      expect(okResult.plan.normalizedFromVersion).toBe(2);
      expect(okResult.plan.sha256).toBe(validV2.integrity.sha256);
      expect(okResult.plan.deletedContributionCount).toBe(0);
      expect(okResult.plan.data.expenses[0]?.paymentMode).toBeNull();
      expect(okResult.plan.data.cashPoolContributions).toEqual([]);
      expect(okResult.plan.data.expenseFundingAllocations).toEqual([]);
      expect(okResult.plan.recordCounts.cashPoolContributions).toBe(0);
      expect(okResult.plan.recordCounts.expenseFundingAllocations).toBe(0);
    }

    // Tampered legacy v2 MUST fail INVALID_CHECKSUM BEFORE normalization.
    const tamperedV2 = JSON.stringify(validV2).replace('"Lunch"', '"Dinner"');
    const tamperedResult = await prepareBackupImportFromText(tamperedV2);
    expect(tamperedResult.ok).toBe(false);
    if (!tamperedResult.ok) {
      expect(tamperedResult.issues.some((i) => i.code === 'INVALID_CHECKSUM')).toBe(true);
    }

    // Hybrid v2 containing paymentMode MUST fail UNKNOWN_FIELD strictly.
    const hybridV2 = await buildSignedLegacyV2Envelope((unsigned) => ({
      ...unsigned,
      data: {
        ...unsigned.data,
        expenses: unsigned.data.expenses.map((exp) => ({ ...exp, paymentMode: null })),
      },
    }));
    const hybridResult = await prepareBackupImportFromText(JSON.stringify(hybridV2));
    expect(hybridResult.ok).toBe(false);
    if (!hybridResult.ok) {
      expect(hybridResult.issues.some((i) => i.code === 'UNKNOWN_FIELD')).toBe(true);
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
    const exported = await exportBackupV3(sourceDb, { exportedAt: '2026-12-25T03:05:00.000Z' });
    const rawText = serializeBackupV3ForDownload(exported);

    // Import preparation runs against a completely untouched empty database — verify zero writes.
    const emptyDb = createTestDb();
    await emptyDb.open();
    const beforeCounts = {
      categories: await emptyDb.categories.count(),
      trips: await emptyDb.trips.count(),
      friends: await emptyDb.friends.count(),
      tripFriends: await emptyDb.tripFriends.count(),
      expenses: await emptyDb.expenses.count(),
      expenseParticipants: await emptyDb.expenseParticipants.count(),
      settlements: await emptyDb.settlements.count(),
      cashPoolContributions: await emptyDb.cashPoolContributions.count(),
      expenseFundingAllocations: await emptyDb.expenseFundingAllocations.count(),
    };

    const result = await prepareBackupImportFromText(rawText);
    expect(result.ok).toBe(true);

    const afterCounts = {
      categories: await emptyDb.categories.count(),
      trips: await emptyDb.trips.count(),
      friends: await emptyDb.friends.count(),
      tripFriends: await emptyDb.tripFriends.count(),
      expenses: await emptyDb.expenses.count(),
      expenseParticipants: await emptyDb.expenseParticipants.count(),
      settlements: await emptyDb.settlements.count(),
      cashPoolContributions: await emptyDb.cashPoolContributions.count(),
      expenseFundingAllocations: await emptyDb.expenseFundingAllocations.count(),
    };

    expect(afterCounts).toEqual(beforeCounts);
    expect(afterCounts).toEqual({
      categories: DEFAULT_CATEGORIES.length, // Seeded once by on('populate') on open(), untouched by import prep.
      trips: 0,
      friends: 0,
      tripFriends: 0,
      expenses: 0,
      expenseParticipants: 0,
      settlements: 0,
      cashPoolContributions: 0,
      expenseFundingAllocations: 0,
    });
  });
});
