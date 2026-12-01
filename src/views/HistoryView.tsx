import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  Sparkles,
  Trash2,
  Eye,
  EyeOff,
  Database,
  Lock,
  PlusCircle,
  Pencil,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Save,
  X,
} from 'lucide-react';
import { NavTab, RunRecord, RunnerProfile } from '../types';
import { DEMO_RUN_RECORDS } from '../data/demoData';
import {
  formatDateTime,
  formatDistanceKm,
  formatDuration,
  formatPace,
  formatSpeedKmh,
} from '../utils/format';
import {
  deleteRunRecord,
  formatFirebaseErrorMessage,
  updateRunAiSummary,
  updateRunMeta,
} from '../firebase';
import { apiPostJson, describeApiError } from '../utils/api';
import { ManualRunForm } from '../components/ManualRunForm';
import { RUN_TYPE_OPTIONS } from '../utils/manualRun';

interface HistoryViewProps {
  user: User | null;
  isFirebaseReady: boolean;
  profile: RunnerProfile;
  runs: RunRecord[];
  loading: boolean;
  runsError?: string | null;
  onNavigate: (tab: NavTab) => void;
  onSignIn: () => Promise<void>;
}

type HistoryFilter = 'all' | 'gps' | 'manual';

export const HistoryView: React.FC<HistoryViewProps> = ({
  user,
  isFirebaseReady,
  profile,
  runs,
  loading,
  runsError,
  onNavigate,
  onSignIn,
}) => {
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [showDemo, setShowDemo] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingRunId, setEditingRunId] = useState<string | null>(null);

  // GPS 기록의 러닝 유형/메모 수정 상태 (거리·시간·페이스는 GPS 원측정값 보존)
  const [gpsEditType, setGpsEditType] = useState('');
  const [gpsEditNotes, setGpsEditNotes] = useState('');
  const [gpsSavingId, setGpsSavingId] = useState<string | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [generatingId, setGeneratingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const filteredRuns = runs.filter((r) => (filter === 'all' ? true : r.source === filter));

  const startEditingRun = (run: RunRecord) => {
    setActionError(null);
    setActionSuccess(null);
    setConfirmDeleteId(null);
    setEditingRunId(run.id);
    if (run.source === 'gps') {
      setGpsEditType(run.runType ?? '');
      setGpsEditNotes(run.notes ?? '');
    }
  };

  const handleSaveGpsMeta = async (e: React.FormEvent, runId: string) => {
    e.preventDefault();
    if (!user) return;
    setGpsSavingId(runId);
    setActionError(null);
    setActionSuccess(null);
    try {
      await updateRunMeta(user.uid, runId, {
        runType: gpsEditType,
        notes: gpsEditNotes,
      });
      setEditingRunId(null);
      setActionSuccess('GPS 측정 기록의 러닝 유형 및 메모가 Cloud Firestore에 저장되었습니다.');
    } catch (err) {
      setActionError(formatFirebaseErrorMessage(err, 'GPS 기록 메모 수정에 실패했습니다.'));
    } finally {
      setGpsSavingId(null);
    }
  };

  const handleDelete = async (runId: string) => {
    if (!user) return;
    setDeletingId(runId);
    setActionError(null);
    setActionSuccess(null);
    try {
      await deleteRunRecord(user.uid, runId);
      setConfirmDeleteId(null);
      if (expandedId === runId) setExpandedId(null);
      if (editingRunId === runId) setEditingRunId(null);
      setActionSuccess('선택한 러닝 기록이 Cloud Firestore에서 삭제되었습니다.');
    } catch (err) {
      setActionError(formatFirebaseErrorMessage(err, '기록 삭제에 실패했습니다.'));
    } finally {
      setDeletingId(null);
    }
  };

  const handleGenerateGeminiAdvice = async (run: RunRecord) => {
    if (!user) return;
    setGeneratingId(run.id);
    setActionError(null);
    setActionSuccess(null);
    try {
      const data = await apiPostJson<{ feedback?: string }>('/api/coach/run-feedback', {
        distanceMeters: run.distanceMeters,
        elapsedSeconds: run.elapsedSeconds,
        avgPaceSecPerKm: run.avgPaceSecPerKm,
        targetDistanceKm: profile.targetDistanceKm,
        targetPaceSecPerKm: profile.targetPaceSecPerKm,
        source: run.source,
      });
      if (!data.feedback) {
        throw new Error('Gemini AI 피드백 응답이 비어 있습니다.');
      }
      await updateRunAiSummary(user.uid, run.id, data.feedback);
    } catch (err) {
      const classified = describeApiError(err, 'Gemini 분석을 생성하지 못했습니다.');
      setActionError(`[${classified.categoryLabel}] ${classified.message}`);
    } finally {
      setGeneratingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#111317] border border-[#242830] rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#F4F6F8]">러닝 기록</h1>
          <p className="text-xs text-[#9AA1AC] mt-1">
            Cloud Firestore에 로그인 계정(UID) 기준으로 안전하게 보관되는 실제 러닝 기록입니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setActionError(null);
              setActionSuccess(null);
              setShowCreateForm((prev) => !prev);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#B8FF2C] text-[#090A0C] text-xs font-bold hover:bg-[#c8ff57] transition-colors min-h-[40px] whitespace-nowrap shrink-0"
          >
            <PlusCircle className="w-4 h-4" />
            <span>{showCreateForm ? '직접 입력 닫기' : '러닝 기록 직접 입력'}</span>
          </button>

          <div className="flex items-center gap-1 p-1 bg-[#090A0C] border border-[#242830] rounded-xl">
            {(['all', 'gps', 'manual'] as HistoryFilter[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors min-h-[36px] whitespace-nowrap shrink-0 ${
                  filter === key
                    ? 'bg-[#B8FF2C] text-[#090A0C]'
                    : 'text-[#9AA1AC] hover:text-[#F4F6F8]'
                }`}
              >
                {key === 'all' && '전체 실제 기록'}
                {key === 'gps' && 'GPS 측정'}
                {key === 'manual' && '직접 입력'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {showCreateForm && (
        <ManualRunForm
          mode="create"
          user={user}
          isFirebaseReady={isFirebaseReady}
          onSignIn={onSignIn}
          onCancel={() => setShowCreateForm(false)}
          onSaved={(savedId) => {
            setShowCreateForm(false);
            setExpandedId(savedId);
            setActionError(null);
            setActionSuccess('Cloud Firestore에 새 러닝 기록(USER-ENTERED DATA)이 저장되어 목록에 반영되었습니다.');
          }}
        />
      )}

      {runsError && (
        <div className="bg-rose-950/30 border border-rose-500/40 rounded-xl p-4 text-xs sm:text-sm text-rose-200">
          {runsError}
        </div>
      )}

      {actionError && (
        <div className="bg-rose-950/30 border border-rose-500/40 rounded-xl p-4 text-xs sm:text-sm text-rose-200">
          {actionError}
        </div>
      )}

      {actionSuccess && (
        <div className="bg-[#16210B] border border-[#B8FF2C]/40 rounded-xl p-4 flex items-center gap-2 text-xs sm:text-sm text-[#B8FF2C]">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {!isFirebaseReady ? (
        <div className="bg-[#111317] border border-[#242830] rounded-2xl p-6 flex items-start gap-3">
          <Database className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[#F4F6F8]">Firebase 설정 필요</h2>
            <p className="text-sm text-[#9AA1AC]">
              현재 환경에 Cloud Firestore가 구성되어 있지 않아 기록을 불러오거나 저장할 수 없습니다.
            </p>
          </div>
        </div>
      ) : !user ? (
        <div className="bg-[#111317] border border-[#242830] rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-[#B8FF2C] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-[#F4F6F8]">Cloud Firestore 기록을 보려면 로그인하세요</h2>
              <p className="text-sm text-[#9AA1AC]">
                GPS 측정 러닝과 직접 입력한 기록은 본인 계정 UID별로 분리되어 안전하게 보관됩니다.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void onSignIn()}
            className="px-5 py-2.5 rounded-xl bg-[#B8FF2C] text-[#090A0C] text-sm font-bold hover:bg-[#c8ff57] transition-colors min-h-[44px] whitespace-nowrap shrink-0"
          >
            로그인 / 회원가입
          </button>
        </div>
      ) : loading ? (
        <div className="bg-[#111317] border border-[#242830] rounded-2xl p-6 text-sm text-[#9AA1AC]">
          Firestore에서 러닝 기록을 불러오는 중...
        </div>
      ) : filteredRuns.length === 0 ? (
        <div className="bg-[#111317] border border-[#242830] rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="text-sm text-[#A1A8B3]">
            저장된 {filter === 'all' ? '' : filter === 'gps' ? 'GPS 측정 ' : '직접 입력 '}러닝 기록이 아직 없습니다.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('run')}
              className="px-4 py-2.5 rounded-xl bg-[#B8FF2C] text-[#090A0C] text-xs font-bold min-h-[44px] whitespace-nowrap shrink-0"
            >
              GPS 러닝 시작
            </button>
            <button
              type="button"
              onClick={() => setShowCreateForm(true)}
              className="px-4 py-2.5 rounded-xl bg-[#181B21] border border-[#2A2F3A] text-xs font-semibold text-[#F4F6F8] hover:border-[#B8FF2C] min-h-[44px] whitespace-nowrap shrink-0"
            >
              기록 직접 입력하기
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredRuns.map((run) => {
            const isExpanded = expandedId === run.id;
            const isEditing = editingRunId === run.id;

            return (
              <article
                key={run.id}
                className="bg-[#111317] border border-[#242830] rounded-2xl p-5 sm:p-6 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1.5">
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
                          <span className="px-2 py-0.5 rounded bg-[#181B21] border border-[#2A2F3A] text-[#E2E6EC] font-medium">
                            {run.runType}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{formatDateTime(run.startedAtIso)}</span>
                    </div>
                    {run.notes && <p className="text-sm text-[#E2E6EC] pt-0.5">{run.notes}</p>}
                  </div>

                  <div className="flex items-center gap-6 font-mono-metric">
                    <div>
                      <p className="text-[11px] text-[#8C93A0]">거리</p>
                      <p className="text-xl font-bold text-[#F4F6F8]">{formatDistanceKm(run.distanceMeters)} km</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#8C93A0]">시간</p>
                      <p className="text-xl font-bold text-[#F4F6F8]">{formatDuration(run.elapsedSeconds)}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#8C93A0]">평균 페이스</p>
                      <p className="text-xl font-bold text-[#B8FF2C]">{formatPace(run.avgPaceSecPerKm)} /km</p>
                    </div>
                  </div>
                </div>

                {isExpanded && (
                  <div className="bg-[#090A0C] border border-[#242830] rounded-xl p-4 space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#F4F6F8]">기록 상세 정보</span>
                      <span className="font-mono-metric text-[11px] text-[#6E7684]">ID: {run.id}</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#1D2129]">
                      <div>
                        <p className="text-[#8C93A0]">기록 출처</p>
                        <p className="text-[#E2E6EC] font-medium mt-0.5">
                          {run.source === 'gps' ? 'GPS 실시간 측정' : '사용자 직접 입력'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[#8C93A0]">러닝 유형</p>
                        <p className="text-[#E2E6EC] font-medium mt-0.5">{run.runType || '지정 안 함'}</p>
                      </div>
                      <div>
                        <p className="text-[#8C93A0]">세부 거리 / 시간</p>
                        <p className="font-mono-metric text-[#E2E6EC] mt-0.5">
                          {Math.round(run.distanceMeters).toLocaleString()} m · {Math.round(run.elapsedSeconds).toLocaleString()}초
                        </p>
                      </div>
                      <div>
                        <p className="text-[#8C93A0]">평균 속도</p>
                        <p className="font-mono-metric text-[#E2E6EC] mt-0.5">
                          {formatSpeedKmh(run.distanceMeters, run.elapsedSeconds)} km/h
                        </p>
                      </div>
                    </div>
                    {run.source === 'gps' && (
                      <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-[#1D2129] text-[#9AA1AC]">
                        <span>유효 GPS 좌표: {run.validGpsPointsCount}개</span>
                        <span>규칙 기반 음성 알림: {run.coachingAlertsCount}회</span>
                      </div>
                    )}
                    <div className="pt-2 border-t border-[#1D2129]">
                      <p className="text-[#8C93A0]">메모</p>
                      <p className="text-[#D3D8E0] mt-0.5 leading-relaxed">
                        {run.notes ? run.notes : '작성된 메모가 없습니다.'}
                      </p>
                    </div>
                  </div>
                )}

                {isEditing && run.source === 'manual' && (
                  <div className="pt-2">
                    <ManualRunForm
                      mode="edit"
                      user={user}
                      isFirebaseReady={isFirebaseReady}
                      initialRun={run}
                      onSignIn={onSignIn}
                      onCancel={() => setEditingRunId(null)}
                      onSaved={() => {
                        setEditingRunId(null);
                        setExpandedId(run.id);
                        setActionError(null);
                        setActionSuccess('수정한 러닝 기록이 Cloud Firestore에 반영되었습니다.');
                      }}
                    />
                  </div>
                )}

                {isEditing && run.source === 'gps' && (
                  <form
                    onSubmit={(e) => void handleSaveGpsMeta(e, run.id)}
                    className="bg-[#090A0C] border border-[#242830] rounded-xl p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-[#F4F6F8]">GPS 기록 메모 및 유형 수정</p>
                        <p className="text-[11px] text-[#8C93A0] mt-0.5">
                          GPS로 측정된 거리·시간·평균 페이스는 데이터 무결성을 위해 변경되지 않습니다.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditingRunId(null)}
                        aria-label="수정 닫기"
                        className="p-1.5 rounded-lg bg-[#181B21] text-[#9AA1AC] hover:text-[#F4F6F8]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label htmlFor={`gps-type-${run.id}`} className="block text-[11px] text-[#9AA1AC] mb-1">
                          러닝 유형
                        </label>
                        <select
                          id={`gps-type-${run.id}`}
                          value={gpsEditType}
                          onChange={(e) => setGpsEditType(e.target.value)}
                          className="w-full rounded-xl bg-[#111317] border border-[#242830] px-3 py-2 text-xs text-[#F4F6F8] focus:outline-none focus:border-[#B8FF2C]"
                        >
                          {RUN_TYPE_OPTIONS.map((opt) => (
                            <option key={opt.label} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                          {gpsEditType !== '' &&
                            !RUN_TYPE_OPTIONS.some((opt) => opt.value === gpsEditType) && (
                              <option value={gpsEditType}>{gpsEditType}</option>
                            )}
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label htmlFor={`gps-notes-${run.id}`} className="block text-[11px] text-[#9AA1AC] mb-1">
                          메모 (최대 280자)
                        </label>
                        <input
                          id={`gps-notes-${run.id}`}
                          type="text"
                          maxLength={280}
                          value={gpsEditNotes}
                          onChange={(e) => setGpsEditNotes(e.target.value)}
                          placeholder="러닝 컨디션이나 코스 메모를 입력하세요"
                          className="w-full rounded-xl bg-[#111317] border border-[#242830] px-3 py-2 text-xs text-[#F4F6F8] focus:outline-none focus:border-[#B8FF2C]"
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={gpsSavingId === run.id}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#B8FF2C] text-[#090A0C] text-xs font-bold disabled:opacity-50 min-h-[36px]"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{gpsSavingId === run.id ? '저장 중...' : '변경 저장'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingRunId(null)}
                        className="px-3 py-2 rounded-lg bg-[#181B21] text-xs text-[#A1A8B3] min-h-[36px]"
                      >
                        취소
                      </button>
                    </div>
                  </form>
                )}

                {run.aiSummary && (
                  <div className="bg-[#181B21] border border-[#242830] rounded-xl p-4 space-y-1">
                    <p className="text-[11px] font-semibold text-[#B8FF2C]">GEMINI AI 맞춤 피드백</p>
                    <p className="text-sm text-[#D3D8E0] leading-relaxed">{run.aiSummary}</p>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#1D2129]">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={generatingId === run.id}
                      onClick={() => void handleGenerateGeminiAdvice(run)}
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#181B21] border border-[#2A2F3A] text-xs font-semibold text-[#F4F6F8] hover:border-[#B8FF2C] disabled:opacity-50 transition-colors min-h-[40px]"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[#B8FF2C]" />
                      <span>
                        {generatingId === run.id
                          ? 'Gemini 분석 생성 중...'
                          : run.aiSummary
                            ? 'Gemini 조언 다시 받기'
                            : 'Gemini 사후 분석 받기'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : run.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#181B21] border border-[#2A2F3A] text-xs font-semibold text-[#D3D8E0] hover:border-[#B8FF2C] transition-colors min-h-[40px]"
                    >
                      {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      <span>{isExpanded ? '상세 닫기' : '상세 보기'}</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => (isEditing ? setEditingRunId(null) : startEditingRun(run))}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors min-h-[40px] ${
                        isEditing
                          ? 'bg-[#B8FF2C]/15 text-[#B8FF2C] border border-[#B8FF2C]/50'
                          : 'text-[#D3D8E0] hover:text-[#B8FF2C]'
                      }`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>{isEditing ? '수정 닫기' : '수정'}</span>
                    </button>

                    {confirmDeleteId === run.id ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={deletingId === run.id}
                          onClick={() => void handleDelete(run.id)}
                          className="px-3 py-2 rounded-lg bg-rose-500 text-white text-xs font-semibold min-h-[36px]"
                        >
                          {deletingId === run.id ? '삭제 중...' : '삭제 확인'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-3 py-2 rounded-lg bg-[#181B21] text-[#A1A8B3] text-xs font-semibold min-h-[36px]"
                        >
                          취소
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(run.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs text-[#8C93A0] hover:text-rose-400 transition-colors min-h-[40px]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>삭제</span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* 분리된 DEMO DATA 섹션 */}
      <section className="bg-[#111317] border border-[#242830] rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#F4F6F8]">시연용 샘플 데이터 (DEMO DATA)</h2>
            <p className="text-xs text-[#9AA1AC] mt-0.5">
              명시적으로 DEMO DATA로 표시된 샘플 기록입니다. 실제 Firestore 기록 및 통계와 분리되어 표시됩니다.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowDemo((prev) => !prev)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#181B21] border border-[#2A2F3A] text-xs font-semibold text-[#D3D8E0] hover:border-[#B8FF2C] transition-colors min-h-[44px] whitespace-nowrap shrink-0"
          >
            {showDemo ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            <span>{showDemo ? 'DEMO DATA 숨기기' : 'DEMO DATA 보기'}</span>
          </button>
        </div>

        {showDemo && (
          <div className="divide-y divide-[#1D2129] border-t border-[#1D2129]">
            {DEMO_RUN_RECORDS.map((demo) => (
              <div
                key={demo.id}
                className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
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
