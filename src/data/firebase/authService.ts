import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, serverTimestamp, setDoc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebaseApp';
import { handleFirestoreError, OperationType } from './firestoreErrors';

export interface ManagerUserSummary {
  readonly uid: string;
  readonly displayName: string;
  readonly email: string | null;
  readonly emailVerified: boolean;
}

export interface AuthSnapshot {
  readonly ready: boolean;
  readonly user: ManagerUserSummary | null;
}

function mapUser(user: User | null): ManagerUserSummary | null {
  if (!user) return null;
  return {
    uid: user.uid,
    displayName: user.displayName?.trim() || 'Trip Manager',
    email: user.email,
    emailVerified: user.emailVerified,
  };
}

export function subscribeToAuthState(listener: (snapshot: AuthSnapshot) => void): () => void {
  return onAuthStateChanged(
    auth,
    (user) => {
      listener({ ready: true, user: mapUser(user) });
    },
    () => {
      listener({ ready: true, user: null });
    },
  );
}

export function formatAuthErrorMessage(error: unknown): string {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Sign-in popup was closed before finishing.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by the browser. Please allow popups and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not yet authorized in Firebase Authentication settings.';
    case 'auth/network-request-failed':
      return 'Network error while signing in. Check your connection and try again.';
    default:
      return error instanceof Error && error.message
        ? error.message
        : 'Could not sign in with Google.';
  }
}

async function ensureManagerProfile(user: User): Promise<void> {
  if (!user.emailVerified) return;
  const profilePath = `users/${user.uid}/profile/main`;
  try {
    const ref = doc(db, 'users', user.uid, 'profile', 'main');
    const existing = await getDoc(ref);
    const displayName = (user.displayName?.trim() || 'Trip Manager').slice(0, 120);
    if (!existing.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        cloudCreatedAt: serverTimestamp(),
        cloudUpdatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }
}

/**
 * Signs in the trip manager via Google Sign-In popup.
 * Never alters local Dexie records or triggers silent cloud uploads.
 */
export async function signInManagerWithGoogle(): Promise<ManagerUserSummary> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  await ensureManagerProfile(result.user);
  const mapped = mapUser(result.user);
  if (!mapped) {
    throw new Error('Google sign-in completed without an authenticated user.');
  }
  return mapped;
}

export async function signOutManager(): Promise<void> {
  await signOut(auth);
}
