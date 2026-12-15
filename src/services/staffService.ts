import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  ActivityLogEntry,
  AppStateDoc,
  EMAIL_REGEX,
  ID_REGEX,
  SeasonConfig,
  StaffRoleRecord,
  StaffRoleType,
  SUPER_ADMIN_EMAIL,
  UserProfileDoc,
} from '../types/npl';
import { recordActivityLog } from './activityLog';
import { saveCompressedPhoto } from './photoService';

const DISPLAY_NAME_LS_PREFIX = 'scoreghor_display_name_';

export function getCachedLocalDisplayName(uid?: string): string {
  if (!uid) return '';
  try {
    return localStorage.getItem(`${DISPLAY_NAME_LS_PREFIX}${uid}`) || '';
  } catch {
    return '';
  }
}

export async function fetchUserDisplayName(uid: string): Promise<string> {
  if (!uid) return '';
  const local = getCachedLocalDisplayName(uid);
  const path = `userProfiles/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'userProfiles', uid));
    if (snap.exists()) {
      const data = snap.data() as UserProfileDoc;
      if (data.displayName?.trim()) {
        try {
          localStorage.setItem(`${DISPLAY_NAME_LS_PREFIX}${uid}`, data.displayName.trim());
        } catch {
          // ignore storage quota errors
        }
        return data.displayName.trim();
      }
    }
    return local;
  } catch (error) {
    if (local) return local;
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserDisplayName(uid: string, displayName: string): Promise<string> {
  const cleanName = displayName.trim().slice(0, 80);
  if (!cleanName) {
    throw new Error('দয়া করে আপনার নাম লিখুন।');
  }
  const path = `userProfiles/${uid}`;
  try {
    localStorage.setItem(`${DISPLAY_NAME_LS_PREFIX}${uid}`, cleanName);
  } catch {
    // ignore storage errors
  }

  try {
    await setDoc(doc(db, 'userProfiles', uid), {
      uid,
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    });
    return cleanName;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchStaffRoles(): Promise<StaffRoleRecord[]> {
  const path = 'staffRoles';
  try {
    const q = query(collection(db, path), orderBy('updatedAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as StaffRoleRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertStaffRole(input: {
  targetEmail: string;
  displayName: string;
  role: StaffRoleType;
  teamId?: string;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<void> {
  const normalizedTarget = input.targetEmail.trim().toLowerCase();
  if (!EMAIL_REGEX.test(normalizedTarget) || normalizedTarget.length > 128) {
    throw new Error('সঠিক ইমেইল ঠিকানা দিন।');
  }
  if (normalizedTarget === SUPER_ADMIN_EMAIL && input.role !== 'super_admin') {
    throw new Error('Super Admin-কে ডিমোট বা পরিবর্তন করা যাবে না।');
  }
  if (input.role === 'super_admin' && input.actorEmail.toLowerCase() !== SUPER_ADMIN_EMAIL) {
    throw new Error('শুধুমাত্র Super Admin এই রোল নির্ধারণ করতে পারবেন।');
  }

  const cleanName = input.displayName.trim().slice(0, 80);
  if (cleanName.length < 1) {
    throw new Error('স্টাফের নাম লিখুন।');
  }

  const docRef = doc(db, 'staffRoles', normalizedTarget);
  const path = `staffRoles/${normalizedTarget}`;

  try {
    const existingSnap = await getDoc(docRef);
    const payloadBase = {
      displayName: cleanName,
      role: input.role,
      assignedByEmail: input.actorEmail.trim().toLowerCase(),
      updatedAt: serverTimestamp(),
      ...(input.teamId && input.teamId.trim() ? { teamId: input.teamId.trim().slice(0, 128) } : {}),
    };

    if (existingSnap.exists()) {
      await updateDoc(docRef, payloadBase);
    } else {
      await setDoc(docRef, {
        email: normalizedTarget,
        ...payloadBase,
        createdAt: serverTimestamp(),
      });
    }

    if (input.role === 'team_manager' && input.teamId && input.teamId.trim()) {
      const cleanTeamId = input.teamId.trim().slice(0, 128);
      await updateDoc(doc(db, 'teams', cleanTeamId), {
        managerName: cleanName,
        updatedAt: serverTimestamp(),
      });
    }

    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: existingSnap.exists() ? 'UPDATE_STAFF_ROLE' : 'ADD_STAFF_ROLE',
      entityType: 'staffRole',
      entityId: normalizedTarget,
      summary: `${normalizedTarget} কে ${input.role === 'moderator' ? 'Scorer' : input.role} রোলে যুক্ত/আপডেট করা হয়েছে`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeStaffRole(input: {
  targetEmail: string;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<void> {
  const normalizedTarget = input.targetEmail.trim().toLowerCase();
  if (normalizedTarget === SUPER_ADMIN_EMAIL) {
    throw new Error('Super Admin-কে অপসারণ করা যাবে না।');
  }
  const path = `staffRoles/${normalizedTarget}`;
  try {
    await deleteDoc(doc(db, 'staffRoles', normalizedTarget));
    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: 'REMOVE_STAFF_ROLE',
      entityType: 'staffRole',
      entityId: normalizedTarget,
      summary: `${normalizedTarget} এর স্টাফ অ্যাক্সেস বাতিল করা হয়েছে`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Per-Tournament Staff Roles (/seasons/{seasonId}/staff/{email}) ---

export async function fetchSeasonStaffRoles(seasonId: string): Promise<StaffRoleRecord[]> {
  if (!seasonId) return [];
  const path = `seasons/${seasonId}/staff`;
  try {
    const q = query(collection(db, 'seasons', seasonId, 'staff'), orderBy('updatedAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as StaffRoleRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchMySeasonStaffDoc(seasonId: string, email: string): Promise<StaffRoleRecord | null> {
  if (!seasonId || !email) return null;
  const normalized = email.trim().toLowerCase();
  const path = `seasons/${seasonId}/staff/${normalized}`;
  try {
    const snap = await getDoc(doc(db, 'seasons', seasonId, 'staff', normalized));
    if (!snap.exists()) return null;
    return snap.data() as StaffRoleRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function upsertSeasonStaffRole(input: {
  seasonId: string;
  targetEmail: string;
  displayName: string;
  role: Exclude<StaffRoleType, 'super_admin'>;
  teamId?: string;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<void> {
  const normalizedTarget = input.targetEmail.trim().toLowerCase();
  if (!EMAIL_REGEX.test(normalizedTarget) || normalizedTarget.length > 128) {
    throw new Error('সঠিক ইমেইল ঠিকানা দিন।');
  }
  const cleanName = input.displayName.trim().slice(0, 80);
  if (!cleanName) {
    throw new Error('স্টাফের নাম লিখুন।');
  }
  const path = `seasons/${input.seasonId}/staff/${normalizedTarget}`;
  const docRef = doc(db, 'seasons', input.seasonId, 'staff', normalizedTarget);

  try {
    const existingSnap = await getDoc(docRef);
    const payloadBase = {
      displayName: cleanName,
      role: input.role,
      seasonId: input.seasonId,
      assignedByEmail: input.actorEmail.trim().toLowerCase(),
      updatedAt: serverTimestamp(),
      ...(input.teamId && input.teamId.trim() ? { teamId: input.teamId.trim().slice(0, 128) } : {}),
    };

    if (existingSnap.exists()) {
      await updateDoc(docRef, payloadBase);
    } else {
      await setDoc(docRef, {
        email: normalizedTarget,
        ...payloadBase,
        createdAt: serverTimestamp(),
      });
    }

    if (input.role === 'team_manager' && input.teamId && input.teamId.trim()) {
      const cleanTeamId = input.teamId.trim().slice(0, 128);
      await updateDoc(doc(db, 'teams', cleanTeamId), {
        managerName: cleanName,
        updatedAt: serverTimestamp(),
      });
    }

    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: existingSnap.exists() ? 'UPDATE_SEASON_STAFF' : 'ADD_SEASON_STAFF',
      entityType: 'seasonStaff',
      entityId: `${input.seasonId}:${normalizedTarget}`,
      summary: `${normalizedTarget} কে টুর্নামেন্টে ${input.role === 'moderator' ? 'Scorer' : input.role} হিসেবে যুক্ত করা হয়েছে`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeSeasonStaffRole(input: {
  seasonId: string;
  targetEmail: string;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<void> {
  const normalizedTarget = input.targetEmail.trim().toLowerCase();
  if (normalizedTarget === SUPER_ADMIN_EMAIL) {
    throw new Error('Super Admin-কে অপসারণ করা যাবে না।');
  }
  const path = `seasons/${input.seasonId}/staff/${normalizedTarget}`;
  try {
    await deleteDoc(doc(db, 'seasons', input.seasonId, 'staff', normalizedTarget));
    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: 'REMOVE_SEASON_STAFF',
      entityType: 'seasonStaff',
      entityId: `${input.seasonId}:${normalizedTarget}`,
      summary: `${normalizedTarget} এর টুর্নামেন্ট অ্যাক্সেস বাতিল করা হয়েছে`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchActivityLogs(actorEmailFilter?: string): Promise<ActivityLogEntry[]> {
  const path = 'activityLogs';
  try {
    const q = actorEmailFilter
      ? query(
          collection(db, path),
          where('actorEmail', '==', actorEmailFilter.toLowerCase()),
          orderBy('createdAt', 'desc'),
          limit(50)
        )
      : query(collection(db, path), orderBy('createdAt', 'desc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ActivityLogEntry, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchSeasons(): Promise<SeasonConfig[]> {
  const path = 'seasons';
  try {
    const q = query(collection(db, path), orderBy('year', 'desc'), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<SeasonConfig, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAppState(): Promise<AppStateDoc | null> {
  const path = 'appState/current';
  try {
    const snap = await getDoc(doc(db, 'appState', 'current'));
    if (!snap.exists()) return null;
    return snap.data() as AppStateDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveSeasonConfig(input: {
  season: Omit<SeasonConfig, 'createdAt' | 'updatedAt'>;
  logoUpload?: { dataUrl: string; mimeType: 'image/jpeg' | 'image/webp' | 'image/png' };
  existingLogoPhotoId?: string;
  setAsActive: boolean;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<void> {
  const cleanId = input.season.id.trim();
  if (!ID_REGEX.test(cleanId) || cleanId.length > 128) {
    throw new Error('সঠিক Tournament ID দিন (শুধু ইংরেজি অক্ষর, সংখ্যা, - বা _)');
  }
  const useCategories = input.season.useCategories !== false;
  if (useCategories && input.season.categories.length === 0) {
    throw new Error('কমপক্ষে একটি Player Category যোগ করুন অথবা ক্যাটাগরি অপশনটি অফ করুন।');
  }
  if (input.season.groups.length === 0) {
    throw new Error('কমপক্ষে একটি Group থাকতে হবে।');
  }

  let logoPhotoId = input.existingLogoPhotoId || input.season.logoPhotoId || '';
  if (input.logoUpload) {
    logoPhotoId = `photo_season_${cleanId}`;
    await saveCompressedPhoto({
      photoId: logoPhotoId,
      dataUrl: input.logoUpload.dataUrl,
      mimeType: input.logoUpload.mimeType,
      entityType: 'season',
      entityId: cleanId,
      seasonId: cleanId,
    });
  }

  const seasonRef = doc(db, 'seasons', cleanId);
  const path = `seasons/${cleanId}`;

  try {
    const existingSnap = await getDoc(seasonRef);
    const existingData = existingSnap.exists() ? (existingSnap.data() as SeasonConfig) : null;
    const ownerUid = existingData?.ownerUid || input.season.ownerUid || auth.currentUser?.uid || '';

    const sanitizedSeason = {
      name: input.season.name.trim().slice(0, 80),
      year: Math.round(input.season.year),
      location: (input.season.location || '').trim().slice(0, 80),
      ...(logoPhotoId ? { logoPhotoId } : {}),
      ...(ownerUid ? { ownerUid } : {}),
      status: input.season.status,
      oversPerInnings: Math.round(input.season.oversPerInnings),
      winPoints: Math.max(0, Math.min(20, Math.round(input.season.winPoints ?? 3))),
      drawPoints: Math.max(0, Math.min(20, Math.round(input.season.drawPoints ?? 1))),
      useCategories,
      teamBudget: Math.max(0, Math.round(input.season.teamBudget)),
      minSquadSize: Math.round(input.season.minSquadSize),
      maxSquadSize: Math.round(input.season.maxSquadSize),
      categories: useCategories
        ? input.season.categories.slice(0, 10).map((cat) => ({
            id: cat.id.trim().slice(0, 32),
            name: cat.name.trim().slice(0, 32),
            basePrice: Math.max(0, Math.round(cat.basePrice)),
            minIncrement: Math.max(50, Math.round(cat.minIncrement)),
          }))
        : [],
      groups: input.season.groups
        .map((g) => g.trim().slice(0, 32))
        .filter(Boolean)
        .slice(0, 8),
      updatedAt: serverTimestamp(),
    };

    if (existingSnap.exists()) {
      await updateDoc(seasonRef, sanitizedSeason);
    } else {
      await setDoc(seasonRef, {
        ...sanitizedSeason,
        createdAt: serverTimestamp(),
      });
    }

    if (input.setAsActive) {
      await setDoc(
        doc(db, 'appState', 'current'),
        {
          activeSeasonId: cleanId,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }

    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: existingSnap.exists() ? 'UPDATE_SEASON' : 'CREATE_SEASON',
      entityType: 'season',
      entityId: cleanId,
      summary: `টুর্নামেন্ট "${sanitizedSeason.name}" (${sanitizedSeason.oversPerInnings} Overs) সেভ করা হয়েছে`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
