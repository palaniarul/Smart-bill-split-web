import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileJson,
  HardDrive,
  RefreshCw,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import {
  BACKUP_V3_STORE_NAMES,
  type BackupEnvelopeV3,
  type BackupV3ImportResult,
  type BackupV3StoreName,
  type BackupValidationIssue,
  type ValidatedRestorePlan,
} from '../../domain/backup/backupV3Types';
import {
  RECOVERY_METADATA_PAUSED_MESSAGE,
  WEB_LOCKS_UNAVAILABLE_MESSAGE,
} from '../../domain/backup/recoveryTypes';
import {
  RESTORE_CONFIRMATION_PHRASE,
  type RestoreCompletionResult,
} from '../../data/backup/restoreService';
import type { DatabaseTableCounts } from '../../data/repositories/interfaces';
import type { RecoveryBannerStatus } from './RecoveryStatusBanner';

const STORE_LABELS: Readonly<Record<BackupV3StoreName, string>> = {
  categories: 'Categories',
  trips: 'Trips',
  friends: 'Friends',
  tripFriends: 'Trip–friend links',
  expenses: 'Expenses',
  expenseParticipants: 'Expense shares',
  settlements: 'Settlements',
  cashPoolContributions: 'Cash Pool contributions',
  expenseFundingAllocations: 'Funding allocations',
};

export interface BackupUiService {
  readonly isWebLocksSupported: () => boolean;
  readonly getRecoveryStatus: () => Promise<RecoveryBannerStatus>;
  readonly getCurrentCounts: () => Promise<DatabaseTableCounts>;
  readonly exportBackup: () => Promise<{ readonly envelope: BackupEnvelopeV3; readonly filename: string; readonly jsonText: string }>;
  readonly prepareImportFromFile: (file: File) => Promise<BackupV3ImportResult>;
  readonly executeRestore: (
    plan: ValidatedRestorePlan,
    options: { readonly confirmationText: string; readonly closeOtherTabsConfirmed: boolean },
  ) => Promise<RestoreCompletionResult>;
  readonly replayRecovery: (options: {
    readonly closeOtherTabsConfirmed: boolean;
  }) => Promise<RestoreCompletionResult>;
  readonly reloadApp: () => void;
}

export interface BackupOperationState {
  readonly restoreInProgress: boolean;
  readonly replayInProgress: boolean;
}

export interface BackupViewProps {
  readonly service: BackupUiService;
  readonly recoveryStatus: RecoveryBannerStatus;
  readonly onRecoveryStatusChange: () => void;
  readonly onOperationStateChange?: (state: BackupOperationState) => void;
}

function triggerJsonDownload(jsonText: string, filename: string): void {
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function BackupView({
  service,
  recoveryStatus,
  onRecoveryStatusChange,
  onOperationStateChange,
}: BackupViewProps): ReactNode {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const webLocksSupported = service.isWebLocksSupported();

  const [currentCounts, setCurrentCounts] = useState<DatabaseTableCounts | null>(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [validating, setValidating] = useState(false);
  const [validationIssues, setValidationIssues] = useState<readonly BackupValidationIssue[]>([]);
  const [restorePlan, setRestorePlan] = useState<ValidatedRestorePlan | null>(null);

  const [closeOtherTabsConfirmed, setCloseOtherTabsConfirmed] = useState(false);
  const [confirmationText, setConfirmationText] = useState('');
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoreSuccess, setRestoreSuccess] = useState<RestoreCompletionResult | null>(null);

  const [replayCloseConfirmed, setReplayCloseConfirmed] = useState(false);
  const [replayBusy, setReplayBusy] = useState(false);
  const [replayError, setReplayError] = useState<string | null>(null);

  const [storageInfo, setStorageInfo] = useState<{
    readonly supported: boolean;
    readonly usageBytes: number | null;
    readonly quotaBytes: number | null;
    readonly persisted: boolean | null;
  }>({ supported: false, usageBytes: null, quotaBytes: null, persisted: null });
  const [persistBusy, setPersistBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const storage = typeof navigator !== 'undefined' ? navigator.storage : undefined;
    if (!storage || (typeof storage.estimate !== 'function' && typeof storage.persisted !== 'function')) {
      return;
    }
    void Promise.all([
      typeof storage.estimate === 'function' ? storage.estimate().catch(() => null) : Promise.resolve(null),
      typeof storage.persisted === 'function' ? storage.persisted().catch(() => null) : Promise.resolve(null),
    ]).then(([est, persisted]) => {
      if (cancelled) return;
      setStorageInfo({
        supported: true,
        usageBytes: typeof est?.usage === 'number' ? est.usage : null,
        quotaBytes: typeof est?.quota === 'number' ? est.quota : null,
        persisted: typeof persisted === 'boolean' ? persisted : null,
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleRequestPersistentStorage = async (): Promise<void> => {
    const storage = typeof navigator !== 'undefined' ? navigator.storage : undefined;
    if (!storage || typeof storage.persist !== 'function') return;
    setPersistBusy(true);
    try {
      const granted = await storage.persist();
      setStorageInfo((prev) => ({ ...prev, persisted: granted }));
    } catch {
      // Advisory only; never block backup/restore.
    } finally {
      setPersistBusy(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void service
      .getCurrentCounts()
      .then((counts) => {
        if (!cancelled) setCurrentCounts(counts);
      })
      .catch(() => {
        if (!cancelled) setCurrentCounts(null);
      });
    return () => {
      cancelled = true;
    };
  }, [service, recoveryStatus]);

  const handleExport = async (): Promise<void> => {
    setExportBusy(true);
    setExportError(null);
    setExportSuccess(null);
    try {
      const { filename, jsonText, envelope } = await service.exportBackup();
      triggerJsonDownload(jsonText, filename);
      const total = BACKUP_V3_STORE_NAMES.reduce((sum, name) => sum + envelope.recordCounts[name], 0);
      setExportSuccess(`Exported ${filename} (${total} records across all 9 stores).`);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Failed to export backup.');
    } finally {
      setExportBusy(false);
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    setRestoreError(null);
    setRestoreSuccess(null);
    setCloseOtherTabsConfirmed(false);
    setConfirmationText('');
    setRestorePlan(null);
    setValidationIssues([]);

    if (!file) {
      setSelectedFileName(null);
      return;
    }

    setSelectedFileName(file.name);
    setValidating(true);
    try {
      const result = await service.prepareImportFromFile(file);
      if (result.ok) {
        setRestorePlan(result.plan);
      } else {
        setValidationIssues(result.issues);
      }
    } catch (error) {
      setValidationIssues([
        {
          code: 'INVALID_JSON',
          path: '$',
          message: error instanceof Error ? error.message : 'Unable to read or validate backup file.',
        },
      ]);
    } finally {
      setValidating(false);
    }
  };

  const clearSelection = (): void => {
    setSelectedFileName(null);
    setRestorePlan(null);
    setValidationIssues([]);
    setCloseOtherTabsConfirmed(false);
    setConfirmationText('');
    setRestoreError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleExecuteRestore = async (): Promise<void> => {
    if (!restorePlan) return;
    onOperationStateChange?.({ restoreInProgress: true, replayInProgress: false });
    setRestoreBusy(true);
    setRestoreError(null);
    setRestoreSuccess(null);
    try {
      const result = await service.executeRestore(restorePlan, {
        confirmationText,
        closeOtherTabsConfirmed,
      });
      setRestoreSuccess(result);
      onRecoveryStatusChange();
      service.reloadApp();
    } catch (error) {
      setRestoreError(error instanceof Error ? error.message : 'Restore failed.');
      onRecoveryStatusChange();
    } finally {
      setRestoreBusy(false);
      onOperationStateChange?.({ restoreInProgress: false, replayInProgress: false });
    }
  };

  const handleReplayRecovery = async (): Promise<void> => {
    onOperationStateChange?.({ restoreInProgress: false, replayInProgress: true });
    setReplayBusy(true);
    setReplayError(null);
    try {
      const result = await service.replayRecovery({
        closeOtherTabsConfirmed: replayCloseConfirmed,
      });
      setRestoreSuccess(result);
      onRecoveryStatusChange();
      service.reloadApp();
    } catch (error) {
      setReplayError(error instanceof Error ? error.message : 'Recovery replay failed.');
      onRecoveryStatusChange();
    } finally {
      setReplayBusy(false);
      onOperationStateChange?.({ restoreInProgress: false, replayInProgress: false });
    }
  };

  const canRestore =
    webLocksSupported &&
    recoveryStatus.kind === 'ok' &&
    restorePlan !== null &&
    !validating &&
    !restoreBusy &&
    closeOtherTabsConfirmed &&
    confirmationText === RESTORE_CONFIRMATION_PHRASE;

  const canReplay =
    webLocksSupported &&
    recoveryStatus.kind === 'recovery_required' &&
    !replayBusy &&
    replayCloseConfirmed;

  return (
    <div className="space-y-6">
      {/* Header / Overview */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
            <HardDrive className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-xl font-semibold text-slate-900">Backup &amp; Restore</h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">
              Export all 9 local ledger stores into a verified Backup Format v3 JSON file, or
              perform a safe full-replacement restore (supports v3 and legacy v2 backups) with
              automatic pre-restore recovery snapshot protection.
            </p>
          </div>
        </div>
      </section>

      {/* Metadata paused warning */}
      {recoveryStatus.kind === 'metadata_unavailable' && (
        <section
          role="alert"
          className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
            <div>
              <h3 className="font-semibold">Changes temporarily paused</h3>
              <p className="mt-1 leading-relaxed text-amber-900">
                {recoveryStatus.message || RECOVERY_METADATA_PAUSED_MESSAGE}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Web Locks unavailable warning */}
      {!webLocksSupported && (
        <section
          role="alert"
          className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
            <div>
              <h3 className="font-semibold">Restore disabled in this browser</h3>
              <p className="mt-1 leading-relaxed text-amber-900">
                {WEB_LOCKS_UNAVAILABLE_MESSAGE} Exporting a backup remains available.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Controlled Recovery Replay section (non-dismissible when barrier active) */}
      {recoveryStatus.kind === 'recovery_required' && (
        <section
          aria-labelledby="recovery-replay-heading"
          className="rounded-2xl border border-rose-300 bg-rose-50 p-6 shadow-xs"
        >
          <div className="flex items-start gap-3">
            <AlertOctagon className="mt-0.5 h-6 w-6 shrink-0 text-rose-700" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <h3 id="recovery-replay-heading" className="text-base font-semibold text-rose-950">
                Recovery Replay Required
              </h3>
              <p className="mt-1 text-sm leading-relaxed text-rose-900">
                Ordinary ledger changes are blocked until the verified pre-restore recovery
                snapshot is replayed and independently verified.
              </p>
              <dl className="mt-3 grid grid-cols-1 gap-2 rounded-xl border border-rose-200 bg-white/80 p-3 text-xs text-rose-950 sm:grid-cols-3">
                <div>
                  <dt className="text-rose-700">Restore ID</dt>
                  <dd className="mt-0.5 break-all font-mono">{recoveryStatus.activeRestoreId ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-rose-700">Snapshot ID</dt>
                  <dd className="mt-0.5 break-all font-mono">{recoveryStatus.activeSnapshotId ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-rose-700">Snapshot Status</dt>
                  <dd className="mt-0.5 font-semibold">{recoveryStatus.snapshotStatus ?? 'Unknown'}</dd>
                </div>
              </dl>

              <p className="mt-3 text-xs leading-relaxed text-rose-900">
                Close all other Smart Split Bills tabs, browser windows, and installed PWA
                instances for this site (including older app versions) before running recovery.
                Browser code cannot guarantee detection of every suspended, older, or uncontrolled
                tab.
              </p>

              <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-xs font-medium text-rose-950">
                <input
                  type="checkbox"
                  checked={replayCloseConfirmed}
                  disabled={!webLocksSupported || replayBusy}
                  onChange={(event) => setReplayCloseConfirmed(event.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-rose-400 text-rose-700"
                />
                <span>
                  I confirm all other Smart Split Bills tabs, windows, and PWA instances are closed.
                </span>
              </label>

              {replayError && (
                <div
                  role="alert"
                  className="mt-3 rounded-xl border border-rose-300 bg-white p-3 text-xs text-rose-900"
                >
                  {replayError}
                </div>
              )}

              <button
                type="button"
                disabled={!canReplay}
                onClick={() => void handleReplayRecovery()}
                className="mt-4 inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-rose-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${replayBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
                {replayBusy ? 'Replaying Snapshot…' : 'Restore Pre-Restore Snapshot'}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Export Complete Backup */}
      <section
        aria-labelledby="backup-export-heading"
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h3 id="backup-export-heading" className="text-base font-semibold text-slate-900">
              Export Complete Backup
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              Downloads a checksummed JSON file containing all 9 stores, including archived trips,
              archived friends, soft-deleted expenses, settlements, Cash Pool contributions, and
              funding allocations.
            </p>
          </div>
          <button
            type="button"
            disabled={exportBusy}
            onClick={() => void handleExport()}
            className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-xl bg-brand-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-800 disabled:opacity-50"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            {exportBusy ? 'Exporting…' : 'Export Backup JSON'}
          </button>
        </div>

        {exportSuccess && (
          <div
            role="status"
            className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <span>{exportSuccess}</span>
          </div>
        )}

        {exportError && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900"
          >
            {exportError}
          </div>
        )}
      </section>

      {/* Advisory Browser Storage Protection (never used as authoritative recovery metadata) */}
      {storageInfo.supported && (
        <section
          aria-labelledby="storage-protection-heading"
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 id="storage-protection-heading" className="text-sm font-semibold text-slate-900">
                Browser Storage Status
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                {storageInfo.usageBytes !== null && storageInfo.quotaBytes !== null
                  ? `Estimated usage: ${formatBytes(storageInfo.usageBytes)} of ${formatBytes(storageInfo.quotaBytes)}.`
                  : 'Local IndexedDB storage quota is managed by your browser.'}{' '}
                {storageInfo.persisted === true
                  ? 'Persistent storage is granted (less likely to be auto-evicted).'
                  : storageInfo.persisted === false
                    ? 'Storage is best-effort and may be cleared by the browser under low disk space. Keep regular JSON backups.'
                    : ''}
              </p>
            </div>
            {storageInfo.persisted === false &&
              typeof navigator !== 'undefined' &&
              typeof navigator.storage?.persist === 'function' && (
                <button
                  type="button"
                  disabled={persistBusy}
                  onClick={() => void handleRequestPersistentStorage()}
                  className="min-h-[48px] shrink-0 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50"
                >
                  {persistBusy ? 'Requesting…' : 'Request Persistent Storage'}
                </button>
              )}
          </div>
        </section>
      )}

      {/* Restore from Backup File */}
      <section
        aria-labelledby="backup-restore-heading"
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
      >
        <h3 id="backup-restore-heading" className="text-base font-semibold text-slate-900">
          Restore from Backup File (Full Replacement)
        </h3>
        <p className="mt-1 text-sm text-slate-600">
          Select a Backup Format v3 (or legacy v2) JSON file to validate and preview before making
          any changes. Validation performs zero database writes and does not lock your ledger.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label className="inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition hover:bg-slate-50">
            <Upload className="h-4 w-4 text-slate-600" aria-hidden="true" />
            <span>{selectedFileName ? 'Choose Different File' : 'Select Backup File'}</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(event) => void handleFileChange(event)}
              className="sr-only"
            />
          </label>
          {selectedFileName && (
            <>
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                <FileJson className="h-4 w-4 text-slate-400" aria-hidden="true" />
                {selectedFileName}
              </span>
              <button
                type="button"
                disabled={restoreBusy}
                onClick={clearSelection}
                className="text-xs font-medium text-slate-500 underline hover:text-slate-800 disabled:opacity-50"
              >
                Clear
              </button>
            </>
          )}
        </div>

        {validating && (
          <p className="mt-4 text-sm text-slate-500">
            Validating backup schema, financial invariants, and SHA-256 integrity…
          </p>
        )}

        {/* Validation errors */}
        {validationIssues.length > 0 && (
          <div
            role="alert"
            className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-950"
          >
            <p className="font-semibold">
              Backup validation failed ({validationIssues.length}{' '}
              {validationIssues.length === 1 ? 'issue' : 'issues'}). Your ledger has not been
              modified.
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-rose-900">
              {validationIssues.slice(0, 20).map((issue, index) => (
                <li key={`${issue.code}-${issue.path}-${index}`}>
                  <span className="font-mono font-semibold">{issue.code}</span>{' '}
                  <span className="font-mono text-rose-700">({issue.path})</span>: {issue.message}
                </li>
              ))}
            </ul>
            {validationIssues.length > 20 && (
              <p className="mt-2 text-xs text-rose-800">
                Showing first 20 of {validationIssues.length} issues.
              </p>
            )}
          </div>
        )}

        {/* Validated Preview & Confirmation */}
        {restorePlan && (
          <div className="mt-6 space-y-5">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-950">
              <div className="flex items-center gap-2 font-semibold text-emerald-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                Backup file validated — no changes made yet
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <dt className="text-emerald-700">Format / Version</dt>
                  <dd className="mt-0.5 font-medium">
                    v{restorePlan.backupSchemaVersion}
                    {restorePlan.normalizedFromVersion === 2 ? ' (legacy v2 → normalized to v3)' : ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-emerald-700">Source App Version</dt>
                  <dd className="mt-0.5 font-medium">{restorePlan.appVersion}</dd>
                </div>
                <div>
                  <dt className="text-emerald-700">Source Platform</dt>
                  <dd className="mt-0.5 font-medium">{restorePlan.sourcePlatform}</dd>
                </div>
                <div>
                  <dt className="text-emerald-700">Exported At (UTC)</dt>
                  <dd className="mt-0.5 font-mono text-[11px]">{restorePlan.exportedAt}</dd>
                </div>
                <div>
                  <dt className="text-emerald-700">File Size</dt>
                  <dd className="mt-0.5 font-medium">{formatBytes(restorePlan.byteSize)}</dd>
                </div>
                <div>
                  <dt className="text-emerald-700">Total Records</dt>
                  <dd className="mt-0.5 font-medium">{restorePlan.totalRecords}</dd>
                </div>
              </dl>
              <p className="mt-3 break-all font-mono text-[11px] text-emerald-900">
                SHA-256: {restorePlan.sha256}
              </p>
            </div>

            {/* Replacement Impact Table across all 9 approved stores */}
            <div className="overflow-hidden rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Store</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Current Ledger</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Backup Replacement</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white text-slate-800">
                  {BACKUP_V3_STORE_NAMES.map((store) => (
                    <tr key={store}>
                      <td className="px-4 py-2 font-medium">{STORE_LABELS[store]}</td>
                      <td className="px-4 py-2 text-right font-mono">
                        {currentCounts ? currentCounts[store] : '—'}
                      </td>
                      <td className="px-4 py-2 text-right font-mono font-semibold text-slate-900">
                        {restorePlan.recordCounts[store]}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="border-t border-slate-100 bg-slate-50 px-4 py-2.5 text-[11px] text-slate-600">
                Includes {restorePlan.archivedTripCount} archived trips,{' '}
                {restorePlan.archivedFriendCount} archived friends,{' '}
                {restorePlan.deletedExpenseCount} soft-deleted expenses,{' '}
                {restorePlan.deletedSettlementCount} soft-deleted settlements, and{' '}
                {restorePlan.deletedContributionCount} soft-deleted Cash Pool contributions.
              </div>
            </div>

            {restorePlan.normalizedFromVersion === 2 && (
              <div className="rounded-xl border border-sky-200 bg-sky-50 p-3.5 text-xs text-sky-950">
                <p className="font-semibold">Legacy v2 Backup Detected</p>
                <p className="mt-0.5 leading-relaxed text-sky-900">
                  The original v2 SHA-256 checksum was verified before normalization. Restoring will
                  default existing expense payment modes to unset and clear any Cash Pool rows to
                  match the v2 backup.
                </p>
              </div>
            )}

            {/* Explicit Export Current Data First reminder */}
            <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-semibold">Export Current Data First</p>
                <p className="mt-0.5 leading-relaxed text-amber-900">
                  Full replacement will erase all current records across all 9 stores and replace
                  them with this backup (no merge or selective restore). Save an external backup of
                  your current ledger before continuing.
                </p>
              </div>
              <button
                type="button"
                disabled={exportBusy}
                onClick={() => void handleExport()}
                className="min-h-[48px] shrink-0 rounded-xl border border-amber-300 bg-white px-3.5 py-2 font-semibold text-amber-900 transition hover:bg-amber-100 disabled:opacity-50"
              >
                Export Current Data
              </button>
            </div>

            {/* Close other tabs precondition + honest disclosure */}
            <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50/70 p-4 text-xs text-rose-950">
              <p className="font-semibold">Confirm Full Replacement &amp; Closed Tabs</p>
              <p className="leading-relaxed text-rose-900">
                Before replacing your ledger, close all other Smart Split Bills tabs, browser
                windows, and installed PWA instances for this origin (including older app versions).
                Browser code cannot guarantee detection of every suspended, older, or uncontrolled
                tab — an uncoordinated tab left open can still write to the database and compromise
                restore consistency.
              </p>

              <label className="flex cursor-pointer items-start gap-2.5 font-medium text-rose-950">
                <input
                  type="checkbox"
                  checked={closeOtherTabsConfirmed}
                  disabled={!webLocksSupported || recoveryStatus.kind !== 'ok' || restoreBusy}
                  onChange={(event) => setCloseOtherTabsConfirmed(event.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-rose-400 text-rose-700"
                />
                <span>
                  I confirm all other Smart Split Bills tabs, windows, and PWA instances are closed.
                </span>
              </label>

              <div>
                <label
                  htmlFor="restore-confirm-input"
                  className="block font-medium text-rose-950"
                >
                  Type <span className="font-mono font-bold">{RESTORE_CONFIRMATION_PHRASE}</span> to
                  confirm permanent replacement:
                </label>
                <input
                  id="restore-confirm-input"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={confirmationText}
                  disabled={!webLocksSupported || recoveryStatus.kind !== 'ok' || restoreBusy}
                  onChange={(event) => setConfirmationText(event.target.value)}
                  placeholder={RESTORE_CONFIRMATION_PHRASE}
                  className="mt-1.5 min-h-[48px] w-full max-w-xs rounded-xl border border-rose-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-rose-600 focus:outline-none disabled:opacity-50"
                />
              </div>
            </div>

            {restoreError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-950"
              >
                {restoreError}
              </div>
            )}

            {restoreSuccess && (
              <div
                role="status"
                className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900"
              >
                Restore completed (generation {restoreSuccess.restoreGeneration}). Reloading app…
              </div>
            )}

            <button
              type="button"
              disabled={!canRestore}
              onClick={() => void handleExecuteRestore()}
              className="min-h-[48px] rounded-xl bg-rose-700 px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {restoreBusy ? 'Replacing Ledger Safely…' : 'Replace Entire Ledger'}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
