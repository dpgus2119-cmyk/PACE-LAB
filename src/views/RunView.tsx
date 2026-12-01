import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Play,
  Pause,
  Square,
  Volume2,
  VolumeX,
  AlertCircle,
  CheckCircle2,
  Navigation,
  RotateCcw,
} from 'lucide-react';
import { GpsPoint, RunnerProfile, VoiceAlertLog } from '../types';
import { formatDistanceKm, formatDuration, formatPace } from '../utils/format';
import { computeAveragePace, evaluateGpsPosition } from '../utils/gps';
import {
  evaluateRuleBasedCoaching,
  isSpeechSynthesisSupported,
  speakCoachingCue,
} from '../utils/voiceCoach';
import { addRunRecord, formatFirebaseErrorMessage } from '../firebase';

interface RunViewProps {
  user: User | null;
  isFirebaseReady: boolean;
  profile: RunnerProfile;
  onUpdateVoiceEnabled: (enabled: boolean) => void;
  onRunSaved: () => void;
  onSignIn: () => Promise<void>;
}

type RunPhase = 'idle' | 'requesting' | 'running' | 'paused' | 'finished' | 'error';

export const RunView: React.FC<RunViewProps> = ({
  user,
  isFirebaseReady,
  profile,
  onUpdateVoiceEnabled,
  onRunSaved,
  onSignIn,
}) => {
  const [phase, setPhase] = useState<RunPhase>('idle');
  const [distanceMeters, setDistanceMeters] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [currentPaceSecPerKm, setCurrentPaceSecPerKm] = useState<number | null>(null);
  const [lastAccuracyMeters, setLastAccuracyMeters] = useState<number | null>(null);
  const [validPointsCount, setValidPointsCount] = useState(0);
  const [filteredPointsCount, setFilteredPointsCount] = useState(0);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [voiceLogs, setVoiceLogs] = useState<VoiceAlertLog[]>([]);
  const [notes, setNotes] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [startedAtIso, setStartedAtIso] = useState<string | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const timerIdRef = useRef<number | null>(null);
  const activeStartMsRef = useRef<number | null>(null);
  const accumulatedMsRef = useRef<number>(0);

  const lastAcceptedPointRef = useRef<GpsPoint | null>(null);
  const recentWindowRef = useRef<GpsPoint[]>([]);
  const distanceRef = useRef<number>(0);
  const elapsedRef = useRef<number>(0);
  const currentPaceRef = useRef<number | null>(null);

  const lastAnnouncementMsRef = useRef<number>(0);
  const lastCategoryRef = useRef<VoiceAlertLog['category'] | null>(null);
  const lastKmSplitRef = useRef<number>(0);
  const phaseRef = useRef<RunPhase>('idle');

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const stopGpsWatch = () => {
    if (watchIdRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  };

  const stopTimer = () => {
    if (timerIdRef.current !== null) {
      window.clearInterval(timerIdRef.current);
      timerIdRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopGpsWatch();
      stopTimer();
    };
  }, []);

  const startTimer = () => {
    stopTimer();
    activeStartMsRef.current = Date.now();
    timerIdRef.current = window.setInterval(() => {
      if (activeStartMsRef.current === null) return;
      const totalMs = accumulatedMsRef.current + (Date.now() - activeStartMsRef.current);
      const secs = totalMs / 1000;
      elapsedRef.current = secs;
      setElapsedSeconds(secs);

      const decision = evaluateRuleBasedCoaching({
        enabled: profile.voiceCoachingEnabled,
        currentPaceSecPerKm: currentPaceRef.current,
        distanceMeters: distanceRef.current,
        elapsedSeconds: secs,
        targetPaceSecPerKm: profile.targetPaceSecPerKm,
        paceToleranceSec: profile.paceToleranceSec,
        cooldownSec: profile.voiceCooldownSec,
        lastAnnouncementMs: lastAnnouncementMsRef.current,
        lastCategory: lastCategoryRef.current,
        lastAnnouncedKmSplit: lastKmSplitRef.current,
        nowMs: Date.now(),
      });

      if (decision) {
        const speechRes = speakCoachingCue(decision.message);
        lastAnnouncementMsRef.current = Date.now();
        lastCategoryRef.current = decision.category;
        if (typeof decision.splitKm === 'number') {
          lastKmSplitRef.current = decision.splitKm;
        }
        setVoiceLogs((prev) => [
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            timestamp: Date.now(),
            category: decision.category,
            message: decision.message,
            measuredPaceSecPerKm: decision.measuredPaceSecPerKm,
            spoken: speechRes.spoken,
          },
          ...prev,
        ]);
      }
    }, 500);
  };

  const attachGeolocationWatch = () => {
    if (!('geolocation' in navigator)) {
      setGpsError('이 브라우저 또는 기기는 Geolocation 위치 API를 지원하지 않습니다.');
      setPhase('error');
      return;
    }

    stopGpsWatch();
    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        if (phaseRef.current === 'paused') return;

        if (phaseRef.current === 'requesting') {
          setPhase('running');
          setStartedAtIso((prev) => prev ?? new Date().toISOString());
          startTimer();
        }

        const accuracyVal = Number.isFinite(position.coords.accuracy)
          ? Math.round(position.coords.accuracy)
          : null;
        setLastAccuracyMeters(accuracyVal);

        const evalRes = evaluateGpsPosition(
          position,
          lastAcceptedPointRef.current,
          recentWindowRef.current,
        );

        if (evalRes.accepted) {
          lastAcceptedPointRef.current = evalRes.point;
          recentWindowRef.current = [...recentWindowRef.current, evalRes.point].slice(-8);
          distanceRef.current += evalRes.deltaMeters;
          setDistanceMeters(distanceRef.current);
          setValidPointsCount((c) => c + 1);
          currentPaceRef.current = evalRes.currentPaceSecPerKm;
          setCurrentPaceSecPerKm(evalRes.currentPaceSecPerKm);
        } else {
          if (evalRes.reason !== 'stationary_jitter') {
            setFilteredPointsCount((c) => c + 1);
          }
          currentPaceRef.current = evalRes.currentPaceSecPerKm;
          setCurrentPaceSecPerKm(evalRes.currentPaceSecPerKm);
        }
      },
      (err) => {
        stopGpsWatch();
        stopTimer();
        let message = 'GPS 위치 정보를 가져올 수 없습니다.';
        if (err.code === err.PERMISSION_DENIED) {
          message =
            '위치 권한이 거부되었습니다. PACE LAB은 거리나 페이스를 임의로 생성하지 않습니다. 브라우저 설정에서 위치 권한을 허용한 뒤 다시 시도해 주세요.';
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          message =
            '현재 기기에서 GPS 위치를 수신할 수 없습니다. 실외 개방된 공간으로 이동한 뒤 다시 시도해 주세요.';
        } else if (err.code === err.TIMEOUT) {
          message = 'GPS 신호 수신 대기 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.';
        }
        setGpsError(message);
        setPhase('error');
      },
      {
        enableHighAccuracy: true,
        maximumAge: 3000,
        timeout: 15000,
      },
    );
  };

  const handleStartRunning = () => {
    setGpsError(null);
    setSaveState('idle');
    setSaveError(null);
    setDistanceMeters(0);
    setElapsedSeconds(0);
    setCurrentPaceSecPerKm(null);
    setLastAccuracyMeters(null);
    setValidPointsCount(0);
    setFilteredPointsCount(0);
    setVoiceLogs([]);
    setNotes('');
    setStartedAtIso(null);

    distanceRef.current = 0;
    elapsedRef.current = 0;
    currentPaceRef.current = null;
    accumulatedMsRef.current = 0;
    activeStartMsRef.current = null;
    lastAcceptedPointRef.current = null;
    recentWindowRef.current = [];
    lastAnnouncementMsRef.current = 0;
    lastCategoryRef.current = null;
    lastKmSplitRef.current = 0;

    setPhase('requesting');
    attachGeolocationWatch();
  };

  const handlePause = () => {
    if (phase !== 'running') return;
    if (activeStartMsRef.current !== null) {
      accumulatedMsRef.current += Date.now() - activeStartMsRef.current;
      activeStartMsRef.current = null;
    }
    stopTimer();
    setPhase('paused');
  };

  const handleResume = () => {
    if (phase !== 'paused') return;
    lastAcceptedPointRef.current = null;
    recentWindowRef.current = [];
    setCurrentPaceSecPerKm(null);
    currentPaceRef.current = null;
    setPhase('running');
    startTimer();
  };

  const handleFinish = () => {
    if (phase === 'running' && activeStartMsRef.current !== null) {
      accumulatedMsRef.current += Date.now() - activeStartMsRef.current;
      activeStartMsRef.current = null;
    }
    const finalSecs = accumulatedMsRef.current / 1000;
    elapsedRef.current = finalSecs;
    setElapsedSeconds(finalSecs);

    stopTimer();
    stopGpsWatch();
    setPhase('finished');
  };

  const handleReset = () => {
    stopTimer();
    stopGpsWatch();
    setPhase('idle');
    setGpsError(null);
    setSaveState('idle');
    setSaveError(null);
    setDistanceMeters(0);
    setElapsedSeconds(0);
    setCurrentPaceSecPerKm(null);
    setLastAccuracyMeters(null);
    setValidPointsCount(0);
    setFilteredPointsCount(0);
    setVoiceLogs([]);
  };

  const handleSaveRun = async () => {
    if (!isFirebaseReady || !user) return;
    const avgPace = computeAveragePace(distanceMeters, elapsedSeconds);
    if (!avgPace || distanceMeters < 20 || elapsedSeconds < 5) {
      setSaveError('유효한 러닝 기록 저장을 위해 최소 20m 이상의 실제 이동 거리와 5초 이상의 시간이 필요합니다.');
      setSaveState('error');
      return;
    }

    setSaveState('saving');
    setSaveError(null);
    try {
      await addRunRecord(user, {
        source: 'gps',
        startedAtIso: startedAtIso ?? new Date().toISOString(),
        distanceMeters,
        elapsedSeconds,
        avgPaceSecPerKm: avgPace,
        notes,
        validGpsPointsCount: validPointsCount,
        coachingAlertsCount: voiceLogs.length,
        aiSummary: '',
      });
      setSaveState('saved');
      onRunSaved();
    } catch (err) {
      setSaveState('error');
      setSaveError(formatFirebaseErrorMessage(err, 'Firestore 저장에 실패했습니다.'));
    }
  };

  const handleTestVoiceCue = () => {
    const formatted = formatPace(profile.targetPaceSecPerKm);
    const [m, s] = formatted.split(':');
    const sampleMessage = `규칙 기반 음성 코칭 테스트입니다. 현재 목표 페이스는 킬로미터당 ${Number(m)}분 ${Number(s)}초입니다.`;
    speakCoachingCue(sampleMessage);
  };

  const averagePace = computeAveragePace(distanceMeters, elapsedSeconds);
  const canSaveSession = distanceMeters >= 20 && elapsedSeconds >= 5 && averagePace !== null;

  return (
    <div className="space-y-6">
      {/* 상단 GPS 상태 및 음성 코칭 제어 바 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#111317] border border-[#242830] rounded-2xl p-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-[#9AA1AC]">
            <Navigation className="w-3.5 h-3.5 text-[#B8FF2C]" />
            <span>
              {phase === 'idle' && 'GPS 대기 중 · 러닝 시작 버튼을 누를 때만 위치 권한을 요청합니다'}
              {phase === 'requesting' && '브라우저 Geolocation에서 GPS 신호를 수신하는 중...'}
              {phase === 'running' &&
                `실시간 GPS 측정 중${lastAccuracyMeters !== null ? ` · 정확도 ±${lastAccuracyMeters}m` : ''}`}
              {phase === 'paused' && '일시정지됨 · 타이머와 거리 측정이 정지되었습니다'}
              {phase === 'finished' && '러닝 종료 · GPS 추적이 중지되었습니다'}
              {phase === 'error' && 'GPS 사용 불가 · 추적 중단됨'}
            </span>
          </div>
          <p className="text-xs text-[#8C93A0]">
            목표 {profile.targetDistanceKm.toFixed(1)} km · 목표 페이스 {formatPace(profile.targetPaceSecPerKm)} /km ·
            허용 오차 ±{profile.paceToleranceSec}초 · 쿨다운 {profile.voiceCooldownSec}초
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onUpdateVoiceEnabled(!profile.voiceCoachingEnabled)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors min-h-[44px] whitespace-nowrap shrink-0 ${
              profile.voiceCoachingEnabled
                ? 'bg-[#181B21] border-[#B8FF2C]/50 text-[#B8FF2C]'
                : 'bg-[#181B21] border-[#2A2F3A] text-[#9AA1AC]'
            }`}
          >
            {profile.voiceCoachingEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            <span>{profile.voiceCoachingEnabled ? '음성 코칭 켜짐' : '음성 음소거'}</span>
          </button>

          <button
            type="button"
            onClick={handleTestVoiceCue}
            disabled={!isSpeechSynthesisSupported()}
            className="px-3.5 py-2 rounded-xl bg-[#181B21] border border-[#2A2F3A] text-xs font-semibold text-[#D3D8E0] hover:border-[#B8FF2C] disabled:opacity-40 transition-colors min-h-[44px] whitespace-nowrap shrink-0"
          >
            음성 테스트
          </button>
        </div>
      </div>

      {/* GPS 오류 상태 */}
      {phase === 'error' && gpsError && (
        <div className="bg-rose-950/30 border border-rose-500/40 rounded-2xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-6 h-6 text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1.5">
              <h2 className="font-display text-2xl font-bold text-rose-200">GPS 신호를 사용할 수 없습니다</h2>
              <p className="text-sm text-rose-100/90 leading-relaxed">{gpsError}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleStartRunning}
              className="px-5 py-2.5 rounded-xl bg-[#B8FF2C] text-[#090A0C] text-sm font-bold hover:bg-[#c8ff57] transition-colors min-h-[44px]"
            >
              위치 권한 다시 요청
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="px-4 py-2.5 rounded-xl bg-[#181B21] border border-[#2A2F3A] text-sm font-semibold text-[#D3D8E0] min-h-[44px]"
            >
              초기화
            </button>
          </div>
        </div>
      )}

      {/* 대형 실시간 러닝 계기판 */}
      <div className="bg-[#111317] border border-[#242830] rounded-2xl p-6 sm:p-8 space-y-8">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-[#8C93A0]">이동 거리</p>
            <p className="font-mono-metric text-4xl sm:text-5xl font-bold text-[#B8FF2C] tracking-tight">
              {formatDistanceKm(distanceMeters)}
              <span className="text-base font-normal text-[#9AA1AC] ml-1.5">km</span>
            </p>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-[#8C93A0]">경과 시간</p>
            <p className="font-mono-metric text-4xl sm:text-5xl font-bold text-[#F4F6F8] tracking-tight">
              {formatDuration(elapsedSeconds)}
            </p>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-[#8C93A0]">현재 페이스</p>
            <p className="font-mono-metric text-4xl sm:text-5xl font-bold text-[#F4F6F8] tracking-tight">
              {formatPace(currentPaceSecPerKm)}
              <span className="text-sm font-normal text-[#9AA1AC] ml-1.5">/km</span>
            </p>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-[#8C93A0]">평균 페이스</p>
            <p className="font-mono-metric text-4xl sm:text-5xl font-bold text-[#F4F6F8] tracking-tight">
              {formatPace(averagePace)}
              <span className="text-sm font-normal text-[#9AA1AC] ml-1.5">/km</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-5 border-t border-[#1D2129] text-xs text-[#8C93A0]">
          <span>
            유효 GPS 좌표: <strong className="font-mono-metric text-[#D3D8E0]">{validPointsCount}개</strong>
            {' · '}
            필터링된 이상치: <strong className="font-mono-metric text-[#D3D8E0]">{filteredPointsCount}개</strong>
          </span>
          <span>
            {currentPaceSecPerKm === null && (phase === 'running' || phase === 'requesting')
              ? '현재 페이스는 15m 이상의 유효 GPS 이동이 측정되면 표시됩니다.'
              : '허용 오차 한계: 35m 이하 · 최대 속도 필터: 12 m/s'}
          </span>
        </div>

        {/* 러닝 제어 버튼 */}
        <div className="flex flex-wrap items-center gap-3 pt-2">
          {(phase === 'idle' || phase === 'error') && (
            <button
              type="button"
              onClick={handleStartRunning}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2.5 px-8 py-4 rounded-xl bg-[#B8FF2C] text-[#090A0C] font-bold text-base hover:bg-[#c8ff57] active:scale-[0.98] transition-all min-h-[52px]"
            >
              <Play className="w-5 h-5 fill-current" />
              <span>러닝 시작</span>
            </button>
          )}

          {phase === 'requesting' && (
            <button
              type="button"
              onClick={handleReset}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-6 py-4 rounded-xl bg-[#181B21] border border-[#2A2F3A] text-[#F4F6F8] font-semibold text-base min-h-[52px]"
            >
              <Square className="w-4 h-4" />
              <span>GPS 요청 취소</span>
            </button>
          )}

          {phase === 'running' && (
            <>
              <button
                type="button"
                onClick={handlePause}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2.5 px-7 py-4 rounded-xl bg-[#181B21] border border-[#2E3440] text-[#F4F6F8] font-bold text-base hover:border-[#B8FF2C] transition-colors min-h-[52px]"
              >
                <Pause className="w-5 h-5" />
                <span>일시정지</span>
              </button>
              <button
                type="button"
                onClick={handleFinish}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2.5 px-7 py-4 rounded-xl bg-rose-500 text-white font-bold text-base hover:bg-rose-400 transition-colors min-h-[52px]"
              >
                <Square className="w-4 h-4 fill-current" />
                <span>종료</span>
              </button>
            </>
          )}

          {phase === 'paused' && (
            <>
              <button
                type="button"
                onClick={handleResume}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2.5 px-7 py-4 rounded-xl bg-[#B8FF2C] text-[#090A0C] font-bold text-base hover:bg-[#c8ff57] transition-colors min-h-[52px]"
              >
                <Play className="w-5 h-5 fill-current" />
                <span>재개</span>
              </button>
              <button
                type="button"
                onClick={handleFinish}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2.5 px-7 py-4 rounded-xl bg-rose-500 text-white font-bold text-base hover:bg-rose-400 transition-colors min-h-[52px]"
              >
                <Square className="w-4 h-4 fill-current" />
                <span>종료</span>
              </button>
            </>
          )}

          {phase === 'finished' && (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#181B21] border border-[#2A2F3A] text-sm font-semibold text-[#F4F6F8] hover:border-[#B8FF2C] transition-colors min-h-[44px]"
            >
              <RotateCcw className="w-4 h-4" />
              <span>새 러닝 준비</span>
            </button>
          )}
        </div>
      </div>

      {/* 종료 후 Firestore 저장 패널 */}
      {phase === 'finished' && (
        <div className="bg-[#111317] border border-[#242830] rounded-2xl p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="font-display text-2xl font-bold text-[#F4F6F8]">완료된 러닝 저장</h2>
            <p className="text-xs text-[#9AA1AC]">
              {canSaveSession
                ? '측정된 GPS 러닝 세션을 Cloud Firestore에 저장할 수 있습니다.'
                : '유효한 러닝 기록 저장을 위해서는 최소 20m(0.02 km) 이상 이동 및 5초 이상 기록이 필요합니다.'}
            </p>
          </div>

          {canSaveSession && (
            <>
              <div>
                <label htmlFor="run-notes" className="block text-xs font-medium text-[#A1A8B3] mb-1.5">
                  러닝 메모 (선택 사항)
                </label>
                <input
                  id="run-notes"
                  type="text"
                  maxLength={280}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="오늘 러닝 컨디션이나 페이스 느낌을 기록하세요"
                  className="w-full rounded-xl bg-[#090A0C] border border-[#242830] px-4 py-2.5 text-sm text-[#F4F6F8] placeholder:text-[#636B78] focus:outline-none focus:border-[#B8FF2C]"
                />
              </div>

              {!isFirebaseReady ? (
                <p className="text-sm text-amber-300">
                  Firebase가 설정되지 않았습니다. 러닝 기록을 저장하려면 먼저 Firebase를 연결해야 합니다.
                </p>
              ) : !user ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                  <p className="text-sm text-amber-300">
                    Cloud Firestore에 저장하려면 로그인 또는 회원가입이 필요합니다. 아직 기록이 저장되지 않았습니다.
                  </p>
                  <button
                    type="button"
                    onClick={() => void onSignIn()}
                    className="px-4 py-2.5 rounded-xl bg-[#B8FF2C] text-[#090A0C] text-sm font-bold min-h-[44px] whitespace-nowrap shrink-0"
                  >
                    로그인 / 회원가입 후 저장
                  </button>
                </div>
              ) : saveState === 'saved' ? (
                <div className="flex items-center gap-2 text-sm text-[#B8FF2C]">
                  <CheckCircle2 className="w-5 h-5" />
                  <span>GPS 측정 기록으로 Cloud Firestore에 저장되었습니다.</span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={saveState === 'saving'}
                    onClick={() => void handleSaveRun()}
                    className="px-6 py-3 rounded-xl bg-[#B8FF2C] text-[#090A0C] text-sm font-bold hover:bg-[#c8ff57] disabled:opacity-50 transition-colors min-h-[44px]"
                  >
                    {saveState === 'saving' ? 'Firestore에 저장 중...' : '러닝 기록 저장하기'}
                  </button>
                  {saveState === 'error' && saveError && <p className="text-xs text-rose-400">{saveError}</p>}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* 규칙 기반 음성 코칭 로그 */}
      <div className="bg-[#111317] border border-[#242830] rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#F4F6F8]">규칙 기반 음성 코칭 로그</h2>
            <p className="text-xs text-[#9AA1AC] mt-0.5">
              측정된 현재 페이스와 목표 페이스를 비교해 SpeechSynthesis로 출력되는 결정론적 코칭입니다. (Gemini
              AI 맞춤 조언과 별도 동작)
            </p>
          </div>
          <span className="text-xs font-mono-metric text-[#B8FF2C]">규칙 기반 엔진</span>
        </div>

        {voiceLogs.length === 0 ? (
          <p className="text-sm text-[#8C93A0] pt-2 border-t border-[#1D2129]">
            아직 음성 코칭 알림이 발생하지 않았습니다. 50m 이상 이동하고 15초 이상 경과한 유효 페이스 측정 후 작동합니다.
          </p>
        ) : (
          <div className="divide-y divide-[#1D2129] border-t border-[#1D2129] max-h-64 overflow-y-auto">
            {voiceLogs.map((log) => (
              <div key={log.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-xs text-[#9AA1AC]">
                    <span className="font-semibold text-[#B8FF2C]">규칙 기반 음성</span>
                    <span aria-hidden="true">·</span>
                    <span>{new Date(log.timestamp).toLocaleTimeString('ko-KR')}</span>
                    <span aria-hidden="true">·</span>
                    <span>{log.spoken ? 'SpeechSynthesis 음성 출력됨' : '로그만 기록됨'}</span>
                  </div>
                  <p className="text-sm text-[#E2E6EC]">{log.message}</p>
                </div>
                <span className="font-mono-metric text-xs text-[#A1A8B3] shrink-0">
                  측정 {formatPace(log.measuredPaceSecPerKm)} /km
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
