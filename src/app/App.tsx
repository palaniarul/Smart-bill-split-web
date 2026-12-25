import type { ReactNode } from 'react';
import {
  buildBackupFilename,
  exportBackupV2,
  serializeBackupV2ForDownload,
} from '../data/backup/backupExporter';
import { prepareBackupImportFromFile } from '../data/backup/backupImporter';
import {
  executeFullReplacementRestore,
  replayRecoverySnapshot,
} from '../data/backup/restoreService';
import {
  getDefaultLedgerCoordinator,
  isWebLocksSupported,
} from '../data/coordination/ledgerCoordinator';
import { createDatabase } from '../data/database/schema';
import {
  DexieCategoryRepository,
  DexieDatabaseHealthRepository,
  DexieExpenseRepository,
  DexieFriendRepository,
  DexieSettlementRepository,
  DexieTripRepository,
} from '../data/repositories/dexieRepositories';
import {
  RECOVERY_METADATA_PAUSED_MESSAGE,
  RecoveryMetadataUnavailableError,
  STALE_TAB_SESSION_MESSAGE,
} from '../domain/backup/recoveryTypes';
import type { BackupUiService } from '../features/backup/BackupView';
import type { RecoveryBannerStatus } from '../features/backup/RecoveryStatusBanner';
import { AppShell } from './AppShell';
import { ErrorBoundary } from './ErrorBoundary';

const defaultDb = createDatabase();
const defaultCoordinator = getDefaultLedgerCoordinator();
// Bind mounted restore generation on startup when available; writes always re-verify authoritatively.
void defaultCoordinator.initializeMountedGeneration().catch(() => {
  // Handled fail-closed on every coordinated write attempt and surfaced via RecoveryStatusBanner.
});
const defaultHealthRepo = new DexieDatabaseHealthRepository(defaultDb, defaultCoordinator);
const defaultTripRepo = new DexieTripRepository(defaultDb, defaultCoordinator);
const defaultFriendRepo = new DexieFriendRepository(defaultDb, defaultCoordinator);
const defaultCategoryRepo = new DexieCategoryRepository(defaultDb);
const defaultExpenseRepo = new DexieExpenseRepository(defaultDb, defaultCoordinator);
const defaultSettlementRepo = new DexieSettlementRepository(defaultDb, defaultCoordinator);
const loadTripSettlements = (tripId: string) => defaultSettlementRepo.listByTrip(tripId, true);

async function loadRecoveryStatus(): Promise<RecoveryBannerStatus> {
  try {
    const { state, latestSnapshot } = await defaultCoordinator.readAuthoritativeState();
    if (state.activeRestore) {
      return {
        kind: 'recovery_required',
        activeRestoreId: state.activeRestoreId,
        activeSnapshotId: state.activeSnapshotId,
        snapshotStatus: latestSnapshot?.status ?? null,
      };
    }
    const mounted = defaultCoordinator.getMountedGeneration();
    if (mounted !== null && mounted !== state.restoreGeneration) {
      return {
        kind: 'stale_session',
        message: STALE_TAB_SESSION_MESSAGE,
      };
    }
    return { kind: 'ok' };
  } catch (error) {
    return {
      kind: 'metadata_unavailable',
      message:
        error instanceof RecoveryMetadataUnavailableError
          ? error.message
          : RECOVERY_METADATA_PAUSED_MESSAGE,
    };
  }
}

const defaultBackupService: BackupUiService = {
  isWebLocksSupported,
  getRecoveryStatus: loadRecoveryStatus,
  getCurrentCounts: async () => (await defaultHealthRepo.getHealthSnapshot()).counts,
  exportBackup: async () => {
    const envelope = await exportBackupV2(defaultDb);
    return {
      envelope,
      filename: buildBackupFilename(envelope.exportedAt),
      jsonText: serializeBackupV2ForDownload(envelope),
    };
  },
  prepareImportFromFile: (file) => prepareBackupImportFromFile(file),
  executeRestore: (plan, options) =>
    executeFullReplacementRestore(defaultDb, defaultCoordinator, plan, options),
  replayRecovery: (options) => replayRecoverySnapshot(defaultDb, defaultCoordinator, options),
  reloadApp: () => {
    window.location.reload();
  },
};

export function App(): ReactNode {
  return (
    <ErrorBoundary>
      <AppShell
        loadHealthSnapshot={() => defaultHealthRepo.getHealthSnapshot()}
        tripRepository={defaultTripRepo}
        friendRepository={defaultFriendRepo}
        categoryRepository={defaultCategoryRepo}
        expenseRepository={defaultExpenseRepo}
        settlementRepository={defaultSettlementRepo}
        loadTripSettlements={loadTripSettlements}
        backupService={defaultBackupService}
      />
    </ErrorBoundary>
  );
}
