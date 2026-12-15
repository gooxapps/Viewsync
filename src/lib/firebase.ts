import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const googleAuthProvider = new GoogleAuthProvider();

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
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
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

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

testConnection();

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);

export const signInWithEmail = (email: string, password: string) =>
  signInWithEmailAndPassword(auth, email, password);

export const signUpWithEmail = async (email: string, password: string, displayName: string) => {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  if (displayName.trim()) {
    await updateProfile(cred.user, { displayName: displayName.trim() });
  }
  return cred;
};

export const logOut = () => signOut(auth);

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;
  const headers = new Headers(init.headers);
  if (user) {
    try {
      const token = await user.getIdToken();
      headers.set('Authorization', `Bearer ${token}`);
    } catch {
      // Fall back to session cookie if token retrieval fails transiently
    }
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const doFetch = () => fetch(input, { ...init, credentials: 'include', headers });
  const resp = await doFetch();

  // If an upstream proxy returned a transient warmup/502/503/504 or HTML interstitial, retry once
  const contentType = resp.headers.get('content-type') || '';
  const isTransientProxyPage =
    resp.status === 502 ||
    resp.status === 503 ||
    resp.status === 504 ||
    (input.startsWith('/api/') &&
      resp.status !== 404 &&
      resp.status !== 204 &&
      !contentType.includes('application/json'));

  if (isTransientProxyPage) {
    await new Promise((r) => setTimeout(r, 900));
    return doFetch();
  }

  return resp;
}

export async function readJsonResponse<T>(resp: Response): Promise<T> {
  const rawText = await resp.text();
  if (!rawText) {
    if (!resp.ok) {
      throw new Error(`Request failed (HTTP ${resp.status}). Please try again.`);
    }
    return {} as T;
  }
  try {
    return JSON.parse(rawText) as T;
  } catch {
    if (resp.status === 502 || resp.status === 503 || resp.status === 504) {
      throw new Error('The ViewSync server is waking up or restarting. Please try again in a second.');
    }
    if (resp.status === 403) {
      throw new Error('Access blocked by preview proxy. Please refresh the page and try again.');
    }
    if (resp.status === 401) {
      throw new Error('Session expired. Please refresh the page and try again.');
    }
    throw new Error(
      `Unexpected non-JSON response from server (HTTP ${resp.status}). Please refresh the page and try again.`,
    );
  }
}
