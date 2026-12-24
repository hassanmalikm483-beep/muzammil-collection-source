import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  type Firestore,
  type FirestoreSettings,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

export const APP_TITLE = 'MUZAMMIL COLLECTION';
export const CREATOR_CREDIT = 'CREATED BY: HASAN AYUB';

const app = initializeApp(firebaseConfig);

if (typeof window !== 'undefined') {
  const appCheckSiteKey = String(
    (import.meta as { env?: Record<string, unknown> }).env?.VITE_FIREBASE_APP_CHECK_SITE_KEY || ''
  ).trim();
  if (appCheckSiteKey) {
    try {
      initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(appCheckSiteKey),
        isTokenAutoRefreshEnabled: true,
      });
    } catch {
      // App Check initialization is non-fatal in preview/local builds
    }
  }
}

function createFirestoreInstance(): Firestore {
  const isBrowser = typeof window !== 'undefined';

  // Use WebChannel streaming with automatic long-polling fallback (and a 25s hanging-GET timeout)
  // so healthy browsers avoid forced long-polling stalls while buffering proxies still fall back cleanly.
  try {
    const settings: FirestoreSettings = isBrowser
      ? {
          experimentalAutoDetectLongPolling: true,
          experimentalLongPollingOptions: { timeoutSeconds: 25 },
          localCache: memoryLocalCache(),
        }
      : {
          localCache: memoryLocalCache(),
        };
    return initializeFirestore(app, settings, firebaseConfig.firestoreDatabaseId);
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const firebaseApp = app;
export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();
export { firebaseConfig };

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function isFirestoreOfflineError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  return (
    code === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('the client is offline') ||
    msg.includes('could not reach cloud firestore backend') ||
    msg.includes('network-request-failed')
  );
}

export function isFirestoreTargetConflictError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return msg.includes('target id already exists');
}

export function isFirestoreInternalAssertionError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    msg.includes('internal assertion failed') &&
    (msg.includes('unexpected state') || msg.includes('ca9') || msg.includes('b815'))
  );
}

let assertionRecoveryTriggered = false;
const FIRESTORE_RECOVERY_KEY = 'mc_firestore_recovery_at';

function handleFatalFirestoreAssertion(err: unknown): boolean {
  if (!isFirestoreInternalAssertionError(err)) return false;
  if (typeof window === 'undefined' || assertionRecoveryTriggered) return true;
  assertionRecoveryTriggered = true;

  try {
    const lastAt = Number(window.sessionStorage.getItem(FIRESTORE_RECOVERY_KEY) || '0');
    const now = Date.now();
    if (!Number.isFinite(lastAt) || now - lastAt > 45_000) {
      window.sessionStorage.setItem(FIRESTORE_RECOVERY_KEY, String(now));
      window.setTimeout(() => {
        window.location.reload();
      }, 250);
    }
  } catch {
    // Ignore storage restrictions
  }
  return true;
}

let assertionGuardInstalled = false;
export function installFirestoreInternalAssertionGuard(): void {
  if (typeof window === 'undefined' || assertionGuardInstalled) return;
  assertionGuardInstalled = true;

  window.addEventListener('error', (event) => {
    const candidate = event.error ?? event.message;
    if (handleFatalFirestoreAssertion(candidate)) {
      event.preventDefault();
    }
  });

  window.addEventListener('unhandledrejection', (event) => {
    if (handleFatalFirestoreAssertion(event.reason)) {
      event.preventDefault();
    }
  });

  window.addEventListener('online', () => {
    void enableNetwork(db).catch(() => {});
  });
}

export async function withFirestoreRetry<T>(
  op: () => Promise<T>,
  retries = 2,
  baseDelayMs = 450
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await op();
    } catch (err) {
      lastError = err;
      if (isFirestoreInternalAssertionError(err)) {
        handleFatalFirestoreAssertion(err);
        throw err;
      }
      const isOffline = isFirestoreOfflineError(err);
      const isTargetConflict = isFirestoreTargetConflictError(err);
      if ((!isOffline && !isTargetConflict) || attempt === retries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * (attempt + 1)));
    }
  }
  throw lastError;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  if (isFirestoreInternalAssertionError(error)) {
    handleFatalFirestoreAssertion(error);
  }
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function handleSnapshotError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): void {
  if (isFirestoreInternalAssertionError(error)) {
    handleFatalFirestoreAssertion(error);
    return;
  }
  if (isFirestoreOfflineError(error)) {
    return;
  }
  handleFirestoreError(error, operationType, path);
}

async function verifyFirestoreRestReachable(): Promise<{ reachable: boolean; configInvalid: boolean }> {
  if (typeof fetch !== 'function') return { reachable: false, configInvalid: false };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId
    )}/databases/${encodeURIComponent(
      firebaseConfig.firestoreDatabaseId
    )}/documents/test/connection?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
    const res = await fetch(url, { method: 'GET', signal: controller.signal });
    clearTimeout(timer);
    if (res.status === 200) {
      return { reachable: true, configInvalid: false };
    }
    if (res.status === 404) {
      const bodyText = await res.text().catch(() => '');
      const isMissingDbOrProject =
        !bodyText.includes('Document') &&
        (bodyText.includes('Database') || bodyText.includes('project'));
      return { reachable: !isMissingDbOrProject, configInvalid: isMissingDbOrProject };
    }
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      return { reachable: false, configInvalid: true };
    }
    return { reachable: false, configInvalid: false };
  } catch {
    return { reachable: false, configInvalid: false };
  }
}

export async function testConnection(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (isFirestoreInternalAssertionError(error)) {
      handleFatalFirestoreAssertion(error);
      return false;
    }
    if (isFirestoreOfflineError(error)) {
      const rest = await verifyFirestoreRestReachable();
      if (rest.configInvalid) {
        console.error('Please check your Firebase configuration.');
      }
      return rest.reachable;
    }
    return true;
  }
}

if (typeof window !== 'undefined') {
  installFirestoreInternalAssertionGuard();
  window.setTimeout(() => {
    void testConnection();
  }, 0);
}
