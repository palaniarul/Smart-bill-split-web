import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Link2,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type { Trip } from '../../domain/entities/types';
import type { SmartSplitBillsDB } from '../../data/database/schema';
import {
  formatAuthErrorMessage,
  signInManagerWithGoogle,
  type ManagerUserSummary,
} from '../../data/firebase/authService';
import {
  CloudSyncConflictError,
  createShareLinkForTrip,
  listShareLinksForTrip,
  publishOrSyncTripToCloud,
  revokeShareLinkForTrip,
  type ShareLinkSummary,
} from '../../data/cloud/cloudTripService';
import { getCloudTripLink } from '../../data/cloud/cloudSyncSchema';
import { buildShareLinkUrl } from '../../data/cloud/shareToken';

export interface ShareTripDialogProps {
  readonly open: boolean;
  readonly trip: Trip;
  readonly localDb: SmartSplitBillsDB;
  readonly user: ManagerUserSummary | null;
  readonly onUserSignedIn: (user: ManagerUserSummary) => void;
  readonly onClose: () => void;
}

export function ShareTripDialog({
  open,
  trip,
  localDb,
  user,
  onUserSignedIn,
  onClose,
}: ShareTripDialogProps): ReactNode {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [links, setLinks] = useState<readonly ShareLinkSummary[]>([]);
  const [expiryDays, setExpiryDays] = useState<string>('30');
  const [includePaymentHandles, setIncludePaymentHandles] = useState(false);
  const [label, setLabel] = useState('');
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [conflictInfo, setConflictInfo] = useState<{
    readonly localRevision: number;
    readonly cloudRevision: number;
  } | null>(null);

  const loadLinks = useCallback(async (): Promise<void> => {
    if (!user) return;
    try {
      const [remoteLinks, localMeta] = await Promise.all([
        listShareLinksForTrip(user.uid, trip.id),
        getCloudTripLink(trip.id),
      ]);
      setLinks(
        [...remoteLinks].sort((a, b) => Number(b.active) - Number(a.active)),
      );
      setLastSyncedAt(localMeta?.lastSyncedAt ?? null);
    } catch (loadError) {
      setError(
        loadError instanceof Error ? loadError.message : 'Unable to load sharing links.',
      );
    }
  }, [user, trip.id]);

  useEffect(() => {
    if (!open || !user) return;
    void loadLinks();
  }, [open, user, loadLinks]);

  if (!open) return null;

  const activeLink = links.find((item) => item.active) ?? null;

  const handleSignIn = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const signedInUser = await signInManagerWithGoogle();
      onUserSignedIn(signedInUser);
    } catch (authError) {
      setError(formatAuthErrorMessage(authError));
    } finally {
      setBusy(false);
    }
  };

  const handleSyncCloud = async (forceOverwriteCloud = false): Promise<void> => {
    if (!user) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    setConflictInfo(null);
    try {
      const result = await publishOrSyncTripToCloud(localDb, user.uid, trip.id, {
        forceOverwriteCloud,
      });
      setStatusMessage(
        `Synced to cloud (rev ${result.syncRevision}: ${result.expenseCount} expenses, ${result.settlementCount} settlements).`,
      );
      await loadLinks();
    } catch (syncError) {
      if (syncError instanceof CloudSyncConflictError) {
        setConflictInfo({
          localRevision: syncError.localRevision,
          cloudRevision: syncError.cloudRevision,
        });
      }
      setError(syncError instanceof Error ? syncError.message : 'Could not sync trip to cloud.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateLink = async (): Promise<void> => {
    if (!user) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const parsedExpiry = expiryDays === 'never' ? null : Number(expiryDays);
      const created = await createShareLinkForTrip(localDb, user.uid, trip.id, {
        expiryDays: parsedExpiry,
        includePaymentHandles,
        label: label.trim() || null,
      });
      setLabel('');
      setStatusMessage(
        created.expiresAtIso
          ? `Read-only link created (expires ${new Date(created.expiresAtIso).toLocaleDateString()}).`
          : 'Read-only link created (does not expire until revoked).',
      );
      await loadLinks();
    } catch (createError) {
      setError(
        createError instanceof Error ? createError.message : 'Could not create sharing link.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeLink = async (token: string): Promise<void> => {
    if (!user) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      await revokeShareLinkForTrip(user.uid, trip.id, token);
      setStatusMessage('Sharing link revoked. Friends can no longer open it.');
      await loadLinks();
    } catch (revokeError) {
      setError(
        revokeError instanceof Error ? revokeError.message : 'Could not revoke sharing link.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async (token: string): Promise<void> => {
    const url = buildShareLinkUrl(token);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedToken(token);
      setTimeout(() => setCopiedToken((current) => (current === token ? null : current)), 2000);
    } catch {
      setError('Could not copy link automatically. Please copy it manually from the box.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-trip-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Cloud className="h-5 w-5 text-brand-700" aria-hidden="true" />
            <div>
              <h2 id="share-trip-dialog-title" className="text-lg font-semibold text-slate-900">
                Cloud Sync &amp; Read-Only Share
              </h2>
              <p className="text-xs text-slate-500">{trip.name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <p>
            Friends with a sharing link get <strong>strictly read-only</strong> access without
            signing in. Your local IndexedDB database stays authoritative and nothing uploads until
            you click sync or create a link.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"
          >
            {error}
          </div>
        )}

        {conflictInfo && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <span>
              Cloud revision ({conflictInfo.cloudRevision}) is newer than local synced revision (
              {conflictInfo.localRevision}).
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSyncCloud(true)}
              className="rounded-lg bg-amber-700 px-3 py-1.5 font-medium text-white hover:bg-amber-800 disabled:opacity-50"
            >
              Overwrite Cloud with Local
            </button>
          </div>
        )}

        {statusMessage && (
          <div
            role="status"
            className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800"
          >
            {statusMessage}
          </div>
        )}

        {!user ? (
          <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-5 text-center">
            <p className="text-sm font-medium text-slate-900">Manager Sign-In Required</p>
            <p className="mt-1 text-xs text-slate-600">
              Only the trip manager signs in with Google to publish, update, or revoke links.
              Friends never need an account.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSignIn()}
              className="mt-4 min-h-[48px] rounded-xl bg-brand-700 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-brand-800 disabled:opacity-50"
            >
              {busy ? 'Signing in…' : 'Sign in with Google'}
            </button>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="text-xs text-slate-600">
                <p className="font-medium text-slate-900">Signed in as {user.displayName}</p>
                {lastSyncedAt && (
                  <p className="mt-0.5 text-slate-500">
                    Last synced: {new Date(lastSyncedAt).toLocaleString()}
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSyncCloud(false)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-brand-200 bg-white px-3.5 py-2 text-xs font-semibold text-brand-800 transition hover:bg-brand-50 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Sync Latest to Cloud
              </button>
            </div>

            {activeLink ? (
              <div className="space-y-3 rounded-xl border border-brand-200 bg-brand-50/50 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-900">
                    <Link2 className="h-4 w-4" aria-hidden="true" />
                    Active Read-Only Link
                  </span>
                  <span className="text-[11px] text-slate-600">
                    {activeLink.expiresAt
                      ? `Expires ${activeLink.expiresAt.toLocaleDateString()}`
                      : 'No expiry'}
                  </span>
                </div>
                <input
                  type="text"
                  readOnly
                  value={buildShareLinkUrl(activeLink.token)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-[11px] text-slate-700"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopy(activeLink.token)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-800"
                  >
                    {copiedToken === activeLink.token ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Copy Link
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRevokeLink(activeLink.token)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Revoke Link
                  </button>
                </div>
                <p className="text-[11px] text-slate-600">
                  UPI payment handles:{' '}
                  <strong>{activeLink.includePaymentHandles ? 'Visible' : 'Hidden'}</strong>
                </p>
              </div>
            ) : (
              <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                <h3 className="text-sm font-semibold text-slate-900">Create Read-Only Share Link</h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-medium text-slate-700">
                    Link expiry
                    <select
                      value={expiryDays}
                      onChange={(e) => setExpiryDays(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                    >
                      <option value="7">7 days</option>
                      <option value="30">30 days (Recommended)</option>
                      <option value="90">90 days</option>
                      <option value="never">Never expires</option>
                    </select>
                  </label>
                  <label className="block text-xs font-medium text-slate-700">
                    Label (optional)
                    <input
                      type="text"
                      maxLength={80}
                      value={label}
                      onChange={(e) => setLabel(e.target.value)}
                      placeholder="e.g., Goa WhatsApp group"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                    />
                  </label>
                </div>
                <label className="flex items-start gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={includePaymentHandles}
                    onChange={(e) => setIncludePaymentHandles(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300"
                  />
                  <span>
                    Include friends&apos; UPI payment handles on this shared link (off by default
                    for privacy)
                  </span>
                </label>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCreateLink()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-brand-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800 disabled:opacity-50"
                >
                  <Link2 className="h-4 w-4" aria-hidden="true" />
                  {busy ? 'Publishing…' : 'Generate Share Link'}
                </button>
              </div>
            )}

            {links.filter((item) => !item.active).length > 0 && (
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Revoked links
                </h3>
                <ul className="mt-2 space-y-1.5">
                  {links
                    .filter((item) => !item.active)
                    .map((item) => (
                      <li
                        key={item.token}
                        className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500"
                      >
                        <span className="truncate">
                          {item.label || `${item.token.slice(0, 10)}…`}
                        </span>
                        <span>Revoked</span>
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
