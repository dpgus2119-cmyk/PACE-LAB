import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const PORT = Number(process.env.PORT) || 3000;
const GEMINI_MODEL = 'gemini-4-hydrogen';

function getConfiguredGeminiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return key;
}

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = getConfiguredGeminiKey();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface ChatMessageInput {
  role: 'user' | 'assistant';
  text: string;
}

interface RunnerContextInput {
  targetDistanceKm?: number;
  targetPaceSecPerKm?: number;
  paceToleranceSec?: number;
  realRunsCount?: number;
  totalRealDistanceKm?: number;
  avgRealPaceSecPerKm?: number | null;
  recentRunsSummary?: string;
}

function formatPaceServer(secPerKm: number | null | undefined): string {
  if (typeof secPerKm !== 'number' || !Number.isFinite(secPerKm) || secPerKm <= 0) {
    return '기록 없음';
  }
  const mins = Math.floor(secPerKm / 60);
  const secs = Math.round(secPerKm % 60);
  return `${mins}:${secs.toString().padStart(2, '0')} /km`;
}

function sanitizeRunnerContext(raw: unknown): RunnerContextInput {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const safeNum = (v: unknown, min: number, max: number): number | undefined => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
    if (v < min || v > max) return undefined;
    return v;
  };
  return {
    targetDistanceKm: safeNum(obj.targetDistanceKm, 0.5, 200),
    targetPaceSecPerKm: safeNum(obj.targetPaceSecPerKm, 150, 900),
    paceToleranceSec: safeNum(obj.paceToleranceSec, 5, 120),
    realRunsCount: safeNum(obj.realRunsCount, 0, 10000),
    totalRealDistanceKm: safeNum(obj.totalRealDistanceKm, 0, 100000),
    avgRealPaceSecPerKm:
      obj.avgRealPaceSecPerKm === null ? null : safeNum(obj.avgRealPaceSecPerKm, 120, 3600) ?? null,
    recentRunsSummary:
      typeof obj.recentRunsSummary === 'string' ? obj.recentRunsSummary.slice(0, 1500) : '',
  };
}

interface MappedApiError {
  status: number;
  message: string;
  code: string;
}

function sanitizeErrorDetail(raw: string): string {
  return raw
    .replace(/AIza[0-9A-Za-z_\-]{10,}/g, '[REDACTED_KEY]')
    .replace(/key=[0-9A-Za-z_\-]+/gi, 'key=[REDACTED]')
    .slice(0, 220);
}

function isTransientUnavailable(err: unknown): boolean {
  const errObj = err as { status?: number; message?: string } | null;
  const status = typeof errObj?.status === 'number' ? errObj.status : null;
  const msg = err instanceof Error ? err.message : String(err);
  return status === 503 || msg.includes('"code":503') || msg.includes('UNAVAILABLE');
}

async function callGeminiWithRetry<T>(fn: () => Promise<T>): Promise<T> {
  const delays = [600, 1400];
  let lastError: unknown;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < delays.length && isTransientUnavailable(err)) {
        await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

function mapGeminiError(err: unknown): MappedApiError {
  const errObj = err as { status?: number; code?: string | number; message?: string; name?: string } | null;
  const numericStatus = typeof errObj?.status === 'number' ? errObj.status : null;
  const rawMessage = err instanceof Error ? err.message : String(err);
  const safeDetail = sanitizeErrorDetail(rawMessage);

  console.error('[PACE LAB Gemini Error]', {
    name: errObj?.name,
    status: numericStatus,
    message: safeDetail,
  });

  if (
    numericStatus === 401 ||
    numericStatus === 403 ||
    rawMessage.includes('PERMISSION_DENIED') ||
    rawMessage.includes('API_KEY_INVALID') ||
    rawMessage.includes('ACCESS_TOKEN_SCOPE_INSUFFICIENT')
  ) {
    return {
      status: 403,
      message: 'Gemini API 인증 오류입니다. Settings > Secrets 패널에서 GEMINI_API_KEY를 확인해 주세요.',
      code: 'GEMINI_AUTH_ERROR',
    };
  }

  if (
    numericStatus === 429 ||
    rawMessage.includes('RESOURCE_EXHAUSTED') ||
    rawMessage.includes('"code":429') ||
    rawMessage.toLowerCase().includes('quota')
  ) {
    return {
      status: 429,
      message: 'Gemini API 호출 한도(Quota)를 초과했습니다. 잠시 후 다시 시도하거나 API 요금제·할당량을 확인해 주세요.',
      code: 'GEMINI_QUOTA_EXCEEDED',
    };
  }

  if (numericStatus === 503 || rawMessage.includes('"code":503') || rawMessage.includes('UNAVAILABLE')) {
    return {
      status: 503,
      message: '현재 Gemini 모델 서버의 일시적 요청량 급증으로 응답이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.',
      code: 'GEMINI_TEMPORARILY_UNAVAILABLE',
    };
  }

  if (numericStatus === 404 || rawMessage.includes('NOT_FOUND')) {
    return {
      status: 502,
      message: `요청한 Gemini 모델(${GEMINI_MODEL})을 찾을 수 없거나 현재 사용할 수 없습니다.`,
      code: 'GEMINI_MODEL_NOT_FOUND',
    };
  }

  if (numericStatus === 400 || rawMessage.includes('INVALID_ARGUMENT')) {
    return {
      status: 400,
      message: 'Gemini API 요청 형식이 올바르지 않습니다.',
      code: 'GEMINI_BAD_REQUEST',
    };
  }

  return {
    status: 502,
    message: 'Gemini 서버 연결 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.',
    code: 'GEMINI_UPSTREAM_ERROR',
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  // 모든 /api/* 응답이 JSON Content-Type을 갖도록 보장
  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    next();
  });

  app.get('/api/coach/status', (_req: Request, res: Response) => {
    const available = getConfiguredGeminiKey() !== null;
    res.json({
      available,
      model: available ? GEMINI_MODEL : null,
    });
  });

  // 1. AI Personalized Coach (대화형 코칭)
  app.post('/api/coach/chat', async (req: Request, res: Response) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        available: false,
        code: 'AI_UNAVAILABLE',
        error: '서버에 GEMINI_API_KEY가 설정되지 않아 AI 코치를 사용할 수 없습니다.',
      });
      return;
    }

    const body = req.body as { messages?: unknown; runnerContext?: unknown };
    if (!Array.isArray(body?.messages) || body.messages.length === 0 || body.messages.length > 20) {
      res.status(400).json({ error: '올바르지 않은 메시지 요청입니다.', code: 'BAD_REQUEST' });
      return;
    }

    const sanitizedMessages: ChatMessageInput[] = [];
    for (const item of body.messages) {
      if (
        !item ||
        typeof item !== 'object' ||
        ((item as ChatMessageInput).role !== 'user' && (item as ChatMessageInput).role !== 'assistant') ||
        typeof (item as ChatMessageInput).text !== 'string'
      ) {
        res.status(400).json({ error: '잘못된 메시지 형식입니다.', code: 'BAD_REQUEST' });
        return;
      }
      const trimmed = (item as ChatMessageInput).text.trim();
      if (!trimmed || trimmed.length > 2000) {
        res.status(400).json({ error: '메시지는 1자 이상 2000자 이하여야 합니다.', code: 'BAD_REQUEST' });
        return;
      }
      sanitizedMessages.push({
        role: (item as ChatMessageInput).role,
        text: trimmed,
      });
    }

    const ctx = sanitizeRunnerContext(body.runnerContext);
    const contextBlock = [
      `목표 거리: ${ctx.targetDistanceKm ?? '미설정'} km`,
      `목표 페이스: ${formatPaceServer(ctx.targetPaceSecPerKm)}`,
      `페이스 허용 오차: ±${ctx.paceToleranceSec ?? 15}초/km`,
      `검증된 저장 러닝 수: ${ctx.realRunsCount ?? 0}회`,
      `총 누적 거리: ${typeof ctx.totalRealDistanceKm === 'number' ? ctx.totalRealDistanceKm.toFixed(2) : '0.00'} km`,
      `전체 평균 페이스: ${formatPaceServer(ctx.avgRealPaceSecPerKm)}`,
      ctx.recentRunsSummary ? `최근 저장된 러닝 기록:\n${ctx.recentRunsSummary}` : '최근 저장된 러닝 기록: 아직 없음.',
    ].join('\n');

    const systemInstruction = [
      '당신은 PACE LAB의 AI 러닝 코치입니다. 항상 자연스럽고 명확한 한국어로 답변하세요.',
      '지구력 스포츠 과학과 훈련 생리학에 기반해 간결하고 실용적인 조언을 제공하세요.',
      '중요한 정직성 원칙: 아래 제공된 실제 러너 데이터에 포함된 수치만 인용하세요.',
      '저장된 러닝 기록이 0건인 경우, 아직 기록이 없음을 명확히 밝히고 목표 거리/페이스에 맞는 일반적인 훈련 가이드를 제공하며 절대 과거 기록을 지어내지 마세요.',
      '통증이나 부상이 언급되면 무리한 훈련 대신 전문의 상담을 권장하세요.',
      '',
      '확인된 러너 데이터:',
      contextBlock,
    ].join('\n');

    const contents = sanitizedMessages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.text }],
    }));

    try {
      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        }),
      );

      const replyText = response.text?.trim();
      if (!replyText) {
        res.status(502).json({
          error: 'Gemini 모델이 빈 응답을 반환했습니다. 다시 시도해 주세요.',
          code: 'GEMINI_EMPTY_RESPONSE',
        });
        return;
      }

      res.json({
        reply: replyText,
        model: GEMINI_MODEL,
      });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  // 개별 기록 사후 피드백
  app.post('/api/coach/run-feedback', async (req: Request, res: Response) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        available: false,
        code: 'AI_UNAVAILABLE',
        error: '서버에 GEMINI_API_KEY가 설정되지 않았습니다.',
      });
      return;
    }

    const body = req.body as {
      distanceMeters?: unknown;
      elapsedSeconds?: unknown;
      avgPaceSecPerKm?: unknown;
      targetDistanceKm?: unknown;
      targetPaceSecPerKm?: unknown;
      source?: unknown;
    };

    const distanceMeters = typeof body?.distanceMeters === 'number' && Number.isFinite(body.distanceMeters) ? body.distanceMeters : 0;
    const elapsedSeconds = typeof body?.elapsedSeconds === 'number' && Number.isFinite(body.elapsedSeconds) ? body.elapsedSeconds : 0;
    const avgPaceSecPerKm = typeof body?.avgPaceSecPerKm === 'number' && Number.isFinite(body.avgPaceSecPerKm) ? body.avgPaceSecPerKm : 0;

    if (distanceMeters <= 0 || elapsedSeconds <= 0 || avgPaceSecPerKm <= 0) {
      res.status(400).json({ error: '피드백 생성을 위해 유효한 러닝 측정값이 필요합니다.', code: 'BAD_REQUEST' });
      return;
    }

    const targetDist = typeof body?.targetDistanceKm === 'number' && Number.isFinite(body.targetDistanceKm) ? body.targetDistanceKm : null;
    const targetPace = typeof body?.targetPaceSecPerKm === 'number' && Number.isFinite(body.targetPaceSecPerKm) ? body.targetPaceSecPerKm : null;
    const sourceLabel = body?.source === 'manual' ? '사용자 직접 입력 기록' : 'GPS 측정 러닝 기록';

    const prompt = [
      `다음 완료된 러닝 기록(${sourceLabel})을 3~4문장의 한국어로 간결하게 분석해 주세요:`,
      `- 거리: ${(distanceMeters / 1000).toFixed(2)} km`,
      `- 시간: ${Math.floor(elapsedSeconds / 60)}분 ${Math.round(elapsedSeconds % 60)}초`,
      `- 평균 페이스: ${formatPaceServer(avgPaceSecPerKm)}`,
      targetDist ? `- 목표 거리: ${targetDist.toFixed(1)} km` : '',
      targetPace ? `- 목표 페이스: ${formatPaceServer(targetPace)}` : '',
      '제공된 수치만을 근거로 한 가지 핵심 관찰과 다음 세션을 위한 구체적 조언 한 가지를 제시하세요.',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: prompt,
          config: {
            systemInstruction:
              '당신은 PACE LAB AI 코치입니다. 제공된 실제 측정 수치만을 바탕으로 간결하고 정확한 한국어 러닝 피드백을 작성하세요. 제공되지 않은 구간 페이스나 수치를 지어내지 마세요.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        }),
      );
      const feedback = response.text?.trim();
      if (!feedback) {
        res.status(502).json({ error: 'Gemini 피드백 응답이 비어 있습니다.', code: 'GEMINI_EMPTY_RESPONSE' });
        return;
      }
      res.json({ feedback, model: GEMINI_MODEL });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  // 2. AI Running Lab: 누적 기록 분석, 약점 패턴 및 개선 방향
  app.post('/api/coach/lab-analysis', async (req: Request, res: Response) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        available: false,
        code: 'AI_UNAVAILABLE',
        error: '서버에 GEMINI_API_KEY가 설정되지 않았습니다.',
      });
      return;
    }

    const body = req.body as {
      runs?: unknown;
      targetDistanceKm?: unknown;
      targetPaceSecPerKm?: unknown;
      dataOrigin?: unknown;
    };

    if (!Array.isArray(body?.runs) || body.runs.length === 0 || body.runs.length > 50) {
      res.status(400).json({ error: '분석할 러닝 기록이 1건 이상 필요합니다.', code: 'BAD_REQUEST' });
      return;
    }

    const sanitizedRuns: { date: string; distanceKm: number; durationSec: number; paceSec: number; source: string }[] = [];
    for (const r of body.runs) {
      if (!r || typeof r !== 'object') continue;
      const item = r as Record<string, unknown>;
      const distKm = typeof item.distanceKm === 'number' && Number.isFinite(item.distanceKm) ? item.distanceKm : 0;
      const durSec = typeof item.durationSec === 'number' && Number.isFinite(item.durationSec) ? item.durationSec : 0;
      const paceSec = typeof item.paceSec === 'number' && Number.isFinite(item.paceSec) ? item.paceSec : 0;
      if (distKm <= 0 || durSec <= 0 || paceSec <= 0) continue;
      sanitizedRuns.push({
        date: typeof item.date === 'string' ? item.date.slice(0, 30) : '날짜 미상',
        distanceKm: Number(distKm.toFixed(2)),
        durationSec: Math.round(durSec),
        paceSec: Math.round(paceSec),
        source: typeof item.source === 'string' ? item.source.slice(0, 20) : 'unknown',
      });
    }

    if (sanitizedRuns.length === 0) {
      res.status(400).json({ error: '유효한 수치의 러닝 기록이 없습니다.', code: 'BAD_REQUEST' });
      return;
    }

    const targetDistKm =
      typeof body?.targetDistanceKm === 'number' && Number.isFinite(body.targetDistanceKm)
        ? body.targetDistanceKm
        : 5;
    const targetPaceSec =
      typeof body?.targetPaceSecPerKm === 'number' && Number.isFinite(body.targetPaceSecPerKm)
        ? body.targetPaceSecPerKm
        : 330;
    const originLabel = body?.dataOrigin === 'demo' ? '시연용 DEMO DATA' : '실제 사용자 저장 기록';

    const runsText = sanitizedRuns
      .map(
        (r, i) =>
          `${i + 1}. ${r.date} | ${r.distanceKm} km | ${Math.floor(r.durationSec / 60)}분 ${r.durationSec % 60}초 | ${formatPaceServer(r.paceSec)} | 출처:${r.source}`,
      )
      .join('\n');

    const prompt = [
      `데이터 성격: ${originLabel}`,
      `목표 거리: ${targetDistKm} km, 목표 페이스: ${formatPaceServer(targetPaceSec)}`,
      '누적 러닝 기록:',
      runsText,
      '',
      '위 데이터만을 근거로 한국어 분석 JSON을 생성하세요. 제공되지 않은 심박수·케이던스·고도 데이터는 절대 지어내지 마세요.',
    ].join('\n');

    try {
      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: prompt,
          config: {
            systemInstruction:
              '당신은 PACE LAB 스포츠 데이터 분석가입니다. 제공된 거리, 시간, 페이스, 빈도 데이터만 근거로 강점, 약점 패턴, 개선 방향, 추천 드릴을 한국어로 도출하세요.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summary: {
                  type: Type.STRING,
                  description: '누적 러닝 기록 전반에 대한 2문장 이내 한국어 요약',
                },
                strengths: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: '데이터에서 확인되는 강점 패턴 2~3개',
                },
                weaknesses: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: '데이터에서 확인되는 약점 또는 리스크 패턴 2~3개',
                },
                improvements: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: '실행 가능한 구체적 개선 방향 2~3개',
                },
                recommendedDrill: {
                  type: Type.STRING,
                  description: '다음 훈련에 바로 적용할 1가지 핵심 드릴 또는 세션',
                },
              },
              required: ['summary', 'strengths', 'weaknesses', 'improvements', 'recommendedDrill'],
            },
          },
        }),
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
      res.json({
        analysis: parsed,
        model: GEMINI_MODEL,
      });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  // 3. AI Race Preparation Planner: 대회 날짜/거리/목표 기록 기반 훈련 계획 생성
  app.post('/api/coach/race-plan', async (req: Request, res: Response) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        available: false,
        code: 'AI_UNAVAILABLE',
        error: '서버에 GEMINI_API_KEY가 설정되지 않았습니다.',
      });
      return;
    }

    const body = req.body as {
      raceName?: unknown;
      raceDate?: unknown;
      raceDistanceKm?: unknown;
      goalTimeMinutes?: unknown;
      weeklySessions?: unknown;
      currentAvgPaceSecPerKm?: unknown;
      realRunsCount?: unknown;
    };

    const raceName =
      typeof body?.raceName === 'string' && body.raceName.trim()
        ? body.raceName.trim().slice(0, 80)
        : '목표 러닝 대회';
    const raceDateStr = typeof body?.raceDate === 'string' ? body.raceDate.slice(0, 20) : '';
    const raceDateMs = Date.parse(raceDateStr);
    if (!raceDateStr || Number.isNaN(raceDateMs)) {
      res.status(400).json({ error: '올바른 대회 날짜를 입력해 주세요.', code: 'BAD_REQUEST' });
      return;
    }

    const nowMs = Date.now();
    const daysLeft = Math.max(7, Math.ceil((raceDateMs - nowMs) / (1000 * 60 * 60 * 24)));
    const weeksLeft = Math.max(1, Math.min(32, Math.round(daysLeft / 7)));

    const raceDistanceKm =
      typeof body?.raceDistanceKm === 'number' && Number.isFinite(body.raceDistanceKm)
        ? Math.max(1, Math.min(100, body.raceDistanceKm))
        : 10;
    const goalTimeMinutes =
      typeof body?.goalTimeMinutes === 'number' && Number.isFinite(body.goalTimeMinutes)
        ? Math.max(3, Math.min(600, body.goalTimeMinutes))
        : 55;
    const weeklySessions =
      typeof body?.weeklySessions === 'number' && Number.isFinite(body.weeklySessions)
        ? Math.max(2, Math.min(7, Math.round(body.weeklySessions)))
        : 4;

    const targetPaceSecPerKm = (goalTimeMinutes * 60) / raceDistanceKm;
    const realRunsCount =
      typeof body?.realRunsCount === 'number' && Number.isFinite(body.realRunsCount) ? body.realRunsCount : 0;
    const currentAvgPace =
      typeof body?.currentAvgPaceSecPerKm === 'number' && Number.isFinite(body.currentAvgPaceSecPerKm)
        ? formatPaceServer(body.currentAvgPaceSecPerKm)
        : '실제 기록 없음 (목표 기록 중심으로 편성)';

    const prompt = [
      `대회명: ${raceName}`,
      `대회 날짜: ${raceDateStr} (약 ${weeksLeft}주, ${daysLeft}일 남음)`,
      `대회 거리: ${raceDistanceKm} km`,
      `목표 완주 시간: ${goalTimeMinutes}분 (목표 레이스 페이스: ${formatPaceServer(targetPaceSecPerKm)})`,
      `주당 훈련 횟수: 주 ${weeklySessions}회`,
      `현재 사용자 실제 기록 상태: 누적 ${realRunsCount}회, 평균 페이스 ${currentAvgPace}`,
      '',
      `위 조건에 맞춘 현실적이고 부상 위험이 낮은 ${weeksLeft}주 대회 대비 훈련 계획을 한국어 JSON으로 작성하세요.`,
    ].join('\n');

    try {
      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: prompt,
          config: {
            systemInstruction:
              '당신은 마라톤·로드 레이스 전문 코치입니다. 대회까지 남은 기간, 목표 거리, 목표 기록, 주간 훈련 일수에 맞춰 주기화(기초-빌드-피크-테이퍼링) 훈련 계획을 한국어로 설계하세요.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                planTitle: { type: Type.STRING, description: '훈련 계획 제목' },
                totalWeeks: { type: Type.INTEGER, description: '총 훈련 주차' },
                targetPaceFormatted: { type: Type.STRING, description: '목표 레이스 페이스 (예: 5:30 /km)' },
                overview: { type: Type.STRING, description: '전략 핵심 요약 2문장' },
                phases: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      phaseName: { type: Type.STRING },
                      weeksRange: { type: Type.STRING },
                      focus: { type: Type.STRING },
                      weeklyVolumeKm: { type: Type.STRING },
                      keyWorkout: { type: Type.STRING },
                    },
                    required: ['phaseName', 'weeksRange', 'focus', 'weeklyVolumeKm', 'keyWorkout'],
                  },
                },
                sampleWeek: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      dayLabel: { type: Type.STRING },
                      sessionType: { type: Type.STRING },
                      detail: { type: Type.STRING },
                      paceGuidance: { type: Type.STRING },
                    },
                    required: ['dayLabel', 'sessionType', 'detail', 'paceGuidance'],
                  },
                },
                taperAdvice: { type: Type.STRING, description: '대회 직전 주 컨디션 조절 조언' },
              },
              required: ['planTitle', 'totalWeeks', 'targetPaceFormatted', 'overview', 'phases', 'sampleWeek', 'taperAdvice'],
            },
          },
        }),
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
      res.json({
        plan: parsed,
        targetPaceSecPerKm: Math.round(targetPaceSecPerKm),
        raceDistanceKm,
        model: GEMINI_MODEL,
      });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  // 알 수 없는 /api/* 경로가 HTML SPA 폴백으로 빠지지 않도록 JSON 404 보장
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({
      error: '요청한 API 엔드포인트를 찾을 수 없습니다.',
      code: 'API_NOT_FOUND',
    });
  });

  // /api/* 전용 JSON 오류 미들웨어
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[PACE LAB API Error]', err instanceof Error ? err.message : String(err));
    if (!res.headersSent) {
      res.status(500).json({
        error: '서버 API 처리 중 내부 오류가 발생했습니다.',
        code: 'INTERNAL_SERVER_ERROR',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use('/PACE-LAB', express.static(distPath));
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PACE LAB server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PACE LAB server:', err);
  process.exit(1);
});
