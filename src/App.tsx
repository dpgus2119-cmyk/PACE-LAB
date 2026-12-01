import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import {
  LayoutDashboard,
  Play,
  Sparkles,
  History,
  User as UserIcon,
  LogOut,
  LogIn,
  UserPlus,
  CheckCircle2,
} from 'lucide-react';
import { NavTab, RunRecord, RunnerProfile } from './types';
import {
  auth,
  db,
  DEFAULT_PROFILE_SETTINGS,
  firebaseProjectId,
  formatAuthErrorMessage,
  formatFirebaseErrorMessage,
  isFirebaseConfigured,
  saveUserProfile,
  signOutUser,
  syncUserProfileOnAuth,
} from './firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthModal, AuthModalTab } from './components/AuthModal';
import { DashboardView } from './views/DashboardView';
import { RunView } from './views/RunView';
import { CoachView } from './views/CoachView';
import { HistoryView } from './views/HistoryView';
import { ProfileView } from './views/ProfileView';

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: '대시보드', icon: LayoutDashboard },
  { id: 'run', label: '러닝', icon: Play },
  { id: 'coach', label: 'AI 코치', icon: Sparkles },
  { id: 'history', label: '러닝 기록', icon: History },
  { id: 'profile', label: '내 프로필', icon: UserIcon },
];

const GUEST_PROFILE: RunnerProfile = {
  uid: 'guest',
  displayName: '러너',
  email: '',
  ...DEFAULT_PROFILE_SETTINGS,
};

function PaceLabApp() {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(!isFirebaseConfigured);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authModalTab, setAuthModalTab] = useState<AuthModalTab>('login');
  const [profile, setProfile] = useState<RunnerProfile>(GUEST_PROFILE);
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [runsLoading, setRunsLoading] = useState<boolean>(false);
  const [runsError, setRunsError] = useState<string | null>(null);

  useEffect(() => {
    if (!auth) {
      setAuthReady(true);
      return;
    }
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        const res = await syncUserProfileOnAuth(nextUser);
        setProfile(res.profile);
      } else {
        setProfile(GUEST_PROFILE);
        setRuns([]);
        setRunsError(null);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!db || !authReady || !user) {
      setRuns([]);
      setRunsLoading(false);
      setRunsError(null);
      return;
    }

    setRunsLoading(true);
    setRunsError(null);
    const runsPath = `users/${user.uid}/runs`;
    const q = query(collection(db, 'users', user.uid, 'runs'), where('userId', '==', user.uid));

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const items: RunRecord[] = snapshot.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<RunRecord, 'id'>),
          }))
          .sort((a, b) => (b.startedAtIso || '').localeCompare(a.startedAtIso || ''));
        setRuns(items);
        setRunsError(null);
        setRunsLoading(false);
      },
      (error) => {
        setRunsLoading(false);
        const friendly = formatFirebaseErrorMessage(
          error,
          'Cloud Firestore에서 러닝 기록 목록을 불러오지 못했습니다.',
        );
        console.warn(`Firestore runs listener (${runsPath}):`, friendly);
        setRunsError(friendly);
      },
    );

    return () => unsub();
  }, [authReady, user]);

  const openAuthModal = (tab: AuthModalTab = 'login') => {
    setAuthError(null);
    setAuthModalTab(tab);
    setAuthModalOpen(true);
  };

  const handleOpenSignIn = async () => {
    openAuthModal('login');
  };

  const handleAuthSuccess = ({
    user: authedUser,
    mode,
  }: {
    user: User;
    mode: 'signup' | 'login' | 'google';
  }) => {
    setAuthError(null);
    setUser(authedUser);
    setProfile((prev) => ({
      ...prev,
      uid: authedUser.uid,
      displayName: authedUser.displayName || authedUser.email?.split('@')[0] || prev.displayName,
      email: authedUser.email || prev.email,
    }));

    if (mode === 'signup') {
      setAuthNotice(`회원가입 완료! Firebase Authentication(${firebaseProjectId})에 계정이 등록되었습니다.`);
    } else {
      setAuthNotice(`${authedUser.displayName || authedUser.email || '사용자'}님으로 로그인되었습니다.`);
    }
  };

  const handleSignOut = async () => {
    setAuthError(null);
    setAuthNotice(null);
    try {
      await signOutUser();
    } catch (err) {
      setAuthError(formatAuthErrorMessage(err));
    }
  };

  const handleToggleVoice = (enabled: boolean) => {
    const next = { ...profile, voiceCoachingEnabled: enabled };
    setProfile(next);
    if (user && isFirebaseConfigured) {
      void saveUserProfile(user, {
        displayName: next.displayName,
        targetDistanceKm: next.targetDistanceKm,
        targetPaceSecPerKm: next.targetPaceSecPerKm,
        paceToleranceSec: next.paceToleranceSec,
        voiceCooldownSec: next.voiceCooldownSec,
        voiceCoachingEnabled: enabled,
      }).catch((err) => console.error('Failed to persist voice toggle:', err));
    }
  };

  const handleApplyRaceGoal = async (distanceKm: number, paceSecPerKm: number) => {
    const clampedDist = Math.max(0.5, Math.min(200, Number(distanceKm.toFixed(2))));
    const clampedPace = Math.max(150, Math.min(900, Math.round(paceSecPerKm)));
    const next: RunnerProfile = {
      ...profile,
      targetDistanceKm: clampedDist,
      targetPaceSecPerKm: clampedPace,
    };
    setProfile(next);
    if (user && isFirebaseConfigured) {
      await saveUserProfile(user, {
        displayName: next.displayName,
        targetDistanceKm: clampedDist,
        targetPaceSecPerKm: clampedPace,
        paceToleranceSec: next.paceToleranceSec,
        voiceCooldownSec: next.voiceCooldownSec,
        voiceCoachingEnabled: next.voiceCoachingEnabled,
      });
    }
  };

  return (
    <div className="min-h-screen bg-[#090A0C] text-[#F4F6F8] flex flex-col">
      {/* 상단 내비게이션 바 */}
      <header className="sticky top-0 z-30 bg-[#090A0C]/90 backdrop-blur-md border-b border-[#1D2129]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8FF2C] rounded-lg"
          >
            <svg
              aria-hidden="true"
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              className="shrink-0"
            >
              <rect x="2" y="2" width="20" height="20" rx="5" fill="#B8FF2C" />
              <path
                d="M7 15.5L11.2 8.5L13.8 12.6L17 8.5"
                stroke="#090A0C"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="font-display text-2xl font-extrabold tracking-tight text-[#F4F6F8]">
              PACE LAB
            </span>
          </button>

          <nav aria-label="주 메뉴" className="hidden md:flex items-center gap-6">
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`text-sm font-semibold transition-colors whitespace-nowrap shrink-0 py-2 border-b-2 ${
                    isActive
                      ? 'text-[#B8FF2C] border-[#B8FF2C]'
                      : 'text-[#9AA1AC] border-transparent hover:text-[#F4F6F8]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {!isFirebaseConfigured ? (
              <button
                type="button"
                onClick={() => setActiveTab('profile')}
                className="px-3.5 py-2 rounded-xl bg-[#181B21] border border-[#2A2F3A] text-xs font-semibold text-[#D3D8E0] whitespace-nowrap shrink-0 min-h-[40px]"
              >
                로컬 세션
              </button>
            ) : !authReady ? (
              <span className="text-xs text-[#8C93A0] whitespace-nowrap">인증 확인 중...</span>
            ) : user ? (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#181B21] border border-[#2A2F3A] text-xs font-semibold text-[#E2E6EC] hover:border-[#B8FF2C] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                <LogOut className="w-3.5 h-3.5 text-[#9AA1AC]" />
                <span className="max-w-[140px] truncate">{user.displayName || user.email || '로그아웃'}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => openAuthModal('login')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#181B21] border border-[#2A2F3A] text-xs font-semibold text-[#E2E6EC] hover:border-[#B8FF2C] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>로그인</span>
                </button>
                <button
                  type="button"
                  onClick={() => openAuthModal('signup')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#B8FF2C] text-[#090A0C] text-xs font-bold hover:bg-[#c8ff57] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>회원가입</span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 pt-6 pb-24 md:pb-12">
        {authError && (
          <div className="mb-6 bg-rose-950/30 border border-rose-500/40 rounded-xl p-4 text-xs text-rose-200">
            {authError}
          </div>
        )}

        {authNotice && (
          <div className="mb-6 bg-[#16210B] border border-[#B8FF2C]/40 rounded-xl p-4 flex items-center justify-between gap-3 text-xs text-[#B8FF2C]">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{authNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setAuthNotice(null)}
              className="text-[#9AA1AC] hover:text-[#F4F6F8] text-xs shrink-0"
            >
              닫기
            </button>
          </div>
        )}

        {activeTab === 'dashboard' && (
          <DashboardView
            user={user}
            isFirebaseReady={isFirebaseConfigured}
            profile={profile}
            runs={runs}
            runsLoading={runsLoading}
            runsError={runsError}
            onNavigate={setActiveTab}
            onSignIn={handleOpenSignIn}
            onApplyRaceGoal={handleApplyRaceGoal}
          />
        )}

        {activeTab === 'run' && (
          <RunView
            user={user}
            isFirebaseReady={isFirebaseConfigured}
            profile={profile}
            onUpdateVoiceEnabled={handleToggleVoice}
            onRunSaved={() => setActiveTab('history')}
            onSignIn={handleOpenSignIn}
          />
        )}

        {activeTab === 'coach' && <CoachView profile={profile} runs={runs} />}

        {activeTab === 'history' && (
          <HistoryView
            user={user}
            isFirebaseReady={isFirebaseConfigured}
            profile={profile}
            runs={runs}
            loading={runsLoading}
            runsError={runsError}
            onNavigate={setActiveTab}
            onSignIn={handleOpenSignIn}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileView
            user={user}
            isFirebaseReady={isFirebaseConfigured}
            profile={profile}
            onLocalProfileChange={setProfile}
            onNavigate={setActiveTab}
            onSignIn={handleOpenSignIn}
          />
        )}
      </main>

      <AuthModal
        open={authModalOpen}
        initialTab={authModalTab}
        onClose={() => setAuthModalOpen(false)}
        onAuthSuccess={handleAuthSuccess}
      />

      {/* 모바일 하단 탭 바 */}
      <nav
        aria-label="모바일 내비게이션"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#090A0C]/95 backdrop-blur-md border-t border-[#1D2129] pb-safe"
      >
        <div className="grid grid-cols-5 h-16 items-center">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center min-h-[44px] min-w-[44px] transition-colors ${
                  isActive ? 'text-[#B8FF2C]' : 'text-[#8C93A0]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-semibold tracking-tight mt-1 whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PaceLabApp />
    </ErrorBoundary>
  );
}
