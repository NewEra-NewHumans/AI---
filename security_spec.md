# Security Specification: PH TALK AI STUDIO Firestore Rules

## 1. Data Invariants
1. Every document in `/projects/{projectId}`, `/soundAssets/{soundId}`, and `/transitionAssets/{transitionId}` MUST belong to a verified authenticated user (`request.auth.token.email_verified == true` and `ownerId == request.auth.uid`).
2. User profiles in `/users/{userId}` contain PII (`email`) and are strictly readable and writable only by `request.auth.uid == userId`. Collection `list` on `/users` is denied.
3. Document IDs (`userId`, `projectId`, `soundId`, `transitionId`) must match `^[a-zA-Z0-9_\\-]+$` and stay `<= 128` characters.
4. `ownerId` and `createdAt` are immutable after document creation.
5. `createdAt` (on create) and `updatedAt` (on create/update) must strictly equal `request.time`.
6. Every string and list field enforces explicit length/size bounds (`tags.size() <= 10`).

## 2. Adversarial Payloads ("Dirty Dozen")
1. Unauthenticated read/write to `/projects/proj_1` -> DENIED.
2. Unverified email write (`email_verified: false`) to `/projects/proj_1` -> DENIED.
3. Cross-user read (`GET /projects/proj_other` where `ownerId != auth.uid`) -> DENIED.
4. Cross-user list query without owner filter (`LIST /projects`) -> DENIED (`resource.data.ownerId == request.auth.uid`).
5. Identity spoofing on create (`ownerId: "victim_uid"`) -> DENIED.
6. Shadow field injection on create (`extraAdminFlag: true`) -> DENIED (`keys().hasOnly(...)`).
7. Shadow field injection on update (`affectedKeys` includes `ownerId` or `isAdmin`) -> DENIED.
8. Timestamp forgery (`createdAt` or `updatedAt` != `request.time`) -> DENIED.
9. Immortal field mutation (`ownerId` or `createdAt` changed on update) -> DENIED.
10. ID poisoning (`projectId` > 128 chars or containing invalid chars) -> DENIED.
11. Unbounded array poisoning (`tags` with 50 items or non-string first element) -> DENIED.
12. PII scraping (`LIST /users` or `GET /users/other_uid`) -> DENIED.
