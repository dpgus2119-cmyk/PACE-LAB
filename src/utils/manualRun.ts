export const RUN_TYPE_OPTIONS = [
  { value: '', label: '선택 안 함' },
  { value: '자유 러닝', label: '자유 러닝' },
  { value: '이지 런 / 회복', label: '이지 런 / 회복' },
  { value: '템포 런', label: '템포 런' },
  { value: '인터벌', label: '인터벌' },
  { value: '장거리 (LSD)', label: '장거리 (LSD)' },
  { value: '트레드밀', label: '트레드밀' },
  { value: '대회 기록', label: '대회 기록' },
] as const;

export interface ManualRunDraft {
  startedAtLocal: string;
  distanceKm: string;
  hours: string;
  mins: string;
  secs: string;
  runType: string;
  notes: string;
}

export interface ValidatedManualRun {
  startedAtIso: string;
  distanceMeters: number;
  elapsedSeconds: number;
  avgPaceSecPerKm: number;
  runType: string;
  notes: string;
}

export type ManualRunValidationResult =
  | { ok: true; value: ValidatedManualRun }
  | { ok: false; error: string };

function parseWholeNumberField(raw: string, label: string): { ok: true; value: number } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { ok: true, value: 0 };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0) {
    return { ok: false, error: `${label} 항목은 0 이상의 정수로 입력해 주세요.` };
  }
  return { ok: true, value: num };
}

export function previewManualPace(
  distanceKmRaw: string,
  hoursRaw: string,
  minsRaw: string,
  secsRaw: string,
): {
  validPaceSec: number | null;
  elapsedSeconds: number;
  distanceMeters: number;
} {
  const distKm = Number(distanceKmRaw.trim());
  const h = hoursRaw.trim() === '' ? 0 : Number(hoursRaw);
  const m = minsRaw.trim() === '' ? 0 : Number(minsRaw);
  const s = secsRaw.trim() === '' ? 0 : Number(secsRaw);

  const validParts =
    Number.isFinite(h) &&
    Number.isFinite(m) &&
    Number.isFinite(s) &&
    h >= 0 &&
    m >= 0 &&
    m <= 59 &&
    s >= 0 &&
    s <= 59;

  const elapsedSeconds = validParts ? Math.round(h * 3600 + m * 60 + s) : 0;
  const distanceMeters = Number.isFinite(distKm) && distKm > 0 ? Math.round(distKm * 1000) : 0;

  if (!Number.isFinite(distKm) || distKm <= 0 || elapsedSeconds <= 0) {
    return { validPaceSec: null, elapsedSeconds, distanceMeters };
  }

  const pace = elapsedSeconds / distKm;
  if (!Number.isFinite(pace) || pace <= 0 || pace > 3600) {
    return { validPaceSec: null, elapsedSeconds, distanceMeters };
  }
  return { validPaceSec: pace, elapsedSeconds, distanceMeters };
}

export function validateManualRunDraft(draft: ManualRunDraft): ManualRunValidationResult {
  const dateTrimmed = draft.startedAtLocal.trim();
  if (!dateTrimmed) {
    return { ok: false, error: '러닝 날짜와 시간을 입력해 주세요.' };
  }
  const parsedDate = new Date(dateTrimmed);
  if (Number.isNaN(parsedDate.getTime())) {
    return { ok: false, error: '올바른 러닝 날짜와 시간 형식이 아닙니다.' };
  }

  const distKm = Number(draft.distanceKm.trim());
  if (!Number.isFinite(distKm) || distKm < 0.05 || distKm > 300) {
    return { ok: false, error: '러닝 거리는 0.05 km 이상 300 km 이하로 입력해 주세요.' };
  }

  const hParsed = parseWholeNumberField(draft.hours, '시간');
  if (!hParsed.ok) return hParsed;
  const mParsed = parseWholeNumberField(draft.mins, '분');
  if (!mParsed.ok) return mParsed;
  const sParsed = parseWholeNumberField(draft.secs, '초');
  if (!sParsed.ok) return sParsed;

  if (hParsed.value > 24) {
    return { ok: false, error: '시간은 24시간 이하로 입력해 주세요.' };
  }
  if (mParsed.value > 59) {
    return { ok: false, error: '분은 0 ~ 59 사이로 입력해 주세요.' };
  }
  if (sParsed.value > 59) {
    return { ok: false, error: '초는 0 ~ 59 사이로 입력해 주세요.' };
  }

  const elapsedSeconds = hParsed.value * 3600 + mParsed.value * 60 + sParsed.value;
  if (elapsedSeconds < 1 || elapsedSeconds > 86400) {
    return { ok: false, error: '총 러닝 시간은 1초 이상 24시간(86,400초) 이하로 입력해 주세요.' };
  }

  const distanceMeters = Number((distKm * 1000).toFixed(1));
  const avgPaceSecPerKm = Number((elapsedSeconds / distKm).toFixed(1));

  if (!Number.isFinite(avgPaceSecPerKm) || avgPaceSecPerKm < 1) {
    return { ok: false, error: '거리에 비해 시간이 너무 짧아 유효한 평균 페이스를 계산할 수 없습니다.' };
  }
  if (avgPaceSecPerKm > 3600) {
    return { ok: false, error: '계산된 평균 페이스가 60:00 /km를 초과합니다. 거리와 시간을 다시 확인해 주세요.' };
  }

  const runType = draft.runType.trim().slice(0, 40);
  const notes = draft.notes.trim().slice(0, 280);

  return {
    ok: true,
    value: {
      startedAtIso: parsedDate.toISOString(),
      distanceMeters,
      elapsedSeconds,
      avgPaceSecPerKm,
      runType,
      notes,
    },
  };
}
