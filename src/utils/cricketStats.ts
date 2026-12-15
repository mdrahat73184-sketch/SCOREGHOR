import {
  BallEventRecord,
  InningsSummary,
  MatchRecord,
  PlayerAggregateStats,
  PlayerRecord,
  PointsStandingRow,
  TeamRecord,
} from '../types/npl';

export function formatOvers(legalBalls: number): string {
  const overs = Math.floor(legalBalls / 6);
  const balls = legalBalls % 6;
  return `${overs}.${balls}`;
}

export function oversToDecimal(legalBalls: number): number {
  return legalBalls / 6;
}

export function calcRunRate(runs: number, legalBalls: number): string {
  if (legalBalls <= 0) return '0.00';
  return ((runs / legalBalls) * 6).toFixed(2);
}

export interface FormattedBallBadge {
  label: string;
  kind: 'wicket' | 'six' | 'four' | 'wide' | 'noball' | 'extra' | 'dot' | 'run';
}

export function formatBallBadge(b: BallEventRecord): FormattedBallBadge {
  if (b.isWicket) {
    return { label: 'OUT', kind: 'wicket' };
  }
  if (b.extrasType === 'noball') {
    return { label: `N${b.runsBat}`, kind: b.runsBat === 4 ? 'four' : b.runsBat === 6 ? 'six' : 'noball' };
  }
  if (b.extrasType === 'wide') {
    const extraOffWide = Math.max(0, b.extrasRuns - 1);
    return { label: `W${extraOffWide}`, kind: 'wide' };
  }
  if (b.extrasType === 'bye') {
    return { label: `B${b.extrasRuns}`, kind: 'extra' };
  }
  if (b.extrasType === 'legbye') {
    return { label: `LB${b.extrasRuns}`, kind: 'extra' };
  }
  if (b.isSix) {
    return { label: '6', kind: 'six' };
  }
  if (b.isFour) {
    return { label: '4', kind: 'four' };
  }
  if (b.totalRuns === 0) {
    return { label: '0', kind: 'dot' };
  }
  return { label: String(b.totalRuns), kind: 'run' };
}

export interface MotmRecommendation {
  playerId: string;
  name: string;
  batch: string;
  jerseyNumber?: string;
  teamId: string;
  summary: string;
  points: number;
}

export function recommendManOfTheMatch(
  match: MatchRecord,
  allBalls: BallEventRecord[],
  playersById: Map<string, PlayerRecord>
): MotmRecommendation | null {
  if (!allBalls.length) return null;

  const inn1 = computeInningsFromBalls(match, 1, allBalls, playersById);
  const inn2 = computeInningsFromBalls(match, 2, allBalls, playersById);

  const scoreMap = new Map<
    string,
    { runs: number; balls: number; fours: number; sixes: number; wickets: number; runsConceded: number; catches: number; points: number }
  >();

  const ensure = (pid: string) => {
    if (!scoreMap.has(pid)) {
      scoreMap.set(pid, {
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        wickets: 0,
        runsConceded: 0,
        catches: 0,
        points: 0,
      });
    }
    return scoreMap.get(pid)!;
  };

  for (const inn of [inn1, inn2]) {
    for (const b of inn.battingCard) {
      const s = ensure(b.playerId);
      s.runs += b.runs;
      s.balls += b.balls;
      s.fours += b.fours;
      s.sixes += b.sixes;
      s.points += b.runs + b.fours * 1 + b.sixes * 2;
    }
    for (const bw of inn.bowlingCard) {
      const s = ensure(bw.playerId);
      s.wickets += bw.wickets;
      s.runsConceded += bw.runsConceded;
      s.points += bw.wickets * 25;
      if (bw.legalBalls >= 6) {
        const econ = (bw.runsConceded / bw.legalBalls) * 6;
        if (econ <= 6) s.points += 8;
      }
    }
  }

  for (const ball of allBalls) {
    if (ball.isWicket && ball.fielderId) {
      const s = ensure(ball.fielderId);
      s.catches += 1;
      s.points += 10;
    }
  }

  let best: MotmRecommendation | null = null;
  scoreMap.forEach((s, pid) => {
    const p = playersById.get(pid);
    if (!p) return;
    const winBonus = match.winnerTeamId && p.teamId === match.winnerTeamId ? 10 : 0;
    const totalPts = s.points + winBonus;
    const parts: string[] = [];
    if (s.runs > 0 || s.balls > 0) parts.push(`${s.runs} (${s.balls})`);
    if (s.wickets > 0) parts.push(`${s.wickets}/${s.runsConceded}`);
    if (s.catches > 0) parts.push(`${s.catches} catch/ro`);
    const candidate: MotmRecommendation = {
      playerId: pid,
      name: p.name,
      batch: p.batch,
      jerseyNumber: p.jerseyNumber,
      teamId: p.teamId || '',
      summary: parts.join(' · ') || 'Match Impact',
      points: totalPts,
    };
    if (!best || candidate.points > best.points) {
      best = candidate;
    }
  });

  return best;
}

export interface WinProbabilityResult {
  teamAId: string;
  teamBId: string;
  teamAPct: number;
  teamBPct: number;
}

export function computeWinProbability(
  match: MatchRecord,
  computed: ComputedInnings | null
): WinProbabilityResult {
  if (match.status === 'completed') {
    if (match.winnerTeamId === match.teamAId) {
      return { teamAId: match.teamAId, teamBId: match.teamBId, teamAPct: 100, teamBPct: 0 };
    }
    if (match.winnerTeamId === match.teamBId) {
      return { teamAId: match.teamAId, teamBId: match.teamBId, teamAPct: 0, teamBPct: 100 };
    }
    return { teamAId: match.teamAId, teamBId: match.teamBId, teamAPct: 50, teamBPct: 50 };
  }

  if (!computed) {
    return { teamAId: match.teamAId, teamBId: match.teamBId, teamAPct: 50, teamBPct: 50 };
  }

  const maxBalls = Math.max(6, match.oversLimit * 6);
  const xiCount =
    computed.battingTeamId === match.teamAId
      ? match.playingXI_A?.length || 11
      : match.playingXI_B?.length || 11;
  const maxWickets = Math.max(1, xiCount - 1);
  const currentInn = match.currentInnings === 2 ? 2 : 1;

  let battingTeamWinPct = 50;

  if (currentInn === 1 || !match.innings1Summary) {
    // 1st innings: compare current run rate against 8.0 rpo benchmark + wickets preserved
    const crr = computed.legalBalls > 0 ? (computed.runs / computed.legalBalls) * 6 : 7.5;
    const wktRatio = (maxWickets - computed.wickets) / maxWickets;
    const rateDelta = (crr - 7.5) * 3.2;
    const wktDelta = (wktRatio - 0.7) * 20;
    const raw = Math.round(50 + rateDelta + wktDelta);
    battingTeamWinPct = Math.max(25, Math.min(75, raw));
  } else {
    // 2nd innings chase calculation
    const target = (match.innings1Summary.runs || 0) + 1;
    const runsNeeded = Math.max(0, target - computed.runs);
    const ballsRemaining = Math.max(0, maxBalls - computed.legalBalls);
    const wktsRemaining = Math.max(0, maxWickets - computed.wickets);

    if (runsNeeded === 0) {
      battingTeamWinPct = 100;
    } else if (ballsRemaining === 0 || wktsRemaining === 0) {
      battingTeamWinPct = 0;
    } else {
      const rrr = (runsNeeded / ballsRemaining) * 6;
      const crr = computed.legalBalls > 0 ? (computed.runs / computed.legalBalls) * 6 : 7.0;
      const rateDiff = crr - rrr;
      const wicketFactor = ((wktsRemaining / maxWickets) - 0.5) * 30;
      const pressureFactor = (ballsRemaining / maxBalls) * 8;
      const raw = Math.round(52 + rateDiff * 6 + wicketFactor + pressureFactor);
      battingTeamWinPct = Math.max(4, Math.min(96, raw));
    }
  }

  const teamAPct =
    computed.battingTeamId === match.teamAId ? battingTeamWinPct : 100 - battingTeamWinPct;
  return {
    teamAId: match.teamAId,
    teamBId: match.teamBId,
    teamAPct,
    teamBPct: 100 - teamAPct,
  };
}

export interface BattingCardRow {
  playerId: string;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: string;
  isOut: boolean;
  dismissalText: string;
}

export interface BowlingCardRow {
  playerId: string;
  name: string;
  legalBalls: number;
  oversText: string;
  maidens: number;
  runsConceded: number;
  wickets: number;
  economy: string;
}

export interface FallOfWicket {
  wicketNumber: number;
  scoreAtWicket: number;
  oversText: string;
  batterName: string;
}

export interface ComputedInnings {
  inningsNumber: 1 | 2;
  battingTeamId: string;
  bowlingTeamId: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  oversText: string;
  extras: {
    total: number;
    wides: number;
    noballs: number;
    byes: number;
    legbyes: number;
  };
  battingCard: BattingCardRow[];
  bowlingCard: BowlingCardRow[];
  fallOfWickets: FallOfWicket[];
  dismissedIds: Set<string>;
  recentBalls: BallEventRecord[];
  lastBall: BallEventRecord | null;
}

export function resolveInningsTeams(match: MatchRecord): {
  inn1BatTeamId: string;
  inn1BowlTeamId: string;
  inn2BatTeamId: string;
  inn2BowlTeamId: string;
} {
  if (!match.tossWinnerTeamId || !match.tossDecision) {
    return {
      inn1BatTeamId: match.teamAId,
      inn1BowlTeamId: match.teamBId,
      inn2BatTeamId: match.teamBId,
      inn2BowlTeamId: match.teamAId,
    };
  }
  const other = match.tossWinnerTeamId === match.teamAId ? match.teamBId : match.teamAId;
  if (match.tossDecision === 'bat') {
    return {
      inn1BatTeamId: match.tossWinnerTeamId,
      inn1BowlTeamId: other,
      inn2BatTeamId: other,
      inn2BowlTeamId: match.tossWinnerTeamId,
    };
  }
  return {
    inn1BatTeamId: other,
    inn1BowlTeamId: match.tossWinnerTeamId,
    inn2BatTeamId: match.tossWinnerTeamId,
    inn2BowlTeamId: other,
  };
}

export function computeInningsFromBalls(
  match: MatchRecord,
  inningsNumber: 1 | 2,
  allBalls: BallEventRecord[],
  playersById: Map<string, PlayerRecord>
): ComputedInnings {
  const teamsOrder = resolveInningsTeams(match);
  const battingTeamId = inningsNumber === 1 ? teamsOrder.inn1BatTeamId : teamsOrder.inn2BatTeamId;
  const bowlingTeamId = inningsNumber === 1 ? teamsOrder.inn1BowlTeamId : teamsOrder.inn2BowlTeamId;

  const balls = allBalls
    .filter((b) => b.inningsNumber === inningsNumber)
    .sort((a, b) => {
      if (a.legalBallNumber !== b.legalBallNumber) return a.legalBallNumber - b.legalBallNumber;
      if (a.overNumber !== b.overNumber) return a.overNumber - b.overNumber;
      return a.ballInOver - b.ballInOver;
    });

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let wides = 0;
  let noballs = 0;
  let byes = 0;
  let legbyes = 0;

  const battingOrder: string[] = [];
  const batterMap = new Map<
    string,
    { runs: number; balls: number; fours: number; sixes: number; isOut: boolean; dismissalText: string }
  >();
  const bowlingOrder: string[] = [];
  const bowlerMap = new Map<
    string,
    { legalBalls: number; runsConceded: number; wickets: number; overRuns: Map<number, number>; overLegalCount: Map<number, number> }
  >();
  const fallOfWickets: FallOfWicket[] = [];
  const dismissedIds = new Set<string>();

  const ensureBatter = (pid: string) => {
    if (!batterMap.has(pid)) {
      battingOrder.push(pid);
      batterMap.set(pid, {
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        isOut: false,
        dismissalText: 'not out',
      });
    }
    return batterMap.get(pid)!;
  };

  const ensureBowler = (pid: string) => {
    if (!bowlerMap.has(pid)) {
      bowlingOrder.push(pid);
      bowlerMap.set(pid, {
        legalBalls: 0,
        runsConceded: 0,
        wickets: 0,
        overRuns: new Map(),
        overLegalCount: new Map(),
      });
    }
    return bowlerMap.get(pid)!;
  };

  for (const b of balls) {
    const batEntry = ensureBatter(b.strikerId);
    ensureBatter(b.nonStrikerId);
    const bowlEntry = ensureBowler(b.bowlerId);

    runs += b.totalRuns;
    if (b.isLegalDelivery) legalBalls += 1;

    if (b.extrasType === 'wide') wides += b.extrasRuns;
    else if (b.extrasType === 'noball') noballs += b.extrasRuns;
    else if (b.extrasType === 'bye') byes += b.extrasRuns;
    else if (b.extrasType === 'legbye') legbyes += b.extrasRuns;

    // Batter stats
    if (b.extrasType !== 'wide') {
      batEntry.balls += 1;
    }
    batEntry.runs += b.runsBat;
    if (b.isFour) batEntry.fours += 1;
    if (b.isSix) batEntry.sixes += 1;

    // Bowler stats (byes and leg-byes do not count against bowler)
    const bowlerConceded =
      b.runsBat + (b.extrasType === 'wide' || b.extrasType === 'noball' ? b.extrasRuns : 0);
    bowlEntry.runsConceded += bowlerConceded;
    bowlEntry.overRuns.set(b.overNumber, (bowlEntry.overRuns.get(b.overNumber) || 0) + bowlerConceded);

    if (b.isLegalDelivery) {
      bowlEntry.legalBalls += 1;
      bowlEntry.overLegalCount.set(
        b.overNumber,
        (bowlEntry.overLegalCount.get(b.overNumber) || 0) + 1
      );
    }

    if (b.isWicket) {
      const dType = b.dismissalType || 'Out';
      if (dType !== 'Retired Hurt') {
        wickets += 1;
        if (dType !== 'Run Out') {
          bowlEntry.wickets += 1;
        }
      }
      const victimId = b.dismissedPlayerId || b.strikerId;
      dismissedIds.add(victimId);
      const victimEntry = ensureBatter(victimId);
      victimEntry.isOut = dType !== 'Retired Hurt';
      const bowlerName = playersById.get(b.bowlerId)?.name || 'Bowler';
      const fielderName = b.fielderId ? playersById.get(b.fielderId)?.name : '';
      if (dType === 'Caught') {
        victimEntry.dismissalText = fielderName ? `c ${fielderName} b ${bowlerName}` : `c & b ${bowlerName}`;
      } else if (dType === 'Bowled') {
        victimEntry.dismissalText = `b ${bowlerName}`;
      } else if (dType === 'LBW') {
        victimEntry.dismissalText = `lbw b ${bowlerName}`;
      } else if (dType === 'Stumped') {
        victimEntry.dismissalText = `st ${fielderName || 'WK'} b ${bowlerName}`;
      } else if (dType === 'Run Out') {
        victimEntry.dismissalText = fielderName ? `run out (${fielderName})` : 'run out';
      } else {
        victimEntry.dismissalText = dType;
      }

      if (dType !== 'Retired Hurt') {
        fallOfWickets.push({
          wicketNumber: wickets,
          scoreAtWicket: runs,
          oversText: formatOvers(legalBalls),
          batterName: playersById.get(victimId)?.name || 'Batter',
        });
      }
    }
  }

  const battingCard: BattingCardRow[] = battingOrder.map((pid) => {
    const s = batterMap.get(pid)!;
    const sr = s.balls > 0 ? ((s.runs / s.balls) * 100).toFixed(1) : '0.0';
    return {
      playerId: pid,
      name: playersById.get(pid)?.name || 'Unknown',
      runs: s.runs,
      balls: s.balls,
      fours: s.fours,
      sixes: s.sixes,
      strikeRate: sr,
      isOut: s.isOut,
      dismissalText: s.dismissalText,
    };
  });

  const bowlingCard: BowlingCardRow[] = bowlingOrder.map((pid) => {
    const s = bowlerMap.get(pid)!;
    let maidens = 0;
    s.overLegalCount.forEach((legalCnt, overNum) => {
      if (legalCnt >= 6 && (s.overRuns.get(overNum) || 0) === 0) {
        maidens += 1;
      }
    });
    const econ = s.legalBalls > 0 ? ((s.runsConceded / s.legalBalls) * 6).toFixed(2) : '0.00';
    return {
      playerId: pid,
      name: playersById.get(pid)?.name || 'Unknown',
      legalBalls: s.legalBalls,
      oversText: formatOvers(s.legalBalls),
      maidens,
      runsConceded: s.runsConceded,
      wickets: s.wickets,
      economy: econ,
    };
  });

  return {
    inningsNumber,
    battingTeamId,
    bowlingTeamId,
    runs,
    wickets,
    legalBalls,
    oversText: formatOvers(legalBalls),
    extras: {
      total: wides + noballs + byes + legbyes,
      wides,
      noballs,
      byes,
      legbyes,
    },
    battingCard,
    bowlingCard,
    fallOfWickets,
    dismissedIds,
    recentBalls: balls.slice(-12),
    lastBall: balls.length ? balls[balls.length - 1] : null,
  };
}

export function buildInningsSummary(
  computed: ComputedInnings,
  maxWickets: number,
  strikerId?: string,
  nonStrikerId?: string,
  bowlerId?: string
): InningsSummary {
  return {
    battingTeamId: computed.battingTeamId,
    bowlingTeamId: computed.bowlingTeamId,
    runs: computed.runs,
    wickets: computed.wickets,
    legalBalls: computed.legalBalls,
    oversText: computed.oversText,
    allOut: computed.wickets >= maxWickets,
    extras: computed.extras.total,
    ...(strikerId ? { strikerId } : {}),
    ...(nonStrikerId ? { nonStrikerId } : {}),
    ...(bowlerId ? { bowlerId } : {}),
  };
}

export function computePointsAndPlayerStats(input: {
  teams: TeamRecord[];
  players: PlayerRecord[];
  matches: MatchRecord[];
  ballsByMatch: Map<string, BallEventRecord[]>;
  winPoints?: number;
  drawPoints?: number;
}): {
  standings: PointsStandingRow[];
  playerStats: PlayerAggregateStats[];
} {
  const winPts = typeof input.winPoints === 'number' && input.winPoints >= 0 ? input.winPoints : 3;
  const drawPts = typeof input.drawPoints === 'number' && input.drawPoints >= 0 ? input.drawPoints : 1;
  const playersById = new Map(input.players.map((p) => [p.id, p]));
  const teamsById = new Map(input.teams.map((t) => [t.id, t]));

  const standingMap = new Map<string, PointsStandingRow>();
  for (const t of input.teams) {
    standingMap.set(t.id, {
      teamId: t.id,
      teamName: t.name,
      shortName: t.shortName,
      primaryColor: t.primaryColor,
      groupName: t.groupName || 'Group A',
      played: 0,
      won: 0,
      lost: 0,
      tiedOrNr: 0,
      points: 0,
      runsFor: 0,
      ballsFaced: 0,
      runsAgainst: 0,
      ballsBowled: 0,
      nrr: 0,
    });
  }

  const pStatMap = new Map<
    string,
    {
      matches: Set<string>;
      inningsBatted: number;
      runs: number;
      ballsFaced: number;
      fours: number;
      sixes: number;
      thirties: number;
      fifties: number;
      highestScore: number;
      notOuts: number;
      wickets: number;
      ballsBowled: number;
      runsConceded: number;
      maidens: number;
      dotBallsBowled: number;
      bestBowlingWickets: number;
      bestBowlingRuns: number;
      catches: number;
      stumpings: number;
      runOuts: number;
      catchesOrRunouts: number;
    }
  >();

  const ensurePStat = (pid: string) => {
    if (!pStatMap.has(pid)) {
      pStatMap.set(pid, {
        matches: new Set(),
        inningsBatted: 0,
        runs: 0,
        ballsFaced: 0,
        fours: 0,
        sixes: 0,
        thirties: 0,
        fifties: 0,
        highestScore: 0,
        notOuts: 0,
        wickets: 0,
        ballsBowled: 0,
        runsConceded: 0,
        maidens: 0,
        dotBallsBowled: 0,
        bestBowlingWickets: 0,
        bestBowlingRuns: 999,
        catches: 0,
        stumpings: 0,
        runOuts: 0,
        catchesOrRunouts: 0,
      });
    }
    return pStatMap.get(pid)!;
  };

  for (const match of input.matches) {
    const balls = input.ballsByMatch.get(match.id) || [];
    if (balls.length === 0 && match.status !== 'completed') continue;

    const inn1 = computeInningsFromBalls(match, 1, balls, playersById);
    const inn2 = computeInningsFromBalls(match, 2, balls, playersById);

    // Aggregate player stats from ball events
    for (const inn of [inn1, inn2]) {
      for (const b of inn.battingCard) {
        const ps = ensurePStat(b.playerId);
        ps.matches.add(match.id);
        ps.inningsBatted += 1;
        ps.runs += b.runs;
        ps.ballsFaced += b.balls;
        ps.fours += b.fours;
        ps.sixes += b.sixes;
        if (b.runs >= 50) ps.fifties += 1;
        else if (b.runs >= 30) ps.thirties += 1;
        if (b.runs > ps.highestScore) ps.highestScore = b.runs;
        if (!b.isOut) ps.notOuts += 1;
      }
      for (const bw of inn.bowlingCard) {
        const ps = ensurePStat(bw.playerId);
        ps.matches.add(match.id);
        ps.wickets += bw.wickets;
        ps.ballsBowled += bw.legalBalls;
        ps.runsConceded += bw.runsConceded;
        ps.maidens += bw.maidens;
        if (
          bw.wickets > ps.bestBowlingWickets ||
          (bw.wickets === ps.bestBowlingWickets && bw.runsConceded < ps.bestBowlingRuns)
        ) {
          ps.bestBowlingWickets = bw.wickets;
          ps.bestBowlingRuns = bw.runsConceded;
        }
      }
    }

    for (const ball of balls) {
      if (ball.isLegalDelivery && ball.totalRuns === 0 && ball.extrasType === 'none') {
        const bwPs = ensurePStat(ball.bowlerId);
        bwPs.matches.add(match.id);
        bwPs.dotBallsBowled += 1;
      }
      if (ball.isWicket) {
        const dType = ball.dismissalType || '';
        const creditId =
          dType === 'Caught' ? ball.fielderId || ball.bowlerId : ball.fielderId;
        if (creditId) {
          const ps = ensurePStat(creditId);
          ps.matches.add(match.id);
          if (dType === 'Caught') {
            ps.catches += 1;
            ps.catchesOrRunouts += 1;
          } else if (dType === 'Stumped') {
            ps.stumpings += 1;
            ps.catchesOrRunouts += 1;
          } else if (dType === 'Run Out') {
            ps.runOuts += 1;
            ps.catchesOrRunouts += 1;
          } else {
            ps.catches += 1;
            ps.catchesOrRunouts += 1;
          }
        }
      }
    }

    // Group stage completed matches count for Points Table & NRR
    if (match.stage === 'group' && match.status === 'completed') {
      const row1 = standingMap.get(inn1.battingTeamId);
      const row2 = standingMap.get(inn2.battingTeamId);
      const maxBalls = match.oversLimit * 6;
      const team1MaxWickets = Math.max(1, (match.playingXI_A?.length || 11) - 1);
      const team2MaxWickets = Math.max(1, (match.playingXI_B?.length || 11) - 1);

      const inn1AllOut = inn1.wickets >= team1MaxWickets;
      const inn2AllOut = inn2.wickets >= team2MaxWickets;

      const inn1NrrBalls = inn1AllOut ? maxBalls : Math.max(1, inn1.legalBalls);
      const inn2NrrBalls = inn2AllOut ? maxBalls : Math.max(1, inn2.legalBalls);

      if (row1 && row2) {
        row1.played += 1;
        row2.played += 1;

        row1.runsFor += inn1.runs;
        row1.ballsFaced += inn1NrrBalls;
        row1.runsAgainst += inn2.runs;
        row1.ballsBowled += inn2NrrBalls;

        row2.runsFor += inn2.runs;
        row2.ballsFaced += inn2NrrBalls;
        row2.runsAgainst += inn1.runs;
        row2.ballsBowled += inn1NrrBalls;

        if (match.winnerTeamId === row1.teamId) {
          row1.won += 1;
          row1.points += winPts;
          row2.lost += 1;
        } else if (match.winnerTeamId === row2.teamId) {
          row2.won += 1;
          row2.points += winPts;
          row1.lost += 1;
        } else {
          row1.tiedOrNr += 1;
          row2.tiedOrNr += 1;
          row1.points += drawPts;
          row2.points += drawPts;
        }
      }
    }
  }

  const standings: PointsStandingRow[] = Array.from(standingMap.values())
    .map((r) => {
      const forRate = r.ballsFaced > 0 ? r.runsFor / (r.ballsFaced / 6) : 0;
      const againstRate = r.ballsBowled > 0 ? r.runsAgainst / (r.ballsBowled / 6) : 0;
      return {
        ...r,
        nrr: r.played > 0 ? Number((forRate - againstRate).toFixed(3)) : 0,
      };
    })
    .sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.nrr !== a.nrr) return b.nrr - a.nrr;
      return b.won - a.won;
    });

  const playerStats: PlayerAggregateStats[] = input.players.map((p) => {
    const s = pStatMap.get(p.id);
    const team = p.teamId ? teamsById.get(p.teamId) : undefined;
    const runs = s?.runs || 0;
    const ballsFaced = s?.ballsFaced || 0;
    const wickets = s?.wickets || 0;
    const ballsBowled = s?.ballsBowled || 0;
    const runsConceded = s?.runsConceded || 0;
    const dismissals = (s?.inningsBatted || 0) - (s?.notOuts || 0);
    const fours = s?.fours || 0;
    const sixes = s?.sixes || 0;
    const catches = s?.catches || 0;
    const stumpings = s?.stumpings || 0;
    const runOuts = s?.runOuts || 0;
    const fieldingTotal = catches + stumpings + runOuts;

    const mvpPoints = runs + fours * 1 + sixes * 2 + wickets * 20 + fieldingTotal * 10;

    return {
      playerId: p.id,
      name: p.name,
      batch: p.batch,
      jerseyNumber: p.jerseyNumber,
      category: p.category,
      teamId: p.teamId || '',
      teamShortName: team?.shortName || 'Free',
      playingRole: p.playingRole,
      photoId: p.photoId,
      matches: s?.matches.size || 0,
      inningsBatted: s?.inningsBatted || 0,
      runs,
      ballsFaced,
      fours,
      sixes,
      thirties: s?.thirties || 0,
      fifties: s?.fifties || 0,
      highestScore: s?.highestScore || 0,
      notOuts: s?.notOuts || 0,
      strikeRate: ballsFaced > 0 ? Number(((runs / ballsFaced) * 100).toFixed(1)) : 0,
      average: dismissals > 0 ? Number((runs / dismissals).toFixed(2)) : runs,
      wickets,
      ballsBowled,
      runsConceded,
      maidens: s?.maidens || 0,
      dotBallsBowled: s?.dotBallsBowled || 0,
      economy: ballsBowled > 0 ? Number(((runsConceded / ballsBowled) * 6).toFixed(2)) : 0,
      bestBowlingWickets: s?.bestBowlingWickets || 0,
      bestBowlingRuns: s && s.bestBowlingRuns < 999 ? s.bestBowlingRuns : 0,
      catches,
      stumpings,
      runOuts,
      catchesOrRunouts: fieldingTotal,
      mvpPoints,
    };
  });

  return { standings, playerStats };
}
