import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Archive,
  ArrowLeft,
  Check,
  Lock,
  Plus,
  PlusCircle,
  RefreshCw,
  Settings,
  Shield,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { archiveSeasonToFirestore } from '../services/matchService';
import {
  fetchActivityLogs,
  fetchSeasonStaffRoles,
  fetchStaffRoles,
  removeSeasonStaffRole,
  removeStaffRole,
  saveSeasonConfig,
  upsertSeasonStaffRole,
  upsertStaffRole,
} from '../services/staffService';
import {
  ActivityLogEntry,
  DEFAULT_CATEGORIES,
  EffectiveRole,
  MatchRecord,
  PlayerAggregateStats,
  PlayerCategoryConfig,
  PlayerRecord,
  PointsStandingRow,
  ROLE_LABELS_BN,
  SeasonConfig,
  SeasonStatus,
  StaffRoleRecord,
  StaffRoleType,
  SUPER_ADMIN_EMAIL,
  TeamRecord,
} from '../types/npl';
import { AuctionStage } from './AuctionStage';
import { FirestoreAvatar } from './FirestoreAvatar';
import { LiveScorerConsole } from './LiveScorerConsole';
import { PhotoCropModal } from './PhotoCropModal';
import { SkeletonCard } from './SkeletonCard';
import { FixturesManager } from './admin/FixturesManager';
import { PlayersManager } from './admin/PlayersManager';
import { TeamsManager } from './admin/TeamsManager';

interface StaffPanelProps {
  activeSeason: SeasonConfig | null;
  seasons: SeasonConfig[];
  teams: TeamRecord[];
  players: PlayerRecord[];
  matches: MatchRecord[];
  standings: PointsStandingRow[];
  playerStats: PlayerAggregateStats[];
  initialCreateTournament?: boolean;
  onClearCreateIntent?: () => void;
  onSelectSeasonId?: (seasonId: string) => void;
  onRefreshPublicData: () => Promise<void>;
  onBackToVisitor: () => void;
}

type AdminSection =
  | 'roles'
  | 'season'
  | 'teams'
  | 'players'
  | 'auction'
  | 'fixtures'
  | 'scorer'
  | 'archive'
  | 'logs';

export const StaffPanel: React.FC<StaffPanelProps> = ({
  activeSeason,
  seasons,
  teams,
  players,
  matches,
  standings,
  playerStats,
  initialCreateTournament,
  onClearCreateIntent,
  onSelectSeasonId,
  onRefreshPublicData,
  onBackToVisitor,
}) => {
  const { user, role: globalRole, effectiveDisplayName, resolveSeasonRole } = useAuth();
  const { t } = useLanguage();

  const [seasonRole, setSeasonRole] = useState<EffectiveRole>(globalRole);
  useEffect(() => {
    let cancelled = false;
    void resolveSeasonRole(activeSeason).then((res) => {
      if (!cancelled) setSeasonRole(res.role);
    });
    return () => {
      cancelled = true;
    };
  }, [activeSeason, resolveSeasonRole]);

  const effectiveRole: EffectiveRole =
    globalRole === 'super_admin' || globalRole === 'admin'
      ? globalRole
      : seasonRole !== 'visitor'
        ? seasonRole
        : initialCreateTournament && user?.emailVerified
          ? 'admin'
          : globalRole;

  const isGlobalAdmin = globalRole === 'super_admin' || globalRole === 'admin';
  const isAdminLevel = effectiveRole === 'super_admin' || effectiveRole === 'admin';

  const [section, setSection] = useState<AdminSection>(
    initialCreateTournament ? 'season' : 'teams'
  );
  const [scorerMatchId, setScorerMatchId] = useState<string | undefined>(undefined);
  const [staffList, setStaffList] = useState<StaffRoleRecord[]>([]);
  const [seasonStaffList, setSeasonStaffList] = useState<StaffRoleRecord[]>([]);
  const [logs, setLogs] = useState<ActivityLogEntry[]>([]);
  const [loadingAdminData, setLoadingAdminData] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Role Form
  const [targetEmail, setTargetEmail] = useState('');
  const [targetName, setTargetName] = useState('');
  const [targetRole, setTargetRole] = useState<Exclude<StaffRoleType, 'super_admin'>>('moderator');
  const [targetTeamId, setTargetTeamId] = useState('');
  const [confirmRemoveEmail, setConfirmRemoveEmail] = useState<string | null>(null);
  const [savingRole, setSavingRole] = useState(false);

  // Season / Tournament Form
  const [isCreatingNew, setIsCreatingNew] = useState(Boolean(initialCreateTournament));
  const [seasonId, setSeasonId] = useState(`sg_${Date.now().toString(36)}`);
  const [seasonName, setSeasonName] = useState('');
  const [seasonLocation, setSeasonLocation] = useState('');
  const [seasonYear, setSeasonYear] = useState(new Date().getFullYear());
  const [seasonStatus, setSeasonStatus] = useState<SeasonStatus>('upcoming');
  const [oversPerInnings, setOversPerInnings] = useState(10);
  const [winPoints, setWinPoints] = useState(3);
  const [drawPoints, setDrawPoints] = useState(1);
  const [useCategories, setUseCategories] = useState(true);
  const [teamBudget, setTeamBudget] = useState(50000);
  const [minSquadSize, setMinSquadSize] = useState(7);
  const [maxSquadSize, setMaxSquadSize] = useState(15);
  const [categories, setCategories] = useState<PlayerCategoryConfig[]>(DEFAULT_CATEGORIES);
  const [groupsText, setGroupsText] = useState('Group A, Group B');
  const [setAsActive, setSetAsActive] = useState(true);
  const [savingSeason, setSavingSeason] = useState(false);

  // Tournament Logo Upload + Crop
  const [rawLogoSrc, setRawLogoSrc] = useState('');
  const [logoCropOpen, setLogoCropOpen] = useState(false);
  const [croppedLogo, setCroppedLogo] = useState<{
    dataUrl: string;
    mimeType: 'image/jpeg';
    byteSize: number;
  } | null>(null);

  // Archive Form
  const [champId, setChampId] = useState('');
  const [runnerId, setRunnerId] = useState('');
  const [archiving, setArchiving] = useState(false);

  const initBlankTournamentForm = useCallback(() => {
    setIsCreatingNew(true);
    setSeasonId(`sg_${Date.now().toString(36)}`);
    setSeasonName('');
    setSeasonLocation('');
    setSeasonYear(new Date().getFullYear());
    setSeasonStatus('upcoming');
    setOversPerInnings(10);
    setWinPoints(3);
    setDrawPoints(1);
    setUseCategories(true);
    setTeamBudget(50000);
    setMinSquadSize(7);
    setMaxSquadSize(15);
    setCategories(DEFAULT_CATEGORIES);
    setGroupsText('Group A, Group B');
    setCroppedLogo(null);
    setSetAsActive(true);
  }, []);

  const populateTournamentForm = useCallback((s: SeasonConfig) => {
    setIsCreatingNew(false);
    setSeasonId(s.id);
    setSeasonName(s.name);
    setSeasonLocation(s.location || '');
    setSeasonYear(s.year);
    setSeasonStatus(s.status);
    setOversPerInnings(s.oversPerInnings);
    setWinPoints(s.winPoints ?? 3);
    setDrawPoints(s.drawPoints ?? 1);
    setUseCategories(s.useCategories !== false);
    setTeamBudget(s.teamBudget);
    setMinSquadSize(s.minSquadSize);
    setMaxSquadSize(s.maxSquadSize);
    setCategories(s.categories.length ? s.categories : DEFAULT_CATEGORIES);
    setGroupsText(s.groups.join(', '));
    setCroppedLogo(null);
  }, []);

  useEffect(() => {
    if (initialCreateTournament) {
      initBlankTournamentForm();
      setSection('season');
      return;
    }
    if (activeSeason) {
      populateTournamentForm(activeSeason);
    } else {
      initBlankTournamentForm();
      setSection('season');
    }
  }, [activeSeason, initialCreateTournament, initBlankTournamentForm, populateTournamentForm]);

  const loadAdminResources = useCallback(async () => {
    if (!isAdminLevel || !user?.email) return;
    setLoadingAdminData(true);
    try {
      const [globalRoles, seasonRoles, logsData] = await Promise.all([
        isGlobalAdmin ? fetchStaffRoles() : Promise.resolve([]),
        activeSeason ? fetchSeasonStaffRoles(activeSeason.id) : Promise.resolve([]),
        fetchActivityLogs(isGlobalAdmin ? undefined : user.email),
      ]);
      setStaffList(globalRoles);
      setSeasonStaffList(seasonRoles);
      setLogs(logsData);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : t('অ্যাডমিন ডেটা লোড করতে ব্যর্থ।', 'Failed to load admin data.'),
      });
    } finally {
      setLoadingAdminData(false);
    }
  }, [isAdminLevel, isGlobalAdmin, activeSeason, user?.email, t]);

  useEffect(() => {
    void loadAdminResources();
  }, [loadAdminResources]);

  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawLogoSrc(reader.result);
        setLogoCropOpen(true);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.email || !isAdminLevel) return;
    setFeedback(null);
    setSavingRole(true);
    try {
      if (activeSeason) {
        await upsertSeasonStaffRole({
          seasonId: activeSeason.id,
          targetEmail,
          displayName: targetName,
          role: targetRole,
          teamId: targetRole === 'team_manager' ? targetTeamId : undefined,
          actorEmail: user.email,
          actorName: effectiveDisplayName || 'Admin',
          actorRole: effectiveRole as StaffRoleType,
        });
      }
      if (isGlobalAdmin) {
        await upsertStaffRole({
          targetEmail,
          displayName: targetName,
          role: targetRole,
          teamId: targetRole === 'team_manager' ? targetTeamId : undefined,
          actorEmail: user.email,
          actorName: effectiveDisplayName || 'Admin',
          actorRole: effectiveRole as StaffRoleType,
        });
      }
      setTargetEmail('');
      setTargetName('');
      setTargetTeamId('');
      setFeedback({
        type: 'ok',
        text:
          targetRole === 'team_manager' && targetTeamId
            ? t(
                'স্টাফ রোল সেভ হয়েছে এবং টিমের ম্যানেজার নাম স্বয়ংক্রিয়ভাবে আপডেট হয়েছে।',
                'Role saved & team manager name auto-updated!'
              )
            : t('স্টাফ রোল সফলভাবে সংরক্ষিত হয়েছে।', 'Staff role saved successfully.'),
      });
      await Promise.all([loadAdminResources(), onRefreshPublicData()]);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : t('রোল সেভ করতে সমস্যা হয়েছে।', 'Failed to save role.'),
      });
    } finally {
      setSavingRole(false);
    }
  };

  const handleDeleteSeasonRole = async (emailToRemove: string) => {
    if (!user?.email || !activeSeason || !isAdminLevel) return;
    setFeedback(null);
    try {
      await removeSeasonStaffRole({
        seasonId: activeSeason.id,
        targetEmail: emailToRemove,
        actorEmail: user.email,
        actorName: effectiveDisplayName || 'Admin',
        actorRole: effectiveRole as StaffRoleType,
      });
      setConfirmRemoveEmail(null);
      setFeedback({
        type: 'ok',
        text: t(`${emailToRemove} এর টুর্নামেন্ট অ্যাক্সেস বাতিল হয়েছে।`, `Tournament access revoked for ${emailToRemove}.`),
      });
      await loadAdminResources();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : t('রোল বাতিল করতে সমস্যা হয়েছে।', 'Failed to revoke role.'),
      });
    }
  };

  const handleDeleteGlobalRole = async (emailToRemove: string) => {
    if (!user?.email || !isGlobalAdmin) return;
    setFeedback(null);
    try {
      await removeStaffRole({
        targetEmail: emailToRemove,
        actorEmail: user.email,
        actorName: effectiveDisplayName || 'Admin',
        actorRole: effectiveRole as StaffRoleType,
      });
      setConfirmRemoveEmail(null);
      setFeedback({
        type: 'ok',
        text: t(`${emailToRemove} এর গ্লোবাল অ্যাক্সেস বাতিল হয়েছে।`, `Global access revoked for ${emailToRemove}.`),
      });
      await loadAdminResources();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : t('রোল বাতিল করতে সমস্যা হয়েছে।', 'Failed to revoke role.'),
      });
    }
  };

  const handleSaveSeason = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.email) return;
    setFeedback(null);
    setSavingSeason(true);
    try {
      const parsedGroups = groupsText
        .split(',')
        .map((g) => g.trim())
        .filter(Boolean);

      const cleanTargetId = seasonId.trim();
      await saveSeasonConfig({
        season: {
          id: cleanTargetId,
          name: seasonName,
          year: Number(seasonYear),
          location: seasonLocation,
          ownerUid: isCreatingNew ? user.uid : activeSeason?.ownerUid || user.uid,
          status: seasonStatus,
          oversPerInnings: Number(oversPerInnings),
          winPoints: Number(winPoints),
          drawPoints: Number(drawPoints),
          useCategories,
          teamBudget: Number(teamBudget),
          minSquadSize: Number(minSquadSize),
          maxSquadSize: Number(maxSquadSize),
          categories: useCategories ? categories : [],
          groups: parsedGroups.length ? parsedGroups : ['Group A'],
        },
        logoUpload: croppedLogo
          ? { dataUrl: croppedLogo.dataUrl, mimeType: croppedLogo.mimeType }
          : undefined,
        existingLogoPhotoId: isCreatingNew ? undefined : activeSeason?.logoPhotoId,
        setAsActive,
        actorEmail: user.email,
        actorName: effectiveDisplayName || 'Admin',
        actorRole: (effectiveRole === 'visitor' ? 'admin' : effectiveRole) as StaffRoleType,
      });
      setIsCreatingNew(false);
      onClearCreateIntent?.();
      onSelectSeasonId?.(cleanTargetId);
      setFeedback({
        type: 'ok',
        text: t('টুর্নামেন্ট সেটিংস ও নিয়মাবলি সেভ হয়েছে।', 'Tournament settings & rules saved.'),
      });
      await Promise.all([onRefreshPublicData(), loadAdminResources()]);
      setSection('teams');
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : t('টুর্নামেন্ট সেভ করতে সমস্যা হয়েছে।', 'Failed to save tournament.'),
      });
    } finally {
      setSavingSeason(false);
    }
  };

  const handleArchiveSeason = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSeason || !user?.email) return;
    setArchiving(true);
    setFeedback(null);
    try {
      const topOrange = [...playerStats].sort((a, b) => b.runs - a.runs)[0];
      const topPurple = [...playerStats].sort((a, b) => b.wickets - a.wickets)[0];
      const topMvp = [...playerStats].sort((a, b) => b.mvpPoints - a.mvpPoints)[0];
      await archiveSeasonToFirestore({
        season: activeSeason,
        championTeamId: champId || standings[0]?.teamId,
        runnerUpTeamId: runnerId || standings[1]?.teamId,
        mvpPlayerId: topMvp?.playerId,
        orangeCapPlayerId: topOrange?.playerId,
        purpleCapPlayerId: topPurple?.playerId,
        standingsSnapshot: standings,
        actorEmail: user.email,
        actorName: effectiveDisplayName || 'Admin',
        actorRole: effectiveRole as StaffRoleType,
      });
      setFeedback({
        type: 'ok',
        text: t(`${activeSeason.name} আর্কাইভ হয়েছে।`, `${activeSeason.name} archived successfully.`),
      });
      await Promise.all([onRefreshPublicData(), loadAdminResources()]);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : t('আর্কাইভ ব্যর্থ।', 'Archive failed.'),
      });
    } finally {
      setArchiving(false);
    }
  };

  const handleAddCategory = () => {
    if (categories.length >= 10) return;
    setCategories([
      ...categories,
      {
        id: `cat_${Date.now().toString().slice(-4)}`,
        name: `Category ${categories.length + 1}`,
        basePrice: 1000,
        minIncrement: 100,
      },
    ]);
  };

  const handleCategoryChange = (
    idx: number,
    field: keyof PlayerCategoryConfig,
    value: string | number
  ) => {
    setCategories((prev) =>
      prev.map((cat, i) => (i === idx ? { ...cat, [field]: value } : cat))
    );
  };

  const handleRemoveCategory = (idx: number) => {
    if (categories.length <= 1) return;
    setCategories((prev) => prev.filter((_, i) => i !== idx));
  };

  if (effectiveRole === 'moderator') {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 pb-24 pt-6 md:px-6">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div>
            <button
              type="button"
              onClick={onBackToVisitor}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-300"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{t('টুর্নামেন্ট ভিউতে ফিরুন', 'Back to Tournament View')}</span>
            </button>
            <h1 className="mt-1 text-xl font-bold text-white">
              {t('Scorer · লাইভ ম্যাচ স্কোরার', 'Scorer · Live Match Scorer')}
            </h1>
            <p className="text-xs text-slate-400">
              {effectiveDisplayName} · {activeSeason?.name}
            </p>
          </div>
        </div>
        {activeSeason ? (
          <LiveScorerConsole
            season={activeSeason}
            teams={teams}
            players={players}
            matches={matches}
            onReload={onRefreshPublicData}
          />
        ) : (
          <p className="mt-6 text-sm text-slate-400">
            {t('কোনো টুর্নামেন্ট নির্বাচিত নেই।', 'No active tournament selected.')}
          </p>
        )}
      </div>
    );
  }

  if (effectiveRole === 'team_manager') {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 pb-24 pt-6 md:px-6">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div>
            <button
              type="button"
              onClick={onBackToVisitor}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-300"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{t('টুর্নামেন্ট ভিউতে ফিরুন', 'Back to Tournament View')}</span>
            </button>
            <h1 className="mt-1 text-xl font-bold text-white">
              {t('Team Manager নিলাম বিডিং প্যানেল', 'Team Manager Auction Bidding Panel')}
            </h1>
          </div>
        </div>
        <div className="mt-6">
          {activeSeason ? (
            <AuctionStage
              season={activeSeason}
              teams={teams}
              players={players}
              onReload={onRefreshPublicData}
            />
          ) : (
            <p className="text-sm text-slate-400">
              {t('কোনো টুর্নামেন্ট নির্বাচিত নেই।', 'No active tournament selected.')}
            </p>
          )}
        </div>
      </div>
    );
  }

  const ADMIN_TABS: { id: AdminSection; label: string }[] = [
    { id: 'teams', label: t('দলসমূহ', 'Teams') },
    { id: 'players', label: t('খেলোয়াড়', 'Players') },
    { id: 'auction', label: t('নিলাম', 'Auction') },
    { id: 'fixtures', label: t('ম্যাচ সূচি', 'Fixtures') },
    { id: 'scorer', label: t('স্কোরার', 'Scorer') },
    { id: 'season', label: t('টুর্নামেন্ট সেটিংস', 'Tournament') },
    { id: 'roles', label: t('অ্যাডমিন ও স্কোরার', 'Staff & Scorers') },
    { id: 'archive', label: t('আর্কাইভ', 'Archive') },
    { id: 'logs', label: t('লগ', 'Logs') },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-24 pt-6 md:px-6 md:pb-12">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onBackToVisitor}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-300 hover:text-teal-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{t('ভিজিটর ভিউতে ফিরুন', 'Back to Tournament View')}</span>
          </button>
          <h1 className="mt-1 truncate text-xl font-bold text-slate-100 sm:text-2xl">
            {t('ScoreGhor কন্ট্রোল সেন্টার', 'ScoreGhor Control Center')}
          </h1>
          <p className="truncate text-xs text-slate-400">
            {effectiveDisplayName || user?.email} · {ROLE_LABELS_BN[effectiveRole]}
            {activeSeason ? ` · ${activeSeason.name}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-800 bg-[#0D1B2E] p-1">
          {ADMIN_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                section === tab.id ? 'bg-teal-600 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`mt-4 rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'ok'
              ? 'border-teal-500/40 bg-teal-950/50 text-teal-200'
              : 'border-rose-500/40 bg-rose-950/50 text-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {!activeSeason && section !== 'season' && (
        <div className="mt-6 rounded-2xl border border-amber-500/30 bg-amber-950/20 p-6 text-center text-sm text-amber-200">
          {t(
            'প্রথমে "টুর্নামেন্ট সেটিংস" থেকে একটি টুর্নামেন্ট তৈরি বা নির্বাচন করুন।',
            'Please create or select a tournament from the Tournament tab first.'
          )}
        </div>
      )}

      {section === 'teams' && activeSeason && (
        <TeamsManager
          season={activeSeason}
          teams={teams}
          players={players}
          onReload={onRefreshPublicData}
        />
      )}

      {section === 'players' && activeSeason && (
        <PlayersManager
          season={activeSeason}
          teams={teams}
          players={players}
          onReload={onRefreshPublicData}
        />
      )}

      {section === 'auction' && activeSeason && (
        <div className="mt-6">
          <AuctionStage
            season={activeSeason}
            teams={teams}
            players={players}
            onReload={onRefreshPublicData}
          />
        </div>
      )}

      {section === 'fixtures' && activeSeason && (
        <FixturesManager
          season={activeSeason}
          teams={teams}
          matches={matches}
          standings={standings}
          onReload={onRefreshPublicData}
          onOpenScorer={(matchId) => {
            setScorerMatchId(matchId);
            setSection('scorer');
          }}
        />
      )}

      {section === 'scorer' && activeSeason && (
        <LiveScorerConsole
          season={activeSeason}
          teams={teams}
          players={players}
          matches={matches}
          initialMatchId={scorerMatchId}
          onReload={onRefreshPublicData}
        />
      )}

      {/* ROLE MANAGEMENT: TOURNAMENT STAFF + GLOBAL STAFF */}
      {section === 'roles' && (
        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={(e) => void handleSaveRole(e)}
            className="broadcast-surface rounded-2xl p-5 lg:col-span-5"
          >
            <div className="flex items-center gap-2.5">
              <UserPlus className="h-5 w-5 text-teal-400" />
              <h2 className="text-lg font-bold text-slate-100">
                {t('অ্যাডমিন / স্কোরার / ম্যানেজার যুক্ত করুন', 'Add Admin / Scorer / Manager')}
              </h2>
            </div>

            <div className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-300" htmlFor="staff-email">
                  {t('Google ইমেইল', 'Google Email')}
                </label>
                <input
                  id="staff-email"
                  type="email"
                  required
                  value={targetEmail}
                  onChange={(e) => setTargetEmail(e.target.value)}
                  placeholder="name@gmail.com"
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3.5 text-sm text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300" htmlFor="staff-name">
                  {t('নাম', 'Display Name')}
                </label>
                <input
                  id="staff-name"
                  type="text"
                  required
                  maxLength={80}
                  value={targetName}
                  onChange={(e) => setTargetName(e.target.value)}
                  placeholder={t('পূর্ণ নাম', 'Full name')}
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3.5 text-sm text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300" htmlFor="staff-role">
                  {t('ভূমিকা (Role)', 'Role')}
                </label>
                <select
                  id="staff-role"
                  value={targetRole}
                  onChange={(e) => setTargetRole(e.target.value as Exclude<StaffRoleType, 'super_admin'>)}
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3.5 text-sm text-slate-100"
                >
                  <option value="admin">{t('Admin (সম্পূর্ণ ব্যবস্থাপনা)', 'Admin (Full management)')}</option>
                  <option value="moderator">{t('Scorer (ম্যাচ লাইভ স্কোরার)', 'Scorer (Live match scorer)')}</option>
                  <option value="team_manager">{t('Team Manager (নিজ দলের বিডিং)', 'Team Manager (Own team bidding)')}</option>
                </select>
              </div>

              {targetRole === 'team_manager' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300" htmlFor="staff-team-id">
                    {t('দলের নাম / ID', 'Team')}
                  </label>
                  <select
                    id="staff-team-id"
                    value={targetTeamId}
                    onChange={(e) => setTargetTeamId(e.target.value)}
                    className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3.5 text-sm text-slate-100"
                  >
                    <option value="">{t('দল নির্বাচন করুন', 'Select Team')}</option>
                    {teams.map((tm) => (
                      <option key={tm.id} value={tm.id}>
                        {tm.name} ({tm.id})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <button
                type="submit"
                disabled={savingRole}
                className="w-full min-h-[44px] rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-500 disabled:opacity-50"
              >
                {savingRole ? t('সংরক্ষণ হচ্ছে...', 'Saving...') : t('রোল সংরক্ষণ করুন', 'Save Role')}
              </button>
            </div>
          </form>

          <div className="broadcast-surface rounded-2xl p-5 lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Shield className="h-5 w-5 text-amber-400" />
                <h2 className="text-lg font-bold text-slate-100">
                  {activeSeason
                    ? t(`${activeSeason.name} স্টাফ তালিকা`, `${activeSeason.name} Staff List`)
                    : t('অনুমোদিত স্টাফ তালিকা', 'Authorized Staff List')}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => void loadAdminResources()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{t('রিফ্রেশ', 'Refresh')}</span>
              </button>
            </div>

            {loadingAdminData ? (
              <SkeletonCard lines={3} />
            ) : (
              <div className="space-y-3">
                {activeSeason && (
                  <div className="space-y-2">
                    {seasonStaffList.length === 0 ? (
                      <p className="rounded-xl border border-slate-800 bg-[#070F1E]/60 p-4 text-xs text-slate-400">
                        {t(
                          'এই টুর্নামেন্টে এখনো আলাদা কোনো Admin বা Scorer যোগ করা হয়নি।',
                          'No tournament-specific Admins or Scorers added yet.'
                        )}
                      </p>
                    ) : (
                      seasonStaffList.map((staff) => (
                        <div
                          key={`season_${staff.email}`}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#070F1E]/75 p-4"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-100">{staff.displayName}</div>
                            <div className="mt-0.5 text-xs text-slate-400">
                              <span className="font-mono-num">{staff.email}</span> ·{' '}
                              <span className="text-teal-300">{ROLE_LABELS_BN[staff.role]}</span>
                              {staff.teamId && ` · Team: ${staff.teamId}`}
                            </div>
                          </div>

                          {confirmRemoveEmail === `s_${staff.email}` ? (
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => void handleDeleteSeasonRole(staff.email)}
                                className="min-h-[38px] rounded-xl bg-rose-600 px-3 text-xs font-semibold text-white"
                              >
                                {t('নিশ্চিত বাতিল', 'Confirm')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRemoveEmail(null)}
                                className="min-h-[38px] rounded-xl border border-slate-700 px-3 text-xs text-slate-300"
                              >
                                {t('না', 'No')}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveEmail(`s_${staff.email}`)}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-rose-500/30 px-3 text-xs text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>{t('অপসারণ', 'Remove')}</span>
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}

                {isGlobalAdmin && (
                  <div className="space-y-2 border-t border-slate-800 pt-3">
                    <div className="text-xs font-bold text-amber-300">
                      {t('গ্লোবাল স্টাফ (সব টুর্নামেন্ট)', 'Global Staff (All Tournaments)')}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-950/20 p-4">
                      <div>
                        <div className="flex items-center gap-2 text-sm font-bold text-amber-300">
                          <Lock className="h-4 w-4" />
                          <span>{t('Super Admin (অপরিবর্তনীয়)', 'Super Admin (Locked)')}</span>
                        </div>
                        <div className="font-mono-num mt-0.5 text-xs text-slate-300">
                          {SUPER_ADMIN_EMAIL}
                        </div>
                      </div>
                      <span className="text-xs font-medium text-amber-200/80">
                        {t('সুরক্ষিত', 'Protected')}
                      </span>
                    </div>

                    {staffList
                      .filter((s) => s.email !== SUPER_ADMIN_EMAIL)
                      .map((staff) => (
                        <div
                          key={staff.email}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#070F1E]/75 p-4"
                        >
                          <div>
                            <div className="font-semibold text-slate-100">{staff.displayName}</div>
                            <div className="mt-0.5 text-xs text-slate-400">
                              <span className="font-mono-num">{staff.email}</span> ·{' '}
                              <span className="text-teal-300">{ROLE_LABELS_BN[staff.role]}</span>
                              {staff.teamId && ` · Team: ${staff.teamId}`}
                            </div>
                          </div>

                          {confirmRemoveEmail === staff.email ? (
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => void handleDeleteGlobalRole(staff.email)}
                                className="min-h-[38px] rounded-xl bg-rose-600 px-3 text-xs font-semibold text-white"
                              >
                                {t('নিশ্চিত', 'Confirm')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRemoveEmail(null)}
                                className="min-h-[38px] rounded-xl border border-slate-700 px-3 text-xs text-slate-300"
                              >
                                {t('না', 'No')}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveEmail(staff.email)}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-rose-500/30 px-3 text-xs text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>{t('অপসারণ', 'Remove')}</span>
                            </button>
                          )}
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TOURNAMENT CREATE / EDIT */}
      {section === 'season' && (
        <form
          onSubmit={(e) => void handleSaveSeason(e)}
          className="broadcast-surface mt-6 rounded-2xl p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
            <div className="flex items-center gap-2.5">
              <Settings className="h-5 w-5 text-teal-400" />
              <h2 className="text-lg font-bold text-slate-100">
                {isCreatingNew
                  ? t('নতুন টুর্নামেন্ট তৈরি করুন', 'Create New Tournament')
                  : t('টুর্নামেন্টের তথ্য ও নিয়মাবলি', 'Tournament Details & Rules')}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {seasons.length > 0 && !isCreatingNew && (
                <select
                  value={seasonId}
                  onChange={(e) => {
                    const found = seasons.find((s) => s.id === e.target.value);
                    if (found) {
                      populateTournamentForm(found);
                      onSelectSeasonId?.(found.id);
                    }
                  }}
                  className="min-h-[40px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-xs text-slate-200"
                >
                  {seasons.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.year})
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={initBlankTournamentForm}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-teal-500/40 bg-teal-500/15 px-3 text-xs font-semibold text-teal-200"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                <span>{t('+ নতুন টুর্নামেন্ট', '+ New Tournament')}</span>
              </button>
            </div>
          </div>

          {/* Tournament Logo Upload */}
          <div className="mt-5 flex flex-wrap items-center gap-4 rounded-xl border border-slate-800 bg-[#070F1E]/75 p-4">
            {croppedLogo ? (
              <img
                src={croppedLogo.dataUrl}
                alt="Tournament Logo"
                className="h-16 w-16 rounded-2xl border border-teal-400/50 object-cover"
              />
            ) : (
              <FirestoreAvatar
                photoId={isCreatingNew ? undefined : activeSeason?.logoPhotoId}
                alt="Tournament Logo"
                sizeClass="h-16 w-16"
              />
            )}
            <div className="min-w-0 flex-1">
              <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700">
                <Upload className="h-4 w-4 text-teal-400" />
                <span>{t('টুর্নামেন্টের লোগো আপলোড ও ক্রপ', 'Upload & Crop Tournament Logo')}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleLogoFileChange}
                  className="hidden"
                />
              </label>
              <p className="mt-1 text-[11px] text-slate-400">
                {croppedLogo
                  ? t(`প্রস্তুত (${(croppedLogo.byteSize / 1024).toFixed(1)} KB)`, `Ready (${(croppedLogo.byteSize / 1024).toFixed(1)} KB)`)
                  : t('ঐচ্ছিক · ১:১ বর্গাকার লোগো (১০০ KB-এর নিচে)', 'Optional · 1:1 square logo (auto-compressed < 100 KB)')}
              </p>
            </div>
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-slate-300">
                {t('টুর্নামেন্টের নাম*', 'Tournament Name*')}
              </label>
              <input
                type="text"
                required
                value={seasonName}
                onChange={(e) => setSeasonName(e.target.value)}
                placeholder={t('যেমন: ScoreGhor Premier Cup 2026', 'e.g. ScoreGhor Premier Cup')}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">
                {t('লোকেশন / মাঠ', 'Location / Venue')}
              </label>
              <input
                type="text"
                maxLength={80}
                value={seasonLocation}
                onChange={(e) => setSeasonLocation(e.target.value)}
                placeholder={t('যেমন: Dhaka Stadium', 'e.g. Dhaka Central Ground')}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">
                {t('বছর', 'Year')}
              </label>
              <input
                type="number"
                required
                value={seasonYear}
                onChange={(e) => setSeasonYear(Number(e.target.value))}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 font-mono-num text-sm text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">Status</label>
              <select
                value={seasonStatus}
                onChange={(e) => setSeasonStatus(e.target.value as SeasonStatus)}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
              >
                <option value="upcoming">{t('আসন্ন', 'Upcoming')}</option>
                <option value="auction">{t('নিলাম চলমান', 'Auction Live')}</option>
                <option value="live">{t('টুর্নামেন্ট চলমান', 'Tournament Live')}</option>
                <option value="completed">{t('সমাপ্ত', 'Completed')}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">Overs / Innings</label>
              <input
                type="number"
                min={1}
                max={50}
                required
                value={oversPerInnings}
                onChange={(e) => setOversPerInnings(Number(e.target.value))}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 font-mono-num text-sm text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">
                {t('জয়ের পয়েন্ট (Winning Point)', 'Winning Points')}
              </label>
              <input
                type="number"
                min={0}
                max={20}
                required
                value={winPoints}
                onChange={(e) => setWinPoints(Number(e.target.value))}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 font-mono-num text-sm text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">
                {t('ড্র পয়েন্ট (Draw Point)', 'Draw Points')}
              </label>
              <input
                type="number"
                min={0}
                max={20}
                required
                value={drawPoints}
                onChange={(e) => setDrawPoints(Number(e.target.value))}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 font-mono-num text-sm text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">Tournament ID</label>
              <input
                type="text"
                required
                disabled={!isCreatingNew}
                value={seasonId}
                onChange={(e) => setSeasonId(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 font-mono-num text-sm text-slate-100 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">Team Budget</label>
              <input
                type="number"
                min={0}
                required
                value={teamBudget}
                onChange={(e) => setTeamBudget(Number(e.target.value))}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 font-mono-num text-sm text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">Min Squad</label>
              <input
                type="number"
                min={1}
                max={25}
                required
                value={minSquadSize}
                onChange={(e) => setMinSquadSize(Number(e.target.value))}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 font-mono-num text-sm text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">Max Squad</label>
              <input
                type="number"
                min={minSquadSize}
                max={30}
                required
                value={maxSquadSize}
                onChange={(e) => setMaxSquadSize(Number(e.target.value))}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 font-mono-num text-sm text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">
                {t('Groups (কমা দিয়ে)', 'Groups (comma separated)')}
              </label>
              <input
                type="text"
                required
                value={groupsText}
                onChange={(e) => setGroupsText(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
              />
            </div>
          </div>

          {/* Optional Player Categories */}
          <div className="mt-5 border-t border-slate-800 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm font-bold text-slate-100">
                <input
                  type="checkbox"
                  checked={useCategories}
                  onChange={(e) => setUseCategories(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-600 bg-[#070F1E]"
                />
                <span>
                  {t(
                    'Player Categories ব্যবহার করুন (ঐচ্ছিক — Iconic, A, B, C, D, E)',
                    'Enable Player Categories (Optional — Iconic, A, B, C, D, E)'
                  )}
                </span>
              </label>
              {useCategories && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setCategories(DEFAULT_CATEGORIES)}
                    className="min-h-[36px] rounded-xl border border-slate-700 px-3 text-xs text-amber-300 hover:bg-slate-800"
                  >
                    {t('ডিফল্ট (Iconic-E)', 'Preset (Iconic-E)')}
                  </button>
                  <button
                    type="button"
                    onClick={handleAddCategory}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-700 px-3 text-xs text-teal-300"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('যোগ করুন', 'Add Category')}</span>
                  </button>
                </div>
              )}
            </div>

            {useCategories ? (
              <div className="mt-3 space-y-2">
                {categories.map((cat, idx) => (
                  <div key={cat.id} className="grid gap-2 sm:grid-cols-12 sm:items-center">
                    <input
                      type="text"
                      required
                      value={cat.name}
                      onChange={(e) => handleCategoryChange(idx, 'name', e.target.value)}
                      className="sm:col-span-4 min-h-[40px] rounded-lg border border-slate-700 bg-[#070F1E] px-3 text-sm"
                    />
                    <input
                      type="number"
                      min={0}
                      required
                      value={cat.basePrice}
                      onChange={(e) => handleCategoryChange(idx, 'basePrice', Number(e.target.value))}
                      className="sm:col-span-3 min-h-[40px] rounded-lg border border-slate-700 bg-[#070F1E] px-3 font-mono-num text-sm"
                    />
                    <input
                      type="number"
                      min={50}
                      required
                      value={cat.minIncrement}
                      onChange={(e) =>
                        handleCategoryChange(idx, 'minIncrement', Number(e.target.value))
                      }
                      className="sm:col-span-3 min-h-[40px] rounded-lg border border-slate-700 bg-[#070F1E] px-3 font-mono-num text-sm"
                    />
                    <button
                      type="button"
                      disabled={categories.length <= 1}
                      onClick={() => handleRemoveCategory(idx)}
                      className="sm:col-span-2 min-h-[40px] rounded-lg border border-slate-700 text-xs text-rose-300 disabled:opacity-40"
                    >
                      {t('মুছুন', 'Remove')}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-slate-400">
                {t(
                  'ক্যাটাগরি বন্ধ রাখা হয়েছে — সব খেলোয়াড় "General" হিসেবে যুক্ত হবেন।',
                  'Categories disabled — players will be added without category restrictions.'
                )}
              </p>
            )}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-slate-800 pt-4">
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-200">
              <input
                type="checkbox"
                checked={setAsActive}
                onChange={(e) => setSetAsActive(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 bg-[#070F1E]"
              />
              <span>{t('ডিফল্ট অ্যাক্টিভ টুর্নামেন্ট হিসেবে সেট করুন', 'Set as default active tournament')}</span>
            </label>
            <button
              type="submit"
              disabled={savingSeason}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-600 px-6 text-sm font-semibold text-white hover:bg-teal-500"
            >
              <Check className="h-4 w-4" />
              <span>{savingSeason ? t('সেভ হচ্ছে...', 'Saving...') : t('সেভ করুন', 'Save')}</span>
            </button>
          </div>
        </form>
      )}

      {/* SEASON ARCHIVE */}
      {section === 'archive' && activeSeason && (
        <form
          onSubmit={(e) => void handleArchiveSeason(e)}
          className="broadcast-surface mt-6 rounded-2xl p-6 space-y-4 max-w-xl"
        >
          <div className="flex items-center gap-2 text-amber-300">
            <Archive className="h-5 w-5" />
            <h2 className="text-lg font-bold text-white">
              {t('টুর্নামেন্ট আর্কাইভ করুন', 'Archive Tournament')}
            </h2>
          </div>
          <p className="text-xs text-slate-400">
            {t(
              'টুর্নামেন্ট শেষে চ্যাম্পিয়ন ও রানার-আপ নির্ধারণ করে স্থায়ীভাবে Archive-এ সংরক্ষণ করুন।',
              'Select Champion and Runner-Up to permanently archive this completed tournament.'
            )}
          </p>
          <div>
            <label className="block text-xs font-medium text-slate-300">Champion Team</label>
            <select
              value={champId}
              onChange={(e) => setChampId(e.target.value)}
              className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
            >
              <option value="">
                {t('পয়েন্ট টেবিল #1', 'Standings #1')} ({standings[0]?.teamName || '—'})
              </option>
              {teams.map((tm) => (
                <option key={tm.id} value={tm.id}>{tm.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300">Runner-Up Team</label>
            <select
              value={runnerId}
              onChange={(e) => setRunnerId(e.target.value)}
              className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
            >
              <option value="">
                {t('পয়েন্ট টেবিল #2', 'Standings #2')} ({standings[1]?.teamName || '—'})
              </option>
              {teams.map((tm) => (
                <option key={tm.id} value={tm.id}>{tm.name}</option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={archiving}
            className="min-h-[44px] w-full rounded-xl bg-amber-500 text-sm font-bold text-slate-950 hover:bg-amber-400"
          >
            {archiving
              ? t('আর্কাইভ হচ্ছে...', 'Archiving...')
              : t(`${activeSeason.name} আর্কাইভ করুন`, `Archive ${activeSeason.name}`)}
          </button>
        </form>
      )}

      {/* ACTIVITY LOG */}
      {section === 'logs' && (
        <div className="broadcast-surface mt-6 rounded-2xl p-5 sm:p-6">
          <div className="flex items-center justify-between border-b border-slate-800 pb-4">
            <div className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-teal-400" />
              <h2 className="text-lg font-bold text-slate-100">
                {t('কার্যকলাপ লগ (Audit Log)', 'Activity Audit Log')}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void loadAdminResources()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-700 px-3 text-xs text-slate-300"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{t('রিফ্রেশ', 'Refresh')}</span>
            </button>
          </div>
          <div className="mt-4 space-y-2.5">
            {logs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-slate-800 bg-[#070F1E]/75 p-4"
              >
                <div>
                  <div className="text-sm font-medium text-slate-100">{log.summary}</div>
                  <div className="mt-1 text-xs text-slate-400">
                    {log.actorName} · <span className="font-mono-num">{log.actorEmail}</span> ·{' '}
                    <span className="text-teal-300">{log.action}</span>
                  </div>
                </div>
                <div className="font-mono-num text-xs text-slate-400">
                  {log.createdAt && 'toDate' in log.createdAt
                    ? log.createdAt.toDate().toLocaleString('en-US')
                    : t('এইমাত্র', 'Just now')}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <PhotoCropModal
        isOpen={logoCropOpen}
        imageSrc={rawLogoSrc}
        aspect="square"
        title={t('টুর্নামেন্টের লোগো ক্রপ করুন', 'Crop Tournament Logo')}
        onCancel={() => setLogoCropOpen(false)}
        onConfirm={(res) => {
          setCroppedLogo(res);
          setLogoCropOpen(false);
        }}
      />
    </div>
  );
};
