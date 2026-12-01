import React, { useEffect, useState } from 'react';
import { Send, Sparkles, AlertTriangle, Bot, RefreshCw } from 'lucide-react';
import { ChatMessage, RunRecord, RunnerProfile } from '../types';
import { formatDistanceKm, formatDuration, formatPace } from '../utils/format';
import { computeAveragePace } from '../utils/gps';
import { apiGetJson, apiPostJson, describeApiError } from '../utils/api';

interface CoachViewProps {
  profile: RunnerProfile;
  runs: RunRecord[];
}

interface CoachErrorBanner {
  code: string;
  categoryLabel: string;
  message: string;
  retryMessages: ChatMessage[];
}

const QUICK_PROMPTS = [
  '내 기록을 바탕으로 목표 거리 페이스 전략을 추천해 주세요.',
  '템포 런 전에 하기 좋은 10분 동적 워밍업을 알려주세요.',
  '초반 1km에 너무 빠르게 출발하는 습관을 어떻게 고칠까요?',
];

export const CoachView: React.FC<CoachViewProps> = ({ profile, runs }) => {
  const [aiAvailable, setAiAvailable] = useState<boolean | null>(null);
  const [aiModel, setAiModel] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [errorBanner, setErrorBanner] = useState<CoachErrorBanner | null>(null);

  useEffect(() => {
    let active = true;
    apiGetJson<{ available?: boolean; model?: string | null }>('/api/coach/status')
      .then((data) => {
        if (!active) return;
        setAiAvailable(Boolean(data.available));
        setAiModel(data.model ?? null);
        setStatusError(null);
      })
      .catch((err) => {
        if (!active) return;
        const classified = describeApiError(err, 'AI 코치 서버 상태를 확인할 수 없습니다.');
        setAiAvailable(false);
        setAiModel(null);
        setStatusError(`${classified.categoryLabel}: ${classified.message}`);
      });
    return () => {
      active = false;
    };
  }, []);

  const totalDistanceMeters = runs.reduce((sum, r) => sum + r.distanceMeters, 0);
  const totalElapsedSeconds = runs.reduce((sum, r) => sum + r.elapsedSeconds, 0);
  const avgRealPace = computeAveragePace(totalDistanceMeters, totalElapsedSeconds);

  const buildRunnerContext = () => {
    const recentSummary = runs
      .slice(0, 5)
      .map(
        (r) =>
          `${r.startedAtIso.slice(0, 10)} (${r.source === 'gps' ? 'GPS 측정' : '직접 입력'}): ${formatDistanceKm(r.distanceMeters)} km · ${formatDuration(r.elapsedSeconds)} (${formatPace(r.avgPaceSecPerKm)} /km)`,
      )
      .join('\n');

    return {
      targetDistanceKm: profile.targetDistanceKm,
      targetPaceSecPerKm: profile.targetPaceSecPerKm,
      paceToleranceSec: profile.paceToleranceSec,
      realRunsCount: runs.length,
      totalRealDistanceKm: Number((totalDistanceMeters / 1000).toFixed(2)),
      avgRealPaceSecPerKm: avgRealPace,
      recentRunsSummary: recentSummary,
    };
  };

  const executeChatRequest = async (conversationMessages: ChatMessage[]) => {
    setErrorBanner(null);
    setSending(true);
    try {
      const apiHistory = conversationMessages
        .filter((m) => m.sourceType === 'user' || m.sourceType === 'gemini')
        .slice(-16)
        .map((m) => ({
          role: m.role,
          text: m.text,
        }));

      const data = await apiPostJson<{ reply?: string; model?: string }>('/api/coach/chat', {
        messages: apiHistory,
        runnerContext: buildRunnerContext(),
      });

      const replyText = data.reply?.trim();
      if (!replyText) {
        setErrorBanner({
          code: 'GEMINI_EMPTY_RESPONSE',
          categoryLabel: 'Gemini 응답 오류',
          message: 'Gemini 모델이 빈 응답을 반환했습니다. 다시 시도해 주세요.',
          retryMessages: conversationMessages,
        });
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: replyText,
          timestamp: Date.now(),
          sourceType: 'gemini',
        },
      ]);
    } catch (err) {
      const classified = describeApiError(err, 'AI 코치 서버와 통신하는 중 오류가 발생했습니다.');
      if (classified.code === 'AI_UNAVAILABLE') {
        setAiAvailable(false);
        setMessages((prev) => [
          ...prev,
          {
            id: `p-${Date.now()}`,
            role: 'assistant',
            text: '프리뷰 모드: 서버에 GEMINI_API_KEY가 설정되어 있지 않아 가짜 응답을 생성하지 않았습니다.',
            timestamp: Date.now(),
            sourceType: 'preview',
          },
        ]);
        return;
      }

      setErrorBanner({
        code: classified.code,
        categoryLabel: classified.categoryLabel,
        message: classified.message,
        retryMessages: conversationMessages,
      });
    } finally {
      setSending(false);
    }
  };

  const sendPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || sending) return;

    setErrorBanner(null);
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: Date.now(),
      sourceType: 'user',
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInput('');

    if (aiAvailable === false && !statusError) {
      setMessages((prev) => [
        ...prev,
        {
          id: `p-${Date.now()}`,
          role: 'assistant',
          text: '프리뷰 모드: 서버에 Gemini API 키가 설정되지 않아 AI 응답을 생성하지 않았습니다.',
          timestamp: Date.now(),
          sourceType: 'preview',
        },
      ]);
      return;
    }

    await executeChatRequest(nextMessages);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendPrompt(input);
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#111317] border border-[#242830] rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#B8FF2C]" />
              <h1 className="font-display text-3xl font-bold text-[#F4F6F8]">PACE LAB AI 코치</h1>
            </div>
            <p className="text-xs text-[#9AA1AC]">
              서버 측 Gemini API를 통한 맞춤형 러닝 상담 (러닝 중 실시간 규칙 기반 음성 코칭과 구분됨)
            </p>
          </div>

          <div className="text-xs font-mono-metric text-[#A1A8B3]">
            {aiAvailable === null && '서버 AI 상태 확인 중...'}
            {aiAvailable === true && `GEMINI 연결됨 · ${aiModel}`}
            {aiAvailable === false && (statusError ? 'AI 상태 확인 실패' : '프리뷰 모드 · AI 미연결')}
          </div>
        </div>

        {statusError && (
          <div className="bg-rose-950/30 border border-rose-500/40 rounded-xl p-4 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-300 shrink-0 mt-0.5" />
            <p className="text-xs sm:text-sm text-rose-100 leading-relaxed">{statusError}</p>
          </div>
        )}

        {aiAvailable === false && !statusError && (
          <div className="bg-amber-950/30 border border-amber-500/40 rounded-xl p-4 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
            <p className="text-xs sm:text-sm text-amber-100 leading-relaxed">
              <strong>채팅 프리뷰 모드:</strong> 현재 서버에 Gemini API 연동이 설정되어 있지 않습니다. PACE LAB은
              임의로 지어낸 가짜 AI 답변을 출력하지 않습니다.
            </p>
          </div>
        )}

        <div className="pt-3 border-t border-[#1D2129] flex flex-wrap items-center gap-4 text-xs text-[#9AA1AC]">
          <span>
            설정 목표: <strong className="text-[#F4F6F8] font-mono-metric">{profile.targetDistanceKm} km</strong> ·{' '}
            <strong className="text-[#B8FF2C] font-mono-metric">{formatPace(profile.targetPaceSecPerKm)} /km</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            코칭에 반영되는 실제 기록:{' '}
            <strong className="text-[#F4F6F8] font-mono-metric">{runs.length}건</strong> (
            {formatDistanceKm(totalDistanceMeters)} km)
          </span>
        </div>
      </div>

      <div className="bg-[#111317] border border-[#242830] rounded-2xl flex flex-col min-h-[420px]">
        <div className="flex-1 p-6 space-y-4 overflow-y-auto max-h-[520px]">
          {messages.length === 0 ? (
            <div className="space-y-4 py-4">
              <div className="flex items-start gap-3">
                <Bot className="w-5 h-5 text-[#B8FF2C] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm text-[#D3D8E0]">
                    페이스 전략, 케이던스, 회복 루틴 또는 목표 {profile.targetDistanceKm} km 달성 방법에 대해 질문해
                    보세요.
                  </p>
                  <p className="text-xs text-[#8C93A0]">
                    실제 저장된 사용자 기록만 AI 코치 컨텍스트로 전달되며, 시연용 DEMO DATA는 포함되지 않습니다.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-2">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void sendPrompt(q)}
                    className="text-left px-3.5 py-2.5 rounded-xl bg-[#181B21] border border-[#2A2F3A] text-xs font-medium text-[#D3D8E0] hover:border-[#B8FF2C] transition-colors min-h-[44px]"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'} space-y-1`}
              >
                <span className="text-[11px] text-[#8C93A0]">
                  {msg.sourceType === 'user' && '나'}
                  {msg.sourceType === 'gemini' && 'GEMINI AI 맞춤 조언'}
                  {msg.sourceType === 'preview' && '프리뷰 안내 (AI 미생성)'}
                </span>
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    msg.role === 'user'
                      ? 'bg-[#B8FF2C] text-[#090A0C] font-medium'
                      : msg.sourceType === 'preview'
                        ? 'bg-amber-950/30 border border-amber-500/40 text-amber-100'
                        : 'bg-[#181B21] border border-[#242830] text-[#E2E6EC]'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            ))
          )}

          {sending && <div className="text-xs text-[#9AA1AC] font-mono-metric">Gemini 코칭 답변 생성 중...</div>}
        </div>

        {errorBanner && (
          <div className="mx-6 mb-3 px-4 py-3 rounded-xl bg-rose-950/40 border border-rose-500/40 flex items-start justify-between gap-3 text-xs text-rose-100">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-semibold text-rose-200">
                  {errorBanner.categoryLabel}{' '}
                  <span className="font-mono-metric text-[11px] text-rose-300/80">({errorBanner.code})</span>
                </p>
                <p className="leading-relaxed">{errorBanner.message}</p>
              </div>
            </div>
            <button
              type="button"
              disabled={sending}
              onClick={() => void executeChatRequest(errorBanner.retryMessages)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#181B21] border border-[#2E3440] text-xs font-semibold text-[#F4F6F8] hover:border-[#B8FF2C] disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${sending ? 'animate-spin' : ''}`} />
              <span>다시 시도</span>
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="p-4 border-t border-[#1D2129] flex items-center gap-3">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={2000}
            placeholder={
              aiAvailable === false && !statusError
                ? '프리뷰 모드 (AI 미연결) — 메시지를 입력해 상태 확인 가능'
                : 'AI 러닝 코치에게 질문해 보세요...'
            }
            className="flex-1 rounded-xl bg-[#090A0C] border border-[#242830] px-4 py-3 text-sm text-[#F4F6F8] placeholder:text-[#636B78] focus:outline-none focus:border-[#B8FF2C] min-h-[44px]"
          />
          <button
            type="submit"
            disabled={!input.trim() || sending}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#B8FF2C] text-[#090A0C] text-sm font-bold hover:bg-[#c8ff57] disabled:opacity-40 transition-colors min-h-[44px] whitespace-nowrap shrink-0"
          >
            <Send className="w-4 h-4" />
            <span>전송</span>
          </button>
        </form>
      </div>
    </div>
  );
};
