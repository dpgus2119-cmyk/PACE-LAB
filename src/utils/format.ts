export function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) {
    return '00:00';
  }
  const rounded = Math.floor(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;

  if (hours > 0) {
    return `${hours}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function formatPace(secPerKm: number | null | undefined): string {
  if (typeof secPerKm !== 'number' || !Number.isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 3600) {
    return '--:--';
  }
  const mins = Math.floor(secPerKm / 60);
  const secs = Math.round(secPerKm % 60);
  if (secs === 60) {
    return `${mins + 1}:00`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatDistanceKm(meters: number, decimals = 2): string {
  if (!Number.isFinite(meters) || meters < 0) {
    return (0).toFixed(decimals);
  }
  return (meters / 1000).toFixed(decimals);
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '날짜 정보 없음';
  }
  return (
    date.toLocaleDateString('ko-KR', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }) +
    ' · ' +
    date.toLocaleTimeString('ko-KR', {
      hour: '2-digit',
      minute: '2-digit',
    })
  );
}

export function isSameLocalDay(iso: string, refDate = new Date()): boolean {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  return (
    d.getFullYear() === refDate.getFullYear() &&
    d.getMonth() === refDate.getMonth() &&
    d.getDate() === refDate.getDate()
  );
}

export function secToMinSec(totalSec: number): { mins: number; secs: number } {
  const clamped = Math.max(150, Math.min(900, Math.round(totalSec)));
  return {
    mins: Math.floor(clamped / 60),
    secs: clamped % 60,
  };
}

export function secondsToHMS(totalSeconds: number): { hours: number; mins: number; secs: number } {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return { hours: 0, mins: 0, secs: 0 };
  }
  const rounded = Math.round(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  return { hours, mins, secs };
}

export function toLocalDatetimeInputValue(iso?: string): string {
  const parsed = iso ? new Date(iso) : new Date();
  const baseDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const offsetMs = baseDate.getTimezoneOffset() * 60000;
  return new Date(baseDate.getTime() - offsetMs).toISOString().slice(0, 16);
}

export function formatSpeedKmh(distanceMeters: number, elapsedSeconds: number): string {
  if (
    !Number.isFinite(distanceMeters) ||
    !Number.isFinite(elapsedSeconds) ||
    distanceMeters <= 0 ||
    elapsedSeconds <= 0
  ) {
    return '0.0';
  }
  const kmPerHour = distanceMeters / 1000 / (elapsedSeconds / 3600);
  return kmPerHour.toFixed(1);
}
