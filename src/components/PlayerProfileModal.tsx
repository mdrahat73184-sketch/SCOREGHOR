import React, { useMemo } from 'react';
import { Award, Crown, History, Shield, Target, Trophy, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import {
  MatchRecord,
  PlayerAggregateStats,
  PlayerRecord,
  TeamRecord,
} from '../types/npl';
import { formatOvers } from '../utils/cricketStats';
import { FirestoreAvatar } from './FirestoreAvatar';

interface PlayerProfileModalProps {
  player: PlayerRecord | null;
  stats?: PlayerAggregateStats;
  team?: TeamRecord;
  matches: MatchRecord[];
  onClose: () => void;
}

export const PlayerProfileModal: React.FC<PlayerProfileModalProps> = ({
  player,
  stats,
  team,
  matches,
  onClose,
}) => {
  const { t } = useLanguage();

  const motmCount = useMemo(() => {
    if (!player) return 0;
    return matches.filter((m) => m.manOfTheMatchPlayerId === player.id).length;
  }, [matches, player]);

  if (!player) return null;

  const isCaptain = Boolean(team && team.captainPlayerId === player.id);
  const oversBowledText = stats ? formatOvers(stats.ballsBowled) : '0.0';
  const bestBowlingText =
    stats && (stats.bestBowlingWickets > 0 || stats.ballsBowled > 0)
      ? `${stats.bestBowlingWickets}/${stats.bestBowlingRuns}`
      : '—';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="player-profile-title"
      onClick={onClose}
    >
      <div
        className="broadcast-surface flex max-h-[92dvh] w-full max-w-2xl flex-col rounded-t-3xl sm:rounded-2xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Profile Header */}
        <div
          className="relative flex items-start justify-between gap-4 border-b border-slate-800 px-5 py-5"
          style={{
            background: team
              ? `linear-gradient(135deg, ${team.primaryColor}22 0%, rgba(11,23,42,0.95) 70%)`
              : undefined,
          }}
        >
          <div className="flex min-w-0 items-center gap-4">
            <FirestoreAvatar
              photoId={player.photoId}
              alt={player.name}
              sizeClass="h-18 w-18 sm:h-20 sm:w-20"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="player-profile-title"
                  className="truncate text-xl font-bold text-white sm:text-2xl"
                >
                  {player.name}
                </h2>
                {player.jerseyNumber && (
                  <span className="font-mono-num rounded-lg border border-teal-500/40 bg-teal-500/15 px-2 py-0.5 text-xs font-bold text-teal-300">
                    #{player.jerseyNumber}
                  </span>
                )}
                {isCaptain && (
                  <span className="inline-flex items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-300">
                    <Crown className="h-3 w-3" />
                    <span>{t('অধিনায়ক', 'Captain')}</span>
                  </span>
                )}
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-300">
                <span className="font-semibold text-teal-300">
                  {team ? team.name : t('ফ্রি-পুল', 'Free Pool')}
                </span>
                {player.batch && (
                  <>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span>
                      {t('সেশন:', 'Session:')} <strong className="text-white">{player.batch}</strong>
                    </span>
                  </>
                )}
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="text-amber-300">{player.category}</span>
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                <span>{player.playingRole}</span>
                <span aria-hidden="true">·</span>
                <span>{player.battingStyle}</span>
                {player.bowlingStyle && player.bowlingStyle !== 'None' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{player.bowlingStyle}</span>
                  </>
                )}
                {(player.soldPrice || 0) > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num text-amber-300">
                      {t('মূল্য:', 'Price:')} {(player.soldPrice || 0).toLocaleString('en-US')}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t('বন্ধ করুন', 'Close')}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto p-5 space-y-5">
          {/* Season Overview Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-800 bg-[#070F1E]/85 p-3.5">
              <div className="text-[11px] text-slate-400">{t('ম্যাচ খেলেছেন', 'Matches')}</div>
              <div className="font-mono-num mt-1 text-2xl font-bold text-white">
                {stats?.matches ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#070F1E]/85 p-3.5">
              <div className="text-[11px] text-slate-400">{t('ইনিংস ব্যাট', 'Innings')}</div>
              <div className="font-mono-num mt-1 text-2xl font-bold text-slate-200">
                {stats?.inningsBatted ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-amber-500/30 bg-[#070F1E]/85 p-3.5">
              <div className="flex items-center gap-1 text-[11px] text-amber-300">
                <Award className="h-3.5 w-3.5" />
                <span>{t('ম্যান অফ দ্য ম্যাচ', 'MOTM')}</span>
              </div>
              <div className="font-mono-num mt-1 text-2xl font-bold text-amber-300">
                {motmCount}
              </div>
            </div>
            <div className="rounded-xl border border-teal-500/30 bg-[#070F1E]/85 p-3.5">
              <div className="flex items-center gap-1 text-[11px] text-teal-300">
                <Trophy className="h-3.5 w-3.5" />
                <span>{t('MVP পয়েন্ট', 'MVP Pts')}</span>
              </div>
              <div className="font-mono-num mt-1 text-2xl font-bold text-teal-300">
                {stats?.mvpPoints ?? 0}
              </div>
            </div>
          </div>

          {/* Batting Stats */}
          <section className="rounded-xl border border-slate-800 bg-[#070F1E]/75 p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-amber-300">
                {t('ব্যাটিং পরিসংখ্যান', 'Batting Statistics')}
              </h3>
              <span className="font-mono-num text-xs font-bold text-white">
                {stats?.runs ?? 0} {t('রান', 'Runs')}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
              {[
                { label: t('রান', 'Runs'), val: stats?.runs ?? 0, highlight: true },
                { label: t('বল', 'Balls'), val: stats?.ballsFaced ?? 0 },
                { label: t('সর্বোচ্চ (HS)', 'Highest'), val: stats?.highestScore ?? 0 },
                { label: t('গড় (Avg)', 'Average'), val: stats?.average ?? 0 },
                { label: t('স্ট্রাইক রেট', 'Strike Rate'), val: stats?.strikeRate ?? 0 },
                { label: t('চার (4s)', 'Fours'), val: stats?.fours ?? 0 },
                { label: t('ছক্কা (6s)', 'Sixes'), val: stats?.sixes ?? 0 },
                { label: '30s', val: stats?.thirties ?? 0 },
                { label: '50s', val: stats?.fifties ?? 0 },
                { label: t('অপরাজিত', 'Not Outs'), val: stats?.notOuts ?? 0 },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-lg border border-slate-800/80 bg-[#0B172A]/80 p-2.5"
                >
                  <div className="text-[10px] text-slate-400">{item.label}</div>
                  <div
                    className={`font-mono-num mt-0.5 text-base font-bold ${
                      item.highlight ? 'text-amber-300' : 'text-slate-100'
                    }`}
                  >
                    {item.val}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Bowling Stats */}
          <section className="rounded-xl border border-slate-800 bg-[#070F1E]/75 p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-teal-300">
                <Target className="h-3.5 w-3.5" />
                <span>{t('বোলিং পরিসংখ্যান', 'Bowling Statistics')}</span>
              </div>
              <span className="font-mono-num text-xs font-bold text-white">
                {stats?.wickets ?? 0} {t('উইকেট', 'Wickets')}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
              {[
                { label: t('উইকেট', 'Wickets'), val: stats?.wickets ?? 0, highlight: true },
                { label: t('ওভার', 'Overs'), val: oversBowledText },
                { label: t('দিয়েছেন (Runs)', 'Runs Given'), val: stats?.runsConceded ?? 0 },
                { label: t('ইকোনমি', 'Economy'), val: stats?.economy ?? 0 },
                { label: t('সেরা বোলিং', 'Best'), val: bestBowlingText },
                { label: t('মেডেন', 'Maidens'), val: stats?.maidens ?? 0 },
                { label: t('ডট বল', 'Dot Balls'), val: stats?.dotBallsBowled ?? 0 },
                { label: t('মোট বল', 'Balls Bowled'), val: stats?.ballsBowled ?? 0 },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-lg border border-slate-800/80 bg-[#0B172A]/80 p-2.5"
                >
                  <div className="text-[10px] text-slate-400">{item.label}</div>
                  <div
                    className={`font-mono-num mt-0.5 text-base font-bold ${
                      item.highlight ? 'text-teal-300' : 'text-slate-100'
                    }`}
                  >
                    {item.val}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Fielding Stats (Catches, Stumpings, Run Outs) */}
          <section className="rounded-xl border border-slate-800 bg-[#070F1E]/75 p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-200">
                <Shield className="h-3.5 w-3.5 text-amber-300" />
                <span>{t('ফিল্ডিং ও কিপিং রেকর্ড', 'Fielding & Keeping Records')}</span>
              </div>
              <span className="font-mono-num text-xs font-bold text-slate-300">
                {stats?.catchesOrRunouts ?? 0} {t('মোট আউট', 'Total Dismissals')}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-lg border border-slate-800/80 bg-[#0B172A]/80 p-3">
                <div className="text-[11px] text-slate-400">{t('ক্যাচ (Catches)', 'Catches')}</div>
                <div className="font-mono-num mt-0.5 text-xl font-bold text-white">
                  {stats?.catches ?? 0}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800/80 bg-[#0B172A]/80 p-3">
                <div className="text-[11px] text-slate-400">{t('স্টাম্পিং (Stumpings)', 'Stumpings')}</div>
                <div className="font-mono-num mt-0.5 text-xl font-bold text-amber-300">
                  {stats?.stumpings ?? 0}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800/80 bg-[#0B172A]/80 p-3">
                <div className="text-[11px] text-slate-400">{t('রান আউট (Run Outs)', 'Run Outs')}</div>
                <div className="font-mono-num mt-0.5 text-xl font-bold text-teal-300">
                  {stats?.runOuts ?? 0}
                </div>
              </div>
            </div>
          </section>

          {/* Transfer / Signing History */}
          {player.transferHistory && player.transferHistory.length > 0 && (
            <section className="rounded-xl border border-slate-800 bg-[#070F1E]/75 p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-300">
                <History className="h-3.5 w-3.5 text-teal-400" />
                <span>{t('ট্রান্সফার ও সাইনিং ইতিহাস', 'Transfer & Acquisition History')}</span>
              </div>
              <div className="space-y-1.5">
                {player.transferHistory.map((h, idx) => (
                  <div
                    key={idx}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0B172A]/75 px-3 py-2 text-xs text-slate-300"
                  >
                    <span>
                      {h.fromTeamName} → <strong className="text-white">{h.toTeamName}</strong> (
                      {h.type})
                    </span>
                    <span className="font-mono-num text-[11px] text-amber-300">
                      {h.dateIso} · {h.price.toLocaleString('en-US')}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
