import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../../firebase-applet-config.json';

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let connectionTestStarted = false;

export const FIREBASE_CONFIG = firebaseConfig;

export function isFirebaseConfigured(): boolean {
  return (
    typeof firebaseConfig.projectId === 'string' &&
    firebaseConfig.projectId.length > 0 &&
    typeof firebaseConfig.apiKey === 'string' &&
    firebaseConfig.apiKey.length > 0 &&
    typeof firebaseConfig.firestoreDatabaseId === 'string' &&
    firebaseConfig.firestoreDatabaseId.length > 0
  );
}

export function getFirebaseApp(): FirebaseApp {
  if (cachedApp) return cachedApp;
  cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  return cachedApp;
}

export function getFirebaseAuth(): Auth {
  if (cachedAuth) return cachedAuth;
  cachedAuth = getAuth(getFirebaseApp());
  return cachedAuth;
}

/**
 * Always initializes Firestore with the explicit named database ID from
 * firebase-applet-config.json (never falls back to "(default)").
 * Enables auto-detected long polling so proxied/iframe browsers do not hang
 * on WebChannel streaming timeouts.
 */
export function getFirebaseDb(): Firestore {
  if (cachedDb) return cachedDb;
  const firebaseApp = getFirebaseApp();
  try {
    cachedDb = initializeFirestore(
      firebaseApp,
      { experimentalAutoDetectLongPolling: true },
      firebaseConfig.firestoreDatabaseId,
    );
  } catch {
    cachedDb = getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);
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
