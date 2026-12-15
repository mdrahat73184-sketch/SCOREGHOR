import React, { useState } from 'react';
import { Calendar, Coins, Edit2, Plus, Radio, RotateCcw, Sparkles, Trash2, Trophy, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  deleteMatchFixture,
  generateGroupStageFixtures,
  generateKnockoutFixtures,
  resetMatchFixture,
  saveMatchFixture,
  saveTossOnly,
  setFeaturedLiveMatch,
} from '../../services/matchService';
import {
  MatchRecord,
  MatchStage,
  MATCH_STAGE_BN,
  PointsStandingRow,
  SeasonConfig,
  StaffRoleType,
  TeamRecord,
} from '../../types/npl';

interface FixturesManagerProps {
  season: SeasonConfig;
  teams: TeamRecord[];
  matches: MatchRecord[];
  standings: PointsStandingRow[];
  onReload: () => Promise<void>;
  onOpenScorer: (matchId: string) => void;
}

export const FixturesManager: React.FC<FixturesManagerProps> = ({
  season,
  teams,
  matches,
  standings,
  onReload,
  onOpenScorer,
}) => {
  const { user, role, staffProfile } = useAuth();
  const { t } = useLanguage();
  const [editingMatch, setEditingMatch] = useState<MatchRecord | null>(null);
  const [matchNumber, setMatchNumber] = useState(matches.length + 1);
  const [stage, setStage] = useState<MatchStage>('group');
  const [groupName, setGroupName] = useState(season.groups[0] || 'Group A');
  const [teamAId, setTeamAId] = useState(teams[0]?.id || '');
  const [teamBId, setTeamBId] = useState(teams[1]?.id || '');
  const [scheduledAt, setScheduledAt] = useState('');
  const [venue, setVenue] = useState('CrownPitch Arena');
  const [oversLimit, setOversLimit] = useState(season.oversPerInnings);

  const [doubleRoundRobin, setDoubleRoundRobin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmResetId, setConfirmResetId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Quick Toss Modal state
  const [tossModalMatch, setTossModalMatch] = useState<MatchRecord | null>(null);
  const [quickTossWinnerId, setQuickTossWinnerId] = useState('');
  const [quickTossDecision, setQuickTossDecision] = useState<'bat' | 'bowl'>('bat');

  const resetForm = () => {
    setEditingMatch(null);
    setMatchNumber(matches.reduce((m, x) => Math.max(m, x.matchNumber), 0) + 1);
    setStage('group');
    setGroupName(season.groups[0] || 'Group A');
    setTeamAId(teams[0]?.id || '');
    setTeamBId(teams[1]?.id || '');
    setScheduledAt('');
    setVenue('CrownPitch Arena');
    setOversLimit(season.oversPerInnings);
  };

  const startEdit = (m: MatchRecord) => {
    setEditingMatch(m);
    setMatchNumber(m.matchNumber);
    setStage(m.stage);
    setGroupName(m.groupName || season.groups[0] || 'Group A');
    setTeamAId(m.teamAId);
    setTeamBId(m.teamBId);
    setScheduledAt(m.scheduledAt || '');
    setVenue(m.venue || 'CrownPitch Arena');
    setOversLimit(m.oversLimit);
    setMsg(null);
  };

  const openQuickToss = (m: MatchRecord) => {
    setTossModalMatch(m);
    setQuickTossWinnerId(m.tossWinnerTeamId || m.teamAId);
    setQuickTossDecision(m.tossDecision || 'bat');
    setMsg(null);
  };

  const handleSaveQuickToss = async () => {
    if (!tossModalMatch) return;
    const winnerId = quickTossWinnerId || tossModalMatch.teamAId;
    setBusy(true);
    setMsg(null);
    try {
      await saveTossOnly({
        matchId: tossModalMatch.id,
        seasonId: season.id,
        tossWinnerTeamId: winnerId,
        tossDecision: quickTossDecision,
        keepStatusIfLive: tossModalMatch.status === 'live',
      });
      const winTeam = teams.find((tm) => tm.id === winnerId);
      setMsg({
        type: 'ok',
        text: t(
          `Match #${tossModalMatch.matchNumber} টস সম্পন্ন: ${winTeam?.name || 'Team'} (${quickTossDecision === 'bat' ? 'Bat' : 'Bowl'}) — লাইভে যুক্ত হয়েছে।`,
          `Match #${tossModalMatch.matchNumber} toss saved: ${winTeam?.name || 'Team'} chose to ${quickTossDecision}.`
        ),
      });
      setTossModalMatch(null);
      await onReload();
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t('টস সেভ ব্যর্থ।', 'Failed to save toss.'),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.email) return;
    setBusy(true);
    setMsg(null);
    try {
      await saveMatchFixture({
        id: editingMatch?.id,
        seasonId: season.id,
        matchNumber,
        stage,
        groupName: stage === 'group' ? groupName : undefined,
        teamAId,
        teamBId,
        scheduledAt,
        venue,
        oversLimit,
        actorEmail: user.email,
        actorName: user.displayName || staffProfile?.displayName || 'Admin',
        actorRole: role as StaffRoleType,
      });
      setMsg({ type: 'ok', text: t('ম্যাচ সূচি সেভ হয়েছে।', 'Match fixture saved.') });
      resetForm();
      await onReload();
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t('সূচি সেভ ব্যর্থ।', 'Failed to save fixture.'),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAutoGroup = async () => {
    if (!user?.email) return;
    setBusy(true);
    setMsg(null);
    try {
      const count = await generateGroupStageFixtures({
        season,
        teams,
        existingMatches: matches,
        doubleRoundRobin,
        venue,
        actorEmail: user.email,
        actorName: user.displayName || staffProfile?.displayName || 'Admin',
        actorRole: role as StaffRoleType,
      });
      setMsg({
        type: 'ok',
        text: t(
          `${count}টি গ্রুপ ম্যাচ স্বয়ংক্রিয়ভাবে তৈরি হয়েছে।`,
          `${count} group matches generated automatically.`
        ),
      });
      await onReload();
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t('তৈরি ব্যর্থ।', 'Generation failed.'),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAutoKnockout = async (format: 'semis' | 'playoffs') => {
    if (!user?.email) return;
    setBusy(true);
    setMsg(null);
    try {
      const count = await generateKnockoutFixtures({
        season,
        standings,
        existingMatches: matches,
        format,
        venue,
        actorEmail: user.email,
        actorName: user.displayName || staffProfile?.displayName || 'Admin',
        actorRole: role as StaffRoleType,
      });
      setMsg({
        type: 'ok',
        text: t(
          `${count}টি Knockout ম্যাচ তৈরি হয়েছে।`,
          `${count} knockout matches created.`
        ),
      });
      await onReload();
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t('Knockout তৈরি ব্যর্থ।', 'Knockout generation failed.'),
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePinLive = async (matchId: string) => {
    if (!user?.email) return;
    setBusy(true);
    try {
      await setFeaturedLiveMatch({
        seasonId: season.id,
        matchId,
        actorEmail: user.email,
        actorName: user.displayName || staffProfile?.displayName || 'Admin',
        actorRole: role as StaffRoleType,
      });
      setMsg({
        type: 'ok',
        text: t('ম্যাচটি হোম লাইভ ব্রডকাস্টে পিন করা হয়েছে।', 'Match pinned to Home Live broadcast.'),
      });
      await onReload();
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (m: MatchRecord) => {
    if (!user?.email) return;
    setBusy(true);
    try {
      await deleteMatchFixture({
        matchId: m.id,
        matchNumber: m.matchNumber,
        seasonId: season.id,
        actorEmail: user.email,
        actorName: user.displayName || staffProfile?.displayName || 'Admin',
        actorRole: role as StaffRoleType,
      });
      setConfirmDeleteId(null);
      setMsg({
        type: 'ok',
        text: t(
          `Match #${m.matchNumber} সম্পূর্ণভাবে মুছে ফেলা হয়েছে।`,
          `Match #${m.matchNumber} permanently deleted.`
        ),
      });
      await onReload();
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t('মুছতে ব্যর্থ।', 'Failed to delete.'),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleResetMatch = async (m: MatchRecord) => {
    if (!user?.email) return;
    setBusy(true);
    try {
      await resetMatchFixture({
        matchId: m.id,
        matchNumber: m.matchNumber,
        actorEmail: user.email,
        actorName: user.displayName || staffProfile?.displayName || 'Admin',
        actorRole: role as StaffRoleType,
      });
      setConfirmResetId(null);
      setMsg({
        type: 'ok',
        text: t(
          `Match #${m.matchNumber} রিসেট করা হয়েছে — এখন নতুন করে শুরু করতে পারবেন।`,
          `Match #${m.matchNumber} reset — ready to restart.`
        ),
      });
      await onReload();
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t('রিসেট করতে ব্যর্থ।', 'Reset failed.'),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-6 space-y-6">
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

      {/* Auto Fixture & Knockout Generator */}
      <section className="broadcast-surface rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-amber-400" />
            <div>
              <h2 className="text-base font-bold text-slate-100">
                {t('অটো Fixture ও Knockout জেনারেটর', 'Auto Fixture & Knockout Generator')}
              </h2>
              <p className="text-xs text-slate-400">
                {t(
                  'গ্রুপ অনুযায়ী Round-Robin সূচি অথবা পয়েন্ট টেবিল থেকে Knockout তৈরি করুন',
                  'Generate Round-Robin group schedules or Knockout matches from standings'
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={doubleRoundRobin}
                onChange={(e) => setDoubleRoundRobin(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 bg-[#070F1E]"
              />
              <span>Double Round-Robin</span>
            </label>
            <button
              type="button"
              disabled={busy || teams.length < 2}
              onClick={() => void handleAutoGroup()}
              className="min-h-[40px] rounded-xl bg-teal-600 px-4 text-xs font-semibold text-white hover:bg-teal-500 disabled:opacity-40"
            >
              {t('Group সূচি তৈরি করুন', 'Generate Group Fixtures')}
            </button>
            <button
              type="button"
              disabled={busy || standings.length < 2}
              onClick={() => void handleAutoKnockout('semis')}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
            >
              <Trophy className="h-3.5 w-3.5" />
              <span>{t('Semi / Final তৈরি', 'Generate Semi / Final')}</span>
            </button>
            <button
              type="button"
              disabled={busy || standings.length < 4}
              onClick={() => void handleAutoKnockout('playoffs')}
              className="min-h-[40px] rounded-xl border border-slate-700 bg-slate-800 px-3.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              Qualifier &amp; Eliminator
            </button>
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Manual Create / Edit */}
        <form
          onSubmit={(e) => void handleSaveManual(e)}
          className="broadcast-surface rounded-2xl p-5 lg:col-span-5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calendar className="h-5 w-5 text-teal-400" />
              <h3 className="text-lg font-bold text-slate-100">
                {editingMatch
                  ? t(`Match #${editingMatch.matchNumber} সম্পাদনা`, `Edit Match #${editingMatch.matchNumber}`)
                  : t('ম্যানুয়াল ম্যাচ যোগ', 'Add Manual Match')}
              </h3>
            </div>
            {editingMatch && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-medium text-teal-300"
              >
                {t('+ নতুন ম্যাচ', '+ New Match')}
              </button>
            )}
          </div>

          <div className="mt-4 space-y-3.5">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300">Match #</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={matchNumber}
                  onChange={(e) => setMatchNumber(Number(e.target.value))}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 font-mono-num text-sm text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">Stage</label>
                <select
                  value={stage}
                  onChange={(e) => setStage(e.target.value as MatchStage)}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                >
                  {(Object.keys(MATCH_STAGE_BN) as MatchStage[]).map((st) => (
                    <option key={st} value={st}>
                      {MATCH_STAGE_BN[st]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">Overs</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  required
                  value={oversLimit}
                  onChange={(e) => setOversLimit(Number(e.target.value))}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 font-mono-num text-sm text-slate-100"
                />
              </div>
            </div>

            {stage === 'group' && (
              <div>
                <label className="block text-xs font-medium text-slate-300">Group</label>
                <select
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                >
                  {season.groups.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300">Team A</label>
                <select
                  value={teamAId}
                  onChange={(e) => setTeamAId(e.target.value)}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                >
                  {teams.map((tm) => (
                    <option key={tm.id} value={tm.id}>
                      {tm.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">Team B</label>
                <select
                  value={teamBId}
                  onChange={(e) => setTeamBId(e.target.value)}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                >
                  {teams.map((tm) => (
                    <option key={tm.id} value={tm.id}>
                      {tm.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  {t('সময় / তারিখ', 'Date / Time')}
                </label>
                <input
                  type="text"
                  maxLength={64}
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  placeholder={t('যেমন: 20 Dec, 3:00 PM', 'e.g. 20 Dec, 3:00 PM')}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  {t('ভেন্যু (Venue)', 'Venue')}
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={venue}
                  onChange={(e) => setVenue(e.target.value)}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy || teams.length < 2}
              className="inline-flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 text-sm font-semibold text-white hover:bg-teal-500 disabled:opacity-40"
            >
              <Plus className="h-4 w-4" />
              <span>
                {editingMatch
                  ? t('আপডেট করুন', 'Update Match')
                  : t('ম্যাচ যুক্ত করুন', 'Add Match')}
              </span>
            </button>
          </div>
        </form>

        {/* Match List */}
        <div className="broadcast-surface rounded-2xl p-5 lg:col-span-7">
          <h3 className="text-lg font-bold text-slate-100">
            {t('ম্যাচ তালিকা', 'Match List')} ({matches.length})
          </h3>
          <div className="mt-4 max-h-[600px] space-y-2.5 overflow-y-auto pr-1">
            {matches.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-[#070F1E]/60 p-8 text-center text-sm text-slate-400">
                {t(
                  'এখনো কোনো ম্যাচ তৈরি হয়নি। অটো জেনারেটর বা ম্যানুয়াল ফর্ম ব্যবহার করুন।',
                  'No matches yet. Use the auto generator or manual form.'
                )}
              </div>
            ) : (
              matches.map((m) => {
                const tA = teams.find((tm) => tm.id === m.teamAId);
                const tB = teams.find((tm) => tm.id === m.teamBId);
                const tossWin = teams.find((tm) => tm.id === m.tossWinnerTeamId);
                return (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#070F1E]/75 p-4"
                  >
                    <div className="min-w-0">
                      <div className="text-xs text-slate-400">
                        Match #{m.matchNumber} · {MATCH_STAGE_BN[m.stage]}
                        {m.groupName ? ` (${m.groupName})` : ''} · {m.oversLimit} Overs ·{' '}
                        <span className="text-teal-300">{m.status}</span>
                      </div>
                      <div className="mt-1 font-bold text-slate-100">
                        {tA?.shortName || m.teamAId} vs {tB?.shortName || m.teamBId}
                      </div>
                      {(m.scheduledAt || m.resultText) && (
                        <div className="mt-0.5 text-xs text-amber-300">
                          {m.resultText || `${m.scheduledAt || ''} ${m.venue ? `· ${m.venue}` : ''}`}
                        </div>
                      )}
                      {tossWin && m.tossDecision && (
                        <div className="mt-0.5 flex items-center gap-1 text-[11px] text-teal-300">
                          <Coins className="h-3 w-3 text-amber-400" />
                          <span>
                            {t('টস', 'Toss')}: {tossWin.shortName} (
                            {m.tossDecision === 'bat' ? 'Bat' : 'Bowl'})
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {m.status !== 'completed' && (
                        <button
                          type="button"
                          onClick={() => openQuickToss(m)}
                          className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-amber-400/50 bg-amber-500/15 px-2.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                        >
                          <Coins className="h-3.5 w-3.5" />
                          <span>{m.tossWinnerTeamId ? t('টস এডিট', 'Edit Toss') : t('টস', 'Toss')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenScorer(m.id)}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-teal-600 px-3 text-xs font-semibold text-white hover:bg-teal-500"
                      >
                        <Radio className="h-3.5 w-3.5" />
                        <span>{t('স্কোরিং', 'Scoring')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handlePinLive(m.id)}
                        className="min-h-[38px] rounded-xl border border-amber-500/40 px-2.5 text-xs font-medium text-amber-200 hover:bg-amber-950/40"
                      >
                        {t('হোম পিন', 'Pin Live')}
                      </button>
                      <button
                        type="button"
                        onClick={() => startEdit(m)}
                        className="inline-flex min-h-[38px] items-center justify-center rounded-xl border border-slate-700 px-2.5 text-slate-200 hover:bg-slate-800"
                        aria-label={t('সম্পাদনা', 'Edit')}
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>
                      {m.status !== 'scheduled' && (
                        confirmResetId === m.id ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleResetMatch(m)}
                            className="min-h-[38px] rounded-xl bg-amber-500 px-2.5 text-xs font-bold text-slate-950"
                          >
                            {t('রিসেট নিশ্চিত', 'Confirm Reset')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmResetId(m.id)}
                            title={t(
                              'ভুল হলে ম্যাচ রিসেট করে নতুনভাবে শুরু করুন',
                              'Reset match and start fresh'
                            )}
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-amber-500/30 px-2.5 text-xs text-amber-300 hover:bg-amber-950/40"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>{t('রিসেট', 'Reset')}</span>
                          </button>
                        )
                      )}
                      {confirmDeleteId === m.id ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDelete(m)}
                          className="min-h-[38px] rounded-xl bg-rose-600 px-2.5 text-xs font-semibold text-white"
                        >
                          {t('নিশ্চিত', 'Confirm')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(m.id)}
                          className="inline-flex min-h-[38px] items-center justify-center rounded-xl border border-rose-500/30 px-2.5 text-rose-300 hover:bg-rose-950/50"
                          aria-label={t('মুছুন', 'Delete')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Quick Toss Modal */}
      {tossModalMatch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="broadcast-surface w-full max-w-md rounded-2xl p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Coins className="h-5 w-5 text-amber-400" />
                <h3 className="text-base font-bold text-white">
                  {t(
                    `Match #${tossModalMatch.matchNumber} · টস নির্ধারণ`,
                    `Match #${tossModalMatch.matchNumber} · Set Toss`
                  )}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTossModalMatch(null)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-amber-300">
                {t('টস জয়ী দল (Toss Winner)', 'Toss Winner')}
              </label>
              <div className="mt-2 grid grid-cols-2 gap-2.5">
                {[tossModalMatch.teamAId, tossModalMatch.teamBId].map((tid) => {
                  const tm = teams.find((x) => x.id === tid);
                  const active = quickTossWinnerId === tid;
                  return (
                    <button
                      key={tid}
                      type="button"
                      onClick={() => setQuickTossWinnerId(tid)}
                      className={`min-h-[46px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                        active
                          ? 'border-amber-400 bg-amber-500/20 text-white'
                          : 'border-slate-700 bg-[#070F1E] text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {tm?.name || tid}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-teal-300">
                {t('অধিনায়কের সিদ্ধান্ত (Captain Choice)', 'Captain Decision')}
              </label>
              <div className="mt-2 grid grid-cols-2 gap-2.5">
                {(
                  [
                    { val: 'bat', label: t('প্রথমে ব্যাটিং (Bat)', 'Bat First') },
                    { val: 'bowl', label: t('প্রথমে বোলিং (Bowl)', 'Bowl First') },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.val}
                    type="button"
                    onClick={() => setQuickTossDecision(opt.val)}
                    className={`min-h-[46px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                      quickTossDecision === opt.val
                        ? 'border-teal-400 bg-teal-500/20 text-white'
                        : 'border-slate-700 bg-[#070F1E] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setTossModalMatch(null)}
                className="min-h-[44px] flex-1 rounded-xl border border-slate-700 bg-slate-800 text-xs font-semibold text-slate-200"
              >
                {t('বাতিল', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveQuickToss()}
                className="min-h-[44px] flex-1 rounded-xl bg-amber-500 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
              >
                {t('টস সেভ ও লাইভ করুন', 'Save & Broadcast Toss')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

