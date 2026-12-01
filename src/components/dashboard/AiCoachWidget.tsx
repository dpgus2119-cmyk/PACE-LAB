import React, { useState } from 'react';
import { Sparkles, Send, ArrowUpRight, AlertTriangle, RefreshCw } from 'lucide-react';
import { ChatMessage, NavTab, RunRecord, RunnerProfile } from '../../types';
import { formatDistanceKm, formatDuration, formatPace } from '../../utils/format';
import { computeAveragePace } from '../../utils/gps';
import { apiPostJson, describeApiError } from '../../utils/api';

interface AiCoachWidgetProps {
  profile: RunnerProfile;
  runs: RunRecord[];
  aiAvailable: boolean | null;
  aiStatusError?: string | null;
  onNavigate: (tab: NavTab) => void;
}

interface CoachErrorState {
  code: string;
  categoryLabel: string;
  message: string;
  retryMessages: ChatMessage[];
}

const DASHBOARD_QUICK_QUESTIONS = [
  '오늘 목표 페이스로 달릴 때 호흡과 페이스 배분 팁은?',
  '내 최근 러닝 기록을 기준으로 다음 훈련 강도를 추천해 주세요.',
];

export const AiCoachWidget: React.FC<AiCoachWidgetProps> = ({
  profile,
  runs,
  aiAvailable,
  aiStatusError,
  onNavigate,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [errorState, setErrorState] = useState<CoachErrorState | null>(null);

  const totalDistMeters = runs.reduce((s, r) => s + r.distanceMeters, 0);
  const totalElapsedSec = runs.reduce((s, r) => s + r.elapsedSeconds, 0);
  const avgRealPace = computeAveragePace(totalDistMeters, totalElapsedSec);

  const executeChatRequest = async (conversationMessages: ChatMessage[]) => {
    setErrorState(null);
    setSending(true);
    try {
      const recentSummary = runs
        .slice(0, 5)
        .map(
          (r) =>
            `${r.startedAtIso.slice(0, 10)} (${r.source === 'gps' ? 'GPS' : '직접입력'}): ${formatDistanceKm(r.distanceMeters)}km · ${formatDuration(r.elapsedSeconds)} (${formatPace(r.avgPaceSecPerKm)}/km)`,
        )
        .join('\n');

      const apiHistory = conversationMessages
        .filter((m) => m.sourceType === 'user' || m.sourceType === 'gemini')
        .slice(-10)
        .map((m) => ({ role: m.role, text: m.text }));

      const data = await apiPostJson<{ reply?: string; model?: string }>('/api/coach/chat', {
        messages: apiHistory,
        runnerContext: {
          targetDistanceKm: profile.targetDistanceKm,
          targetPaceSecPerKm: profile.targetPaceSecPerKm,
          paceToleranceSec: profile.paceToleranceSec,
          realRunsCount: runs.length,
          totalRealDistanceKm: Number((totalDistMeters / 1000).toFixed(2)),
          avgRealPaceSecPerKm: avgRealPace,
          recentRunsSummary: recentSummary,
        },
      });

      const replyText = data.reply?.trim();
      if (!replyText) {
        setErrorState({
          code: 'GEMINI_EMPTY_RESPONSE',
          categoryLabel: 'Gemini 응답 오류',
          message: 'AI 코치로부터 유효한 응답 본문을 받지 못했습니다. 다시 시도해 주세요.',
          retryMessages: conversationMessages,
        });
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `da-${Date.now()}`,
          role: 'assistant',
          text: replyText,
          timestamp: Date.now(),
          sourceType: 'gemini',
        },
      ]);
    } catch (err) {
      const classified = describeApiError(err, 'AI 코치 응답을 불러오지 못했습니다.');
      if (classified.code === 'AI_UNAVAILABLE') {
        setMessages((prev) => [
          ...prev,
          {
            id: `dp-${Date.now()}`,
            role: 'assistant',
            text: '프리뷰 모드: 서버에 GEMINI_API_KEY가 설정되지 않아 가짜 응답을 생성하지 않습니다.',
            timestamp: Date.now(),
            sourceType: 'preview',
          },
        ]);
        return;
      }

      setErrorState({
        code: classified.code,
        categoryLabel: classified.categoryLabel,
        message: classified.message,
        retryMessages: conversationMessages,
      });
    } finally {
      setSending(false);
    }
  };

  const handleSend = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || sending) return;
    setErrorState(null);

    const userMsg: ChatMessage = {
      id: `du-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: Date.now(),
      sourceType: 'user',
    };
    const nextList = [...messages, userMsg];
    setMessages(nextList);
    setInput('');

    if (aiAvailable === false && !aiStatusError) {
      setMessages((prev) => [
        ...prev,
        {
          id: `dp-${Date.now()}`,
          role: 'assistant',
          text: '프리뷰 모드: 서버에 Gemini API 키가 설정되지 않아 AI 응답을 생성하지 않았습니다.',
          timestamp: Date.now(),
          sourceType: 'preview',
        },
      ]);
      return;
    }

    await executeChatRequest(nextList);
  };

  return (
    <section className="bg-[#111317] border border-[#242830] rounded-2xl p-6 flex flex-col justify-between gap-5">
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs text-[#9AA1AC] mb-1">
              <Sparkles className="w-3.5 h-3.5 text-[#B8FF2C]" />
              <span className="font-semibold text-[#B8FF2C]">
                {aiAvailable === false
                  ? aiStatusError
                    ? '백엔드 AI API 미연결'
                    : '프리뷰 모드 · AI 미연결'
                  : '실제 Gemini AI 코칭'}
              </span>
              <span aria-hidden="true">·</span>
              <span>실제 기록 {runs.length}건 기반</span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F6F8]">
              AI Personalized Coach
            </h2>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('coach')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#181B21] border border-[#2A2F3A] text-xs font-semibold text-[#D3D8E0] hover:border-[#B8FF2C] transition-colors min-h-[40px] whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <span>전체 화면 대화</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <p className="text-xs text-[#9AA1AC] leading-relaxed">
          목표 거리 <strong className="text-[#F4F6F8] font-mono-metric">{profile.targetDistanceKm} km</strong> · 목표
          페이스 <strong className="text-[#B8FF2C] font-mono-metric">{formatPace(profile.targetPaceSecPerKm)} /km</strong>
          와 실제 저장된 러닝 데이터를 바탕으로 대화형 조언을 제공합니다.
        </p>

        {aiAvailable === false && (
          <div className="bg-amber-950/30 border border-amber-500/40 rounded-xl p-3 flex items-start gap-2.5 text-xs text-amber-100">
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <span>
              {aiStatusError || '서버 Gemini API가 비활성화되어 프리뷰 모드로 동작합니다.'}
            </span>
          </div>
        )}

        <div className="bg-[#090A0C] border border-[#1D2129] rounded-xl p-4 space-y-3 min-h-[190px] max-h-[280px] overflow-y-auto">
          {messages.length === 0 ? (
            <div className="space-y-2.5">
              <p className="text-xs text-[#8C93A0]">빠른 질문으로 바로 코칭을 받아보세요:</p>
              <div className="flex flex-col gap-2">
                {DASHBOARD_QUICK_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void handleSend(q)}
                    className="text-left px-3.5 py-2.5 rounded-lg bg-[#111317] border border-[#242830] text-xs text-[#D3D8E0] hover:border-[#B8FF2C] transition-colors min-h-[40px]"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => (
              <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'} gap-1`}>
                <span className="text-[10px] text-[#8C93A0]">
                  {m.sourceType === 'user'
                    ? '나'
                    : m.sourceType === 'preview'
                      ? '프리뷰 안내'
                      : 'Gemini AI 조언'}
                </span>
                <div
                  className={`max-w-[90%] rounded-xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'bg-[#B8FF2C] text-[#090A0C] font-medium'
                      : m.sourceType === 'preview'
                        ? 'bg-amber-950/30 border border-amber-500/40 text-amber-100'
                        : 'bg-[#181B21] border border-[#242830] text-[#E2E6EC]'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            ))
          )}
          {sending && <p className="text-xs text-[#9AA1AC] font-mono-metric">Gemini AI 응답 생성 중...</p>}
        </div>

        {errorState && (
          <div className="bg-rose-950/30 border border-rose-500/40 rounded-xl p-3 flex items-start justify-between gap-3 text-xs text-rose-100">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-semibold text-rose-200">
                  {errorState.categoryLabel}{' '}
                  <span className="font-mono-metric text-[11px] text-rose-300/80">({errorState.code})</span>
                </p>
                <p className="leading-relaxed">{errorState.message}</p>
              </div>
            </div>
            <button
              type="button"
              disabled={sending}
              onClick={() => void executeChatRequest(errorState.retryMessages)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#181B21] border border-[#2E3440] text-[11px] font-semibold text-[#F4F6F8] hover:border-[#B8FF2C] disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={`w-3 h-3 ${sending ? 'animate-spin' : ''}`} />
              <span>재시도</span>
            </button>
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSend(input);
        }}
        className="flex items-center gap-2.5"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          maxLength={1000}
          placeholder="대시보드에서 AI 코치에게 질문하기..."
          className="flex-1 rounded-xl bg-[#090A0C] border border-[#242830] px-3.5 py-2.5 text-sm text-[#F4F6F8] placeholder:text-[#636B78] focus:outline-none focus:border-[#B8FF2C] min-h-[44px]"
        />
        <button
          type="submit"
          disabled={!input.trim() || sending}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#B8FF2C] text-[#090A0C] text-xs font-bold hover:bg-[#c8ff57] disabled:opacity-40 transition-colors min-h-[44px] whitespace-nowrap shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          <span>질문</span>
        </button>
      </form>
    </section>
  );
};
