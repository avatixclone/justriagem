import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type Auth,
  type UserCredential,
} from 'firebase/auth';
import { getFirestore, doc, getDoc, type Firestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
} as const;

export type OperationTypeValue = (typeof OperationType)[keyof typeof OperationType];

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationTypeValue;
  path: string | null;
  authInfo: {
    userId?: string;
    email?: string | null;
    emailVerified?: boolean;
  };
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

export function getFirebaseClientApp(): FirebaseApp {
  if (cachedApp) return cachedApp;
  const existing = getApps();
  if (existing.length > 0) {
    cachedApp = existing[0];
    return cachedApp;
  }
  cachedApp = initializeApp(firebaseConfig);
  return cachedApp;
}

export function getFirebaseClientAuth(): Auth {
  if (cachedAuth) return cachedAuth;
  cachedAuth = getAuth(getFirebaseClientApp());
  return cachedAuth;
}

export function getFirebaseClientDb(): Firestore {
  if (cachedDb) return cachedDb;
  cachedDb = getFirestore(getFirebaseClientApp(), firebaseConfig.firestoreDatabaseId);
  return cachedDb;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationTypeValue,
  path: string | null
): never {
  const auth = getFirebaseClientAuth();
  const user = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: user?.uid,
      email: user?.email,
      emailVerified: user?.emailVerified,
    },
  };
  throw new Error(JSON.stringify(errInfo));
}

export async function signInWithGooglePopup(): Promise<{
  idToken: string;
  credential: UserCredential;
}> {
  const auth = getFirebaseClientAuth();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const credential = await signInWithPopup(auth, provider);
  const idToken = await credential.user.getIdToken(true);
  return { idToken, credential };
}

export async function signOutFirebaseClient(): Promise<void> {
  try {
    await signOut(getFirebaseClientAuth());
  } catch {
    // Ignore client sign-out failures (session is invalidated server-side)
  }
}

/**
 * Checks connectivity to Firestore without granting client access.
 * Because firestore.rules strictly denies all direct client reads/writes,
 * receiving 'permission-denied' confirms the backend rule lockdown is active
 * and the Firebase endpoint is reachable.
 */
export async function testConnection(): Promise<{
  reachable: boolean;
  rulesLockedDown: boolean;
  error?: string;
}> {
  try {
    const db = getFirebaseClientDb();
    await getDoc(doc(db, 'offices', '__health_check__'));
    return { reachable: true, rulesLockedDown: false };
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    const msg = err instanceof Error ? err.message : String(err);
    if (code === 'permission-denied' || msg.includes('Missing or insufficient permissions')) {
      return { reachable: true, rulesLockedDown: true };
    }
    if (msg.includes('client is offline')) {
      return {
        reachable: false,
        rulesLockedDown: false,
        error: 'Conexão indisponível com o banco de dados. Verifique sua internet.',
      };
    }
    return { reachable: false, rulesLockedDown: false, error: msg };
  }
}
