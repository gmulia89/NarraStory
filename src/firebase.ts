import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const VERCEL_AUTH_DOMAIN = 'narra-story.vercel.app';

function resolveAuthDomain(): string {
  const envDomain = (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined)?.trim();
  if (envDomain) return envDomain;
  if (typeof window !== 'undefined' && window.location.hostname === VERCEL_AUTH_DOMAIN) {
    return VERCEL_AUTH_DOMAIN;
  }
  return firebaseConfig.authDomain;
}

const app = initializeApp({
  ...firebaseConfig,
  authDomain: resolveAuthDomain(),
});
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

// Standard sign-in provider (lightweight for public readers & initial login)
const googleProvider = new GoogleAuthProvider();

// Workspace Google Drive scope (least privilege: only app-created folders & files)
export const SCOPES = ['https://www.googleapis.com/auth/drive.file'];

const driveProvider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  driveProvider.addScope(scope);
}

// Strict in-memory OAuth access token cache (never stored in localStorage/sessionStorage)
let cachedDriveAccessToken: string | null = null;
let cachedDriveOwnerUid: string | null = null;
let isConnectingDrive = false;
const driveTokenListeners = new Set<(connected: boolean) => void>();

function notifyDriveTokenListeners() {
  const connected = Boolean(cachedDriveAccessToken);
  driveTokenListeners.forEach((listener) => {
    try {
      listener(connected);
    } catch {
      // Ignore listener errors
    }
  });
}

onAuthStateChanged(auth, (user) => {
  if (!user) {
    if (cachedDriveAccessToken !== null) {
      cachedDriveAccessToken = null;
      cachedDriveOwnerUid = null;
      notifyDriveTokenListeners();
    }
    return;
  }

  if (!isConnectingDrive && cachedDriveOwnerUid && cachedDriveOwnerUid !== user.uid) {
    cachedDriveAccessToken = null;
    cachedDriveOwnerUid = null;
    notifyDriveTokenListeners();
  }
});

export function subscribeDriveTokenState(listener: (connected: boolean) => void): () => void {
  driveTokenListeners.add(listener);
  listener(Boolean(cachedDriveAccessToken));
  return () => {
    driveTokenListeners.delete(listener);
  };
}

export function getDriveAccessToken(): string | null {
  return cachedDriveAccessToken;
}

export function hasDriveAccessToken(): boolean {
  return Boolean(cachedDriveAccessToken);
}

export function clearDriveAccessToken(): void {
  if (cachedDriveAccessToken !== null) {
    cachedDriveAccessToken = null;
    cachedDriveOwnerUid = null;
    notifyDriveTokenListeners();
  }
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function connectGoogleDrive(): Promise<{ accessToken: string }> {
  isConnectingDrive = true;
  try {
    const currentEmail = auth.currentUser?.email;
    const customParams: Record<string, string> = {};
    if (currentEmail) {
      customParams.login_hint = currentEmail;
    }
    driveProvider.setCustomParameters(customParams);

    const result = await signInWithPopup(auth, driveProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Gagal mendapatkan akses Google Drive. Silakan coba sambungkan kembali.');
    }

    cachedDriveAccessToken = credential.accessToken;
    cachedDriveOwnerUid = result.user.uid;
    notifyDriveTokenListeners();
    return { accessToken: cachedDriveAccessToken };
  } finally {
    isConnectingDrive = false;
  }
}

export async function signOutUser() {
  cachedDriveAccessToken = null;
  cachedDriveOwnerUid = null;
  notifyDriveTokenListeners();
  return signOut(auth);
}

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

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
