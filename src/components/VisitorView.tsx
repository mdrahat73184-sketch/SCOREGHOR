import React, { useEffect, useMemo, useRef, useState } from 'react';
import { collection, doc, onSnapshot, orderBy, query } from 'firebase/firestore';
import { AnimatePresence, motion } from 'motion/react';
import {
  Archive,
  ArrowLeft,
  Award,
  Calendar,
  ChevronDown,
  ChevronUp,
  Coins,
  MapPin,
  Search,
  Share2,
  Shield,
  Trophy,
  UserCheck,
  Users,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import stadiumHeroImg from '../assets/images/crownpitch_stadium_hero_1797328184860.jpg';
import scoreghorLogoImg from '../assets/images/scoreghor_logo_1797352743232.jpg';
import {
  BallEventRecord,
  MatchRecord,
  MATCH_STAGE_BN,
  PlayerAggregateStats,
  PlayerRecord,
  PointsStandingRow,
  SeasonArchiveDoc,
  SeasonConfig,
  SEASON_STATUS_BN,
  SEASON_STATUS_EN,
  TeamRecord,
  VisitorTab,
} from '../types/npl';
import {
  calcRunRate,
  computeInningsFromBalls,
  computeWinProbability,
  formatBallBadge,
  recommendManOfTheMatch,
  resolveInningsTeams,
} from '../utils/cricketStats';
import { AuctionStage } from './AuctionStage';
import { FirestoreAvatar, TeamCoverBanner } from './FirestoreAvatar';
import { MatchScorecardModal } from './MatchScorecardModal';
import { PlayerProfileModal } from './PlayerProfileModal';
import { ShareResultModal } from './ShareResultModal';
import { SkeletonCard } from './SkeletonCard';

interface VisitorViewProps {
  activeTab: VisitorTab;
  onSelectTab: (tab: VisitorTab) => void;
  activeSeason: SeasonConfig | null;
  featuredMatchId?: string;
  teams: TeamRecord[];
  players: PlayerRecord[];
  matches: MatchRecord[];
  standings: PointsStandingRow[];
  playerStats: PlayerAggregateStats[];
  archives: SeasonArchiveDoc[];
  loadingData: boolean;
  onOpenLogin: () => void;
  onBackToHome?: () => void;
}

const STADIUM_HERO_IMG = stadiumHeroImg;
const CREST_IMG = scoreghorLogoImg;

export const VisitorView: React.FC<VisitorViewProps> = ({
  activeTab,
  onSelectTab,
  activeSeason,
  featuredMatchId,
  teams,
  players,
  matches,
  standings,
  playerStats,
  archives,
  loadingData,
  onOpenLogin,
  onBackToHome,
}) => {
  const { lang, t } = useLanguage();
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [crestImgFailed, setCrestImgFailed] = useState(false);

  // Live Match Broadcast Priority:
  // 1) Any match currently live / innings_break / toss (preferring featuredMatchId if active, else latest active)
  // 2) Explicitly featured match if it exists
  // 3) Most recent completed match, else first scheduled match
  const targetLiveMatchId = useMemo(() => {
    const activeMatches = matches.filter(
      (m) => m.status === 'live' || m.status === 'innings_break' || m.status === 'toss'
    );
    if (activeMatches.length > 0) {
      if (featuredMatchId && activeMatches.some((m) => m.id === featuredMatchId)) {
        return featuredMatchId;
      }
      return activeMatches[activeMatches.length - 1].id;
    }
    if (featuredMatchId && matches.some((m) => m.id === featuredMatchId)) {
      return featuredMatchId;
    }
    const completed = [...matches].reverse().find((m) => m.status === 'completed');
    return completed?.id || matches[0]?.id || '';
  }, [featuredMatchId, matches]);

  const [liveMatch, setLiveMatch] = useState<MatchRecord | null>(null);
  const [liveBalls, setLiveBalls] = useState<BallEventRecord[]>([]);
  const [ballCue, setBallCue] = useState<{
    kind: 'four' | 'six' | 'wicket' | 'special';
    tag: string;
  } | null>(null);
  const lastBallIdRef = useRef<string | null>(null);
  const hasInitializedBallsRef = useRef(false);
  const cueTimerRef = useRef<number | null>(null);

  // Modals & Filters
  const [scorecardMatch, setScorecardMatch] = useState<MatchRecord | null>(null);
  const [shareMatch, setShareMatch] = useState<MatchRecord | null>(null);
  const [selectedProfilePlayerId, setSelectedProfilePlayerId] = useState<string | null>(null);
  const [fixtureFilter, setFixtureFilter] = useState<'all' | 'group' | 'knockout' | 'completed'>('all');
  const [statsView, setStatsView] = useState<
    'points' | 'breakdown' | 'orange' | 'purple' | 'mvp' | 'archive'
  >('points');
  const [playerSearch, setPlayerSearch] = useState('');
  const [playerRoleFilter, setPlayerRoleFilter] = useState('all');
  const [playerCategoryFilter, setPlayerCategoryFilter] = useState('all');
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [expandedPlayerId, setExpandedPlayerId] = useState<string | null>(null);

  const triggerBallCue = (kind: 'four' | 'six' | 'wicket' | 'special', tag: string) => {
    if (cueTimerRef.current) window.clearTimeout(cueTimerRef.current);
    setBallCue({ kind, tag });
    cueTimerRef.current = window.setTimeout(() => setBallCue(null), 2200);
  };

  useEffect(() => {
    if (!targetLiveMatchId) {
      setLiveMatch(null);
      setLiveBalls([]);
      return;
    }

    lastBallIdRef.current = null;
    hasInitializedBallsRef.current = false;
    const mPath = `matches/${targetLiveMatchId}`;
    const unsubM = onSnapshot(
      doc(db, 'matches', targetLiveMatchId),
      (snap) => {
        if (snap.exists()) {
          setLiveMatch({ id: snap.id, ...(snap.data() as Omit<MatchRecord, 'id'>) });
        } else {
          setLiveMatch(null);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, mPath)
    );

    const bPath = `matches/${targetLiveMatchId}/balls`;
    const unsubB = onSnapshot(
      query(collection(db, 'matches', targetLiveMatchId, 'balls'), orderBy('createdAt', 'asc')),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<BallEventRecord, 'id'>),
        }));
        const latest = list[list.length - 1];
        if (hasInitializedBallsRef.current && latest && latest.id !== lastBallIdRef.current) {
          const badge = formatBallBadge(latest);
          if (badge.kind === 'wicket') {
            triggerBallCue('wicket', `W · ${latest.dismissalType || 'OUT'}`);
          } else if (badge.kind === 'six') {
            triggerBallCue('six', latest.extrasType === 'noball' ? `${badge.label} · Six` : '6 · Six');
          } else if (badge.kind === 'four') {
            triggerBallCue('four', latest.extrasType === 'noball' ? `${badge.label} · Boundary` : '4 · Boundary');
          } else if (
            badge.kind === 'wide' ||
            badge.kind === 'noball' ||
            badge.kind === 'extra'
          ) {
            const labelMap: Record<string, string> = {
              wide: `WD · ${badge.label}`,
              noball: `NB · ${badge.label}`,
              bye: `B · ${badge.label}`,
              legbye: `LB · ${badge.label}`,
            };
            triggerBallCue('special', labelMap[latest.extrasType] || badge.label);
          }
        }
        hasInitializedBallsRef.current = true;
        if (latest) lastBallIdRef.current = latest.id;
        setLiveBalls(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, bPath)
    );

    return () => {
      unsubM();
      unsubB();
    };
  }, [targetLiveMatchId]);

  const playersById = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const teamsById = useMemo(() => new Map(teams.map((tm) => [tm.id, tm])), [teams]);
  const statsByPlayerId = useMemo(
    () => new Map(playerStats.map((s) => [s.playerId, s])),
    [playerStats]
  );

  const liveInningsNum: 1 | 2 = liveMatch?.currentInnings === 2 ? 2 : 1;
  const computedLive = useMemo(() => {
    if (!liveMatch) return null;
    return computeInningsFromBalls(liveMatch, liveInningsNum, liveBalls, playersById);
  }, [liveMatch, liveInningsNum, liveBalls, playersById]);

  const winProb = useMemo(() => {
    if (!liveMatch) return null;
    return computeWinProbability(liveMatch, computedLive);
  }, [liveMatch, computedLive]);

  const liveMotm = useMemo(() => {
    if (!liveMatch || liveMatch.status !== 'completed') return null;
    if (liveMatch.manOfTheMatchPlayerId) {
      const p = playersById.get(liveMatch.manOfTheMatchPlayerId);
      if (p) {
        const inn1 = computeInningsFromBalls(liveMatch, 1, liveBalls, playersById);
        const inn2 = computeInningsFromBalls(liveMatch, 2, liveBalls, playersById);
        const bat =
          inn1.battingCard.find((b) => b.playerId === p.id) ||
          inn2.battingCard.find((b) => b.playerId === p.id);
        const bowl =
          inn1.bowlingCard.find((b) => b.playerId === p.id) ||
          inn2.bowlingCard.find((b) => b.playerId === p.id);
        const parts: string[] = [];
        if (bat) parts.push(`${bat.runs} (${bat.balls})`);
        if (bowl && (bowl.wickets > 0 || bowl.legalBalls > 0)) {
          parts.push(`${bowl.wickets}/${bowl.runsConceded}`);
        }
        return {
          player: p,
          summary: parts.join(' · ') || p.playingRole,
        };
      }
    }
    const rec = recommendManOfTheMatch(liveMatch, liveBalls, playersById);
    if (!rec) return null;
    const p = playersById.get(rec.playerId);
    if (!p) return null;
    return { player: p, summary: rec.summary };
  }, [liveMatch, liveBalls, playersById]);

  const activeSummary = liveMatch
    ? liveInningsNum === 2
      ? liveMatch.innings2Summary
      : liveMatch.innings1Summary
    : undefined;

  const currentStrikerCard = computedLive?.battingCard.find(
    (b) => b.playerId === activeSummary?.strikerId
  );
  const currentNonStrikerCard = computedLive?.battingCard.find(
    (b) => b.playerId === activeSummary?.nonStrikerId
  );
  const currentBowlerCard = computedLive?.bowlingCard.find(
    (b) => b.playerId === activeSummary?.bowlerId
  );

  // Leaderboards
  const orangeCapList = useMemo(
    () => [...playerStats].filter((p) => p.runs > 0).sort((a, b) => b.runs - a.runs),
    [playerStats]
  );
  const purpleCapList = useMemo(
    () =>
      [...playerStats]
        .filter((p) => p.wickets > 0)
        .sort((a, b) => (b.wickets !== a.wickets ? b.wickets - a.wickets : a.economy - b.economy)),
    [playerStats]
  );
  const mvpList = useMemo(
    () => [...playerStats].filter((p) => p.mvpPoints > 0).sort((a, b) => b.mvpPoints - a.mvpPoints),
    [playerStats]
  );

  // Statistics Breakdown lists: Most Sixes, Highest Strike Rate, Most Economical Bowlers
  const mostSixesList = useMemo(
    () =>
      [...playerStats]
        .filter((p) => p.sixes > 0)
        .sort((a, b) =>
          b.sixes !== a.sixes
            ? b.sixes - a.sixes
            : b.runs !== a.runs
              ? b.runs - a.runs
              : b.strikeRate - a.strikeRate
        ),
    [playerStats]
  );

  const hasMinBallsBatters = useMemo(
    () => playerStats.some((p) => p.ballsFaced >= 6),
    [playerStats]
  );
  const highestStrikeRateList = useMemo(() => {
    const pool = hasMinBallsBatters
      ? playerStats.filter((p) => p.ballsFaced >= 6)
      : playerStats.filter((p) => p.ballsFaced > 0);
    return [...pool].sort((a, b) =>
      b.strikeRate !== a.strikeRate ? b.strikeRate - a.strikeRate : b.runs - a.runs
    );
  }, [playerStats, hasMinBallsBatters]);

  const hasMinOversBowlers = useMemo(
    () => playerStats.some((p) => p.ballsBowled >= 6),
    [playerStats]
  );
  const economicalBowlersList = useMemo(() => {
    const pool = hasMinOversBowlers
      ? playerStats.filter((p) => p.ballsBowled >= 6)
      : playerStats.filter((p) => p.ballsBowled > 0);
    return [...pool].sort((a, b) =>
      a.economy !== b.economy
        ? a.economy - b.economy
        : b.wickets !== a.wickets
          ? b.wickets - a.wickets
          : b.dotBallsBowled - a.dotBallsBowled
    );
  }, [playerStats, hasMinOversBowlers]);

  const filteredMatches = useMemo(() => {
    return matches.filter((m) => {
      if (fixtureFilter === 'group') return m.stage === 'group';
      if (fixtureFilter === 'knockout') return m.stage !== 'group';
      if (fixtureFilter === 'completed') return m.status === 'completed';
      return true;
    });
  }, [matches, fixtureFilter]);

  const allCategoryNames = useMemo(() => {
    const names = new Set<string>();
    (activeSeason?.categories || []).forEach((c) => names.add(c.name));
    players.forEach((p) => {
      if (p.category) names.add(p.category);
    });
    return Array.from(names);
  }, [activeSeason?.categories, players]);

  const filteredPlayers = useMemo(() => {
    const q = playerSearch.trim().toLowerCase();
    return players.filter((p) => {
      if (playerRoleFilter !== 'all' && p.playingRole !== playerRoleFilter) return false;
      if (playerCategoryFilter !== 'all' && p.category !== playerCategoryFilter) return false;
      if (!q) return true;
      const teamName = p.teamId ? teamsById.get(p.teamId)?.name.toLowerCase() || '' : '';
      const teamShort = p.teamId ? teamsById.get(p.teamId)?.shortName.toLowerCase() || '' : '';
      const jersey = (p.jerseyNumber || '').toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        p.batch.toLowerCase().includes(q) ||
        jersey.includes(q) ||
        p.category.toLowerCase().includes(q) ||
        teamName.includes(q) ||
        teamShort.includes(q)
      );
    });
  }, [players, playerSearch, playerRoleFilter, playerCategoryFilter, teamsById]);

  const categoryRankings = useMemo(() => {
    return allCategoryNames
      .map((catName) => {
        const list = playerStats
          .filter((ps) => (ps.category || '') === catName)
          .sort((a, b) => {
            if (b.mvpPoints !== a.mvpPoints) return b.mvpPoints - a.mvpPoints;
            if (b.runs !== a.runs) return b.runs - a.runs;
            return b.wickets - a.wickets;
          });
        return { category: catName, players: list };
      })
      .filter((g) => g.players.length > 0);
  }, [allCategoryNames, playerStats]);

  const groupedStandings = useMemo(() => {
    const map = new Map<string, PointsStandingRow[]>();
    for (const row of standings) {
      const list = map.get(row.groupName) || [];
      list.push(row);
      map.set(row.groupName, list);
    }
    return Array.from(map.entries());
  }, [standings]);

  const parseMatchDateMs = (scheduledAt?: string): number => {
    if (!scheduledAt) return Number.MAX_SAFE_INTEGER;
    const tMs = Date.parse(scheduledAt);
    return Number.isNaN(tMs) ? Number.MAX_SAFE_INTEGER : tMs;
  };

  // Priority: Ongoing (live / innings_break / toss) -> Upcoming (scheduled) sorted by earliest date/time
  const ongoingAndUpcomingMatches = useMemo(() => {
    const rankStatus = (s: MatchRecord['status']) => {
      if (s === 'live' || s === 'innings_break') return 0;
      if (s === 'toss') return 1;
      if (s === 'scheduled') return 2;
      return 3;
    };
    return matches
      .filter((m) => m.status !== 'completed')
      .sort((a, b) => {
        const ra = rankStatus(a.status);
        const rb = rankStatus(b.status);
        if (ra !== rb) return ra - rb;
        const da = parseMatchDateMs(a.scheduledAt);
        const db = parseMatchDateMs(b.scheduledAt);
        if (da !== db) return da - db;
        return a.matchNumber - b.matchNumber;
      });
  }, [matches]);

  // Recent completed matches (most recent first)
  const recentCompletedMatches = useMemo(() => {
    return matches
      .filter((m) => m.status === 'completed')
      .sort((a, b) => {
        const da = parseMatchDateMs(a.scheduledAt);
        const db = parseMatchDateMs(b.scheduledAt);
        if (da !== Number.MAX_SAFE_INTEGER && db !== Number.MAX_SAFE_INTEGER && da !== db) {
          return db - da;
        }
        return b.matchNumber - a.matchNumber;
      });
  }, [matches]);

  // Hide the generic season hero banner when an active or completed match is on screen
  const showSeasonHeroBanner = !liveMatch || liveMatch.status === 'scheduled';

  const liveTeamA = liveMatch ? teamsById.get(liveMatch.teamAId) : undefined;
  const liveTeamB = liveMatch ? teamsById.get(liveMatch.teamBId) : undefined;
  const tossWinnerTeam = liveMatch?.tossWinnerTeamId
    ? teamsById.get(liveMatch.tossWinnerTeamId)
    : undefined;
  const tossBatFirstTeam =
    liveMatch && tossWinnerTeam && liveMatch.tossDecision
      ? teamsById.get(resolveInningsTeams(liveMatch).inn1BatTeamId)
      : undefined;

  const selectedTeam = selectedTeamId ? teamsById.get(selectedTeamId) || null : null;
  const selectedProfilePlayer = selectedProfilePlayerId
    ? playersById.get(selectedProfilePlayerId) || null
    : null;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-24 pt-5 md:px-6 md:pb-12">
      {/* Tournament Breadcrumb Header */}
      {onBackToHome && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800/90 bg-[#0B172A]/85 px-3.5 py-2.5">
          <button
            type="button"
            onClick={onBackToHome}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#070F1E] px-3 text-xs font-semibold text-teal-300 transition-colors hover:border-teal-400/60 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{t('সব টুর্নামেন্ট / হোম', 'All Tournaments / Home')}</span>
          </button>
          {activeSeason && (
            <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
              <span className="truncate font-bold text-white">{activeSeason.name}</span>
              {activeSeason.location && (
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                  <MapPin className="h-3 w-3 text-teal-400" />
                  {activeSeason.location}
                </span>
              )}
              <span className="rounded bg-teal-500/15 px-2 py-0.5 text-[10px] font-bold text-teal-300">
                {lang === 'en' ? SEASON_STATUS_EN[activeSeason.status] : SEASON_STATUS_BN[activeSeason.status]}
              </span>
            </div>
          )}
        </div>
      )}

      {/* TAB 1: LIVE HUB */}
      {activeTab === 'live' && (
        <div className="space-y-6">
          {/* Broadcast Hero Banner — ONLY visible when there is no live/toss/completed match */}
          {showSeasonHeroBanner && (
            <section className="relative overflow-hidden rounded-2xl border border-slate-700/40 bg-[#0A1628]">
              {!heroImgFailed ? (
                <img
                  src={STADIUM_HERO_IMG}
                  alt={t('ScoreGhor ক্রিকেট স্টেডিয়াম', 'ScoreGhor Cricket Stadium')}
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="absolute inset-0 h-full w-full object-cover opacity-35"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-br from-teal-950/70 via-[#070F1E] to-amber-950/30"
                />
              )}
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#070F1E] via-[#070F1E]/75 to-[#070F1E]/35"
              />

              <div className="relative z-10 flex flex-col gap-5 p-5 sm:p-7 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex items-start gap-4">
                  <div className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-amber-400/35 bg-[#070F1E] sm:h-20 sm:w-20">
                    {activeSeason?.logoPhotoId ? (
                      <FirestoreAvatar
                        photoId={activeSeason.logoPhotoId}
                        alt={activeSeason.name}
                        kind="team"
                        shortLabel={activeSeason.name.slice(0, 2).toUpperCase()}
                        sizeClass="h-16 w-16 sm:h-20 sm:w-20"
                      />
                    ) : !crestImgFailed ? (
                      <img
                        src={CREST_IMG}
                        alt="ScoreGhor Logo"
                        referrerPolicy="no-referrer"
                        onError={() => setCrestImgFailed(true)}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-amber-400">
                        <Trophy className="h-8 w-8" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-teal-300">
                      {activeSeason
                        ? `${activeSeason.year}${activeSeason.location ? ` · ${activeSeason.location}` : ''} · ${lang === 'en' ? SEASON_STATUS_EN[activeSeason.status] : SEASON_STATUS_BN[activeSeason.status]}`
                        : t('প্রিমিয়ার ক্রিকেট ব্রডকাস্ট হাব', 'Premier Cricket Broadcast Hub')}
                    </p>
                    <h1 className="font-display mt-1 text-2xl font-bold tracking-tight text-white sm:text-4xl [text-wrap:balance]">
                      {activeSeason?.name || (
                        <>
                          Score<span className="text-amber-400">Ghor</span>
                        </>
                      )}
                    </h1>
                    <p className="mt-1.5 max-w-xl text-xs text-slate-300 sm:text-sm">
                      {t(
                        `${teams.length}টি দল · ${players.length} জন খেলোয়াড় · ${matches.length}টি ম্যাচ`,
                        `${teams.length} Teams · ${players.length} Players · ${matches.length} Matches`
                      )}
                    </p>
                  </div>
                </div>

                {activeSeason && (
                  <div className="broadcast-glass grid grid-cols-3 gap-4 rounded-xl p-3.5 lg:min-w-[290px]">
                    <div>
                      <div className="text-[11px] text-slate-400">{t('ওভার', 'Overs')}</div>
                      <div className="font-mono-num text-base font-bold text-teal-300">
                        {activeSeason.oversPerInnings}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">{t('দল', 'Teams')}</div>
                      <div className="font-mono-num text-base font-bold text-amber-300">
                        {teams.length}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">{t('ম্যাচ', 'Matches')}</div>
                      <div className="font-mono-num text-base font-bold text-slate-100">
                        {matches.length}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Featured Live / Toss / Completed Match Broadcast Card */}
          {loadingData ? (
            <SkeletonCard lines={5} />
          ) : liveMatch && computedLive ? (
            <motion.section
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25 }}
              className={`broadcast-surface relative overflow-hidden rounded-2xl p-5 sm:p-6 transition-all duration-300 ${
                ballCue?.kind === 'wicket'
                  ? 'live-glow-wicket'
                  : ballCue?.kind === 'six'
                    ? 'live-glow-six'
                    : ballCue?.kind === 'four'
                      ? 'live-glow-four'
                      : ballCue?.kind === 'special'
                        ? 'live-glow-special'
                        : ''
              }`}
            >

              {/* Top Status & Actions Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                <div className="flex flex-wrap items-center gap-2.5 text-xs">
                  {(liveMatch.status === 'live' ||
                    liveMatch.status === 'innings_break' ||
                    liveMatch.status === 'toss') && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 px-2.5 py-1 font-bold text-rose-400">
                      <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
                      <span>
                        {liveMatch.status === 'toss'
                          ? t('TOSS', 'TOSS')
                          : liveMatch.status === 'innings_break'
                            ? t('ইনিংস বিরতি', 'INNINGS BREAK')
                            : 'LIVE'}
                      </span>
                    </span>
                  )}
                  {liveMatch.status === 'completed' && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 font-bold text-amber-300">
                      {t('সমাপ্ত', 'RESULT')}
                    </span>
                  )}
                  <span className="font-semibold text-slate-200">
                    Match #{liveMatch.matchNumber} · {MATCH_STAGE_BN[liveMatch.stage]}
                  </span>
                  {liveMatch.venue && (
                    <>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="text-slate-400">{liveMatch.venue}</span>
                    </>
                  )}
                  {liveMatch.activeScorerName && (
                    <>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="rounded bg-slate-800/80 px-2 py-0.5 text-[11px] text-teal-300">
                        {t('স্কোরার:', 'Scorer:')} {liveMatch.activeScorerName}
                      </span>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setScorecardMatch(liveMatch)}
                    className="min-h-[38px] rounded-xl border border-teal-500/40 bg-teal-500/15 px-3.5 text-xs font-semibold text-teal-200 hover:bg-teal-500/25"
                  >
                    {t('পূর্ণ স্কোরকার্ড', 'Full Scorecard')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShareMatch(liveMatch)}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-medium ${
                      liveMatch.status === 'completed'
                        ? 'border-amber-400/50 bg-amber-500/15 font-bold text-amber-200 hover:bg-amber-500/25'
                        : 'border-slate-700 text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    <Share2 className="h-3.5 w-3.5 text-amber-400" />
                    <span>
                      {liveMatch.status === 'completed'
                        ? t('উইনার ফটোকার্ড', 'Winner Card')
                        : t('শেয়ার', 'Share')}
                    </span>
                  </button>
                </div>
              </div>

              {/* Clean Matchup Header: Team A vs Team B */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800/90 bg-[#070F1E]/90 px-4 py-3">
                <div className="flex items-center gap-3">
                  <FirestoreAvatar
                    photoId={liveTeamA?.logoPhotoId}
                    alt={liveTeamA?.name || 'Team A'}
                    kind="team"
                    accentColor={liveTeamA?.primaryColor}
                    shortLabel={liveTeamA?.shortName}
                    sizeClass="h-10 w-10"
                  />
                  <div>
                    <div className="text-sm font-bold text-white sm:text-base">
                      {liveTeamA?.name || 'Team A'}
                    </div>
                    <div className="font-display text-[11px] text-teal-300">
                      {liveTeamA?.shortName}
                    </div>
                  </div>
                </div>

                <div className="font-display text-xs font-bold tracking-widest text-amber-400 sm:text-sm">
                  VS
                </div>

                <div className="flex items-center gap-3 text-right">
                  <div>
                    <div className="text-sm font-bold text-white sm:text-base">
                      {liveTeamB?.name || 'Team B'}
                    </div>
                    <div className="font-display text-[11px] text-amber-300">
                      {liveTeamB?.shortName}
                    </div>
                  </div>
                  <FirestoreAvatar
                    photoId={liveTeamB?.logoPhotoId}
                    alt={liveTeamB?.name || 'Team B'}
                    kind="team"
                    accentColor={liveTeamB?.primaryColor}
                    shortLabel={liveTeamB?.shortName}
                    sizeClass="h-10 w-10"
                  />
                </div>
              </div>

              {/* Toss Winner & Decision Strip */}
              {tossWinnerTeam && liveMatch.tossDecision && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-500/30 bg-teal-950/30 px-4 py-2.5 text-xs text-teal-200">
                  <div className="flex items-center gap-2">
                    <Coins className="h-4 w-4 shrink-0 text-amber-300" />
                    <span>
                      <strong className="text-amber-300">{t('টস:', 'Toss:')}</strong>{' '}
                      <strong className="text-white">{tossWinnerTeam.name}</strong>{' '}
                      {t(
                        `টসে জিতে প্রথমে ${liveMatch.tossDecision === 'bat' ? 'ব্যাটিং' : 'বোলিং'} করার সিদ্ধান্ত নিয়েছে`,
                        `won the toss and elected to ${liveMatch.tossDecision} first`
                      )}
                    </span>
                  </div>
                  {tossBatFirstTeam && liveMatch.status === 'toss' && (
                    <span className="font-semibold text-amber-300">
                      {t('প্রথমে ব্যাটিং:', 'Batting 1st:')} {tossBatFirstTeam.shortName}
                    </span>
                  )}
                </div>
              )}

              {/* Dedicated Toss Broadcast Hero Card when match is in 'toss' state */}
              {liveMatch.status === 'toss' ? (
                <div className="mt-5 rounded-xl border border-amber-400/35 bg-gradient-to-br from-[#0B1B33] via-[#081326] to-teal-950/30 p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                      {tossWinnerTeam ? (
                        <FirestoreAvatar
                          photoId={tossWinnerTeam.logoPhotoId}
                          alt={tossWinnerTeam.name}
                          kind="team"
                          accentColor={tossWinnerTeam.primaryColor}
                          shortLabel={tossWinnerTeam.shortName}
                          sizeClass="h-14 w-14"
                        />
                      ) : (
                        <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-400/40 bg-amber-500/15 text-amber-300">
                          <Coins className="h-7 w-7" />
                        </div>
                      )}
                      <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                          {t('টস আপডেট (Toss Result)', 'Toss Update')}
                        </div>
                        <h3 className="mt-0.5 text-lg font-bold text-white sm:text-xl">
                          {tossWinnerTeam
                            ? t(
                                `${tossWinnerTeam.name} টসে জিতেছে`,
                                `${tossWinnerTeam.name} won the toss`
                              )
                            : t('টস সম্পন্ন হয়েছে', 'Toss Completed')}
                        </h3>
                        <p className="mt-0.5 text-xs text-teal-300">
                          {liveMatch.tossDecision === 'bat'
                            ? t('অধিনায়ক প্রথমে ব্যাটিং (Bat) বেছে নিয়েছেন', 'Captain chose to Bat first')
                            : t('অধিনায়ক প্রথমে বোলিং (Bowl) বেছে নিয়েছেন', 'Captain chose to Bowl first')}
                        </p>
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-700/80 bg-[#070F1E]/85 px-4 py-2.5 text-right text-xs">
                      <div className="text-slate-400">{t('প্রথম ইনিংস ব্যাটিং', '1st Innings Batting')}</div>
                      <div className="mt-0.5 text-sm font-bold text-amber-300">
                        {tossBatFirstTeam?.name || liveTeamA?.name}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {liveMatch.scheduledAt || `${liveMatch.oversLimit} Overs`}
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Completed Result Headline + MOTM */}
              {liveMatch.status === 'completed' ? (
                <div className="mt-5 space-y-4">
                  {/* Final Team Scores Summary */}
                  <div className="grid gap-3 sm:grid-cols-2">
                    {[
                      { sum: liveMatch.innings1Summary, label: t('১ম ইনিংস', '1st Innings') },
                      { sum: liveMatch.innings2Summary, label: t('২য় ইনিংস', '2nd Innings') },
                    ].map((row, idx) => {
                      const tm = row.sum ? teamsById.get(row.sum.battingTeamId) : undefined;
                      if (!row.sum) return null;
                      return (
                        <div
                          key={idx}
                          className="flex items-center justify-between rounded-xl border border-slate-800 bg-[#070F1E]/80 px-4 py-3"
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className="h-3 w-3 rounded-full"
                              style={{ backgroundColor: tm?.primaryColor || '#14B8A6' }}
                            />
                            <div>
                              <div className="text-[10px] text-slate-400">{row.label}</div>
                              <div className="font-bold text-white">{tm?.name || 'Team'}</div>
                            </div>
                          </div>
                          <div className="font-mono-num text-xl font-bold text-amber-300">
                            {row.sum.runs}/{row.sum.wickets}{' '}
                            <span className="text-xs text-slate-400">({row.sum.oversText})</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Crisp Winner & Margin Card */}
                  {liveMatch.resultText && (
                    <div className="rounded-xl border border-amber-400/50 bg-gradient-to-r from-amber-950/50 via-[#0C1C36] to-teal-950/40 px-5 py-4 text-center">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                        {t('ম্যাচের ফলাফল', 'Match Result')}
                      </div>
                      <div className="mt-1 text-lg font-bold text-white sm:text-xl">
                        {liveMatch.resultText}
                      </div>
                    </div>
                  )}

                  {/* Man of the Match Showcase */}
                  {liveMotm && (
                    <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-teal-500/35 bg-[#070F1E]/90 px-4 py-3.5">
                      <div className="flex items-center gap-3">
                        <FirestoreAvatar
                          photoId={liveMotm.player.photoId}
                          alt={liveMotm.player.name}
                          sizeClass="h-12 w-12"
                        />
                        <div>
                          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-amber-300">
                            <Award className="h-3.5 w-3.5" />
                            <span>{t('ম্যান অফ দ্য ম্যাচ', 'Man of the Match')}</span>
                          </div>
                          <div className="text-base font-bold text-white">
                            {liveMotm.player.name}
                            {liveMotm.player.jerseyNumber ? (
                              <span className="ml-1.5 font-mono-num text-xs text-teal-300">
                                #{liveMotm.player.jerseyNumber}
                              </span>
                            ) : null}
                          </div>
                          <div className="text-xs text-slate-400">
                            {teamsById.get(liveMotm.player.teamId || '')?.name || ''}
                            {liveMotm.player.batch ? ` · ${t('সেশন', 'Session')}: ${liveMotm.player.batch}` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="font-mono-num text-sm font-bold text-teal-300">
                        {liveMotm.summary}
                      </div>
                    </div>
                  )}
                </div>
              ) : liveMatch.status !== 'toss' && (
                /* Live / Scheduled Scoreboard Grid */
                <div className="mt-5 grid gap-5 lg:grid-cols-12">
                  <div className="lg:col-span-6 space-y-4">
                    {/* Active Batting Score with Refined Broadcast Event Tag */}
                    <div
                      className={`relative flex items-center justify-between gap-4 rounded-xl border bg-[#070F1E]/85 p-4 transition-colors duration-300 ${
                        ballCue?.kind === 'wicket'
                          ? 'border-rose-400/55'
                          : ballCue?.kind === 'six'
                            ? 'border-amber-400/60'
                            : ballCue?.kind === 'four'
                              ? 'border-teal-400/60'
                              : ballCue?.kind === 'special'
                                ? 'border-orange-400/50'
                                : 'border-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <FirestoreAvatar
                          photoId={teamsById.get(computedLive.battingTeamId)?.logoPhotoId}
                          alt="Batting Team"
                          kind="team"
                          accentColor={teamsById.get(computedLive.battingTeamId)?.primaryColor}
                          shortLabel={teamsById.get(computedLive.battingTeamId)?.shortName}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-teal-300">{t('ব্যাটিং', 'Batting')}</span>
                            <AnimatePresence>
                              {ballCue && (
                                <motion.span
                                  initial={{ opacity: 0, y: 4 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0, y: -4 }}
                                  transition={{ duration: 0.18, ease: 'easeOut' }}
                                  className={`font-mono-num rounded px-2 py-0.5 text-[11px] font-bold ${
                                    ballCue.kind === 'wicket'
                                      ? 'bg-rose-500/20 text-rose-300'
                                      : ballCue.kind === 'six'
                                        ? 'bg-amber-500/20 text-amber-300'
                                        : ballCue.kind === 'four'
                                          ? 'bg-teal-500/20 text-teal-300'
                                          : 'bg-orange-500/20 text-orange-300'
                                  }`}
                                >
                                  {ballCue.tag}
                                </motion.span>
                              )}
                            </AnimatePresence>
                          </div>
                          <div className="truncate text-lg font-bold text-white">
                            {teamsById.get(computedLive.battingTeamId)?.name || 'Batting Team'}
                          </div>
                        </div>
                      </div>
                      <motion.div
                        key={`${computedLive.runs}-${computedLive.wickets}-${computedLive.legalBalls}`}
                        initial={{ opacity: 0.45, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.18, ease: 'easeOut' }}
                        className="shrink-0 text-right"
                      >
                        <div className="font-mono-num text-3xl font-bold text-amber-300">
                          {computedLive.runs}/{computedLive.wickets}
                        </div>
                        <div className="font-mono-num text-xs text-slate-400">
                          {computedLive.oversText} / {liveMatch.oversLimit} Ov · CRR{' '}
                          {calcRunRate(computedLive.runs, computedLive.legalBalls)}
                        </div>
                      </motion.div>
                    </div>

                    {/* 1st Innings Target + RRR Strip */}
                    {liveInningsNum === 2 && liveMatch.innings1Summary && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-500/30 bg-teal-950/25 px-4 py-2.5 text-xs text-teal-200">
                        <span>
                          Target:{' '}
                          <strong className="font-mono-num">
                            {liveMatch.innings1Summary.runs + 1}
                          </strong>
                        </span>
                        <span>
                          {t('প্রয়োজন:', 'Need:')}{' '}
                          <strong className="font-mono-num">
                            {Math.max(0, liveMatch.innings1Summary.runs + 1 - computedLive.runs)}{' '}
                            {t('রান', 'runs')}
                          </strong>{' '}
                          ({Math.max(0, liveMatch.oversLimit * 6 - computedLive.legalBalls)}{' '}
                          {t('বল বাকি', 'balls left')})
                        </span>
                        <span>
                          RRR:{' '}
                          <strong className="font-mono-num text-amber-300">
                            {calcRunRate(
                              Math.max(0, liveMatch.innings1Summary.runs + 1 - computedLive.runs),
                              Math.max(1, liveMatch.oversLimit * 6 - computedLive.legalBalls)
                            )}
                          </strong>
                        </span>
                      </div>
                    )}

                    {/* Animated Winning Possibility Gauge */}
                    {winProb && liveMatch.status !== 'scheduled' && (
                      <div className="rounded-xl border border-slate-800 bg-[#070F1E]/80 p-3.5 space-y-2">
                        <div className="flex items-center justify-between text-[11px] font-bold">
                          <span className="text-teal-300">
                            {liveTeamA?.shortName || 'Team A'} {winProb.teamAPct}%
                          </span>
                          <span className="text-slate-400">
                            {t('জয়ের সম্ভাবনা', 'Win Probability')}
                          </span>
                          <span className="text-amber-300">
                            {winProb.teamBPct}% {liveTeamB?.shortName || 'Team B'}
                          </span>
                        </div>
                        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                          <motion.div
                            className="h-full"
                            style={{ backgroundColor: liveTeamA?.primaryColor || '#14B8A6' }}
                            initial={false}
                            animate={{ width: `${winProb.teamAPct}%` }}
                            transition={{ duration: 0.45, ease: 'easeOut' }}
                          />
                          <motion.div
                            className="h-full"
                            style={{ backgroundColor: liveTeamB?.primaryColor || '#F59E0B' }}
                            initial={false}
                            animate={{ width: `${winProb.teamBPct}%` }}
                            transition={{ duration: 0.45, ease: 'easeOut' }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Recent Balls with N0 / N4 / W0 / OUT Badges & Animated Latest Chip */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="mr-1 text-xs text-slate-400">
                        {t('সাম্প্রতিক বল:', 'Recent:')}
                      </span>
                      {computedLive.recentBalls.length === 0 ? (
                        <span className="text-xs text-slate-500">
                          {t('প্রথম বলের অপেক্ষায়', 'Waiting for first ball')}
                        </span>
                      ) : (
                        computedLive.recentBalls.map((b, idx) => {
                          const badge = formatBallBadge(b);
                          const isNewest = idx === computedLive.recentBalls.length - 1;
                          const isSpecial =
                            badge.kind === 'four' ||
                            badge.kind === 'six' ||
                            badge.kind === 'wicket' ||
                            badge.kind === 'wide' ||
                            badge.kind === 'noball' ||
                            badge.kind === 'extra';
                          const clsMap: Record<typeof badge.kind, string> = {
                            wicket: 'border-rose-500 bg-rose-600 text-white',
                            six: 'border-amber-400 bg-amber-500 text-slate-950',
                            four: 'border-teal-400 bg-teal-500 text-slate-950',
                            wide: 'border-amber-500/60 bg-amber-950/70 text-amber-200',
                            noball: 'border-orange-500/60 bg-orange-950/70 text-orange-200',
                            extra: 'border-cyan-500/50 bg-cyan-950/60 text-cyan-200',
                            dot: 'border-slate-700 bg-[#070F1E] text-slate-400',
                            run: 'border-slate-700 bg-[#070F1E] text-slate-200',
                          };
                          return (
                            <motion.span
                              key={b.id}
                              initial={isNewest ? { opacity: 0, x: 6 } : false}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{ duration: 0.18, ease: 'easeOut' }}
                              className={`inline-flex h-7 min-w-[30px] items-center justify-center rounded-lg border px-1.5 font-mono-num text-xs font-bold ${clsMap[badge.kind]}`}
                            >
                              {badge.label}
                            </motion.span>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Crease Batters & Bowler */}
                  <div className="lg:col-span-6 space-y-3">
                    <div className="rounded-xl border border-slate-800 bg-[#070F1E]/75 p-4">
                      <div className="mb-2 text-xs font-semibold text-slate-400">Batters</div>
                      {[
                        { card: currentStrikerCard, isStriker: true, fallbackId: activeSummary?.strikerId },
                        {
                          card: currentNonStrikerCard,
                          isStriker: false,
                          fallbackId: activeSummary?.nonStrikerId,
                        },
                      ].map((row, idx) => {
                        const pId = row.card?.playerId || row.fallbackId;
                        const pName =
                          row.card?.name ||
                          (pId ? playersById.get(pId)?.name : undefined);
                        if (!pName) return null;
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => pId && setSelectedProfilePlayerId(pId)}
                            className="flex w-full items-center justify-between py-1.5 text-left text-sm hover:text-teal-300"
                          >
                            <span className={row.isStriker ? 'font-bold text-white' : 'text-slate-300'}>
                              {pName} {row.isStriker ? '*' : ''}
                            </span>
                            <span className="font-mono-num text-xs text-slate-300">
                              <strong className="text-sm text-amber-300">{row.card?.runs ?? 0}</strong> (
                              {row.card?.balls ?? 0}) · SR {row.card?.strikeRate ?? '0.0'}
                            </span>
                          </button>
                        );
                      })}
                      {!activeSummary?.strikerId && !activeSummary?.nonStrikerId && (
                        <div className="text-xs text-slate-500">
                          {t('ওপেনিং ব্যাটার নির্বাচনের অপেক্ষায়', 'Waiting for opening batters')}
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl border border-slate-800 bg-[#070F1E]/75 p-4">
                      <div className="mb-2 text-xs font-semibold text-slate-400">Bowler</div>
                      {currentBowlerCard || activeSummary?.bowlerId ? (
                        <button
                          type="button"
                          onClick={() => {
                            const bId = currentBowlerCard?.playerId || activeSummary?.bowlerId;
                            if (bId) setSelectedProfilePlayerId(bId);
                          }}
                          className="flex w-full items-center justify-between text-left text-sm hover:text-teal-300"
                        >
                          <span className="font-semibold text-slate-100">
                            {currentBowlerCard?.name ||
                              playersById.get(activeSummary?.bowlerId || '')?.name ||
                              'Bowler'}
                          </span>
                          <span className="font-mono-num text-xs text-teal-300">
                            {currentBowlerCard?.oversText || '0.0'}-{currentBowlerCard?.maidens || 0}-
                            {currentBowlerCard?.runsConceded || 0}-{currentBowlerCard?.wickets || 0}{' '}
                            · Econ {currentBowlerCard?.economy || '0.00'}
                          </span>
                        </button>
                      ) : (
                        <div className="text-xs text-slate-500">
                          {t('টস ও ইনিংস শুরুর অপেক্ষায়', 'Awaiting toss & innings start')}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </motion.section>
          ) : (
            <section className="broadcast-surface rounded-2xl p-6 text-center">
              <p className="text-base font-semibold text-slate-100">
                {t('এখনো কোনো ম্যাচ শুরু হয়নি', 'No match has started yet')}
              </p>
              <p className="mt-1 text-sm text-slate-400">
                {t(
                  'Admin সিজন সেটআপ, দল ও সূচি তৈরি করলে এখানে লাইভ স্কোর দেখা যাবে।',
                  'Live scores will appear here once Admin sets up teams and fixtures.'
                )}
              </p>
              {!activeSeason && (
                <button
                  type="button"
                  onClick={onOpenLogin}
                  className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-teal-600 px-4 text-xs font-semibold text-white"
                >
                  <Shield className="h-4 w-4" />
                  <span>{t('স্টাফ লগইন', 'Staff Login')}</span>
                </button>
              )}
            </section>
          )}

          {/* Priority-Ordered Ongoing & Upcoming Matches + Clickable Tournament Leaders */}
          <div className="grid gap-6 md:grid-cols-2">
            <section className="broadcast-surface rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-100">
                  {t('চলমান ও আসন্ন ম্যাচ (তারিখ অনুযায়ী)', 'Ongoing & Upcoming Matches')}
                </h3>
                <button
                  type="button"
                  onClick={() => onSelectTab('fixtures')}
                  className="text-xs font-semibold text-teal-300"
                >
                  {t('সব দেখুন', 'View All')}
                </button>
              </div>
              <div className="mt-3 space-y-2.5">
                {ongoingAndUpcomingMatches.slice(0, 5).map((m) => {
                  const tA = teamsById.get(m.teamAId);
                  const tB = teamsById.get(m.teamBId);
                  const isLiveNow = m.status === 'live' || m.status === 'innings_break';
                  const isTossNow = m.status === 'toss';
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setScorecardMatch(m)}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#070F1E]/70 p-3.5 text-left transition-colors hover:border-teal-500/40"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                          {isLiveNow && (
                            <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-bold text-rose-300">
                              LIVE
                            </span>
                          )}
                          {isTossNow && (
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-bold text-amber-300">
                              TOSS
                            </span>
                          )}
                          <span>
                            Match #{m.matchNumber} · {MATCH_STAGE_BN[m.stage]}
                          </span>
                        </div>
                        <div className="mt-0.5 text-sm font-bold text-slate-100">
                          {tA?.shortName || m.teamAId} vs {tB?.shortName || m.teamBId}
                        </div>
                      </div>
                      <div className="shrink-0 text-right text-xs">
                        <div className="font-semibold text-teal-300">
                          {m.scheduledAt || t('সময় নির্ধারিত নয়', 'Date TBD')}
                        </div>
                        {m.venue && (
                          <div className="text-[11px] text-slate-400">{m.venue}</div>
                        )}
                      </div>
                    </button>
                  );
                })}
                {ongoingAndUpcomingMatches.length === 0 && (
                  <p className="py-4 text-center text-xs text-slate-500">
                    {t('বর্তমানে কোনো আসন্ন বা চলমান ম্যাচ নেই', 'No ongoing or upcoming matches')}
                  </p>
                )}
              </div>
            </section>

            <section className="broadcast-surface rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-100">
                  {t('টুর্নামেন্ট সেরা পারফরমার', 'Tournament Leaders')}
                </h3>
                <button
                  type="button"
                  onClick={() => onSelectTab('stats')}
                  className="text-xs font-semibold text-teal-300"
                >
                  {t('লিডারবোর্ড', 'Leaderboard')}
                </button>
              </div>
              <div className="mt-3 space-y-2.5">
                {mvpList[0] && (
                  <button
                    type="button"
                    onClick={() => setSelectedProfilePlayerId(mvpList[0].playerId)}
                    className="flex w-full items-center justify-between rounded-xl border border-amber-400/40 bg-gradient-to-r from-amber-950/40 to-[#070F1E] p-3.5 text-left transition-colors hover:border-amber-400/75"
                  >
                    <div>
                      <div className="text-[11px] font-semibold text-amber-300">
                        {t('প্লেয়ার অফ দ্য টুর্নামেন্ট (MVP)', 'Player of the Tournament (MVP)')}
                      </div>
                      <div className="font-bold text-slate-100">
                        {mvpList[0].name}{' '}
                        <span className="text-xs font-normal text-slate-400">
                          ({mvpList[0].teamShortName})
                        </span>
                      </div>
                    </div>
                    <div className="font-mono-num text-base font-bold text-amber-300">
                      {mvpList[0].mvpPoints} pts
                    </div>
                  </button>
                )}
                {orangeCapList[0] && (
                  <button
                    type="button"
                    onClick={() => setSelectedProfilePlayerId(orangeCapList[0].playerId)}
                    className="flex w-full items-center justify-between rounded-xl border border-amber-500/30 bg-[#070F1E]/80 p-3.5 text-left transition-colors hover:border-amber-400/60"
                  >
                    <div>
                      <div className="text-[11px] font-semibold text-amber-300">
                        {t('সর্বোচ্চ রান (Orange Cap)', 'Highest Runs (Orange Cap)')}
                      </div>
                      <div className="font-bold text-slate-100">{orangeCapList[0].name}</div>
                    </div>
                    <div className="font-mono-num text-lg font-bold text-amber-300">
                      {orangeCapList[0].runs} R
                    </div>
                  </button>
                )}
                {purpleCapList[0] && (
                  <button
                    type="button"
                    onClick={() => setSelectedProfilePlayerId(purpleCapList[0].playerId)}
                    className="flex w-full items-center justify-between rounded-xl border border-teal-500/30 bg-[#070F1E]/80 p-3.5 text-left transition-colors hover:border-teal-400/60"
                  >
                    <div>
                      <div className="text-[11px] font-semibold text-teal-300">
                        {t('সর্বোচ্চ উইকেট (Purple Cap)', 'Highest Wickets (Purple Cap)')}
                      </div>
                      <div className="font-bold text-slate-100">{purpleCapList[0].name}</div>
                    </div>
                    <div className="font-mono-num text-lg font-bold text-teal-300">
                      {purpleCapList[0].wickets} W
                    </div>
                  </button>
                )}
                {!mvpList[0] && !orangeCapList[0] && !purpleCapList[0] && (
                  <p className="py-6 text-center text-xs text-slate-500">
                    {t(
                      'ম্যাচ শুরু হলে বল-বাই-বল স্ট্যাটস থেকে লিডারবোর্ড আপডেট হবে।',
                      'Leaderboards update live as ball events are recorded.'
                    )}
                  </p>
                )}
              </div>
            </section>
          </div>

          {/* Dedicated Recent Completed Matches & Winner Section at Bottom of Live Hub */}
          <section className="broadcast-surface rounded-2xl p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3.5">
              <div className="flex items-center gap-2.5">
                <Trophy className="h-5 w-5 text-amber-400" />
                <h3 className="text-base font-bold text-slate-100 sm:text-lg">
                  {t('সাম্প্রতিক ম্যাচ ও ফলাফল', 'Recent Matches & Winners')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFixtureFilter('completed');
                  onSelectTab('fixtures');
                }}
                className="text-xs font-semibold text-teal-300 hover:underline"
              >
                {t('সব ফলাফল দেখুন', 'View All Results')}
              </button>
            </div>

            {recentCompletedMatches.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                {t('এখনো কোনো ম্যাচ সম্পন্ন হয়নি।', 'No completed matches yet.')}
              </p>
            ) : (
              <div className="mt-4 grid gap-3.5 md:grid-cols-2">
                {recentCompletedMatches.slice(0, 6).map((m) => {
                  const tA = teamsById.get(m.teamAId);
                  const tB = teamsById.get(m.teamBId);
                  const winnerTeam = m.winnerTeamId ? teamsById.get(m.winnerTeamId) : undefined;
                  const inn1 = m.innings1Summary;
                  const inn2 = m.innings2Summary;
                  const sumA =
                    inn1?.battingTeamId === m.teamAId
                      ? inn1
                      : inn2?.battingTeamId === m.teamAId
                        ? inn2
                        : undefined;
                  const sumB =
                    inn1?.battingTeamId === m.teamBId
                      ? inn1
                      : inn2?.battingTeamId === m.teamBId
                        ? inn2
                        : undefined;
                  const motmPlayer = m.manOfTheMatchPlayerId
                    ? playersById.get(m.manOfTheMatchPlayerId)
                    : undefined;

                  return (
                    <div
                      key={m.id}
                      onClick={() => setScorecardMatch(m)}
                      className="cursor-pointer rounded-xl border border-slate-800 bg-[#070F1E]/80 p-4 space-y-3 transition-colors hover:border-amber-400/45"
                    >
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>
                          Match #{m.matchNumber} · {MATCH_STAGE_BN[m.stage]}
                          {m.scheduledAt ? ` · ${m.scheduledAt}` : ''}
                        </span>
                        {winnerTeam ? (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-0.5 font-bold text-amber-300">
                            <Trophy className="h-3 w-3" />
                            <span>{winnerTeam.shortName} {t('জয়ী', 'Won')}</span>
                          </span>
                        ) : (
                          <span className="rounded bg-slate-800 px-2 py-0.5 font-semibold text-slate-300">
                            {t('ড্র / সমাপ্ত', 'Tied / Done')}
                          </span>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        {[
                          { team: tA, sum: sumA, isWinner: winnerTeam?.id === tA?.id },
                          { team: tB, sum: sumB, isWinner: winnerTeam?.id === tB?.id },
                        ].map((row, idx) => (
                          <div key={idx} className="flex items-center justify-between gap-2 text-sm">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ backgroundColor: row.team?.primaryColor || '#14B8A6' }}
                              />
                              <span
                                className={`truncate ${
                                  row.isWinner ? 'font-bold text-white' : 'text-slate-300'
                                }`}
                              >
                                {row.team?.name || 'Team'}
                              </span>
                            </div>
                            <span className="font-mono-num shrink-0 font-bold text-amber-300">
                              {row.sum
                                ? `${row.sum.runs}/${row.sum.wickets} (${row.sum.oversText})`
                                : '—'}
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-2.5 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold text-teal-300">
                            {m.resultText || t('ফলাফল সম্পন্ন', 'Match Completed')}
                          </div>
                          <div className="flex flex-wrap gap-x-2 text-[11px] text-slate-400">
                            {motmPlayer && <span className="text-amber-200/90">MOTM: {motmPlayer.name}</span>}
                            {m.activeScorerName && (
                              <span>
                                {t('স্কোরার:', 'Scorer:')} {m.activeScorerName}
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setShareMatch(m);
                          }}
                          className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg border border-amber-400/45 bg-amber-500/15 px-2.5 text-[11px] font-bold text-amber-200 hover:bg-amber-500/25"
                        >
                          <Share2 className="h-3 w-3" />
                          <span>{t('উইনার কার্ড', 'Winner Card')}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: FIXTURES */}
      {activeTab === 'fixtures' && (
        <section className="broadcast-surface rounded-2xl p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <Calendar className="h-5 w-5 text-teal-400" />
              <h2 className="text-xl font-bold text-slate-100">
                {t('ম্যাচ সূচি ও স্কোরকার্ড', 'Fixtures & Scorecards')}
              </h2>
            </div>

            <div className="flex flex-wrap gap-1.5 rounded-xl bg-[#070F1E] p-1 border border-slate-800">
              {(
                [
                  { id: 'all', label: t('সব', 'All') },
                  { id: 'group', label: t('গ্রুপ', 'Group') },
                  { id: 'knockout', label: t('নকআউট', 'Knockout') },
                  { id: 'completed', label: t('সমাপ্ত', 'Completed') },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFixtureFilter(tab.id)}
                  className={`min-h-[38px] rounded-lg px-3.5 text-xs font-semibold ${
                    fixtureFilter === tab.id ? 'bg-teal-600 text-white' : 'text-slate-400'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-5 grid gap-4 md:grid-cols-2">
            {filteredMatches.length === 0 ? (
              <div className="col-span-full rounded-xl border border-slate-800 bg-[#070F1E]/60 p-8 text-center text-sm text-slate-400">
                {t('কোনো ম্যাচ পাওয়া যায়নি।', 'No matches found.')}
              </div>
            ) : (
              filteredMatches.map((m) => {
                const tA = teamsById.get(m.teamAId);
                const tB = teamsById.get(m.teamBId);
                const inn1 = m.innings1Summary;
                const inn2 = m.innings2Summary;
                const tossW = m.tossWinnerTeamId ? teamsById.get(m.tossWinnerTeamId) : undefined;
                return (
                  <div
                    key={m.id}
                    className="rounded-xl border border-slate-800 bg-[#070F1E]/80 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <span>
                        Match #{m.matchNumber} · {MATCH_STAGE_BN[m.stage]}
                        {m.groupName ? ` (${m.groupName})` : ''}
                      </span>
                      <span className="font-semibold text-teal-300">{m.status}</span>
                    </div>

                    <div className="space-y-2">
                      {[
                        {
                          team: tA,
                          sum:
                            inn1?.battingTeamId === m.teamAId
                              ? inn1
                              : inn2?.battingTeamId === m.teamAId
                                ? inn2
                                : undefined,
                        },
                        {
                          team: tB,
                          sum:
                            inn1?.battingTeamId === m.teamBId
                              ? inn1
                              : inn2?.battingTeamId === m.teamBId
                                ? inn2
                                : undefined,
                        },
                      ].map((row, idx) => (
                        <div key={idx} className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <span
                              className="h-3 w-3 rounded-full"
                              style={{ backgroundColor: row.team?.primaryColor || '#14B8A6' }}
                            />
                            <span className="font-bold text-slate-100">
                              {row.team?.name || 'Team'}
                            </span>
                          </div>
                          <span className="font-mono-num text-sm font-bold text-amber-300">
                            {row.sum ? `${row.sum.runs}/${row.sum.wickets} (${row.sum.oversText})` : '—'}
                          </span>
                        </div>
                      ))}
                    </div>

                    {tossW && m.tossDecision && (
                      <div className="text-[11px] text-teal-300/90">
                        {t('টস:', 'Toss:')} {tossW.shortName} ({m.tossDecision})
                      </div>
                    )}

                    <div className="flex items-center justify-between border-t border-slate-800 pt-3 text-xs">
                      <span className="text-slate-400">
                        {m.resultText || `${m.scheduledAt || t('সময় নির্ধারিত নয়', 'TBD')} · ${m.venue || ''}`}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setScorecardMatch(m)}
                          className="min-h-[34px] rounded-lg border border-teal-500/40 px-2.5 font-semibold text-teal-300 hover:bg-teal-500/15"
                        >
                          Scorecard
                        </button>
                        {m.status === 'completed' && (
                          <button
                            type="button"
                            onClick={() => setShareMatch(m)}
                            className="inline-flex min-h-[34px] items-center justify-center rounded-lg border border-slate-700 px-2 text-amber-300"
                            aria-label={t('শেয়ার কার্ড', 'Share Card')}
                          >
                            <Share2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* TAB 3: POINTS TABLE, LEADERBOARDS, AWARDS & ARCHIVE */}
      {activeTab === 'stats' && (
        <section className="broadcast-surface rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <Trophy className="h-5 w-5 text-amber-400" />
              <h2 className="text-xl font-bold text-slate-100">
                {t('পয়েন্ট টেবিল, স্ট্যাটস ও আর্কাইভ', 'Points Table, Stats & Archive')}
              </h2>
            </div>

            <div className="flex flex-wrap gap-1.5 rounded-xl bg-[#070F1E] p-1 border border-slate-800">
              {(
                [
                  { id: 'points', label: t('পয়েন্ট টেবিল', 'Points Table') },
                  { id: 'breakdown', label: t('পরিসংখ্যান ব্রেকডাউন', 'Stats Breakdown') },
                  { id: 'orange', label: t('অরেঞ্জ ক্যাপ', 'Orange Cap') },
                  { id: 'purple', label: t('পার্পল ক্যাপ', 'Purple Cap') },
                  { id: 'mvp', label: t('সেরা ও পুরস্কার', 'MVP & Awards') },
                  { id: 'archive', label: t('আর্কাইভ', 'Archive') },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatsView(tab.id)}
                  className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold ${
                    statsView === tab.id ? 'bg-teal-600 text-white' : 'text-slate-400'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {statsView === 'points' && (
            <div className="space-y-6">
              {groupedStandings.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-400">
                  {t('কোনো দল পাওয়া যায়নি।', 'No teams found.')}
                </p>
              ) : (
                groupedStandings.map(([group, rows]) => (
                  <div key={group} className="space-y-2">
                    <h3 className="text-sm font-bold text-teal-300">{group}</h3>
                    <div className="overflow-x-auto rounded-xl border border-slate-800">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-[#070F1E] text-xs text-slate-400">
                          <tr>
                            <th className="px-4 py-3">{t('দল', 'Team')}</th>
                            <th className="px-2.5 py-3 text-right font-mono-num">M</th>
                            <th className="px-2.5 py-3 text-right font-mono-num">W</th>
                            <th className="px-2.5 py-3 text-right font-mono-num">L</th>
                            <th className="px-2.5 py-3 text-right font-mono-num">T/D</th>
                            <th className="px-2.5 py-3 text-right font-mono-num">Pts</th>
                            <th className="px-4 py-3 text-right font-mono-num">NRR</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {rows.map((r) => (
                            <tr key={r.teamId} className="bg-[#070F1E]/40">
                              <td className="px-4 py-3 font-semibold text-slate-100">
                                <span
                                  className="mr-2 inline-block h-2.5 w-2.5 rounded-full"
                                  style={{ backgroundColor: r.primaryColor }}
                                />
                                {r.teamName}
                              </td>
                              <td className="px-2.5 py-3 text-right font-mono-num">{r.played}</td>
                              <td className="px-2.5 py-3 text-right font-mono-num text-teal-300">{r.won}</td>
                              <td className="px-2.5 py-3 text-right font-mono-num text-rose-300">{r.lost}</td>
                              <td className="px-2.5 py-3 text-right font-mono-num">{r.tiedOrNr}</td>
                              <td className="px-2.5 py-3 text-right font-mono-num font-bold text-amber-300">
                                {r.points}
                              </td>
                              <td className="px-4 py-3 text-right font-mono-num">
                                {r.nrr >= 0 ? `+${r.nrr.toFixed(3)}` : r.nrr.toFixed(3)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {statsView === 'breakdown' && (
            <div className="grid gap-5 lg:grid-cols-3">
              {/* 1. Most Sixes */}
              <div className="rounded-xl border border-amber-500/30 bg-[#070F1E]/85 p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                      {t('পাওয়ার হিটিং', 'Power Hitting')}
                    </div>
                    <h3 className="text-base font-bold text-white">
                      {t('সর্বোচ্চ ছক্কা (Most Sixes)', 'Most Sixes')}
                    </h3>
                  </div>
                  <span className="rounded-lg bg-amber-500/15 px-2.5 py-1 font-mono-num text-xs font-bold text-amber-300">
                    6s
                  </span>
                </div>
                {mostSixesList.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    {t('এখনো কোনো ছক্কা রেকর্ড হয়নি।', 'No sixes recorded yet.')}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {mostSixesList.slice(0, 10).map((p, idx) => (
                      <button
                        key={p.playerId}
                        type="button"
                        onClick={() => setSelectedProfilePlayerId(p.playerId)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#0D1B2E]/65 px-3 py-2 text-left transition-colors hover:border-amber-400/50"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="font-mono-num w-5 shrink-0 text-xs font-bold text-amber-300">
                            #{idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-bold text-white">{p.name}</div>
                            <div className="truncate text-[10px] text-slate-400">
                              {p.teamShortName} · {p.runs}R ({p.ballsFaced}B) · {p.fours}×4
                            </div>
                          </div>
                        </div>
                        <div className="shrink-0 text-right font-mono-num">
                          <div className="text-sm font-bold text-amber-300">{p.sixes}</div>
                          <div className="text-[10px] text-slate-400">SR {p.strikeRate}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* 2. Highest Batting Strike Rates */}
              <div className="rounded-xl border border-teal-500/30 bg-[#070F1E]/85 p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-teal-300">
                      {hasMinBallsBatters
                        ? t('ন্যূনতম ৬ বল খেলা', 'Min. 6 Balls Faced')
                        : t('ব্যাটিং গতি', 'Scoring Tempo')}
                    </div>
                    <h3 className="text-base font-bold text-white">
                      {t('সর্বোচ্চ স্ট্রাইক রেট', 'Highest Strike Rates')}
                    </h3>
                  </div>
                  <span className="rounded-lg bg-teal-500/15 px-2.5 py-1 font-mono-num text-xs font-bold text-teal-300">
                    SR
                  </span>
                </div>
                {highestStrikeRateList.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    {t('এখনো ব্যাটিং ডেটা পাওয়া যায়নি।', 'No batting strike rate data yet.')}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {highestStrikeRateList.slice(0, 10).map((p, idx) => (
                      <button
                        key={p.playerId}
                        type="button"
                        onClick={() => setSelectedProfilePlayerId(p.playerId)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#0D1B2E]/65 px-3 py-2 text-left transition-colors hover:border-teal-400/50"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="font-mono-num w-5 shrink-0 text-xs font-bold text-teal-300">
                            #{idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-bold text-white">{p.name}</div>
                            <div className="truncate text-[10px] text-slate-400">
                              {p.teamShortName} · {p.runs} ({p.ballsFaced}) · {p.fours}×4 / {p.sixes}×6
                            </div>
                          </div>
                        </div>
                        <div className="shrink-0 text-right font-mono-num">
                          <div className="text-sm font-bold text-teal-300">
                            {p.strikeRate.toFixed(1)}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {p.inningsBatted} {t('ইনিংস', 'inn')}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* 3. Most Economical Bowlers */}
              <div className="rounded-xl border border-cyan-500/30 bg-[#070F1E]/85 p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-cyan-300">
                      {hasMinOversBowlers
                        ? t('ন্যূনতম ১ ওভার বোলিং', 'Min. 1 Over Bowled')
                        : t('নিয়ন্ত্রিত বোলিং', 'Tight Bowling')}
                    </div>
                    <h3 className="text-base font-bold text-white">
                      {t('মিতব্যয়ী বোলার (Economy)', 'Economical Bowlers')}
                    </h3>
                  </div>
                  <span className="rounded-lg bg-cyan-500/15 px-2.5 py-1 font-mono-num text-xs font-bold text-cyan-300">
                    ECON
                  </span>
                </div>
                {economicalBowlersList.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    {t('এখনো বোলিং ডেটা পাওয়া যায়নি।', 'No bowling economy data yet.')}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {economicalBowlersList.slice(0, 10).map((p, idx) => (
                      <button
                        key={p.playerId}
                        type="button"
                        onClick={() => setSelectedProfilePlayerId(p.playerId)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#0D1B2E]/65 px-3 py-2 text-left transition-colors hover:border-cyan-400/50"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="font-mono-num w-5 shrink-0 text-xs font-bold text-cyan-300">
                            #{idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-bold text-white">{p.name}</div>
                            <div className="truncate text-[10px] text-slate-400">
                              {p.teamShortName} · {Math.floor(p.ballsBowled / 6)}.{p.ballsBowled % 6} Ov ·{' '}
                              {p.wickets}W / {p.runsConceded}R
                            </div>
                          </div>
                        </div>
                        <div className="shrink-0 text-right font-mono-num">
                          <div className="text-sm font-bold text-cyan-300">
                            {p.economy.toFixed(2)}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {p.dotBallsBowled} {t('ডট', 'dots')}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {statsView === 'orange' && (
            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#070F1E] text-xs text-slate-400">
                  <tr>
                    <th className="px-4 py-3">#</th>
                    <th className="px-3 py-3">{t('খেলোয়াড়', 'Player')}</th>
                    <th className="px-2.5 py-3 text-right font-mono-num">Inn</th>
                    <th className="px-2.5 py-3 text-right font-mono-num">Runs</th>
                    <th className="px-2.5 py-3 text-right font-mono-num">HS</th>
                    <th className="px-2.5 py-3 text-right font-mono-num">4s/6s</th>
                    <th className="px-4 py-3 text-right font-mono-num">SR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {orangeCapList.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-400">
                        {t('এখনো ব্যাটিং স্ট্যাটস তৈরি হয়নি।', 'No batting stats recorded yet.')}
                      </td>
                    </tr>
                  ) : (
                    orangeCapList.slice(0, 20).map((p, idx) => (
                      <tr
                        key={p.playerId}
                        onClick={() => setSelectedProfilePlayerId(p.playerId)}
                        className="cursor-pointer bg-[#070F1E]/40 transition-colors hover:bg-[#0D1B2E]/80"
                      >
                        <td className="px-4 py-3 font-mono-num text-amber-300">{idx + 1}</td>
                        <td className="px-3 py-3">
                          <div className="font-semibold text-white hover:text-teal-300">
                            {p.name}
                            {p.jerseyNumber ? (
                              <span className="ml-1.5 font-mono-num text-xs text-teal-300">
                                #{p.jerseyNumber}
                              </span>
                            ) : null}
                          </div>
                          <div className="text-xs text-slate-400">
                            {p.teamShortName}
                            {p.batch ? ` · ${t('সেশন', 'Session')}: ${p.batch}` : ''}
                          </div>
                        </td>
                        <td className="px-2.5 py-3 text-right font-mono-num">{p.inningsBatted}</td>
                        <td className="px-2.5 py-3 text-right font-mono-num font-bold text-amber-300">
                          {p.runs}
                        </td>
                        <td className="px-2.5 py-3 text-right font-mono-num">{p.highestScore}</td>
                        <td className="px-2.5 py-3 text-right font-mono-num">{p.fours}/{p.sixes}</td>
                        <td className="px-4 py-3 text-right font-mono-num text-teal-300">{p.strikeRate}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {statsView === 'purple' && (
            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#070F1E] text-xs text-slate-400">
                  <tr>
                    <th className="px-4 py-3">#</th>
                    <th className="px-3 py-3">{t('বোলার', 'Bowler')}</th>
                    <th className="px-2.5 py-3 text-right font-mono-num">Wkts</th>
                    <th className="px-2.5 py-3 text-right font-mono-num">Best</th>
                    <th className="px-4 py-3 text-right font-mono-num">Econ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {purpleCapList.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-400">
                        {t('এখনো বোলিং স্ট্যাটস তৈরি হয়নি।', 'No bowling stats recorded yet.')}
                      </td>
                    </tr>
                  ) : (
                    purpleCapList.slice(0, 20).map((p, idx) => (
                      <tr
                        key={p.playerId}
                        onClick={() => setSelectedProfilePlayerId(p.playerId)}
                        className="cursor-pointer bg-[#070F1E]/40 transition-colors hover:bg-[#0D1B2E]/80"
                      >
                        <td className="px-4 py-3 font-mono-num text-teal-300">{idx + 1}</td>
                        <td className="px-3 py-3">
                          <div className="font-semibold text-white hover:text-teal-300">
                            {p.name}
                            {p.jerseyNumber ? (
                              <span className="ml-1.5 font-mono-num text-xs text-teal-300">
                                #{p.jerseyNumber}
                              </span>
                            ) : null}
                          </div>
                          <div className="text-xs text-slate-400">
                            {p.teamShortName}
                            {p.batch ? ` · ${t('সেশন', 'Session')}: ${p.batch}` : ''}
                          </div>
                        </td>
                        <td className="px-2.5 py-3 text-right font-mono-num font-bold text-teal-300">
                          {p.wickets}
                        </td>
                        <td className="px-2.5 py-3 text-right font-mono-num">
                          {p.bestBowlingWickets}/{p.bestBowlingRuns}
                        </td>
                        <td className="px-4 py-3 text-right font-mono-num text-amber-300">{p.economy}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {statsView === 'mvp' && (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-xl border border-amber-500/30 bg-[#070F1E]/80 p-4">
                  <div className="flex items-center gap-2 text-xs text-amber-300">
                    <Award className="h-4 w-4" />
                    <span>{t('টুর্নামেন্ট সেরা (MVP)', 'Player of the Tournament')}</span>
                  </div>
                  <div className="mt-1 text-lg font-bold text-white">
                    {mvpList[0]?.name || '—'}
                  </div>
                  <div className="font-mono-num text-xs text-slate-400">
                    {mvpList[0] ? `${mvpList[0].mvpPoints} Points` : t('কোনো ডেটা নেই', 'No data')}
                  </div>
                </div>
                <div className="rounded-xl border border-teal-500/30 bg-[#070F1E]/80 p-4">
                  <div className="text-xs text-teal-300">{t('সর্বোচ্চ ছক্কা', 'Most Sixes')}</div>
                  <div className="mt-1 text-lg font-bold text-white">
                    {[...playerStats].sort((a, b) => b.sixes - a.sixes)[0]?.sixes
                      ? [...playerStats].sort((a, b) => b.sixes - a.sixes)[0].name
                      : '—'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-700 bg-[#070F1E]/80 p-4">
                  <div className="text-xs text-slate-300">{t('সর্বোচ্চ ব্যক্তিগত স্কোর', 'Highest Individual Score')}</div>
                  <div className="mt-1 text-lg font-bold text-white">
                    {[...playerStats].sort((a, b) => b.highestScore - a.highestScore)[0]?.highestScore
                      ? `${[...playerStats].sort((a, b) => b.highestScore - a.highestScore)[0].name} (${[...playerStats].sort((a, b) => b.highestScore - a.highestScore)[0].highestScore})`
                      : '—'}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                {mvpList.slice(0, 10).map((p, idx) => (
                  <button
                    key={p.playerId}
                    type="button"
                    onClick={() => setSelectedProfilePlayerId(p.playerId)}
                    className="flex w-full items-center justify-between rounded-xl border border-slate-800 bg-[#070F1E]/70 px-4 py-3 text-left text-sm transition-colors hover:border-teal-500/40"
                  >
                    <div>
                      <span className="mr-2 font-mono-num text-amber-300">#{idx + 1}</span>
                      <span className="font-semibold text-white">{p.name}</span>
                      <span className="ml-2 text-xs text-slate-400">
                        ({p.runs}R, {p.wickets}W, {p.catchesOrRunouts}F)
                      </span>
                    </div>
                    <span className="font-mono-num font-bold text-teal-300">
                      {p.mvpPoints} pts
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {statsView === 'archive' && (
            <div className="space-y-4">
              {archives.length === 0 ? (
                <div className="rounded-xl border border-slate-800 bg-[#070F1E]/60 p-8 text-center text-sm text-slate-400">
                  {t('এখনো কোনো পূর্ববর্তী সিজন আর্কাইভ করা হয়নি।', 'No archived seasons yet.')}
                </div>
              ) : (
                archives.map((arc) => (
                  <div
                    key={arc.id}
                    className="rounded-xl border border-slate-800 bg-[#070F1E]/80 p-5 space-y-2"
                  >
                    <div className="flex items-center gap-2 text-amber-300">
                      <Archive className="h-4 w-4" />
                      <span className="font-bold">
                        {arc.seasonName} ({arc.year})
                      </span>
                    </div>
                    <div className="grid gap-2 text-xs text-slate-300 sm:grid-cols-3">
                      <div>
                        Champion:{' '}
                        <strong className="text-white">
                          {teamsById.get(arc.championTeamId || '')?.name || arc.championTeamId || '—'}
                        </strong>
                      </div>
                      <div>
                        MVP:{' '}
                        <strong className="text-teal-300">
                          {playersById.get(arc.mvpPlayerId || '')?.name || arc.mvpPlayerId || '—'}
                        </strong>
                      </div>
                      <div>
                        Orange / Purple:{' '}
                        <strong className="text-amber-300">
                          {playersById.get(arc.orangeCapPlayerId || '')?.name || '—'}
                        </strong>{' '}
                        / <strong>{playersById.get(arc.purpleCapPlayerId || '')?.name || '—'}</strong>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      )}

      {/* TAB 4: TEAMS ONLY ("নিবন্ধিত দলসমূহ" -> Click a team to see full details) */}
      {activeTab === 'teams' && (
        <section className="broadcast-surface rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Users className="h-5 w-5 text-teal-400" />
              <h2 className="text-xl font-bold text-slate-100">
                {t('নিবন্ধিত দলসমূহ', 'Registered Teams')} ({teams.length})
              </h2>
            </div>
            {selectedTeam && (
              <button
                type="button"
                onClick={() => setSelectedTeamId(null)}
                className="text-xs font-semibold text-teal-300 hover:underline"
              >
                {t('বিস্তারিত বন্ধ করুন', 'Close Details')}
              </button>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {teams.map((tm) => {
              const squad = players.filter((p) => p.teamId === tm.id);
              const captain = players.find((p) => p.id === tm.captainPlayerId);
              const isOpen = selectedTeamId === tm.id;
              return (
                <div
                  key={tm.id}
                  className={`overflow-hidden rounded-xl border bg-[#070F1E]/85 p-4 transition-colors ${
                    isOpen ? 'border-teal-400/70' : 'border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <TeamCoverBanner
                    coverPhotoId={tm.coverPhotoId}
                    alt={tm.name}
                    accentColor={tm.primaryColor}
                    secondaryColor={tm.secondaryColor}
                    heightClass="h-24 mb-3"
                  />
                  <button
                    type="button"
                    onClick={() => setSelectedTeamId(isOpen ? null : tm.id)}
                    className="flex w-full items-center justify-between gap-3 text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <FirestoreAvatar
                        photoId={tm.logoPhotoId}
                        alt={tm.name}
                        kind="team"
                        accentColor={tm.primaryColor}
                        shortLabel={tm.shortName}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-3 w-3 shrink-0 rounded-full"
                            style={{ backgroundColor: tm.primaryColor }}
                          />
                          <h3 className="truncate font-bold text-white">{tm.name}</h3>
                          <span className="font-display shrink-0 text-xs text-amber-300">
                            ({tm.shortName})
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-400">
                          {tm.groupName || 'Group A'} · {t('স্কোয়াড:', 'Squad:')} {squad.length}{' '}
                          {t('জন', '')}
                          {captain ? ` · Captain: ${captain.name}` : ''}
                        </div>
                        {tm.managerName && (
                          <div className="text-[11px] text-teal-300">
                            {t('ম্যানেজার:', 'Manager:')} {tm.managerName}
                          </div>
                        )}
                      </div>
                    </div>
                    {isOpen ? (
                      <ChevronUp className="h-5 w-5 text-teal-400" />
                    ) : (
                      <ChevronDown className="h-5 w-5 text-slate-400" />
                    )}
                  </button>

                  {isOpen && (
                    <div className="mt-4 space-y-3 border-t border-slate-800 pt-3">
                      <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#0D1B2E]/75 p-3 text-xs sm:grid-cols-3">
                        <div>
                          <div className="text-[10px] text-slate-400">{t('গ্রুপ', 'Group')}</div>
                          <div className="font-semibold text-white">{tm.groupName || 'Group A'}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-400">{t('ম্যানেজার', 'Manager')}</div>
                          <div className="font-semibold text-teal-300">{tm.managerName || '—'}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-400">{t('অধিনায়ক', 'Captain')}</div>
                          <div className="font-semibold text-amber-300">{captain?.name || '—'}</div>
                        </div>
                      </div>

                      {squad.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          {t('এই দলে এখনো কোনো খেলোয়াড় যুক্ত হয়নি।', 'No players signed yet.')}
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {squad.map((sp) => {
                            const ps = statsByPlayerId.get(sp.id);
                            return (
                              <button
                                key={sp.id}
                                type="button"
                                onClick={() => setSelectedProfilePlayerId(sp.id)}
                                className="flex w-full items-center justify-between gap-2 rounded-lg bg-[#0D1B2E]/60 px-3 py-2 text-left text-xs text-slate-300 transition-colors hover:bg-[#13253E]"
                              >
                                <div className="flex min-w-0 items-center gap-2.5">
                                  <FirestoreAvatar
                                    photoId={sp.photoId}
                                    alt={sp.name}
                                    sizeClass="h-8 w-8"
                                  />
                                  <div className="min-w-0">
                                    <div className="truncate font-semibold text-slate-100 hover:text-teal-300">
                                      {sp.name}
                                      {sp.jerseyNumber ? (
                                        <span className="ml-1.5 font-mono-num text-[11px] text-teal-300">
                                          #{sp.jerseyNumber}
                                        </span>
                                      ) : null}
                                      {tm.captainPlayerId === sp.id ? ' (C)' : ''}
                                    </div>
                                    <div className="truncate text-[11px] text-slate-400">
                                      {sp.batch ? `${t('সেশন:', 'Session:')} ${sp.batch} · ` : ''}
                                      {sp.playingRole} · {sp.battingStyle}
                                      {sp.bowlingStyle && sp.bowlingStyle !== 'None'
                                        ? ` / ${sp.bowlingStyle}`
                                        : ''}
                                    </div>
                                  </div>
                                </div>
                                <div className="shrink-0 text-right">
                                  <div className="text-[11px] text-teal-300">{sp.category}</div>
                                  {ps && ps.matches > 0 && (
                                    <div className="font-mono-num text-[10px] text-slate-400">
                                      {ps.runs}R · {ps.wickets}W
                                    </div>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {teams.length === 0 && (
              <div className="col-span-full py-8 text-center text-sm text-slate-400">
                {t('কোনো নিবন্ধিত দল নেই।', 'No registered teams yet.')}
              </div>
            )}
          </div>
        </section>
      )}

      {/* TAB 5: PLAYERS HUB — Category-wise Rankings + Searchable Directory (Name, Jersey #, Session, Team) */}
      {activeTab === 'players' && (
        <div className="space-y-6">
          {/* Category-wise Player Rankings (only when tournament uses categories) */}
          {activeSeason?.useCategories !== false && (
            <section className="broadcast-surface rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2.5">
                <Award className="h-5 w-5 text-amber-400" />
                <h2 className="text-xl font-bold text-slate-100">
                  {t('ক্যাটাগরি অনুযায়ী খেলোয়াড় র‍্যাংকিং', 'Category-Wise Player Rankings')}
                </h2>
              </div>

              {categoryRankings.length === 0 ? (
                <p className="py-4 text-xs text-slate-400">
                  {t('এখনো খেলোয়াড় ডেটা পাওয়া যায়নি।', 'No player rankings available yet.')}
                </p>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {categoryRankings.map((group) => (
                    <div
                      key={group.category}
                      className="rounded-xl border border-slate-800 bg-[#070F1E]/85 p-4 space-y-2.5"
                    >
                      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                        <h3 className="text-sm font-bold text-amber-300">{group.category}</h3>
                        <span className="font-mono-num text-[11px] text-slate-400">
                          {group.players.length} {t('জন', 'players')}
                        </span>
                      </div>
                      <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                        {group.players.map((ps, idx) => (
                          <button
                            key={ps.playerId}
                            type="button"
                            onClick={() => setSelectedProfilePlayerId(ps.playerId)}
                            className="flex w-full items-center justify-between gap-2 rounded-lg bg-[#0D1B2E]/65 px-3 py-2 text-left text-xs transition-colors hover:bg-[#13253E]"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="font-mono-num w-5 shrink-0 font-bold text-amber-300">
                                #{idx + 1}
                              </span>
                              <FirestoreAvatar photoId={ps.photoId} alt={ps.name} sizeClass="h-7 w-7" />
                              <div className="min-w-0">
                                <div className="truncate font-semibold text-white hover:text-teal-300">
                                  {ps.name}
                                  {ps.jerseyNumber ? (
                                    <span className="ml-1.5 font-mono-num text-[11px] text-teal-300">
                                      #{ps.jerseyNumber}
                                    </span>
                                  ) : null}
                                </div>
                                <div className="truncate text-[11px] text-slate-400">
                                  {ps.teamShortName}
                                  {ps.batch ? ` · ${t('সেশন:', 'Session:')} ${ps.batch}` : ''} ·{' '}
                                  {ps.playingRole}
                                </div>
                              </div>
                            </div>
                            <div className="shrink-0 text-right font-mono-num">
                              <div className="font-bold text-teal-300">{ps.mvpPoints} pts</div>
                              <div className="text-[10px] text-slate-400">
                                {ps.runs}R · {ps.wickets}W
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Searchable All Players Directory */}
          <section className="broadcast-surface rounded-2xl p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <UserCheck className="h-5 w-5 text-teal-400" />
                <h2 className="text-lg font-bold text-slate-100">
                  {t('সকল খেলোয়াড় ডিরেক্টরি', 'All Players Directory')} ({filteredPlayers.length})
                </h2>
              </div>
              <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                <div className="relative w-full sm:w-60">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={playerSearch}
                    onChange={(e) => setPlayerSearch(e.target.value)}
                    placeholder={t(
                      'নাম, জার্সি নং, সেশন বা দল খুঁজুন',
                      'Search name, jersey #, session or team'
                    )}
                    className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-[#070F1E] pl-9 pr-3 text-xs text-slate-100"
                  />
                </div>
                {activeSeason?.useCategories !== false && allCategoryNames.length > 0 && (
                  <select
                    value={playerCategoryFilter}
                    onChange={(e) => setPlayerCategoryFilter(e.target.value)}
                    className="min-h-[40px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-xs text-slate-200"
                  >
                    <option value="all">{t('সব ক্যাটাগরি', 'All Categories')}</option>
                    {allCategoryNames.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                )}
                <select
                  value={playerRoleFilter}
                  onChange={(e) => setPlayerRoleFilter(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-xs text-slate-200"
                >
                  <option value="all">{t('সব রোল', 'All Roles')}</option>
                  <option value="Batsman">Batsman</option>
                  <option value="Bowler">Bowler</option>
                  <option value="All-Rounder">All-Rounder</option>
                  <option value="Wicket-Keeper">Wicket-Keeper</option>
                </select>
              </div>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {filteredPlayers.map((p) => {
                const team = p.teamId ? teamsById.get(p.teamId) : undefined;
                const pStat = statsByPlayerId.get(p.id);
                const isHistoryOpen = expandedPlayerId === p.id;
                return (
                  <div
                    key={p.id}
                    onClick={() => setSelectedProfilePlayerId(p.id)}
                    className="cursor-pointer rounded-xl border border-slate-800 bg-[#070F1E]/75 p-4 transition-colors hover:border-teal-500/45"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <FirestoreAvatar photoId={p.photoId} alt={p.name} />
                        <div>
                          <div className="font-bold text-white hover:text-teal-300">
                            {p.name}
                            {p.jerseyNumber ? (
                              <span className="ml-2 font-mono-num text-xs text-teal-300">
                                #{p.jerseyNumber}
                              </span>
                            ) : null}
                          </div>
                          <div className="text-xs text-slate-400">
                            {p.batch ? `${t('সেশন:', 'Session:')} ${p.batch} · ` : ''}{p.playingRole} · {p.category}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {p.battingStyle}
                            {p.bowlingStyle && p.bowlingStyle !== 'None'
                              ? ` · ${p.bowlingStyle}`
                              : ''}
                          </div>
                          <div className="mt-0.5 text-xs text-teal-300">
                            {team ? team.name : 'Free Pool'}
                            {pStat && pStat.matches > 0
                              ? ` · ${pStat.matches}M · ${pStat.runs}R / ${pStat.wickets}W · ${pStat.catches}C`
                              : ''}
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span className="text-[11px] font-semibold text-teal-300">
                          {t('প্রোফাইল →', 'Profile →')}
                        </span>
                        {p.transferHistory && p.transferHistory.length > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedPlayerId(isHistoryOpen ? null : p.id);
                            }}
                            className="text-xs font-medium text-amber-300"
                          >
                            {isHistoryOpen ? t('বন্ধ', 'Close') : t('ইতিহাস', 'History')}
                          </button>
                        )}
                      </div>
                    </div>

                    {isHistoryOpen && p.transferHistory && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="mt-3 space-y-1 border-t border-slate-800 pt-2.5 text-[11px] text-slate-400"
                      >
                        {p.transferHistory.map((h, i) => (
                          <div key={i}>
                            {h.dateIso} · {h.fromTeamName} → {h.toTeamName} ({h.type}, {h.price})
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              {filteredPlayers.length === 0 && (
                <div className="col-span-full py-8 text-center text-sm text-slate-400">
                  {t('কোনো খেলোয়াড় পাওয়া যায়নি।', 'No matching players found.')}
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 6: LIVE AUCTION VIEWER */}
      {activeTab === 'auction' && activeSeason && (
        <AuctionStage season={activeSeason} teams={teams} players={players} />
      )}
      {activeTab === 'auction' && !activeSeason && (
        <div className="broadcast-surface rounded-2xl p-8 text-center text-sm text-slate-400">
          {t('সক্রিয় সিজন তৈরি হলে এখানে লাইভ নিলাম দেখা যাবে।', 'Auction opens once a season is active.')}
        </div>
      )}

      <MatchScorecardModal
        match={scorecardMatch}
        season={activeSeason}
        teams={teams}
        players={players}
        onClose={() => setScorecardMatch(null)}
        onSelectPlayer={(playerId) => setSelectedProfilePlayerId(playerId)}
      />

      <PlayerProfileModal
        player={selectedProfilePlayer}
        stats={selectedProfilePlayer ? statsByPlayerId.get(selectedProfilePlayer.id) : undefined}
        team={selectedProfilePlayer?.teamId ? teamsById.get(selectedProfilePlayer.teamId) : undefined}
        matches={matches}
        onClose={() => setSelectedProfilePlayerId(null)}
      />

      {shareMatch && (
        <ShareResultModal
          isOpen={true}
          onClose={() => setShareMatch(null)}
          match={shareMatch}
          season={activeSeason}
          teamA={teamsById.get(shareMatch.teamAId)}
          teamB={teamsById.get(shareMatch.teamBId)}
          players={players}
          balls={liveMatch?.id === shareMatch.id ? liveBalls : undefined}
        />
      )}
    </div>
  );
};
