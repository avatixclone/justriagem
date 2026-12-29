import fs from 'fs';
import path from 'path';
import { getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth, type DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

export interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
  measurementId: string;
  oAuthClientId: string;
  recaptchaSiteKey: string;
}

let cachedConfig: FirebaseAppletConfig | null = null;
let cachedApp: App | null = null;
let cachedDb: Firestore | null = null;
let cachedAuth: Auth | null = null;

export function loadFirebaseAppletConfig(): FirebaseAppletConfig {
  if (cachedConfig) return cachedConfig;
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf8');
  cachedConfig = JSON.parse(raw) as FirebaseAppletConfig;
  return cachedConfig;
}

export function getFirebaseAdminApp(): App {
  if (cachedApp) return cachedApp;
  const existing = getApps();
  if (existing.length > 0) {
    cachedApp = existing[0];
    return cachedApp;
  }
  const config = loadFirebaseAppletConfig();
  const projectId = config.projectId || process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT;
  cachedApp = initializeApp({ projectId });
  return cachedApp;
}

export function getFirebaseAdminFirestore(): Firestore {
  if (cachedDb) return cachedDb;
  const config = loadFirebaseAppletConfig();
  const databaseId = process.env.FIRESTORE_DATABASE_ID?.trim() || config.firestoreDatabaseId;
  cachedDb = getFirestore(getFirebaseAdminApp(), databaseId);
  return cachedDb;
}

export function getFirebaseAdminAuth(): Auth {
  if (cachedAuth) return cachedAuth;
  cachedAuth = getAuth(getFirebaseAdminApp());
  return cachedAuth;
}

export async function verifyFirebaseIdToken(idToken: string): Promise<DecodedIdToken> {
  // checkRevoked=false verifies RS256 signature, exp, iat, iss, and aud against Google public x509 certs
  // without calling Identity Toolkit getUser() (which requires IAM permissions on the hosting project).
  return getFirebaseAdminAuth().verifyIdToken(idToken, false);
}

export function isFirestorePermissionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  const message = err instanceof Error ? err.message : String(err);
  return (
    code === 7 ||
    code === 'permission-denied' ||
    code === 'PERMISSION_DENIED' ||
    message.includes('PERMISSION_DENIED') ||
    message.includes('Missing or insufficient permissions')
  );
}

export function getFirestoreConfigSummary(): {
  projectId: string;
  databaseId: string;
  region: string;
} {
  const config = loadFirebaseAppletConfig();
  return {
    projectId: process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT || config.projectId,
    databaseId: process.env.FIRESTORE_DATABASE_ID?.trim() || config.firestoreDatabaseId,
    region: 'southamerica-east1',
  };
}
