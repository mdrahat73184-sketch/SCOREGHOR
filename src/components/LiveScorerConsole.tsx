import React, { useEffect, useMemo, useRef, useState } from 'react';
import { collection, doc, onSnapshot, orderBy, query } from 'firebase/firestore';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeftRight,
  Award,
  Check,
  Coins,
  Lock,
  Radio,
  RotateCcw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  claimScorerLock,
  finalizeMatchOutcome,
  recordBallAndSyncSummary,
  saveMatchTossAndStart,
  saveTossOnly,
  startSecondInnings,
  undoLastBallAndSync,
  updateActiveCreasePlayers,
} from '../services/matchService';
import {
  BallEventRecord,
  DismissalType,
  ExtrasType,
  MatchRecord,
  PlayerRecord,
  SeasonConfig,
  StaffRoleType,
  TeamRecord,
} from '../types/npl';
import {
  calcRunRate,
  computeInningsFromBalls,
  formatBallBadge,
  recommendManOfTheMatch,
  resolveInningsTeams,
} from '../utils/cricketStats';

interface LiveScorerConsoleProps {
  season: SeasonConfig;
  teams: TeamRecord[];
  players: PlayerRecord[];
  matches: MatchRecord[];
  initialMatchId?: string;
  onReload: () => Promise<void>;
}

const DISMISSAL_TYPES: DismissalType[] = [
  'Bowled',
  'Caught',
  'LBW',
  'Run Out',
  'Stumped',
  'Hit Wicket',
  'Retired Hurt',
];

type ScorerGlowKind = 'four' | 'six' | 'wicket' | 'special' | null;

export const LiveScorerConsole: React.FC<LiveScorerConsoleProps> = ({
  season,
  teams,
  players,
  matches,
  initialMatchId,
  onReload,
}) => {
  const { user, role, effectiveDisplayName } = useAuth();
  const { t } = useLanguage();
  const isAdmin = role === 'super_admin' || role === 'admin';

  const [selectedMatchId, setSelectedMatchId] = useState(
    initialMatchId || matches.find((m) => m.status !== 'completed')?.id || matches[0]?.id || ''
  );
  const [liveMatch, setLiveMatch] = useState<MatchRecord | null>(null);
  const [balls, setBalls] = useState<BallEventRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Subtle Pulse & Glow state for Scorer Live Card
  const [scoreGlow, setScoreGlow] = useState<ScorerGlowKind>(null);
  const [scoreCueLabel, setScoreCueLabel] = useState<string | null>(null);
  const hasInitBallsRef = useRef(false);
  const lastBallIdRef = useRef<string | null>(null);
  const glowTimerRef = useRef<number | null>(null);

  // Toss & XI Setup
  const [tossWinnerId, setTossWinnerId] = useState('');
  const [tossDecision, setTossDecision] = useState<'bat' | 'bowl'>('bat');
  const [tossEditOpen, setTossEditOpen] = useState(false);
  const [xiA, setXiA] = useState<string[]>([]);
  const [xiB, setXiB] = useState<string[]>([]);
  const [openStriker, setOpenStriker] = useState('');
  const [openNonStriker, setOpenNonStriker] = useState('');
  const [openBowler, setOpenBowler] = useState('');

  // Active Crease State
  const [strikerId, setStrikerId] = useState('');
  const [nonStrikerId, setNonStrikerId] = useState('');
  const [bowlerId, setBowlerId] = useState('');
  const lastSyncedCreaseKeyRef = useRef('');

  // Extras / Wicket modal
  const [extrasModalType, setExtrasModalType] = useState<ExtrasType | null>(null);
  const [wicketModalOpen, setWicketModalOpen] = useState(false);
  const [dismissalType, setDismissalType] = useState<DismissalType>('Caught');
  const [dismissedId, setDismissedId] = useState('');
  const [fielderId, setFielderId] = useState('');
  const [nextBatterId, setNextBatterId] = useState('');
  const [motmPlayerId, setMotmPlayerId] = useState('');
  const [showAllPoolInSetup, setShowAllPoolInSetup] = useState(false);

  // Keep selectedMatchId valid as matches load/update
  useEffect(() => {
    if (initialMatchId && matches.some((m) => m.id === initialMatchId)) {
      setSelectedMatchId(initialMatchId);
      return;
    }
    if (!selectedMatchId || !matches.some((m) => m.id === selectedMatchId)) {
      const next = matches.find((m) => m.status !== 'completed') || matches[0];
      if (next) setSelectedMatchId(next.id);
    }
  }, [initialMatchId, matches, selectedMatchId]);

  const triggerGlow = (kind: ScorerGlowKind, label: string) => {
    if (glowTimerRef.current) window.clearTimeout(glowTimerRef.current);
    setScoreGlow(kind);
    setScoreCueLabel(label);
    glowTimerRef.current = window.setTimeout(() => {
      setScoreGlow(null);
      setScoreCueLabel(null);
    }, 2400);
  };

  useEffect(() => {
    hasInitBallsRef.current = false;
    lastBallIdRef.current = null;
    lastSyncedCreaseKeyRef.current = '';
    setOpenStriker('');
    setOpenNonStriker('');
    setOpenBowler('');

    if (!selectedMatchId) {
      setLiveMatch(null);
      setBalls([]);
      return;
    }
    const mPath = `matches/${selectedMatchId}`;
    const unsubMatch = onSnapshot(
      doc(db, 'matches', selectedMatchId),
      (snap) => {
        if (snap.exists()) {
          const data = { id: snap.id, ...(snap.data() as Omit<MatchRecord, 'id'>) };
          setLiveMatch(data);
          const activeSum = data.currentInnings === 2 ? data.innings2Summary : data.innings1Summary;
          const syncKey = `${data.id}_${data.currentInnings || 1}_${activeSum?.legalBalls ?? -1}_${activeSum?.strikerId || ''}_${activeSum?.nonStrikerId || ''}_${activeSum?.bowlerId || ''}`;
          if (syncKey !== lastSyncedCreaseKeyRef.current) {
            lastSyncedCreaseKeyRef.current = syncKey;
            if (activeSum?.strikerId) setStrikerId(activeSum.strikerId);
            if (activeSum?.nonStrikerId) setNonStrikerId(activeSum.nonStrikerId);
            if (activeSum?.bowlerId) setBowlerId(activeSum.bowlerId);
          }
        } else {
          setLiveMatch(null);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, mPath)
    );

    const bPath = `matches/${selectedMatchId}/balls`;
    const unsubBalls = onSnapshot(
      query(collection(db, 'matches', selectedMatchId, 'balls'), orderBy('createdAt', 'asc')),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<BallEventRecord, 'id'>),
        }));
        const latest = list[list.length - 1];
        if (hasInitBallsRef.current && latest && latest.id !== lastBallIdRef.current) {
          const badge = formatBallBadge(latest);
          if (badge.kind === 'wicket') {
            triggerGlow('wicket', 'WICKET');
          } else if (badge.kind === 'six') {
            triggerGlow('six', latest.extrasType === 'noball' ? badge.label : '6');
          } else if (badge.kind === 'four') {
            triggerGlow('four', latest.extrasType === 'noball' ? badge.label : '4');
          } else if (
            badge.kind === 'wide' ||
            badge.kind === 'noball' ||
            badge.kind === 'extra'
          ) {
            triggerGlow('special', badge.label);
          }
        }
        hasInitBallsRef.current = true;
        if (latest) lastBallIdRef.current = latest.id;
        setBalls(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, bPath)
    );

    return () => {
      unsubMatch();
      unsubBalls();
    };
  }, [selectedMatchId]);

  const playersById = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const teamA = useMemo(
    () => teams.find((t) => t.id === liveMatch?.teamAId) || null,
    [teams, liveMatch?.teamAId]
  );
  const teamB = useMemo(
    () => teams.find((t) => t.id === liveMatch?.teamBId) || null,
    [teams, liveMatch?.teamBId]
  );
  const squadA = useMemo(
    () => players.filter((p) => p.teamId === liveMatch?.teamAId),
    [players, liveMatch?.teamAId]
  );
  const squadB = useMemo(
    () => players.filter((p) => p.teamId === liveMatch?.teamBId),
    [players, liveMatch?.teamBId]
  );

  // Sync Toss winner & Playing XI defaults when switching matches or squads load cleanly
  useEffect(() => {
    if (!liveMatch) return;
    setTossWinnerId((prev) => liveMatch.tossWinnerTeamId || prev || liveMatch.teamAId);
    if (liveMatch.tossDecision) setTossDecision(liveMatch.tossDecision);
  }, [liveMatch?.id, liveMatch?.tossWinnerTeamId, liveMatch?.tossDecision, liveMatch?.teamAId]);

  useEffect(() => {
    if (!liveMatch) return;
    if (liveMatch.playingXI_A && liveMatch.playingXI_A.length > 0) {
      setXiA(liveMatch.playingXI_A);
    } else if (squadA.length > 0) {
      setXiA(squadA.slice(0, 15).map((p) => p.id));
    } else {
      setXiA([]);
    }
  }, [liveMatch?.id, liveMatch?.playingXI_A, squadA]);

  useEffect(() => {
    if (!liveMatch) return;
    if (liveMatch.playingXI_B && liveMatch.playingXI_B.length > 0) {
      setXiB(liveMatch.playingXI_B);
    } else if (squadB.length > 0) {
      setXiB(squadB.slice(0, 15).map((p) => p.id));
    } else {
      setXiB([]);
    }
  }, [liveMatch?.id, liveMatch?.playingXI_B, squadB]);

  const currentInningsNum: 1 | 2 = liveMatch?.currentInnings === 2 ? 2 : 1;

  const computed = useMemo(() => {
    if (!liveMatch) return null;
    return computeInningsFromBalls(liveMatch, currentInningsNum, balls, playersById);
  }, [liveMatch, currentInningsNum, balls, playersById]);

  const motmRecommendation = useMemo(() => {
    if (!liveMatch) return null;
    return recommendManOfTheMatch(liveMatch, balls, playersById);
  }, [liveMatch, balls, playersById]);

  // Never let an empty array `[]` shadow the team squad!
  const battingXIPlayers = useMemo(() => {
    if (!liveMatch || !computed) return [];
    const savedXI =
      computed.battingTeamId === liveMatch.teamAId
        ? liveMatch.playingXI_A
        : liveMatch.playingXI_B;
    const fallbackSquad =
      computed.battingTeamId === liveMatch.teamAId ? squadA : squadB;
    const ids =
      savedXI && savedXI.length > 0 ? savedXI : fallbackSquad.map((p) => p.id);
    const resolved = ids
      .map((id) => playersById.get(id))
      .filter((p): p is PlayerRecord => Boolean(p));
    return resolved.length > 0 ? resolved : fallbackSquad;
  }, [liveMatch, computed, squadA, squadB, playersById]);

  const bowlingXIPlayers = useMemo(() => {
    if (!liveMatch || !computed) return [];
    const savedXI =
      computed.bowlingTeamId === liveMatch.teamAId
        ? liveMatch.playingXI_A
        : liveMatch.playingXI_B;
    const fallbackSquad =
      computed.bowlingTeamId === liveMatch.teamAId ? squadA : squadB;
    const ids =
      savedXI && savedXI.length > 0 ? savedXI : fallbackSquad.map((p) => p.id);
    const resolved = ids
      .map((id) => playersById.get(id))
      .filter((p): p is PlayerRecord => Boolean(p));
    return resolved.length > 0 ? resolved : fallbackSquad;
  }, [liveMatch, computed, squadA, squadB, playersById]);

  // Other season players fallback in case a team doesn't have enough players assigned yet
  const otherSeasonBatters = useMemo(() => {
    const xiSet = new Set(battingXIPlayers.map((p) => p.id));
    return players.filter((p) => !xiSet.has(p.id));
  }, [players, battingXIPlayers]);

  const otherSeasonBowlers = useMemo(() => {
    const xiSet = new Set(bowlingXIPlayers.map((p) => p.id));
    return players.filter((p) => !xiSet.has(p.id));
  }, [players, bowlingXIPlayers]);

  const allAvailableBatOptions = useMemo(() => {
    if (battingXIPlayers.length >= 2 && !showAllPoolInSetup) return battingXIPlayers;
    return [...battingXIPlayers, ...otherSeasonBatters];
  }, [battingXIPlayers, otherSeasonBatters, showAllPoolInSetup]);

  const allAvailableBowlOptions = useMemo(() => {
    if (bowlingXIPlayers.length >= 1 && !showAllPoolInSetup) return bowlingXIPlayers;
    return [...bowlingXIPlayers, ...otherSeasonBowlers];
  }, [bowlingXIPlayers, otherSeasonBowlers, showAllPoolInSetup]);

  // Auto-populate valid striker/non-striker/bowler if currently empty during live match
  useEffect(() => {
    if (!liveMatch || liveMatch.status !== 'live') return;
    const poolBat = battingXIPlayers.length >= 2 ? battingXIPlayers : players;
    const poolBowl = bowlingXIPlayers.length >= 1 ? bowlingXIPlayers : players;
    if (!strikerId && poolBat[0]) {
      setStrikerId(poolBat[0].id);
    }
    if (!nonStrikerId && poolBat.length > 1) {
      const alt = poolBat.find((p) => p.id !== (strikerId || poolBat[0]?.id));
      if (alt) setNonStrikerId(alt.id);
    }
    if (!bowlerId && poolBowl[0]) {
      setBowlerId(poolBowl[0].id);
    }
  }, [liveMatch?.status, liveMatch?.id, battingXIPlayers, bowlingXIPlayers, players, strikerId, nonStrikerId, bowlerId]);

  const isLockOwner = Boolean(
    user && liveMatch?.activeScorerUid && liveMatch.activeScorerUid === user.uid
  );
  const canScore = Boolean(liveMatch && (isLockOwner || (isAdmin && !liveMatch.activeScorerUid)));

  const handleClaimLock = async (forceOverride = false) => {
    if (!liveMatch || !user) return;
    setBusy(true);
    setMsg(null);
    try {
      await claimScorerLock({
        matchId: liveMatch.id,
        uid: user.uid,
        name: effectiveDisplayName || 'Scorer',
        forceOverride,
      });
      setMsg({ type: 'ok', text: t('লাইভ স্কোরিং দায়িত্ব গ্রহণ করা হয়েছে।', 'Live scoring lock claimed.') });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : t('লক নিতে ব্যর্থ।', 'Failed to claim lock.') });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTossOnly = async () => {
    if (!liveMatch || !user) return;
    const winnerId = tossWinnerId || liveMatch.teamAId;
    setBusy(true);
    setMsg(null);
    try {
      if (!liveMatch.activeScorerUid) {
        await claimScorerLock({
          matchId: liveMatch.id,
          uid: user.uid,
          name: effectiveDisplayName || 'Scorer',
          forceOverride: false,
        });
      }
      await saveTossOnly({
        matchId: liveMatch.id,
        seasonId: season.id,
        tossWinnerTeamId: winnerId,
        tossDecision,
        keepStatusIfLive: liveMatch.status === 'live',
      });
      const winTeam = teams.find((t) => t.id === winnerId);
      setTossEditOpen(false);
      setMsg({
        type: 'ok',
        text: t(
          `টস সম্পন্ন: ${winTeam?.name || 'Team'} টসে জিতে প্রথমে ${
            tossDecision === 'bat' ? 'ব্যাটিং (Bat)' : 'বোলিং (Bowl)'
          } নিয়েছে — ভিজিটর স্ক্রিনে লাইভ হয়েছে!`,
          `Toss saved: ${winTeam?.name || 'Team'} won the toss and elected to ${tossDecision} — now live for visitors.`
        ),
      });
      await onReload();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : t('টস সেভ করতে ব্যর্থ।', 'Failed to save toss.') });
    } finally {
      setBusy(false);
    }
  };

  // Setup lists for Toss / Innings 2
  const innTeamsOrder = liveMatch
    ? resolveInningsTeams({
        ...liveMatch,
        tossWinnerTeamId: tossWinnerId || liveMatch.teamAId,
        tossDecision,
      })
    : null;

  const setupBatPlayers = useMemo(() => {
    if (!liveMatch) return [];
    if (liveMatch.status === 'innings_break') {
      const batTeamId =
        liveMatch.innings1Summary?.bowlingTeamId ||
        (liveMatch.innings1Summary?.battingTeamId === liveMatch.teamAId
          ? liveMatch.teamBId
          : liveMatch.teamAId);
      const savedXI =
        batTeamId === liveMatch.teamAId ? liveMatch.playingXI_A : liveMatch.playingXI_B;
      const fallback = batTeamId === liveMatch.teamAId ? squadA : squadB;
      const list =
        savedXI && savedXI.length > 0
          ? savedXI.map((id) => playersById.get(id)).filter((p): p is PlayerRecord => Boolean(p))
          : fallback;
      return list.length >= 2 ? list : players;
    }
    const isTeamA = innTeamsOrder?.inn1BatTeamId === liveMatch.teamAId;
    const chosenIds = isTeamA ? xiA : xiB;
    const fallback = isTeamA ? squadA : squadB;
    const list =
      chosenIds.length > 0 ? fallback.filter((p) => chosenIds.includes(p.id)) : fallback;
    if (list.length >= 2 && !showAllPoolInSetup) return list;
    return list.length > 0 ? list : players;
  }, [liveMatch, innTeamsOrder, xiA, xiB, squadA, squadB, playersById, players, showAllPoolInSetup]);

  const setupBowlPlayers = useMemo(() => {
    if (!liveMatch) return [];
    if (liveMatch.status === 'innings_break') {
      const bowlTeamId = liveMatch.innings1Summary?.battingTeamId || liveMatch.teamAId;
      const savedXI =
        bowlTeamId === liveMatch.teamAId ? liveMatch.playingXI_A : liveMatch.playingXI_B;
      const fallback = bowlTeamId === liveMatch.teamAId ? squadA : squadB;
      const list =
        savedXI && savedXI.length > 0
          ? savedXI.map((id) => playersById.get(id)).filter((p): p is PlayerRecord => Boolean(p))
          : fallback;
      return list.length >= 1 ? list : players;
    }
    const isTeamA = innTeamsOrder?.inn1BowlTeamId === liveMatch.teamAId;
    const chosenIds = isTeamA ? xiA : xiB;
    const fallback = isTeamA ? squadA : squadB;
    const list =
      chosenIds.length > 0 ? fallback.filter((p) => chosenIds.includes(p.id)) : fallback;
    if (list.length >= 1 && !showAllPoolInSetup) return list;
    return list.length > 0 ? list : players;
  }, [liveMatch, innTeamsOrder, xiA, xiB, squadA, squadB, playersById, players, showAllPoolInSetup]);

  // Keep Opening Striker / Non-Striker / Bowler selections valid when teams/toss change
  useEffect(() => {
    if (!liveMatch) return;
    if (
      liveMatch.status !== 'scheduled' &&
      liveMatch.status !== 'toss' &&
      liveMatch.status !== 'innings_break'
    ) {
      return;
    }
    const batIds = new Set(setupBatPlayers.map((p) => p.id));
    const bowlIds = new Set(setupBowlPlayers.map((p) => p.id));
    const nextS = openStriker && batIds.has(openStriker) ? openStriker : setupBatPlayers[0]?.id || '';
    const nextNS =
      openNonStriker && batIds.has(openNonStriker) && openNonStriker !== nextS
        ? openNonStriker
        : setupBatPlayers.find((p) => p.id !== nextS)?.id || '';
    const nextB = openBowler && bowlIds.has(openBowler) ? openBowler : setupBowlPlayers[0]?.id || '';
    if (nextS !== openStriker) setOpenStriker(nextS);
    if (nextNS !== openNonStriker) setOpenNonStriker(nextNS);
    if (nextB !== openBowler) setOpenBowler(nextB);
  }, [
    liveMatch?.id,
    liveMatch?.status,
    setupBatPlayers,
    setupBowlPlayers,
    openStriker,
    openNonStriker,
    openBowler,
  ]);

  const handleStartMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveMatch || !user) return;
    if (!openStriker || !openNonStriker || openStriker === openNonStriker || !openBowler) {
      setMsg({
        type: 'err',
        text: t(
          'সঠিক Opening Striker, Non-Striker (ভিন্ন ২ জন) এবং Bowler নির্বাচন করুন।',
          'Please select valid distinct Opening Striker, Non-Striker, and Bowler.'
        ),
      });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      if (!liveMatch.activeScorerUid) {
        await claimScorerLock({
          matchId: liveMatch.id,
          uid: user.uid,
          name: effectiveDisplayName || 'Scorer',
          forceOverride: false,
        });
      }
      const effectiveXiA = xiA.length > 0 ? xiA : squadA.map((p) => p.id);
      const effectiveXiB = xiB.length > 0 ? xiB : squadB.map((p) => p.id);

      await saveMatchTossAndStart({
        matchId: liveMatch.id,
        tossWinnerTeamId: tossWinnerId || liveMatch.teamAId,
        tossDecision,
        playingXI_A: effectiveXiA,
        playingXI_B: effectiveXiB,
        strikerId: openStriker,
        nonStrikerId: openNonStriker,
        bowlerId: openBowler,
        seasonId: season.id,
      });
      setStrikerId(openStriker);
      setNonStrikerId(openNonStriker);
      setBowlerId(openBowler);
      await onReload();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : t('ম্যাচ শুরু ব্যর্থ।', 'Failed to start match.') });
    } finally {
      setBusy(false);
    }
  };

  const handleStartSecondInnings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveMatch) return;
    if (!openStriker || !openNonStriker || openStriker === openNonStriker || !openBowler) {
      setMsg({
        type: 'err',
        text: t('২য় ইনিংসের Striker, Non-Striker এবং Bowler দিন।', 'Select Striker, Non-Striker, and Bowler for 2nd innings.'),
      });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      await startSecondInnings({
        match: liveMatch,
        strikerId: openStriker,
        nonStrikerId: openNonStriker,
        bowlerId: openBowler,
      });
      setStrikerId(openStriker);
      setNonStrikerId(openNonStriker);
      setBowlerId(openBowler);
      await onReload();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : t('২য় ইনিংস শুরু ব্যর্থ।', 'Failed to start 2nd innings.') });
    } finally {
      setBusy(false);
    }
  };

  const handleCreaseChange = (next: {
    striker?: string;
    nonStriker?: string;
    bowler?: string;
  }) => {
    const nextS = next.striker !== undefined ? next.striker : strikerId;
    const nextNS = next.nonStriker !== undefined ? next.nonStriker : nonStrikerId;
    const nextB = next.bowler !== undefined ? next.bowler : bowlerId;

    if (next.striker !== undefined) setStrikerId(nextS);
    if (next.nonStriker !== undefined) setNonStrikerId(nextNS);
    if (next.bowler !== undefined) setBowlerId(nextB);

    if (liveMatch && liveMatch.status === 'live') {
      void updateActiveCreasePlayers({
        match: liveMatch,
        inningsNumber: currentInningsNum,
        strikerId: nextS || undefined,
        nonStrikerId: nextNS || undefined,
        bowlerId: nextB || undefined,
      }).catch(() => undefined);
    }
  };

  const submitBall = async (opts: {
    runsBat: number;
    extrasType: ExtrasType;
    extrasRuns: number;
    isWicket: boolean;
    dType?: DismissalType;
    dPlayerId?: string;
    fId?: string;
    replacementBatterId?: string;
  }) => {
    if (!liveMatch || !computed || !user) return;
    if (!strikerId || !nonStrikerId || !bowlerId) {
      setMsg({
        type: 'err',
        text: t(
          'দয়া করে উপরে Striker, Non-Striker এবং Bowler নির্বাচন করুন।',
          'Please select Striker, Non-Striker, and Bowler above.'
        ),
      });
      return;
    }

    const isLegal = opts.extrasType !== 'wide' && opts.extrasType !== 'noball';
    const nextLegalCount = computed.legalBalls + (isLegal ? 1 : 0);
    const overNum = Math.floor(computed.legalBalls / 6);
    const ballInOver = (computed.legalBalls % 6) + (isLegal ? 1 : 0);
    const totalRuns = opts.runsBat + opts.extrasRuns;

    let nextS = strikerId;
    let nextNS = nonStrikerId;

    if (opts.isWicket && opts.replacementBatterId) {
      if ((opts.dPlayerId || strikerId) === strikerId) {
        nextS = opts.replacementBatterId;
      } else {
        nextNS = opts.replacementBatterId;
      }
    } else {
      const runningRuns =
        opts.extrasType === 'wide' || opts.extrasType === 'noball'
          ? Math.max(0, totalRuns - 1)
          : totalRuns;
      if (runningRuns % 2 === 1) {
        [nextS, nextNS] = [nextNS, nextS];
      }
    }

    if (isLegal && nextLegalCount % 6 === 0) {
      [nextS, nextNS] = [nextNS, nextS];
    }

    const maxBalls = liveMatch.oversLimit * 6;
    const maxWickets = Math.max(1, battingXIPlayers.length - 1);
    const nextWickets = computed.wickets + (opts.isWicket && opts.dType !== 'Retired Hurt' ? 1 : 0);
    const nextTotal = computed.runs + totalRuns;

    let nextStatus: 'live' | 'innings_break' | 'completed' | undefined;
    let winnerTeamId: string | undefined;
    let resultText: string | undefined;

    if (currentInningsNum === 1) {
      if (nextLegalCount >= maxBalls || nextWickets >= maxWickets) {
        nextStatus = 'innings_break';
      }
    } else {
      const target = (liveMatch.innings1Summary?.runs || 0) + 1;
      const chasingTeam = teams.find((t) => t.id === computed.battingTeamId);
      const defendingTeam = teams.find((t) => t.id === computed.bowlingTeamId);

      if (nextTotal >= target) {
        nextStatus = 'completed';
        winnerTeamId = computed.battingTeamId;
        const wktsLeft = Math.max(1, maxWickets - nextWickets);
        resultText = `${chasingTeam?.name || 'Batting Team'} won by ${wktsLeft} wickets`;
      } else if (nextLegalCount >= maxBalls || nextWickets >= maxWickets) {
        nextStatus = 'completed';
        if (nextTotal === target - 1) {
          resultText = 'Match Tied';
        } else {
          winnerTeamId = computed.bowlingTeamId;
          const runMargin = target - 1 - nextTotal;
          resultText = `${defendingTeam?.name || 'Bowling Team'} won by ${runMargin} runs`;
        }
      }
    }

    setBusy(true);
    setMsg(null);
    try {
      await recordBallAndSyncSummary({
        match: liveMatch,
        ball: {
          inningsNumber: currentInningsNum,
          overNumber: overNum,
          ballInOver,
          legalBallNumber: nextLegalCount,
          strikerId,
          nonStrikerId,
          bowlerId,
          runsBat: opts.runsBat,
          extrasType: opts.extrasType,
          extrasRuns: opts.extrasRuns,
          totalRuns,
          isLegalDelivery: isLegal,
          isWicket: opts.isWicket,
          ...(opts.dType ? { dismissalType: opts.dType } : {}),
          ...(opts.dPlayerId ? { dismissedPlayerId: opts.dPlayerId } : {}),
          ...(opts.fId ? { fielderId: opts.fId } : {}),
          isFour: opts.runsBat === 4,
          isSix: opts.runsBat === 6,
          createdByUid: user.uid,
        },
        nextStrikerId: nextS,
        nextNonStrikerId: nextNS,
        nextBowlerId: bowlerId,
        existingBalls: balls,
        playersById,
        nextStatus,
        winnerTeamId,
        resultText,
      });

      setStrikerId(nextS);
      setNonStrikerId(nextNS);
      if (isLegal && nextLegalCount % 6 === 0 && !nextStatus) {
        setMsg({
          type: 'ok',
          text: t(
            `ওভার ${overNum + 1} শেষ! পরবর্তী বোলার নির্বাচন করুন।`,
            `Over ${overNum + 1} complete! Please select the next bowler.`
          ),
        });
      }
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : t('বল সেভ করতে ব্যর্থ।', 'Failed to record ball.') });
    } finally {
      setBusy(false);
    }
  };

  const handleUndoBall = async () => {
    if (!liveMatch) return;
    setBusy(true);
    setMsg(null);
    try {
      await undoLastBallAndSync({ match: liveMatch, balls, playersById });
      setMsg({ type: 'ok', text: t('সর্বশেষ বল Undo করা হয়েছে।', 'Last ball undone.') });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : t('Undo ব্যর্থ।', 'Undo failed.') });
    } finally {
      setBusy(false);
    }
  };

  const availableNextBatters = computed
    ? allAvailableBatOptions.filter(
        (p) => !computed.dismissedIds.has(p.id) && p.id !== strikerId && p.id !== nonStrikerId
      )
    : [];

  const glowClass =
    scoreGlow === 'wicket'
      ? 'live-glow-wicket'
      : scoreGlow === 'six'
        ? 'live-glow-six'
        : scoreGlow === 'four'
          ? 'live-glow-four'
          : scoreGlow === 'special'
            ? 'live-glow-special'
            : '';

  const showTossAndSetupView =
    liveMatch && (liveMatch.status === 'scheduled' || liveMatch.status === 'toss');

  // Allow scorer to access Toss & Start even before clicking lock if no one else holds the lock
  const canOperateUnclaimedSetup = Boolean(
    liveMatch && !liveMatch.activeScorerUid && showTossAndSetupView
  );

  return (
    <div className="mt-6 space-y-5">
      {/* Match Picker & Active Scorer Lock Bar */}
      <div className="broadcast-surface flex flex-wrap items-center justify-between gap-4 rounded-2xl p-4">
        <div className="flex items-center gap-3">
          <Radio className="h-5 w-5 text-teal-400" />
          <select
            value={selectedMatchId}
            onChange={(e) => setSelectedMatchId(e.target.value)}
            className="min-h-[42px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm font-medium text-slate-100"
          >
            <option value="">{t('ম্যাচ নির্বাচন করুন', 'Select Match')}</option>
            {matches.map((m) => {
              const tA = teams.find((tm) => tm.id === m.teamAId);
              const tB = teams.find((tm) => tm.id === m.teamBId);
              return (
                <option key={m.id} value={m.id}>
                  Match #{m.matchNumber}: {tA?.shortName || m.teamAId} vs {tB?.shortName || m.teamBId} ({m.status})
                </option>
              );
            })}
          </select>
        </div>

        {liveMatch && (
          <div className="flex flex-wrap items-center gap-2">
            {liveMatch.activeScorerUid ? (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Lock className="h-4 w-4 text-amber-400" />
                <span className="text-slate-300">
                  {t('ম্যাচ স্কোরার', 'Match Scorer')}: <strong>{liveMatch.activeScorerName}</strong>
                </span>
                {liveMatch.status !== 'completed' && !isLockOwner && isAdmin && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleClaimLock(true)}
                    className="min-h-[38px] rounded-xl bg-amber-500 px-3 text-xs font-bold text-slate-950"
                  >
                    {t('Admin দায়িত্ব নিন', 'Admin Take Over')}
                  </button>
                )}
              </div>
            ) : liveMatch.status !== 'completed' ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleClaimLock(false)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-teal-600 px-4 text-xs font-semibold text-white hover:bg-teal-500"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>{t('স্কোরিং দায়িত্ব নিন', 'Claim Scoring Lock')}</span>
              </button>
            ) : null}
          </div>
        )}
      </div>

      {msg && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            msg.type === 'ok'
              ? 'border-teal-500/40 bg-teal-950/50 text-teal-200'
              : 'border-rose-500/40 bg-rose-950/50 text-rose-200'
          }`}
        >
          {msg.text}
        </div>
      )}

      {!liveMatch ? (
        <div className="broadcast-surface rounded-2xl p-8 text-center text-sm text-slate-400">
          {t('স্কোরিং শুরু করতে একটি ম্যাচ নির্বাচন করুন।', 'Select a match to begin scoring.')}
        </div>
      ) : !canScore && !canOperateUnclaimedSetup ? (
        <div className="broadcast-surface rounded-2xl p-8 text-center space-y-3">
          <p className="text-base font-semibold text-slate-200">
            {t(
              'স্কোরিং করার আগে "স্কোরিং দায়িত্ব নিন" বাটনে ক্লিক করুন',
              'Click "Claim Scoring Lock" before updating scores'
            )}
          </p>
          <p className="text-xs text-slate-400">
            {t(
              'প্রতি ম্যাচে একসাথে শুধুমাত্র একজন সক্রিয় স্কোরার বল আপডেট করতে পারেন।',
              'Only one active scorer per match can update balls at a time.'
            )}
          </p>
          {!liveMatch.activeScorerUid && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleClaimLock(false)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-teal-600 px-5 text-xs font-bold text-white hover:bg-teal-500"
            >
              <Lock className="h-4 w-4" />
              <span>{t('এখনই স্কোরিং দায়িত্ব নিন', 'Claim Scoring Lock Now')}</span>
            </button>
          )}
        </div>
      ) : showTossAndSetupView ? (
        /* TOSS & PLAYING XI SETUP */
        <form
          onSubmit={(e) => void handleStartMatch(e)}
          className="broadcast-surface rounded-2xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-bold text-slate-100">
                {t('১. টস (Toss) ও ২. Playing XI নির্বাচন', '1. Toss & 2. Playing XI Setup')}
              </h3>
              <p className="text-xs text-slate-400">
                {t(
                  'টস জয়ী দল এবং অধিনায়ক ব্যাটিং না বোলিং নিয়েছেন তা সিলেক্ট করে টস ব্রডকাস্ট করুন',
                  'Select the toss winner and captain decision (Bat/Bowl) to broadcast the toss'
                )}
              </p>
            </div>
            {liveMatch.tossWinnerTeamId && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-teal-500/40 bg-teal-950/50 px-3 py-1.5 text-xs font-semibold text-teal-200">
                <Coins className="h-3.5 w-3.5 text-amber-300" />
                <span>
                  {t('টস', 'Toss')}: {teams.find((tm) => tm.id === liveMatch.tossWinnerTeamId)?.shortName} (
                  {liveMatch.tossDecision === 'bowl' ? 'Bowl' : 'Bat'})
                </span>
              </span>
            )}
          </div>

          {/* One-Tap Quick Toss Selector */}
          <div className="space-y-4 rounded-xl border border-amber-500/35 bg-[#070F1E]/85 p-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-amber-300">
                  {t('টস জয়ী দল (Toss Winner)', 'Toss Winner')}
                </label>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {[
                    { id: liveMatch.teamAId, team: teamA, fallback: 'Team A' },
                    { id: liveMatch.teamBId, team: teamB, fallback: 'Team B' },
                  ].map((item) => {
                    const active = (tossWinnerId || liveMatch.teamAId) === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setTossWinnerId(item.id)}
                        className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                          active
                            ? 'border-amber-400 bg-amber-500/20 text-white'
                            : 'border-slate-700 bg-[#0D1B2E] text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        {item.team?.name || item.fallback}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-teal-300">
                  {t('অধিনায়কের সিদ্ধান্ত (Captain Choice)', 'Captain Decision')}
                </label>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {(
                    [
                      { val: 'bat', label: t('প্রথমে ব্যাটিং (Bat)', 'Bat First') },
                      { val: 'bowl', label: t('প্রথমে বোলিং (Bowl)', 'Bowl First') },
                    ] as const
                  ).map((opt) => {
                    const active = tossDecision === opt.val;
                    return (
                      <button
                        key={opt.val}
                        type="button"
                        onClick={() => setTossDecision(opt.val)}
                        className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                          active
                            ? 'border-teal-400 bg-teal-500/20 text-white'
                            : 'border-slate-700 bg-[#0D1B2E] text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-3">
              <div className="text-xs text-slate-300">
                {t('প্রথমে ব্যাট করবে:', 'Batting first:')}{' '}
                <strong className="text-amber-300">
                  {teams.find((tm) => tm.id === innTeamsOrder?.inn1BatTeamId)?.name || 'Team'}
                </strong>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveTossOnly()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-amber-400/60 bg-amber-500/20 px-5 text-xs font-bold text-amber-200 hover:bg-amber-500/30 disabled:opacity-40"
              >
                <Coins className="h-4 w-4 text-amber-300" />
                <span>{t('টস সেভ ও লাইভ ব্রডকাস্ট করুন', 'Save & Broadcast Toss')}</span>
              </button>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {[
              { team: teamA, squad: squadA, xi: xiA, setXi: setXiA },
              { team: teamB, squad: squadB, xi: xiB, setXi: setXiB },
            ].map((grp, idx) => (
              <div key={idx} className="rounded-xl border border-slate-800 bg-[#070F1E]/70 p-4">
                <div className="mb-2 flex items-center justify-between text-xs font-semibold text-slate-200">
                  <span>{grp.team?.name} Playing XI</span>
                  <span className="font-mono-num text-teal-300">
                    {grp.xi.length} {t('জন', 'players')}
                  </span>
                </div>
                {grp.squad.length === 0 ? (
                  <p className="py-3 text-xs text-amber-300">
                    {t(
                      'এই দলে এখনো কোনো খেলোয়াড় যুক্ত হয়নি (নিচে সব খেলোয়াড় থেকে বাছাই করতে পারবেন)।',
                      'No squad players added yet (you can pick from all players below).'
                    )}
                  </p>
                ) : (
                  <div className="max-h-44 space-y-1.5 overflow-y-auto">
                    {grp.squad.map((p) => {
                      const checked = grp.xi.includes(p.id);
                      return (
                        <label
                          key={p.id}
                          className="flex cursor-pointer items-center gap-2 text-xs text-slate-300"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked && grp.xi.length < 15) {
                                grp.setXi([...grp.xi, p.id]);
                              } else if (!e.target.checked) {
                                grp.setXi(grp.xi.filter((id) => id !== p.id));
                              }
                            }}
                            className="h-4 w-4 rounded border-slate-600 bg-[#070F1E]"
                          />
                          <span>
                            {p.name}
                            {p.jerseyNumber ? ` #${p.jerseyNumber}` : ''} ({p.playingRole})
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300">
              {t('৩. ওপেনিং ব্যাটার ও বোলার নির্বাচন', '3. Select Opening Batters & Bowler')}
            </span>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-teal-300">
              <input
                type="checkbox"
                checked={showAllPoolInSetup}
                onChange={(e) => setShowAllPoolInSetup(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 bg-[#070F1E]"
              />
              <span>{t('সব খেলোয়াড় দেখাও (দলের বাইরে সহ)', 'Show all players (including outside squad)')}</span>
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-300">Opening Striker</label>
              <select
                required
                value={openStriker}
                onChange={(e) => setOpenStriker(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
              >
                <option value="">{t('নির্বাচন করুন', 'Select')}</option>
                {setupBatPlayers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.jerseyNumber ? `(#${p.jerseyNumber})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">Non-Striker</label>
              <select
                required
                value={openNonStriker}
                onChange={(e) => setOpenNonStriker(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
              >
                <option value="">{t('নির্বাচন করুন', 'Select')}</option>
                {setupBatPlayers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.jerseyNumber ? `(#${p.jerseyNumber})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">Opening Bowler</label>
              <select
                required
                value={openBowler}
                onChange={(e) => setOpenBowler(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
              >
                <option value="">{t('নির্বাচন করুন', 'Select')}</option>
                {setupBowlPlayers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.jerseyNumber ? `(#${p.jerseyNumber})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="min-h-[48px] w-full rounded-xl bg-teal-600 text-sm font-bold text-white hover:bg-teal-500 disabled:opacity-40"
          >
            {t('ম্যাচ শুরু করুন (1st Innings)', 'Start Match (1st Innings)')}
          </button>
        </form>
      ) : liveMatch.status === 'innings_break' ? (
        /* INNINGS BREAK */
        <form
          onSubmit={(e) => void handleStartSecondInnings(e)}
          className="broadcast-surface rounded-2xl p-6 space-y-4"
        >
          <div className="text-xs font-semibold text-amber-300">
            {t('1st Innings সমাপ্ত', '1st Innings Complete')}
          </div>
          <h3 className="text-xl font-bold text-white">
            Target: {(liveMatch.innings1Summary?.runs || 0) + 1} Runs ({liveMatch.oversLimit} Overs)
          </h3>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-300">Striker</label>
              <select
                required
                value={openStriker}
                onChange={(e) => setOpenStriker(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
              >
                <option value="">{t('নির্বাচন করুন', 'Select')}</option>
                {setupBatPlayers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.jerseyNumber ? `(#${p.jerseyNumber})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">Non-Striker</label>
              <select
                required
                value={openNonStriker}
                onChange={(e) => setOpenNonStriker(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
              >
                <option value="">{t('নির্বাচন করুন', 'Select')}</option>
                {setupBatPlayers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.jerseyNumber ? `(#${p.jerseyNumber})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">Opening Bowler</label>
              <select
                required
                value={openBowler}
                onChange={(e) => setOpenBowler(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
              >
                <option value="">{t('নির্বাচন করুন', 'Select')}</option>
                {setupBowlPlayers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.jerseyNumber ? `(#${p.jerseyNumber})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="min-h-[48px] w-full rounded-xl bg-teal-600 text-sm font-bold text-white hover:bg-teal-500"
          >
            {t('2nd Innings শুরু করুন', 'Start 2nd Innings')}
          </button>
        </form>
      ) : liveMatch.status === 'completed' ? (
        /* COMPLETED MATCH MOTM + RESULT */
        <div className="broadcast-surface rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-amber-300">
            <Award className="h-5 w-5" />
            <h3 className="text-lg font-bold">{t('ম্যাচ সম্পন্ন হয়েছে', 'Match Completed')}</h3>
          </div>
          <p className="text-xl font-bold text-white">{liveMatch.resultText}</p>

          {motmRecommendation && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-500/35 bg-teal-950/30 p-3.5 text-xs">
              <div>
                <div className="font-semibold text-teal-300">
                  {t('অ্যাপ সুপারিশকৃত Player of the Match', 'Recommended Player of the Match')}
                </div>
                <div className="mt-0.5 text-sm font-bold text-white">
                  {motmRecommendation.name} ({motmRecommendation.summary})
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setMotmPlayerId(motmRecommendation.playerId);
                  if (user?.email) {
                    void finalizeMatchOutcome({
                      matchId: liveMatch.id,
                      winnerTeamId: liveMatch.winnerTeamId,
                      resultText: liveMatch.resultText || 'Match Completed',
                      manOfTheMatchPlayerId: motmRecommendation.playerId,
                      actorEmail: user.email,
                      actorName: user.displayName || 'Scorer',
                      actorRole: role as StaffRoleType,
                    }).then(() => {
                      setMsg({
                        type: 'ok',
                        text: t(
                          `${motmRecommendation.name} কে Player of the Match সেভ করা হয়েছে।`,
                          `${motmRecommendation.name} saved as Player of the Match.`
                        ),
                      });
                      return onReload();
                    });
                  }
                }}
                className="min-h-[38px] rounded-xl bg-teal-600 px-3.5 font-semibold text-white hover:bg-teal-500"
              >
                {t('এটিই সেভ করুন', 'Save Recommended')}
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[220px] flex-1">
              <label className="block text-xs font-medium text-slate-300">
                {t(
                  'অথবা Admin নিজে অন্য যেকোনো খেলোয়াড় নির্বাচন করুন (MOTM Override)',
                  'Or manually select another player (MOTM Override)'
                )}
              </label>
              <select
                value={
                  motmPlayerId ||
                  liveMatch.manOfTheMatchPlayerId ||
                  motmRecommendation?.playerId ||
                  ''
                }
                onChange={(e) => setMotmPlayerId(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
              >
                <option value="">{t('নির্বাচন করুন', 'Select')}</option>
                {[...squadA, ...squadB].map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.batch ? `${t('সেশন', 'Session')}: ${p.batch}` : p.playingRole})
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              disabled={
                busy ||
                !(motmPlayerId || liveMatch.manOfTheMatchPlayerId || motmRecommendation?.playerId) ||
                !user?.email
              }
              onClick={() => {
                const chosenId =
                  motmPlayerId ||
                  liveMatch.manOfTheMatchPlayerId ||
                  motmRecommendation?.playerId ||
                  '';
                if (!user?.email || !chosenId) return;
                void finalizeMatchOutcome({
                  matchId: liveMatch.id,
                  winnerTeamId: liveMatch.winnerTeamId,
                  resultText: liveMatch.resultText || 'Match Completed',
                  manOfTheMatchPlayerId: chosenId,
                  actorEmail: user.email,
                  actorName: effectiveDisplayName || 'Scorer',
                  actorRole: role as StaffRoleType,
                }).then(() => {
                  setMsg({ type: 'ok', text: t('Player of the Match আপডেট হয়েছে।', 'Player of the Match updated.') });
                  return onReload();
                });
              }}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-amber-500 px-5 text-sm font-bold text-slate-950"
            >
              <Check className="h-4 w-4" />
              <span>{t('MOTM সেভ করুন', 'Save MOTM')}</span>
            </button>
          </div>
        </div>
      ) : (
        /* LIVE SCORING PAD (ONE-THUMB ERGONOMICS) */
        computed && (
          <div className="space-y-4">
            {/* Live Score Summary with Restrained Broadcast Glow */}
            <div
              className={`broadcast-surface relative overflow-hidden rounded-2xl p-5 transition-all duration-300 ${glowClass}`}
            >
              {/* Live Toss Status & Inline Toss Editor */}
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#070F1E]/75 px-3 py-2 text-xs">
                <div className="flex items-center gap-2 text-slate-300">
                  <Coins className="h-3.5 w-3.5 text-amber-400" />
                  {liveMatch.tossWinnerTeamId && liveMatch.tossDecision ? (
                    <span>
                      <strong className="text-amber-300">
                        {teams.find((tm) => tm.id === liveMatch.tossWinnerTeamId)?.name || 'Team'}
                      </strong>{' '}
                      {t(
                        `টস জিতে ${liveMatch.tossDecision === 'bat' ? 'ব্যাটিং' : 'বোলিং'} নিয়েছে`,
                        `won the toss & chose to ${liveMatch.tossDecision}`
                      )}
                    </span>
                  ) : (
                    <span className="text-amber-200">
                      {t('এখনো টস তথ্য সেট করা হয়নি', 'Toss result not set yet')}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setTossEditOpen((prev) => !prev)}
                  className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20"
                >
                  {tossEditOpen
                    ? t('বন্ধ করুন', 'Close')
                    : liveMatch.tossWinnerTeamId
                      ? t('টস পরিবর্তন', 'Edit Toss')
                      : t('টস সেট করুন', 'Set Toss')}
                </button>
              </div>

              {tossEditOpen && (
                <div className="mb-4 space-y-3 rounded-xl border border-amber-500/35 bg-[#070F1E]/90 p-3.5">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-amber-300">
                        {t('টস জয়ী দল', 'Toss Winner')}
                      </label>
                      <div className="mt-1.5 grid grid-cols-2 gap-2">
                        {[
                          { id: liveMatch.teamAId, team: teamA, fallback: 'Team A' },
                          { id: liveMatch.teamBId, team: teamB, fallback: 'Team B' },
                        ].map((item) => {
                          const active = (tossWinnerId || liveMatch.teamAId) === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => setTossWinnerId(item.id)}
                              className={`min-h-[38px] rounded-lg border px-2.5 text-xs font-bold ${
                                active
                                  ? 'border-amber-400 bg-amber-500/20 text-white'
                                  : 'border-slate-700 bg-[#0D1B2E] text-slate-300'
                              }`}
                            >
                              {item.team?.shortName || item.team?.name || item.fallback}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-teal-300">
                        {t('সিদ্ধান্ত', 'Decision')}
                      </label>
                      <div className="mt-1.5 grid grid-cols-2 gap-2">
                        {(
                          [
                            { val: 'bat', label: t('ব্যাটিং (Bat)', 'Bat') },
                            { val: 'bowl', label: t('বোলিং (Bowl)', 'Bowl') },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.val}
                            type="button"
                            onClick={() => setTossDecision(opt.val)}
                            className={`min-h-[38px] rounded-lg border px-2.5 text-xs font-bold ${
                              tossDecision === opt.val
                                ? 'border-teal-400 bg-teal-500/20 text-white'
                                : 'border-slate-700 bg-[#0D1B2E] text-slate-300'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-slate-400">
                      {balls.length === 0
                        ? t('কোনো বল না হওয়ায় ব্যাটিং/বোলিং দলও স্বয়ংক্রিয়ভাবে আপডেট হবে।', 'Batting/bowling order will also update since 0 balls bowled.')
                        : t('টস তথ্য ভিজিটর লাইভ স্ক্রিনে সাথে সাথেই আপডেট হবে।', 'Toss details will update live for visitors.')}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSaveTossOnly()}
                      className="min-h-[36px] rounded-lg bg-amber-500 px-3.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
                    >
                      {t('টস সেভ করুন', 'Save Toss')}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-teal-300">
                    <span>
                      {currentInningsNum === 1 ? '1st Innings' : '2nd Innings'} ·{' '}
                      {teams.find((tm) => tm.id === computed.battingTeamId)?.name}
                    </span>
                    <AnimatePresence mode="wait">
                      {scoreCueLabel && (
                        <motion.span
                          key={scoreCueLabel}
                          initial={{ opacity: 0, y: 3 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: 0.22 }}
                          className={`rounded px-1.5 py-0.5 font-mono-num text-[11px] font-bold ${
                            scoreGlow === 'wicket'
                              ? 'bg-rose-500/20 text-rose-200'
                              : scoreGlow === 'six'
                                ? 'bg-amber-500/20 text-amber-200'
                                : scoreGlow === 'four'
                                  ? 'bg-teal-500/20 text-teal-200'
                                  : 'bg-orange-500/20 text-orange-200'
                          }`}
                        >
                          {scoreCueLabel}
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </div>
                  <motion.div
                    key={`${computed.runs}-${computed.wickets}-${computed.legalBalls}`}
                    initial={{ opacity: 0.45, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22, ease: 'easeOut' }}
                    className="font-mono-num mt-1 text-3xl font-bold text-white sm:text-4xl"
                  >
                    {computed.runs}/{computed.wickets}{' '}
                    <span className="text-lg text-teal-300">
                      ({computed.oversText}/{liveMatch.oversLimit} Ov)
                    </span>
                  </motion.div>
                </div>
                <div className="text-right text-xs text-slate-300">
                  <div>
                    CRR:{' '}
                    <strong className="font-mono-num text-white">
                      {calcRunRate(computed.runs, computed.legalBalls)}
                    </strong>
                  </div>
                  {currentInningsNum === 2 && liveMatch.innings1Summary && (
                    <div className="mt-1 text-amber-300">
                      Target:{' '}
                      <strong className="font-mono-num">
                        {liveMatch.innings1Summary.runs + 1}
                      </strong>{' '}
                      (
                      {t(
                        `আর বাকি ${Math.max(0, liveMatch.innings1Summary.runs + 1 - computed.runs)} রান, ${Math.max(0, liveMatch.oversLimit * 6 - computed.legalBalls)} বল`,
                        `Need ${Math.max(0, liveMatch.innings1Summary.runs + 1 - computed.runs)} in ${Math.max(0, liveMatch.oversLimit * 6 - computed.legalBalls)} balls`
                      )}
                      )
                    </div>
                  )}
                </div>
              </div>

              {/* Active Crease Selectors */}
              <div className="mt-4 space-y-2 border-t border-slate-800 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                  <span>
                    {t(
                      'ব্যাটার ও বোলার নির্বাচন করুন (পরিবর্তন করলে সরাসরি লাইভ হবে)',
                      'Select batters & bowler (changes sync live immediately)'
                    )}
                  </span>
                  <label className="flex cursor-pointer items-center gap-1.5 text-teal-300">
                    <input
                      type="checkbox"
                      checked={showAllPoolInSetup}
                      onChange={(e) => setShowAllPoolInSetup(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-600 bg-[#070F1E]"
                    />
                    <span>{t('সব খেলোয়াড় দেখাও', 'Show all players')}</span>
                  </label>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-4">
                  <div>
                    <label className="text-[11px] text-amber-300">Striker *</label>
                    <select
                      value={strikerId}
                      onChange={(e) => handleCreaseChange({ striker: e.target.value })}
                      className="mt-1 w-full min-h-[42px] rounded-xl border border-amber-500/40 bg-[#070F1E] px-2.5 text-xs font-semibold text-white"
                    >
                      <option value="">{t('নির্বাচন করুন', 'Select')}</option>
                      {allAvailableBatOptions.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                          {p.jerseyNumber ? ` (#${p.jerseyNumber})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400">Non-Striker *</label>
                    <select
                      value={nonStrikerId}
                      onChange={(e) => handleCreaseChange({ nonStriker: e.target.value })}
                      className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070F1E] px-2.5 text-xs text-slate-200"
                    >
                      <option value="">{t('নির্বাচন করুন', 'Select')}</option>
                      {allAvailableBatOptions.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                          {p.jerseyNumber ? ` (#${p.jerseyNumber})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-teal-300">Bowler *</label>
                    <select
                      value={bowlerId}
                      onChange={(e) => handleCreaseChange({ bowler: e.target.value })}
                      className="mt-1 w-full min-h-[42px] rounded-xl border border-teal-500/40 bg-[#070F1E] px-2.5 text-xs font-semibold text-white"
                    >
                      <option value="">{t('নির্বাচন করুন', 'Select')}</option>
                      {allAvailableBowlOptions.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                          {p.jerseyNumber ? ` (#${p.jerseyNumber})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={() => {
                        const prev = strikerId;
                        handleCreaseChange({ striker: nonStrikerId, nonStriker: prev });
                      }}
                      className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-semibold text-slate-100 hover:bg-slate-700"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5 text-teal-400" />
                      <span>{t('স্ট্রাইক বদল', 'Swap Strike')}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Recent Balls Strip (N4/N0/W0/OUT) */}
              <div className="mt-4 flex flex-wrap items-center gap-1.5">
                {computed.recentBalls.map((b, idx) => {
                  const badge = formatBallBadge(b);
                  const isNewest = idx === computed.recentBalls.length - 1;
                  let cls = 'border-slate-700 bg-[#070F1E] text-slate-200';
                  if (badge.kind === 'wicket') {
                    cls = 'border-rose-500 bg-rose-600 text-white';
                  } else if (badge.kind === 'six') {
                    cls = 'border-amber-400 bg-amber-500 text-slate-950';
                  } else if (badge.kind === 'four') {
                    cls = 'border-teal-400 bg-teal-500 text-slate-950';
                  } else if (
                    badge.kind === 'wide' ||
                    badge.kind === 'noball' ||
                    badge.kind === 'extra'
                  ) {
                    cls = 'border-amber-500/50 bg-amber-950/60 text-amber-200';
                  }
                  return (
                    <motion.span
                      key={b.id}
                      initial={isNewest ? { opacity: 0.25, x: 5 } : false}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.22, ease: 'easeOut' }}
                      className={`inline-flex h-8 min-w-[34px] items-center justify-center rounded-lg border px-1.5 font-mono-num text-xs font-bold ${cls}`}
                    >
                      {badge.label}
                    </motion.span>
                  );
                })}
              </div>
            </div>

            {/* LARGE ONE-THUMB SCORING PAD */}
            <div className="broadcast-surface rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
                {[0, 1, 2, 3, 4, 6].map((r) => (
                  <button
                    key={r}
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void submitBall({
                        runsBat: r,
                        extrasType: 'none',
                        extrasRuns: 0,
                        isWicket: false,
                      })
                    }
                    className={`min-h-[58px] rounded-2xl border font-mono-num text-xl font-bold transition-transform active:scale-95 disabled:opacity-40 ${
                      r === 6
                        ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                        : r === 4
                          ? 'border-teal-400 bg-teal-500/20 text-teal-300'
                          : 'border-slate-700 bg-[#070F1E] text-white hover:border-slate-500'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-4 gap-2.5">
                {(
                  [
                    { type: 'wide', label: 'Wide' },
                    { type: 'noball', label: 'No Ball' },
                    { type: 'bye', label: 'Bye' },
                    { type: 'legbye', label: 'Leg Bye' },
                  ] as { type: ExtrasType; label: string }[]
                ).map((ex) => (
                  <button
                    key={ex.type}
                    type="button"
                    disabled={busy}
                    onClick={() => setExtrasModalType(ex.type)}
                    className="min-h-[50px] rounded-xl border border-amber-500/35 bg-amber-950/30 text-xs font-bold text-amber-200 active:scale-95"
                  >
                    {ex.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setDismissedId(strikerId);
                    setFielderId('');
                    setNextBatterId(availableNextBatters[0]?.id || '');
                    setWicketModalOpen(true);
                  }}
                  className="min-h-[54px] rounded-xl bg-rose-600 text-sm font-bold text-white hover:bg-rose-500 active:scale-95"
                >
                  WICKET / OUT
                </button>
                <button
                  type="button"
                  disabled={busy || balls.length === 0}
                  onClick={() => void handleUndoBall()}
                  className="inline-flex min-h-[54px] items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 text-sm font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-40"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>{t('সর্বশেষ বল Undo', 'Undo Last Ball')}</span>
                </button>
              </div>
            </div>
          </div>
        )
      )}

      {/* Extras Sub-Pad Modal */}
      {extrasModalType && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="broadcast-surface w-full max-w-sm rounded-2xl p-5">
            <h4 className="text-base font-bold text-white">
              {extrasModalType.toUpperCase()} — {t('অতিরিক্ত রান নির্বাচন করুন', 'Select extra runs')}
            </h4>
            <div className="mt-4 grid grid-cols-3 gap-2.5">
              {[0, 1, 2, 3, 4, 6].map((extra) => (
                <button
                  key={extra}
                  type="button"
                  onClick={() => {
                    const exType = extrasModalType;
                    setExtrasModalType(null);
                    if (exType === 'wide') {
                      void submitBall({
                        runsBat: 0,
                        extrasType: 'wide',
                        extrasRuns: 1 + extra,
                        isWicket: false,
                      });
                    } else if (exType === 'noball') {
                      void submitBall({
                        runsBat: extra,
                        extrasType: 'noball',
                        extrasRuns: 1,
                        isWicket: false,
                      });
                    } else {
                      void submitBall({
                        runsBat: 0,
                        extrasType: exType,
                        extrasRuns: Math.max(1, extra),
                        isWicket: false,
                      });
                    }
                  }}
                  className="min-h-[48px] rounded-xl border border-slate-700 bg-[#070F1E] font-mono-num text-sm font-bold text-amber-300 hover:border-teal-400"
                >
                  {extrasModalType === 'wide' || extrasModalType === 'noball'
                    ? `+${extra}`
                    : `${Math.max(1, extra)}`}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setExtrasModalType(null)}
              className="mt-4 min-h-[42px] w-full rounded-xl border border-slate-700 text-xs text-slate-300"
            >
              {t('বাতিল', 'Cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Wicket Modal */}
      {wicketModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="broadcast-surface w-full max-w-md rounded-2xl p-5 space-y-3.5">
            <h4 className="text-lg font-bold text-rose-300">{t('Wicket বিস্তারিত', 'Wicket Details')}</h4>

            <div>
              <label className="block text-xs font-medium text-slate-300">{t('আউটের ধরন', 'Dismissal Type')}</label>
              <select
                value={dismissalType}
                onChange={(e) => setDismissalType(e.target.value as DismissalType)}
                className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
              >
                {DISMISSAL_TYPES.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">{t('আউট হয়েছেন', 'Dismissed Batter')}</label>
              <select
                value={dismissedId}
                onChange={(e) => setDismissedId(e.target.value)}
                className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
              >
                <option value={strikerId}>
                  {playersById.get(strikerId)?.name || 'Striker'} (Striker)
                </option>
                <option value={nonStrikerId}>
                  {playersById.get(nonStrikerId)?.name || 'Non-Striker'} (Non-Striker)
                </option>
              </select>
            </div>

            {(dismissalType === 'Caught' ||
              dismissalType === 'Run Out' ||
              dismissalType === 'Stumped') && (
              <div>
                <label className="block text-xs font-medium text-slate-300">{t('ফিল্ডার / কিপার', 'Fielder / Keeper')}</label>
                <select
                  value={fielderId}
                  onChange={(e) => setFielderId(e.target.value)}
                  className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                >
                  <option value="">{t('নির্বাচন করুন', 'Select')}</option>
                  {allAvailableBowlOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-300">{t('নতুন ব্যাটার', 'Next Batter')}</label>
              <select
                value={nextBatterId}
                onChange={(e) => setNextBatterId(e.target.value)}
                className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
              >
                <option value="">{t('অল-আউট / কেউ নেই', 'All Out / None')}</option>
                {availableNextBatters.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setWicketModalOpen(false)}
                className="min-h-[44px] flex-1 rounded-xl border border-slate-700 bg-slate-800 text-sm text-slate-200"
              >
                {t('বাতিল', 'Cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setWicketModalOpen(false);
                  void submitBall({
                    runsBat: 0,
                    extrasType: 'none',
                    extrasRuns: 0,
                    isWicket: true,
                    dType: dismissalType,
                    dPlayerId: dismissedId,
                    fId: fielderId || undefined,
                    replacementBatterId: nextBatterId || undefined,
                  });
                }}
                className="min-h-[44px] flex-1 rounded-xl bg-rose-600 text-sm font-bold text-white"
              >
                {t('Wicket নিশ্চিত করুন', 'Confirm Wicket')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
