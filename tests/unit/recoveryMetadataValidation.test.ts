import { describe, expect, it } from 'vitest';
import {
  BACKUP_CANONICALIZATION_ID,
  BACKUP_INTEGRITY_ALGORITHM,
} from '../../src/domain/backup/backupV2Types';
import {
  createInitialRestoreState,
  RECOVERY_DATABASE_NAME,
  RECOVERY_FORMAT_ID,
  RECOVERY_SCHEMA_VERSION,
  validateActiveBarrierReference,
  validateRecoverySnapshotStructure,
  validateRestoreState,
  type RecoverySnapshotV1FromDexieV2,
  type RecoverySnapshotV1FromDexieV3,
  type RestoreState,
} from '../../src/domain/backup/recoveryTypes';

const TS = '2026-12-25T03:00:00.000Z';
const VALID_SHA = 'a'.repeat(64);

function buildValidSnapshot(
  overrides: Partial<RecoverySnapshotV1FromDexieV2> = {},
): RecoverySnapshotV1FromDexieV2 {
  return {
    recoveryFormatId: RECOVERY_FORMAT_ID,
    recoverySchemaVersion: RECOVERY_SCHEMA_VERSION,
    snapshotId: 'snap_1',
    restoreId: 'rest_1',
    createdAt: TS,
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
      sha256: VALID_SHA,
    },
    ...overrides,
  };
}

describe('M6.3.2 recovery metadata & snapshot validation', () => {
  it('accepts valid initial inactive metadata and valid active metadata', () => {
    expect(RECOVERY_DATABASE_NAME).toBe('smart-split-bills-recovery-db');
    expect(RECOVERY_SCHEMA_VERSION).toBe(1);

    const inactive = createInitialRestoreState(TS);
    expect(validateRestoreState(inactive)).toEqual({ ok: true, value: inactive });

    const active: RestoreState = {
      restoreGeneration: 3,
      activeRestore: true,
      activeRestoreId: 'rest_1',
      activeSnapshotId: 'snap_1',
      lastRestoreId: 'rest_0',
      updatedAt: TS,
    };
    expect(validateRestoreState(active)).toEqual({ ok: true, value: active });

    const readySnap = buildValidSnapshot({ status: 'READY' });
    expect(validateActiveBarrierReference(active, readySnap)).toEqual({
      ok: true,
      snapshot: readySnap,
    });

    const failedSnap = buildValidSnapshot({ status: 'FAILED' });
    expect(validateActiveBarrierReference(active, failedSnap)).toEqual({
      ok: true,
      snapshot: failedSnap,
    });
  });

  it('rejects missing, non-plain, extra-key, and malformed metadata', () => {
    const valid = createInitialRestoreState(TS);

    expect(validateRestoreState(undefined).ok).toBe(false);
    expect(validateRestoreState(null).ok).toBe(false);
    expect(validateRestoreState([]).ok).toBe(false);
    expect(validateRestoreState('invalid').ok).toBe(false);
    expect(validateRestoreState({ ...valid, extra: true }).ok).toBe(false);
    expect(validateRestoreState({ ...valid, restoreGeneration: -1 }).ok).toBe(false);
    expect(validateRestoreState({ ...valid, restoreGeneration: 1.5 }).ok).toBe(false);
    expect(validateRestoreState({ ...valid, restoreGeneration: Number.NaN }).ok).toBe(false);
    expect(validateRestoreState({ ...valid, restoreGeneration: Number.MAX_SAFE_INTEGER + 1 }).ok).toBe(false);
    expect(validateRestoreState({ ...valid, activeRestore: 'false' }).ok).toBe(false);
    expect(validateRestoreState({ ...valid, updatedAt: 'not-a-date' }).ok).toBe(false);
    expect(validateRestoreState({ ...valid, updatedAt: '2026-02-30T00:00:00.000Z' }).ok).toBe(false);
    expect(validateRestoreState({ ...valid, lastRestoreId: '   ' }).ok).toBe(false);

    const { updatedAt: _omit, ...missingField } = valid;
    expect(validateRestoreState(missingField).ok).toBe(false);

    const withProto = JSON.parse(`{"__proto__":{"polluted":true},` + JSON.stringify(valid).slice(1));
    expect(validateRestoreState(withProto).ok).toBe(false);
  });

  it('rejects inconsistent active/inactive ID pairs', () => {
    const valid = createInitialRestoreState(TS);

    // Inactive must have BOTH IDs null.
    expect(validateRestoreState({ ...valid, activeRestoreId: 'rest_1' }).ok).toBe(false);
    expect(validateRestoreState({ ...valid, activeSnapshotId: 'snap_1' }).ok).toBe(false);

    // Active must have BOTH IDs non-empty strings (no null, no whitespace).
    expect(
      validateRestoreState({
        ...valid,
        activeRestore: true,
        activeRestoreId: null,
        activeSnapshotId: 'snap_1',
      }).ok,
    ).toBe(false);
    expect(
      validateRestoreState({
        ...valid,
        activeRestore: true,
        activeRestoreId: 'rest_1',
        activeSnapshotId: null,
      }).ok,
    ).toBe(false);
    expect(
      validateRestoreState({
        ...valid,
        activeRestore: true,
        activeRestoreId: ' rest_1 ',
        activeSnapshotId: 'snap_1',
      }).ok,
    ).toBe(false);
    expect(
      validateRestoreState({
        ...valid,
        activeRestore: true,
        activeRestoreId: 'rest_1',
        activeSnapshotId: '   ',
      }).ok,
    ).toBe(false);
  });

  it('rejects missing, mismatched, COMPLETED, or malformed snapshots on active barriers', () => {
    const active: RestoreState = {
      restoreGeneration: 1,
      activeRestore: true,
      activeRestoreId: 'rest_1',
      activeSnapshotId: 'snap_1',
      lastRestoreId: null,
      updatedAt: TS,
    };

    expect(validateActiveBarrierReference(active, undefined).ok).toBe(false);
    expect(validateActiveBarrierReference(active, null).ok).toBe(false);
    expect(validateActiveBarrierReference(active, buildValidSnapshot({ snapshotId: 'snap_other' })).ok).toBe(false);
    expect(validateActiveBarrierReference(active, buildValidSnapshot({ restoreId: 'rest_other' })).ok).toBe(false);
    expect(validateActiveBarrierReference(active, buildValidSnapshot({ status: 'COMPLETED' })).ok).toBe(false);

    expect(validateRecoverySnapshotStructure(buildValidSnapshot({ recoverySchemaVersion: 2 as 1 })).ok).toBe(false);
    expect(validateRecoverySnapshotStructure(buildValidSnapshot({ sourceDexieSchemaVersion: 1 as 2 })).ok).toBe(false);
    expect(
      validateRecoverySnapshotStructure(
        buildValidSnapshot({
          integrity: {
            algorithm: BACKUP_INTEGRITY_ALGORITHM,
            canonicalization: BACKUP_CANONICALIZATION_ID,
            sha256: 'NOT-HEX',
          },
        }),
      ).ok,
    ).toBe(false);

    // Extra unexpected store rejected inside snapshot data/recordCounts
    const badSnap = {
      ...buildValidSnapshot(),
      recordCounts: { ...buildValidSnapshot().recordCounts, settings: 0 },
      data: { ...buildValidSnapshot().data, settings: [] },
    };
    expect(validateRecoverySnapshotStructure(badSnap).ok).toBe(false);

    // Count mismatch rejected
    const mismatchSnap = buildValidSnapshot({
      recordCounts: { ...buildValidSnapshot().recordCounts, trips: 1 },
    });
    expect(validateRecoverySnapshotStructure(mismatchSnap).ok).toBe(false);
  });

  it('supports both sourceDexieSchemaVersion 2 (7 stores) and 3 (9 stores) and rejects hybrid/mismatched versions', () => {
    const validV3: RecoverySnapshotV1FromDexieV3 = {
      recoveryFormatId: RECOVERY_FORMAT_ID,
      recoverySchemaVersion: RECOVERY_SCHEMA_VERSION,
      snapshotId: 'snap_v3',
      restoreId: 'rest_v3',
      createdAt: TS,
      sourceAppVersion: '0.0.0',
      sourceDexieSchemaVersion: 3,
      status: 'READY',
      recordCounts: {
        categories: 0,
        trips: 0,
        friends: 0,
        tripFriends: 0,
        expenses: 0,
        expenseParticipants: 0,
        settlements: 0,
        cashPoolContributions: 0,
        expenseFundingAllocations: 0,
      },
      data: {
        categories: [],
        trips: [],
        friends: [],
        tripFriends: [],
        expenses: [],
        expenseParticipants: [],
        settlements: [],
        cashPoolContributions: [],
        expenseFundingAllocations: [],
      },
      integrity: {
        algorithm: BACKUP_INTEGRITY_ALGORITHM,
        canonicalization: BACKUP_CANONICALIZATION_ID,
        sha256: VALID_SHA,
      },
    };
    expect(validateRecoverySnapshotStructure(validV3)).toEqual({ ok: true, value: validV3 });

    // Unsupported version 4 rejected
    expect(validateRecoverySnapshotStructure({ ...validV3, sourceDexieSchemaVersion: 4 }).ok).toBe(false);

    // 7-store snapshot labelled version 3 rejected
    expect(
      validateRecoverySnapshotStructure({ ...buildValidSnapshot(), sourceDexieSchemaVersion: 3 }).ok,
    ).toBe(false);

    // 9-store snapshot labelled version 2 rejected
    expect(
      validateRecoverySnapshotStructure({ ...validV3, sourceDexieSchemaVersion: 2 }).ok,
    ).toBe(false);

    // Hybrid v2 snapshot containing only one Cash Pool store rejected
    const hybridV2 = {
      ...buildValidSnapshot(),
      recordCounts: { ...buildValidSnapshot().recordCounts, cashPoolContributions: 0 },
      data: { ...buildValidSnapshot().data, cashPoolContributions: [] },
    };
    expect(validateRecoverySnapshotStructure(hybridV2).ok).toBe(false);

    // Count mismatch on Cash Pool store in v3 rejected
    const badV3Count = {
      ...validV3,
      recordCounts: { ...validV3.recordCounts, expenseFundingAllocations: 2 },
    };
    expect(validateRecoverySnapshotStructure(badV3Count).ok).toBe(false);
  });
});
