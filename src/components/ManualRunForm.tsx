import React, { useEffect, useId, useState } from 'react';
import { User } from 'firebase/auth';
import { AlertCircle, CheckCircle2, PlusCircle, Save, X } from 'lucide-react';
import { RunRecord } from '../types';
import {
  addRunRecord,
  formatFirebaseErrorMessage,
  updateManualRunRecord,
} from '../firebase';
import {
  formatPace,
  formatSpeedKmh,
  secondsToHMS,
  toLocalDatetimeInputValue,
} from '../utils/format';
import {
  previewManualPace,
  RUN_TYPE_OPTIONS,
  validateManualRunDraft,
} from '../utils/manualRun';

interface ManualRunFormProps {
  mode?: 'create' | 'edit';
  user: User | null;
  isFirebaseReady: boolean;
  initialRun?: RunRecord;
  onSignIn: () => Promise<void>;
  onSaved?: (savedId: string) => void;
  onCancel?: () => void;
}

export const ManualRunForm: React.FC<ManualRunFormProps> = ({
  mode = 'create',
  user,
  isFirebaseReady,
  initialRun,
  onSignIn,
  onSaved,
  onCancel,
}) => {
  const formUid = useId();
  const initialHms = initialRun ? secondsToHMS(initialRun.elapsedSeconds) : { hours: 0, mins: 27, secs: 30 };

  const [startedAtLocal, setStartedAtLocal] = useState<string>(() =>
    toLocalDatetimeInputValue(initialRun?.startedAtIso),
  );
  const [distanceKm, setDistanceKm] = useState<string>(() =>
    initialRun ? (initialRun.distanceMeters / 1000).toFixed(2) : '5.00',
  );
  const [hours, setHours] = useState<string>(() => String(initialHms.hours));
  const [mins, setMins] = useState<string>(() => String(initialHms.mins));
  const [secs, setSecs] = useState<string>(() => String(initialHms.secs));
  const [runType, setRunType] = useState<string>(() => initialRun?.runType ?? '자유 러닝');
  const [notes, setNotes] = useState<string>(() => initialRun?.notes ?? '');

  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (mode === 'edit' && initialRun) {
      const hms = secondsToHMS(initialRun.elapsedSeconds);
      setStartedAtLocal(toLocalDatetimeInputValue(initialRun.startedAtIso));
      setDistanceKm((initialRun.distanceMeters / 1000).toFixed(2));
      setHours(String(hms.hours));
      setMins(String(hms.mins));
      setSecs(String(hms.secs));
      setRunType(initialRun.runType ?? '');
      setNotes(initialRun.notes ?? '');
      setStatus('idle');
      setMessage(null);
    }
  }, [mode, initialRun]);

  const pacePreview = previewManualPace(distanceKm, hours, mins, secs);
  const speedPreview =
    pacePreview.validPaceSec !== null
      ? formatSpeedKmh(pacePreview.distanceMeters, pacePreview.elapsedSeconds)
      : '0.0';

  const hasCustomRunType =
    runType !== '' && !RUN_TYPE_OPTIONS.some((option) => option.value === runType);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);

    if (!isFirebaseReady) {
      setStatus('error');
      setMessage(
        'Firebase가 연결되어 있지 않아 기록을 Cloud Firestore에 저장할 수 없습니다. 환경 설정을 확인해 주세요.',
      );
      return;
    }

    if (!user) {
      setStatus('error');
      setMessage(
        '로그인되어 있지 않습니다. 사용자별 Cloud Firestore 보관을 위해 먼저 Google 계정으로 로그인해 주세요.',
      );
      return;
    }

    const validated = validateManualRunDraft({
      startedAtLocal,
      distanceKm,
      hours,
      mins,
      secs,
      runType,
      notes,
    });

    if (!validated.ok) {
      setStatus('error');
      setMessage(validated.error);
      return;
    }

    setStatus('saving');
    try {
      if (mode === 'edit' && initialRun) {
        await updateManualRunRecord(user.uid, initialRun.id, validated.value);
        setStatus('saved');
        setMessage('수정된 러닝 기록이 Cloud Firestore에 반영되었습니다.');
        onSaved?.(initialRun.id);
      } else {
        const docId = await addRunRecord(user, {
          source: 'manual',
          runType: validated.value.runType,
          startedAtIso: validated.value.startedAtIso,
          distanceMeters: validated.value.distanceMeters,
          elapsedSeconds: validated.value.elapsedSeconds,
          avgPaceSecPerKm: validated.value.avgPaceSecPerKm,
          notes: validated.value.notes,
          validGpsPointsCount: 0,
          coachingAlertsCount: 0,
          aiSummary: '',
        });
        setStatus('saved');
        setMessage('Cloud Firestore에 USER-ENTERED DATA로 저장되었습니다.');
        setNotes('');
        onSaved?.(docId);
      }
    } catch (err) {
      setStatus('error');
      setMessage(
        formatFirebaseErrorMessage(
          err,
          mode === 'edit'
            ? 'Cloud Firestore 기록 수정에 실패했습니다.'
            : 'Cloud Firestore 기록 저장에 실패했습니다.',
        ),
      );
    }
  };

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="bg-[#111317] border border-[#242830] rounded-2xl p-6 space-y-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F6F8]">
            {mode === 'edit' ? '수동 러닝 기록 수정' : '러닝 기록 직접 입력'}
          </h2>
          <p className="text-xs text-[#9AA1AC] mt-1">
            사용자가 직접 입력한 기록은 GPS 측정 기록과 구분되어{' '}
            <strong className="text-amber-300">USER-ENTERED DATA</strong>로 본인 계정에 저장됩니다.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-mono-metric text-amber-300">USER-ENTERED DATA</span>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="입력 폼 닫기"
              className="p-2 rounded-lg bg-[#181B21] border border-[#2A2F3A] text-[#9AA1AC] hover:text-[#F4F6F8] min-h-[36px] min-w-[36px] flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {!isFirebaseReady && (
        <div className="bg-amber-950/30 border border-amber-500/40 rounded-xl p-3.5 text-xs text-amber-200">
          현재 환경에서 Cloud Firestore 연결 설정이 확인되지 않아 기록을 저장할 수 없습니다.
        </div>
      )}

      {isFirebaseReady && !user && (
        <div className="bg-[#181B21] border border-amber-500/40 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-amber-200">
            저장 시 사용자 UID 기준으로 기록을 안전하게 분리하기 위해 로그인 또는 회원가입이 필요합니다.
          </p>
          <button
            type="button"
            onClick={() => void onSignIn()}
            className="px-4 py-2 rounded-xl bg-[#B8FF2C] text-[#090A0C] text-xs font-bold hover:bg-[#c8ff57] transition-colors min-h-[38px] whitespace-nowrap shrink-0"
          >
            로그인 / 회원가입
          </button>
        </div>
      )}

      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor={`${formUid}-date`} className="block text-xs font-medium text-[#A1A8B3] mb-1.5">
              러닝 날짜 및 시간
            </label>
            <input
              id={`${formUid}-date`}
              type="datetime-local"
              value={startedAtLocal}
              onChange={(e) => setStartedAtLocal(e.target.value)}
              className="w-full rounded-xl bg-[#090A0C] border border-[#242830] px-4 py-2.5 text-sm text-[#F4F6F8] focus:outline-none focus:border-[#B8FF2C]"
            />
          </div>

          <div>
            <label htmlFor={`${formUid}-type`} className="block text-xs font-medium text-[#A1A8B3] mb-1.5">
              러닝 유형 (선택 사항)
            </label>
            <select
              id={`${formUid}-type`}
              value={runType}
              onChange={(e) => setRunType(e.target.value)}
              className="w-full rounded-xl bg-[#090A0C] border border-[#242830] px-4 py-2.5 text-sm text-[#F4F6F8] focus:outline-none focus:border-[#B8FF2C]"
            >
              {RUN_TYPE_OPTIONS.map((opt) => (
                <option key={opt.label} value={opt.value}>
                  {opt.label}
                </option>
              ))}
              {hasCustomRunType && <option value={runType}>{runType}</option>}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
          <div className="sm:col-span-5">
            <label htmlFor={`${formUid}-dist`} className="block text-xs font-medium text-[#A1A8B3] mb-1.5">
              러닝 거리 (km)
            </label>
            <input
              id={`${formUid}-dist`}
              type="number"
              inputMode="decimal"
              step="0.01"
              value={distanceKm}
              onChange={(e) => setDistanceKm(e.target.value)}
              placeholder="예: 5.00"
              className="w-full font-mono-metric rounded-xl bg-[#090A0C] border border-[#242830] px-4 py-2.5 text-sm text-[#F4F6F8] focus:outline-none focus:border-[#B8FF2C]"
            />
          </div>

          <div className="sm:col-span-7">
            <span className="block text-xs font-medium text-[#A1A8B3] mb-1.5">
              러닝 시간 (시간 : 분 : 초)
            </span>
            <div className="grid grid-cols-3 gap-2">
              <div className="relative">
                <input
                  aria-label="러닝 시간 시"
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max="24"
                  value={hours}
                  onChange={(e) => setHours(e.target.value)}
                  className="w-full font-mono-metric rounded-xl bg-[#090A0C] border border-[#242830] px-3 py-2.5 pr-8 text-sm text-[#F4F6F8] focus:outline-none focus:border-[#B8FF2C]"
                  placeholder="0"
                />
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-[#6E7684] pointer-events-none">
                  시간
                </span>
              </div>
              <div className="relative">
                <input
                  aria-label="러닝 시간 분"
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max="59"
                  value={mins}
                  onChange={(e) => setMins(e.target.value)}
                  className="w-full font-mono-metric rounded-xl bg-[#090A0C] border border-[#242830] px-3 py-2.5 pr-7 text-sm text-[#F4F6F8] focus:outline-none focus:border-[#B8FF2C]"
                  placeholder="0"
                />
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-[#6E7684] pointer-events-none">
                  분
                </span>
              </div>
              <div className="relative">
                <input
                  aria-label="러닝 시간 초"
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max="59"
                  value={secs}
                  onChange={(e) => setSecs(e.target.value)}
                  className="w-full font-mono-metric rounded-xl bg-[#090A0C] border border-[#242830] px-3 py-2.5 pr-7 text-sm text-[#F4F6F8] focus:outline-none focus:border-[#B8FF2C]"
                  placeholder="0"
                />
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-[#6E7684] pointer-events-none">
                  초
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-[#090A0C] border border-[#242830] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <span className="text-[#9AA1AC]">자동 계산된 평균 페이스</span>
            <p className="text-[11px] text-[#6E7684] mt-0.5">입력한 거리와 시간으로 실시간 계산됩니다</p>
          </div>
          <div className="text-right font-mono-metric">
            <span className="text-base font-bold text-[#B8FF2C]">
              {formatPace(pacePreview.validPaceSec)} /km
            </span>
            <span className="block text-[11px] text-[#9AA1AC]">평균 속도 {speedPreview} km/h</span>
          </div>
        </div>

        <div>
          <label htmlFor={`${formUid}-notes`} className="block text-xs font-medium text-[#A1A8B3] mb-1.5">
            메모 (선택 사항)
          </label>
          <input
            id={`${formUid}-notes`}
            type="text"
            maxLength={280}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="예: 트레드밀 회복 러닝, 후반 페이스 업"
            className="w-full rounded-xl bg-[#090A0C] border border-[#242830] px-4 py-2.5 text-sm text-[#F4F6F8] placeholder:text-[#636B78] focus:outline-none focus:border-[#B8FF2C]"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="submit"
          disabled={status === 'saving'}
          className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#B8FF2C] text-[#090A0C] text-sm font-bold hover:bg-[#c8ff57] disabled:opacity-50 transition-colors min-h-[44px]"
        >
          {mode === 'edit' ? <Save className="w-4 h-4" /> : <PlusCircle className="w-4 h-4" />}
          <span>
            {status === 'saving'
              ? 'Firestore 저장 중...'
              : mode === 'edit'
                ? '수정 사항 저장'
                : 'USER-ENTERED DATA로 저장'}
          </span>
        </button>

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={status === 'saving'}
            className="px-4 py-3 rounded-xl bg-[#181B21] border border-[#2A2F3A] text-xs font-semibold text-[#D3D8E0] hover:border-[#3E4554] transition-colors min-h-[44px]"
          >
            취소
          </button>
        )}
      </div>

      {message && (
        <div
          role={status === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2 rounded-xl p-3 text-xs border ${
            status === 'error'
              ? 'bg-rose-950/30 border-rose-500/40 text-rose-200'
              : 'bg-[#16210B] border-[#B8FF2C]/40 text-[#B8FF2C]'
          }`}
        >
          {status === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{message}</span>
        </div>
      )}
    </form>
  );
};
