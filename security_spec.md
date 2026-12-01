# PACE LAB Firestore Security Specification

## 1. Data Invariants
1. A `UserProfile` at `/users/{userId}` can only be read or written by the verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`), and `uid` inside the document must match `userId`.
2. Users cannot list `/users` (PII isolation: `email`, `displayName`, and preferences are never exposed to other users).
3. A `RunRecord` at `/users/{userId}/runs/{runId}` cannot exist without an existing parent `/users/{userId}` document (Master Gate via `exists()`) and must have `userId == request.auth.uid == userId`.
4. `RunRecord.source` must strictly be `'gps'` or `'manual'` and is immutable after creation (`gps` cannot be spoofed to `manual` or vice versa). GPS-measured metrics (`distanceMeters`, `elapsedSeconds`, `avgPaceSecPerKm`) on `'gps'` runs are immutable; only `'manual'` runs allow editing date/distance/duration/pace/runType/notes by their verified owner.
5. Numeric running metrics (`distanceMeters`, `elapsedSeconds`, `avgPaceSecPerKm`) must stay within physically bounded positive limits (`distanceMeters > 0 && distanceMeters <= 300000`, `elapsedSeconds > 0 && elapsedSeconds <= 86400`, `avgPaceSecPerKm > 0 && avgPaceSecPerKm <= 3600`).
6. `createdAt` and `updatedAt` timestamps must equal `request.time` on creation, `createdAt` is immutable on update, and `updatedAt` must equal `request.time` on update.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Cross-user profile read**: User B attempts `get(/users/userA)` -> `PERMISSION_DENIED`.
2. **User collection enumeration**: User A attempts `list(/users)` -> `PERMISSION_DENIED`.
3. **UID spoofing on profile create**: User A creates `/users/userA` with `{ uid: "userB", ... }` -> `PERMISSION_DENIED`.
4. **Shadow field injection on profile**: User A creates `/users/userA` with extra `{ isAdmin: true }` -> `PERMISSION_DENIED`.
5. **Unverified email write**: User with `email_verified: false` attempts to create `/users/userA` -> `PERMISSION_DENIED`.
6. **Junk path ID poisoning**: User A writes `/users/userA/runs/../../evil` or 200-char ID -> `PERMISSION_DENIED`.
7. **Orphaned run without parent profile**: User A writes `/users/userA/runs/run1` before `/users/userA` exists -> `PERMISSION_DENIED`.
8. **Cross-user run list**: User B queries `list(/users/userA/runs)` -> `PERMISSION_DENIED`.
9. **Invalid source enum**: User A creates run with `{ source: "fabricated" }` -> `PERMISSION_DENIED`.
10. **Negative / zero distance spoofing**: User A creates run with `{ distanceMeters: -500 }` -> `PERMISSION_DENIED`.
11. **Source mutation on update**: User A updates a `'manual'` run to `{ source: "gps" }` -> `PERMISSION_DENIED`.
12. **Timestamp forgery**: User A creates run with client-backdated `createdAt` not equal to `request.time` -> `PERMISSION_DENIED`.
