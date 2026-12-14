# ViewSync Security Specification (Phase 0)

## 1. Data Invariants
1. All user records, channels, video libraries, collections, collection items, workspaces, viewing history, settings, sync logs, notifications, and non-secret cloud provider/machine/session/usage/cost/operation records are strictly partitioned under `/users/{userId}`.
2. No unauthenticated user (`request.auth == null`) may read or write any document.
3. Users without verified email (`request.auth.token.email_verified != true`) are denied write access.
4. Every document under `/users/{userId}/...` must enforce `ownerId == request.auth.uid` and `userId == request.auth.uid`.
5. Document IDs must match `^[a-zA-Z0-9_-]{1,128}$` to prevent path poisoning.
6. Immutable fields (`uid`, `ownerId`, `createdAt`, `youtubeId`, `providerId`, `externalId`, `startedAt`) cannot be reassigned after creation.
7. Server timestamps (`request.time`) are required on `createdAt`/`updatedAt`/`addedAt`/`watchedAt`/`syncedAt`/`recordedAt`/`startedAt`.
8. Bounded arrays (`previewThumbnails.size() <= 4`, `slots.size() <= 16`, `scopes.size() <= 12`) prevent unbounded document growth.
9. Provider API keys and encryption secrets are NEVER persisted in Firestore documents (`cloudProviders` strictly disallows `apiKey`, `encryptedApiKey`, or secret fields via `hasOnly`).

## 2. Dirty Dozen Payloads (Must All Yield PERMISSION_DENIED)
1. Cross-user profile read (`GET /users/victimUid` as `attackerUid`).
2. Cross-user video write (`CREATE /users/victimUid/videos/dQw4w9WgXcQ` as `attackerUid` with `ownerId: attackerUid`).
3. Identity spoofing (`CREATE /users/attackerUid/videos/dQw4w9WgXcQ` with `ownerId: victimUid`).
4. Shadow field injection (`CREATE /users/attackerUid` with `isAdmin: true` or `CREATE /users/attackerUid/cloudProviders/instabox` with `apiKey: "secret"`).
5. Privilege escalation (`UPDATE /users/attackerUid` attempting to set `uid` to another ID).
6. Unverified email write (`CREATE /users/attackerUid/collections/c1` with `email_verified: false`).
7. Timestamp forgery (`CREATE /users/attackerUid/collections/c1` with backdated `createdAt`).
8. Unbounded array DoS (`CREATE /users/attackerUid/workspaces/w1` with 50 slots).
9. Oversized title string (`CREATE /users/attackerUid/videos/abc12345678` with 10KB title).
10. Invalid YouTube ID (`CREATE /users/attackerUid/videos/bad` with `youtubeId: "invalid"`).
11. Path poisoning (`CREATE /users/attackerUid/collections/` + 500-char ID).
12. Collection item orphan (`CREATE /users/attackerUid/collections/nonexistent/items/vid1` when parent collection does not exist).
13. Cross-user cloud session read/write (`GET /users/victimUid/cloudSessions/s1` or `CREATE /users/attackerUid/cloudMachines/m1` with `ownerId: victimUid`).
