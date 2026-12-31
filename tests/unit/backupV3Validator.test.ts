import { describe, expect, it } from 'vitest';
import {
  BACKUP_CANONICALIZATION_ID,
  BACKUP_FORMAT_ID,
  BACKUP_INTEGRITY_ALGORITHM,
  BACKUP_V3_SCHEMA_VERSION,
  BACKUP_V3_STORE_NAMES,
  type BackupEnvelopeV3,
} from '../../src/domain/backup/backupV3Types';
import {
  normalizeV2EnvelopeToV3,
  validateBackupV3Object,
  validateNormalizedV3Envelope,
} from '../../src/domain/backup/backupV3Validator';
import { BACKUP_SCHEMA_VERSION, type BackupEnvelopeV2 } from '../../src/domain/backup/backupV2Types';
import { DEFAULT_CATEGORIES } from '../../src/domain/entities/types';

const TS = '2026-12-30T03:00:00.000Z';

function buildValidV3Envelope(): BackupEnvelopeV3 {
  return {
    formatId: BACKUP_FORMAT_ID,
    backupSchemaVersion: BACKUP_V3_SCHEMA_VERSION,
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
      settlements: 1,
      cashPoolContributions: 3,
      expenseFundingAllocations: 4,
    },
    data: {
      categories: [DEFAULT_CATEGORIES[0]!],
      trips: [
        {
          id: 'trip_1',
          name: 'Goa Trip',
          description: 'Cash pool trip',
          currencyCode: 'INR',
          currencyExponent: 2,
          startDate: '2026-12-01',
          endDate: '2026-12-05',
          createdAt: TS,
          updatedAt: TS,
          archivedAt: null,
        },
      ],
      friends: [
        { id: 'f_a', displayName: 'Alice', paymentHandle: 'alice@upi', createdAt: TS, updatedAt: TS, archivedAt: null },
        { id: 'f_b', displayName: 'Bob', paymentHandle: null, createdAt: TS, updatedAt: TS, archivedAt: '2026-12-20T00:00:00.000Z' },
        { id: 'f_c', displayName: 'Charlie', paymentHandle: null, createdAt: TS, updatedAt: TS, archivedAt: null },
      ],
      tripFriends: [
        { id: 'tf_1', tripId: 'trip_1', friendId: 'f_a', createdAt: TS, updatedAt: TS, archivedAt: null },
        { id: 'tf_2', tripId: 'trip_1', friendId: 'f_b', createdAt: TS, updatedAt: TS, archivedAt: null },
        { id: 'tf_3', tripId: 'trip_1', friendId: 'f_c', createdAt: TS, updatedAt: TS, archivedAt: null },
      ],
      expenses: [
        // Funded expense with D3 Option B multi-mode FRIEND_POOL allocations + PERSONAL slice.
        {
          id: 'exp_funded',
          tripId: 'trip_1',
          description: 'Hotel',
          totalAmountMinor: 1000,
          currencyCode: 'INR',
          payerFriendId: 'f_a',
          expenseDate: '2026-12-02',
          splitMethod: 'EQUAL',
          categoryId: DEFAULT_CATEGORIES[0]!.id,
          notes: null,
          paymentMode: null,
          createdAt: TS,
          updatedAt: TS,
          deletedAt: null,
        },
        // Ordinary expense with direct paymentMode (zero allocations).
        {
          id: 'exp_ordinary',
          tripId: 'trip_1',
          description: 'Coffee',
          totalAmountMinor: 200,
          currencyCode: 'INR',
          payerFriendId: 'f_c',
          expenseDate: '2026-12-03',
          splitMethod: 'EQUAL',
          categoryId: null,
          notes: null,
          paymentMode: 'UPI',
          createdAt: TS,
          updatedAt: TS,
          deletedAt: null,
        },
        // Soft-deleted funded expense whose historical contribution was later soft-deleted (Q3 Option A).
        {
          id: 'exp_del_funded',
          tripId: 'trip_1',
          description: 'Cancelled Ferry',
          totalAmountMinor: 300,
          currencyCode: 'INR',
          payerFriendId: 'f_b',
          expenseDate: '2026-12-01',
          splitMethod: 'CUSTOM',
          categoryId: null,
          notes: null,
          paymentMode: null,
          createdAt: TS,
          updatedAt: TS,
          deletedAt: '2026-12-04T00:00:00.000Z',
        },
      ],
      expenseParticipants: [
        { id: 'ep_1', expenseId: 'exp_funded', friendId: 'f_a', shareAmountMinor: 500 },
        { id: 'ep_2', expenseId: 'exp_funded', friendId: 'f_b', shareAmountMinor: 500 },
        { id: 'ep_3', expenseId: 'exp_ordinary', friendId: 'f_a', shareAmountMinor: 100 },
        { id: 'ep_4', expenseId: 'exp_ordinary', friendId: 'f_c', shareAmountMinor: 100 },
        { id: 'ep_5', expenseId: 'exp_del_funded', friendId: 'f_b', shareAmountMinor: 300 },
      ],
      settlements: [
        {
          id: 'set_1',
          tripId: 'trip_1',
          fromFriendId: 'f_b',
          toFriendId: 'f_a',
          amountMinor: 500,
          currencyCode: 'INR',
          settlementDate: '2026-12-04',
          paymentMethod: 'BANK_TRANSFER',
          reference: null,
          notes: null,
          status: 'RECORDED',
          createdAt: TS,
          updatedAt: TS,
          deletedAt: null,
        },
      ],
      cashPoolContributions: [
        {
          id: 'cpc_1',
          tripId: 'trip_1',
          friendId: 'f_a',
          amountMinor: 1200,
          currencyCode: 'INR',
          contributionDate: '2026-12-01',
          paymentMethod: 'CASH',
          notes: 'Initial cash',
          createdAt: TS,
          updatedAt: TS,
          deletedAt: null,
        },
        // Archived friend historical contribution
        {
          id: 'cpc_2',
          tripId: 'trip_1',
          friendId: 'f_b',
          amountMinor: 300,
          currencyCode: 'INR',
          contributionDate: '2026-12-01',
          paymentMethod: 'UPI',
          notes: null,
          createdAt: TS,
          updatedAt: TS,
          deletedAt: '2026-12-10T00:00:00.000Z', // Soft-deleted (D2 Option A)
        },
        {
          id: 'cpc_3',
          tripId: 'trip_1',
          friendId: 'f_a',
          amountMinor: 200,
          currencyCode: 'INR',
          contributionDate: '2026-12-02',
          paymentMethod: null,
          notes: null,
          createdAt: TS,
          updatedAt: TS,
          deletedAt: null,
        },
      ],
      expenseFundingAllocations: [
        // D3 Option B: same contributor f_a on exp_funded with 3 distinct modes (CASH, UPI, null)
        {
          id: 'efa_1',
          expenseId: 'exp_funded',
          tripId: 'trip_1',
          sourceType: 'FRIEND_POOL',
          contributorFriendId: 'f_a',
          amountMinor: 400,
          paymentMode: 'CASH',
          createdAt: TS,
          updatedAt: TS,
        },
        {
          id: 'efa_2',
          expenseId: 'exp_funded',
          tripId: 'trip_1',
          sourceType: 'FRIEND_POOL',
          contributorFriendId: 'f_a',
          amountMinor: 300,
          paymentMode: 'UPI',
          createdAt: TS,
          updatedAt: TS,
        },
        {
          id: 'efa_3',
          expenseId: 'exp_funded',
          tripId: 'trip_1',
          sourceType: 'PERSONAL',
          contributorFriendId: null,
          amountMinor: 300,
          paymentMode: 'CREDIT_CARD',
          createdAt: TS,
          updatedAt: TS,
        },
        // Soft-deleted funded expense keeps its allocation row; excluded from active pool balance
        {
          id: 'efa_4',
          expenseId: 'exp_del_funded',
          tripId: 'trip_1',
          sourceType: 'FRIEND_POOL',
          contributorFriendId: 'f_b',
          amountMinor: 300,
          paymentMode: null,
          createdAt: TS,
          updatedAt: TS,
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

describe('Stage 4 backupV3Validator', () => {
  it('accepts a valid 9-store v3 envelope including D3 multi-mode allocations, D2 soft-deleted contributions, archived friends, and soft-deleted funded expenses (Q3)', () => {
    expect([...BACKUP_V3_STORE_NAMES].sort()).toEqual([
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
    const result = validateBackupV3Object(buildValidV3Envelope());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.totalRecords).toBe(24);
    }
  });

  it('rejects legacy v1, version 2 (must use strict v2 validator), and unsupported versions', () => {
    const v1 = { formatId: BACKUP_FORMAT_ID, schemaVersion: 1 };
    expect(validateBackupV3Object(v1)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'LEGACY_V1_UNSUPPORTED' })]),
    });

    const v2Labeled = { ...buildValidV3Envelope(), backupSchemaVersion: 2 };
    expect(validateBackupV3Object(v2Labeled)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'UNSUPPORTED_VERSION' })]),
    });

    const v4 = { ...buildValidV3Envelope(), backupSchemaVersion: 4 };
    expect(validateBackupV3Object(v4)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'UNSUPPORTED_VERSION' })]),
    });
  });

  it('requires Expense.paymentMode as an explicit own property in v3 (Q8 Option A)', () => {
    const base = buildValidV3Envelope();
    const { paymentMode: _omit, ...withoutMode } = base.data.expenses[1]!;
    const mutated = {
      ...base,
      data: {
        ...base.data,
        expenses: [base.data.expenses[0]!, withoutMode, base.data.expenses[2]!],
      },
    };
    expect(validateBackupV3Object(mutated)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([
        expect.objectContaining({ code: 'SCHEMA_VIOLATION', path: '$.data.expenses[1].paymentMode' }),
      ]),
    });
  });

  it('enforces payment-mode non-contradiction when funding allocations exist', () => {
    const base = buildValidV3Envelope();
    const mutated = {
      ...base,
      data: {
        ...base.data,
        expenses: base.data.expenses.map((e) =>
          e.id === 'exp_funded' ? { ...e, paymentMode: 'CASH' as const } : e,
        ),
      },
    };
    expect(validateBackupV3Object(mutated)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([
        expect.objectContaining({
          code: 'INVALID_FUNDING_ALLOCATION',
          path: '$.data.expenses[0].paymentMode',
        }),
      ]),
    });
  });

  it('enforces D3 Option B uniqueness on FRIEND_POOL allocations (including duplicate null paymentMode)', () => {
    const base = buildValidV3Envelope();
    // Duplicate (exp_funded, f_a, CASH)
    const dupMode = {
      ...base,
      data: {
        ...base.data,
        expenseFundingAllocations: base.data.expenseFundingAllocations.map((a) =>
          a.id === 'efa_2' ? { ...a, paymentMode: 'CASH' as const } : a,
        ),
      },
    };
    expect(validateBackupV3Object(dupMode)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'DUPLICATE_COMPOSITE_KEY' })]),
    });

    // Duplicate (exp_funded, f_a, null)
    const dupNull = {
      ...base,
      data: {
        ...base.data,
        expenseFundingAllocations: base.data.expenseFundingAllocations.map((a) =>
          a.id === 'efa_1' || a.id === 'efa_2' ? { ...a, paymentMode: null } : a,
        ),
      },
    };
    expect(validateBackupV3Object(dupNull)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'DUPLICATE_COMPOSITE_KEY' })]),
    });
  });

  it('rejects allocation sum mismatches (both active and soft-deleted funded expenses) and tripId mismatches', () => {
    const base = buildValidV3Envelope();

    // Active expense allocation sum mismatch
    const badActiveSum = {
      ...base,
      data: {
        ...base.data,
        expenseFundingAllocations: base.data.expenseFundingAllocations.map((a) =>
          a.id === 'efa_1' ? { ...a, amountMinor: 399 } : a,
        ),
      },
    };
    expect(validateBackupV3Object(badActiveSum)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([
        expect.objectContaining({ code: 'INVALID_FUNDING_ALLOCATION', path: '$.data.expenses[0]' }),
      ]),
    });

    // Soft-deleted expense allocation sum mismatch
    const badDeletedSum = {
      ...base,
      data: {
        ...base.data,
        expenseFundingAllocations: base.data.expenseFundingAllocations.map((a) =>
          a.id === 'efa_4' ? { ...a, amountMinor: 250 } : a,
        ),
      },
    };
    expect(validateBackupV3Object(badDeletedSum)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([
        expect.objectContaining({ code: 'INVALID_FUNDING_ALLOCATION', path: '$.data.expenses[2]' }),
      ]),
    });

    // Denormalized tripId mismatch
    const badTrip = {
      ...base,
      data: {
        ...base.data,
        trips: [
          ...base.data.trips,
          { ...base.data.trips[0]!, id: 'trip_2', name: 'Other Trip' },
        ],
        expenseFundingAllocations: base.data.expenseFundingAllocations.map((a) =>
          a.id === 'efa_1' ? { ...a, tripId: 'trip_2' } : a,
        ),
      },
      recordCounts: { ...base.recordCounts, trips: 2 },
    };
    expect(validateBackupV3Object(badTrip)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([
        expect.objectContaining({
          code: 'INVALID_FUNDING_ALLOCATION',
          path: '$.data.expenseFundingAllocations[0].tripId',
        }),
      ]),
    });
  });

  it('rejects negative derived Cash Pool balances across combined multi-mode allocations', () => {
    const base = buildValidV3Envelope();
    // Soft-delete cpc_1 (1200) leaving f_a with only 200 available vs 700 allocated (400 CASH + 300 UPI).
    const negative = {
      ...base,
      data: {
        ...base.data,
        cashPoolContributions: base.data.cashPoolContributions.map((c) =>
          c.id === 'cpc_1' ? { ...c, deletedAt: TS } : c,
        ),
      },
    };
    expect(validateBackupV3Object(negative)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'NEGATIVE_POOL_BALANCE' })]),
    });
  });

  it('rejects invalid Cash Pool currency, null contributor on FRIEND_POOL, unknown fields, and prototype keys', () => {
    const base = buildValidV3Envelope();

    const badCurrency = {
      ...base,
      data: {
        ...base.data,
        cashPoolContributions: base.data.cashPoolContributions.map((c) =>
          c.id === 'cpc_1' ? { ...c, currencyCode: 'USD' } : c,
        ),
      },
    };
    expect(validateBackupV3Object(badCurrency)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([
        expect.objectContaining({ code: 'INVALID_CURRENCY', path: '$.data.cashPoolContributions[0].currencyCode' }),
      ]),
    });

    const nullFriendPool = {
      ...base,
      data: {
        ...base.data,
        expenseFundingAllocations: base.data.expenseFundingAllocations.map((a) =>
          a.id === 'efa_1' ? { ...a, contributorFriendId: null } : a,
        ),
      },
    };
    expect(validateBackupV3Object(nullFriendPool)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([
        expect.objectContaining({
          code: 'INVALID_FUNDING_ALLOCATION',
          path: '$.data.expenseFundingAllocations[0].contributorFriendId',
        }),
      ]),
    });

    const protoRow = JSON.parse(
      `{"__proto__":{"polluted":true},` + JSON.stringify(base.data.cashPoolContributions[0]).slice(1),
    );
    const badProto = {
      ...base,
      data: {
        ...base.data,
        cashPoolContributions: [protoRow, base.data.cashPoolContributions[1]!, base.data.cashPoolContributions[2]!],
      },
    };
    expect(validateBackupV3Object(badProto)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'UNKNOWN_FIELD' })]),
    });

    const extraField = {
      ...base,
      data: {
        ...base.data,
        expenseFundingAllocations: base.data.expenseFundingAllocations.map((a, idx) =>
          idx === 0 ? { ...a, extra: true } : a,
        ),
      },
    };
    expect(validateBackupV3Object(extraField)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: 'UNKNOWN_FIELD' })]),
    });
  });

  it('normalizes a valid legacy v2 envelope into a valid 9-store v3 unsigned envelope', () => {
    const v2: BackupEnvelopeV2 = {
      formatId: BACKUP_FORMAT_ID,
      backupSchemaVersion: BACKUP_SCHEMA_VERSION,
      appVersion: '0.0.0',
      exportedAt: TS,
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
        categories: [DEFAULT_CATEGORIES[0]!],
        trips: [
          {
            id: 'trip_v2',
            name: 'Legacy Trip',
            description: null,
            currencyCode: 'INR',
            currencyExponent: 2,
            startDate: null,
            endDate: null,
            createdAt: TS,
            updatedAt: TS,
            archivedAt: null,
          },
        ],
        friends: [
          { id: 'f1', displayName: 'A', paymentHandle: null, createdAt: TS, updatedAt: TS, archivedAt: null },
          { id: 'f2', displayName: 'B', paymentHandle: null, createdAt: TS, updatedAt: TS, archivedAt: null },
        ],
        tripFriends: [
          { id: 'tf1', tripId: 'trip_v2', friendId: 'f1', createdAt: TS, updatedAt: TS, archivedAt: null },
          { id: 'tf2', tripId: 'trip_v2', friendId: 'f2', createdAt: TS, updatedAt: TS, archivedAt: null },
        ],
        expenses: [
          {
            id: 'e1',
            tripId: 'trip_v2',
            description: 'Tea',
            totalAmountMinor: 100,
            currencyCode: 'INR',
            payerFriendId: 'f1',
            expenseDate: '2026-12-01',
            splitMethod: 'EQUAL',
            categoryId: null,
            notes: null,
            createdAt: TS,
            updatedAt: TS,
            deletedAt: null,
          },
        ],
        expenseParticipants: [
          { id: 'ep1', expenseId: 'e1', friendId: 'f1', shareAmountMinor: 50 },
          { id: 'ep2', expenseId: 'e1', friendId: 'f2', shareAmountMinor: 50 },
        ],
        settlements: [],
      },
      integrity: {
        algorithm: BACKUP_INTEGRITY_ALGORITHM,
        canonicalization: BACKUP_CANONICALIZATION_ID,
        sha256: 'b'.repeat(64),
      },
    };

    const normalized = normalizeV2EnvelopeToV3(v2);
    expect(normalized.backupSchemaVersion).toBe(3);
    expect(normalized.data.expenses[0]?.paymentMode).toBeNull();
    expect(normalized.data.cashPoolContributions).toEqual([]);
    expect(normalized.data.expenseFundingAllocations).toEqual([]);
    expect(normalized.recordCounts.cashPoolContributions).toBe(0);
    expect(normalized.recordCounts.expenseFundingAllocations).toBe(0);

    const check = validateNormalizedV3Envelope(normalized);
    expect(check.ok).toBe(true);
  });
});
