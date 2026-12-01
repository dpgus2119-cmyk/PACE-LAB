import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { Play, ArrowRight, Eye, EyeOff, Lock, MapPin } from 'lucide-react';
import { NavTab, RunRecord, RunnerProfile } from '../types';
import { DEMO_RUN_RECORDS } from '../data/demoData';
import {
  formatDateTime,
  formatDistanceKm,
  formatDuration,
  formatPace,
  isSameLocalDay,
} from '../utils/format';
import { computeAveragePace } from '../utils/gps';
import { apiGetJson, describeApiError } from '../utils/api';
import { AiCoachWidget } from '../components/dashboard/AiCoachWidget';
import { RunningLabPanel } from '../components/dashboard/RunningLabPanel';
import { RacePlannerPanel } from '../components/dashboard/RacePlannerPanel';
import heroRunnerImage from '../assets/images/pace_lab_hero_runner_1796143709697.jpg';

interface DashboardViewProps {
  user: User | null;
  isFirebaseReady: boolean;
  profile: RunnerProfile;
  runs: RunRecord[];
  runsLoading: boolean;
  runsError?: string | null;
  onNavigate: (tab: NavTab) => void;
  onSignIn: () => Promise<void>;
  onApplyRaceGoal: (distanceKm: number, paceSecPerKm: number) => Promise<void>;
}

type LabSectionFilter = 'all' | 'coach' | 'lab' | 'planner';

const SECTION_TABS: { id: LabSectionFilter; label: string }[] = [
  { id: 'all', label: '전체 보기' },
  { id: 'coach', label: 'AI 코치' },
  { id: 'lab', label: 'AI Running Lab' },
  { id: 'planner', label: '대회 훈련 플래너' },
];

export const DashboardView: React.FC<DashboardViewProps> = ({
  user,
  isFirebaseReady,
  profile,
  runs,
  runsLoading,
  runsError,
  onNavigate,
  onSignIn,
  onApplyRaceGoal,
}) => {
  const [showDemoPreview, setShowDemoPreview] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [sectionFilter, setSectionFilter] = useState<LabSectionFilter>('all');
  const [aiAvailable, setAiAvailable] = useState<boolean | null>(null);
  const [aiStatusError, setAiStatusError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiGetJson<{ available?: boolean }>('/api/coach/status')
      .then((data) => {
        if (!active) return;
        setAiAvailable(Boolean(data.available));
        setAiStatusError(null);
      })
      .catch((err) => {
        if (!active) return;
        const classified = describeApiError(err, '백엔드 AI API 상태를 확인할 수 없습니다.');
        setAiAvailable(false);
        setAiStatusError(`${classified.categoryLabel}: ${classified.message}`);
      });
    return () => {
      active = false;
    };
  }, []);

  const todayRuns = runs.filter((r) => isSameLocalDay(r.startedAtIso));
  const todayDistanceMeters = todayRuns.reduce((sum, r) => sum + r.distanceMeters, 0);
  const todayElapsedSeconds = todayRuns.reduce((sum, r) => sum + r.elapsedSeconds, 0);
  const todayAvgPace = computeAveragePace(todayDistanceMeters, todayElapsedSeconds);

  const totalDistanceMeters = runs.reduce((sum, r) => sum + r.distanceMeters, 0);
  const totalElapsedSeconds = runs.reduce((sum, r) => sum + r.elapsedSeconds, 0);
  const overallAvgPace = computeAveragePace(totalDistanceMeters, totalElapsedSeconds);

  const gpsRunsCount = runs.filter((r) => r.source === 'gps').length;
  const manualRunsCount = runs.filter((r) => r.source === 'manual').length;

  const firstName = user?.displayName || profile.displayName || '러너';

  return (
    <div className="space-y-8">
      {/* 히어로 섹션 */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-[#111317] border border-[#242830] rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs text-[#9AA1AC] tracking-wide">
              <span className="font-semibold text-[#B8FF2C]">PACE LAB</span>
              <span aria-hidden="true">·</span>
              <span>{user ? '로그인 세션 연결됨' : '게스트 세션'}</span>
            </div>

            <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-[#F4F6F8] leading-[1.1] text-balance">
              {user ? `반갑습니다, ${firstName}님.` : '실시간 GPS와 AI 코칭으로 달려보세요.'}
            </h1>

            <p className="text-sm sm:text-base text-[#A1A8B3] max-w-xl leading-relaxed">
              현재 설정 목표는 {profile.targetDistanceKm.toFixed(1)} km · 목표 페이스{' '}
              {formatPace(profile.targetPaceSecPerKm)} /km입니다. 브라우저 GPS로 실제 이동 거리를 측정하고, ±
              {profile.paceToleranceSec}초 허용 범위를 기준으로 규칙 기반 음성 안내가 제공됩니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('run')}
              className="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-xl bg-[#B8FF2C] text-[#090A0C] font-bold text-sm sm:text-base hover:bg-[#c8ff57] active:scale-[0.98] transition-all min-h-[48px] whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>러닝 시작</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('profile')}
              className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-[#181B21] border border-[#2A2F3A] text-[#F4F6F8] text-sm font-semibold hover:bg-[#20242C] transition-colors min-h-[48px] whitespace-nowrap shrink-0"
            >
              <span>목표 설정 변경</span>
              <ArrowRight className="w-4 h-4 text-[#9AA1AC]" />
            </button>
          </div>
        </div>

        <div className="lg:col-span-5 relative rounded-2xl overflow-hidden border border-[#242830] bg-[#111317] min-h-[220px]">
          {!imgError ? (
            <img
              src={heroRunnerImage}
              alt="야간 트랙을 달리는 러너"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-full h-full object-cover lg:absolute lg:inset-0"
            />
          ) : (
            <div className="w-full h-full min-h-[220px] bg-gradient-to-br from-[#161920] via-[#0D0F13] to-[#1A240E] flex items-center justify-center p-6">
              <MapPin className="w-10 h-10 text-[#B8FF2C]" />
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#090A0C]/90 via-[#090A0C]/30 to-transparent flex items-end p-5">
            <div className="flex items-center gap-3 text-xs text-[#D3D8E0]">
              <span className="font-mono-metric text-[#B8FF2C] font-semibold">
                목표 페이스 {formatPace(profile.targetPaceSecPerKm)} /KM
              </span>
              <span aria-hidden="true">·</span>
              <span>허용 오차 ±{profile.paceToleranceSec}초</span>
            </div>
          </div>
        </div>
      </section>

      {/* 로그인 안내 */}
      {!user && (
        <section className="bg-[#111317] border border-[#242830] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-[#B8FF2C] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-[#F4F6F8]">
                {isFirebaseReady
                  ? '회원가입 또는 로그인하면 개인 러닝 기록이 클라우드에 저장됩니다'
                  : 'Firebase가 설정되지 않아 클라우드 기록 저장이 비활성화되어 있습니다'}
              </h2>
              <p className="text-xs text-[#9AA1AC]">
                로그인 전에도 러닝 탭에서 실시간 GPS 트래킹을 바로 체험할 수 있습니다. 실제 기록은 저장된 세션이 있을
                때만 집계됩니다.
              </p>
            </div>
          </div>
          {isFirebaseReady && (
            <button
              type="button"
              onClick={() => void onSignIn()}
              className="px-4 py-2.5 rounded-xl bg-[#181B21] border border-[#2E3440] text-sm font-semibold text-[#F4F6F8] hover:border-[#B8FF2C] transition-colors min-h-[44px] whitespace-nowrap shrink-0"
            >
              로그인 / 회원가입
            </button>
          )}
        </section>
      )}

      {/* 오늘의 요약 & 누적 실제 기록 */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-[#111317] border border-[#242830] rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold tracking-tight text-[#F4F6F8]">오늘의 러닝 요약</h2>
              <p className="text-xs text-[#9AA1AC] mt-0.5">
                실제 사용자 데이터 · 오늘 {todayRuns.length}회 완료
              </p>
            </div>
            <span className="text-xs font-mono-metric text-[#B8FF2C]">실제 기록</span>
          </div>

          <div className="grid grid-cols-3 gap-4 pt-2 border-t border-[#1D2129]">
            <div>
              <p className="text-xs text-[#8C93A0]">오늘 거리</p>
              <p className="font-mono-metric text-2xl sm:text-3xl font-bold text-[#F4F6F8] mt-1">
                {formatDistanceKm(todayDistanceMeters)}
                <span className="text-xs font-normal text-[#8C93A0] ml-1">km</span>
              </p>
            </div>
            <div>
              <p className="text-xs text-[#8C93A0]">오늘 시간</p>
              <p className="font-mono-metric text-2xl sm:text-3xl font-bold text-[#F4F6F8] mt-1">
                {formatDuration(todayElapsedSeconds)}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#8C93A0]">평균 페이스</p>
              <p className="font-mono-metric text-2xl sm:text-3xl font-bold text-[#F4F6F8] mt-1">
                {formatPace(todayAvgPace)}
              </p>
            </div>
          </div>
        </div>

        <div className="bg-[#111317] border border-[#242830] rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold tracking-tight text-[#F4F6F8]">총 누적 거리 및 기록</h2>
              <p className="text-xs text-[#9AA1AC] mt-0.5">
                GPS 측정 {gpsRunsCount}건 · 직접 입력 {manualRunsCount}건
              </p>
            </div>
            <span className="text-xs font-mono-metric text-[#9AA1AC]">실제 기록</span>
          </div>

          <div className="grid grid-cols-3 gap-4 pt-2 border-t border-[#1D2129]">
            <div>
              <p className="text-xs text-[#8C93A0]">총 거리</p>
              <p className="font-mono-metric text-2xl sm:text-3xl font-bold text-[#B8FF2C] mt-1">
                {formatDistanceKm(totalDistanceMeters)}
                <span className="text-xs font-normal text-[#8C93A0] ml-1">km</span>
              </p>
            </div>
            <div>
              <p className="text-xs text-[#8C93A0]">총 시간</p>
              <p className="font-mono-metric text-2xl sm:text-3xl font-bold text-[#F4F6F8] mt-1">
                {formatDuration(totalElapsedSeconds)}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#8C93A0]">전체 평균 페이스</p>
              <p className="font-mono-metric text-2xl sm:text-3xl font-bold text-[#F4F6F8] mt-1">
                {formatPace(overallAvgPace)}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 최근 실제 러닝 기록 */}
      <section className="bg-[#111317] border border-[#242830] rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-[#F4F6F8]">최근 러닝 기록</h2>
            <p className="text-xs text-[#9AA1AC] mt-0.5">
              계정에 저장된 GPS 측정 기록 및 사용자 직접 입력 기록
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('history')}
            className="text-xs font-semibold text-[#B8FF2C] hover:underline whitespace-nowrap shrink-0 min-h-[44px] px-2"
          >
            전체 기록 보기
          </button>
        </div>

        {runsError ? (
          <div className="py-4 text-xs sm:text-sm text-rose-300 border-t border-[#1D2129]">
            {runsError}
          </div>
        ) : runsLoading ? (
          <div className="py-8 text-sm text-[#8C93A0]">Firestore에서 러닝 기록을 불러오는 중...</div>
        ) : runs.length === 0 ? (
          <div className="py-8 border-t border-[#1D2129] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-sm text-[#A1A8B3]">
              아직 저장된 실제 러닝 기록이 없습니다. 실시간 GPS 러닝을 시작하거나 러닝 기록 탭에서 직접 입력해 보세요.
            </p>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('run')}
                className="px-4 py-2.5 rounded-xl bg-[#B8FF2C] text-[#090A0C] text-xs font-bold min-h-[44px] whitespace-nowrap shrink-0"
              >
                GPS 러닝 시작
              </button>
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="px-4 py-2.5 rounded-xl bg-[#181B21] border border-[#2A2F3A] text-xs font-semibold text-[#F4F6F8] hover:border-[#B8FF2C] transition-colors min-h-[44px] whitespace-nowrap shrink-0"
              >
                기록 직접 입력
              </button>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-[#1D2129] border-t border-[#1D2129]">
            {runs.slice(0, 4).map((run) => (
              <div
                key={run.id}
                className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#9AA1AC]">
                    <span
                      className={
                        run.source === 'gps' ? 'text-[#B8FF2C] font-semibold' : 'text-amber-300 font-semibold'
                      }
                    >
                      {run.source === 'gps' ? 'GPS 측정 기록' : 'USER-ENTERED DATA (직접 입력)'}
                    </span>
                    {run.runType && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#E2E6EC] font-medium">{run.runType}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{formatDateTime(run.startedAtIso)}</span>
                  </div>
                  {run.notes && <p className="text-sm text-[#D3D8E0]">{run.notes}</p>}
                </div>

                <div className="flex items-center gap-6 font-mono-metric text-sm">
                  <div>
                    <span className="text-[#8C93A0] text-xs mr-1.5">거리</span>
                    <span className="font-semibold text-[#F4F6F8]">{formatDistanceKm(run.distanceMeters)} km</span>
                  </div>
                  <div>
                    <span className="text-[#8C93A0] text-xs mr-1.5">시간</span>
                    <span className="font-semibold text-[#F4F6F8]">{formatDuration(run.elapsedSeconds)}</span>
                  </div>
                  <div>
                    <span className="text-[#8C93A0] text-xs mr-1.5">페이스</span>
                    <span className="font-semibold text-[#B8FF2C]">{formatPace(run.avgPaceSecPerKm)} /km</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 통합 핵심 AI 모듈 스위트 */}
      <section className="space-y-6 pt-2">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-t border-[#1D2129] pt-6">
          <div>
            <h2 className="font-display text-3xl font-bold text-[#F4F6F8]">PACE LAB 인텔리전스 허브</h2>
            <p className="text-xs text-[#9AA1AC] mt-0.5">
              AI Personalized Coach · AI Running Lab · AI Race Preparation Planner
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#111317] border border-[#242830] rounded-xl overflow-x-auto">
            {SECTION_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSectionFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors min-h-[36px] whitespace-nowrap shrink-0 ${
                  sectionFilter === tab.id
                    ? 'bg-[#B8FF2C] text-[#090A0C]'
                    : 'text-[#9AA1AC] hover:text-[#F4F6F8]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {(sectionFilter === 'all' || sectionFilter === 'coach') && (
          <AiCoachWidget
            profile={profile}
            runs={runs}
            aiAvailable={aiAvailable}
            aiStatusError={aiStatusError}
            onNavigate={onNavigate}
          />
        )}

        {(sectionFilter === 'all' || sectionFilter === 'lab') && (
          <RunningLabPanel
            profile={profile}
            runs={runs}
            aiAvailable={aiAvailable}
            aiStatusError={aiStatusError}
            onNavigate={onNavigate}
          />
        )}

        {(sectionFilter === 'all' || sectionFilter === 'planner') && (
          <RacePlannerPanel
            profile={profile}
            runs={runs}
            aiAvailable={aiAvailable}
            aiStatusError={aiStatusError}
            onApplyRaceGoalToProfile={onApplyRaceGoal}
          />
        )}
      </section>

      {/* 분리된 DEMO DATA 미리보기 */}
      <section className="bg-[#111317] border border-[#242830] rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#F4F6F8]">시연용 샘플 데이터 (DEMO DATA)</h2>
            <p className="text-xs text-[#9AA1AC] mt-0.5">
              화면 구성 확인을 위한 예시 기록입니다. 실제 누적 거리 및 평균 페이스에는 절대 합산되지 않습니다.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowDemoPreview((prev) => !prev)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#181B21] border border-[#2A2F3A] text-xs font-semibold text-[#D3D8E0] hover:border-[#B8FF2C] transition-colors min-h-[44px] whitespace-nowrap shrink-0"
          >
            {showDemoPreview ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            <span>{showDemoPreview ? 'DEMO DATA 숨기기' : 'DEMO DATA 보기'}</span>
          </button>
        </div>

        {showDemoPreview && (
          <div className="divide-y divide-[#1D2129] border-t border-[#1D2129]">
            {DEMO_RUN_RECORDS.map((demo) => (
              <div
                key={demo.id}
                className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 opacity-85"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs text-[#9AA1AC]">
                    <span className="font-semibold text-sky-300">{demo.label}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDateTime(demo.startedAtIso)}</span>
                  </div>
                  <p className="text-sm text-[#A1A8B3]">{demo.notes}</p>
                </div>

                <div className="flex items-center gap-6 font-mono-metric text-sm text-[#A1A8B3]">
                  <span>{formatDistanceKm(demo.distanceMeters)} km</span>
                  <span>{formatDuration(demo.elapsedSeconds)}</span>
                  <span>{formatPace(demo.avgPaceSecPerKm)} /km</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
