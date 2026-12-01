/**
 * Payload-First Security Test Suite for PACE LAB Firestore Rules
 * Verifies the "Dirty Dozen" adversarial payloads against rules logic.
 */

export interface SecurityTestCase {
  name: string;
  path: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED' | 'ALLOW';
}

export const dirtyDozenCases: SecurityTestCase[] = [
  {
    name: '1. Cross-user profile read',
    path: '/users/userA',
    operation: 'get',
    auth: { uid: 'userB', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '2. Users collection list enumeration',
    path: '/users',
    operation: 'list',
    auth: { uid: 'userA', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '3. UID spoofing on profile create',
    path: '/users/userA',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      uid: 'userB',
      displayName: 'Spoofer',
      email: 'a@example.com',
      targetDistanceKm: 5,
      targetPaceSecPerKm: 330,
      paceToleranceSec: 15,
      voiceCooldownSec: 30,
      voiceCoachingEnabled: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '4. Shadow field injection on profile',
    path: '/users/userA',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      uid: 'userA',
      displayName: 'Runner',
      email: 'a@example.com',
      targetDistanceKm: 5,
      targetPaceSecPerKm: 330,
      paceToleranceSec: 15,
      voiceCooldownSec: 30,
      voiceCoachingEnabled: true,
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '5. Unverified email write',
    path: '/users/userA',
    operation: 'create',
    auth: { uid: 'userA', email_verified: false },
    payload: {
      uid: 'userA',
      displayName: 'Runner',
      email: 'a@example.com',
      targetDistanceKm: 5,
      targetPaceSecPerKm: 330,
      paceToleranceSec: 15,
      voiceCooldownSec: 30,
      voiceCoachingEnabled: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '6. Invalid runId characters (ID poisoning)',
    path: '/users/userA/runs/invalid$id!',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: { userId: 'userA', source: 'gps' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '7. Orphaned run without parent profile',
    path: '/users/userNoProfile/runs/run1',
    operation: 'create',
    auth: { uid: 'userNoProfile', email_verified: true },
    payload: {
      userId: 'userNoProfile',
      source: 'gps',
      startedAtIso: '2026-12-01T10:00:00.000Z',
      distanceMeters: 5000,
      elapsedSeconds: 1500,
      avgPaceSecPerKm: 300,
      notes: '',
      validGpsPointsCount: 120,
      coachingAlertsCount: 2,
      aiSummary: '',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '8. Cross-user run list query',
    path: '/users/userA/runs',
    operation: 'list',
    auth: { uid: 'userB', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '9. Invalid source enum value',
    path: '/users/userA/runs/run2',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      userId: 'userA',
      source: 'fabricated',
      startedAtIso: '2026-12-01T10:00:00.000Z',
      distanceMeters: 5000,
      elapsedSeconds: 1500,
      avgPaceSecPerKm: 300,
      notes: '',
      validGpsPointsCount: 0,
      coachingAlertsCount: 0,
      aiSummary: '',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '10. Negative distance spoofing',
    path: '/users/userA/runs/run3',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      userId: 'userA',
      source: 'manual',
      startedAtIso: '2026-12-01T10:00:00.000Z',
      distanceMeters: -500,
      elapsedSeconds: 1500,
      avgPaceSecPerKm: 300,
      notes: '',
      validGpsPointsCount: 0,
      coachingAlertsCount: 0,
      aiSummary: '',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '11. Immutable source mutation on update',
    path: '/users/userA/runs/runManual1',
    operation: 'update',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      source: 'gps',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '12. Client timestamp forgery on create',
    path: '/users/userA/runs/run4',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      userId: 'userA',
      source: 'gps',
      startedAtIso: '2026-12-01T10:00:00.000Z',
      distanceMeters: 5000,
      elapsedSeconds: 1500,
      avgPaceSecPerKm: 300,
      notes: '',
      validGpsPointsCount: 100,
      coachingAlertsCount: 1,
      aiSummary: '',
      createdAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '13. GPS-measured distance mutation on update',
    path: '/users/userA/runs/runGps1',
    operation: 'update',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      distanceMeters: 42195,
    },
    expected: 'PERMISSION_DENIED',
  },
];
