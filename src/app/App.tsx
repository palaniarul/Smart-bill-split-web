import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  buildBackupFilename,
  exportBackupV3,
  serializeBackupV3ForDownload,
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
  DexieCashPoolRepository,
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
import { pauseAllCloudSyncLinks } from '../data/cloud/cloudSyncSchema';
import {
  subscribeToAuthState,
  type ManagerUserSummary,
} from '../data/firebase/authService';
import { testFirestoreConnection } from '../data/firebase/firebaseApp';
import type { Trip } from '../domain/entities/types';
import type { BackupUiService } from '../features/backup/BackupView';
import type { RecoveryBannerStatus } from '../features/backup/RecoveryStatusBanner';
import { ShareTripDialog } from '../features/cloud/ShareTripDialog';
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
const defaultCashPoolRepo = new DexieCashPoolRepository(defaultDb, defaultCoordinator);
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
    const envelope = await exportBackupV3(defaultDb);
    return {
      envelope,
      filename: buildBackupFilename(envelope.exportedAt),
      jsonText: serializeBackupV3ForDownload(envelope),
    };
  },
  prepareImportFromFile: (file) => prepareBackupImportFromFile(file),
  executeRestore: async (plan, options) => {
    const result = await executeFullReplacementRestore(defaultDb, defaultCoordinator, plan, options);
    // Prevent restored older backup from silently overwriting live cloud trips.
    await pauseAllCloudSyncLinks(
      'Paused after full-replacement backup restore. Review before syncing to cloud.',
    ).catch(() => {});
    return result;
  },
  replayRecovery: (options) => replayRecoverySnapshot(defaultDb, defaultCoordinator, options),
  reloadApp: () => {
    window.location.reload();
  },
};

function useServiceWorkerUpdate(isReloadSafeRef: { readonly current: boolean }): {
  readonly updateAvailable: boolean;
  readonly applyUpdate: () => void;
} {
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const reloadTriggeredRef = useRef(false);

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) {
      return;
    }

    let cancelled = false;
    let registrationRef: ServiceWorkerRegistration | null = null;
    let trackedInstalling: ServiceWorker | null = null;

    const onInstallingStateChange = (): void => {
      if (
        !cancelled &&
        trackedInstalling &&
        trackedInstalling.state === 'installed' &&
        navigator.serviceWorker.controller
      ) {
        setWaitingWorker(trackedInstalling);
      }
    };

    const onUpdateFound = (): void => {
      const installing = registrationRef?.installing;
      if (!installing) return;
      if (trackedInstalling) {
        trackedInstalling.removeEventListener('statechange', onInstallingStateChange);
      }
      trackedInstalling = installing;
      trackedInstalling.addEventListener('statechange', onInstallingStateChange);
    };

    const onControllerChange = (): void => {
      if (reloadTriggeredRef.current && isReloadSafeRef.current) {
        window.location.reload();
      } else if (reloadTriggeredRef.current && !isReloadSafeRef.current) {
        reloadTriggeredRef.current = false;
      }
    };

    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

    const register = (): void => {
      void navigator.serviceWorker
        .register('./sw.js')
        .then((registration) => {
          if (cancelled) return;
          registrationRef = registration;
          if (registration.waiting && navigator.serviceWorker.controller) {
            setWaitingWorker(registration.waiting);
          }
          registration.addEventListener('updatefound', onUpdateFound);
        })
        .catch((error: unknown) => {
          console.warn('Service worker registration skipped:', error);
        });
    };

    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register, { once: true });
    }

    return () => {
      cancelled = true;
      window.removeEventListener('load', register);
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      if (registrationRef) {
        registrationRef.removeEventListener('updatefound', onUpdateFound);
      }
      if (trackedInstalling) {
        trackedInstalling.removeEventListener('statechange', onInstallingStateChange);
      }
    };
  }, []);

  const applyUpdate = useCallback((): void => {
    if (!waitingWorker || !isReloadSafeRef.current) return;
    reloadTriggeredRef.current = true;
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  }, [waitingWorker, isReloadSafeRef]);

  return {
    updateAvailable: waitingWorker !== null,
    applyUpdate,
  };
}

export function App(): ReactNode {
  const isReloadSafeRef = useRef(true);
  const [cloudUser, setCloudUser] = useState<ManagerUserSummary | null>(null);
  const [shareTripTarget, setShareTripTarget] = useState<Trip | null>(null);

  const handleSwReloadSafetyChange = useCallback((canReload: boolean): void => {
    isReloadSafeRef.current = canReload;
  }, []);
  const swUpdate = useServiceWorkerUpdate(isReloadSafeRef);

  useEffect(() => {
    void testFirestoreConnection();
    const unsubscribe = subscribeToAuthState((snapshot) => {
      setCloudUser(snapshot.user);
    });
    return unsubscribe;
  }, []);

  return (
    <ErrorBoundary>
      <AppShell
        loadHealthSnapshot={() => defaultHealthRepo.getHealthSnapshot()}
        tripRepository={defaultTripRepo}
        friendRepository={defaultFriendRepo}
        categoryRepository={defaultCategoryRepo}
        expenseRepository={defaultExpenseRepo}
        cashPoolRepository={defaultCashPoolRepo}
        settlementRepository={defaultSettlementRepo}
        loadTripSettlements={loadTripSettlements}
        backupService={defaultBackupService}
        swUpdateAvailable={swUpdate.updateAvailable}
        onApplySwUpdate={swUpdate.applyUpdate}
        onSwReloadSafetyChange={handleSwReloadSafetyChange}
        cloudUser={cloudUser}
        onCloudUserChange={setCloudUser}
        onOpenShareDialog={(trip) => setShareTripTarget(trip)}
      />
      {shareTripTarget && (
        <ShareTripDialog
          open={shareTripTarget !== null}
          trip={shareTripTarget}
          localDb={defaultDb}
          user={cloudUser}
          onUserSignedIn={(signedIn) => setCloudUser(signedIn)}
          onClose={() => setShareTripTarget(null)}
        />
      )}
    </ErrorBoundary>
  );
}
