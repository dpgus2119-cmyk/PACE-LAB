import React, { useState } from 'react';
import { Calendar, Flag, CheckCircle2, AlertTriangle } from 'lucide-react';
import { RacePlanResult, RunRecord, RunnerProfile } from '../../types';
import { formatPace } from '../../utils/format';
import { computeAveragePace } from '../../utils/gps';
import { apiPostJson, describeApiError } from '../../utils/api';

interface RacePlannerPanelProps {
  profile: RunnerProfile;
  runs: RunRecord[];
  aiAvailable: boolean | null;
  aiStatusError?: string | null;
  onApplyRaceGoalToProfile: (distanceKm: number, paceSecPerKm: number) => Promise<void>;
}

function getDefaultRaceDate(): string {
  const future = new Date(Date.now() + 56 * 24 * 60 * 60 * 1000);
  return future.toISOString().slice(0, 10);
}

export const RacePlannerPanel: React.FC<RacePlannerPanelProps> = ({
  runs,
  aiAvailable,
  aiStatusError,
  onApplyRaceGoalToProfile,
}) => {
  const [raceName, setRaceName] = useState('10K 로드 레이스');
  const [raceDate, setRaceDate] = useState(getDefaultRaceDate);
  const [raceDistanceKm, setRaceDistanceKm] = useState('10');
  const [goalHours, setGoalHours] = useState('0');
  const [goalMinutes, setGoalMinutes] = useState('52');
  const [weeklySessions, setWeeklySessions] = useState('4');

  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [plan, setPlan] = useState<RacePlanResult | null>(null);
  const [plannedPaceSec, setPlannedPaceSec] = useState<number | null>(null);
  const [plannedDistKm, setPlannedDistKm] = useState<number | null>(null);
  const [appliedSuccess, setAppliedSuccess] = useState(false);

  const distNum = Math.max(1, Math.min(100, Number(raceDistanceKm) || 10));
  const totalGoalMinutes = Math.max(3, (Number(goalHours) || 0) * 60 + (Number(goalMinutes) || 0));
  const previewPaceSec = (totalGoalMinutes * 60) / distNum;

  const totalDistMeters = runs.reduce((s, r) => s + r.distanceMeters, 0);
  const totalElapsedSec = runs.reduce((s, r) => s + r.elapsedSeconds, 0);
  const currentAvgPace = computeAveragePace(totalDistMeters, totalElapsedSec);

  const handleGeneratePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorText(null);
    setAppliedSuccess(false);

    if (aiAvailable === false) {
      setErrorText(
        aiStatusError || '서버 Gemini AI 기능이 연결되지 않아 맞춤 훈련 계획을 생성할 수 없습니다.',
      );
      return;
    }

    setLoading(true);
    try {
      const data = await apiPostJson<{
        plan?: RacePlanResult;
        targetPaceSecPerKm?: number;
        raceDistanceKm?: number;
      }>('/api/coach/race-plan', {
        raceName,
        raceDate,
        raceDistanceKm: distNum,
        goalTimeMinutes: totalGoalMinutes,
        weeklySessions: Number(weeklySessions) || 4,
        currentAvgPaceSecPerKm: currentAvgPace,
        realRunsCount: runs.length,
      });
      if (!data.plan) {
        throw new Error('훈련 계획 응답이 비어 있습니다.');
      }
      setPlan(data.plan);
      setPlannedPaceSec(data.targetPaceSecPerKm ?? Math.round(previewPaceSec));
      setPlannedDistKm(data.raceDistanceKm ?? distNum);
    } catch (err) {
      const classified = describeApiError(err, '훈련 계획 생성 중 오류가 발생했습니다.');
      setErrorText(`[${classified.categoryLabel}] ${classified.message}`);
    } finally {
      setLoading(false);
    }
  };

  const handleApplyToProfile = async () => {
    if (!plannedDistKm || !plannedPaceSec) return;
    await onApplyRaceGoalToProfile(plannedDistKm, plannedPaceSec);
    setAppliedSuccess(true);
  };

  return (
    <section className="bg-[#111317] border border-[#242830] rounded-2xl p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#9AA1AC] mb-1">
            <Flag className="w-3.5 h-3.5 text-[#B8FF2C]" />
            <span className="font-semibold text-[#B8FF2C]">
              {aiAvailable === false
                ? aiStatusError
                  ? '백엔드 AI API 미연결'
                  : '프리뷰 모드 · AI 미연결'
                : 'Gemini AI 주기화 플래너'}
            </span>
            <span aria-hidden="true">·</span>
            <span>실제 기록 {runs.length}건 참고</span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F6F8]">
            AI Race Preparation Planner
          </h2>
          <p className="text-xs text-[#9AA1AC] mt-0.5">
            대회 날짜, 거리, 목표 완주 기록에 맞춰 주차별 훈련 로드맵과 주간 세션을 생성합니다.
          </p>
        </div>

        <div className="bg-[#090A0C] border border-[#242830] rounded-xl px-4 py-2.5 text-right shrink-0">
          <p className="text-[10px] text-[#8C93A0]">목표 레이스 페이스</p>
          <p className="font-mono-metric text-lg font-bold text-[#B8FF2C]">{formatPace(previewPaceSec)} /km</p>
        </div>
      </div>

      {/* 입력 폼 */}
      <form onSubmit={handleGeneratePlan} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label htmlFor="race-name" className="block text-xs text-[#9AA1AC] mb-1.5">
              대회 이름
            </label>
            <input
              id="race-name"
              type="text"
              maxLength={80}
              value={raceName}
              onChange={(e) => setRaceName(e.target.value)}
              className="w-full rounded-xl bg-[#090A0C] border border-[#242830] px-3.5 py-2.5 text-sm text-[#F4F6F8] focus:outline-none focus:border-[#B8FF2C] min-h-[44px]"
            />
          </div>

          <div>
            <label htmlFor="race-date" className="block text-xs text-[#9AA1AC] mb-1.5">
              대회 날짜
            </label>
            <input
              id="race-date"
              type="date"
              required
              value={raceDate}
              onChange={(e) => setRaceDate(e.target.value)}
              className="w-full rounded-xl bg-[#090A0C] border border-[#242830] px-3.5 py-2.5 text-sm text-[#F4F6F8] focus:outline-none focus:border-[#B8FF2C] min-h-[44px]"
            />
          </div>

          <div>
            <label htmlFor="race-dist" className="block text-xs text-[#9AA1AC] mb-1.5">
              대회 거리 (km)
            </label>
            <select
              id="race-dist"
              value={raceDistanceKm}
              onChange={(e) => setRaceDistanceKm(e.target.value)}
              className="w-full rounded-xl bg-[#090A0C] border border-[#242830] px-3.5 py-2.5 text-sm text-[#F4F6F8] focus:outline-none focus:border-[#B8FF2C] min-h-[44px]"
            >
              <option value="5">5 km</option>
              <option value="10">10 km</option>
              <option value="21.1">하프 마라톤 (21.1 km)</option>
              <option value="42.2">풀 마라톤 (42.2 km)</option>
            </select>
          </div>

          <div>
            <span className="block text-xs text-[#9AA1AC] mb-1.5">목표 기록 (시간 : 분)</span>
            <div className="grid grid-cols-2 gap-2">
              <input
                aria-label="목표 시간"
                type="number"
                min="0"
                max="8"
                value={goalHours}
                onChange={(e) => setGoalHours(e.target.value)}
                className="w-full font-mono-metric rounded-xl bg-[#090A0C] border border-[#242830] px-3 py-2.5 text-sm text-[#F4F6F8] focus:outline-none focus:border-[#B8FF2C] min-h-[44px]"
                placeholder="시간"
              />
              <input
                aria-label="목표 분"
                type="number"
                min="0"
                max="59"
                value={goalMinutes}
                onChange={(e) => setGoalMinutes(e.target.value)}
                className="w-full font-mono-metric rounded-xl bg-[#090A0C] border border-[#242830] px-3 py-2.5 text-sm text-[#F4F6F8] focus:outline-none focus:border-[#B8FF2C] min-h-[44px]"
                placeholder="분"
              />
            </div>
          </div>

          <div>
            <label htmlFor="race-days" className="block text-xs text-[#9AA1AC] mb-1.5">
              주당 훈련 횟수
            </label>
            <select
              id="race-days"
              value={weeklySessions}
              onChange={(e) => setWeeklySessions(e.target.value)}
              className="w-full rounded-xl bg-[#090A0C] border border-[#242830] px-3.5 py-2.5 text-sm text-[#F4F6F8] focus:outline-none focus:border-[#B8FF2C] min-h-[44px]"
            >
              <option value="3">주 3회</option>
              <option value="4">주 4회</option>
              <option value="5">주 5회</option>
              <option value="6">주 6회</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[#8C93A0]">
            {currentAvgPace
              ? `실제 누적 평균 페이스(${formatPace(currentAvgPace)}/km)를 반영해 단계별 강도를 조율합니다.`
              : '실제 저장된 기록이 없어 목표 기록을 기준으로 단계별 훈련 계획을 편성합니다.'}
          </p>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#B8FF2C] text-[#090A0C] text-xs sm:text-sm font-bold hover:bg-[#c8ff57] disabled:opacity-50 transition-colors min-h-[44px] whitespace-nowrap shrink-0"
          >
            <Calendar className="w-4 h-4" />
            <span>{loading ? '훈련 계획 생성 중...' : 'AI 훈련 계획 생성'}</span>
          </button>
        </div>
      </form>

      {errorText && (
        <div className="bg-amber-950/30 border border-amber-500/40 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-amber-100">
          <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
          <span>{errorText}</span>
        </div>
      )}

      {plan && (
        <div className="bg-[#090A0C] border border-[#242830] rounded-xl p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#1D2129]">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs text-[#B8FF2C] font-semibold">
                <span>Gemini AI 생성 훈련 플랜</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-metric">{plan.totalWeeks}주 로드맵</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-metric">{plan.targetPaceFormatted}</span>
              </div>
              <h3 className="text-lg font-bold text-[#F4F6F8]">{plan.planTitle}</h3>
              <p className="text-xs sm:text-sm text-[#A1A8B3]">{plan.overview}</p>
            </div>

            <button
              type="button"
              onClick={() => void handleApplyToProfile()}
              className="px-4 py-2.5 rounded-xl bg-[#181B21] border border-[#B8FF2C]/60 text-xs font-bold text-[#B8FF2C] hover:bg-[#B8FF2C] hover:text-[#090A0C] transition-colors min-h-[44px] whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              내 프로필·음성 목표에 적용
            </button>
          </div>

          {appliedSuccess && (
            <div className="flex items-center gap-2 text-xs text-[#B8FF2C]">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>목표 거리와 목표 페이스가 내 프로필 및 실시간 음성 코칭 기준에 반영되었습니다.</span>
            </div>
          )}

          {/* 단계별 로드맵 */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {plan.phases.map((phase, i) => (
              <div key={i} className="bg-[#111317] border border-[#1D2129] rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#B8FF2C]">{phase.phaseName}</span>
                  <span className="font-mono-metric text-[#8C93A0]">{phase.weeksRange}</span>
                </div>
                <p className="text-xs text-[#E2E6EC] leading-relaxed">{phase.focus}</p>
                <p className="text-[11px] font-mono-metric text-[#9AA1AC]">주간 볼륨: {phase.weeklyVolumeKm}</p>
                <p className="text-[11px] text-[#A1A8B3] pt-1 border-t border-[#1D2129]">
                  핵심 훈련: {phase.keyWorkout}
                </p>
              </div>
            ))}
          </div>

          {/* 주간 샘플 스케줄 */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold text-[#D3D8E0]">권장 주간 훈련 예시</h4>
            <div className="divide-y divide-[#1D2129] border border-[#1D2129] rounded-xl overflow-hidden">
              {plan.sampleWeek.map((day, i) => (
                <div
                  key={i}
                  className="px-4 py-3 bg-[#111317] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <span className="font-mono-metric font-bold text-[#B8FF2C] w-14 shrink-0">
                      {day.dayLabel}
                    </span>
                    <span className="font-semibold text-[#F4F6F8]">{day.sessionType}</span>
                    <span className="text-[#A1A8B3]">{day.detail}</span>
                  </div>
                  <span className="font-mono-metric text-[#D3D8E0] shrink-0">{day.paceGuidance}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="text-xs text-[#D3D8E0] bg-[#111317] border border-[#1D2129] rounded-xl p-3.5">
            <strong className="text-[#B8FF2C] mr-1.5">테이퍼링(대회 직전 주) 가이드:</strong>
            <span>{plan.taperAdvice}</span>
          </div>
        </div>
      )}
    </section>
  );
};
