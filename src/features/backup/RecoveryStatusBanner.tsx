import type { ReactNode } from 'react';
import { AlertOctagon, RefreshCw, ShieldAlert } from 'lucide-react';
import {
  RECOVERY_METADATA_PAUSED_MESSAGE,
  STALE_TAB_SESSION_MESSAGE,
  type SnapshotStatus,
} from '../../domain/backup/recoveryTypes';

export type RecoveryBannerStatus =
  | { readonly kind: 'ok' }
  | {
      readonly kind: 'recovery_required';
      readonly activeRestoreId: string | null;
      readonly activeSnapshotId: string | null;
      readonly snapshotStatus: SnapshotStatus | null;
    }
  | {
      readonly kind: 'metadata_unavailable';
      readonly message: string;
    }
  | {
      readonly kind: 'stale_session';
      readonly message: string;
    };

export interface RecoveryStatusBannerProps {
  readonly status: RecoveryBannerStatus;
  readonly onOpenBackup: () => void;
  readonly onReload: () => void;
}

/**
 * Non-dismissible global safety banner for active restore barriers,
 * unreadable/missing recovery metadata, or stale tab sessions.
 */
export function RecoveryStatusBanner({
  status,
  onOpenBackup,
  onReload,
}: RecoveryStatusBannerProps): ReactNode {
  if (status.kind === 'ok') {
    return null;
  }

  if (status.kind === 'recovery_required') {
    return (
      <div
        role="alert"
        aria-live="assertive"
        className="mb-6 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-950"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" aria-hidden="true" />
            <div>
              <p className="font-semibold">Recovery required — changes are paused</p>
              <p className="mt-1 text-xs leading-relaxed text-rose-900">
                A previous backup restore did not finish cleanly. Ordinary ledger changes are
                paused until you replay the verified pre-restore recovery snapshot on the Backup
                &amp; Restore screen.
              </p>
              {status.activeSnapshotId && (
                <p className="mt-1.5 font-mono text-[11px] text-rose-800">
                  Snapshot: {status.activeSnapshotId}
                  {status.snapshotStatus ? ` (${status.snapshotStatus})` : ''}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenBackup}
            className="min-h-[44px] shrink-0 rounded-xl bg-rose-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-800"
          >
            Open Recovery
          </button>
        </div>
      </div>
    );
  }

  if (status.kind === 'metadata_unavailable') {
    return (
      <div
        role="alert"
        aria-live="assertive"
        className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
            <div>
              <p className="font-semibold">Changes temporarily paused</p>
              <p className="mt-1 text-xs leading-relaxed text-amber-900">
                {status.message || RECOVERY_METADATA_PAUSED_MESSAGE}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={onOpenBackup}
              className="min-h-[44px] rounded-xl border border-amber-300 bg-white px-3.5 py-2 text-xs font-semibold text-amber-900 transition hover:bg-amber-100"
            >
              Export Backup
            </button>
            <button
              type="button"
              onClick={onReload}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-amber-800"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <RefreshCw className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
          <div>
            <p className="font-semibold">Reload required</p>
            <p className="mt-1 text-xs leading-relaxed text-amber-900">
              {status.message || STALE_TAB_SESSION_MESSAGE}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onReload}
          className="min-h-[44px] shrink-0 rounded-xl bg-amber-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-amber-800"
        >
          Reload Page
        </button>
      </div>
    </div>
  );
}
