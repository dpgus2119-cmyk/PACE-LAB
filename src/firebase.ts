import { initializeApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  Auth,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  getFirestore,
  Firestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  addDoc,
  deleteDoc,
  collection,
  getDocFromServer,
  serverTimestamp,
} from 'firebase/firestore';
import { RunnerProfile, RunSource } from './types';

export const firebaseConfig = {
  apiKey: 'AIzaSyDlUTK95QN_71VH8j5RkuS8XcoxAsq36vA',
  authDomain: 'pace-lab-46470.firebaseapp.com',
  projectId: 'pace-lab-46470',
  storageBucket: 'pace-lab-46470.firebasestorage.app',
  messagingSenderId: '341623728162',
  appId: '1:341623728162:web:e04dec236d48145988827b',
};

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

const configValid = Boolean(
  firebaseConfig &&
    firebaseConfig.apiKey &&
    firebaseConfig.projectId &&
    firebaseConfig.appId,
);

export const isFirebaseConfigured = configValid;
export const firebaseProjectId = firebaseConfig.projectId;

let app: FirebaseApp | null = null;
let dbInstance: Firestore | null = null;
let authInstance: Auth | null = null;
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

if (configValid) {
  app = initializeApp(firebaseConfig);
  dbInstance = getFirestore(app);
  authInstance = getAuth(app);
}

export const db = dbInstance;
export const auth = authInstance;

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const currentUser = authInstance?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid ?? null,
      email: currentUser?.email ?? null,
      emailVerified: currentUser?.emailVerified ?? null,
      isAnonymous: currentUser?.isAnonymous ?? null,
      tenantId: currentUser?.tenantId ?? null,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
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

export function formatAuthErrorMessage(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  const rawMessage = err instanceof Error ? err.message : String(err ?? '');
  const combined = `${code} ${rawMessage}`.toLowerCase();

  if (combined.includes('configuration-not-found') || combined.includes('configuration_not_found')) {
    return `Firebase Authentication이 프로젝트(${firebaseProjectId})에서 아직 시작되지 않았습니다. Firebase Console → Authentication → 시작하기(Get started) 후 이메일/비밀번호 로그인을 활성화해 주세요.`;
  }
  if (combined.includes('operation-not-allowed')) {
    return `선택한 로그인 방식이 비활성화되어 있습니다. Firebase Console(${firebaseProjectId}) → Authentication → Sign-in method에서 이메일/비밀번호 로그인을 사용 설정해 주세요.`;
  }
  if (combined.includes('email-already-in-use')) {
    return '이미 Firebase Authentication에 등록된 이메일 주소입니다. 로그인 탭에서 로그인해 주세요.';
  }
  if (combined.includes('invalid-email')) {
    return '올바른 이메일 주소 형식이 아닙니다.';
  }
  if (combined.includes('weak-password')) {
    return '비밀번호가 너무 약합니다. 영문/숫자 조합으로 최소 6자 이상 입력해 주세요.';
  }
  if (
    combined.includes('invalid-credential') ||
    combined.includes('wrong-password') ||
    combined.includes('user-not-found')
  ) {
    return '이메일 또는 비밀번호가 올바르지 않습니다.';
  }
  if (combined.includes('user-disabled')) {
    return '비활성화된 계정입니다. Firebase Console에서 계정 상태를 확인해 주세요.';
  }
  if (combined.includes('too-many-requests')) {
    return '인증 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.';
  }
  if (combined.includes('unauthorized-domain')) {
    return '현재 앱 도메인이 Firebase Authentication 승인 도메인(Authorized domains)에 등록되어 있지 않습니다. Firebase Console 설정에 도메인을 추가해 주세요.';
  }
  if (combined.includes('popup-closed-by-user')) {
    return 'Google 로그인 팝업이 닫혔습니다. 다시 시도하거나 이메일/비밀번호 로그인을 이용해 주세요.';
  }
  if (combined.includes('popup-blocked')) {
    return '브라우저에서 팝업이 차단되었습니다. 팝업 차단을 해제하거나 이메일/비밀번호로 로그인해 주세요.';
  }
  if (combined.includes('network-request-failed')) {
    return '네트워크 오류로 Firebase 인증 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.';
  }

  return rawMessage.trim() || 'Firebase 인증 처리 중 오류가 발생했습니다.';
}

export function formatFirebaseErrorMessage(
  err: unknown,
  fallback = 'Firestore 요청 처리 중 오류가 발생했습니다.',
): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  let detail = raw;

  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        detail = parsed.error;
      }
    } catch {
      // Keep original string if not JSON
    }
  }

  const lower = detail.toLowerCase();
  if (lower.includes('has not been used in project') || lower.includes('permission denied on the service')) {
    return `프로젝트(${firebaseProjectId})에 Cloud Firestore 데이터베이스가 아직 생성되지 않았습니다. Firebase Console → Firestore Database → 데이터베이스 만들기를 먼저 완료해 주세요.`;
  }
  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return `Cloud Firestore 접근 권한이 없습니다. Firebase Console(${firebaseProjectId})의 Firestore 보안 규칙을 확인해 주세요.`;
  }
  if (lower.includes('unauthenticated')) {
    return '로그인이 만료되었거나 인증되지 않았습니다. 다시 로그인해 주세요.';
  }
  if (lower.includes('client is offline') || lower.includes('unavailable') || lower.includes('network')) {
    return '네트워크 연결 또는 Firestore 서버 응답이 불안정해 저장하지 못했습니다. 연결 상태를 확인 후 다시 시도해 주세요.';
  }
  if (lower.includes('resource-exhausted')) {
    return 'Firestore 요청 할당량을 초과했습니다. 잠시 후 다시 시도해 주세요.';
  }
  if (lower.includes('not-found')) {
    return '대상 러닝 기록을 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.';
  }
  if (lower.includes('invalid-argument') || lower.includes('failed-precondition')) {
    return '입력 데이터 형식이 올바르지 않아 Firestore 저장이 거부되었습니다. 거리와 시간을 확인해 주세요.';
  }

  return detail.trim() || fallback;
}

async function testConnection() {
  if (!dbInstance) return;
  try {
    await getDocFromServer(doc(dbInstance, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: the client is offline.');
    }
  }
}

void testConnection();

export const DEFAULT_PROFILE_SETTINGS = {
  targetDistanceKm: 5.0,
  targetPaceSecPerKm: 330, // 5:30 /km
  paceToleranceSec: 15,
  voiceCooldownSec: 30,
  voiceCoachingEnabled: true,
};

export async function signUpWithEmail(params: {
  displayName: string;
  email: string;
  password: string;
}): Promise<User> {
  if (!authInstance) {
    throw new Error('Firebase 인증이 설정되지 않았습니다.');
  }
  const cleanName = params.displayName.trim().slice(0, 80);
  const cleanEmail = params.email.trim();
  const cred = await createUserWithEmailAndPassword(authInstance, cleanEmail, params.password);

  if (cleanName) {
    await updateProfile(cred.user, { displayName: cleanName });
    await cred.user.reload().catch(() => undefined);
  }

  return authInstance.currentUser ?? cred.user;
}

export async function signInWithEmail(params: {
  email: string;
  password: string;
}): Promise<User> {
  if (!authInstance) {
    throw new Error('Firebase 인증이 설정되지 않았습니다.');
  }
  const cred = await signInWithEmailAndPassword(authInstance, params.email.trim(), params.password);
  return authInstance.currentUser ?? cred.user;
}

export async function signInWithGoogle(): Promise<User> {
  if (!authInstance) {
    throw new Error('Firebase 인증이 설정되지 않았습니다.');
  }
  const cred = await signInWithPopup(authInstance, googleProvider);
  return cred.user;
}

export async function signOutUser(): Promise<void> {
  if (!authInstance) return;
  await signOut(authInstance);
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export async function ensureUserProfile(user: User): Promise<RunnerProfile> {
  if (!dbInstance) {
    throw new Error('Firestore가 설정되지 않았습니다.');
  }
  const path = `users/${user.uid}`;
  const ref = doc(dbInstance, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as RunnerProfile;
    }

    const displayName = (user.displayName || user.email?.split('@')[0] || '러너').slice(0, 80);
    const email = (user.email || 'runner@pacelab.local').slice(0, 160);

    const payload = {
      uid: user.uid,
      displayName,
      email,
      targetDistanceKm: DEFAULT_PROFILE_SETTINGS.targetDistanceKm,
      targetPaceSecPerKm: DEFAULT_PROFILE_SETTINGS.targetPaceSecPerKm,
      paceToleranceSec: DEFAULT_PROFILE_SETTINGS.paceToleranceSec,
      voiceCooldownSec: DEFAULT_PROFILE_SETTINGS.voiceCooldownSec,
      voiceCoachingEnabled: DEFAULT_PROFILE_SETTINGS.voiceCoachingEnabled,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, payload);
    const createdSnap = await getDoc(ref);
    return (createdSnap.data() as RunnerProfile) ?? payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncUserProfileOnAuth(user: User): Promise<{
  profile: RunnerProfile;
  permissionError: string | null;
}> {
  const fallbackProfile: RunnerProfile = {
    uid: user.uid,
    displayName: (user.displayName || user.email?.split('@')[0] || '러너').slice(0, 80),
    email: (user.email || '').slice(0, 160),
    ...DEFAULT_PROFILE_SETTINGS,
  };

  if (!dbInstance) {
    return {
      profile: fallbackProfile,
      permissionError: 'Firestore가 설정되지 않았습니다.',
    };
  }

  const ref = doc(dbInstance, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return {
        profile: snap.data() as RunnerProfile,
        permissionError: null,
      };
    }

    const payload = {
      uid: user.uid,
      displayName: fallbackProfile.displayName || '러너',
      email: fallbackProfile.email || 'runner@pacelab.local',
      targetDistanceKm: DEFAULT_PROFILE_SETTINGS.targetDistanceKm,
      targetPaceSecPerKm: DEFAULT_PROFILE_SETTINGS.targetPaceSecPerKm,
      paceToleranceSec: DEFAULT_PROFILE_SETTINGS.paceToleranceSec,
      voiceCooldownSec: DEFAULT_PROFILE_SETTINGS.voiceCooldownSec,
      voiceCoachingEnabled: DEFAULT_PROFILE_SETTINGS.voiceCoachingEnabled,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, payload);
    const createdSnap = await getDoc(ref);
    return {
      profile: (createdSnap.data() as RunnerProfile) ?? fallbackProfile,
      permissionError: null,
    };
  } catch (error) {
    const message = formatFirebaseErrorMessage(
      error,
      'Cloud Firestore 프로필 동기화 권한이 없습니다.',
    );
    console.warn(`Firestore profile sync skipped (${user.uid}):`, message);
    return {
      profile: fallbackProfile,
      permissionError: message,
    };
  }
}

export async function saveUserProfile(
  user: User,
  updates: {
    displayName: string;
    targetDistanceKm: number;
    targetPaceSecPerKm: number;
    paceToleranceSec: number;
    voiceCooldownSec: number;
    voiceCoachingEnabled: boolean;
  },
): Promise<void> {
  if (!dbInstance) {
    throw new Error('Firestore가 설정되지 않았습니다.');
  }
  const path = `users/${user.uid}`;
  const ref = doc(dbInstance, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await ensureUserProfile(user);
    }

    const cleanName = updates.displayName.trim().slice(0, 80) || '러너';
    const cleanEmail = (user.email || 'runner@pacelab.local').slice(0, 160);

    await updateDoc(ref, {
      displayName: cleanName,
      email: cleanEmail,
      targetDistanceKm: Number(clamp(updates.targetDistanceKm, 0.5, 200).toFixed(2)),
      targetPaceSecPerKm: Math.round(clamp(updates.targetPaceSecPerKm, 150, 900)),
      paceToleranceSec: Math.round(clamp(updates.paceToleranceSec, 5, 120)),
      voiceCooldownSec: Math.round(clamp(updates.voiceCooldownSec, 10, 300)),
      voiceCoachingEnabled: Boolean(updates.voiceCoachingEnabled),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface CreateRunPayload {
  source: RunSource;
  runType?: string;
  startedAtIso: string;
  distanceMeters: number;
  elapsedSeconds: number;
  avgPaceSecPerKm: number;
  notes: string;
  validGpsPointsCount: number;
  coachingAlertsCount: number;
  aiSummary?: string;
}

export async function addRunRecord(user: User, input: CreateRunPayload): Promise<string> {
  if (!dbInstance) {
    throw new Error('Firestore가 설정되지 않았습니다.');
  }
  await ensureUserProfile(user);

  const runsPath = `users/${user.uid}/runs`;
  const colRef = collection(dbInstance, 'users', user.uid, 'runs');

  const safeDistanceMeters = Number(clamp(input.distanceMeters, 1, 300000).toFixed(1));
  const safeElapsedSeconds = Number(clamp(input.elapsedSeconds, 1, 86400).toFixed(1));
  const safePace = Number(clamp(input.avgPaceSecPerKm, 1, 3600).toFixed(1));

  const payload = {
    userId: user.uid,
    source: input.source,
    runType: (input.runType ?? '').trim().slice(0, 40),
    startedAtIso: input.startedAtIso.slice(0, 40),
    distanceMeters: safeDistanceMeters,
    elapsedSeconds: safeElapsedSeconds,
    avgPaceSecPerKm: safePace,
    notes: input.notes.trim().slice(0, 280),
    validGpsPointsCount: Math.max(0, Math.min(100000, Math.round(input.validGpsPointsCount))),
    coachingAlertsCount: Math.max(0, Math.min(1000, Math.round(input.coachingAlertsCount))),
    aiSummary: (input.aiSummary ?? '').trim().slice(0, 1200),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const docRef = await addDoc(colRef, payload);
    const confirmed = await getDocFromServer(docRef);
    if (!confirmed.exists()) {
      throw new Error('Cloud Firestore 서버에서 저장된 문서를 확인하지 못했습니다.');
    }
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, runsPath);
  }
}

export async function updateManualRunRecord(
  uid: string,
  runId: string,
  updates: {
    startedAtIso: string;
    distanceMeters: number;
    elapsedSeconds: number;
    avgPaceSecPerKm: number;
    runType: string;
    notes: string;
  },
): Promise<void> {
  if (!dbInstance) {
    throw new Error('Firestore가 설정되지 않았습니다.');
  }
  const path = `users/${uid}/runs/${runId}`;
  const docRef = doc(dbInstance, 'users', uid, 'runs', runId);

  const safeDistanceMeters = Number(clamp(updates.distanceMeters, 1, 300000).toFixed(1));
  const safeElapsedSeconds = Number(clamp(updates.elapsedSeconds, 1, 86400).toFixed(1));
  const safePace = Number(clamp(updates.avgPaceSecPerKm, 1, 3600).toFixed(1));

  try {
    await updateDoc(docRef, {
      startedAtIso: updates.startedAtIso.slice(0, 40),
      distanceMeters: safeDistanceMeters,
      elapsedSeconds: safeElapsedSeconds,
      avgPaceSecPerKm: safePace,
      runType: updates.runType.trim().slice(0, 40),
      notes: updates.notes.trim().slice(0, 280),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateRunMeta(
  uid: string,
  runId: string,
  updates: {
    runType: string;
    notes: string;
  },
): Promise<void> {
  if (!dbInstance) {
    throw new Error('Firestore가 설정되지 않았습니다.');
  }
  const path = `users/${uid}/runs/${runId}`;
  const docRef = doc(dbInstance, 'users', uid, 'runs', runId);
  try {
    await updateDoc(docRef, {
      runType: updates.runType.trim().slice(0, 40),
      notes: updates.notes.trim().slice(0, 280),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateRunAiSummary(
  uid: string,
  runId: string,
  aiSummary: string,
): Promise<void> {
  if (!dbInstance) {
    throw new Error('Firestore가 설정되지 않았습니다.');
  }
  const path = `users/${uid}/runs/${runId}`;
  try {
    await updateDoc(doc(dbInstance, 'users', uid, 'runs', runId), {
      aiSummary: aiSummary.trim().slice(0, 1200),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteRunRecord(uid: string, runId: string): Promise<void> {
  if (!dbInstance) {
    throw new Error('Firestore가 설정되지 않았습니다.');
  }
  const path = `users/${uid}/runs/${runId}`;
  try {
    await deleteDoc(doc(dbInstance, 'users', uid, 'runs', runId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
