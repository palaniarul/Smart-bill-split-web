import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseAppletConfig from '../../../firebase-applet-config.json';

export interface SplitCircleFirebaseConfig {
  readonly apiKey: string;
  readonly authDomain: string;
  readonly projectId: string;
  readonly storageBucket: string;
  readonly messagingSenderId: string;
  readonly appId: string;
  readonly measurementId?: string;
  readonly firestoreDatabaseId: string;
}

/**
 * Loads the provisioned AI Studio Firebase config (`firebase-applet-config.json`
 * targeting `map-radius-171505` and its named Firestore database), with optional
 * `VITE_FIREBASE_*` environment variable overrides.
 * Analytics (`getAnalytics`) is intentionally omitted so capability-token share
 * routes (#/share/<token>) are never reported to third-party analytics.
 */
export const FIREBASE_CONFIG: SplitCircleFirebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || firebaseAppletConfig.apiKey,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || firebaseAppletConfig.authDomain,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || firebaseAppletConfig.projectId,
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || firebaseAppletConfig.storageBucket,
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || firebaseAppletConfig.messagingSenderId,
  appId: import.meta.env.VITE_FIREBASE_APP_ID || firebaseAppletConfig.appId,
  measurementId:
    import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || firebaseAppletConfig.measurementId || undefined,
  firestoreDatabaseId:
    import.meta.env.VITE_FIREBASE_DATABASE_ID || firebaseAppletConfig.firestoreDatabaseId,
};

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let connectionTestStarted = false;

export function isFirebaseConfigured(): boolean {
  return (
    FIREBASE_CONFIG.projectId.length > 0 &&
    FIREBASE_CONFIG.apiKey.length > 0 &&
    FIREBASE_CONFIG.firestoreDatabaseId.length > 0
  );
}

export function getFirebaseApp(): FirebaseApp {
  if (cachedApp) return cachedApp;
  cachedApp = getApps().length > 0 ? getApp() : initializeApp(FIREBASE_CONFIG);
  return cachedApp;
}

export function getFirebaseAuth(): Auth {
  if (cachedAuth) return cachedAuth;
  cachedAuth = getAuth(getFirebaseApp());
  return cachedAuth;
}

/**
 * Initializes Firestore targeting the configured `firestoreDatabaseId` from
 * `firebase-applet-config.json` (never relies implicitly on `(default)`).
 * Enables auto-detected long polling for proxy/iframe reliability without
 * blocking local-first Dexie usage.
 */
export function getFirebaseDb(): Firestore {
  if (cachedDb) return cachedDb;
  const firebaseApp = getFirebaseApp();
  try {
    cachedDb = initializeFirestore(
      firebaseApp,
      { experimentalAutoDetectLongPolling: true },
      FIREBASE_CONFIG.firestoreDatabaseId,
    );
  } catch {
    cachedDb = getFirestore(firebaseApp, FIREBASE_CONFIG.firestoreDatabaseId);
  }
  return cachedDb;
}

/**
 * Lightweight startup connectivity check against Firestore.
 * Expected `permission-denied` under default-deny catch-all rules confirms the
 * server responded without exposing any public test collection.
 */
export async function testFirestoreConnection(): Promise<void> {
  if (connectionTestStarted || !isFirebaseConfigured()) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  connectionTestStarted = true;
  try {
    await getDocFromServer(doc(getFirebaseDb(), 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn(
        'Cloud Firestore could not be reached right now; continuing in local offline mode.',
      );
    }
  }
}

export const app = getFirebaseApp();
export const auth = getFirebaseAuth();
export const db = getFirebaseDb();
