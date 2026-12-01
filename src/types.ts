export type NavTab = 'dashboard' | 'run' | 'coach' | 'history' | 'profile';

export type RunSource = 'gps' | 'manual';

export interface RunnerProfile {
  uid: string;
  displayName: string;
  email: string;
  targetDistanceKm: number;
  targetPaceSecPerKm: number;
  paceToleranceSec: number;
  voiceCooldownSec: number;
  voiceCoachingEnabled: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RunRecord {
  id: string;
  userId: string;
  source: RunSource;
  runType?: string;
  startedAtIso: string;
  distanceMeters: number;
  elapsedSeconds: number;
  avgPaceSecPerKm: number;
  notes: string;
  validGpsPointsCount: number;
  coachingAlertsCount: number;
  aiSummary: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DemoRunRecord {
  id: string;
  isDemo: true;
  label: string;
  startedAtIso: string;
  distanceMeters: number;
  elapsedSeconds: number;
  avgPaceSecPerKm: number;
  notes: string;
}

export interface GpsPoint {
  lat: number;
  lng: number;
  accuracy: number;
  timestamp: number;
  speed: number | null;
}

export type CoachingCategory = 'too_fast' | 'too_slow' | 'on_target' | 'split_milestone';

export interface VoiceAlertLog {
  id: string;
  timestamp: number;
  category: CoachingCategory;
  message: string;
  measuredPaceSecPerKm: number;
  spoken: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: number;
  sourceType: 'user' | 'gemini' | 'preview' | 'error';
  errorCode?: string;
}

export interface LabAnalysisResult {
  summary: string;
  strengths: string[];
  weaknesses: string[];
  improvements: string[];
  recommendedDrill: string;
}

export interface RacePlanPhase {
  phaseName: string;
  weeksRange: string;
  focus: string;
  weeklyVolumeKm: string;
  keyWorkout: string;
}

export interface RacePlanWeekDay {
  dayLabel: string;
  sessionType: string;
  detail: string;
  paceGuidance: string;
}

export interface RacePlanResult {
  planTitle: string;
  totalWeeks: number;
  targetPaceFormatted: string;
  overview: string;
  phases: RacePlanPhase[];
  sampleWeek: RacePlanWeekDay[];
  taperAdvice: string;
}
