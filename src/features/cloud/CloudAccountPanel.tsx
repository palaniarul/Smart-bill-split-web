import { useState, type ReactNode } from 'react';
import { Cloud, LogOut } from 'lucide-react';
import {
  formatAuthErrorMessage,
  signInManagerWithGoogle,
  signOutManager,
  type ManagerUserSummary,
} from '../../data/firebase/authService';

export interface CloudAccountPanelProps {
  readonly user: ManagerUserSummary | null;
  readonly onUserChange: (user: ManagerUserSummary | null) => void;
}

export function CloudAccountPanel({ user, onUserChange }: CloudAccountPanelProps): ReactNode {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSignIn = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const signedIn = await signInManagerWithGoogle();
      onUserChange(signedIn);
    } catch (authError) {
      setError(formatAuthErrorMessage(authError));
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await signOutManager();
      onUserChange(null);
    } catch (authError) {
      setError(formatAuthErrorMessage(authError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="cloud-sharing-account-heading"
      className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Cloud className="mt-0.5 h-5 w-5 text-brand-700" aria-hidden="true" />
          <div>
            <h3 id="cloud-sharing-account-heading" className="text-base font-semibold text-slate-900">
              Cloud Sharing Account (Optional)
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              Sign in as the trip manager to publish trips and create read-only sharing links.
              Local IndexedDB and Backup v2 files remain independent and offline-first.
            </p>
          </div>
        </div>

        {!user ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSignIn()}
            className="min-h-[44px] shrink-0 rounded-xl bg-brand-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800 disabled:opacity-50"
          >
            {busy ? 'Signing in…' : 'Sign in with Google'}
          </button>
        ) : (
          <div className="flex items-center gap-3">
            <div className="text-right text-xs">
              <p className="font-semibold text-slate-900">{user.displayName}</p>
              <p className="text-slate-500">Cloud sharing enabled</p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSignOut()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign out
            </button>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"
        >
          {error}
        </div>
      )}
    </section>
  );
}
