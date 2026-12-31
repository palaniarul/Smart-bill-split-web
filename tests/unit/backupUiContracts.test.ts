import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  RECOVERY_METADATA_PAUSED_MESSAGE,
  STALE_TAB_SESSION_MESSAGE,
  WEB_LOCKS_UNAVAILABLE_MESSAGE,
} from '../../src/domain/backup/recoveryTypes';
import { BackupView, type BackupUiService } from '../../src/features/backup/BackupView';
import { RecoveryStatusBanner } from '../../src/features/backup/RecoveryStatusBanner';

function makeStubService(webLocksSupported = true): BackupUiService {
  return {
    isWebLocksSupported: () => webLocksSupported,
    getRecoveryStatus: vi.fn(async () => ({ kind: 'ok' as const })),
    getCurrentCounts: vi.fn(async () => ({
      categories: 7,
      trips: 1,
      friends: 2,
      tripFriends: 2,
      expenses: 3,
      expenseParticipants: 6,
      settlements: 1,
      cashPoolContributions: 0,
      expenseFundingAllocations: 0,
    })),
    exportBackup: vi.fn(),
    prepareImportFromFile: vi.fn(),
    executeRestore: vi.fn(),
    replayRecovery: vi.fn(),
    reloadApp: vi.fn(),
  };
}

describe('M6.3.3 BackupView & RecoveryStatusBanner rendering and safety contracts', () => {
  it('renders non-dismissible recovery, metadata-paused, and stale-session banners with approved wording', () => {
    expect(
      renderToStaticMarkup(
        createElement(RecoveryStatusBanner, {
          status: { kind: 'ok' },
          onOpenBackup: () => {},
          onReload: () => {},
        }),
      ),
    ).toBe('');

    const recoveryHtml = renderToStaticMarkup(
      createElement(RecoveryStatusBanner, {
        status: {
          kind: 'recovery_required',
          activeRestoreId: 'rest_123',
          activeSnapshotId: 'snap_456',
          snapshotStatus: 'FAILED',
        },
        onOpenBackup: () => {},
        onReload: () => {},
      }),
    );
    expect(recoveryHtml).toContain('Recovery required');
    expect(recoveryHtml).toContain('snap_456');
    expect(recoveryHtml).toContain('FAILED');
    expect(recoveryHtml).toContain('Open Recovery');
    expect(recoveryHtml.toLowerCase()).not.toContain('dismiss');

    const pausedHtml = renderToStaticMarkup(
      createElement(RecoveryStatusBanner, {
        status: {
          kind: 'metadata_unavailable',
          message: RECOVERY_METADATA_PAUSED_MESSAGE,
        },
        onOpenBackup: () => {},
        onReload: () => {},
      }),
    );
    expect(pausedHtml).toContain(RECOVERY_METADATA_PAUSED_MESSAGE);
    expect(pausedHtml).toContain('Export Backup');
    expect(pausedHtml).toContain('Refresh');
    expect(pausedHtml.toLowerCase()).not.toContain('dismiss');

    const staleHtml = renderToStaticMarkup(
      createElement(RecoveryStatusBanner, {
        status: {
          kind: 'stale_session',
          message: STALE_TAB_SESSION_MESSAGE,
        },
        onOpenBackup: () => {},
        onReload: () => {},
      }),
    );
    expect(staleHtml).toContain(STALE_TAB_SESSION_MESSAGE);
    expect(staleHtml).toContain('Reload Page');
  });

  it('renders BackupView export, restore file selection, Web Locks disabled notice, and recovery replay UI', () => {
    const noLocksHtml = renderToStaticMarkup(
      createElement(BackupView, {
        service: makeStubService(false),
        recoveryStatus: { kind: 'ok' },
        onRecoveryStatusChange: () => {},
      }),
    );
    expect(noLocksHtml).toContain('Export Complete Backup');
    expect(noLocksHtml).toContain('Restore from Backup File (Full Replacement)');
    expect(noLocksHtml).toContain(WEB_LOCKS_UNAVAILABLE_MESSAGE);
    expect(noLocksHtml).toContain('Exporting a backup remains available');

    const replayHtml = renderToStaticMarkup(
      createElement(BackupView, {
        service: makeStubService(true),
        recoveryStatus: {
          kind: 'recovery_required',
          activeRestoreId: 'rest_abc',
          activeSnapshotId: 'snap_xyz',
          snapshotStatus: 'FAILED',
        },
        onRecoveryStatusChange: () => {},
      }),
    );
    expect(replayHtml).toContain('Recovery Replay Required');
    expect(replayHtml).toContain('snap_xyz');
    expect(replayHtml).toContain('Restore Pre-Restore Snapshot');
    expect(replayHtml).toContain('cannot guarantee detection of every suspended, older, or uncontrolled tab');
  });

  it('verifies backup UI source keeps strict safety contracts (no window.alert/open, no localStorage reads, requires REPLACE + Export reminder)', () => {
    const backupViewSrc = readFileSync('src/features/backup/BackupView.tsx', 'utf8');
    const bannerSrc = readFileSync('src/features/backup/RecoveryStatusBanner.tsx', 'utf8');
    const combined = `${backupViewSrc}\n${bannerSrc}`;

    expect(combined).not.toContain('window.alert');
    expect(combined).not.toContain('window.open');
    expect(combined).not.toContain('localStorage.getItem');
    expect(backupViewSrc).toContain('Export Current Data First');
    expect(backupViewSrc).toContain('RESTORE_CONFIRMATION_PHRASE');
    expect(backupViewSrc).toContain('closeOtherTabsConfirmed');
    expect(backupViewSrc).toContain('cannot guarantee detection');
    expect(backupViewSrc).toContain('all 9 local ledger stores');
    expect(backupViewSrc).toContain('Backup Format v3');
    expect(backupViewSrc).toContain('Legacy v2 Backup Detected');
    expect(backupViewSrc).not.toContain('all 7 stores');
  });
});
