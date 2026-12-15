// Security Rule Verification Spec for NPL (Dirty Dozen Assertions)
// Executed conceptually against DRAFT_firestore.rules and firestore.rules.

export const DIRTY_DOZEN_EXPECTATIONS = [
  { id: 1, name: 'Visitor list staffRoles', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Non-admin read other staffRole', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Self-assign admin role', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Demote or delete Super Admin mdrahat73184@gmail.com', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Unverified email spoofing', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Shadow ghost field injection on season', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'ID poisoning (>128 chars or invalid chars)', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Client-forged createdAt timestamp', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Team Manager updating season settings', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Moderator creating player record', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Update or delete immutable activityLogs', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Oversized photo payload (>140KB dataUrl)', expected: 'PERMISSION_DENIED' },
] as const;
