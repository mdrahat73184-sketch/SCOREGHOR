import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  AuctionPlayerStatus,
  ID_REGEX,
  PlayerRecord,
  PlayingRole,
  StaffRoleType,
  TeamRecord,
  TransferHistoryEntry,
} from '../types/npl';
import { recordActivityLog } from './activityLog';
import { saveCompressedPhoto } from './photoService';

export async function fetchSeasonTeams(seasonId: string): Promise<TeamRecord[]> {
  if (!seasonId) return [];
  const path = 'teams';
  try {
    const q = query(
      collection(db, path),
      where('seasonId', '==', seasonId),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({
        id: d.id,
        ...(d.data() as Omit<TeamRecord, 'id'>),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchSeasonPlayers(seasonId: string): Promise<PlayerRecord[]> {
  if (!seasonId) return [];
  const path = 'players';
  try {
    const q = query(
      collection(db, path),
      where('seasonId', '==', seasonId),
      limit(300)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({
        id: d.id,
        ...(d.data() as Omit<PlayerRecord, 'id'>),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveTeam(input: {
  id?: string;
  seasonId: string;
  name: string;
  shortName: string;
  primaryColor: string;
  secondaryColor: string;
  managerName?: string;
  groupName?: string;
  captainPlayerId?: string;
  budgetTotal: number;
  logoUpload?: { dataUrl: string; mimeType: 'image/jpeg' | 'image/webp' | 'image/png' };
  existingLogoPhotoId?: string;
  coverUpload?: { dataUrl: string; mimeType: 'image/jpeg' | 'image/webp' | 'image/png' };
  existingCoverPhotoId?: string;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<string> {
  const cleanId = input.id?.trim() || `team_${Date.now().toString(36)}`;
  if (!ID_REGEX.test(cleanId)) {
    throw new Error('সঠিক Team ID ব্যবহার করুন।');
  }

  const cleanName = input.name.trim().slice(0, 64);
  const cleanShortName = input.shortName.trim().toUpperCase().slice(0, 8);
  if (!cleanName || !cleanShortName) {
    throw new Error('দলের নাম এবং সংক্ষিপ্ত কোড দিন।');
  }

  let logoPhotoId = input.existingLogoPhotoId || '';
  if (input.logoUpload) {
    logoPhotoId = `photo_team_${cleanId}`;
    await saveCompressedPhoto({
      photoId: logoPhotoId,
      dataUrl: input.logoUpload.dataUrl,
      mimeType: input.logoUpload.mimeType,
      entityType: 'team',
      entityId: cleanId,
      seasonId: input.seasonId,
    });
  }

  let coverPhotoId = input.existingCoverPhotoId || '';
  if (input.coverUpload) {
    coverPhotoId = `photo_team_cover_${cleanId}`;
    await saveCompressedPhoto({
      photoId: coverPhotoId,
      dataUrl: input.coverUpload.dataUrl,
      mimeType: input.coverUpload.mimeType,
      entityType: 'team',
      entityId: cleanId,
      seasonId: input.seasonId,
    });
  }

  const teamRef = doc(db, 'teams', cleanId);
  const path = `teams/${cleanId}`;
  const isEditing = Boolean(input.id?.trim());

  try {
    const snap = isEditing ? await getDoc(teamRef) : null;
    const exists = Boolean(snap?.exists());
    const totalBudget = Math.max(0, Math.round(Number(input.budgetTotal) || 0));
    const currentSpent = exists ? (snap!.data()!.budgetSpent as number) || 0 : 0;
    const currentSquad = exists ? (snap!.data()!.squadCount as number) || 0 : 0;

    const payload: Record<string, unknown> = {
      seasonId: input.seasonId,
      name: cleanName,
      shortName: cleanShortName,
      primaryColor: input.primaryColor.trim().slice(0, 16) || '#14B8A6',
      secondaryColor: input.secondaryColor.trim().slice(0, 16) || '#D4AF37',
      budgetTotal: totalBudget,
      budgetSpent: currentSpent,
      budgetRemaining: Math.max(0, totalBudget - currentSpent),
      squadCount: currentSquad,
      updatedAt: serverTimestamp(),
      ...(logoPhotoId ? { logoPhotoId } : {}),
      ...(coverPhotoId ? { coverPhotoId } : {}),
      ...(input.managerName?.trim() ? { managerName: input.managerName.trim().slice(0, 80) } : {}),
      ...(input.groupName?.trim() ? { groupName: input.groupName.trim().slice(0, 32) } : {}),
      ...(typeof input.captainPlayerId === 'string'
        ? { captainPlayerId: input.captainPlayerId.trim().slice(0, 128) }
        : {}),
    };

    if (exists) {
      await updateDoc(teamRef, payload);
    } else {
      await setDoc(teamRef, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }

    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: exists ? 'UPDATE_TEAM' : 'CREATE_TEAM',
      entityType: 'team',
      entityId: cleanId,
      summary: `দল "${payload.name}" (${payload.shortName}) সংরক্ষণ করা হয়েছে`,
    });

    return cleanId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function setTeamCaptain(input: {
  teamId: string;
  teamName: string;
  captainPlayerId: string;
  captainName: string;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<void> {
  const path = `teams/${input.teamId}`;
  try {
    await updateDoc(doc(db, 'teams', input.teamId), {
      captainPlayerId: input.captainPlayerId,
      updatedAt: serverTimestamp(),
    });
    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: 'SET_TEAM_CAPTAIN',
      entityType: 'team',
      entityId: input.teamId,
      summary: input.captainPlayerId
        ? `${input.captainName} কে ${input.teamName}-এর অধিনায়ক করা হয়েছে`
        : `${input.teamName}-এর অধিনায়ক অপসারণ করা হয়েছে`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTeam(input: {
  teamId: string;
  teamName: string;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<void> {
  const path = `teams/${input.teamId}`;
  try {
    await deleteDoc(doc(db, 'teams', input.teamId));
    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: 'DELETE_TEAM',
      entityType: 'team',
      entityId: input.teamId,
      summary: `দল "${input.teamName}" মুছে ফেলা হয়েছে`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function savePlayer(input: {
  id?: string;
  seasonId: string;
  name: string;
  batch: string;
  jerseyNumber?: string;
  playingRole: PlayingRole;
  battingStyle: string;
  bowlingStyle?: string;
  category: string;
  basePrice: number;
  auctionStatus?: AuctionPlayerStatus;
  photoUpload?: { dataUrl: string; mimeType: 'image/jpeg' | 'image/webp' | 'image/png' };
  existingPhotoId?: string;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<string> {
  const cleanId = input.id?.trim() || `player_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  if (!ID_REGEX.test(cleanId)) {
    throw new Error('সঠিক Player ID ব্যবহার করুন।');
  }

  const cleanName = input.name.trim().slice(0, 80);
  const cleanBatch = (input.batch || '').trim().slice(0, 32);
  const cleanJersey = (input.jerseyNumber || '').trim().slice(0, 16);
  if (!cleanName || !input.playingRole) {
    throw new Error('খেলোয়াড়ের নাম এবং প্লেয়িং রোল দিন।');
  }

  let photoId = input.existingPhotoId || '';
  if (input.photoUpload) {
    photoId = `photo_player_${cleanId}`;
    await saveCompressedPhoto({
      photoId,
      dataUrl: input.photoUpload.dataUrl,
      mimeType: input.photoUpload.mimeType,
      entityType: 'player',
      entityId: cleanId,
      seasonId: input.seasonId,
    });
  }

  const playerRef = doc(db, 'players', cleanId);
  const path = `players/${cleanId}`;
  const isEditing = Boolean(input.id?.trim());

  try {
    const snap = isEditing ? await getDoc(playerRef) : null;
    const exists = Boolean(snap?.exists());
    const baseData: Record<string, unknown> = {
      seasonId: input.seasonId,
      name: cleanName,
      batch: cleanBatch,
      jerseyNumber: cleanJersey,
      playingRole: input.playingRole,
      battingStyle: input.battingStyle.trim().slice(0, 40) || 'Right-hand Bat',
      category: input.category.trim().slice(0, 32) || 'General',
      basePrice: Math.max(0, Math.round(Number(input.basePrice) || 0)),
      auctionStatus: input.auctionStatus || (exists ? (snap!.data()!.auctionStatus as AuctionPlayerStatus) : 'pending'),
      updatedAt: serverTimestamp(),
      ...(input.bowlingStyle?.trim() ? { bowlingStyle: input.bowlingStyle.trim().slice(0, 40) } : {}),
      ...(photoId ? { photoId } : {}),
    };

    if (exists) {
      const existing = snap!.data() as PlayerRecord;
      if (existing.teamId) baseData.teamId = existing.teamId;
      if (typeof existing.soldPrice === 'number') baseData.soldPrice = existing.soldPrice;
      if (existing.transferHistory) baseData.transferHistory = existing.transferHistory;
      await updateDoc(playerRef, baseData);
    } else {
      await setDoc(playerRef, {
        ...baseData,
        transferHistory: [],
        createdAt: serverTimestamp(),
      });
    }

    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: exists ? 'UPDATE_PLAYER' : 'CREATE_PLAYER',
      entityType: 'player',
      entityId: cleanId,
      summary: `খেলোয়াড় "${baseData.name}" (${baseData.playingRole}${baseData.batch ? ` · ${baseData.batch}` : ''}) সংরক্ষণ করা হয়েছে`,
    });

    return cleanId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Create a brand new player directly inside a team's edit screen (supports online & offline).
 * Works cleanly both when online (atomic Firestore transaction) and offline (queued writeBatch).
 */
export async function directCreateAndSignPlayerToTeam(input: {
  seasonId: string;
  team: TeamRecord;
  maxSquadSize: number;
  name: string;
  batch: string;
  jerseyNumber?: string;
  playingRole: PlayingRole;
  battingStyle: string;
  bowlingStyle?: string;
  category: string;
  basePrice: number;
  signingPrice: number;
  setAsCaptain?: boolean;
  photoUpload?: { dataUrl: string; mimeType: 'image/jpeg' | 'image/webp' | 'image/png' };
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<string> {
  const cleanId = `player_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const cleanName = input.name.trim().slice(0, 80);
  const cleanBatch = (input.batch || '').trim().slice(0, 32);
  const cleanJersey = (input.jerseyNumber || '').trim().slice(0, 16);
  if (!cleanName || !input.playingRole) {
    throw new Error('খেলোয়াড়ের নাম এবং প্লেয়িং রোল দিন।');
  }

  const cleanSigningPrice = Math.max(0, Math.round(Number(input.signingPrice) || 0));
  const cleanBasePrice = Math.max(0, Math.round(Number(input.basePrice) || 0));

  let photoId = '';
  if (input.photoUpload) {
    photoId = `photo_player_${cleanId}`;
    await saveCompressedPhoto({
      photoId,
      dataUrl: input.photoUpload.dataUrl,
      mimeType: input.photoUpload.mimeType,
      entityType: 'player',
      entityId: cleanId,
      seasonId: input.seasonId,
    });
  }

  const playerRef = doc(db, 'players', cleanId);
  const teamRef = doc(db, 'teams', input.team.id);
  const path = `players/${cleanId}`;
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

  const historyEntry: TransferHistoryEntry = {
    fromTeamId: 'direct',
    toTeamId: input.team.id,
    fromTeamName: 'Direct Signing',
    toTeamName: input.team.name,
    type: 'manual',
    price: cleanSigningPrice,
    dateIso: new Date().toISOString().slice(0, 10),
  };

  const playerPayload: Record<string, unknown> = {
    seasonId: input.seasonId,
    name: cleanName,
    batch: cleanBatch,
    jerseyNumber: cleanJersey,
    playingRole: input.playingRole,
    battingStyle: input.battingStyle.trim().slice(0, 40) || 'Right-hand Bat',
    category: input.category.trim().slice(0, 32) || 'General',
    basePrice: cleanBasePrice,
    soldPrice: cleanSigningPrice,
    teamId: input.team.id,
    auctionStatus: 'sold',
    transferHistory: [historyEntry],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...(input.bowlingStyle?.trim() ? { bowlingStyle: input.bowlingStyle.trim().slice(0, 40) } : {}),
    ...(photoId ? { photoId } : {}),
  };

  try {
    if (isOnline) {
      await runTransaction(db, async (tx) => {
        const teamSnap = await tx.get(teamRef);
        if (!teamSnap.exists()) throw new Error('নির্বাচিত দল পাওয়া যায়নি।');
        const freshTeam = teamSnap.data() as TeamRecord;

        if ((freshTeam.squadCount || 0) >= input.maxSquadSize) {
          throw new Error(`${freshTeam.name}-এর সর্বোচ্চ Squad Size (${input.maxSquadSize}) পূর্ণ হয়েছে।`);
        }
        if ((freshTeam.budgetRemaining || 0) < cleanSigningPrice) {
          throw new Error(`${freshTeam.name}-এর অবশিষ্ট বাজেট (${freshTeam.budgetRemaining}) পর্যাপ্ত নয়।`);
        }

        const newSpent = (freshTeam.budgetSpent || 0) + cleanSigningPrice;
        tx.set(playerRef, playerPayload);
        tx.update(teamRef, {
          budgetSpent: newSpent,
          budgetRemaining: Math.max(0, (freshTeam.budgetTotal || 0) - newSpent),
          squadCount: (freshTeam.squadCount || 0) + 1,
          ...(input.setAsCaptain ? { captainPlayerId: cleanId } : {}),
          updatedAt: serverTimestamp(),
        });
      });
    } else {
      if ((input.team.squadCount || 0) >= input.maxSquadSize) {
        throw new Error(`${input.team.name}-এর সর্বোচ্চ Squad Size (${input.maxSquadSize}) পূর্ণ হয়েছে।`);
      }
      if ((input.team.budgetRemaining || 0) < cleanSigningPrice) {
        throw new Error(`${input.team.name}-এর অবশিষ্ট বাজেট পর্যাপ্ত নয়।`);
      }
      const batch = writeBatch(db);
      const newSpent = (input.team.budgetSpent || 0) + cleanSigningPrice;
      batch.set(playerRef, playerPayload);
      batch.update(teamRef, {
        budgetSpent: newSpent,
        budgetRemaining: Math.max(0, (input.team.budgetTotal || 0) - newSpent),
        squadCount: (input.team.squadCount || 0) + 1,
        ...(input.setAsCaptain ? { captainPlayerId: cleanId } : {}),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    }

    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: 'DIRECT_SIGN_PLAYER',
      entityType: 'player',
      entityId: cleanId,
      summary: `${cleanName} (${input.playingRole}) কে সরাসরি ${input.team.name} দলে যুক্ত করা হয়েছে (${cleanSigningPrice})`,
    });

    return cleanId;
  } catch (error) {
    if (error instanceof Error && !error.message.startsWith('{') && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Update an already-signed player's role/style/price inside Team Edit (and sync team budget).
 */
export async function updateTeamPlayerSigningAndInfo(input: {
  player: PlayerRecord;
  team: TeamRecord;
  name: string;
  batch: string;
  jerseyNumber?: string;
  playingRole: PlayingRole;
  battingStyle: string;
  bowlingStyle?: string;
  category: string;
  signingPrice: number;
  setAsCaptain?: boolean;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<void> {
  const path = `players/${input.player.id}`;
  const nextPrice = Math.max(0, Math.round(Number(input.signingPrice) || 0));
  const oldPrice = input.player.soldPrice || 0;
  const priceDelta = nextPrice - oldPrice;
  const cleanJersey = (input.jerseyNumber || '').trim().slice(0, 16);
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

  try {
    if (isOnline) {
      await runTransaction(db, async (tx) => {
        const teamRef = doc(db, 'teams', input.team.id);
        const playerRef = doc(db, 'players', input.player.id);
        const teamSnap = await tx.get(teamRef);
        if (!teamSnap.exists()) throw new Error('দল পাওয়া যায়নি।');
        const freshTeam = teamSnap.data() as TeamRecord;
        const nextSpent = Math.max(0, (freshTeam.budgetSpent || 0) + priceDelta);
        if (nextSpent > (freshTeam.budgetTotal || 0)) {
          throw new Error(`${freshTeam.name}-এর মোট বাজেটের চেয়ে খরচ বেশি হতে পারবে না।`);
        }

        tx.update(playerRef, {
          name: input.name.trim().slice(0, 80) || input.player.name,
          batch: typeof input.batch === 'string' ? input.batch.trim().slice(0, 32) : (input.player.batch || ''),
          jerseyNumber: cleanJersey,
          playingRole: input.playingRole,
          battingStyle: input.battingStyle.trim().slice(0, 40) || 'Right-hand Bat',
          bowlingStyle: input.bowlingStyle?.trim().slice(0, 40) || 'None',
          category: input.category.trim().slice(0, 32) || input.player.category || 'General',
          soldPrice: nextPrice,
          updatedAt: serverTimestamp(),
        });

        tx.update(teamRef, {
          budgetSpent: nextSpent,
          budgetRemaining: Math.max(0, (freshTeam.budgetTotal || 0) - nextSpent),
          ...(input.setAsCaptain ? { captainPlayerId: input.player.id } : {}),
          updatedAt: serverTimestamp(),
        });
      });
    } else {
      const nextSpent = Math.max(0, (input.team.budgetSpent || 0) + priceDelta);
      if (nextSpent > (input.team.budgetTotal || 0)) {
        throw new Error(`${input.team.name}-এর বাজেট পর্যাপ্ত নয়।`);
      }
      const batch = writeBatch(db);
      batch.update(doc(db, 'players', input.player.id), {
        name: input.name.trim().slice(0, 80) || input.player.name,
        batch: typeof input.batch === 'string' ? input.batch.trim().slice(0, 32) : (input.player.batch || ''),
        jerseyNumber: cleanJersey,
        playingRole: input.playingRole,
        battingStyle: input.battingStyle.trim().slice(0, 40) || 'Right-hand Bat',
        bowlingStyle: input.bowlingStyle?.trim().slice(0, 40) || 'None',
        category: input.category.trim().slice(0, 32) || input.player.category || 'General',
        soldPrice: nextPrice,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'teams', input.team.id), {
        budgetSpent: nextSpent,
        budgetRemaining: Math.max(0, (input.team.budgetTotal || 0) - nextSpent),
        ...(input.setAsCaptain ? { captainPlayerId: input.player.id } : {}),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    }

    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: 'UPDATE_SQUAD_PLAYER',
      entityType: 'player',
      entityId: input.player.id,
      summary: `${input.team.shortName}-এর খেলোয়াড় ${input.name} (${input.playingRole}, ${nextPrice}) আপডেট করা হয়েছে`,
    });
  } catch (error) {
    if (error instanceof Error && !error.message.startsWith('{') && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePlayer(input: {
  player: PlayerRecord;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<void> {
  const path = `players/${input.player.id}`;
  try {
    await runTransaction(db, async (tx) => {
      if (input.player.teamId) {
        const teamRef = doc(db, 'teams', input.player.teamId);
        const teamSnap = await tx.get(teamRef);
        if (teamSnap.exists()) {
          const teamData = teamSnap.data() as TeamRecord;
          const refund = input.player.soldPrice || 0;
          const newSpent = Math.max(0, (teamData.budgetSpent || 0) - refund);
          const newSquad = Math.max(0, (teamData.squadCount || 0) - 1);
          tx.update(teamRef, {
            budgetSpent: newSpent,
            budgetRemaining: Math.max(0, (teamData.budgetTotal || 0) - newSpent),
            squadCount: newSquad,
            ...(teamData.captainPlayerId === input.player.id ? { captainPlayerId: '' } : {}),
            updatedAt: serverTimestamp(),
          });
        }
      }
      tx.delete(doc(db, 'players', input.player.id));
    });

    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: 'DELETE_PLAYER',
      entityType: 'player',
      entityId: input.player.id,
      summary: `খেলোয়াড় "${input.player.name}" তালিকা থেকে মুছে ফেলা হয়েছে`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function transferOrReleasePlayer(input: {
  playerId: string;
  targetTeamId: string; // '' means release to free pool
  price: number;
  maxSquadSize: number;
  mode?: 'transfer' | 'release' | 'manual';
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<void> {
  const path = `players/${input.playerId}`;
  const cleanPrice = Math.max(0, Math.round(input.price));
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

  try {
    let summaryText = '';

    const applyUpdate = async (
      player: PlayerRecord,
      oldTeam: TeamRecord | null,
      newTeam: TeamRecord | null,
      writeTeam: (id: string, data: Record<string, unknown>) => void,
      writePlayer: (data: Record<string, unknown>) => void
    ) => {
      const oldTeamId = player.teamId || '';
      const oldPrice = player.soldPrice || 0;

      if (oldTeamId === input.targetTeamId) {
        throw new Error('নতুন দল পূর্বের দলের সমান হতে পারবে না।');
      }

      const fromTeamName = oldTeam ? oldTeam.name : 'Free Pool';
      const toTeamName = newTeam ? newTeam.name : 'Free Pool';

      if (oldTeam) {
        const newSpent = Math.max(0, (oldTeam.budgetSpent || 0) - oldPrice);
        const newSquad = Math.max(0, (oldTeam.squadCount || 0) - 1);
        writeTeam(oldTeamId, {
          budgetSpent: newSpent,
          budgetRemaining: Math.max(0, (oldTeam.budgetTotal || 0) - newSpent),
          squadCount: newSquad,
          ...(oldTeam.captainPlayerId === input.playerId ? { captainPlayerId: '' } : {}),
          updatedAt: serverTimestamp(),
        });
      }

      if (newTeam) {
        if ((newTeam.squadCount || 0) >= input.maxSquadSize) {
          throw new Error(`${newTeam.name}-এর সর্বোচ্চ Squad Size পূর্ণ হয়ে গেছে।`);
        }
        if ((newTeam.budgetRemaining || 0) < cleanPrice) {
          throw new Error(`${newTeam.name}-এর অবশিষ্ট বাজেট পর্যাপ্ত নয়।`);
        }

        const newSpent = (newTeam.budgetSpent || 0) + cleanPrice;
        writeTeam(input.targetTeamId, {
          budgetSpent: newSpent,
          budgetRemaining: Math.max(0, (newTeam.budgetTotal || 0) - newSpent),
          squadCount: (newTeam.squadCount || 0) + 1,
          updatedAt: serverTimestamp(),
        });
      }

      const entryType = input.targetTeamId
        ? input.mode || (oldTeamId ? 'transfer' : 'manual')
        : 'release';

      const historyEntry: TransferHistoryEntry = {
        fromTeamId: oldTeamId || 'pool',
        toTeamId: input.targetTeamId || 'pool',
        fromTeamName,
        toTeamName,
        type: entryType,
        price: input.targetTeamId ? cleanPrice : 0,
        dateIso: new Date().toISOString().slice(0, 10),
      };

      const nextHistory = [...(player.transferHistory || []), historyEntry].slice(-20);

      writePlayer({
        teamId: input.targetTeamId || '',
        soldPrice: input.targetTeamId ? cleanPrice : 0,
        auctionStatus: input.targetTeamId ? 'sold' : 'pending',
        transferHistory: nextHistory,
        updatedAt: serverTimestamp(),
      });

      summaryText = input.targetTeamId
        ? oldTeamId
          ? `${player.name} কে ${fromTeamName} থেকে ${toTeamName}-এ ট্রান্সফার করা হয়েছে (${cleanPrice})`
          : `${player.name} কে সরাসরি ${toTeamName} দলে যুক্ত করা হয়েছে (${cleanPrice})`
        : `${player.name} কে ${fromTeamName} থেকে রিলিজ করা হয়েছে`;
    };

    if (isOnline) {
      await runTransaction(db, async (tx) => {
        const playerRef = doc(db, 'players', input.playerId);
        const playerSnap = await tx.get(playerRef);
        if (!playerSnap.exists()) throw new Error('খেলোয়াড় পাওয়া যায়নি।');
        const player = playerSnap.data() as PlayerRecord;

        const oldTeamId = player.teamId || '';
        const oldTeamSnap = oldTeamId ? await tx.get(doc(db, 'teams', oldTeamId)) : null;
        const newTeamSnap = input.targetTeamId
          ? await tx.get(doc(db, 'teams', input.targetTeamId))
          : null;

        if (input.targetTeamId && (!newTeamSnap || !newTeamSnap.exists())) {
          throw new Error('নির্বাচিত দল পাওয়া যায়নি।');
        }

        await applyUpdate(
          player,
          oldTeamSnap?.exists() ? (oldTeamSnap.data() as TeamRecord) : null,
          newTeamSnap?.exists() ? (newTeamSnap.data() as TeamRecord) : null,
          (id, data) => tx.update(doc(db, 'teams', id), data),
          (data) => tx.update(playerRef, data)
        );
      });
    } else {
      const playerSnap = await getDoc(doc(db, 'players', input.playerId));
      if (!playerSnap.exists()) throw new Error('খেলোয়াড় পাওয়া যায়নি।');
      const player = playerSnap.data() as PlayerRecord;
      const oldTeamSnap = player.teamId ? await getDoc(doc(db, 'teams', player.teamId)) : null;
      const newTeamSnap = input.targetTeamId
        ? await getDoc(doc(db, 'teams', input.targetTeamId))
        : null;

      if (input.targetTeamId && (!newTeamSnap || !newTeamSnap.exists())) {
        throw new Error('নির্বাচিত দল পাওয়া যায়নি।');
      }

      const batch = writeBatch(db);
      await applyUpdate(
        player,
        oldTeamSnap?.exists() ? (oldTeamSnap.data() as TeamRecord) : null,
        newTeamSnap?.exists() ? (newTeamSnap.data() as TeamRecord) : null,
        (id, data) => batch.update(doc(db, 'teams', id), data),
        (data) => batch.update(doc(db, 'players', input.playerId), data)
      );
      await batch.commit();
    }

    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: input.targetTeamId ? 'TRANSFER_PLAYER' : 'RELEASE_PLAYER',
      entityType: 'player',
      entityId: input.playerId,
      summary: summaryText,
    });
  } catch (error) {
    if (error instanceof Error && !error.message.startsWith('{') && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
