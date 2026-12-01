import { CoachingCategory } from '../types';
import { formatPace } from './format';

export interface CoachingEvaluationInput {
  enabled: boolean;
  currentPaceSecPerKm: number | null;
  distanceMeters: number;
  elapsedSeconds: number;
  targetPaceSecPerKm: number;
  paceToleranceSec: number;
  cooldownSec: number;
  lastAnnouncementMs: number;
  lastCategory: CoachingCategory | null;
  lastAnnouncedKmSplit: number;
  nowMs: number;
}

export interface CoachingDecision {
  category: CoachingCategory;
  message: string;
  measuredPaceSecPerKm: number;
  splitKm?: number;
}

function formatPaceKoreanSpeech(secPerKm: number): string {
  const formatted = formatPace(secPerKm);
  const [m, s] = formatted.split(':');
  return `${Number(m)}분 ${Number(s)}초`;
}

export function evaluateRuleBasedCoaching(input: CoachingEvaluationInput): CoachingDecision | null {
  if (!input.enabled) return null;

  // 누락되었거나 유효하지 않은 측정값으로는 절대 음성 코칭을 생성하지 않음
  if (
    input.currentPaceSecPerKm === null ||
    !Number.isFinite(input.currentPaceSecPerKm) ||
    input.currentPaceSecPerKm <= 120 ||
    input.currentPaceSecPerKm > 1800 ||
    !Number.isFinite(input.distanceMeters) ||
    input.distanceMeters < 50 ||
    !Number.isFinite(input.elapsedSeconds) ||
    input.elapsedSeconds < 15
  ) {
    return null;
  }

  const currentKm = Math.floor(input.distanceMeters / 1000);
  if (currentKm >= 1 && currentKm > input.lastAnnouncedKmSplit) {
    const avgPace = input.elapsedSeconds / (input.distanceMeters / 1000);
    return {
      category: 'split_milestone',
      splitKm: currentKm,
      measuredPaceSecPerKm: input.currentPaceSecPerKm,
      message: `${currentKm}킬로미터를 통과했습니다. 현재 평균 페이스는 킬로미터당 ${formatPaceKoreanSpeech(avgPace)}입니다.`,
    };
  }

  // 반복 안내 방지를 위한 쿨다운 체크
  if (input.lastAnnouncementMs > 0 && input.nowMs - input.lastAnnouncementMs < input.cooldownSec * 1000) {
    return null;
  }

  const diff = input.currentPaceSecPerKm - input.targetPaceSecPerKm;
  const absDiff = Math.round(Math.abs(diff));

  if (diff < -input.paceToleranceSec) {
    return {
      category: 'too_fast',
      measuredPaceSecPerKm: input.currentPaceSecPerKm,
      message: `페이스 체크. 목표보다 킬로미터당 ${absDiff}초 빠릅니다. 호흡을 고르며 속도를 조금 늦추세요.`,
    };
  }

  if (diff > input.paceToleranceSec) {
    return {
      category: 'too_slow',
      measuredPaceSecPerKm: input.currentPaceSecPerKm,
      message: `페이스 체크. 목표보다 킬로미터당 ${absDiff}초 느립니다. 케이던스를 조금 올려보세요.`,
    };
  }

  // 목표 페이스 범위를 벗어났다가 복귀했을 때만 안내
  if (input.lastCategory === 'too_fast' || input.lastCategory === 'too_slow') {
    return {
      category: 'on_target',
      measuredPaceSecPerKm: input.currentPaceSecPerKm,
      message: `목표 페이스 범위로 복귀했습니다. 현재 페이스 킬로미터당 ${formatPaceKoreanSpeech(input.currentPaceSecPerKm)}.`,
    };
  }

  return null;
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function speakCoachingCue(message: string): { spoken: boolean; reason?: string } {
  if (!isSpeechSynthesisSupported()) {
    return { spoken: false, reason: '이 브라우저는 SpeechSynthesis 음성 출력을 지원하지 않습니다.' };
  }
  try {
    const synth = window.speechSynthesis;
    if (synth.speaking) {
      return { spoken: false, reason: '이전 음성 안내가 재생 중이어서 건너뛰었습니다.' };
    }
    const utterance = new SpeechSynthesisUtterance(message);
    utterance.lang = 'ko-KR';
    utterance.rate = 1.02;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;
    synth.speak(utterance);
    return { spoken: true };
  } catch {
    return { spoken: false, reason: '음성 출력을 사용할 수 없습니다.' };
  }
}
