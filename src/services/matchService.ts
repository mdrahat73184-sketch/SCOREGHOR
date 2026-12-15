import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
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
  BallEventRecord,
  ID_REGEX,
  InningsSummary,
  MatchRecord,
  MatchStage,
  PlayerRecord,
  PointsStandingRow,
  SeasonArchiveDoc,
  SeasonConfig,
  StaffRoleType,
  TeamRecord,
} from '../types/npl';
import { buildInningsSummary, computeInningsFromBalls } from '../utils/cricketStats';
import { recordActivityLog } from './activityLog';

export async function fetchSeasonMatches(seasonId: string): Promise<MatchRecord[]> {
  if (!seasonId) return [];
  const path = 'matches';
  try {
    const q = query(
      collection(db, path),
      where('seasonId', '==', seasonId),
      limit(150)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({
        id: d.id,
        ...(d.data() as Omit<MatchRecord, 'id'>),
      }))
      .sort((a, b) => a.matchNumber - b.matchNumber);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchMatchBalls(matchId: string): Promise<BallEventRecord[]> {
  const path = `matches/${matchId}/balls`;
  try {
    const q = query(collection(db, 'matches', matchId, 'balls'), orderBy('createdAt', 'asc'), limit(600));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<BallEventRecord, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllSeasonBalls(matches: MatchRecord[]): Promise<Map<string, BallEventRecord[]>> {
  const map = new Map<string, BallEventRecord[]>();
  const activeMatches = matches.filter((m) => m.status !== 'scheduled');
  await Promise.all(
    activeMatches.map(async (m) => {
      const balls = await fetchMatchBalls(m.id);
      map.set(m.id, balls);
    })
  );
  return map;
}

export async function setFeaturedLiveMatch(input: {
  seasonId: string;
  matchId: string;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<void> {
  const path = 'appState/current';
  try {
    await setDoc(
      doc(db, 'appState', 'current'),
      {
        activeSeasonId: input.seasonId,
        currentMatchId: input.matchId,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: 'SET_FEATURED_MATCH',
      entityType: 'match',
      entityId: input.matchId,
      summary: `ম্যাচ ${input.matchId} কে লাইভ হোম স্ক্রিনে পিন করা হয়েছে`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveMatchFixture(input: {
  id?: string;
  seasonId: string;
  matchNumber: number;
  stage: MatchStage;
  groupName?: string;
  teamAId: string;
  teamBId: string;
  scheduledAt?: string;
  venue?: string;
  oversLimit: number;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<string> {
  if (input.teamAId === input.teamBId) {
    throw new Error('দুটি ভিন্ন দল নির্বাচন করুন।');
  }
  const cleanId = input.id?.trim() || `match_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  if (!ID_REGEX.test(cleanId)) {
    throw new Error('সঠিক Match ID দিন।');
  }

  const ref = doc(db, 'matches', cleanId);
  const path = `matches/${cleanId}`;
  const isEditing = Boolean(input.id?.trim());

  try {
    const snap = isEditing ? await getDoc(ref) : null;
    const exists = Boolean(snap?.exists());
    const payload: Record<string, unknown> = {
      seasonId: input.seasonId,
      matchNumber: Math.max(1, Math.round(input.matchNumber)),
      stage: input.stage,
      teamAId: input.teamAId,
      teamBId: input.teamBId,
      oversLimit: Math.max(1, Math.min(50, Math.round(input.oversLimit))),
      updatedAt: serverTimestamp(),
      ...(input.groupName?.trim() ? { groupName: input.groupName.trim().slice(0, 32) } : {}),
      ...(input.scheduledAt?.trim() ? { scheduledAt: input.scheduledAt.trim().slice(0, 64) } : {}),
      ...(input.venue?.trim() ? { venue: input.venue.trim().slice(0, 80) } : {}),
    };

    if (exists) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        ...payload,
        status: 'scheduled',
        createdAt: serverTimestamp(),
      });
      await setDoc(
        doc(db, 'appState', 'current'),
        {
          activeSeasonId: input.seasonId,
          currentMatchId: cleanId,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }

    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: exists ? 'UPDATE_FIXTURE' : 'CREATE_FIXTURE',
      entityType: 'match',
      entityId: cleanId,
      summary: `Match #${payload.matchNumber} (${input.stage}) সেভ করা হয়েছে`,
    });

    return cleanId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteMatchFixture(input: {
  matchId: string;
  matchNumber: number;
  seasonId?: string;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<void> {
  const path = `matches/${input.matchId}`;
  try {
    const ballsSnap = await getDocs(collection(db, 'matches', input.matchId, 'balls'));
    const batch = writeBatch(db);
    ballsSnap.docs.forEach((bDoc) => batch.delete(bDoc.ref));
    batch.delete(doc(db, 'matches', input.matchId));
    await batch.commit();

    try {
      const appStateSnap = await getDoc(doc(db, 'appState', 'current'));
      if (appStateSnap.exists() && appStateSnap.data()?.currentMatchId === input.matchId) {
        await setDoc(
          doc(db, 'appState', 'current'),
          {
            activeSeasonId: input.seasonId || appStateSnap.data()?.activeSeasonId || '',
            currentMatchId: '',
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
    } catch {
      // ignore if offline cache didn't hold appState
    }

    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: 'DELETE_FIXTURE',
      entityType: 'match',
      entityId: input.matchId,
      summary: `Match #${input.matchNumber} এবং এর সব বল মুছে ফেলা হয়েছে`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function resetMatchFixture(input: {
  matchId: string;
  matchNumber: number;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<void> {
  const path = `matches/${input.matchId}`;
  try {
    const ballsSnap = await getDocs(collection(db, 'matches', input.matchId, 'balls'));
    const batch = writeBatch(db);
    ballsSnap.docs.forEach((bDoc) => batch.delete(bDoc.ref));
    batch.update(doc(db, 'matches', input.matchId), {
      status: 'scheduled',
      tossWinnerTeamId: '',
      tossDecision: deleteField(),
      playingXI_A: [],
      playingXI_B: [],
      currentInnings: deleteField(),
      innings1Summary: deleteField(),
      innings2Summary: deleteField(),
      winnerTeamId: '',
      resultText: '',
      manOfTheMatchPlayerId: '',
      activeScorerUid: '',
      activeScorerName: '',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: 'RESET_MATCH',
      entityType: 'match',
      entityId: input.matchId,
      summary: `Match #${input.matchNumber} রিসেট করে পুনরায় শুরুযোগ্য করা হয়েছে`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function generateGroupStageFixtures(input: {
  season: SeasonConfig;
  teams: TeamRecord[];
  existingMatches: MatchRecord[];
  doubleRoundRobin: boolean;
  venue: string;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<number> {
  const path = 'matches';
  const grouped = new Map<string, TeamRecord[]>();
  for (const t of input.teams) {
    const g = t.groupName || input.season.groups[0] || 'Group A';
    const arr = grouped.get(g) || [];
    arr.push(t);
    grouped.set(g, arr);
  }

  const pairs: { groupName: string; teamAId: string; teamBId: string }[] = [];
  grouped.forEach((groupTeams, groupName) => {
    for (let i = 0; i < groupTeams.length; i++) {
      for (let j = i + 1; j < groupTeams.length; j++) {
        pairs.push({ groupName, teamAId: groupTeams[i].id, teamBId: groupTeams[j].id });
        if (input.doubleRoundRobin) {
          pairs.push({ groupName, teamAId: groupTeams[j].id, teamBId: groupTeams[i].id });
        }
      }
    }
  });

  if (pairs.length === 0) {
    throw new Error('সূচি তৈরির জন্য একই গ্রুপে কমপক্ষে ২টি দল থাকতে হবে।');
  }

  let nextNum =
    input.existingMatches.reduce((max, m) => Math.max(max, m.matchNumber), 0) + 1;

  try {
    const batch = writeBatch(db);
    for (const pair of pairs) {
      const mId = `m_${Date.now().toString(36)}_${nextNum}`;
      batch.set(doc(db, 'matches', mId), {
        seasonId: input.season.id,
        matchNumber: nextNum,
        stage: 'group',
        groupName: pair.groupName,
        teamAId: pair.teamAId,
        teamBId: pair.teamBId,
        venue: input.venue.trim().slice(0, 80) || 'CrownPitch Arena',
        oversLimit: input.season.oversPerInnings,
        status: 'scheduled',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      nextNum += 1;
    }
    await batch.commit();

    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: 'GENERATE_FIXTURES',
      entityType: 'season',
      entityId: input.season.id,
      summary: `${pairs.length}টি Group Stage ম্যাচ স্বয়ংক্রিয়ভাবে তৈরি হয়েছে`,
    });

    return pairs.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function generateKnockoutFixtures(input: {
  season: SeasonConfig;
  standings: PointsStandingRow[];
  existingMatches: MatchRecord[];
  format: 'semis' | 'playoffs';
  venue: string;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<number> {
  if (input.standings.length < 2) {
    throw new Error('Knockout তৈরির জন্য কমপক্ষে ২টি দল প্রয়োজন।');
  }
  const path = 'matches';
  let nextNum =
    input.existingMatches.reduce((max, m) => Math.max(max, m.matchNumber), 0) + 1;

  const toCreate: { stage: MatchStage; teamAId: string; teamBId: string }[] = [];
  if (input.format === 'semis' && input.standings.length >= 4) {
    toCreate.push({
      stage: 'semi',
      teamAId: input.standings[0].teamId,
      teamBId: input.standings[3].teamId,
    });
    toCreate.push({
      stage: 'semi',
      teamAId: input.standings[1].teamId,
      teamBId: input.standings[2].teamId,
    });
  } else if (input.format === 'playoffs' && input.standings.length >= 4) {
    toCreate.push({
      stage: 'qualifier',
      teamAId: input.standings[0].teamId,
      teamBId: input.standings[1].teamId,
    });
    toCreate.push({
      stage: 'eliminator',
      teamAId: input.standings[2].teamId,
      teamBId: input.standings[3].teamId,
    });
  } else {
    toCreate.push({
      stage: 'final',
      teamAId: input.standings[0].teamId,
      teamBId: input.standings[1].teamId,
    });
  }

  try {
    const batch = writeBatch(db);
    for (const item of toCreate) {
      const mId = `ko_${Date.now().toString(36)}_${nextNum}`;
      batch.set(doc(db, 'matches', mId), {
        seasonId: input.season.id,
        matchNumber: nextNum,
        stage: item.stage,
        teamAId: item.teamAId,
        teamBId: item.teamBId,
        venue: input.venue.trim().slice(0, 80) || 'CrownPitch Arena',
        oversLimit: input.season.oversPerInnings,
        status: 'scheduled',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      nextNum += 1;
    }
    await batch.commit();

    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: 'GENERATE_KNOCKOUTS',
      entityType: 'season',
      entityId: input.season.id,
      summary: `${toCreate.length}টি Knockout ম্যাচ তৈরি করা হয়েছে`,
    });
    return toCreate.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// --- Phase 5: Live Scoring Lock & Ball-by-Ball ---

export async function claimScorerLock(input: {
  matchId: string;
  uid: string;
  name: string;
  forceOverride: boolean;
}): Promise<void> {
  const matchRef = doc(db, 'matches', input.matchId);
  const path = `matches/${input.matchId}`;
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  try {
    if (isOnline) {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(matchRef);
        if (!snap.exists()) throw new Error('ম্যাচ পাওয়া যায়নি।');
        const data = snap.data() as MatchRecord;
        if (
          !input.forceOverride &&
          data.activeScorerUid &&
          data.activeScorerUid !== input.uid
        ) {
          throw new Error(`এই ম্যাচে ইতোমধ্যে ${data.activeScorerName || 'অন্য স্কোরার'} স্কোরিং করছেন।`);
        }
        tx.update(matchRef, {
          activeScorerUid: input.uid,
          activeScorerName: input.name.slice(0, 80),
          updatedAt: serverTimestamp(),
        });
      });
    } else {
      await updateDoc(matchRef, {
        activeScorerUid: input.uid,
        activeScorerName: input.name.slice(0, 80),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    if (error instanceof Error && !error.message.startsWith('{') && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function releaseScorerLock(matchId: string): Promise<void> {
  const path = `matches/${matchId}`;
  try {
    await updateDoc(doc(db, 'matches', matchId), {
      activeScorerUid: '',
      activeScorerName: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveTossOnly(input: {
  matchId: string;
  seasonId: string;
  tossWinnerTeamId: string;
  tossDecision: 'bat' | 'bowl';
  keepStatusIfLive?: boolean;
}): Promise<void> {
  const path = `matches/${input.matchId}`;
  try {
    const matchSnap = await getDoc(doc(db, 'matches', input.matchId));
    const patch: Record<string, unknown> = {
      tossWinnerTeamId: input.tossWinnerTeamId,
      tossDecision: input.tossDecision,
      updatedAt: serverTimestamp(),
    };
    if (!input.keepStatusIfLive) {
      patch.status = 'toss';
    } else if (matchSnap.exists()) {
      const m = matchSnap.data() as MatchRecord;
      if (m.innings1Summary && (m.innings1Summary.legalBalls || 0) === 0 && (m.innings1Summary.runs || 0) === 0) {
        const batTeamId =
          input.tossDecision === 'bat'
            ? input.tossWinnerTeamId
            : input.tossWinnerTeamId === m.teamAId
              ? m.teamBId
              : m.teamAId;
        const bowlTeamId = batTeamId === m.teamAId ? m.teamBId : m.teamAId;
        const teamsChanged = batTeamId !== m.innings1Summary.battingTeamId;
        patch.innings1Summary = {
          ...m.innings1Summary,
          battingTeamId: batTeamId,
          bowlingTeamId: bowlTeamId,
          ...(teamsChanged ? { strikerId: '', nonStrikerId: '', bowlerId: '' } : {}),
        };
      }
    }
    await updateDoc(doc(db, 'matches', input.matchId), patch);

    try {
      await setDoc(
        doc(db, 'appState', 'current'),
        {
          activeSeasonId: input.seasonId,
          currentMatchId: input.matchId,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch {
      // Moderators cannot write appState/current; live listener already prioritizes active/toss matches
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateActiveCreasePlayers(input: {
  match: MatchRecord;
  inningsNumber: 1 | 2;
  strikerId?: string;
  nonStrikerId?: string;
  bowlerId?: string;
}): Promise<void> {
  const path = `matches/${input.match.id}`;
  const field = input.inningsNumber === 2 ? 'innings2Summary' : 'innings1Summary';
  const existing =
    input.inningsNumber === 2 ? input.match.innings2Summary : input.match.innings1Summary;
  const fallbackBat =
    input.inningsNumber === 1
      ? input.match.tossDecision === 'bowl' && input.match.tossWinnerTeamId
        ? input.match.tossWinnerTeamId === input.match.teamAId
          ? input.match.teamBId
          : input.match.teamAId
        : input.match.tossWinnerTeamId || input.match.teamAId
      : input.match.innings1Summary?.bowlingTeamId || input.match.teamBId;
  const fallbackBowl =
    fallbackBat === input.match.teamAId ? input.match.teamBId : input.match.teamAId;

  const updatedSummary: InningsSummary = {
    battingTeamId: existing?.battingTeamId || fallbackBat,
    bowlingTeamId: existing?.bowlingTeamId || fallbackBowl,
    runs: existing?.runs ?? 0,
    wickets: existing?.wickets ?? 0,
    legalBalls: existing?.legalBalls ?? 0,
    oversText: existing?.oversText || '0.0',
    allOut: existing?.allOut ?? false,
    extras: existing?.extras ?? 0,
    ...(input.strikerId ? { strikerId: input.strikerId } : existing?.strikerId ? { strikerId: existing.strikerId } : {}),
    ...(input.nonStrikerId
      ? { nonStrikerId: input.nonStrikerId }
      : existing?.nonStrikerId
        ? { nonStrikerId: existing.nonStrikerId }
        : {}),
    ...(input.bowlerId ? { bowlerId: input.bowlerId } : existing?.bowlerId ? { bowlerId: existing.bowlerId } : {}),
  };

  try {
    await updateDoc(doc(db, 'matches', input.match.id), {
      [field]: updatedSummary,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveMatchTossAndStart(input: {
  matchId: string;
  tossWinnerTeamId: string;
  tossDecision: 'bat' | 'bowl';
  playingXI_A: string[];
  playingXI_B: string[];
  strikerId: string;
  nonStrikerId: string;
  bowlerId: string;
  seasonId: string;
}): Promise<void> {
  const path = `matches/${input.matchId}`;
  try {
    const matchSnap = await getDoc(doc(db, 'matches', input.matchId));
    if (!matchSnap.exists()) throw new Error('ম্যাচ পাওয়া যায়নি।');
    const m = { id: matchSnap.id, ...(matchSnap.data() as Omit<MatchRecord, 'id'>) };
    const batTeamId =
      input.tossDecision === 'bat'
        ? input.tossWinnerTeamId
        : input.tossWinnerTeamId === m.teamAId
          ? m.teamBId
          : m.teamAId;
    const bowlTeamId = batTeamId === m.teamAId ? m.teamBId : m.teamAId;

    const inn1Summary: InningsSummary = {
      battingTeamId: batTeamId,
      bowlingTeamId: bowlTeamId,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      oversText: '0.0',
      allOut: false,
      extras: 0,
      strikerId: input.strikerId,
      nonStrikerId: input.nonStrikerId,
      bowlerId: input.bowlerId,
    };

    await updateDoc(doc(db, 'matches', input.matchId), {
      tossWinnerTeamId: input.tossWinnerTeamId,
      tossDecision: input.tossDecision,
      playingXI_A: input.playingXI_A,
      playingXI_B: input.playingXI_B,
      currentInnings: 1,
      status: 'live',
      innings1Summary: inn1Summary,
      updatedAt: serverTimestamp(),
    });

    try {
      await setDoc(
        doc(db, 'appState', 'current'),
        {
          activeSeasonId: input.seasonId,
          currentMatchId: input.matchId,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch {
      // Moderators cannot write appState/current; match status='live' auto-surfaces in VisitorView
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function startSecondInnings(input: {
  match: MatchRecord;
  strikerId: string;
  nonStrikerId: string;
  bowlerId: string;
}): Promise<void> {
  const path = `matches/${input.match.id}`;
  const inn1Bat = input.match.innings1Summary?.battingTeamId || input.match.teamAId;
  const inn2Bat = inn1Bat === input.match.teamAId ? input.match.teamBId : input.match.teamAId;
  const inn2Bowl = inn1Bat;

  const inn2Summary: InningsSummary = {
    battingTeamId: inn2Bat,
    bowlingTeamId: inn2Bowl,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    oversText: '0.0',
    allOut: false,
    extras: 0,
    strikerId: input.strikerId,
    nonStrikerId: input.nonStrikerId,
    bowlerId: input.bowlerId,
  };

  try {
    await updateDoc(doc(db, 'matches', input.match.id), {
      currentInnings: 2,
      status: 'live',
      innings2Summary: inn2Summary,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordBallAndSyncSummary(input: {
  match: MatchRecord;
  ball: Omit<BallEventRecord, 'id' | 'createdAt'>;
  nextStrikerId: string;
  nextNonStrikerId: string;
  nextBowlerId: string;
  existingBalls: BallEventRecord[];
  playersById: Map<string, PlayerRecord>;
  nextStatus?: 'live' | 'innings_break' | 'completed';
  winnerTeamId?: string;
  resultText?: string;
}): Promise<void> {
  const ballId = `b_${input.ball.inningsNumber}_${String(input.ball.legalBallNumber).padStart(3, '0')}_${Date.now().toString(36)}`;
  const ballRef = doc(db, 'matches', input.match.id, 'balls', ballId);
  const matchRef = doc(db, 'matches', input.match.id);
  const path = `matches/${input.match.id}/balls/${ballId}`;

  const syntheticBall: BallEventRecord = {
    id: ballId,
    ...input.ball,
  };
  const updatedBalls = [...input.existingBalls, syntheticBall];
  const computed = computeInningsFromBalls(
    input.match,
    input.ball.inningsNumber,
    updatedBalls,
    input.playersById
  );

  const battingXI =
    computed.battingTeamId === input.match.teamAId
      ? input.match.playingXI_A
      : input.match.playingXI_B;
  const maxWickets = Math.max(1, (battingXI?.length || 11) - 1);

  const summary = buildInningsSummary(
    computed,
    maxWickets,
    input.nextStrikerId,
    input.nextNonStrikerId,
    input.nextBowlerId
  );

  try {
    const batch = writeBatch(db);
    batch.set(ballRef, {
      ...input.ball,
      createdAt: serverTimestamp(),
    });

    const matchPatch: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
      [input.ball.inningsNumber === 1 ? 'innings1Summary' : 'innings2Summary']: summary,
    };
    if (input.nextStatus) matchPatch.status = input.nextStatus;
    if (input.winnerTeamId) matchPatch.winnerTeamId = input.winnerTeamId;
    if (input.resultText) matchPatch.resultText = input.resultText.slice(0, 160);

    batch.update(matchRef, matchPatch);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function undoLastBallAndSync(input: {
  match: MatchRecord;
  balls: BallEventRecord[];
  playersById: Map<string, PlayerRecord>;
}): Promise<void> {
  if (input.balls.length === 0) throw new Error('Undo করার মতো কোনো বল নেই।');
  const lastBall = input.balls[input.balls.length - 1];
  const remaining = input.balls.slice(0, -1);

  const computed = computeInningsFromBalls(
    input.match,
    lastBall.inningsNumber,
    remaining,
    input.playersById
  );
  const battingXI =
    computed.battingTeamId === input.match.teamAId
      ? input.match.playingXI_A
      : input.match.playingXI_B;
  const maxWickets = Math.max(1, (battingXI?.length || 11) - 1);

  const summary = buildInningsSummary(
    computed,
    maxWickets,
    lastBall.strikerId,
    lastBall.nonStrikerId,
    lastBall.bowlerId
  );

  const path = `matches/${input.match.id}/balls/${lastBall.id}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'matches', input.match.id, 'balls', lastBall.id));
    batch.update(doc(db, 'matches', input.match.id), {
      status: 'live',
      currentInnings: lastBall.inningsNumber,
      winnerTeamId: '',
      resultText: '',
      [lastBall.inningsNumber === 1 ? 'innings1Summary' : 'innings2Summary']: summary,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function finalizeMatchOutcome(input: {
  matchId: string;
  winnerTeamId?: string;
  resultText: string;
  manOfTheMatchPlayerId?: string;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<void> {
  const path = `matches/${input.matchId}`;
  try {
    await updateDoc(doc(db, 'matches', input.matchId), {
      status: 'completed',
      resultText: input.resultText.slice(0, 160),
      ...(input.winnerTeamId ? { winnerTeamId: input.winnerTeamId } : {}),
      ...(input.manOfTheMatchPlayerId ? { manOfTheMatchPlayerId: input.manOfTheMatchPlayerId } : {}),
      updatedAt: serverTimestamp(),
    });

    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: 'COMPLETE_MATCH',
      entityType: 'match',
      entityId: input.matchId,
      summary: `ম্যাচ সম্পন্ন: ${input.resultText}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchSeasonArchives(): Promise<SeasonArchiveDoc[]> {
  const path = 'seasonArchives';
  try {
    const q = query(collection(db, path), orderBy('year', 'desc'), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<SeasonArchiveDoc, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function archiveSeasonToFirestore(input: {
  season: SeasonConfig;
  championTeamId?: string;
  runnerUpTeamId?: string;
  mvpPlayerId?: string;
  orangeCapPlayerId?: string;
  purpleCapPlayerId?: string;
  standingsSnapshot: PointsStandingRow[];
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<void> {
  const path = `seasonArchives/${input.season.id}`;
  try {
    await setDoc(doc(db, 'seasonArchives', input.season.id), {
      seasonName: input.season.name,
      year: input.season.year,
      ...(input.championTeamId ? { championTeamId: input.championTeamId } : {}),
      ...(input.runnerUpTeamId ? { runnerUpTeamId: input.runnerUpTeamId } : {}),
      ...(input.mvpPlayerId ? { mvpPlayerId: input.mvpPlayerId } : {}),
      ...(input.orangeCapPlayerId ? { orangeCapPlayerId: input.orangeCapPlayerId } : {}),
      ...(input.purpleCapPlayerId ? { purpleCapPlayerId: input.purpleCapPlayerId } : {}),
      standingsSnapshot: input.standingsSnapshot.slice(0, 20),
      completedAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'seasons', input.season.id), {
      status: 'completed',
      updatedAt: serverTimestamp(),
    });

    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: 'ARCHIVE_SEASON',
      entityType: 'season',
      entityId: input.season.id,
      summary: `${input.season.name} সিজন আর্কাইভ করা হয়েছে`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
