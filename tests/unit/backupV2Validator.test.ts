import { describe, expect, it } from 'vitest';
import {
  BACKUP_CANONICALIZATION_ID,
  BACKUP_FORMAT_ID,
  BACKUP_INTEGRITY_ALGORITHM,
  BACKUP_SCHEMA_VERSION,
  BACKUP_STORE_NAMES,
  MAX_BACKUP_FILE_BYTES,
  MAX_BACKUP_STORE_RECORDS,
  MAX_BACKUP_TOTAL_RECORDS,
  type BackupEnvelopeV2,
} from '../../src/domain/backup/backupV2Types';
import {
  validateBackupV2Object,
  validateBackupV2Text,
} from '../../src/domain/backup/backupV2Validator';
import { DEFAULT_CATEGORIES } from '../../src/domain/entities/types';

const TS = '2026-12-25T03:00:00.000Z';

function buildValidEnvelope(): BackupEnvelopeV2 {
  return {
    formatId: BACKUP_FORMAT_ID,
    backupSchemaVersion: BACKUP_SCHEMA_VERSION,
    appVersion: '0.0.0',
    exportedAt: TS,
    sourcePlatform: 'WEB',
    recordCounts: {
      categories: 1,
      trips: 1,
      friends: 3,
      tripFriends: 3,
      expenses: 3,
      expenseParticipants: 5,
      settlements: 2,
    },
    data: {
      categories: [DEFAULT_CATEGORIES[0]!],
      trips: [
        {
          id: 'trip_1',
          name: 'Goa Trip',
          description: 'Weekend getaway',
          currencyCode: 'INR',
          currencyExponent: 2,
          startDate: '2026-12-01',
          endDate: '2026-12-05',
          createdAt: TS,
          updatedAt: TS,
          archivedAt: '2026-12-20T00:00:00.000Z', // Archived trip preserved
        },
      ],
      friends: [
        {
          id: 'f_a',
          displayName: 'Alice',
          paymentHandle: 'alice@upi',
          createdAt: TS,
          updatedAt: TS,
          archivedAt: null,
        },
        {
          id: 'f_b',
          tripId: 'trip_1', // Optional legacy field preserved
          displayName: 'Bob',
          paymentHandle: null,
          createdAt: TS,
          updatedAt: TS,
          archivedAt: '2026-12-15T00:00:00.000Z', // Archived friend allowed for historical records
        },
        {
          id: 'f_c',
          displayName: 'Charlie',
          paymentHandle: null,
          createdAt: TS,
          updatedAt: TS,
          archivedAt: null,
        },
      ],
      tripFriends: [
        { id: 'tf_1', tripId: 'trip_1', friendId: 'f_a', createdAt: TS, updatedAt: TS, archivedAt: null },
        { id: 'tf_2', tripId: 'trip_1', friendId: 'f_b', createdAt: TS, updatedAt: TS, archivedAt: null },
        { id: 'tf_3', tripId: 'trip_1', friendId: 'f_c', createdAt: TS, updatedAt: TS, archivedAt: null },
      ],
      expenses: [
        {
          id: 'exp_eq',
          tripId: 'trip_1',
          description: 'Taxi',
          totalAmountMinor: 100, // 100 / 3 = 34, 33, 33 (f_a gets +1 remainder)
          currencyCode: 'INR',
          payerFriendId: 'f_a',
          expenseDate: '2026-12-02',
          splitMethod: 'EQUAL',
          categoryId: DEFAULT_CATEGORIES[0]!.id,
          notes: null,
          createdAt: TS,
          updatedAt: TS,
          deletedAt: null,
        },
        {
          id: 'exp_cu',
          tripId: 'trip_1',
          description: 'Dinner',
          totalAmountMinor: 500,
          currencyCode: 'INR',
          payerFriendId: 'f_b',
          expenseDate: '2026-12-03',
          splitMethod: 'CUSTOM',
          categoryId: null,
          notes: 'Split unequally',
          createdAt: TS,
          updatedAt: TS,
          deletedAt: null,
        },
        {
          id: 'exp_del',
          tripId: 'trip_1',
          description: 'Cancelled ticket',
          totalAmountMinor: 200,
          currencyCode: 'INR',
          payerFriendId: 'f_a',
          expenseDate: '2026-12-01',
          splitMethod: 'EQUAL',
          categoryId: null,
          notes: null,
          createdAt: TS,
          updatedAt: TS,
          deletedAt: '2026-12-04T00:00:00.000Z', // Soft-deleted preserved
        },
      ],
      expenseParticipants: [
        { id: 'ep_1', expenseId: 'exp_eq', friendId: 'f_a', shareAmountMinor: 34 },
        { id: 'ep_2', expenseId: 'exp_eq', friendId: 'f_b', shareAmountMinor: 33 },
        { id: 'ep_3', expenseId: 'exp_eq', friendId: 'f_c', shareAmountMinor: 33 },
        { id: 'ep_4', expenseId: 'exp_cu', friendId: 'f_a', shareAmountMinor: 200 },
        { id: 'ep_5', expenseId: 'exp_cu', friendId: 'f_b', shareAmountMinor: 300 },
      ],
      settlements: [
        {
          id: 'set_1',
          tripId: 'trip_1',
          fromFriendId: 'f_c',
          toFriendId: 'f_a',
          amountMinor: 33,
          currencyCode: 'INR',
          settlementDate: '2026-12-04',
          paymentMethod: 'UPI',
          reference: 'UTR123',
          notes: null,
          status: 'RECORDED',
          createdAt: TS,
          updatedAt: TS,
          deletedAt: null,
        },
        {
          id: 'set_del',
          tripId: 'trip_1',
          fromFriendId: 'f_b',
          toFriendId: 'f_a',
          amountMinor: 100,
          currencyCode: 'INR',
          settlementDate: '2026-12-04',
          paymentMethod: null,
          reference: null,
          notes: null,
          status: 'RECORDED',
          createdAt: TS,
          updatedAt: TS,
          deletedAt: '2026-12-05T00:00:00.000Z', // Soft-deleted preserved
        },
      ],
    },
    integrity: {
      algorithm: BACKUP_INTEGRITY_ALGORITHM,
      canonicalization: BACKUP_CANONICALIZATION_ID,
      sha256: 'a'.repeat(64),
    },
  };
}

function withDelExpenseParticipant(envelope: BackupEnvelopeV2): BackupEnvelopeV2 {
  return {
    ...envelope,
    recordCounts: {
      ...envelope.recordCounts,
      expenseParticipants: envelope.recordCounts.expenseParticipants + 1,
    },
    data: {
      ...envelope.data,
      expenseParticipants: [
        ...envelope.data.expenseParticipants,
        { id: 'ep_6', expenseId: 'exp_del', friendId: 'f_a', shareAmountMinor: 200 },
      ],
    },
  };
}

describe('M6.3.1 backupV2Validator', () => {
  it('accepts a complete valid Backup v2 envelope including archived & soft-deleted records', () => {
    const valid = withDelExpenseParticipant(buildValidEnvelope());
    const result = validateBackupV2Object(valid);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.totalRecords).toBe(19);
    }
  });

  it('explicitly rejects legacy v1 backups and unsupported versions', () => {
    const legacyV1 = {
      formatId: 'smart-split-bills-backup',
      schemaVersion: 1,
      scope: 'ALL_DATA',
      exportedAt: TS,
      appVersion: '0.0.0',
      sourcePlatform: 'WEB',
      categories: [],
      trips: [],
      friends: [],
      expenses: [],
      expenseParticipants: [],
      settlements: [],
    };
    const r1 = validateBackupV2Object(legacyV1);
    expect(r1.ok).toBe(false);
    if (!r1.ok) {
      expect(r1.issues[0]?.code).toBe('LEGACY_V1_UNSUPPORTED');
    }

    const v3 = { ...withDelExpenseParticipant(buildValidEnvelope()), backupSchemaVersion: 3 };
    const r3 = validateBackupV2Object(v3);
    expect(r3.ok).toBe(false);
    if (!r3.ok) {
      expect(r3.issues[0]?.code).toBe('UNSUPPORTED_VERSION');
    }
  });

  it('rejects unknown fields at top-level, integrity, recordCounts, data, and record levels', () => {
    const base = withDelExpenseParticipant(buildValidEnvelope());

    const badTop = { ...base, extraField: true };
    expect(validateBackupV2Object(badTop)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'UNKNOWN_FIELD' })]),
    });

    const badIntegrity = { ...base, integrity: { ...base.integrity, extra: 1 } };
    expect(validateBackupV2Object(badIntegrity)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'UNKNOWN_FIELD' })]),
    });

    const badTrip = {
      ...base,
      data: {
        ...base.data,
        trips: [{ ...base.data.trips[0]!, rogue: 'x' }],
      },
    };
    expect(validateBackupV2Object(badTrip)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'UNKNOWN_FIELD' })]),
    });

    const protoJson = JSON.stringify(base).replace('{', '{"__proto__":{"polluted":true},');
    const protoResult = validateBackupV2Text(protoJson, protoJson.length);
    expect(protoResult.ok).toBe(false);
    if (!protoResult.ok) {
      expect(protoResult.issues.some((i) => i.code === 'UNKNOWN_FIELD')).toBe(true);
    }
  });

  it('rejects invalid dates, reversed date ranges, and invalid UTC timestamps', () => {
    const base = withDelExpenseParticipant(buildValidEnvelope());

    const invalidDate = {
      ...base,
      data: {
        ...base.data,
        trips: [{ ...base.data.trips[0]!, startDate: '2025-02-29' }],
      },
    };
    expect(validateBackupV2Object(invalidDate)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'INVALID_DATE' })]),
    });

    const reversedRange = {
      ...base,
      data: {
        ...base.data,
        trips: [{ ...base.data.trips[0]!, startDate: '2026-12-10', endDate: '2026-12-05' }],
      },
    };
    expect(validateBackupV2Object(reversedRange)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'INVALID_DATE' })]),
    });

    const badTimestamp = { ...base, exportedAt: '2026-12-25 03:00:00Z' };
    expect(validateBackupV2Object(badTimestamp)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'INVALID_DATE' })]),
    });
  });

  it('rejects invalid currencies, exponents, and cross-record currency mismatches', () => {
    const base = withDelExpenseParticipant(buildValidEnvelope());

    const badExp = {
      ...base,
      data: {
        ...base.data,
        trips: [{ ...base.data.trips[0]!, currencyExponent: 5 }],
      },
    };
    expect(validateBackupV2Object(badExp)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'INVALID_CURRENCY' })]),
    });

    const currencyMismatch = {
      ...base,
      data: {
        ...base.data,
        expenses: [
          { ...base.data.expenses[0]!, currencyCode: 'USD' },
          ...base.data.expenses.slice(1),
        ],
      },
    };
    expect(validateBackupV2Object(currencyMismatch)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'INVALID_CURRENCY' })]),
    });
  });

  it('rejects duplicate IDs, duplicate composite keys, and broken references', () => {
    const base = withDelExpenseParticipant(buildValidEnvelope());

    const dupId = {
      ...base,
      recordCounts: { ...base.recordCounts, categories: 2 },
      data: { ...base.data, categories: [base.data.categories[0]!, base.data.categories[0]!] },
    };
    expect(validateBackupV2Object(dupId)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'DUPLICATE_ID' })]),
    });

    const dupComposite = {
      ...base,
      recordCounts: { ...base.recordCounts, tripFriends: 4 },
      data: {
        ...base.data,
        tripFriends: [
          ...base.data.tripFriends,
          { ...base.data.tripFriends[0]!, id: 'tf_dup' },
        ],
      },
    };
    expect(validateBackupV2Object(dupComposite)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'DUPLICATE_COMPOSITE_KEY' })]),
    });

    const brokenRef = {
      ...base,
      data: {
        ...base.data,
        expenses: [
          { ...base.data.expenses[0]!, categoryId: 'cat_missing' },
          ...base.data.expenses.slice(1),
        ],
      },
    };
    expect(validateBackupV2Object(brokenRef)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'BROKEN_REFERENCE' })]),
    });
  });

  it('rejects 1-paisa discrepancies in both EQUAL and CUSTOM splits and wrong remainder recipient', () => {
    const base = withDelExpenseParticipant(buildValidEnvelope());

    // CUSTOM off by +1 paisa
    const customOffByOne = {
      ...base,
      data: {
        ...base.data,
        expenseParticipants: base.data.expenseParticipants.map((ep) =>
          ep.id === 'ep_5' ? { ...ep, shareAmountMinor: 301 } : ep,
        ),
      },
    };
    expect(validateBackupV2Object(customOffByOne)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'INVALID_SPLIT' })]),
    });

    // EQUAL off by -1 paisa
    const equalOffByOne = {
      ...base,
      data: {
        ...base.data,
        expenseParticipants: base.data.expenseParticipants.map((ep) =>
          ep.id === 'ep_1' ? { ...ep, shareAmountMinor: 33 } : ep,
        ),
      },
    };
    expect(validateBackupV2Object(equalOffByOne)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'INVALID_SPLIT' })]),
    });

    // EQUAL sums to 100 but gives remainder to f_b instead of f_a (non-deterministic!)
    const equalWrongRemainder = {
      ...base,
      data: {
        ...base.data,
        expenseParticipants: base.data.expenseParticipants.map((ep) => {
          if (ep.id === 'ep_1') return { ...ep, shareAmountMinor: 33 };
          if (ep.id === 'ep_2') return { ...ep, shareAmountMinor: 34 };
          return ep;
        }),
      },
    };
    expect(validateBackupV2Object(equalWrongRemainder)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'INVALID_SPLIT' })]),
    });
  });

  it('rejects invalid settlements, unsafe integers, and record count mismatches', () => {
    const base = withDelExpenseParticipant(buildValidEnvelope());

    const selfSettlement = {
      ...base,
      data: {
        ...base.data,
        settlements: [
          { ...base.data.settlements[0]!, fromFriendId: 'f_a', toFriendId: 'f_a' },
          base.data.settlements[1]!,
        ],
      },
    };
    expect(validateBackupV2Object(selfSettlement)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'INVALID_SETTLEMENT' })]),
    });

    const unsafeInt = {
      ...base,
      data: {
        ...base.data,
        expenses: [
          { ...base.data.expenses[0]!, totalAmountMinor: Number.MAX_SAFE_INTEGER + 1 },
          ...base.data.expenses.slice(1),
        ],
      },
    };
    expect(validateBackupV2Object(unsafeInt)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'UNSAFE_INTEGER' })]),
    });

    const countMismatch = {
      ...base,
      recordCounts: { ...base.recordCounts, trips: 99 },
    };
    expect(validateBackupV2Object(countMismatch)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'RECORD_COUNT_MISMATCH' })]),
    });
  });

  it('enforces independent 25 MB file size, 50k per-store, and 100k total record limits', () => {
    expect(validateBackupV2Text('{}', MAX_BACKUP_FILE_BYTES + 1)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'FILE_TOO_LARGE' })]),
    });

    const base = withDelExpenseParticipant(buildValidEnvelope());

    const storeOverLimit = {
      ...base,
      recordCounts: { ...base.recordCounts, categories: MAX_BACKUP_STORE_RECORDS + 1 },
      data: {
        ...base.data,
        categories: new Array(MAX_BACKUP_STORE_RECORDS + 1).fill(base.data.categories[0]),
      },
    };
    expect(validateBackupV2Object(storeOverLimit)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'STORE_LIMIT_EXCEEDED' })]),
    });

    // 35k * 3 = 105k total (each store individually <= 50k, total > 100k)
    const totalOverLimit = {
      ...base,
      recordCounts: {
        categories: 35_000,
        trips: 35_000,
        friends: 35_000,
        tripFriends: 0,
        expenses: 0,
        expenseParticipants: 0,
        settlements: 0,
      },
      data: {
        categories: new Array(35_000).fill(base.data.categories[0]),
        trips: new Array(35_000).fill(base.data.trips[0]),
        friends: new Array(35_000).fill(base.data.friends[0]),
        tripFriends: [],
        expenses: [],
        expenseParticipants: [],
        settlements: [],
      },
    };
    expect(validateBackupV2Object(totalOverLimit)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'TOTAL_LIMIT_EXCEEDED' })]),
    });
    expect(MAX_BACKUP_TOTAL_RECORDS).toBe(100_000);
  });

  it('enforces exact 7 approved stores including categories and rejects missing categories or unexpected settings', () => {
    const expectedStores = [
      'categories',
      'expenseParticipants',
      'expenses',
      'friends',
      'settlements',
      'tripFriends',
      'trips',
    ];
    expect([...BACKUP_STORE_NAMES].sort()).toEqual(expectedStores);
    expect(BACKUP_STORE_NAMES).not.toContain('settings');

    const base = withDelExpenseParticipant(buildValidEnvelope());
    expect(Object.keys(base.data).sort()).toEqual(expectedStores);
    expect(Object.keys(base.recordCounts).sort()).toEqual(expectedStores);

    // 1. Missing `categories` store in data and recordCounts
    const { categories: _droppedCatData, ...dataWithoutCategories } = base.data;
    const { categories: _droppedCatCount, ...countsWithoutCategories } = base.recordCounts;
    const missingCategories = {
      ...base,
      recordCounts: countsWithoutCategories,
      data: dataWithoutCategories,
    };
    const missingCatRes = validateBackupV2Object(missingCategories);
    expect(missingCatRes.ok).toBe(false);
    if (!missingCatRes.ok) {
      expect(missingCatRes.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: 'SCHEMA_VIOLATION', path: '$.recordCounts.categories' }),
          expect.objectContaining({ code: 'SCHEMA_VIOLATION', path: '$.data.categories' }),
        ]),
      );
    }

    // 2. Unexpected `settings` store added alongside the 7 approved stores
    const withUnexpectedSettings = {
      ...base,
      recordCounts: { ...base.recordCounts, settings: 0 },
      data: { ...base.data, settings: [] },
    };
    const extraSettingsRes = validateBackupV2Object(withUnexpectedSettings);
    expect(extraSettingsRes.ok).toBe(false);
    if (!extraSettingsRes.ok) {
      expect(extraSettingsRes.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: 'UNKNOWN_FIELD', path: '$.recordCounts.settings' }),
          expect.objectContaining({ code: 'UNKNOWN_FIELD', path: '$.data.settings' }),
        ]),
      );
    }

    // 3. `settings` replacing `categories` (still 7 keys, wrong store)
    const replacedWithSettings = {
      ...base,
      recordCounts: { ...countsWithoutCategories, settings: 0 },
      data: { ...dataWithoutCategories, settings: [] },
    };
    const replacedRes = validateBackupV2Object(replacedWithSettings);
    expect(replacedRes.ok).toBe(false);
    if (!replacedRes.ok) {
      expect(replacedRes.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: 'UNKNOWN_FIELD', path: '$.data.settings' }),
          expect.objectContaining({ code: 'SCHEMA_VIOLATION', path: '$.data.categories' }),
        ]),
      );
    }

    // 4. Invalid category record rejected
    const badCategory = {
      ...base,
      data: {
        ...base.data,
        categories: [
          {
            ...base.data.categories[0]!,
            iconKey: '',
            sortOrder: -1,
            unexpected: true,
          },
        ],
      },
    };
    const badCatRes = validateBackupV2Object(badCategory);
    expect(badCatRes.ok).toBe(false);
    if (!badCatRes.ok) {
      expect(badCatRes.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: 'UNKNOWN_FIELD', path: '$.data.categories[0].unexpected' }),
          expect.objectContaining({ code: 'SCHEMA_VIOLATION', path: '$.data.categories[0].iconKey' }),
          expect.objectContaining({ code: 'SCHEMA_VIOLATION', path: '$.data.categories[0].sortOrder' }),
        ]),
      );
    }
  });

  it('strictly rejects hybrid v2/v3 payloads containing Expense.paymentMode or Cash Pool stores (Q8)', () => {
    const base = withDelExpenseParticipant(buildValidEnvelope());

    const withPaymentMode = {
      ...base,
      data: {
        ...base.data,
        expenses: base.data.expenses.map((expense, index) =>
          index === 0 ? { ...expense, paymentMode: null } : expense,
        ),
      },
    };
    expect(validateBackupV2Object(withPaymentMode)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([
        expect.objectContaining({ code: 'UNKNOWN_FIELD', path: '$.data.expenses[0].paymentMode' }),
      ]),
    });

    const withCashPoolStores = {
      ...base,
      recordCounts: {
        ...base.recordCounts,
        cashPoolContributions: 0,
        expenseFundingAllocations: 0,
      },
      data: {
        ...base.data,
        cashPoolContributions: [],
        expenseFundingAllocations: [],
      },
    };
    expect(validateBackupV2Object(withCashPoolStores)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([
        expect.objectContaining({ code: 'UNKNOWN_FIELD', path: '$.data.cashPoolContributions' }),
        expect.objectContaining({ code: 'UNKNOWN_FIELD', path: '$.data.expenseFundingAllocations' }),
        expect.objectContaining({ code: 'UNKNOWN_FIELD', path: '$.recordCounts.cashPoolContributions' }),
        expect.objectContaining({ code: 'UNKNOWN_FIELD', path: '$.recordCounts.expenseFundingAllocations' }),
      ]),
    });
  });
});
