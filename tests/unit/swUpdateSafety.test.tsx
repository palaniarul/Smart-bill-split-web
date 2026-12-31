import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AppShell } from '../../src/app/AppShell';
import {
  evaluateSwUpdateSafety,
  SW_UPDATE_BLOCK_MESSAGES,
} from '../../src/app/swUpdateSafety';
import {
  BACKUP_FORMAT_ID,
  BACKUP_V3_SCHEMA_VERSION,
  type ValidatedRestorePlan,
} from '../../src/domain/backup/backupV3Types';
import type { BackupUiService } from '../../src/features/backup/BackupView';
import type { RecoveryBannerStatus } from '../../src/features/backup/RecoveryStatusBanner';
import type { DatabaseHealthSnapshot } from '../../src/data/repositories/interfaces';

const mockHealth: DatabaseHealthSnapshot = {
  databaseName: 'smart-split-bills-db',
  schemaVersion: 3,
  counts: {
    trips: 0,
    friends: 0,
    tripFriends: 0,
    categories: 8,
    expenses: 0,
    expenseParticipants: 0,
    settlements: 0,
    cashPoolContributions: 0,
    expenseFundingAllocations: 0,
  },
};

function makeDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makePlan(): ValidatedRestorePlan {
  const counts = {
    categories: 8,
    trips: 0,
    friends: 0,
    tripFriends: 0,
    expenses: 0,
    expenseParticipants: 0,
    settlements: 0,
    cashPoolContributions: 0,
    expenseFundingAllocations: 0,
  };
  const emptyData = {
    categories: [],
    trips: [],
    friends: [],
    tripFriends: [],
    expenses: [],
    expenseParticipants: [],
    settlements: [],
    cashPoolContributions: [],
    expenseFundingAllocations: [],
  };
  return {
    formatId: BACKUP_FORMAT_ID,
    backupSchemaVersion: BACKUP_V3_SCHEMA_VERSION,
    normalizedFromVersion: null,
    appVersion: '0.0.0',
    exportedAt: '2026-12-25T00:00:00.000Z',
    sourcePlatform: 'WEB',
    recordCounts: counts,
    data: emptyData,
    sha256: 'a'.repeat(64),
    byteSize: 256,
    totalRecords: 8,
    archivedTripCount: 0,
    archivedFriendCount: 0,
    deletedExpenseCount: 0,
    deletedSettlementCount: 0,
    deletedContributionCount: 0,
  };
}

function makeService(overrides: Partial<BackupUiService> = {}): BackupUiService {
  return {
    isWebLocksSupported: () => true,
    getRecoveryStatus: vi.fn(async () => ({ kind: 'ok' as const })),
    getCurrentCounts: vi.fn(async () => mockHealth.counts),
    exportBackup: vi.fn(),
    prepareImportFromFile: vi.fn(async () => ({ ok: true as const, plan: makePlan() })),
    executeRestore: vi.fn(),
    replayRecovery: vi.fn(),
    reloadApp: vi.fn(),
    ...overrides,
  };
}

describe('M7.4.1 M-01 safe service worker update policy', () => {
  it('allows reload only in ok/stale_session states with no active restore or replay', () => {
    expect(
      evaluateSwUpdateSafety({
        restoreInProgress: false,
        replayInProgress: false,
        recoveryStatusKind: 'ok',
      }),
    ).toEqual({ canReload: true, blockReason: null, message: null });

    expect(
      evaluateSwUpdateSafety({
        restoreInProgress: false,
        replayInProgress: false,
        recoveryStatusKind: 'stale_session',
      }),
    ).toEqual({ canReload: true, blockReason: null, message: null });

    expect(
      evaluateSwUpdateSafety({
        restoreInProgress: true,
        replayInProgress: false,
        recoveryStatusKind: 'ok',
      }),
    ).toEqual({
      canReload: false,
      blockReason: 'restore_in_progress',
      message: SW_UPDATE_BLOCK_MESSAGES.restore_in_progress,
    });

    expect(
      evaluateSwUpdateSafety({
        restoreInProgress: false,
        replayInProgress: true,
        recoveryStatusKind: 'recovery_required',
      }),
    ).toEqual({
      canReload: false,
      blockReason: 'replay_in_progress',
      message: SW_UPDATE_BLOCK_MESSAGES.replay_in_progress,
    });

    expect(
      evaluateSwUpdateSafety({
        restoreInProgress: false,
        replayInProgress: false,
        recoveryStatusKind: 'recovery_required',
      }),
    ).toEqual({
      canReload: false,
      blockReason: 'recovery_required',
      message: SW_UPDATE_BLOCK_MESSAGES.recovery_required,
    });

    expect(
      evaluateSwUpdateSafety({
        restoreInProgress: false,
        replayInProgress: false,
        recoveryStatusKind: 'metadata_unavailable',
      }),
    ).toEqual({
      canReload: false,
      blockReason: 'metadata_unavailable',
      message: SW_UPDATE_BLOCK_MESSAGES.metadata_unavailable,
    });
  });

  it('allows normal safe update when no operation or barrier is active', async () => {
    const onApplySwUpdate = vi.fn();
    const safetyStates: boolean[] = [];

    render(
      <AppShell
        loadHealthSnapshot={async () => mockHealth}
        backupService={makeService()}
        initialHash="#/trips"
        swUpdateAvailable
        onApplySwUpdate={onApplySwUpdate}
        onSwReloadSafetyChange={(canReload) => safetyStates.push(canReload)}
      />,
    );

    const updateButton = await screen.findByRole('button', { name: /reload to update/i });
    expect(updateButton).toBeEnabled();
    fireEvent.click(updateButton);

    expect(onApplySwUpdate).toHaveBeenCalledTimes(1);
    expect(safetyStates.at(-1)).toBe(true);
  });

  it('blocks update reload during active restore and re-enables once safe state returns', async () => {
    const onApplySwUpdate = vi.fn();
    const safetyStates: boolean[] = [];
    const deferredRestore = makeDeferred<never>();

    const service = makeService({
      executeRestore: vi.fn(() => deferredRestore.promise),
    });

    render(
      <AppShell
        loadHealthSnapshot={async () => mockHealth}
        backupService={service}
        initialHash="#/backup"
        swUpdateAvailable
        onApplySwUpdate={onApplySwUpdate}
        onSwReloadSafetyChange={(canReload) => safetyStates.push(canReload)}
      />,
    );

    const fileInput = (await screen.findByLabelText(/select backup file/i)) as HTMLInputElement;
    const file = new File(['{}'], 'backup.json', { type: 'application/json' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(await screen.findByText(/backup file validated/i)).toBeVisible();

    fireEvent.click(
      screen.getByRole('checkbox', {
        name: /i confirm all other smart split bills tabs/i,
      }),
    );
    fireEvent.change(screen.getByLabelText(/type replace/i), { target: { value: 'REPLACE' } });

    const replaceButton = screen.getByRole('button', { name: /replace entire ledger/i });
    expect(replaceButton).toBeEnabled();
    fireEvent.click(replaceButton);

    const updateButton = screen.getByRole('button', { name: /reload to update/i });
    await waitFor(() => {
      expect(updateButton).toBeDisabled();
    });
    expect(screen.getByText(SW_UPDATE_BLOCK_MESSAGES.restore_in_progress)).toBeVisible();
    expect(safetyStates.at(-1)).toBe(false);

    fireEvent.click(updateButton);
    expect(onApplySwUpdate).not.toHaveBeenCalled();

    // Simulate pre-barrier failure so recovery status stays 'ok' when restore settles.
    deferredRestore.reject(new Error('Pre-barrier snapshot failed'));

    await waitFor(() => {
      expect(updateButton).toBeEnabled();
    });
    expect(safetyStates.at(-1)).toBe(true);
    fireEvent.click(updateButton);
    expect(onApplySwUpdate).toHaveBeenCalledTimes(1);
  });

  it('blocks update reload when recovery is required and during active replay, then re-enables on completion', async () => {
    const onApplySwUpdate = vi.fn();
    let currentStatus: RecoveryBannerStatus = {
      kind: 'recovery_required',
      activeRestoreId: 'rest_1',
      activeSnapshotId: 'snap_1',
      snapshotStatus: 'FAILED',
    };
    const deferredReplay = makeDeferred<{
      restoreId: string;
      snapshotId: string;
      restoreGeneration: number;
      recordCounts: typeof mockHealth.counts;
      completedAt: string;
      isRecoveryReplay: boolean;
    }>();

    const service = makeService({
      getRecoveryStatus: vi.fn(async () => currentStatus),
      replayRecovery: vi.fn(() => deferredReplay.promise),
    });

    render(
      <AppShell
        loadHealthSnapshot={async () => mockHealth}
        backupService={service}
        initialHash="#/backup"
        swUpdateAvailable
        onApplySwUpdate={onApplySwUpdate}
      />,
    );

    const updateButton = await screen.findByRole('button', { name: /reload to update/i });
    await waitFor(() => {
      expect(updateButton).toBeDisabled();
    });
    expect(screen.getByText(SW_UPDATE_BLOCK_MESSAGES.recovery_required)).toBeVisible();
    fireEvent.click(updateButton);
    expect(onApplySwUpdate).not.toHaveBeenCalled();

    // Start recovery replay — reason updates to active replay.
    fireEvent.click(
      await screen.findByRole('checkbox', {
        name: /i confirm all other smart split bills tabs/i,
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: /restore pre-restore snapshot/i }));

    await waitFor(() => {
      expect(screen.getByText(SW_UPDATE_BLOCK_MESSAGES.replay_in_progress)).toBeVisible();
    });
    expect(updateButton).toBeDisabled();
    fireEvent.click(updateButton);
    expect(onApplySwUpdate).not.toHaveBeenCalled();

    // Complete replay and transition recovery status back to safe 'ok'.
    currentStatus = { kind: 'ok' };
    deferredReplay.resolve({
      restoreId: 'rest_1',
      snapshotId: 'snap_1',
      restoreGeneration: 1,
      recordCounts: mockHealth.counts,
      completedAt: '2026-12-25T00:05:00.000Z',
      isRecoveryReplay: true,
    });

    await waitFor(() => {
      expect(updateButton).toBeEnabled();
    });
    fireEvent.click(updateButton);
    expect(onApplySwUpdate).toHaveBeenCalledTimes(1);
  });

  it('blocks update reload when recovery metadata is unavailable', async () => {
    const onApplySwUpdate = vi.fn();
    const service = makeService({
      getRecoveryStatus: vi.fn(async () => ({
        kind: 'metadata_unavailable' as const,
        message: 'Recovery metadata missing.',
      })),
    });

    render(
      <AppShell
        loadHealthSnapshot={async () => mockHealth}
        backupService={service}
        initialHash="#/trips"
        swUpdateAvailable
        onApplySwUpdate={onApplySwUpdate}
      />,
    );

    const updateButton = await screen.findByRole('button', { name: /reload to update/i });
    await waitFor(() => {
      expect(updateButton).toBeDisabled();
    });
    expect(screen.getByText(SW_UPDATE_BLOCK_MESSAGES.metadata_unavailable)).toBeVisible();
    fireEvent.click(updateButton);
    expect(onApplySwUpdate).not.toHaveBeenCalled();
  });
});
