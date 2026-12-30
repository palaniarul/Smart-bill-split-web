import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AppShell } from '../../src/app/AppShell';
import { MAX_ROUTE_RETRIES } from '../../src/app/RouteErrorBoundary';
import { SW_UPDATE_BLOCK_MESSAGES } from '../../src/app/swUpdateSafety';
import type { BackupUiService } from '../../src/features/backup/BackupView';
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

function makeBackupService(
  overrides: Partial<BackupUiService> = {},
): BackupUiService {
  return {
    isWebLocksSupported: () => true,
    getRecoveryStatus: vi.fn(async () => ({ kind: 'ok' as const })),
    getCurrentCounts: vi.fn(async () => mockHealth.counts),
    exportBackup: vi.fn(),
    prepareImportFromFile: vi.fn(),
    executeRestore: vi.fn(),
    replayRecovery: vi.fn(),
    reloadApp: vi.fn(),
    ...overrides,
  };
}

describe('M7.4.1 M-02 route-level ErrorBoundary for lazy routes', () => {
  it('loads a lazy route successfully inside AppShell', async () => {
    const loader = vi.fn(async () => ({
      default: () => <div>Loaded backup module content</div>,
    }));

    render(
      <AppShell
        loadHealthSnapshot={async () => mockHealth}
        backupService={makeBackupService()}
        initialHash="#/backup"
        lazyLoaders={{ backup: loader }}
      />,
    );

    expect(await screen.findByText('Loaded backup module content')).toBeVisible();
    expect(loader).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('navigation', { name: /primary navigation/i })).toBeVisible();
  });

  it('catches lazy import rejection without removing navigation shell and logs the error', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const loader = vi.fn(async () => {
      throw new Error('Failed to fetch dynamically imported module: BackupView.js');
    });

    render(
      <AppShell
        loadHealthSnapshot={async () => mockHealth}
        backupService={makeBackupService()}
        initialHash="#/backup"
        lazyLoaders={{ backup: loader }}
      />,
    );

    expect(
      await screen.findByRole('heading', { level: 2, name: /unable to load backup & restore/i }),
    ).toBeVisible();
    expect(
      screen.getByText(/Failed to fetch dynamically imported module: BackupView\.js/i),
    ).toBeVisible();
    // Global ErrorBoundary copy ("Something went wrong") must NOT replace the shell.
    expect(screen.queryByRole('heading', { name: /something went wrong/i })).toBeNull();
    // Navigation shell stays mounted and interactive.
    const primaryNav = screen.getByRole('navigation', { name: /primary navigation/i });
    expect(primaryNav).toBeVisible();
    expect(consoleSpy).toHaveBeenCalled();

    // Navigating away recovers cleanly to Trips.
    const tripsBtn = screen.getAllByRole('button', { name: /trips/i })[0];
    if (!tripsBtn) {
      throw new Error('Expected Trips navigation button');
    }
    fireEvent.click(tripsBtn);
    expect(await screen.findByText('Local Database Status')).toBeVisible();

    consoleSpy.mockRestore();
  });

  it('supports manual retry recovery when a subsequent dynamic import succeeds', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const loader = vi
      .fn<() => Promise<{ default: () => React.ReactNode }>>()
      .mockRejectedValueOnce(new Error('Network offline'))
      .mockResolvedValueOnce({
        default: () => <div>Recovered backup module</div>,
      });

    render(
      <AppShell
        loadHealthSnapshot={async () => mockHealth}
        backupService={makeBackupService()}
        initialHash="#/backup"
        lazyLoaders={{ backup: loader }}
      />,
    );

    const retryBtn = await screen.findByRole('button', { name: /retry/i });
    expect(loader).toHaveBeenCalledTimes(1);

    fireEvent.click(retryBtn);
    expect(await screen.findByText('Recovered backup module')).toBeVisible();
    expect(loader).toHaveBeenCalledTimes(2);

    consoleSpy.mockRestore();
  });

  it('caps manual retries without infinite retry loops and respects M-01 reload guard', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const loader = vi.fn(async () => {
      throw new Error('Chunk hash mismatch');
    });
    const reloadApp = vi.fn();

    render(
      <AppShell
        loadHealthSnapshot={async () => mockHealth}
        backupService={makeBackupService({
          reloadApp,
          getRecoveryStatus: vi.fn(async () => ({
            kind: 'recovery_required' as const,
            activeRestoreId: 'rest_9',
            activeSnapshotId: 'snap_9',
            snapshotStatus: 'FAILED' as const,
          })),
        })}
        initialHash="#/backup"
        lazyLoaders={{ backup: loader }}
      />,
    );

    // Wait for initial failure and recovery_required status to settle.
    const retryBtn = await screen.findByRole('button', { name: /retry/i });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /reload page/i })).toBeDisabled();
    });
    expect(screen.getByText(SW_UPDATE_BLOCK_MESSAGES.recovery_required)).toBeVisible();

    // Exhaust manual retries strictly up to MAX_ROUTE_RETRIES.
    for (let i = 0; i < MAX_ROUTE_RETRIES; i += 1) {
      fireEvent.click(await screen.findByRole('button', { name: /retry/i }));
    }

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^retry$/i })).toBeDisabled();
    });
    expect(screen.getByText(/retry limit reached/i)).toBeVisible();
    // 1 initial attempt + MAX_ROUTE_RETRIES manual retries (zero automatic loops).
    expect(loader).toHaveBeenCalledTimes(1 + MAX_ROUTE_RETRIES);
    expect(retryBtn).toBeDefined();
    expect(reloadApp).not.toHaveBeenCalled();

    consoleSpy.mockRestore();
  });
});
