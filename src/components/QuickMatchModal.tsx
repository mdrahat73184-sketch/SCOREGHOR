import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Award,
  Check,
  Download,
  Play,
  RotateCcw,
  Shield,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { saveQuickMatch } from '../services/quickMatchService';
import {
  BallEventRecord,
  DismissalType,
  ExtrasType,
  QuickMatchPlayer,
  QuickMatchRecord,
} from '../types/npl';
import { formatBallBadge } from '../utils/cricketStats';

interface QuickMatchModalProps {
  isOpen: boolean;
  initialMatch: QuickMatchRecord | null;
  onClose: () => void;
  onSaved: (match: QuickMatchRecord) => void;
}

const DISMISSAL_TYPES: DismissalType[] = [
  'Bowled',
  'Caught',
  'LBW',
  'Run Out',
  'Stumped',
  'Hit Wicket',
];

function parsePlayersList(raw: string, prefix: string): QuickMatchPlayer[] {
  const names = raw
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 15);
  if (names.length >= 2) {
    return names.map((name, idx) => ({ id: `${prefix}_${idx + 1}`, name }));
  }
  return Array.from({ length: 6 }, (_, i) => ({
    id: `${prefix}_${i + 1}`,
    name: `${prefix === 'a' ? 'Player A' : 'Player B'}${i + 1}`,
  }));
}

function computeQuickInnings(
  balls: BallEventRecord[],
  inningsNumber: 1 | 2,
  players: QuickMatchPlayer[]
) {
  const innBalls = balls.filter((b) => b.inningsNumber === inningsNumber);
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  const outIds = new Set<string>();
  const batStats = new Map<string, { runs: number; balls: number; fours: number; sixes: number }>();
  const bowlStats = new Map<string, { legalBalls: number; runs: number; wickets: number }>();

  for (const b of innBalls) {
    runs += b.totalRuns;
    if (b.isLegalDelivery) legalBalls += 1;

    const bat = batStats.get(b.strikerId) || { runs: 0, balls: 0, fours: 0, sixes: 0 };
    bat.runs += b.runsBat;
    if (b.extrasType !== 'wide') bat.balls += 1;
    if (b.isFour) bat.fours += 1;
    if (b.isSix) bat.sixes += 1;
    batStats.set(b.strikerId, bat);

    const bw = bowlStats.get(b.bowlerId) || { legalBalls: 0, runs: 0, wickets: 0 };
    if (b.isLegalDelivery) bw.legalBalls += 1;
    if (b.extrasType !== 'bye' && b.extrasType !== 'legbye') {
      bw.runs += b.totalRuns;
    }
    if (b.isWicket) {
      wickets += 1;
      if (b.dismissedPlayerId) outIds.add(b.dismissedPlayerId);
      if (b.dismissalType !== 'Run Out' && b.dismissalType !== 'Retired Hurt') {
        bw.wickets += 1;
      }
    }
    bowlStats.set(b.bowlerId, bw);
  }

  const oversText = `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
  const nameOf = (id?: string) => players.find((p) => p.id === id)?.name || id || '—';

  return {
    innBalls,
    runs,
    wickets,
    legalBalls,
    oversText,
    outIds,
    batStats,
    bowlStats,
    nameOf,
  };
}

export const QuickMatchModal: React.FC<QuickMatchModalProps> = ({
  isOpen,
  initialMatch,
  onClose,
  onSaved,
}) => {
  const { user, effectiveDisplayName } = useAuth();
  const { t } = useLanguage();

  const [match, setMatch] = useState<QuickMatchRecord | null>(initialMatch);
  const [saving, setSaving] = useState(false);

  // Setup fields when creating new Quick Match
  const [title, setTitle] = useState('ScoreGhor Friendly Match');
  const [venue, setVenue] = useState('Local Ground');
  const [oversLimit, setOversLimit] = useState(6);
  const [scorerName, setScorerName] = useState(effectiveDisplayName || 'Guest Scorer');
  const [teamAName, setTeamAName] = useState('Royal Strikers');
  const [teamAShort, setTeamAShort] = useState('RST');
  const [teamAColor, setTeamAColor] = useState('#14B8A6');
  const [teamAPlayersText, setTeamAPlayersText] = useState(
    'Rahat, Sakib, Tamim, Mushfiq, Mahmudullah, Taskin'
  );
  const [teamBName, setTeamBName] = useState('Golden Eagles');
  const [teamBShort, setTeamBShort] = useState('GEG');
  const [teamBColor, setTeamBColor] = useState('#F59E0B');
  const [teamBPlayersText, setTeamBPlayersText] = useState(
    'Liton, Shanto, Miraz, Mustafiz, Nasum, Shoriful'
  );
  const [tossWinner, setTossWinner] = useState<'A' | 'B'>('A');
  const [tossDecision, setTossDecision] = useState<'bat' | 'bowl'>('bat');

  // Scoring modals
  const [extrasType, setExtrasType] = useState<ExtrasType | null>(null);
  const [wicketOpen, setWicketOpen] = useState(false);
  const [dismissalType, setDismissalType] = useState<DismissalType>('Caught');
  const [dismissedId, setDismissedId] = useState('');
  const [nextBatterId, setNextBatterId] = useState('');
  const [showWinnerCard, setShowWinnerCard] = useState(false);
  const cardCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setMatch(initialMatch);
    setShowWinnerCard(Boolean(initialMatch?.status === 'completed'));
    if (!initialMatch && effectiveDisplayName) {
      setScorerName(effectiveDisplayName);
    }
  }, [isOpen, initialMatch, effectiveDisplayName]);

  const activeInnings = match?.currentInnings === 2 ? 2 : 1;

  const sideInfo = useMemo(() => {
    if (!match) return null;
    const inn1BatSide: 'A' | 'B' =
      match.tossDecision === 'bat' ? match.tossWinner : match.tossWinner === 'A' ? 'B' : 'A';
    const inn1BowlSide: 'A' | 'B' = inn1BatSide === 'A' ? 'B' : 'A';
    const batSide = activeInnings === 1 ? inn1BatSide : inn1BowlSide;
    const bowlSide = activeInnings === 1 ? inn1BowlSide : inn1BatSide;

    const batTeamName = batSide === 'A' ? match.teamAName : match.teamBName;
    const batShort = batSide === 'A' ? match.teamAShort : match.teamBShort;
    const batColor = batSide === 'A' ? match.teamAColor : match.teamBColor;
    const bowlTeamName = bowlSide === 'A' ? match.teamAName : match.teamBName;
    const bowlShort = bowlSide === 'A' ? match.teamAShort : match.teamBShort;
    const batPlayers = batSide === 'A' ? match.teamAPlayers : match.teamBPlayers;
    const bowlPlayers = bowlSide === 'A' ? match.teamAPlayers : match.teamBPlayers;

    return {
      inn1BatSide,
      inn1BowlSide,
      batSide,
      bowlSide,
      batTeamName,
      batShort,
      batColor,
      bowlTeamName,
      bowlShort,
      batPlayers,
      bowlPlayers,
    };
  }, [match, activeInnings]);

  const allPlayers = useMemo(
    () => (match ? [...match.teamAPlayers, ...match.teamBPlayers] : []),
    [match]
  );

  const inn1Stats = useMemo(
    () => (match ? computeQuickInnings(match.balls, 1, allPlayers) : null),
    [match, allPlayers]
  );
  const inn2Stats = useMemo(
    () => (match ? computeQuickInnings(match.balls, 2, allPlayers) : null),
    [match, allPlayers]
  );
  const curStats = activeInnings === 2 ? inn2Stats : inn1Stats;

  // Draw automatic Winner Photocard for completed Quick Match
  useEffect(() => {
    if (!showWinnerCard || !match || !cardCanvasRef.current || !sideInfo || !inn1Stats || !inn2Stats) {
      return;
    }
    const canvas = cardCanvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 900;
    const H = 520;
    canvas.width = W;
    canvas.height = H;

    const winColor =
      match.winnerSide === 'A'
        ? match.teamAColor
        : match.winnerSide === 'B'
          ? match.teamBColor
          : '#14B8A6';

    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#070F1E');
    grad.addColorStop(0.55, '#0F223D');
    grad.addColorStop(1, '#081426');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Subtle colored hero glow
    const glow = ctx.createRadialGradient(W * 0.78, H * 0.25, 20, W * 0.78, H * 0.25, 340);
    glow.addColorStop(0, `${winColor}44`);
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = winColor;
    ctx.lineWidth = 4;
    ctx.strokeRect(18, 18, W - 36, H - 36);

    ctx.fillStyle = '#5EEAD4';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText(`SCOREGHOR QUICK MATCH · ${match.title.toUpperCase()}`, 48, 66);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '16px sans-serif';
    ctx.fillText(`${match.venue || 'Local Ground'} · ${match.oversLimit} Overs · Scorer: ${match.scorerName}`, 48, 96);

    const inn1TeamName = sideInfo.inn1BatSide === 'A' ? match.teamAName : match.teamBName;
    const inn2TeamName = sideInfo.inn1BowlSide === 'A' ? match.teamAName : match.teamBName;
    const inn1Col = sideInfo.inn1BatSide === 'A' ? match.teamAColor : match.teamBColor;
    const inn2Col = sideInfo.inn1BowlSide === 'A' ? match.teamAColor : match.teamBColor;

    // Box 1
    ctx.fillStyle = 'rgba(13, 27, 46, 0.9)';
    ctx.fillRect(48, 134, 804, 92);
    ctx.fillStyle = inn1Col;
    ctx.fillRect(48, 134, 10, 92);
    ctx.fillStyle = '#F8FAFC';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText(inn1TeamName, 76, 188);
    ctx.fillStyle = '#FCD34D';
    ctx.font = 'bold 32px monospace';
    ctx.fillText(`${inn1Stats.runs}/${inn1Stats.wickets} (${inn1Stats.oversText})`, 560, 190);

    // Box 2
    ctx.fillStyle = 'rgba(13, 27, 46, 0.9)';
    ctx.fillRect(48, 242, 804, 92);
    ctx.fillStyle = inn2Col;
    ctx.fillRect(48, 242, 10, 92);
    ctx.fillStyle = '#F8FAFC';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText(inn2TeamName, 76, 296);
    ctx.fillStyle = '#5EEAD4';
    ctx.font = 'bold 32px monospace';
    ctx.fillText(`${inn2Stats.runs}/${inn2Stats.wickets} (${inn2Stats.oversText})`, 560, 298);

    // Winner Banner
    ctx.fillStyle = '#F59E0B';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(match.resultText || 'MATCH COMPLETED', 48, 404);

    if (match.motmName) {
      ctx.fillStyle = '#E2E8F0';
      ctx.font = '20px sans-serif';
      ctx.fillText(`Player of the Match: ${match.motmName}`, 48, 444);
    }

    ctx.fillStyle = '#64748B';
    ctx.font = '14px sans-serif';
    ctx.fillText('Generated by ScoreGhor', 48, 480);
  }, [showWinnerCard, match, sideInfo, inn1Stats, inn2Stats]);

  if (!isOpen) return null;

  const persistMatch = async (next: QuickMatchRecord) => {
    setMatch(next);
    setSaving(true);
    try {
      const saved = await saveQuickMatch(next);
      setMatch(saved);
      onSaved(saved);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateQuickMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const pA = parsePlayersList(teamAPlayersText, 'a');
    const pB = parsePlayersList(teamBPlayersText, 'b');
    const inn1BatSide: 'A' | 'B' =
      tossDecision === 'bat' ? tossWinner : tossWinner === 'A' ? 'B' : 'A';
    const batList = inn1BatSide === 'A' ? pA : pB;
    const bowlList = inn1BatSide === 'A' ? pB : pA;

    const newMatch: QuickMatchRecord = {
      id: `qm_${Date.now().toString(36)}`,
      ...(user?.emailVerified ? { ownerUid: user.uid } : {}),
      scorerName: scorerName.trim().slice(0, 80) || 'Guest Scorer',
      title: title.trim().slice(0, 100) || 'ScoreGhor Quick Match',
      venue: venue.trim().slice(0, 80) || 'Local Ground',
      oversLimit: Math.max(1, Math.min(50, Math.round(oversLimit || 6))),
      teamAName: teamAName.trim().slice(0, 64) || 'Team A',
      teamAShort: teamAShort.trim().toUpperCase().slice(0, 8) || 'TMA',
      teamAColor,
      teamBName: teamBName.trim().slice(0, 64) || 'Team B',
      teamBShort: teamBShort.trim().toUpperCase().slice(0, 8) || 'TMB',
      teamBColor,
      teamAPlayers: pA,
      teamBPlayers: pB,
      tossWinner,
      tossDecision,
      status: 'live',
      currentInnings: 1,
      strikerId: batList[0]?.id || '',
      nonStrikerId: batList[1]?.id || batList[0]?.id || '',
      bowlerId: bowlList[0]?.id || '',
      balls: [],
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };
    await persistMatch(newMatch);
  };

  const canScoreThisMatch =
    !match?.ownerUid || (user && user.uid === match.ownerUid);

  const recordQuickBall = async (params: {
    runsBat: number;
    extrasType: ExtrasType;
    extrasRuns: number;
    isWicket?: boolean;
    dismissalType?: DismissalType;
    dismissedPlayerId?: string;
    nextBatter?: string;
  }) => {
    if (!match || !sideInfo || !curStats) return;
    if (!match.strikerId || !match.nonStrikerId || !match.bowlerId) return;

    const isLegalDelivery = params.extrasType !== 'wide' && params.extrasType !== 'noball';
    const totalRuns = params.runsBat + params.extrasRuns;
    const prevLegal = curStats.legalBalls;
    const nextLegal = prevLegal + (isLegalDelivery ? 1 : 0);

    const newBall: BallEventRecord = {
      id: `qb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      inningsNumber: activeInnings,
      overNumber: Math.floor(prevLegal / 6),
      ballInOver: isLegalDelivery ? (prevLegal % 6) + 1 : prevLegal % 6,
      legalBallNumber: nextLegal,
      strikerId: match.strikerId,
      nonStrikerId: match.nonStrikerId,
      bowlerId: match.bowlerId,
      runsBat: params.runsBat,
      extrasType: params.extrasType,
      extrasRuns: params.extrasRuns,
      totalRuns,
      isLegalDelivery,
      isWicket: Boolean(params.isWicket),
      ...(params.isWicket && params.dismissalType ? { dismissalType: params.dismissalType } : {}),
      ...(params.isWicket && params.dismissedPlayerId
        ? { dismissedPlayerId: params.dismissedPlayerId }
        : {}),
      isFour: params.runsBat === 4,
      isSix: params.runsBat === 6,
      createdByUid: user?.uid || 'local',
    };

    const nextBalls = [...match.balls, newBall];
    const nextRuns = curStats.runs + totalRuns;
    const nextWickets = curStats.wickets + (params.isWicket ? 1 : 0);
    const maxWickets = Math.max(1, sideInfo.batPlayers.length - 1);
    const maxLegalBalls = match.oversLimit * 6;

    // Strike rotation & wicket batter replacement
    let nextStriker = match.strikerId;
    let nextNonStriker = match.nonStrikerId;
    if (params.isWicket && params.dismissedPlayerId) {
      const incoming = params.nextBatter || '';
      if (params.dismissedPlayerId === nextStriker) {
        nextStriker = incoming || nextNonStriker;
      } else {
        nextNonStriker = incoming || nextStriker;
      }
    }

    const crossedRuns = params.extrasType === 'wide' ? Math.max(0, params.extrasRuns - 1) : params.runsBat + (params.extrasType === 'bye' || params.extrasType === 'legbye' ? params.extrasRuns : 0);
    if (crossedRuns % 2 === 1) {
      const tmp = nextStriker;
      nextStriker = nextNonStriker;
      nextNonStriker = tmp;
    }
    if (isLegalDelivery && nextLegal % 6 === 0 && nextLegal < maxLegalBalls) {
      const tmp = nextStriker;
      nextStriker = nextNonStriker;
      nextNonStriker = tmp;
    }

    // Status progression
    let nextStatus = match.status;
    let winnerSide = match.winnerSide;
    let resultText = match.resultText;
    let motmName = match.motmName;

    const innComplete = nextWickets >= maxWickets || nextLegal >= maxLegalBalls;
    if (activeInnings === 1 && innComplete) {
      nextStatus = 'innings_break';
    } else if (activeInnings === 2 && inn1Stats) {
      const target = inn1Stats.runs + 1;
      if (nextRuns >= target) {
        nextStatus = 'completed';
        winnerSide = sideInfo.batSide;
        const wkRemain = Math.max(1, sideInfo.batPlayers.length - 1 - nextWickets);
        resultText = `${sideInfo.batTeamName} won by ${wkRemain} wicket${wkRemain > 1 ? 's' : ''}`;
      } else if (innComplete) {
        nextStatus = 'completed';
        if (nextRuns === inn1Stats.runs) {
          winnerSide = 'tie';
          resultText = 'Match Tied!';
        } else {
          winnerSide = sideInfo.bowlSide;
          const margin = inn1Stats.runs - nextRuns;
          resultText = `${sideInfo.bowlTeamName} won by ${margin} run${margin > 1 ? 's' : ''}`;
        }
      }
      if (nextStatus === 'completed') {
        // Compute quick MOTM by highest combined impact
        const scoreMap = new Map<string, number>();
        for (const bl of nextBalls) {
          scoreMap.set(bl.strikerId, (scoreMap.get(bl.strikerId) || 0) + bl.runsBat);
          if (bl.isWicket && bl.dismissalType !== 'Run Out') {
            scoreMap.set(bl.bowlerId, (scoreMap.get(bl.bowlerId) || 0) + 25);
          }
        }
        let bestId = '';
        let bestPts = -1;
        scoreMap.forEach((pts, pid) => {
          if (pts > bestPts) {
            bestPts = pts;
            bestId = pid;
          }
        });
        motmName = allPlayers.find((p) => p.id === bestId)?.name || '';
        setShowWinnerCard(true);
      }
    }

    setExtrasType(null);
    setWicketOpen(false);
    await persistMatch({
      ...match,
      balls: nextBalls,
      strikerId: nextStriker,
      nonStrikerId: nextNonStriker,
      status: nextStatus,
      ...(winnerSide ? { winnerSide } : {}),
      ...(resultText ? { resultText } : {}),
      ...(motmName ? { motmName } : {}),
    });
  };

  const handleStartSecondInnings = async () => {
    if (!match || !sideInfo) return;
    const bat2Players = sideInfo.inn1BowlSide === 'A' ? match.teamAPlayers : match.teamBPlayers;
    const bowl2Players = sideInfo.inn1BatSide === 'A' ? match.teamAPlayers : match.teamBPlayers;
    await persistMatch({
      ...match,
      status: 'live',
      currentInnings: 2,
      strikerId: bat2Players[0]?.id || '',
      nonStrikerId: bat2Players[1]?.id || bat2Players[0]?.id || '',
      bowlerId: bowl2Players[0]?.id || '',
    });
  };

  const handleUndoBall = async () => {
    if (!match || match.balls.length === 0) return;
    const last = match.balls[match.balls.length - 1];
    const remaining = match.balls.slice(0, -1);
    setShowWinnerCard(false);
    await persistMatch({
      ...match,
      balls: remaining,
      currentInnings: last.inningsNumber,
      status: 'live',
      strikerId: last.strikerId,
      nonStrikerId: last.nonStrikerId,
      bowlerId: last.bowlerId,
      winnerSide: undefined,
      resultText: undefined,
      motmName: undefined,
    });
  };

  const handleDownloadQuickCard = () => {
    if (!cardCanvasRef.current || !match) return;
    const url = cardCanvasRef.current.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `ScoreGhor_QuickMatch_${match.teamAShort}_vs_${match.teamBShort}.png`;
    a.click();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="broadcast-surface flex max-h-[94dvh] w-full max-w-2xl flex-col rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-500/15 text-teal-300">
              <Zap className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold text-white sm:text-lg">
                {match ? match.title : t('নতুন Quick Match', 'New Quick Match')}
              </h2>
              <p className="truncate text-[11px] text-slate-400">
                {match
                  ? `${match.teamAShort} vs ${match.teamBShort} · ${match.oversLimit} Ov · Scorer: ${match.scorerName}`
                  : t('টুর্নামেন্ট ছাড়াই তাৎক্ষণিক একক ম্যাচ স্কোরিং', 'Instant standalone match scoring without creating a tournament')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label={t('বন্ধ করুন', 'Close')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* SETUP FORM */}
          {!match && (
            <form onSubmit={(e) => void handleCreateQuickMatch(e)} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    {t('ম্যাচের নাম / শিরোনাম', 'Match Title')}
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    {t('স্কোরারের নাম', 'Scorer Name')}
                  </label>
                  <input
                    type="text"
                    required
                    value={scorerName}
                    onChange={(e) => setScorerName(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    {t('ভেন্যু / মাঠ', 'Venue / Location')}
                  </label>
                  <input
                    type="text"
                    value={venue}
                    onChange={(e) => setVenue(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    {t('ওভার (Overs)', 'Overs')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    required
                    value={oversLimit}
                    onChange={(e) => setOversLimit(Number(e.target.value))}
                    className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 font-mono-num text-sm text-white"
                  />
                </div>
              </div>

              {/* Team A & B Setup */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-800 bg-[#070F1E]/75 p-3.5 space-y-2.5">
                  <div className="text-xs font-bold text-teal-300">{t('দল ১ (Team A)', 'Team A')}</div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={teamAName}
                      onChange={(e) => setTeamAName(e.target.value)}
                      placeholder="Team A Name"
                      className="min-w-0 flex-1 min-h-[40px] rounded-lg border border-slate-700 bg-[#091326] px-2.5 text-sm text-white"
                    />
                    <input
                      type="text"
                      required
                      maxLength={6}
                      value={teamAShort}
                      onChange={(e) => setTeamAShort(e.target.value.toUpperCase())}
                      className="w-16 min-h-[40px] rounded-lg border border-slate-700 bg-[#091326] px-2 text-center font-mono-num text-xs font-bold text-white"
                    />
                    <input
                      type="color"
                      value={teamAColor}
                      onChange={(e) => setTeamAColor(e.target.value)}
                      className="h-10 w-10 shrink-0 rounded-lg border border-slate-700 bg-[#091326] p-0.5"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={teamAPlayersText}
                    onChange={(e) => setTeamAPlayersText(e.target.value)}
                    placeholder={t('খেলোয়াড়দের নাম (কমা দিয়ে)', 'Player names (comma separated)')}
                    className="w-full rounded-lg border border-slate-700 bg-[#091326] px-2.5 py-2 text-xs text-slate-200"
                  />
                </div>

                <div className="rounded-xl border border-slate-800 bg-[#070F1E]/75 p-3.5 space-y-2.5">
                  <div className="text-xs font-bold text-amber-300">{t('দল ২ (Team B)', 'Team B')}</div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={teamBName}
                      onChange={(e) => setTeamBName(e.target.value)}
                      placeholder="Team B Name"
                      className="min-w-0 flex-1 min-h-[40px] rounded-lg border border-slate-700 bg-[#091326] px-2.5 text-sm text-white"
                    />
                    <input
                      type="text"
                      required
                      maxLength={6}
                      value={teamBShort}
                      onChange={(e) => setTeamBShort(e.target.value.toUpperCase())}
                      className="w-16 min-h-[40px] rounded-lg border border-slate-700 bg-[#091326] px-2 text-center font-mono-num text-xs font-bold text-white"
                    />
                    <input
                      type="color"
                      value={teamBColor}
                      onChange={(e) => setTeamBColor(e.target.value)}
                      className="h-10 w-10 shrink-0 rounded-lg border border-slate-700 bg-[#091326] p-0.5"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={teamBPlayersText}
                    onChange={(e) => setTeamBPlayersText(e.target.value)}
                    placeholder={t('খেলোয়াড়দের নাম (কমা দিয়ে)', 'Player names (comma separated)')}
                    className="w-full rounded-lg border border-slate-700 bg-[#091326] px-2.5 py-2 text-xs text-slate-200"
                  />
                </div>
              </div>

              {/* Toss */}
              <div className="grid gap-3 rounded-xl border border-slate-800 bg-[#070F1E]/75 p-3.5 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    {t('টস জয়ী দল', 'Toss Winner')}
                  </label>
                  <div className="mt-1.5 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setTossWinner('A')}
                      className={`min-h-[40px] rounded-lg border px-2 text-xs font-semibold ${
                        tossWinner === 'A'
                          ? 'border-teal-400 bg-teal-600/30 text-white'
                          : 'border-slate-700 bg-[#091326] text-slate-300'
                      }`}
                    >
                      {teamAShort || 'A'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTossWinner('B')}
                      className={`min-h-[40px] rounded-lg border px-2 text-xs font-semibold ${
                        tossWinner === 'B'
                          ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                          : 'border-slate-700 bg-[#091326] text-slate-300'
                      }`}
                    >
                      {teamBShort || 'B'}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    {t('টস সিদ্ধান্ত', 'Toss Decision')}
                  </label>
                  <div className="mt-1.5 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setTossDecision('bat')}
                      className={`min-h-[40px] rounded-lg border px-2 text-xs font-semibold ${
                        tossDecision === 'bat'
                          ? 'border-teal-400 bg-teal-600/30 text-white'
                          : 'border-slate-700 bg-[#091326] text-slate-300'
                      }`}
                    >
                      {t('ব্যাটিং (Bat)', 'Bat')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTossDecision('bowl')}
                      className={`min-h-[40px] rounded-lg border px-2 text-xs font-semibold ${
                        tossDecision === 'bowl'
                          ? 'border-teal-400 bg-teal-600/30 text-white'
                          : 'border-slate-700 bg-[#091326] text-slate-300'
                      }`}
                    >
                      {t('বোলিং (Bowl)', 'Bowl')}
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="flex w-full min-h-[46px] items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 text-sm font-bold text-white hover:bg-teal-500 disabled:opacity-50"
              >
                <Play className="h-4 w-4" />
                <span>{t('Quick Match শুরু করুন', 'Start Quick Match')}</span>
              </button>
            </form>
          )}

          {/* ACTIVE / COMPLETED QUICK MATCH */}
          {match && sideInfo && curStats && (
            <div className="space-y-4">
              {/* Scoreboard Banner */}
              <div
                className="rounded-2xl border border-slate-700/80 bg-[#070F1E] p-4"
                style={{ borderTop: `3px solid ${sideInfo.batColor}` }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                  <span>
                    {activeInnings === 1 ? t('১ম ইনিংস', '1st Innings') : t('২য় ইনিংস', '2nd Innings')} ·{' '}
                    {sideInfo.batTeamName} vs {sideInfo.bowlTeamName}
                  </span>
                  <span className="inline-flex items-center gap-1 text-teal-300">
                    <Shield className="h-3.5 w-3.5" />
                    <span>{t('স্কোরার', 'Scorer')}: {match.scorerName}</span>
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <div className="font-display text-4xl font-bold text-white tabular-nums">
                      {curStats.runs}/{curStats.wickets}
                      <span className="ml-2 text-lg font-medium text-teal-300">
                        ({curStats.oversText}/{match.oversLimit} Ov)
                      </span>
                    </div>
                    {activeInnings === 2 && inn1Stats && (
                      <div className="mt-1 text-xs font-semibold text-amber-300">
                        {t('টার্গেট', 'Target')}: {inn1Stats.runs + 1} ·{' '}
                        {t('প্রয়োজন', 'Need')} {Math.max(0, inn1Stats.runs + 1 - curStats.runs)}{' '}
                        {t('রান', 'runs')} ({Math.max(0, match.oversLimit * 6 - curStats.legalBalls)} balls)
                      </div>
                    )}
                  </div>

                  {match.status === 'completed' && (
                    <button
                      type="button"
                      onClick={() => setShowWinnerCard((prev) => !prev)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
                    >
                      <Trophy className="h-3.5 w-3.5" />
                      <span>{showWinnerCard ? t('স্কোর দেখুন', 'Hide Card') : t('Winner Card', 'Winner Card')}</span>
                    </button>
                  )}
                </div>

                {match.resultText && (
                  <div className="mt-3 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3 py-2 text-xs font-bold text-amber-200">
                    {match.resultText}
                    {match.motmName ? ` · MOTM: ${match.motmName}` : ''}
                  </div>
                )}

                {/* Recent Balls */}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {curStats.innBalls.slice(-12).map((b) => {
                    const badge = formatBallBadge(b);
                    return (
                      <span
                        key={b.id}
                        className={`inline-flex h-7 min-w-[28px] items-center justify-center rounded-lg px-2 font-mono-num text-xs font-bold ${
                          badge.kind === 'wicket'
                            ? 'bg-rose-600 text-white'
                            : badge.kind === 'six'
                              ? 'bg-amber-500 text-slate-950'
                              : badge.kind === 'four'
                                ? 'bg-teal-500 text-slate-950'
                                : 'bg-slate-800 text-slate-200'
                        }`}
                      >
                        {badge.label}
                      </span>
                    );
                  })}
                </div>
              </div>

              {/* Automatic Winner Photocard Preview */}
              {match.status === 'completed' && showWinnerCard && (
                <div className="space-y-3 rounded-2xl border border-amber-400/30 bg-[#070F1E] p-4">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-300">
                      <Award className="h-4 w-4" />
                      <span>{t('অটোমেটিক উইনার ফটোকার্ড', 'Ready Winner Photocard')}</span>
                    </span>
                    <button
                      type="button"
                      onClick={handleDownloadQuickCard}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-teal-600 px-3 text-xs font-semibold text-white hover:bg-teal-500"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{t('ডাউনলোড PNG', 'Download PNG')}</span>
                    </button>
                  </div>
                  <div className="overflow-hidden rounded-xl border border-slate-700">
                    <canvas ref={cardCanvasRef} className="h-auto w-full" />
                  </div>
                </div>
              )}

              {/* Innings Break Banner */}
              {match.status === 'innings_break' && canScoreThisMatch && (
                <div className="rounded-2xl border border-teal-500/40 bg-teal-950/30 p-4 text-center space-y-3">
                  <div className="text-sm font-bold text-white">
                    {t('১ম ইনিংস সমাপ্ত!', '1st Innings Complete!')} ({inn1Stats?.runs}/{inn1Stats?.wickets})
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleStartSecondInnings()}
                    className="min-h-[42px] rounded-xl bg-teal-600 px-5 text-sm font-bold text-white hover:bg-teal-500"
                  >
                    {t('২য় ইনিংস শুরু করুন', 'Start 2nd Innings')}
                  </button>
                </div>
              )}

              {/* Live Crease Controls + Scoring Pad */}
              {match.status === 'live' && canScoreThisMatch && (
                <>
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    <div>
                      <label className="block text-[11px] font-medium text-teal-300">
                        {t('স্ট্রাইকার*', 'Striker*')}
                      </label>
                      <select
                        value={match.strikerId || ''}
                        onChange={(e) =>
                          void persistMatch({ ...match, strikerId: e.target.value })
                        }
                        className="mt-1 w-full min-h-[40px] rounded-xl border border-slate-700 bg-[#070F1E] px-2.5 text-xs text-white"
                      >
                        {sideInfo.batPlayers.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({curStats.batStats.get(p.id)?.runs ?? 0})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-400">
                        {t('নন-স্ট্রাইকার', 'Non-Striker')}
                      </label>
                      <select
                        value={match.nonStrikerId || ''}
                        onChange={(e) =>
                          void persistMatch({ ...match, nonStrikerId: e.target.value })
                        }
                        className="mt-1 w-full min-h-[40px] rounded-xl border border-slate-700 bg-[#070F1E] px-2.5 text-xs text-white"
                      >
                        {sideInfo.batPlayers.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({curStats.batStats.get(p.id)?.runs ?? 0})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-amber-300">
                        {t('বোলার', 'Bowler')}
                      </label>
                      <select
                        value={match.bowlerId || ''}
                        onChange={(e) =>
                          void persistMatch({ ...match, bowlerId: e.target.value })
                        }
                        className="mt-1 w-full min-h-[40px] rounded-xl border border-slate-700 bg-[#070F1E] px-2.5 text-xs text-white"
                      >
                        {sideInfo.bowlPlayers.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({curStats.bowlStats.get(p.id)?.wickets ?? 0}/
                            {curStats.bowlStats.get(p.id)?.runs ?? 0})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Run Buttons */}
                  <div className="grid grid-cols-6 gap-2">
                    {[0, 1, 2, 3, 4, 6].map((run) => (
                      <button
                        key={run}
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          void recordQuickBall({ runsBat: run, extrasType: 'none', extrasRuns: 0 })
                        }
                        className={`min-h-[48px] rounded-xl font-mono-num text-lg font-bold transition-transform active:scale-95 ${
                          run === 6
                            ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                            : run === 4
                              ? 'bg-teal-500 text-slate-950 hover:bg-teal-400'
                              : 'border border-slate-700 bg-[#070F1E] text-white hover:bg-slate-800'
                        }`}
                      >
                        {run}
                      </button>
                    ))}
                  </div>

                  {/* Extras, Wicket, Swap & Undo */}
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                    <button
                      type="button"
                      onClick={() => setExtrasType('wide')}
                      className="min-h-[42px] rounded-xl border border-orange-500/40 bg-orange-950/30 text-xs font-bold text-orange-200"
                    >
                      Wide
                    </button>
                    <button
                      type="button"
                      onClick={() => setExtrasType('noball')}
                      className="min-h-[42px] rounded-xl border border-orange-500/40 bg-orange-950/30 text-xs font-bold text-orange-200"
                    >
                      No Ball
                    </button>
                    <button
                      type="button"
                      onClick={() => setExtrasType('bye')}
                      className="min-h-[42px] rounded-xl border border-sky-500/40 bg-sky-950/30 text-xs font-bold text-sky-200"
                    >
                      Bye / LB
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDismissedId(match.strikerId || '');
                        const avail = sideInfo.batPlayers.find(
                          (p) =>
                            p.id !== match.strikerId &&
                            p.id !== match.nonStrikerId &&
                            !curStats.outIds.has(p.id)
                        );
                        setNextBatterId(avail?.id || '');
                        setWicketOpen(true);
                      }}
                      className="min-h-[42px] rounded-xl bg-rose-600 text-xs font-bold text-white hover:bg-rose-500"
                    >
                      WICKET
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void persistMatch({
                          ...match,
                          strikerId: match.nonStrikerId,
                          nonStrikerId: match.strikerId,
                        })
                      }
                      className="inline-flex min-h-[42px] items-center justify-center gap-1 rounded-xl border border-slate-700 bg-[#070F1E] text-xs font-semibold text-slate-200"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" />
                      <span>Swap</span>
                    </button>
                    <button
                      type="button"
                      disabled={match.balls.length === 0}
                      onClick={() => void handleUndoBall()}
                      className="inline-flex min-h-[42px] items-center justify-center gap-1 rounded-xl border border-slate-700 bg-[#070F1E] text-xs font-semibold text-slate-200 disabled:opacity-40"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Undo</span>
                    </button>
                  </div>

                  {/* Extras Sub-picker */}
                  {extrasType && (
                    <div className="rounded-xl border border-orange-500/35 bg-[#070F1E] p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs font-semibold text-orange-200">
                        <span>
                          {extrasType === 'wide'
                            ? t('ওয়াইড + অতিরিক্ত রান', 'Wide + Extra Runs')
                            : extrasType === 'noball'
                              ? t('নো-বল + ব্যাটসম্যান রান', 'No Ball + Batter Runs')
                              : t('বাই / লেগ বাই রান', 'Bye / Leg-Bye Runs')}
                        </span>
                        <button type="button" onClick={() => setExtrasType(null)} className="text-slate-400">
                          ✕
                        </button>
                      </div>
                      <div className="grid grid-cols-5 gap-2">
                        {[0, 1, 2, 3, 4].map((extraVal) => (
                          <button
                            key={extraVal}
                            type="button"
                            onClick={() =>
                              void recordQuickBall({
                                runsBat: extrasType === 'noball' ? extraVal : 0,
                                extrasType,
                                extrasRuns:
                                  extrasType === 'wide'
                                    ? 1 + extraVal
                                    : extrasType === 'noball'
                                      ? 1
                                      : Math.max(1, extraVal),
                              })
                            }
                            className="min-h-[38px] rounded-lg border border-slate-700 bg-[#0D1B2E] font-mono-num text-xs font-bold text-white hover:border-teal-400"
                          >
                            {extrasType === 'wide'
                              ? `WD+${extraVal}`
                              : extrasType === 'noball'
                                ? `NB+${extraVal}`
                                : `B+${Math.max(1, extraVal)}`}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Wicket Sub-picker */}
                  {wicketOpen && (
                    <div className="rounded-xl border border-rose-500/40 bg-[#070F1E] p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between text-xs font-bold text-rose-300">
                        <span>{t('উইকেট বিস্তারিত', 'Wicket Details')}</span>
                        <button type="button" onClick={() => setWicketOpen(false)} className="text-slate-400">
                          ✕
                        </button>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-3">
                        <select
                          value={dismissalType}
                          onChange={(e) => setDismissalType(e.target.value as DismissalType)}
                          className="min-h-[38px] rounded-lg border border-slate-700 bg-[#0D1B2E] px-2.5 text-xs text-white"
                        >
                          {DISMISSAL_TYPES.map((d) => (
                            <option key={d} value={d}>{d}</option>
                          ))}
                        </select>
                        <select
                          value={dismissedId}
                          onChange={(e) => setDismissedId(e.target.value)}
                          className="min-h-[38px] rounded-lg border border-slate-700 bg-[#0D1B2E] px-2.5 text-xs text-white"
                        >
                          <option value={match.strikerId}>
                            {curStats.nameOf(match.strikerId)}
                          </option>
                          <option value={match.nonStrikerId}>
                            {curStats.nameOf(match.nonStrikerId)}
                          </option>
                        </select>
                        <select
                          value={nextBatterId}
                          onChange={(e) => setNextBatterId(e.target.value)}
                          className="min-h-[38px] rounded-lg border border-slate-700 bg-[#0D1B2E] px-2.5 text-xs text-white"
                        >
                          <option value="">{t('নতুন ব্যাটার', 'Next Batter')}</option>
                          {sideInfo.batPlayers
                            .filter((p) => !curStats.outIds.has(p.id))
                            .map((p) => (
                              <option key={p.id} value={p.id}>{p.name}</option>
                            ))}
                        </select>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void recordQuickBall({
                            runsBat: 0,
                            extrasType: 'none',
                            extrasRuns: 0,
                            isWicket: true,
                            dismissalType,
                            dismissedPlayerId: dismissedId || match.strikerId,
                            nextBatter: nextBatterId,
                          })
                        }
                        className="inline-flex w-full min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-rose-600 text-xs font-bold text-white"
                      >
                        <Check className="h-4 w-4" />
                        <span>{t('উইকেট কনফার্ম করুন', 'Confirm Wicket')}</span>
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
