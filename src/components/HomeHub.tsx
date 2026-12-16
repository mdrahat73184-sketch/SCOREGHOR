import React from 'react';
import {
  ArrowRight,
  Calendar,
  LogIn,
  MapPin,
  Play,
  PlusCircle,
  Radio,
  Shield,
  Trophy,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import fallbackCrestLogo from '../assets/images/crownpitch_crest_logo_1797328184263.jpg';
import scoreghorLogo from '../assets/images/scoreghor_logo_1797352743232.jpg';
import {
  QuickMatchRecord,
  SeasonConfig,
  SEASON_STATUS_BN,
  SEASON_STATUS_EN,
} from '../types/npl';
import { FirestoreAvatar } from './FirestoreAvatar';

interface HomeHubProps {
  seasons: SeasonConfig[];
  quickMatches: QuickMatchRecord[];
  loadingData: boolean;
  onSelectTournament: (seasonId: string) => void;
  onOpenQuickMatch: (match: QuickMatchRecord | null) => void;
  onOpenLogin: () => void;
}

const SCOREGHOR_LOGO = fallbackCrestLogo;
const SCOREGHOR_NEW_LOGO = scoreghorLogo;

export const HomeHub: React.FC<HomeHubProps> = ({
  seasons,
  quickMatches,
  loadingData,
  onSelectTournament,
  onOpenQuickMatch,
  onOpenLogin,
}) => {
  const { user, effectiveDisplayName } = useAuth();
  const { lang, t } = useLanguage();

  // Prioritize running (live / auction) -> upcoming -> completed
  const sortedSeasons = [...seasons].sort((a, b) => {
    const rank = (s: SeasonConfig['status']) =>
      s === 'live' ? 0 : s === 'auction' ? 1 : s === 'upcoming' ? 2 : 3;
    const diff = rank(a.status) - rank(b.status);
    if (diff !== 0) return diff;
    return b.year - a.year;
  });

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-4 pb-24 pt-6 md:px-6 md:pb-12">
      {/* ScoreGhor Welcome Header — 2 Primary Actions: Home Tournaments/Quick Match & Login */}
      <section className="relative overflow-hidden rounded-2xl border border-slate-700/50 bg-gradient-to-br from-[#0B1C34] via-[#091529] to-[#0F2438] p-5 sm:p-7">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <img
              src={SCOREGHOR_NEW_LOGO}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = SCOREGHOR_LOGO;
              }}
              alt="ScoreGhor Logo"
              className="h-16 w-16 shrink-0 rounded-2xl border border-amber-400/40 bg-[#070F1E] object-cover shadow-lg sm:h-20 sm:w-20"
            />
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-300">
                <Radio className="h-3.5 w-3.5" />
                <span>{t('সবার জন্য উন্মুক্ত ক্রিকেট হাব', 'Open Cricket Tournament & Live Scoring Hub')}</span>
              </div>
              <h1 className="mt-1 font-display text-2xl font-bold tracking-wide text-white sm:text-4xl">
                SCORE<span className="text-amber-400">GHOR</span>
              </h1>
              <p className="mt-1 text-xs text-slate-300 sm:text-sm">
                {t(
                  'চলমান সব টুর্নামেন্ট দেখুন, তাৎক্ষণিক Quick Match খেলুন, অথবা লগইন করে নিজের টুর্নামেন্ট পরিচালনা করুন।',
                  'Browse all running tournaments, score instant Quick Matches, or sign in to create and manage your own tournament.'
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenQuickMatch(null)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-teal-500"
            >
              <Zap className="h-4 w-4" />
              <span>{t('Quick Match শুরু করুন', 'Start Quick Match')}</span>
            </button>
            <button
              type="button"
              onClick={onOpenLogin}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-amber-400/45 bg-amber-500/15 px-4 py-2.5 text-sm font-bold text-amber-200 transition-colors hover:bg-amber-500/25"
            >
              {user ? <Shield className="h-4 w-4" /> : <LogIn className="h-4 w-4" />}
              <span>
                {user
                  ? effectiveDisplayName || t('আমার প্যানেল', 'My Panel')
                  : t('লগইন / টুর্নামেন্ট তৈরি', 'Login / Create')}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* Running & All Tournaments */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Trophy className="h-5 w-5 text-amber-400" />
            <h2 className="text-lg font-bold text-white sm:text-xl">
              {t('চলমান ও সকল টুর্নামেন্ট', 'Running & All Tournaments')}
            </h2>
          </div>
          <span className="font-mono-num text-xs text-slate-400">
            {sortedSeasons.length} {t('টি টুর্নামেন্ট', 'tournaments')}
          </span>
        </div>

        {loadingData ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((k) => (
              <div
                key={k}
                className="broadcast-surface h-44 animate-pulse rounded-2xl p-5"
              />
            ))}
          </div>
        ) : sortedSeasons.length === 0 ? (
          <div className="broadcast-surface rounded-2xl p-8 text-center">
            <Trophy className="mx-auto h-10 w-10 text-amber-400/70" />
            <h3 className="mt-3 text-base font-bold text-white">
              {t('এখনো কোনো টুর্নামেন্ট তৈরি হয়নি', 'No Tournaments Created Yet')}
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              {t(
                'লগইন করে প্রথম টুর্নামেন্ট তৈরি করুন অথবা এখনই একটি Quick Match শুরু করুন।',
                'Sign in to create the first tournament or start a standalone Quick Match now.'
              )}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={onOpenLogin}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-amber-500 px-4 text-xs font-bold text-slate-950"
              >
                <PlusCircle className="h-4 w-4" />
                <span>{t('টুর্নামেন্ট তৈরি করুন', 'Create Tournament')}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {sortedSeasons.map((season) => {
              const isLive = season.status === 'live' || season.status === 'auction';
              return (
                <button
                  key={season.id}
                  type="button"
                  onClick={() => onSelectTournament(season.id)}
                  className="broadcast-surface group flex flex-col justify-between rounded-2xl p-5 text-left transition-all hover:border-teal-400/50 hover:bg-[#11243E]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <FirestoreAvatar
                          photoId={season.logoPhotoId}
                          alt={season.name}
                          sizeClass="h-12 w-12"
                        />
                        <div className="min-w-0">
                          <div className="truncate text-base font-bold text-white group-hover:text-teal-300">
                            {season.name}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                            <span className="inline-flex items-center gap-1 font-mono-num">
                              <Calendar className="h-3 w-3" />
                              {season.year}
                            </span>
                            {season.location && (
                              <span className="inline-flex items-center gap-1 truncate">
                                <MapPin className="h-3 w-3 shrink-0" />
                                <span className="truncate">{season.location}</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-2 text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold ${
                          isLive
                            ? 'bg-teal-500/20 text-teal-300'
                            : season.status === 'completed'
                              ? 'bg-slate-800 text-slate-300'
                              : 'bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        {isLive && <span className="h-1.5 w-1.5 rounded-full bg-teal-400 animate-pulse" />}
                        {lang === 'bn' ? SEASON_STATUS_BN[season.status] : SEASON_STATUS_EN[season.status]}
                      </span>
                      <span className="rounded-md bg-slate-800/80 px-2 py-0.5 font-mono-num text-slate-300">
                        {season.oversPerInnings} Overs
                      </span>
                      <span className="rounded-md bg-slate-800/80 px-2 py-0.5 font-mono-num text-slate-300">
                        W:{season.winPoints ?? 3} · D:{season.drawPoints ?? 1}
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-800/80 pt-3 text-xs font-semibold text-teal-300">
                    <span>{t('টুর্নামেন্ট দেখুন', 'Open Tournament')}</span>
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Quick Match Section on Home Page */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Zap className="h-5 w-5 text-teal-400" />
            <h2 className="text-lg font-bold text-white sm:text-xl">
              {t('কুইক ম্যাচ (একক ম্যাচ)', 'Quick Match (Single Match)')}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onOpenQuickMatch(null)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-teal-500/40 bg-teal-500/15 px-3.5 text-xs font-semibold text-teal-200 hover:bg-teal-500/25"
          >
            <PlusCircle className="h-3.5 w-3.5" />
            <span>{t('নতুন Quick Match', 'New Quick Match')}</span>
          </button>
        </div>

        {quickMatches.length === 0 ? (
          <div className="broadcast-surface flex flex-col items-start justify-between gap-4 rounded-2xl p-5 sm:flex-row sm:items-center">
            <div>
              <div className="text-sm font-bold text-white">
                {t('কোনো Quick Match এখনো শুরু হয়নি', 'No Quick Matches Yet')}
              </div>
              <p className="mt-1 text-xs text-slate-400">
                {t(
                  'বন্ধুদের বা লোকাল প্র্যাকটিস ম্যাচের বল-বাই-বল স্কোর রাখতে Quick Match শুরু করুন — সাথে সাথে রেডি উইনার কার্ড পাবেন।',
                  'Score casual or practice matches ball-by-ball without setting up a full tournament — with automatic Winner Photocard.'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenQuickMatch(null)}
              className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl bg-teal-600 px-4 text-xs font-bold text-white hover:bg-teal-500"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{t('শুরু করুন', 'Start Match')}</span>
            </button>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {quickMatches.slice(0, 6).map((qm) => {
              const b1 = qm.balls.filter((b) => b.inningsNumber === 1);
              const b2 = qm.balls.filter((b) => b.inningsNumber === 2);
              const r1 = b1.reduce((s, b) => s + b.totalRuns, 0);
              const w1 = b1.filter((b) => b.isWicket).length;
              const r2 = b2.reduce((s, b) => s + b.totalRuns, 0);
              const w2 = b2.filter((b) => b.isWicket).length;
              return (
                <button
                  key={qm.id}
                  type="button"
                  onClick={() => onOpenQuickMatch(qm)}
                  className="broadcast-surface flex flex-col justify-between rounded-2xl p-4 text-left transition-colors hover:border-teal-400/50"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-semibold text-slate-300">{qm.title}</span>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                          qm.status === 'completed'
                            ? 'bg-slate-800 text-slate-300'
                            : 'bg-teal-500/20 text-teal-300'
                        }`}
                      >
                        {qm.status === 'completed' ? t('সমাপ্ত', 'Done') : t('লাইভ', 'Live')}
                      </span>
                    </div>
                    <div className="mt-2.5 space-y-1 text-sm font-bold text-white">
                      <div className="flex items-center justify-between">
                        <span className="truncate">{qm.teamAShort} vs {qm.teamBShort}</span>
                        <span className="font-mono-num text-xs text-teal-300">
                          {r1}/{w1} {b2.length > 0 ? `· ${r2}/${w2}` : ''}
                        </span>
                      </div>
                    </div>
                    {qm.resultText && (
                      <div className="mt-1.5 truncate text-xs font-medium text-amber-300">
                        {qm.resultText}
                      </div>
                    )}
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-slate-800 pt-2 text-[11px] text-slate-400">
                    <span>{t('স্কোরার', 'Scorer')}: {qm.scorerName}</span>
                    <span className="font-semibold text-teal-300">
                      {qm.status === 'completed' ? t('কার্ড দেখুন', 'View Card') : t('স্কোর করুন', 'Score')}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
