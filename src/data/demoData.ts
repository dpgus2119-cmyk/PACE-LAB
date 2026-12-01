import { DemoRunRecord } from '../types';

export const DEMO_RUN_RECORDS: DemoRunRecord[] = [
  {
    id: 'demo-run-1',
    isDemo: true,
    label: 'DEMO DATA',
    startedAtIso: '2026-11-29T07:15:00.000Z',
    distanceMeters: 5120,
    elapsedSeconds: 1612,
    avgPaceSecPerKm: 315,
    notes: '샘플 역치 페이스 훈련 기록 (화면 시연용 예시 데이터)',
  },
  {
    id: 'demo-run-2',
    isDemo: true,
    label: 'DEMO DATA',
    startedAtIso: '2026-11-26T17:40:00.000Z',
    distanceMeters: 8050,
    elapsedSeconds: 2640,
    avgPaceSecPerKm: 328,
    notes: '샘플 지속주 러닝 기록 (화면 시연용 예시 데이터)',
  },
  {
    id: 'demo-run-3',
    isDemo: true,
    label: 'DEMO DATA',
    startedAtIso: '2026-11-23T06:50:00.000Z',
    distanceMeters: 3200,
    elapsedSeconds: 928,
    avgPaceSecPerKm: 290,
    notes: '샘플 템포 인터벌 기록 (화면 시연용 예시 데이터)',
  },
];
