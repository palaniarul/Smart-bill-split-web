import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type LazyExoticComponent,
  type ReactNode,
} from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  Database,
  HardDrive,
  Receipt,
  RefreshCw,
  Scale,
  ShieldAlert,
  WalletCards,
} from 'lucide-react';
import { RECOVERY_METADATA_PAUSED_MESSAGE } from '../domain/backup/recoveryTypes';
import type { Settlement } from '../domain/entities/types';
import type {
  CashPoolRepository,
  CategoryRepository,
  DatabaseHealthSnapshot,
  ExpenseRepository,
  FriendRepository,
  SettlementRepository,
  TripRepository,
} from '../data/repositories/interfaces';
import type {
  BackupOperationState,
  BackupViewProps,
  BackupUiService,
} from '../features/backup/BackupView';
import {
  RecoveryStatusBanner,
  type RecoveryBannerStatus,
} from '../features/backup/RecoveryStatusBanner';
import type { BalancesViewProps } from '../features/balances/BalancesView';
import { CloudAccountPanel } from '../features/cloud/CloudAccountPanel';
import type { SharedTripViewProps } from '../features/cloud/SharedTripView';
import type { ExpensesViewProps } from '../features/expenses/ExpensesView';
import type { ReportsViewProps } from '../features/reports/ReportsView';
import type { SettlementsViewProps } from '../features/settlements/SettlementsView';
import { TripsAndFriendsView } from '../features/trips/TripsAndFriendsView';
import type { ManagerUserSummary } from '../data/firebase/authService';
import type { Trip } from '../domain/entities/types';
import {
  ensureInitialHistoryState,
  navigateBackOrFallback,
  navigatePush,
  navigateReplace,
  runWithUnsavedGuard,
  subscribeNavigation,
} from './navigation';
import { RouteErrorBoundary } from './RouteErrorBoundary';
import { APP_ROUTES, resolveHashRoute, type RouteDefinition, type RouteKey } from './routes';
import { evaluateSwUpdateSafety } from './swUpdateSafety';

export interface LazyRouteLoaders {
  readonly backup: () => Promise<{ default: ComponentType<BackupViewProps> }>;
  readonly balances: () => Promise<{ default: ComponentType<BalancesViewProps> }>;
  readonly expenses: () => Promise<{ default: ComponentType<ExpensesViewProps> }>;
  readonly reports: () => Promise<{ default: ComponentType<ReportsViewProps> }>;
  readonly settlements: () => Promise<{ default: ComponentType<SettlementsViewProps> }>;
  readonly sharedTrip: () => Promise<{ default: ComponentType<SharedTripViewProps> }>;
}

const DEFAULT_LAZY_LOADERS: LazyRouteLoaders = {
  backup: () => import('../features/backup/BackupView').then((mod) => ({ default: mod.BackupView })),
  balances: () =>
    import('../features/balances/BalancesView').then((mod) => ({ default: mod.BalancesView })),
  expenses: () =>
    import('../features/expenses/ExpensesView').then((mod) => ({ default: mod.ExpensesView })),
  reports: () =>
    import('../features/reports/ReportsView').then((mod) => ({ default: mod.ReportsView })),
  settlements: () =>
    import('../features/settlements/SettlementsView').then((mod) => ({
      default: mod.SettlementsView,
    })),
  sharedTrip: () =>
    import('../features/cloud/SharedTripView').then((mod) => ({
      default: mod.SharedTripView,
    })),
};

interface LazyRouteComponents {
  backup: LazyExoticComponent<ComponentType<BackupViewProps>>;
  balances: LazyExoticComponent<ComponentType<BalancesViewProps>>;
  expenses: LazyExoticComponent<ComponentType<ExpensesViewProps>>;
  reports: LazyExoticComponent<ComponentType<ReportsViewProps>>;
  settlements: LazyExoticComponent<ComponentType<SettlementsViewProps>>;
  sharedTrip: LazyExoticComponent<ComponentType<SharedTripViewProps>>;
}

function buildLazyComponents(loaders: LazyRouteLoaders): LazyRouteComponents {
  return {
    backup: lazy(loaders.backup),
    balances: lazy(loaders.balances),
    expenses: lazy(loaders.expenses),
    reports: lazy(loaders.reports),
    settlements: lazy(loaders.settlements),
    sharedTrip: lazy(loaders.sharedTrip),
  };
}

const ROUTE_ICONS: Readonly<Record<RouteKey, ReactNode>> = {
  trips: <WalletCards className="h-5 w-5" aria-hidden="true" />,
  expenses: <Receipt className="h-5 w-5" aria-hidden="true" />,
  balances: <Scale className="h-5 w-5" aria-hidden="true" />,
  settlements: <ArrowLeftRight className="h-5 w-5" aria-hidden="true" />,
  reports: <BarChart3 className="h-5 w-5" aria-hidden="true" />,
  backup: <HardDrive className="h-5 w-5" aria-hidden="true" />,
};

export interface AppShellProps {
  readonly loadHealthSnapshot: () => Promise<DatabaseHealthSnapshot>;
  readonly tripRepository?: TripRepository;
  readonly friendRepository?: FriendRepository;
  readonly categoryRepository?: CategoryRepository;
  readonly expenseRepository?: ExpenseRepository;
  readonly cashPoolRepository?: CashPoolRepository;
  readonly settlementRepository?: SettlementRepository;
  readonly loadTripSettlements?: (tripId: string) => Promise<readonly Settlement[]>;
  readonly backupService?: BackupUiService;
  readonly initialHash?: string;
  readonly swUpdateAvailable?: boolean;
  readonly onApplySwUpdate?: () => void;
  readonly onSwReloadSafetyChange?: (canReload: boolean) => void;
  readonly lazyLoaders?: Partial<LazyRouteLoaders>;
  readonly cloudUser?: ManagerUserSummary | null;
  readonly onCloudUserChange?: (user: ManagerUserSummary | null) => void;
  readonly onOpenShareDialog?: (trip: Trip) => void;
}

type DbStatus =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly snapshot: DatabaseHealthSnapshot }
  | { readonly state: 'error'; readonly message: string };

export function AppShell({
  loadHealthSnapshot,
  tripRepository,
  friendRepository,
  categoryRepository,
  expenseRepository,
  cashPoolRepository,
  settlementRepository,
  loadTripSettlements,
  backupService,
  initialHash,
  swUpdateAvailable = false,
  onApplySwUpdate,
  onSwReloadSafetyChange,
  lazyLoaders,
  cloudUser = null,
  onCloudUserChange,
  onOpenShareDialog,
}: AppShellProps): ReactNode {
  const [hash, setHash] = useState<string>(() => initialHash ?? window.location.hash);
  const [dbStatus, setDbStatus] = useState<DbStatus>({ state: 'loading' });
  const [recoveryStatus, setRecoveryStatus] = useState<RecoveryBannerStatus>({ kind: 'ok' });
  const [operationState, setOperationState] = useState<BackupOperationState>({
    restoreInProgress: false,
    replayInProgress: false,
  });
  const operationStateRef = useRef<BackupOperationState>(operationState);
  const recoveryStatusRef = useRef<RecoveryBannerStatus>(recoveryStatus);
  recoveryStatusRef.current = recoveryStatus;

  const mergedLoadersRef = useRef<LazyRouteLoaders>({
    ...DEFAULT_LAZY_LOADERS,
    ...lazyLoaders,
  });
  mergedLoadersRef.current = {
    ...DEFAULT_LAZY_LOADERS,
    ...lazyLoaders,
  };
  const lazyComponentsRef = useRef<LazyRouteComponents | null>(null);
  if (lazyComponentsRef.current === null) {
    lazyComponentsRef.current = buildLazyComponents(mergedLoadersRef.current);
  }
  const [, setLazyRetryVersion] = useState(0);

  const retryLazyRoute = useCallback((route: keyof LazyRouteLoaders): void => {
    const components = lazyComponentsRef.current;
    if (!components) return;
    const loaders = mergedLoadersRef.current;
    if (route === 'backup') {
      components.backup = lazy(loaders.backup);
    } else if (route === 'balances') {
      components.balances = lazy(loaders.balances);
    } else if (route === 'expenses') {
      components.expenses = lazy(loaders.expenses);
    } else if (route === 'reports') {
      components.reports = lazy(loaders.reports);
    } else if (route === 'settlements') {
      components.settlements = lazy(loaders.settlements);
    } else if (route === 'sharedTrip') {
      components.sharedTrip = lazy(loaders.sharedTrip);
    }
    setLazyRetryVersion((v) => v + 1);
  }, []);

  const swUpdateSafety = evaluateSwUpdateSafety({
    restoreInProgress: operationState.restoreInProgress,
    replayInProgress: operationState.replayInProgress,
    recoveryStatusKind: recoveryStatus.kind,
  });

  useEffect(() => {
    onSwReloadSafetyChange?.(swUpdateSafety.canReload);
  }, [onSwReloadSafetyChange, swUpdateSafety.canReload]);

  const handleOperationStateChange = useCallback(
    (next: BackupOperationState): void => {
      operationStateRef.current = next;
      setOperationState(next);
      const liveSafety = evaluateSwUpdateSafety({
        restoreInProgress: next.restoreInProgress,
        replayInProgress: next.replayInProgress,
        recoveryStatusKind: recoveryStatusRef.current.kind,
      });
      onSwReloadSafetyChange?.(liveSafety.canReload);
    },
    [onSwReloadSafetyChange],
  );

  const handleApplySwUpdate = useCallback((): void => {
    if (!onApplySwUpdate) return;
    const liveSafety = evaluateSwUpdateSafety({
      restoreInProgress: operationStateRef.current.restoreInProgress,
      replayInProgress: operationStateRef.current.replayInProgress,
      recoveryStatusKind: recoveryStatusRef.current.kind,
    });
    if (!liveSafety.canReload) {
      return;
    }
    onApplySwUpdate();
  }, [onApplySwUpdate]);

  useEffect(() => {
    const initial = ensureInitialHistoryState(initialHash);
    setHash(initial.ssbHash);
    return subscribeNavigation((nextHash) => {
      setHash(nextHash);
    });
  }, [initialHash]);

  const refreshHealthSnapshot = useCallback((): void => {
    void loadHealthSnapshot()
      .then((snapshot) => {
        setDbStatus({ state: 'ready', snapshot });
      })
      .catch((error: unknown) => {
        const message =
          error instanceof Error ? error.message : 'Unable to initialize local database.';
        setDbStatus({ state: 'error', message });
      });
  }, [loadHealthSnapshot]);

  useEffect(() => {
    let cancelled = false;
    void loadHealthSnapshot()
      .then((snapshot) => {
        if (!cancelled) {
          setDbStatus({ state: 'ready', snapshot });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          const message =
            error instanceof Error ? error.message : 'Unable to initialize local database.';
          setDbStatus({ state: 'error', message });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [loadHealthSnapshot]);

  const refreshRecoveryStatus = useCallback((): void => {
    if (!backupService) return;
    void backupService
      .getRecoveryStatus()
      .then((status) => {
        recoveryStatusRef.current = status;
        setRecoveryStatus(status);
        const liveSafety = evaluateSwUpdateSafety({
          restoreInProgress: operationStateRef.current.restoreInProgress,
          replayInProgress: operationStateRef.current.replayInProgress,
          recoveryStatusKind: status.kind,
        });
        onSwReloadSafetyChange?.(liveSafety.canReload);
      })
      .catch(() => {
        const fallback: RecoveryBannerStatus = {
          kind: 'metadata_unavailable',
          message: RECOVERY_METADATA_PAUSED_MESSAGE,
        };
        recoveryStatusRef.current = fallback;
        setRecoveryStatus(fallback);
        onSwReloadSafetyChange?.(false);
      });
  }, [backupService, onSwReloadSafetyChange]);

  useEffect(() => {
    if (!backupService) return;
    refreshRecoveryStatus();
    const onFocus = (): void => refreshRecoveryStatus();
    const onVisibility = (): void => {
      if (document.visibilityState === 'visible') {
        refreshRecoveryStatus();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [backupService, refreshRecoveryStatus]);

  const resolved = resolveHashRoute(hash);

  const navigateHash = useCallback((targetHash: string): void => {
    runWithUnsavedGuard(() => {
      navigatePush(targetHash);
    });
  }, []);

  const replaceHash = useCallback((targetHash: string): void => {
    runWithUnsavedGuard(() => {
      navigateReplace(targetHash);
    });
  }, []);

  const backOrFallback = useCallback((fallbackHash: string): void => {
    runWithUnsavedGuard(() => {
      navigateBackOrFallback(fallbackHash);
    });
  }, []);

  const navigate = (route: RouteDefinition): void => {
    replaceHash(route.hash);
  };

  const activeKey: RouteKey | null = resolved.kind === 'matched' ? resolved.route.key : null;
  const LazyComponents = lazyComponentsRef.current;
  const safeReloadHandler = (): void => {
    const liveSafety = evaluateSwUpdateSafety({
      restoreInProgress: operationStateRef.current.restoreInProgress,
      replayInProgress: operationStateRef.current.replayInProgress,
      recoveryStatusKind: recoveryStatusRef.current.kind,
    });
    if (!liveSafety.canReload) {
      return;
    }
    if (backupService) {
      backupService.reloadApp();
    } else {
      window.location.reload();
    }
  };

  if (resolved.kind === 'shared_trip') {
    return (
      <RouteErrorBoundary
        routeKey="shared_trip"
        routeLabel="Shared Trip View"
        onRetry={() => retryLazyRoute('sharedTrip')}
        onReload={() => window.location.reload()}
      >
        <Suspense
          fallback={
            <div className="min-h-screen bg-slate-50 px-4 py-12 text-center text-sm text-slate-600">
              Loading shared trip…
            </div>
          }
        >
          <LazyComponents.sharedTrip
            shareToken={resolved.shareToken}
            onOpenAppHome={() => navigateHash('#/trips')}
          />
        </Suspense>
      </RouteErrorBoundary>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 md:flex-row">
      {/* Desktop navigation rail */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
        <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-700 text-sm font-bold text-white">
            SS
          </div>
          <div>
            <p className="text-sm font-semibold leading-tight text-slate-900">Smart Split Bills</p>
            <p className="text-xs text-slate-500">Offline-first trip ledger</p>
          </div>
        </div>
        <nav aria-label="Primary navigation" className="flex-1 space-y-1 p-3">
          {APP_ROUTES.map((route) => {
            const isActive = activeKey === route.key;
            return (
              <button
                key={route.key}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => navigate(route)}
                className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${
                  isActive
                    ? 'bg-brand-50 text-brand-800 ring-1 ring-brand-100'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className={isActive ? 'text-brand-700' : 'text-slate-400'}>
                  {ROUTE_ICONS[route.key]}
                </span>
                <span className="flex-1">{route.label}</span>
                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                  {route.milestone}
                </span>
              </button>
            );
          })}
        </nav>
        <div className="border-t border-slate-200 p-4 text-xs leading-relaxed text-slate-500">
          One manager. Multiple friends. One trustworthy trip ledger.
        </div>
      </aside>

      {/* Main content area */}
      <div className="flex min-w-0 flex-1 flex-col pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-0">
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur md:px-8">
          <div className="flex items-center gap-3 md:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-700 text-xs font-bold text-white">
              SS
            </div>
            <div>
              <p className="text-sm font-semibold leading-tight text-slate-900">
                Smart Split Bills
              </p>
              <p className="text-[11px] text-slate-500">Offline-first ledger</p>
            </div>
          </div>
          <h1 className="hidden text-lg font-semibold text-slate-900 md:block">
            {resolved.kind === 'matched' ? resolved.route.label : 'Page Not Found'}
          </h1>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-100 bg-brand-50 px-3 py-1 text-xs font-medium text-brand-800">
            <Database className="h-3.5 w-3.5" aria-hidden="true" />
            {dbStatus.state === 'ready'
              ? `Local DB v${dbStatus.snapshot.schemaVersion}`
              : dbStatus.state === 'loading'
                ? 'Connecting…'
                : 'DB Error'}
          </span>
        </header>

        <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6 md:px-8 md:py-8">
          {/* Non-dismissible recovery / metadata / stale-session banner */}
          <RecoveryStatusBanner
            status={recoveryStatus}
            onOpenBackup={() => navigateHash('#/backup')}
            onReload={() => {
              if (backupService) {
                backupService.reloadApp();
              } else {
                window.location.reload();
              }
            }}
          />

          {/* Optional service worker update prompt (user-triggered and gated by M-01 safety state) */}
          {swUpdateAvailable && onApplySwUpdate && (
            <div
              role="status"
              className="mb-6 flex flex-col gap-3 rounded-xl border border-brand-200 bg-brand-50 p-4 text-xs text-brand-950 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-start gap-2.5">
                <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
                <div>
                  <p>
                    <strong>Update ready:</strong> A newer version of Smart Split Bills is
                    available. Reload when you finish editing to keep all open tabs on the same
                    version.
                  </p>
                  {!swUpdateSafety.canReload && swUpdateSafety.message && (
                    <p
                      id="sw-update-blocked-reason"
                      className="mt-1 font-medium text-amber-900"
                    >
                      {swUpdateSafety.message}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                disabled={!swUpdateSafety.canReload}
                aria-describedby={!swUpdateSafety.canReload ? 'sw-update-blocked-reason' : undefined}
                onClick={handleApplySwUpdate}
                className="min-h-[48px] shrink-0 rounded-xl bg-brand-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Reload to Update
              </button>
            </div>
          )}

          {/* Storage honesty notice */}
          <div
            role="note"
            className="mb-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900"
          >
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <p>
              <strong>Local-only MVP storage:</strong> Browser IndexedDB and future Android WebView
              storage are separate local databases and do not automatically synchronize. Export
              verified JSON backups regularly from <strong>Backup &amp; Restore</strong>.
            </p>
          </div>

          {resolved.kind === 'not_found' ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
              <h2 className="text-xl font-semibold text-slate-900">Page not found</h2>
              <p className="mt-2 text-sm text-slate-600">
                No view matches{' '}
                <code className="rounded bg-slate-100 px-1.5 py-0.5">{resolved.rawHash}</code>.
              </p>
              <button
                type="button"
                onClick={() => {
                  const home = APP_ROUTES[0];
                  if (home) navigate(home);
                }}
                className="mt-5 min-h-[48px] rounded-xl bg-brand-700 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-brand-800"
              >
                Go to Trips
              </button>
            </section>
          ) : (
            <div className="space-y-6">
              {resolved.route.key === 'trips' && tripRepository && friendRepository ? (
                <TripsAndFriendsView
                  tripRepository={tripRepository}
                  friendRepository={friendRepository}
                  expenseRepository={expenseRepository}
                  cashPoolRepository={cashPoolRepository}
                  subView={resolved.subView ?? { kind: 'trips' }}
                  onNavigateHash={navigateHash}
                  onReplaceHash={replaceHash}
                  onNavigateBackOrFallback={backOrFallback}
                  onDataChanged={refreshHealthSnapshot}
                  onOpenShareDialog={onOpenShareDialog}
                />
              ) : resolved.route.key === 'expenses' &&
                tripRepository &&
                friendRepository &&
                categoryRepository &&
                expenseRepository ? (
                <RouteErrorBoundary
                  routeKey="expenses"
                  routeLabel={resolved.route.label}
                  onRetry={() => retryLazyRoute('expenses')}
                  onReload={safeReloadHandler}
                  reloadDisabled={!swUpdateSafety.canReload}
                  reloadBlockedMessage={swUpdateSafety.message}
                >
                  <Suspense
                    fallback={
                      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
                        Loading view…
                      </div>
                    }
                  >
                    <LazyComponents.expenses
                      tripRepository={tripRepository}
                      friendRepository={friendRepository}
                      categoryRepository={categoryRepository}
                      expenseRepository={expenseRepository}
                      cashPoolRepository={cashPoolRepository}
                      subView={resolved.expensesSubView ?? { kind: 'list' }}
                      onNavigateHash={navigateHash}
                      onReplaceHash={replaceHash}
                      onNavigateBackOrFallback={backOrFallback}
                      onDataChanged={refreshHealthSnapshot}
                    />
                  </Suspense>
                </RouteErrorBoundary>
              ) : resolved.route.key === 'balances' &&
                tripRepository &&
                friendRepository &&
                expenseRepository ? (
                <RouteErrorBoundary
                  routeKey="balances"
                  routeLabel={resolved.route.label}
                  onRetry={() => retryLazyRoute('balances')}
                  onReload={safeReloadHandler}
                  reloadDisabled={!swUpdateSafety.canReload}
                  reloadBlockedMessage={swUpdateSafety.message}
                >
                  <Suspense
                    fallback={
                      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
                        Loading view…
                      </div>
                    }
                  >
                    <LazyComponents.balances
                      tripRepository={tripRepository}
                      friendRepository={friendRepository}
                      expenseRepository={expenseRepository}
                      loadTripSettlements={
                        loadTripSettlements ??
                        (settlementRepository
                          ? (tripId) => settlementRepository.listByTrip(tripId, true)
                          : undefined)
                      }
                      subView={resolved.balancesSubView ?? { kind: 'list' }}
                      onNavigateHash={navigateHash}
                      onReplaceHash={replaceHash}
                    />
                  </Suspense>
                </RouteErrorBoundary>
              ) : resolved.route.key === 'settlements' &&
                tripRepository &&
                friendRepository &&
                expenseRepository &&
                settlementRepository ? (
                <RouteErrorBoundary
                  routeKey="settlements"
                  routeLabel={resolved.route.label}
                  onRetry={() => retryLazyRoute('settlements')}
                  onReload={safeReloadHandler}
                  reloadDisabled={!swUpdateSafety.canReload}
                  reloadBlockedMessage={swUpdateSafety.message}
                >
                  <Suspense
                    fallback={
                      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
                        Loading view…
                      </div>
                    }
                  >
                    <LazyComponents.settlements
                      tripRepository={tripRepository}
                      friendRepository={friendRepository}
                      expenseRepository={expenseRepository}
                      settlementRepository={settlementRepository}
                      subView={resolved.settlementsSubView ?? { kind: 'list' }}
                      onNavigateHash={navigateHash}
                      onReplaceHash={replaceHash}
                      onDataChanged={refreshHealthSnapshot}
                    />
                  </Suspense>
                </RouteErrorBoundary>
              ) : resolved.route.key === 'reports' &&
                tripRepository &&
                friendRepository &&
                categoryRepository &&
                expenseRepository &&
                settlementRepository ? (
                <RouteErrorBoundary
                  routeKey="reports"
                  routeLabel={resolved.route.label}
                  onRetry={() => retryLazyRoute('reports')}
                  onReload={safeReloadHandler}
                  reloadDisabled={!swUpdateSafety.canReload}
                  reloadBlockedMessage={swUpdateSafety.message}
                >
                  <Suspense
                    fallback={
                      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
                        Loading view…
                      </div>
                    }
                  >
                    <LazyComponents.reports
                      tripRepository={tripRepository}
                      friendRepository={friendRepository}
                      categoryRepository={categoryRepository}
                      expenseRepository={expenseRepository}
                      cashPoolRepository={cashPoolRepository}
                      settlementRepository={settlementRepository}
                      subView={resolved.reportsSubView ?? { kind: 'list' }}
                      onNavigateHash={navigateHash}
                      onReplaceHash={replaceHash}
                    />
                  </Suspense>
                </RouteErrorBoundary>
              ) : resolved.route.key === 'backup' && backupService ? (
                <RouteErrorBoundary
                  routeKey="backup"
                  routeLabel={resolved.route.label}
                  onRetry={() => retryLazyRoute('backup')}
                  onReload={safeReloadHandler}
                  reloadDisabled={!swUpdateSafety.canReload}
                  reloadBlockedMessage={swUpdateSafety.message}
                >
                  <Suspense
                    fallback={
                      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
                        Loading view…
                      </div>
                    }
                  >
                    <LazyComponents.backup
                      service={backupService}
                      recoveryStatus={recoveryStatus}
                      onRecoveryStatusChange={() => {
                        refreshRecoveryStatus();
                        refreshHealthSnapshot();
                      }}
                      onOperationStateChange={handleOperationStateChange}
                    />
                  </Suspense>
                </RouteErrorBoundary>
              ) : (
                <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-xl font-semibold text-slate-900">{resolved.route.label}</h2>
                    <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">
                      Scheduled for {resolved.route.milestone}
                    </span>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">
                    {resolved.route.description}
                  </p>
                  {resolved.route.key !== 'trips' && (
                    <p className="mt-4 rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
                      <strong>Offline-first MVP:</strong> Trips, friends, expenses, balances,
                      settlements, reports, and verified Backup Format v3 export/restore are active.
                    </p>
                  )}
                </section>
              )}

              {resolved.route.key === 'trips' && onCloudUserChange && (
                <CloudAccountPanel user={cloudUser} onUserChange={onCloudUserChange} />
              )}

              {resolved.route.key === 'trips' && (
                <section
                  aria-labelledby="db-health-heading"
                  className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
                >
                  <div className="flex items-center gap-2">
                    <Database className="h-5 w-5 text-brand-700" aria-hidden="true" />
                    <h3 id="db-health-heading" className="text-base font-semibold text-slate-900">
                      Local Database Status
                    </h3>
                  </div>

                  {dbStatus.state === 'loading' && (
                    <p className="mt-3 text-sm text-slate-500">
                      Opening IndexedDB and verifying schema…
                    </p>
                  )}

                  {dbStatus.state === 'error' && (
                    <div
                      role="alert"
                      className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
                    >
                      {dbStatus.message}
                    </div>
                  )}

                  {dbStatus.state === 'ready' && (
                    <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="rounded-xl bg-slate-50 p-3">
                        <dt className="text-xs text-slate-500">Schema version</dt>
                        <dd className="mt-1 text-lg font-semibold text-slate-900">
                          v{dbStatus.snapshot.schemaVersion}
                        </dd>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-3">
                        <dt className="text-xs text-slate-500">Default categories</dt>
                        <dd className="mt-1 text-lg font-semibold text-slate-900">
                          {dbStatus.snapshot.counts.categories}
                        </dd>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-3">
                        <dt className="text-xs text-slate-500">Trips</dt>
                        <dd className="mt-1 text-lg font-semibold text-slate-900">
                          {dbStatus.snapshot.counts.trips}
                        </dd>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-3">
                        <dt className="text-xs text-slate-500">Friends</dt>
                        <dd className="mt-1 text-lg font-semibold text-slate-900">
                          {dbStatus.snapshot.counts.friends}
                        </dd>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-3">
                        <dt className="text-xs text-slate-500">Trip–friend links</dt>
                        <dd className="mt-1 text-lg font-semibold text-slate-900">
                          {dbStatus.snapshot.counts.tripFriends}
                        </dd>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-3">
                        <dt className="text-xs text-slate-500">Expenses</dt>
                        <dd className="mt-1 text-lg font-semibold text-slate-900">
                          {dbStatus.snapshot.counts.expenses}
                        </dd>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-3">
                        <dt className="text-xs text-slate-500">Settlements</dt>
                        <dd className="mt-1 text-lg font-semibold text-slate-900">
                          {dbStatus.snapshot.counts.settlements}
                        </dd>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-3">
                        <dt className="text-xs text-slate-500">Cash Pool contributions</dt>
                        <dd className="mt-1 text-lg font-semibold text-slate-900">
                          {dbStatus.snapshot.counts.cashPoolContributions}
                        </dd>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-3">
                        <dt className="text-xs text-slate-500">Funding allocations</dt>
                        <dd className="mt-1 text-lg font-semibold text-slate-900">
                          {dbStatus.snapshot.counts.expenseFundingAllocations}
                        </dd>
                      </div>
                    </dl>
                  )}
                </section>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-20 flex border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {APP_ROUTES.map((route) => {
          const isActive = activeKey === route.key;
          return (
            <button
              key={route.key}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => navigate(route)}
              className={`flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-medium transition ${
                isActive ? 'text-brand-700' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              {ROUTE_ICONS[route.key]}
              <span className="truncate">{route.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
