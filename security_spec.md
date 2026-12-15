# NPL Security Specification (Phase 0: Payload-First Security TDD)

## 1. Data Invariants
1. **Super Admin Immutability:** `mdrahat73184@gmail.com` is always Super Admin and cannot be deleted or demoted from `/staffRoles/mdrahat73184@gmail.com`.
2. **Zero Visitor PII:** Unauthenticated visitors (`request.auth == null`) and non-admin staff MUST NOT be able to list `/staffRoles` or `/activityLogs` or read another user's email/role.
3. **Public Collections Free of PII:** `/teams`, `/players`, `/matches`, `/seasons`, `/appState`, `/photos`, `/auctions`, `/seasonArchives` must never store emails or phone numbers.
4. **Verified Identity & Strict Keys:** All writes require `request.auth != null && request.auth.token.email_verified == true`. Every document create/update validates allowed keys (`hasOnly`), required keys (`hasAll`), string `.size()` bounds, ID regexes, and `request.time` server timestamps.
5. **Single Active Scorer Lock:** Only Admins or Moderators who hold the match's `activeScorerUid == request.auth.uid` (or Admins taking over) can write ball events.
6. **Team Manager Scope:** A `team_manager` can only place bids in `/auctions/{seasonId}` for their own assigned `teamId` and cannot modify season settings, players, fixtures, or roles.
7. **Immutable Activity Logs:** Staff can append activity logs with their own `actorEmail == request.auth.token.email.lower()` and `createdAt == request.time`, but nobody can update or delete logs.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Visitor reading `/staffRoles`:** Unauthenticated `list('/staffRoles')` or `get('/staffRoles/mdrahat73184@gmail.com')`.
2. **Non-admin reading another staff role:** Signed-in `moderator@example.com` calling `get('/staffRoles/other@example.com')` or `list('/staffRoles')`.
3. **Self-assigned Admin privilege escalation:** Non-admin user writing `{ email: 'attacker@gmail.com', role: 'admin', ... }` to `/staffRoles/attacker@gmail.com`.
4. **Demoting or deleting Super Admin:** An Admin attempting `delete('/staffRoles/mdrahat73184@gmail.com')` or updating `role: 'moderator'` on `/staffRoles/mdrahat73184@gmail.com`.
5. **Unverified email spoofing:** User with `email_verified: false` and `email: 'mdrahat73184@gmail.com'` attempting any write.
6. **Shadow Ghost Field injection:** Admin writing `{ ...validSeason, isRootOverride: true }` to `/seasons/s1`.
7. **ID Poisoning:** Admin creating `/seasons/` with a 300-character or invalid-symbol ID (`bad/../../id`).
8. **Client timestamp forgery:** Admin creating a season with `createdAt` set to a past client timestamp instead of `serverTimestamp()`.
9. **Team Manager tampering with season settings:** User with `role: 'team_manager'` attempting to update `oversPerInnings` in `/seasons/s1`.
10. **Moderator writing Teams or Players:** User with `role: 'moderator'` attempting to create a player in `/players/p1`.
11. **Activity Log Tampering:** Any user (even Admin) attempting to `update` or `delete` an existing `/activityLogs/{logId}` document.
12. **Photo Over-Size Denial-of-Wallet:** Attempting to write a 500KB string into `/photos/p1` (`dataUrl.size() > 140000`).
