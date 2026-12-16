import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  Crown,
  Edit2,
  Plus,
  Search,
  Shield,
  Trash2,
  Upload,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  deleteTeam,
  directCreateAndSignPlayerToTeam,
  saveTeam,
  setTeamCaptain,
  transferOrReleasePlayer,
  updateTeamPlayerSigningAndInfo,
} from '../../services/teamPlayerService';
import {
  PlayerRecord,
  PlayingRole,
  PLAYING_ROLE_BN,
  SeasonConfig,
  StaffRoleType,
  TeamRecord,
} from '../../types/npl';
import { FirestoreAvatar, TeamCoverBanner } from '../FirestoreAvatar';
import { PhotoCropModal } from '../PhotoCropModal';

interface TeamsManagerProps {
  season: SeasonConfig;
  teams: TeamRecord[];
  players: PlayerRecord[];
  onReload: () => Promise<void>;
}

const BOWLING_STYLES = [
  'None',
  'Right-arm Fast',
  'Right-arm Medium',
  'Right-arm Off Spin',
  'Right-arm Leg Spin',
  'Left-arm Fast',
  'Left-arm Orthodox',
];

export const TeamsManager: React.FC<TeamsManagerProps> = ({
  season,
  teams,
  players,
  onReload,
}) => {
  const { user, role, effectiveDisplayName, staffProfile } = useAuth();
  const { t } = useLanguage();
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const editingTeam = useMemo(
    () => teams.find((tItem) => tItem.id === editingTeamId) || null,
    [teams, editingTeamId]
  );

  // Team metadata form
  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#14B8A6');
  const [secondaryColor, setSecondaryColor] = useState('#D4AF37');
  const [managerName, setManagerName] = useState('');
  const [groupName, setGroupName] = useState(season.groups[0] || 'Group A');
  const [captainPlayerId, setCaptainPlayerId] = useState('');
  const [budgetTotal, setBudgetTotal] = useState(season.teamBudget);

  const [rawImageSrc, setRawImageSrc] = useState('');
  const [cropOpen, setCropOpen] = useState(false);
  const [cropTarget, setCropTarget] = useState<'team' | 'teamCover' | 'newPlayer'>('team');
  const [croppedLogo, setCroppedLogo] = useState<{
    dataUrl: string;
    mimeType: 'image/jpeg';
    byteSize: number;
  } | null>(null);
  const [croppedCover, setCroppedCover] = useState<{
    dataUrl: string;
    mimeType: 'image/jpeg';
    byteSize: number;
  } | null>(null);

  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Direct Squad Builder inside Team Edit
  const [squadTab, setSquadTab] = useState<'roster' | 'create' | 'pool'>('roster');

  // Create & Sign New Player directly into editingTeam
  const [npName, setNpName] = useState('');
  const [npBatch, setNpBatch] = useState('');
  const [npJersey, setNpJersey] = useState('');
  const [npRole, setNpRole] = useState<PlayingRole>('Batsman');
  const [npBatting, setNpBatting] = useState('Right-hand Bat');
  const [npBowling, setNpBowling] = useState('Right-arm Medium');
  const [npCategory, setNpCategory] = useState(season.categories[0]?.name || 'Icon');
  const [npBasePrice, setNpBasePrice] = useState(season.categories[0]?.basePrice || 1000);
  const [npSigningPrice, setNpSigningPrice] = useState(season.categories[0]?.basePrice || 1000);
  const [npAsCaptain, setNpAsCaptain] = useState(false);
  const [npCroppedPhoto, setNpCroppedPhoto] = useState<{
    dataUrl: string;
    mimeType: 'image/jpeg';
    byteSize: number;
  } | null>(null);
  const [npSaving, setNpSaving] = useState(false);

  // Assign from Free Pool
  const [poolSearch, setPoolSearch] = useState('');
  const [poolPrices, setPoolPrices] = useState<Record<string, number>>({});
  const [busyPlayerId, setBusyPlayerId] = useState<string | null>(null);

  // Inline Edit of existing squad member inside Team Edit
  const [editMember, setEditMember] = useState<PlayerRecord | null>(null);
  const [emName, setEmName] = useState('');
  const [emBatch, setEmBatch] = useState('');
  const [emJersey, setEmJersey] = useState('');
  const [emRole, setEmRole] = useState<PlayingRole>('Batsman');
  const [emBatting, setEmBatting] = useState('Right-hand Bat');
  const [emBowling, setEmBowling] = useState('None');
  const [emCategory, setEmCategory] = useState('Icon');
  const [emPrice, setEmPrice] = useState(0);
  const [emCaptain, setEmCaptain] = useState(false);

  // Quick Transfer from squad
  const [transferMember, setTransferMember] = useState<PlayerRecord | null>(null);
  const [transferTargetId, setTransferTargetId] = useState('');
  const [transferPrice, setTransferPrice] = useState(0);

  const resetForm = () => {
    setEditingTeamId(null);
    setShowCreateForm(false);
    setName('');
    setShortName('');
    setPrimaryColor('#14B8A6');
    setSecondaryColor('#D4AF37');
    setManagerName('');
    setGroupName(season.groups[0] || 'Group A');
    setCaptainPlayerId('');
    setBudgetTotal(season.teamBudget);
    setCroppedLogo(null);
    setCroppedCover(null);
    setRawImageSrc('');
    setEditMember(null);
    setTransferMember(null);
  };

  const resetNewPlayerForm = () => {
    setNpName('');
    setNpBatch('');
    setNpJersey('');
    setNpRole('Batsman');
    setNpBatting('Right-hand Bat');
    setNpBowling('Right-arm Medium');
    const firstCat = season.categories[0];
    setNpCategory(firstCat?.name || 'General');
    setNpBasePrice(firstCat?.basePrice ?? 1000);
    setNpSigningPrice(firstCat?.basePrice ?? 1000);
    setNpAsCaptain(false);
    setNpCroppedPhoto(null);
  };

  const startCreateTeam = () => {
    resetForm();
    setShowCreateForm(true);
    setMsg(null);
  };

  const startEdit = (team: TeamRecord, initialSquadTab: 'roster' | 'create' | 'pool' = 'roster') => {
    setShowCreateForm(false);
    setEditingTeamId(team.id);
    setName(team.name);
    setShortName(team.shortName);
    setPrimaryColor(team.primaryColor);
    setSecondaryColor(team.secondaryColor);
    setManagerName(team.managerName || '');
    setGroupName(team.groupName || season.groups[0] || 'Group A');
    setCaptainPlayerId(team.captainPlayerId || '');
    setBudgetTotal(team.budgetTotal);
    setCroppedLogo(null);
    setCroppedCover(null);
    setEditMember(null);
    setTransferMember(null);
    setSquadTab(initialSquadTab);
    setMsg(null);
  };

  const handleFileChange = (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'team' | 'teamCover' | 'newPlayer'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCropTarget(target);
        setRawImageSrc(reader.result);
        setCropOpen(true);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const actorDisplayName = effectiveDisplayName || user?.displayName || staffProfile?.displayName || 'Admin';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.email) return;
    setSaving(true);
    setMsg(null);
    try {
      await saveTeam({
        id: editingTeam?.id,
        seasonId: season.id,
        name,
        shortName,
        primaryColor,
        secondaryColor,
        managerName,
        groupName,
        captainPlayerId,
        budgetTotal,
        logoUpload: croppedLogo
          ? { dataUrl: croppedLogo.dataUrl, mimeType: croppedLogo.mimeType }
          : undefined,
        existingLogoPhotoId: editingTeam?.logoPhotoId,
        coverUpload: croppedCover
          ? { dataUrl: croppedCover.dataUrl, mimeType: croppedCover.mimeType }
          : undefined,
        existingCoverPhotoId: editingTeam?.coverPhotoId,
        actorEmail: user.email,
        actorName: actorDisplayName,
        actorRole: role as StaffRoleType,
      });
      setMsg({
        type: 'ok',
        text: editingTeam
          ? t('দল আপডেট হয়েছে।', 'Team updated.')
          : t('নতুন দল তৈরি হয়েছে।', 'New team created.'),
      });
      if (!editingTeam) resetForm();
      await onReload();
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t('দল সংরক্ষণ ব্যর্থ হয়েছে।', 'Failed to save team.'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (team: TeamRecord) => {
    if (!user?.email) return;
    setMsg(null);
    try {
      await deleteTeam({
        teamId: team.id,
        teamName: team.name,
        actorEmail: user.email,
        actorName: actorDisplayName,
        actorRole: role as StaffRoleType,
      });
      setConfirmDeleteId(null);
      if (editingTeam?.id === team.id) resetForm();
      setMsg({ type: 'ok', text: t(`${team.name} মুছে ফেলা হয়েছে।`, `${team.name} deleted.`) });
      await onReload();
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t('মুছে ফেলতে ব্যর্থ।', 'Delete failed.'),
      });
    }
  };

  const handleCreateAndSignToTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.email || !editingTeam) return;
    setNpSaving(true);
    setMsg(null);
    try {
      await directCreateAndSignPlayerToTeam({
        seasonId: season.id,
        team: editingTeam,
        maxSquadSize: season.maxSquadSize,
        name: npName,
        batch: npBatch,
        jerseyNumber: npJersey,
        playingRole: npRole,
        battingStyle: npBatting,
        bowlingStyle: npBowling,
        category: npCategory,
        basePrice: npBasePrice,
        signingPrice: npSigningPrice,
        setAsCaptain: npAsCaptain,
        photoUpload: npCroppedPhoto
          ? { dataUrl: npCroppedPhoto.dataUrl, mimeType: npCroppedPhoto.mimeType }
          : undefined,
        actorEmail: user.email,
        actorName: actorDisplayName,
        actorRole: role as StaffRoleType,
      });
      setMsg({
        type: 'ok',
        text: t(
          `${npName} কে সরাসরি ${editingTeam.name} দলে যুক্ত করা হয়েছে।`,
          `${npName} signed directly to ${editingTeam.name}.`
        ),
      });
      resetNewPlayerForm();
      setSquadTab('roster');
      await onReload();
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t('খেলোয়াড় সরাসরি যুক্ত করতে ব্যর্থ।', 'Failed to sign player.'),
      });
    } finally {
      setNpSaving(false);
    }
  };

  const handleAssignPoolPlayer = async (p: PlayerRecord) => {
    if (!user?.email || !editingTeam) return;
    setBusyPlayerId(p.id);
    setMsg(null);
    const price = poolPrices[p.id] ?? p.basePrice;
    try {
      await transferOrReleasePlayer({
        playerId: p.id,
        targetTeamId: editingTeam.id,
        price,
        maxSquadSize: season.maxSquadSize,
        mode: 'manual',
        actorEmail: user.email,
        actorName: actorDisplayName,
        actorRole: role as StaffRoleType,
      });
      setMsg({
        type: 'ok',
        text: t(
          `${p.name} কে সরাসরি ${editingTeam.shortName} দলে নেওয়া হয়েছে (${price.toLocaleString('en-US')})।`,
          `${p.name} signed directly to ${editingTeam.shortName} (${price.toLocaleString('en-US')}).`
        ),
      });
      await onReload();
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t('প্লেয়ার যোগ করতে ব্যর্থ।', 'Failed to add player.'),
      });
    } finally {
      setBusyPlayerId(null);
    }
  };

  const handleReleaseFromTeam = async (p: PlayerRecord) => {
    if (!user?.email) return;
    setBusyPlayerId(p.id);
    setMsg(null);
    try {
      await transferOrReleasePlayer({
        playerId: p.id,
        targetTeamId: '',
        price: 0,
        maxSquadSize: season.maxSquadSize,
        mode: 'release',
        actorEmail: user.email,
        actorName: actorDisplayName,
        actorRole: role as StaffRoleType,
      });
      setMsg({
        type: 'ok',
        text: t(`${p.name} কে ফ্রি-পুলে রিলিজ করা হয়েছে।`, `${p.name} released to free pool.`),
      });
      await onReload();
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t('রিলিজ ব্যর্থ হয়েছে।', 'Release failed.'),
      });
    } finally {
      setBusyPlayerId(null);
    }
  };

  const handleToggleCaptain = async (p: PlayerRecord) => {
    if (!user?.email || !editingTeam) return;
    setBusyPlayerId(p.id);
    setMsg(null);
    const nextCapId = editingTeam.captainPlayerId === p.id ? '' : p.id;
    try {
      await setTeamCaptain({
        teamId: editingTeam.id,
        teamName: editingTeam.name,
        captainPlayerId: nextCapId,
        captainName: p.name,
        actorEmail: user.email,
        actorName: actorDisplayName,
        actorRole: role as StaffRoleType,
      });
      setCaptainPlayerId(nextCapId);
      setMsg({
        type: 'ok',
        text: nextCapId
          ? t(`${p.name} এখন ${editingTeam.shortName}-এর অধিনায়ক।`, `${p.name} is now Captain of ${editingTeam.shortName}.`)
          : t('অধিনায়ক সরানো হয়েছে।', 'Captain removed.'),
      });
      await onReload();
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t('অধিনায়ক সেট ব্যর্থ।', 'Failed to update captain.'),
      });
    } finally {
      setBusyPlayerId(null);
    }
  };

  const openInlineMemberEdit = (p: PlayerRecord) => {
    setEditMember(p);
    setEmName(p.name);
    setEmBatch(p.batch);
    setEmJersey(p.jerseyNumber || '');
    setEmRole(p.playingRole);
    setEmBatting(p.battingStyle || 'Right-hand Bat');
    setEmBowling(p.bowlingStyle || 'None');
    setEmCategory(p.category);
    setEmPrice(p.soldPrice || 0);
    setEmCaptain(editingTeam?.captainPlayerId === p.id);
  };

  const handleSaveInlineMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.email || !editingTeam || !editMember) return;
    setBusyPlayerId(editMember.id);
    setMsg(null);
    try {
      await updateTeamPlayerSigningAndInfo({
        player: editMember,
        team: editingTeam,
        name: emName,
        batch: emBatch,
        jerseyNumber: emJersey,
        playingRole: emRole,
        battingStyle: emBatting,
        bowlingStyle: emBowling,
        category: emCategory,
        signingPrice: emPrice,
        setAsCaptain: emCaptain,
        actorEmail: user.email,
        actorName: actorDisplayName,
        actorRole: role as StaffRoleType,
      });
      setEditMember(null);
      setMsg({
        type: 'ok',
        text: t(`${emName}-এর তথ্য ও সাইনিং মূল্য আপডেট হয়েছে।`, `${emName} info & signing price updated.`),
      });
      await onReload();
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t('আপডেট ব্যর্থ হয়েছে।', 'Update failed.'),
      });
    } finally {
      setBusyPlayerId(null);
    }
  };

  const handleTransferMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.email || !transferMember || !transferTargetId) return;
    setBusyPlayerId(transferMember.id);
    setMsg(null);
    try {
      await transferOrReleasePlayer({
        playerId: transferMember.id,
        targetTeamId: transferTargetId,
        price: transferPrice,
        maxSquadSize: season.maxSquadSize,
        mode: 'transfer',
        actorEmail: user.email,
        actorName: actorDisplayName,
        actorRole: role as StaffRoleType,
      });
      setTransferMember(null);
      setMsg({
        type: 'ok',
        text: t(`${transferMember.name} কে অন্য দলে ট্রান্সফার করা হয়েছে।`, `${transferMember.name} transferred.`),
      });
      await onReload();
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t('ট্রান্সফার ব্যর্থ।', 'Transfer failed.'),
      });
    } finally {
      setBusyPlayerId(null);
    }
  };

  const teamPlayers = useMemo(
    () => (editingTeam ? players.filter((p) => p.teamId === editingTeam.id) : []),
    [editingTeam, players]
  );

  const freePoolPlayers = useMemo(() => {
    const q = poolSearch.trim().toLowerCase();
    return players.filter((p) => {
      if (p.teamId) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.batch.toLowerCase().includes(q) ||
        p.playingRole.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [players, poolSearch]);

  return (
    <div className="mt-6 space-y-6">
      {msg && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            msg.type === 'ok'
              ? 'border-teal-500/40 bg-teal-950/50 text-teal-200'
              : 'border-rose-500/40 bg-rose-950/50 text-rose-200'
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="space-y-6">
        {/* Selected Team Detail + Edit + Squad Builder View */}
        {editingTeam && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-700 bg-[#0D1B2E] px-4 text-xs font-semibold text-teal-300 hover:bg-slate-800"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>{t('নিবন্ধিত দলসমূহে ফিরুন', 'Back to Registered Teams')}</span>
              </button>
              <span className="text-xs text-slate-400">
                {editingTeam.name} ({editingTeam.shortName})
              </span>
            </div>

            <div className="grid gap-6 lg:grid-cols-12">
              {/* Team Metadata Form */}
              <form
                onSubmit={(e) => void handleSubmit(e)}
                className="broadcast-surface rounded-2xl p-5 lg:col-span-5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Shield className="h-5 w-5 text-teal-400" />
                    <h2 className="text-lg font-bold text-slate-100">
                      {t('দল ও স্কোয়াড সম্পাদনা', 'Edit Team & Squad')}
                    </h2>
                  </div>
                </div>

          <div className="mt-4 space-y-3.5">
            {/* Logo Upload */}
            <div className="flex items-center gap-4 rounded-xl border border-slate-800 bg-[#070F1E]/75 p-3">
              {croppedLogo ? (
                <img
                  src={croppedLogo.dataUrl}
                  alt="লোগো প্রিভিউ"
                  className="h-14 w-14 rounded-xl border border-teal-400/50 object-cover"
                />
              ) : (
                <FirestoreAvatar
                  photoId={editingTeam?.logoPhotoId}
                  alt="Team Logo"
                  kind="team"
                  accentColor={primaryColor}
                  shortLabel={shortName || 'CP'}
                  sizeClass="h-14 w-14"
                />
              )}
              <div className="min-w-0 flex-1">
                <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700">
                  <Upload className="h-4 w-4 text-teal-400" />
                  <span>{t('লোগো আপলোড ও ক্রপ', 'Upload & Crop Logo')}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleFileChange(e, 'team')}
                    className="hidden"
                  />
                </label>
                <p className="mt-1 text-[11px] text-slate-400">
                  {croppedLogo
                    ? t(`কমপ্রেস সাইজ: ${(croppedLogo.byteSize / 1024).toFixed(1)} KB`, `Compressed: ${(croppedLogo.byteSize / 1024).toFixed(1)} KB`)
                    : t('১০০ KB-এর নিচে স্বয়ংক্রিয়ভাবে সেভ হবে', 'Auto-compressed under 100 KB')}
                </p>
              </div>
            </div>

            {/* Cover Photo Upload (16:9 for Winner Card & Team Banner) */}
            <div className="space-y-2 rounded-xl border border-slate-800 bg-[#070F1E]/75 p-3">
              {croppedCover ? (
                <img
                  src={croppedCover.dataUrl}
                  alt={t('কভার ফটো প্রিভিউ', 'Cover Photo Preview')}
                  className="h-28 w-full rounded-xl border border-amber-400/50 object-cover"
                />
              ) : (
                <TeamCoverBanner
                  coverPhotoId={editingTeam?.coverPhotoId}
                  alt={editingTeam?.name || 'Team Cover'}
                  accentColor={primaryColor}
                  secondaryColor={secondaryColor}
                  heightClass="h-28"
                />
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/20">
                  <Upload className="h-4 w-4 text-amber-400" />
                  <span>{t('টিম কভার ফটো (১৬:৯)', 'Upload Cover Photo (16:9)')}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleFileChange(e, 'teamCover')}
                    className="hidden"
                  />
                </label>
                <span className="text-[11px] text-slate-400">
                  {t('ম্যাচ জিতলে অটো উইনার ফটোকার্ডে ব্যবহৃত হবে', 'Used in auto Winner Photocard')}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-300">
                  {t('দলের নাম', 'Team Name')}
                </label>
                <input
                  type="text"
                  required
                  maxLength={64}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('যেমন: Royal Strikers', 'e.g. Royal Strikers')}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  {t('সংক্ষিপ্ত কোড', 'Short Code')}
                </label>
                <input
                  type="text"
                  required
                  maxLength={8}
                  value={shortName}
                  onChange={(e) => setShortName(e.target.value.toUpperCase())}
                  placeholder="RST"
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 font-display text-sm uppercase text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300">Primary Color</label>
                <div className="mt-1 flex items-center gap-2 rounded-xl border border-slate-700 bg-[#070F1E] px-2.5 py-1.5">
                  <input
                    type="color"
                    value={primaryColor}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                    className="h-8 w-10 cursor-pointer rounded bg-transparent"
                  />
                  <span className="font-mono-num text-xs text-slate-300">{primaryColor}</span>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">Secondary Color</label>
                <div className="mt-1 flex items-center gap-2 rounded-xl border border-slate-700 bg-[#070F1E] px-2.5 py-1.5">
                  <input
                    type="color"
                    value={secondaryColor}
                    onChange={(e) => setSecondaryColor(e.target.value)}
                    className="h-8 w-10 cursor-pointer rounded bg-transparent"
                  />
                  <span className="font-mono-num text-xs text-slate-300">{secondaryColor}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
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
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  {t('মোট বাজেট', 'Total Budget')}
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={budgetTotal}
                  onChange={(e) => setBudgetTotal(Number(e.target.value))}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 font-mono-num text-sm text-slate-100"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">
                {t('ম্যানেজারের নাম (পাবলিক ডিসপ্লে, ইমেইল নয়)', 'Manager Name (Public display, not email)')}
              </label>
              <input
                type="text"
                maxLength={80}
                value={managerName}
                onChange={(e) => setManagerName(e.target.value)}
                placeholder={t('যেমন: তানভীর আহমেদ', 'e.g. Tanvir Ahmed')}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
              />
            </div>

            {editingTeam && (
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  {t('অধিনায়ক (Captain)', 'Captain')}
                </label>
                <select
                  value={captainPlayerId}
                  onChange={(e) => setCaptainPlayerId(e.target.value)}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                >
                  <option value="">{t('নির্বাচন করুন', 'Select')}</option>
                  {teamPlayers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.batch ? ` (${p.batch})` : ` (${p.playingRole})`}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="inline-flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-500 disabled:opacity-50"
            >
              <Check className="h-4 w-4" />
              <span>
                {saving
                  ? t('সংরক্ষণ হচ্ছে...', 'Saving...')
                  : editingTeam
                    ? t('দল আপডেট করুন', 'Update Team')
                    : t('দল তৈরি করুন', 'Create Team')}
              </span>
            </button>
              </div>
            </form>

            {/* Right Side: Direct Squad Builder when editingTeam */}
            <div className="space-y-6 lg:col-span-7">
            <section
              className="broadcast-surface rounded-2xl p-5"
              style={{ borderColor: `${editingTeam.primaryColor}55` }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                <div className="flex items-center gap-3">
                  <FirestoreAvatar
                    photoId={editingTeam.logoPhotoId}
                    alt={editingTeam.name}
                    kind="team"
                    accentColor={editingTeam.primaryColor}
                    shortLabel={editingTeam.shortName}
                    sizeClass="h-11 w-11"
                  />
                  <div>
                    <h3 className="text-base font-bold text-white">
                      {editingTeam.name} ({editingTeam.shortName}) —{' '}
                      {t('স্কোয়াড ও ডিরেক্ট সাইনিং', 'Squad & Direct Signings')}
                    </h3>
                    <p className="font-mono-num text-xs text-slate-400">
                      {t('স্কোয়াড', 'Squad')}: {teamPlayers.length}/{season.maxSquadSize} ·{' '}
                      {t('অবশিষ্ট বাজেট', 'Remaining Budget')}:{' '}
                      <span className="text-teal-300">
                        {editingTeam.budgetRemaining.toLocaleString('en-US')}
                      </span>{' '}
                      / {editingTeam.budgetTotal.toLocaleString('en-US')}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1 rounded-xl border border-slate-800 bg-[#070F1E] p-1">
                  <button
                    type="button"
                    onClick={() => setSquadTab('roster')}
                    className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition-colors ${
                      squadTab === 'roster' ? 'bg-teal-600 text-white' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {t('স্কোয়াড', 'Squad')} ({teamPlayers.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSquadTab('create')}
                    className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-3 text-xs font-semibold transition-colors ${
                      squadTab === 'create' ? 'bg-amber-500 text-slate-950' : 'text-amber-300 hover:text-amber-200'
                    }`}
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>{t('+ নতুন প্লেয়ার যোগ', '+ New Player')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSquadTab('pool')}
                    className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-3 text-xs font-semibold transition-colors ${
                      squadTab === 'pool' ? 'bg-teal-600 text-white' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span>{t('পুল থেকে নিন', 'Add from Pool')} ({freePoolPlayers.length})</span>
                  </button>
                </div>
              </div>

              {/* TAB 1: Current Team Roster */}
              {squadTab === 'roster' && (
                <div className="mt-4 space-y-2.5">
                  {teamPlayers.length === 0 ? (
                    <div className="rounded-xl border border-slate-800 bg-[#070F1E]/60 p-6 text-center text-xs text-slate-400">
                      {t(
                        'এই দলে এখনো কোনো খেলোয়াড় নেই। উপরের "+ নতুন প্লেয়ার যোগ" বা "পুল থেকে নিন" বাটন ব্যবহার করে সরাসরি খেলোয়াড় যুক্ত করুন।',
                        'No players in this squad yet. Use "+ New Player" or "Add from Pool" above.'
                      )}
                    </div>
                  ) : (
                    teamPlayers.map((p) => {
                      const isCaptain = editingTeam.captainPlayerId === p.id;
                      const isBusy = busyPlayerId === p.id;
                      return (
                        <div
                          key={p.id}
                          className="rounded-xl border border-slate-800 bg-[#070F1E]/75 p-3.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-3">
                              <FirestoreAvatar photoId={p.photoId} alt={p.name} sizeClass="h-10 w-10" />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-sm font-bold text-white">{p.name}</span>
                                  {p.jerseyNumber && (
                                    <span className="font-mono-num text-[11px] font-bold text-teal-300">
                                      #{p.jerseyNumber}
                                    </span>
                                  )}
                                  {isCaptain && (
                                    <span className="font-display text-[11px] font-bold text-amber-300">
                                      (C)
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                                  {p.batch && (
                                    <>
                                      <span>{t('সেশন', 'Session')}: {p.batch}</span>
                                      <span aria-hidden="true">·</span>
                                    </>
                                  )}
                                  <span className="text-teal-300">{p.playingRole}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{p.battingStyle}</span>
                                  {p.bowlingStyle && p.bowlingStyle !== 'None' && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>{p.bowlingStyle}</span>
                                    </>
                                  )}
                                  <span aria-hidden="true">·</span>
                                  <span className="text-amber-300">{p.category}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono-num text-slate-200">
                                    {(p.soldPrice || 0) > 0
                                      ? `${(p.soldPrice || 0).toLocaleString('en-US')} pts`
                                      : 'Direct (0)'}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleToggleCaptain(p)}
                                title={isCaptain ? t('অধিনায়ক সরান', 'Remove Captain') : t('অধিনায়ক করুন', 'Make Captain')}
                                className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                                  isCaptain
                                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                                    : 'border-slate-700 text-slate-300 hover:border-amber-400/50 hover:text-amber-200'
                                }`}
                              >
                                <Crown className="h-3.5 w-3.5" />
                                <span>{isCaptain ? 'Captain' : 'C'}</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openInlineMemberEdit(p)}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-700 px-2.5 text-xs text-slate-200 hover:bg-slate-800"
                              >
                                <Edit2 className="h-3.5 w-3.5" />
                                <span>{t('তথ্য', 'Info')}</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy || teams.length < 2}
                                onClick={() => {
                                  setTransferMember(p);
                                  const other = teams.find((tm) => tm.id !== editingTeam.id);
                                  setTransferTargetId(other?.id || '');
                                  setTransferPrice(p.soldPrice || 0);
                                }}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-teal-500/35 px-2.5 text-xs text-teal-200 hover:bg-teal-950/40 disabled:opacity-40"
                              >
                                <ArrowLeftRight className="h-3.5 w-3.5" />
                                <span>{t('বদল', 'Transfer')}</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleReleaseFromTeam(p)}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-rose-500/30 px-2.5 text-xs text-rose-300 hover:bg-rose-950/40 disabled:opacity-40"
                              >
                                <UserMinus className="h-3.5 w-3.5" />
                                <span>{t('রিলিজ', 'Release')}</span>
                              </button>
                            </div>
                          </div>

                          {/* Inline Member Edit Drawer */}
                          {editMember?.id === p.id && (
                            <form
                              onSubmit={(e) => void handleSaveInlineMember(e)}
                              className="mt-3 space-y-3 border-t border-slate-800 pt-3"
                            >
                              <div className="grid gap-2.5 sm:grid-cols-4">
                                <input
                                  type="text"
                                  required
                                  value={emName}
                                  onChange={(e) => setEmName(e.target.value)}
                                  placeholder={t('নাম', 'Name')}
                                  className="min-h-[40px] rounded-lg border border-slate-700 bg-[#0D1B2E] px-2.5 text-xs text-slate-100"
                                />
                                <input
                                  type="text"
                                  maxLength={32}
                                  value={emBatch}
                                  onChange={(e) => setEmBatch(e.target.value)}
                                  placeholder={t('সেশন (ঐচ্ছিক)', 'Session (Optional)')}
                                  className="min-h-[40px] rounded-lg border border-slate-700 bg-[#0D1B2E] px-2.5 text-xs text-slate-100"
                                />
                                <input
                                  type="text"
                                  maxLength={16}
                                  value={emJersey}
                                  onChange={(e) => setEmJersey(e.target.value)}
                                  placeholder={t('জার্সি নং (#10)', 'Jersey #')}
                                  className="min-h-[40px] rounded-lg border border-slate-700 bg-[#0D1B2E] px-2.5 font-mono-num text-xs text-slate-100"
                                />
                                <select
                                  value={emRole}
                                  onChange={(e) => setEmRole(e.target.value as PlayingRole)}
                                  className="min-h-[40px] rounded-lg border border-slate-700 bg-[#0D1B2E] px-2.5 text-xs text-slate-100"
                                >
                                  {(Object.keys(PLAYING_ROLE_BN) as PlayingRole[]).map((r) => (
                                    <option key={r} value={r}>
                                      {PLAYING_ROLE_BN[r]}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  value={emBatting}
                                  onChange={(e) => setEmBatting(e.target.value)}
                                  className="min-h-[40px] rounded-lg border border-slate-700 bg-[#0D1B2E] px-2.5 text-xs text-slate-100"
                                >
                                  <option value="Right-hand Bat">Right-hand Bat</option>
                                  <option value="Left-hand Bat">Left-hand Bat</option>
                                </select>
                                <select
                                  value={emBowling}
                                  onChange={(e) => setEmBowling(e.target.value)}
                                  className="min-h-[40px] rounded-lg border border-slate-700 bg-[#0D1B2E] px-2.5 text-xs text-slate-100"
                                >
                                  {BOWLING_STYLES.map((st) => (
                                    <option key={st} value={st}>
                                      {st}
                                    </option>
                                  ))}
                                </select>
                                <div className="flex gap-2">
                                    <select
                                      value={emCategory}
                                      onChange={(e) => setEmCategory(e.target.value)}
                                      className="w-1/2 min-h-[40px] rounded-lg border border-slate-700 bg-[#0D1B2E] px-2 text-xs text-slate-100"
                                    >
                                      {season.categories.length > 0 ? (
                                        season.categories.map((c) => (
                                          <option key={c.id} value={c.name}>
                                            {c.name}
                                          </option>
                                        ))
                                      ) : (
                                        <option value="General">General</option>
                                      )}
                                    </select>
                                  <input
                                    type="number"
                                    min={0}
                                    value={emPrice}
                                    onChange={(e) => setEmPrice(Number(e.target.value))}
                                    title="Signing Price"
                                    className="w-1/2 min-h-[40px] rounded-lg border border-slate-700 bg-[#0D1B2E] px-2 font-mono-num text-xs text-amber-300"
                                  />
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                                  <input
                                    type="checkbox"
                                    checked={emCaptain}
                                    onChange={(e) => setEmCaptain(e.target.checked)}
                                    className="h-4 w-4 rounded border-slate-600 bg-[#0D1B2E]"
                                  />
                                  <span>{t('অধিনায়ক হিসেবে সেট করুন', 'Set as Captain')}</span>
                                </label>
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditMember(null)}
                                    className="min-h-[34px] rounded-lg border border-slate-700 px-3 text-xs text-slate-300"
                                  >
                                    {t('বাতিল', 'Cancel')}
                                  </button>
                                  <button
                                    type="submit"
                                    disabled={isBusy}
                                    className="min-h-[34px] rounded-lg bg-teal-600 px-3 text-xs font-semibold text-white"
                                  >
                                    {t('সেভ করুন', 'Save')}
                                  </button>
                                </div>
                              </div>
                            </form>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* TAB 2: Create Brand New Player Directly Into Team */}
              {squadTab === 'create' && (
                <form onSubmit={(e) => void handleCreateAndSignToTeam(e)} className="mt-4 space-y-3.5">
                  <div className="rounded-xl border border-teal-500/25 bg-teal-950/20 px-3.5 py-2.5 text-xs text-teal-200">
                    {t(
                      `সরাসরি নতুন খেলোয়াড় তৈরি করে ${editingTeam.name} দলে যুক্ত করুন। শুধুমাত্র নাম (*) ও Playing Role (*) বাধ্যতামূলক; বাকি সব তথ্য ঐচ্ছিক (পরে আপডেট করা যাবে)।`,
                      `Create and sign a new player directly to ${editingTeam.name}. Only Name (*) & Playing Role (*) are mandatory; all other fields are optional.`
                    )}
                  </div>

                  <div className="flex items-center gap-4 rounded-xl border border-slate-800 bg-[#070F1E]/75 p-3">
                    {npCroppedPhoto ? (
                      <img
                        src={npCroppedPhoto.dataUrl}
                        alt={t('প্লেয়ার ছবি প্রিভিউ', 'Player preview')}
                        className="h-12 w-12 rounded-xl border border-teal-400/50 object-cover"
                      />
                    ) : (
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-xs font-bold text-slate-400">
                        IMG
                      </div>
                    )}
                    <div className="flex-1">
                      <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700">
                        <Upload className="h-3.5 w-3.5 text-teal-400" />
                        <span>{t('খেলোয়াড়ের ছবি আপলোড (ঐচ্ছিক)', 'Upload Player Photo (Optional)')}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => handleFileChange(e, 'newPlayer')}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-4">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-200">
                        {t('খেলোয়াড়ের নাম', 'Player Name')} <span className="text-amber-400">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={80}
                        value={npName}
                        onChange={(e) => setNpName(e.target.value)}
                        placeholder={t('পুরো নাম', 'Full name')}
                        className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-400">
                        Session <span className="text-[10px]">({t('ঐচ্ছিক', 'Opt')})</span>
                      </label>
                      <input
                        type="text"
                        maxLength={32}
                        value={npBatch}
                        onChange={(e) => setNpBatch(e.target.value)}
                        placeholder="2023-24"
                        className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-400">
                        Jersey # <span className="text-[10px]">({t('ঐচ্ছিক', 'Opt')})</span>
                      </label>
                      <input
                        type="text"
                        maxLength={16}
                        value={npJersey}
                        onChange={(e) => setNpJersey(e.target.value)}
                        placeholder="10"
                        className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 font-mono-num text-sm text-slate-100"
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-200">
                        Playing Role <span className="text-amber-400">*</span>
                      </label>
                      <select
                        required
                        value={npRole}
                        onChange={(e) => setNpRole(e.target.value as PlayingRole)}
                        className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                      >
                        {(Object.keys(PLAYING_ROLE_BN) as PlayingRole[]).map((r) => (
                          <option key={r} value={r}>
                            {PLAYING_ROLE_BN[r]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300">Category</label>
                      <select
                        value={npCategory}
                        onChange={(e) => {
                          setNpCategory(e.target.value);
                          const found = season.categories.find((c) => c.name === e.target.value);
                          if (found) {
                            setNpBasePrice(found.basePrice);
                            setNpSigningPrice(found.basePrice);
                          }
                        }}
                        className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                      >
                        {season.categories.length > 0 ? (
                          season.categories.map((c) => (
                            <option key={c.id} value={c.name}>
                              {c.name}
                            </option>
                          ))
                        ) : (
                          <option value="General">General</option>
                        )}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300">Batting Style</label>
                      <select
                        value={npBatting}
                        onChange={(e) => setNpBatting(e.target.value)}
                        className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                      >
                        <option value="Right-hand Bat">Right-hand Bat</option>
                        <option value="Left-hand Bat">Left-hand Bat</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300">Bowling Style</label>
                      <select
                        value={npBowling}
                        onChange={(e) => setNpBowling(e.target.value)}
                        className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                      >
                        {BOWLING_STYLES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-400">
                        Base Price <span className="text-[10px]">({t('ঐচ্ছিক', 'Opt')})</span>
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={npBasePrice}
                        onChange={(e) => setNpBasePrice(Number(e.target.value) || 0)}
                        className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 font-mono-num text-sm text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-400">
                        {t('সাইনিং মূল্য (ঐচ্ছিক, 0 = ফ্রি)', 'Signing Price (Optional, 0 = Free)')}
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={npSigningPrice}
                        onChange={(e) => setNpSigningPrice(Number(e.target.value) || 0)}
                        className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 font-mono-num text-sm text-amber-300"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-200">
                      <input
                        type="checkbox"
                        checked={npAsCaptain}
                        onChange={(e) => setNpAsCaptain(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-600 bg-[#070F1E]"
                      />
                      <span>{t('সরাসরি দলের অধিনায়ক (Captain) করুন', 'Make Team Captain')}</span>
                    </label>
                    <button
                      type="submit"
                      disabled={npSaving}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-amber-500 px-5 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                    >
                      <Plus className="h-4 w-4" />
                      <span>
                        {npSaving
                          ? t('যুক্ত হচ্ছে...', 'Signing...')
                          : t(`${editingTeam.shortName} দলে যুক্ত করুন`, `Sign to ${editingTeam.shortName}`)}
                      </span>
                    </button>
                  </div>
                </form>
              )}

              {/* TAB 3: Assign Existing Unassigned / Unsold Player Directly */}
              {squadTab === 'pool' && (
                <div className="mt-4 space-y-3">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      value={poolSearch}
                      onChange={(e) => setPoolSearch(e.target.value)}
                      placeholder={t(
                        'ফ্রি-পুল থেকে নাম, সেশন, রোল বা ক্যাটাগরি খুঁজুন',
                        'Search free pool by name, session, role, or category'
                      )}
                      className="w-full min-h-[40px] rounded-xl border border-slate-700 bg-[#070F1E] pl-9 pr-3 text-xs text-slate-100"
                    />
                  </div>

                  <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                    {freePoolPlayers.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-400">
                        {t(
                          'ফ্রি-পুলে কোনো অবশিষ্ট খেলোয়াড় নেই। "+ নতুন প্লেয়ার যোগ" ট্যাব ব্যবহার করুন।',
                          'No remaining players in free pool. Use "+ New Player" tab.'
                        )}
                      </p>
                    ) : (
                      freePoolPlayers.map((p) => {
                        const chosenPrice = poolPrices[p.id] ?? p.basePrice;
                        return (
                          <div
                            key={p.id}
                            className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-800 bg-[#070F1E]/75 p-3"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <FirestoreAvatar photoId={p.photoId} alt={p.name} sizeClass="h-9 w-9" />
                              <div className="min-w-0">
                                <div className="truncate text-sm font-semibold text-white">{p.name}</div>
                                <div className="text-xs text-slate-400">
                                  {p.batch ? `${p.batch} · ` : ''}{p.playingRole} · {p.category}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min={0}
                                value={chosenPrice}
                                onChange={(e) =>
                                  setPoolPrices((prev) => ({
                                    ...prev,
                                    [p.id]: Number(e.target.value),
                                  }))
                                }
                                title="Signing Price (0 = Direct Free Draft)"
                                className="w-24 min-h-[36px] rounded-lg border border-slate-700 bg-[#0D1B2E] px-2 font-mono-num text-xs text-amber-300"
                              />
                              <button
                                type="button"
                                disabled={busyPlayerId === p.id}
                                onClick={() => void handleAssignPoolPlayer(p)}
                                className="min-h-[36px] rounded-lg bg-teal-600 px-3 text-xs font-semibold text-white hover:bg-teal-500 disabled:opacity-40"
                              >
                                {busyPlayerId === p.id ? '...' : t('+ দলে নিন', '+ Sign')}
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </section>
            </div>
          </div>
          </motion.div>
        )}

        {/* Default View: Registered Teams List */}
        {!editingTeam && (
          <div className="space-y-6">
            <div className="broadcast-surface rounded-2xl p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-100">
                    {t(`নিবন্ধিত দলসমূহ (${teams.length})`, `Registered Teams (${teams.length})`)}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {t(
                      'যেকোনো দলের উপর ক্লিক করে সম্পূর্ণ তথ্য, বাজেট, স্কোয়াড ও প্লেয়ার যোগ করুন।',
                      'Select any team to view full details, squad roster, and direct player signings.'
                    )}
                  </p>
                </div>
              </div>

              <div className="mt-4 grid gap-3 md:grid-cols-2">
                {teams.length === 0 ? (
                  <div className="col-span-full rounded-xl border border-slate-800 bg-[#070F1E]/60 p-8 text-center text-sm text-slate-400">
                    {t(
                      'এই সিজনে এখনো কোনো দল তৈরি হয়নি। নিচের বাটন থেকে নতুন দল যোগ করুন।',
                      'No teams created this season yet. Add a new team using the button below.'
                    )}
                  </div>
                ) : (
                  teams.map((team) => {
                    const captain = players.find((p) => p.id === team.captainPlayerId);
                    const squad = players.filter((p) => p.teamId === team.id);
                    return (
                      <div
                        key={team.id}
                        onClick={() => startEdit(team, 'roster')}
                        className="cursor-pointer rounded-xl border border-slate-800 bg-[#070F1E]/80 p-4 transition-all hover:border-teal-400/50 hover:bg-[#0B172B]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-3.5">
                            <FirestoreAvatar
                              photoId={team.logoPhotoId}
                              alt={team.name}
                              kind="team"
                              accentColor={team.primaryColor}
                              shortLabel={team.shortName}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span
                                  className="inline-block h-3 w-3 rounded-full"
                                  style={{ backgroundColor: team.primaryColor }}
                                />
                                <h3 className="truncate font-bold text-slate-100">{team.name}</h3>
                                <span className="font-display text-xs text-amber-300">
                                  {team.shortName}
                                </span>
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                                <span>{team.groupName || 'Group A'}</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono-num text-teal-300">
                                  {t('বাজেট', 'Budget')}: {team.budgetRemaining.toLocaleString('en-US')}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono-num">
                                  {t('স্কোয়াড', 'Squad')}: {squad.length}/{season.maxSquadSize}
                                </span>
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                                {team.managerName && <span>Manager: {team.managerName}</span>}
                                {captain && (
                                  <span className="text-amber-300">Captain: {captain.name}</span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div
                            className="flex items-center gap-2"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => startEdit(team, 'roster')}
                              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-teal-500/40 bg-teal-500/10 px-3 text-xs font-semibold text-teal-200 hover:bg-teal-500/20"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                              <span>{t('বিস্তারিত', 'Details')}</span>
                            </button>
                            {confirmDeleteId === team.id ? (
                              <button
                                type="button"
                                onClick={() => void handleDelete(team)}
                                className="min-h-[36px] rounded-xl bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-500"
                              >
                                {t('নিশ্চিত', 'Confirm')}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(team.id)}
                                className="inline-flex min-h-[36px] items-center justify-center rounded-xl border border-rose-500/30 px-2.5 text-rose-300 hover:bg-rose-950/50"
                                aria-label={t('দল মুছুন', 'Delete Team')}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Bottom Section: Add New Team Trigger & Form */}
            {!showCreateForm ? (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={startCreateTeam}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-2xl border border-teal-500/45 bg-teal-600/20 px-6 text-sm font-bold text-teal-200 transition-colors hover:bg-teal-600 hover:text-white"
                >
                  <Plus className="h-4 w-4" />
                  <span>{t('নতুন দল যোগ করুন', 'Add New Team')}</span>
                </button>
              </div>
            ) : (
              <form
                onSubmit={(e) => void handleSubmit(e)}
                className="broadcast-surface mx-auto max-w-2xl rounded-2xl p-5 sm:p-6"
              >
                <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2">
                    <Shield className="h-5 w-5 text-teal-400" />
                    <h3 className="text-lg font-bold text-slate-100">
                      {t('নতুন দল যোগ করুন', 'Add New Team')}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(false)}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-4 space-y-3.5">
                  <div className="flex items-center gap-4 rounded-xl border border-slate-800 bg-[#070F1E]/75 p-3">
                    {croppedLogo ? (
                      <img
                        src={croppedLogo.dataUrl}
                        alt={t('লোগো প্রিভিউ', 'Logo preview')}
                        className="h-14 w-14 rounded-xl border border-teal-400/50 object-cover"
                      />
                    ) : (
                      <FirestoreAvatar
                        alt="Team Logo"
                        kind="team"
                        accentColor={primaryColor}
                        shortLabel={shortName || 'CP'}
                        sizeClass="h-14 w-14"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700">
                        <Upload className="h-4 w-4 text-teal-400" />
                        <span>{t('লোগো আপলোড ও ক্রপ', 'Upload & Crop Logo')}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => handleFileChange(e, 'team')}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Cover Photo Upload */}
                  <div className="space-y-2 rounded-xl border border-slate-800 bg-[#070F1E]/75 p-3">
                    {croppedCover ? (
                      <img
                        src={croppedCover.dataUrl}
                        alt={t('কভার ফটো প্রিভিউ', 'Cover preview')}
                        className="h-24 w-full rounded-xl border border-amber-400/50 object-cover"
                      />
                    ) : (
                      <div
                        className="flex h-20 w-full items-center justify-center rounded-xl border border-dashed border-slate-700 text-xs text-slate-500"
                        style={{
                          background: `linear-gradient(120deg, ${primaryColor}30 0%, #070F1E 55%, ${secondaryColor}25 100%)`,
                        }}
                      >
                        {t('টিম কভার ফটো (ঐচ্ছিক — উইনার কার্ডের জন্য)', 'Team Cover Photo (Optional — for Winner Card)')}
                      </div>
                    )}
                    <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/20">
                      <Upload className="h-4 w-4 text-amber-400" />
                      <span>{t('কভার ফটো আপলোড ও ক্রপ (১৬:৯)', 'Upload & Crop Cover (16:9)')}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => handleFileChange(e, 'teamCover')}
                        className="hidden"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="col-span-2">
                      <label className="block text-xs font-medium text-slate-300">
                        {t('দলের নাম', 'Team Name')}
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={64}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder={t('যেমন: Royal Strikers', 'e.g. Royal Strikers')}
                        className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300">
                        {t('সংক্ষিপ্ত কোড', 'Short Code')}
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={8}
                        value={shortName}
                        onChange={(e) => setShortName(e.target.value.toUpperCase())}
                        placeholder="RST"
                        className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 font-display text-sm uppercase text-slate-100"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-300">Primary</label>
                      <input
                        type="color"
                        value={primaryColor}
                        onChange={(e) => setPrimaryColor(e.target.value)}
                        className="mt-1 h-11 w-full cursor-pointer rounded-xl border border-slate-700 bg-[#070F1E] p-1"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300">Secondary</label>
                      <input
                        type="color"
                        value={secondaryColor}
                        onChange={(e) => setSecondaryColor(e.target.value)}
                        className="mt-1 h-11 w-full cursor-pointer rounded-xl border border-slate-700 bg-[#070F1E] p-1"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300">Group</label>
                      <select
                        value={groupName}
                        onChange={(e) => setGroupName(e.target.value)}
                        className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                      >
                        {season.groups.map((g) => (
                          <option key={g} value={g}>{g}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300">
                        {t('বাজেট', 'Budget')}
                      </label>
                      <input
                        type="number"
                        min={0}
                        required
                        value={budgetTotal}
                        onChange={(e) => setBudgetTotal(Number(e.target.value))}
                        className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 font-mono-num text-sm text-slate-100"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300">
                      {t('ম্যানেজারের নাম (ঐচ্ছিক)', 'Manager Name (Optional)')}
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={managerName}
                      onChange={(e) => setManagerName(e.target.value)}
                      placeholder={t('রোল অ্যাসাইন করলে অটো সেট হবে', 'Auto-set when assigning role')}
                      className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                    />
                  </div>

                  <div className="flex gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowCreateForm(false)}
                      className="min-h-[44px] flex-1 rounded-xl border border-slate-700 bg-slate-800 text-sm text-slate-200"
                    >
                      {t('বাতিল', 'Cancel')}
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex flex-1 min-h-[44px] items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 text-sm font-semibold text-white hover:bg-teal-500 disabled:opacity-50"
                    >
                      <Check className="h-4 w-4" />
                      <span>{saving ? t('সংরক্ষণ হচ্ছে...', 'Saving...') : t('দল তৈরি করুন', 'Create Team')}</span>
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        )}
      </div>

      {/* Quick Transfer Modal inside Team Edit */}
      {transferMember && editingTeam && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleTransferMemberSubmit(e)}
            className="broadcast-surface w-full max-w-md rounded-2xl p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold text-slate-100">
                {t('অন্য দলে ট্রান্সফার করুন', 'Transfer to Another Team')}
              </h3>
              <button
                type="button"
                onClick={() => setTransferMember(null)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-sm text-slate-300">
              {transferMember.name} ({editingTeam.shortName})
            </p>
            <div className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  {t('নতুন দল', 'Target Team')}
                </label>
                <select
                  required
                  value={transferTargetId}
                  onChange={(e) => setTransferTargetId(e.target.value)}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                >
                  {teams
                    .filter((tm) => tm.id !== editingTeam.id)
                    .map((tm) => (
                      <option key={tm.id} value={tm.id}>
                        {tm.name} ({t('বাজেট', 'Budget')}: {tm.budgetRemaining.toLocaleString('en-US')})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  {t('ট্রান্সফার মূল্য', 'Transfer Price')}
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={transferPrice}
                  onChange={(e) => setTransferPrice(Number(e.target.value))}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 font-mono-num text-sm text-slate-100"
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setTransferMember(null)}
                  className="min-h-[44px] flex-1 rounded-xl border border-slate-700 bg-slate-800 text-sm font-medium text-slate-200"
                >
                  {t('বাতিল', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={busyPlayerId === transferMember.id}
                  className="min-h-[44px] flex-1 rounded-xl bg-teal-600 text-sm font-semibold text-white"
                >
                  {t('নিশ্চিত করুন', 'Confirm')}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      <PhotoCropModal
        isOpen={cropOpen}
        imageSrc={rawImageSrc}
        aspect={cropTarget === 'teamCover' ? 'cover' : 'square'}
        title={
          cropTarget === 'team'
            ? t('টিম লোগো ক্রপ করুন', 'Crop Team Logo')
            : cropTarget === 'teamCover'
              ? t('টিম কভার ফটো ক্রপ করুন (১৬:৯)', 'Crop Team Cover Photo (16:9)')
              : t('খেলোয়াড়ের ছবি ক্রপ করুন', 'Crop Player Photo')
        }
        onCancel={() => setCropOpen(false)}
        onConfirm={(res) => {
          if (cropTarget === 'team') {
            setCroppedLogo(res);
          } else if (cropTarget === 'teamCover') {
            setCroppedCover(res);
          } else {
            setNpCroppedPhoto(res);
          }
          setCropOpen(false);
        }}
      />
    </div>
  );
};
