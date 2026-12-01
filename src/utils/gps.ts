import { GpsPoint } from '../types';

const EARTH_RADIUS_METERS = 6371000;
const MAX_ACCEPTABLE_ACCURACY_METERS = 35;
const MAX_HUMAN_SPEED_MPS = 12.0; // ~43.2 km/h sprint ceiling
const MIN_MOVEMENT_THRESHOLD_METERS = 3.0; // prevents stationary GPS jitter accumulation

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

export interface GpsEvaluationResult {
  accepted: boolean;
  reason: 'accepted' | 'invalid_coords' | 'low_accuracy' | 'duplicate_timestamp' | 'speed_spike' | 'stationary_jitter';
  point: GpsPoint;
  deltaMeters: number;
  currentPaceSecPerKm: number | null;
}

export function evaluateGpsPosition(
  position: GeolocationPosition,
  lastAccepted: GpsPoint | null,
  recentWindow: GpsPoint[],
): GpsEvaluationResult {
  const { latitude, longitude, accuracy, speed } = position.coords;
  const timestamp = position.timestamp || Date.now();

  const rawPoint: GpsPoint = {
    lat: latitude,
    lng: longitude,
    accuracy: Number.isFinite(accuracy) ? accuracy : 999,
    timestamp,
    speed: typeof speed === 'number' && Number.isFinite(speed) && speed >= 0 ? speed : null,
  };

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  ) {
    return {
      accepted: false,
      reason: 'invalid_coords',
      point: rawPoint,
      deltaMeters: 0,
      currentPaceSecPerKm: computeCurrentPace(recentWindow),
    };
  }

  if (rawPoint.accuracy > MAX_ACCEPTABLE_ACCURACY_METERS) {
    return {
      accepted: false,
      reason: 'low_accuracy',
      point: rawPoint,
      deltaMeters: 0,
      currentPaceSecPerKm: computeCurrentPace(recentWindow),
    };
  }

  if (!lastAccepted) {
    return {
      accepted: true,
      reason: 'accepted',
      point: rawPoint,
      deltaMeters: 0,
      currentPaceSecPerKm: null,
    };
  }

  const dtSeconds = (rawPoint.timestamp - lastAccepted.timestamp) / 1000;
  if (dtSeconds <= 0) {
    return {
      accepted: false,
      reason: 'duplicate_timestamp',
      point: rawPoint,
      deltaMeters: 0,
      currentPaceSecPerKm: computeCurrentPace(recentWindow),
    };
  }

  const distMeters = haversineMeters(lastAccepted.lat, lastAccepted.lng, rawPoint.lat, rawPoint.lng);
  const impliedSpeedMps = distMeters / dtSeconds;

  if (impliedSpeedMps > MAX_HUMAN_SPEED_MPS) {
    return {
      accepted: false,
      reason: 'speed_spike',
      point: rawPoint,
      deltaMeters: 0,
      currentPaceSecPerKm: computeCurrentPace(recentWindow),
    };
  }

  if (distMeters < MIN_MOVEMENT_THRESHOLD_METERS) {
    return {
      accepted: false,
      reason: 'stationary_jitter',
      point: rawPoint,
      deltaMeters: 0,
      currentPaceSecPerKm: computeCurrentPace(recentWindow),
    };
  }

  const updatedWindow = [...recentWindow, rawPoint].slice(-8);
  return {
    accepted: true,
    reason: 'accepted',
    point: rawPoint,
    deltaMeters: distMeters,
    currentPaceSecPerKm: computeCurrentPace(updatedWindow, rawPoint.speed),
  };
}

export function computeCurrentPace(windowPoints: GpsPoint[], latestSensorSpeed?: number | null): number | null {
  if (windowPoints.length >= 2) {
    let windowDist = 0;
    for (let i = 1; i < windowPoints.length; i++) {
      windowDist += haversineMeters(
        windowPoints[i - 1].lat,
        windowPoints[i - 1].lng,
        windowPoints[i].lat,
        windowPoints[i].lng,
      );
    }
    const windowTimeSec = (windowPoints[windowPoints.length - 1].timestamp - windowPoints[0].timestamp) / 1000;
    if (windowDist >= 15 && windowTimeSec >= 3) {
      const pace = windowTimeSec / (windowDist / 1000);
      if (Number.isFinite(pace) && pace >= 120 && pace <= 1800) {
        return pace;
      }
    }
  }

  if (typeof latestSensorSpeed === 'number' && latestSensorSpeed >= 0.6 && latestSensorSpeed <= MAX_HUMAN_SPEED_MPS) {
    const pace = 1000 / latestSensorSpeed;
    if (Number.isFinite(pace) && pace >= 120 && pace <= 1800) {
      return pace;
    }
  }

  return null;
}

export function computeAveragePace(distanceMeters: number, elapsedSeconds: number): number | null {
  if (!Number.isFinite(distanceMeters) || !Number.isFinite(elapsedSeconds)) {
    return null;
  }
  if (distanceMeters < 20 || elapsedSeconds < 5) {
    return null;
  }
  const pace = elapsedSeconds / (distanceMeters / 1000);
  if (!Number.isFinite(pace) || pace <= 0 || pace > 3600) {
    return null;
  }
  return pace;
}
