import React, { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { Award, Download, Share2, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  BallEventRecord,
  MatchRecord,
  PlayerRecord,
  SeasonConfig,
  TeamRecord,
} from '../types/npl';
import { computeInningsFromBalls, recommendManOfTheMatch } from '../utils/cricketStats';
import { FirestoreAvatar } from './FirestoreAvatar';
import { ShareResultModal } from './ShareResultModal';

interface MatchScorecardModalProps {
  match: MatchRecord | null;
  season: SeasonConfig | null;
  teams: TeamRecord[];
  players: PlayerRecord[];
  onClose: () => void;
  onSelectPlayer?: (playerId: string) => void;
}

export const MatchScorecardModal: React.FC<MatchScorecardModalProps> = ({
  match,
  season,
  teams,
  players,
  onClose,
  onSelectPlayer,
}) => {
  const { t } = useLanguage();
  const [balls, setBalls] = useState<BallEventRecord[]>([]);
  const [inningsTab, setInningsTab] = useState<1 | 2>(1);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareMode, setShareMode] = useState<'summary' | 'scoresheet'>('summary');

  useEffect(() => {
    if (!match) return;
    setInningsTab(match.currentInnings === 2 ? 2 : 1);
    const path = `matches/${match.id}/balls`;
    const unsub = onSnapshot(
      query(collection(db, 'matches', match.id, 'balls'), orderBy('createdAt', 'asc')),
      (snap) => {
        setBalls(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<BallEventRecord, 'id'>),
          }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path)
    );
    return unsub;
  }, [match]);

  const playersById = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const teamsById = useMemo(() => new Map(teams.map((tm) => [tm.id, tm])), [teams]);

  const computed = useMemo(() => {
    if (!match) return null;
    return computeInningsFromBalls(match, inningsTab, balls, playersById);
  }, [match, inningsTab, balls, playersById]);

  const inn1 = useMemo(
    () => (match ? computeInningsFromBalls(match, 1, balls, playersById) : null),
    [match, balls, playersById]
  );
  const inn2 = useMemo(
    () => (match ? computeInningsFromBalls(match, 2, balls, playersById) : null),
    [match, balls, playersById]
  );

  const motmDisplay = useMemo(() => {
    if (!match) return null;
    if (match.manOfTheMatchPlayerId) {
      const p = playersById.get(match.manOfTheMatchPlayerId);
      if (!p) return null;
      const bat =
        inn1?.battingCard.find((b) => b.playerId === p.id) ||
        inn2?.battingCard.find((b) => b.playerId === p.id);
      const bowl =
        inn1?.bowlingCard.find((b) => b.playerId === p.id) ||
        inn2?.bowlingCard.find((b) => b.playerId === p.id);
      const statsParts: string[] = [];
      if (bat) statsParts.push(`${bat.runs} (${bat.balls})`);
      if (bowl && (bowl.wickets > 0 || bowl.legalBalls > 0)) {
        statsParts.push(`${bowl.wickets}/${bowl.runsConceded}`);
      }
      return {
        player: p,
        summary: statsParts.join(' · ') || p.playingRole,
      };
    }
    if (match.status === 'completed') {
      const rec = recommendManOfTheMatch(match, balls, playersById);
      if (!rec) return null;
      const p = playersById.get(rec.playerId);
      if (!p) return null;
      return {
        player: p,
        summary: rec.summary,
      };
    }
    return null;
  }, [match, balls, playersById, inn1, inn2]);

  if (!match || !computed) return null;

  const teamA = teamsById.get(match.teamAId);
  const teamB = teamsById.get(match.teamBId);
  const battingTeam = teamsById.get(computed.battingTeamId);
  const tossWinner = match.tossWinnerTeamId ? teamsById.get(match.tossWinnerTeamId) : undefined;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="broadcast-surface flex max-h-[92dvh] w-full max-w-3xl flex-col rounded-t-3xl sm:rounded-2xl shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
          <div>
            <div className="text-xs text-teal-300">
              Match #{match.matchNumber} · {teamA?.shortName} vs {teamB?.shortName}
            </div>
            <h3 className="text-lg font-bold text-white">
              {t('সম্পূর্ণ স্কোরকার্ড', 'Full Scorecard')}
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShareMode('summary');
                setShareOpen(true);
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>
                {match.status === 'completed'
                  ? t('উইনার কার্ড', 'Summary Card')
                  : t('সামারি কার্ড', 'Summary Card')}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShareMode('scoresheet');
                setShareOpen(true);
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-teal-500/40 bg-teal-500/15 px-3 text-xs font-semibold text-teal-200 hover:bg-teal-500/25"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t('স্কোর শিট PNG', 'Score Sheet PNG')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-5 space-y-5">
          {match.activeScorerName && (
            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-[#070F1E]/75 px-4 py-2 text-xs text-slate-300">
              <span>
                {t('ম্যাচ স্কোরার:', 'Match Scorer:')}{' '}
                <strong className="text-teal-300">{match.activeScorerName}</strong>
              </span>
              {match.venue && <span className="text-slate-400">{match.venue}</span>}
            </div>
          )}

          {tossWinner && match.tossDecision && (
            <div className="rounded-xl border border-slate-700/80 bg-[#070F1E]/75 px-4 py-2 text-xs text-slate-300">
              <strong className="text-teal-300">{t('টস:', 'Toss:')}</strong>{' '}
              {tossWinner.name}{' '}
              {t(
                `টসে জিতে প্রথমে ${match.tossDecision === 'bat' ? 'ব্যাটিং' : 'বোলিং'} নিয়েছে`,
                `won the toss & chose to ${match.tossDecision}`
              )}
            </div>
          )}

          {match.resultText && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-950/30 px-4 py-2.5 text-sm font-semibold text-amber-200">
              {match.resultText}
            </div>
          )}

          {motmDisplay && (
            <button
              type="button"
              onClick={() => onSelectPlayer?.(motmDisplay.player.id)}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-amber-400/40 bg-gradient-to-r from-amber-950/45 via-[#09172C] to-teal-950/35 px-4 py-3 text-left transition-colors hover:border-amber-400/70"
            >
              <div className="flex items-center gap-3 min-w-0">
                <FirestoreAvatar
                  photoId={motmDisplay.player.photoId}
                  alt={motmDisplay.player.name}
                  sizeClass="h-11 w-11"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-amber-300">
                    <Award className="h-3.5 w-3.5" />
                    <span>{t('ম্যান অফ দ্য ম্যাচ', 'Man of the Match')}</span>
                  </div>
                  <div className="truncate text-base font-bold text-white">
                    {motmDisplay.player.name}
                    {motmDisplay.player.jerseyNumber ? (
                      <span className="ml-1.5 font-mono-num text-xs text-teal-300">
                        #{motmDisplay.player.jerseyNumber}
                      </span>
                    ) : null}
                  </div>
                  <div className="text-xs text-slate-400">
                    {teamsById.get(motmDisplay.player.teamId || '')?.shortName || ''}
                    {motmDisplay.player.batch ? ` · ${t('সেশন', 'Session')}: ${motmDisplay.player.batch}` : ''}
                  </div>
                </div>
              </div>
              <div className="shrink-0 text-right font-mono-num text-xs font-bold text-teal-300 sm:text-sm">
                {motmDisplay.summary}
              </div>
            </button>
          )}

          {/* Innings Switch */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex gap-2 rounded-xl bg-[#070F1E] p-1 border border-slate-800">
              <button
                type="button"
                onClick={() => setInningsTab(1)}
                className={`min-h-[38px] rounded-lg px-4 text-xs font-semibold ${
                  inningsTab === 1 ? 'bg-teal-600 text-white' : 'text-slate-400'
                }`}
              >
                {t('১ম ইনিংস', '1st Innings')}
              </button>
              <button
                type="button"
                onClick={() => setInningsTab(2)}
                className={`min-h-[38px] rounded-lg px-4 text-xs font-semibold ${
                  inningsTab === 2 ? 'bg-teal-600 text-white' : 'text-slate-400'
                }`}
              >
                {t('২য় ইনিংস', '2nd Innings')}
              </button>
            </div>

            <div className="text-right">
              <div className="text-xs text-slate-400">{battingTeam?.name || 'Batting'}</div>
              <div className="font-mono-num text-xl font-bold text-white">
                {computed.runs}/{computed.wickets}{' '}
                <span className="text-sm text-teal-300">({computed.oversText} Ov)</span>
              </div>
            </div>
          </div>

          {/* Batting Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-[#070F1E] text-xs text-slate-400">
                <tr>
                  <th className="px-3.5 py-2.5">Batter</th>
                  <th className="px-2 py-2.5 text-right font-mono-num">R</th>
                  <th className="px-2 py-2.5 text-right font-mono-num">B</th>
                  <th className="px-2 py-2.5 text-right font-mono-num">4s</th>
                  <th className="px-2 py-2.5 text-right font-mono-num">6s</th>
                  <th className="px-3.5 py-2.5 text-right font-mono-num">SR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {computed.battingCard.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-xs text-slate-400">
                      {t('এই ইনিংসে এখনো কোনো বল খেলা হয়নি।', 'No balls bowled in this innings yet.')}
                    </td>
                  </tr>
                ) : (
                  computed.battingCard.map((b) => (
                    <tr
                      key={b.playerId}
                      onClick={() => onSelectPlayer?.(b.playerId)}
                      className={`bg-[#070F1E]/40 ${
                        onSelectPlayer ? 'cursor-pointer hover:bg-[#0D1B2E]/80' : ''
                      }`}
                    >
                      <td className="px-3.5 py-2.5">
                        <div className="font-semibold text-slate-100 hover:text-teal-300">{b.name}</div>
                        <div className="text-[11px] text-slate-400">{b.dismissalText}</div>
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono-num font-bold text-white">
                        {b.runs}
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono-num text-slate-300">
                        {b.balls}
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono-num text-slate-300">
                        {b.fours}
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono-num text-slate-300">
                        {b.sixes}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono-num text-teal-300">
                        {b.strikeRate}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#070F1E]/70 px-4 py-2.5 text-xs text-slate-300">
            <span>
              Extras: <strong className="font-mono-num">{computed.extras.total}</strong> (wd{' '}
              {computed.extras.wides}, nb {computed.extras.noballs}, b {computed.extras.byes}, lb{' '}
              {computed.extras.legbyes})
            </span>
            <span className="font-mono-num font-bold text-amber-300">
              Total: {computed.runs}/{computed.wickets} ({computed.oversText} Overs)
            </span>
          </div>

          {/* Fall of Wickets */}
          {computed.fallOfWickets.length > 0 && (
            <div>
              <div className="mb-1.5 text-xs font-semibold text-slate-400">Fall of Wickets</div>
              <div className="flex flex-wrap gap-2 text-xs text-slate-300">
                {computed.fallOfWickets.map((f) => (
                  <span key={f.wicketNumber} className="font-mono-num">
                    {f.wicketNumber}-{f.scoreAtWicket} ({f.batterName}, {f.oversText})
                    {f.wicketNumber < computed.fallOfWickets.length ? ' ·' : ''}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Bowling Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-[#070F1E] text-xs text-slate-400">
                <tr>
                  <th className="px-3.5 py-2.5">Bowler</th>
                  <th className="px-2 py-2.5 text-right font-mono-num">O</th>
                  <th className="px-2 py-2.5 text-right font-mono-num">M</th>
                  <th className="px-2 py-2.5 text-right font-mono-num">R</th>
                  <th className="px-2 py-2.5 text-right font-mono-num">W</th>
                  <th className="px-3.5 py-2.5 text-right font-mono-num">Econ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {computed.bowlingCard.map((bw) => (
                  <tr
                    key={bw.playerId}
                    onClick={() => onSelectPlayer?.(bw.playerId)}
                    className={`bg-[#070F1E]/40 ${
                      onSelectPlayer ? 'cursor-pointer hover:bg-[#0D1B2E]/80' : ''
                    }`}
                  >
                    <td className="px-3.5 py-2.5 font-semibold text-slate-100 hover:text-teal-300">
                      {bw.name}
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono-num text-slate-300">
                      {bw.oversText}
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono-num text-slate-300">
                      {bw.maidens}
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono-num text-slate-300">
                      {bw.runsConceded}
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono-num font-bold text-amber-300">
                      {bw.wickets}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono-num text-teal-300">
                      {bw.economy}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <ShareResultModal
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
        match={match}
        season={season}
        teamA={teamA}
        teamB={teamB}
        players={players}
        balls={balls}
        initialReportType={shareMode}
      />
    </div>
  );
};
