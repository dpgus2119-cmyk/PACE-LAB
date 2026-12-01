import React, { useMemo, useState } from 'react';
import { BarChart3, Sparkles, Eye, EyeOff, AlertTriangle } from 'lucide-react';
import { LabAnalysisResult, NavTab, RunRecord, RunnerProfile } from '../../types';
import { DEMO_RUN_RECORDS } from '../../data/demoData';
import { formatDistanceKm, formatPace } from '../../utils/format';
import { apiPostJson, describeApiError } from '../../utils/api';

interface RunningLabPanelProps {
  profile: RunnerProfile;
  runs: RunRecord[];
  aiAvailable: boolean | null;
  aiStatusError?: string | null;
  onNavigate: (tab: NavTab) => void;
}

interface ChartPoint {
  id: string;
  label: string;
  distanceKm: number;
  paceSecPerKm: number;
  durationSec: number;
  source: string;
}

export const RunningLabPanel: React.FC<RunningLabPanelProps> = ({
  profile,
  runs,
  aiAvailable,
  aiStatusError,
  onNavigate,
}) => {
  const [useDemoInLab, setUseDemoInLab] = useState(false);
  const [loadingAi, setLoadingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<LabAnalysisResult | null>(null);
  const [analyzedOrigin, setAnalyzedOrigin] = useState<'real' | 'demo' | null>(null);

  const hasRealRuns = runs.length > 0;
  const activeMode: 'real' | 'demo' | 'empty' = hasRealRuns ? 'real' : useDemoInLab ? 'demo' : 'empty';

  const chartPoints: ChartPoint[] = useMemo(() => {
    if (activeMode === 'real') {
      return [...runs]
        .slice(0, 8)
        .reverse()
        .map((r) => ({
          id: r.id,
          label: r.startedAtIso.slice(5, 10),
          distanceKm: Number((r.distanceMeters / 1000).toFixed(2)),
          paceSecPerKm: r.avgPaceSecPerKm,
          durationSec: r.elapsedSeconds,
          source: r.source === 'gps' ? 'GPS' : '직접입력',
        }));
    }
    if (activeMode === 'demo') {
      return [...DEMO_RUN_RECORDS].reverse().map((d) => ({
        id: d.id,
        label: d.startedAtIso.slice(5, 10),
        distanceKm: Number((d.distanceMeters / 1000).toFixed(2)),
        paceSecPerKm: d.avgPaceSecPerKm,
        durationSec: d.elapsedSeconds,
        source: 'DEMO DATA',
      }));
    }
    return [];
  }, [activeMode, runs]);

  const stats = useMemo(() => {
    if (chartPoints.length === 0) return null;
    const bestPace = Math.min(...chartPoints.map((p) => p.paceSecPerKm));
    const slowestPace = Math.max(...chartPoints.map((p) => p.paceSecPerKm));
    const avgDist = chartPoints.reduce((s, p) => s + p.distanceKm, 0) / chartPoints.length;
    const withinTargetCount = chartPoints.filter(
      (p) => Math.abs(p.paceSecPerKm - profile.targetPaceSecPerKm) <= profile.paceToleranceSec,
    ).length;
    const targetHitPct = Math.round((withinTargetCount / chartPoints.length) * 100);
    return { bestPace, slowestPace, avgDist, targetHitPct };
  }, [chartPoints, profile.targetPaceSecPerKm, profile.paceToleranceSec]);

  const handleRunLabAnalysis = async () => {
    if (chartPoints.length === 0 || loadingAi) return;
    setAiError(null);

    if (aiAvailable === false) {
      setAiError(
        aiStatusError ||
          '서버 Gemini API가 미연결 상태입니다. 통계 시각화는 실제 규칙 계산으로만 표시됩니다.',
      );
      return;
    }

    setLoadingAi(true);
    try {
      const origin = activeMode === 'demo' ? 'demo' : 'real';
      const data = await apiPostJson<{ analysis?: LabAnalysisResult }>('/api/coach/lab-analysis', {
        runs: chartPoints.map((p) => ({
          date: p.label,
          distanceKm: p.distanceKm,
          durationSec: p.durationSec,
          paceSec: p.paceSecPerKm,
          source: p.source,
        })),
        targetDistanceKm: profile.targetDistanceKm,
        targetPaceSecPerKm: profile.targetPaceSecPerKm,
        dataOrigin: origin,
      });
      if (!data.analysis) {
        throw new Error('Running Lab AI 분석 결과가 비어 있습니다.');
      }
      setAnalysis(data.analysis);
      setAnalyzedOrigin(origin);
    } catch (err) {
      const classified = describeApiError(err, '분석 요청 중 오류가 발생했습니다.');
      setAiError(`[${classified.categoryLabel}] ${classified.message}`);
    } finally {
      setLoadingAi(false);
    }
  };

  // SVG 차트 스케일 계산
  const maxDist = Math.max(1, ...chartPoints.map((p) => p.distanceKm));
  const paces = chartPoints.map((p) => p.paceSecPerKm);
  const minPace = paces.length ? Math.min(...paces, profile.targetPaceSecPerKm) - 15 : 240;
  const maxPace = paces.length ? Math.max(...paces, profile.targetPaceSecPerKm) + 15 : 420;
  const paceSpan = Math.max(30, maxPace - minPace);

  const svgW = 480;
  const svgH = 140;
  const padX = 28;
  const padY = 18;

  const polylinePoints = chartPoints
    .map((p, idx) => {
      const x =
        chartPoints.length === 1
          ? svgW / 2
          : padX + (idx / (chartPoints.length - 1)) * (svgW - padX * 2);
      // 페이스가 낮을수록(빠를수록) 위쪽 배치
      const norm = (p.paceSecPerKm - minPace) / paceSpan;
      const y = padY + norm * (svgH - padY * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const targetLineY =
    padY +
    Math.min(1, Math.max(0, (profile.targetPaceSecPerKm - minPace) / paceSpan)) * (svgH - padY * 2);

  return (
    <section className="bg-[#111317] border border-[#242830] rounded-2xl p-6 space-y-6">
      {/* 헤더 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#9AA1AC] mb-1">
            <BarChart3 className="w-3.5 h-3.5 text-[#B8FF2C]" />
            <span className={activeMode === 'demo' ? 'text-sky-300 font-semibold' : 'text-[#B8FF2C] font-semibold'}>
              {activeMode === 'real' && `실제 누적 기록 ${runs.length}건 분석`}
              {activeMode === 'demo' && 'DEMO DATA 기반 미리보기 (실제 기록 아님)'}
              {activeMode === 'empty' && '실제 누적 기록 0건'}
            </span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F6F8]">AI Running Lab</h2>
          <p className="text-xs text-[#9AA1AC] mt-0.5">
            누적 러닝 거리·페이스 추세 시각화 및 약점 패턴·개선 방향 분석
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {!hasRealRuns && (
            <button
              type="button"
              onClick={() => {
                setUseDemoInLab((v) => !v);
                setAnalysis(null);
                setAnalyzedOrigin(null);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#181B21] border border-[#2A2F3A] text-xs font-semibold text-sky-300 hover:border-sky-400 transition-colors min-h-[40px] whitespace-nowrap"
            >
              {useDemoInLab ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{useDemoInLab ? 'DEMO 시각화 닫기' : 'DEMO DATA로 시각화 보기'}</span>
            </button>
          )}

          {chartPoints.length > 0 && (
            <button
              type="button"
              disabled={loadingAi}
              onClick={() => void handleRunLabAnalysis()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#B8FF2C] text-[#090A0C] text-xs font-bold hover:bg-[#c8ff57] disabled:opacity-50 transition-colors min-h-[40px] whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{loadingAi ? '패턴 분석 중...' : 'AI 약점·개선 분석'}</span>
            </button>
          )}
        </div>
      </div>

      {/* 빈 상태 (실제 기록 없을 때) */}
      {activeMode === 'empty' ? (
        <div className="bg-[#090A0C] border border-[#1D2129] rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[#F4F6F8]">실제 누적 러닝 기록이 아직 없습니다.</p>
            <p className="text-xs text-[#8C93A0]">
              GPS 러닝을 완료하거나 내 프로필에서 이전 기록을 입력하면 실제 거리·페이스 그래프가 생성됩니다. 시연용
              그래프를 보려면 &ldquo;DEMO DATA로 시각화 보기&rdquo;를 누르세요.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('run')}
            className="px-4 py-2.5 rounded-xl bg-[#B8FF2C] text-[#090A0C] text-xs font-bold min-h-[44px] whitespace-nowrap shrink-0"
          >
            첫 러닝 시작
          </button>
        </div>
      ) : (
        <>
          {/* 핵심 통계 스트립 */}
          {stats && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-y border-[#1D2129] py-4">
              <div>
                <p className="text-[11px] text-[#8C93A0]">최고 페이스</p>
                <p className="font-mono-metric text-xl font-bold text-[#B8FF2C] mt-0.5">
                  {formatPace(stats.bestPace)} <span className="text-xs font-normal text-[#8C93A0]">/km</span>
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#8C93A0]">최저 페이스</p>
                <p className="font-mono-metric text-xl font-bold text-[#F4F6F8] mt-0.5">
                  {formatPace(stats.slowestPace)} <span className="text-xs font-normal text-[#8C93A0]">/km</span>
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#8C93A0]">회당 평균 거리</p>
                <p className="font-mono-metric text-xl font-bold text-[#F4F6F8] mt-0.5">
                  {stats.avgDist.toFixed(2)} <span className="text-xs font-normal text-[#8C93A0]">km</span>
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#8C93A0]">목표 페이스 적중률</p>
                <p className="font-mono-metric text-xl font-bold text-[#F4F6F8] mt-0.5">
                  {stats.targetHitPct}%
                </p>
              </div>
            </div>
          )}

          {/* 이중 시각화: 거리 막대 차트 + 페이스 추세 SVG */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* 거리 볼륨 막대 그래프 */}
            <div className="bg-[#090A0C] border border-[#1D2129] rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#D3D8E0]">세션별 이동 거리 (km)</span>
                <span className="text-[#8C93A0]">최근 {chartPoints.length}회</span>
              </div>
              <div className="h-36 flex items-end gap-2.5 pt-4">
                {chartPoints.map((pt) => {
                  const pct = Math.max(10, Math.round((pt.distanceKm / maxDist) * 100));
                  return (
                    <div key={pt.id} className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
                      <span className="font-mono-metric text-[10px] text-[#A1A8B3]">
                        {formatDistanceKm(pt.distanceKm * 1000, 1)}
                      </span>
                      <div className="w-full h-24 bg-[#14171D] rounded-md flex items-end overflow-hidden">
                        <div
                          style={{ height: `${pct}%` }}
                          className={`w-full rounded-t-md transition-all ${
                            activeMode === 'demo' ? 'bg-sky-400/80' : 'bg-[#B8FF2C]'
                          }`}
                        />
                      </div>
                      <span className="font-mono-metric text-[10px] text-[#8C93A0] truncate w-full text-center">
                        {pt.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 페이스 추세 라인 차트 */}
            <div className="bg-[#090A0C] border border-[#1D2129] rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#D3D8E0]">페이스 추세 (위쪽일수록 빠름)</span>
                <span className="font-mono-metric text-[#B8FF2C]">
                  목표 {formatPace(profile.targetPaceSecPerKm)} /km
                </span>
              </div>
              <div className="w-full overflow-hidden">
                <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-36">
                  {/* 목표 페이스 기준선 */}
                  <line
                    x1={padX}
                    y1={targetLineY}
                    x2={svgW - padX}
                    y2={targetLineY}
                    stroke="#B8FF2C"
                    strokeOpacity="0.35"
                    strokeDasharray="4 4"
                    strokeWidth="1.5"
                  />
                  {chartPoints.length >= 2 && (
                    <polyline
                      fill="none"
                      stroke={activeMode === 'demo' ? '#38BDF8' : '#B8FF2C'}
                      strokeWidth="2.5"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={polylinePoints}
                    />
                  )}
                  {chartPoints.map((pt, idx) => {
                    const x =
                      chartPoints.length === 1
                        ? svgW / 2
                        : padX + (idx / (chartPoints.length - 1)) * (svgW - padX * 2);
                    const norm = (pt.paceSecPerKm - minPace) / paceSpan;
                    const y = padY + norm * (svgH - padY * 2);
                    return (
                      <g key={pt.id}>
                        <circle
                          cx={x}
                          cy={y}
                          r="4.5"
                          fill="#090A0C"
                          stroke={activeMode === 'demo' ? '#38BDF8' : '#B8FF2C'}
                          strokeWidth="2.5"
                        />
                        <text
                          x={x}
                          y={Math.max(12, y - 9)}
                          textAnchor="middle"
                          fill="#D3D8E0"
                          fontSize="10"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {formatPace(pt.paceSecPerKm)}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>
          </div>

          {aiError && (
            <div className="bg-amber-950/30 border border-amber-500/40 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-amber-100">
              <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <span>{aiError}</span>
            </div>
          )}

          {/* AI 분석 결과 */}
          {analysis && (
            <div className="bg-[#090A0C] border border-[#242830] rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#B8FF2C]">
                  GEMINI AI 약점·패턴 분석 결과 (
                  {analyzedOrigin === 'demo' ? 'DEMO DATA 기준' : '실제 사용자 기록 기준'})
                </span>
              </div>
              <p className="text-sm text-[#E2E6EC] leading-relaxed">{analysis.summary}</p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-[#1D2129]">
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-[#B8FF2C]">강점 패턴</h3>
                  <ul className="space-y-1 text-xs text-[#D3D8E0] list-disc list-inside">
                    {analysis.strengths.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-amber-300">약점 및 보완 포인트</h3>
                  <ul className="space-y-1 text-xs text-[#D3D8E0] list-disc list-inside">
                    {analysis.weaknesses.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-sky-300">개선 방향</h3>
                  <ul className="space-y-1 text-xs text-[#D3D8E0] list-disc list-inside">
                    {analysis.improvements.map((imp, i) => (
                      <li key={i}>{imp}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="pt-3 border-t border-[#1D2129] text-xs text-[#D3D8E0]">
                <strong className="text-[#B8FF2C] mr-1.5">추천 핵심 드릴:</strong>
                <span>{analysis.recommendedDrill}</span>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
};
