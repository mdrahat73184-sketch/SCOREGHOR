import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Edit2, Plus, Search, Trash2, Upload, UserCheck, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  deletePlayer,
  directCreateAndSignPlayerToTeam,
  savePlayer,
  transferOrReleasePlayer,
} from '../../services/teamPlayerService';
import {
  PlayerRecord,
  PlayingRole,
  PLAYING_ROLE_BN,
  SeasonConfig,
  StaffRoleType,
  TeamRecord,
} from '../../types/npl';
import { FirestoreAvatar } from '../FirestoreAvatar';
import { PhotoCropModal } from '../PhotoCropModal';

interface PlayersManagerProps {
  season: SeasonConfig;
  teams: TeamRecord[];
  players: PlayerRecord[];
  onReload: () => Promise<void>;
}

export const PlayersManager: React.FC<PlayersManagerProps> = ({
  season,
  teams,
  players,
  onReload,
}) => {
  const { user, role, effectiveDisplayName } = useAuth();
  const { t } = useLanguage();
  const [editingPlayer, setEditingPlayer] = useState<PlayerRecord | null>(null);
  const [name, setName] = useState('');
  const [batch, setBatch] = useState('');
  const [jerseyNumber, setJerseyNumber] = useState('');
  const [playingRole, setPlayingRole] = useState<PlayingRole>('Batsman');
  const [battingStyle, setBattingStyle] = useState('Right-hand Bat');
  const [bowlingStyle, setBowlingStyle] = useState('Right-arm Medium');
  const [category, setCategory] = useState(
    season.useCategories === false ? 'General' : season.categories[0]?.name || 'General'
  );
  const [basePrice, setBasePrice] = useState(season.categories[0]?.basePrice || 1000);
  const [auctionStatus, setAuctionStatus] = useState<PlayerRecord['auctionStatus']>('pending');
  const [directTeamId, setDirectTeamId] = useState('');
  const [directSigningPrice, setDirectSigningPrice] = useState(season.categories[0]?.basePrice || 1000);

  const [rawImageSrc, setRawImageSrc] = useState('');
  const [cropOpen, setCropOpen] = useState(false);
  const [croppedPhoto, setCroppedPhoto] = useState<{
    dataUrl: string;
    mimeType: 'image/jpeg';
    byteSize: number;
  } | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState('all');
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Transfer / Release modal
  const [transferPlayer, setTransferPlayer] = useState<PlayerRecord | null>(null);
  const [transferTeamId, setTransferTeamId] = useState('');
  const [transferPrice, setTransferPrice] = useState(0);
  const [transferring, setTransferring] = useState(false);

  const resetForm = () => {
    setEditingPlayer(null);
    setName('');
    setBatch('');
    setJerseyNumber('');
    setPlayingRole('Batsman');
    setBattingStyle('Right-hand Bat');
    setBowlingStyle('Right-arm Medium');
    const firstCat = season.categories[0];
    setCategory(season.useCategories === false ? 'General' : firstCat?.name || 'General');
    setBasePrice(firstCat?.basePrice || 1000);
    setAuctionStatus('pending');
    setDirectTeamId('');
    setDirectSigningPrice(firstCat?.basePrice || 1000);
    setCroppedPhoto(null);
  };

  const startEdit = (p: PlayerRecord) => {
    setEditingPlayer(p);
    setName(p.name);
    setBatch(p.batch);
    setJerseyNumber(p.jerseyNumber || '');
    setPlayingRole(p.playingRole);
    setBattingStyle(p.battingStyle);
    setBowlingStyle(p.bowlingStyle || '');
    setCategory(p.category || 'General');
    setBasePrice(p.basePrice);
    setAuctionStatus(p.auctionStatus);
    setDirectTeamId('');
    setCroppedPhoto(null);
    setMsg(null);
  };

  const handleCategoryPick = (catName: string) => {
    setCategory(catName);
    const cat = season.categories.find((c) => c.name === catName);
    if (cat && !editingPlayer) {
      setBasePrice(cat.basePrice);
      setDirectSigningPrice(cat.basePrice);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawImageSrc(reader.result);
        setCropOpen(true);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.email) return;
    setSaving(true);
    setMsg(null);
    try {
      const selectedDirectTeam = !editingPlayer && directTeamId
        ? teams.find((tm) => tm.id === directTeamId)
        : undefined;

      if (selectedDirectTeam) {
        await directCreateAndSignPlayerToTeam({
          seasonId: season.id,
          team: selectedDirectTeam,
          maxSquadSize: season.maxSquadSize,
          name,
          batch,
          jerseyNumber,
          playingRole,
          battingStyle,
          bowlingStyle,
          category,
          basePrice,
          signingPrice: directSigningPrice,
          photoUpload: croppedPhoto
            ? { dataUrl: croppedPhoto.dataUrl, mimeType: croppedPhoto.mimeType }
            : undefined,
          actorEmail: user.email,
          actorName: effectiveDisplayName || 'Admin',
          actorRole: role as StaffRoleType,
        });
        setMsg({
          type: 'ok',
          text: t(
            `${name} কে তৈরি করে সরাসরি ${selectedDirectTeam.name} দলে যুক্ত করা হয়েছে।`,
            `${name} created & signed directly to ${selectedDirectTeam.name}.`
          ),
        });
      } else {
        await savePlayer({
          id: editingPlayer?.id,
          seasonId: season.id,
          name,
          batch,
          jerseyNumber,
          playingRole,
          battingStyle,
          bowlingStyle,
          category,
          basePrice,
          auctionStatus: editingPlayer ? auctionStatus : 'pending',
          photoUpload: croppedPhoto
            ? { dataUrl: croppedPhoto.dataUrl, mimeType: croppedPhoto.mimeType }
            : undefined,
          existingPhotoId: editingPlayer?.photoId,
          actorEmail: user.email,
          actorName: effectiveDisplayName || 'Admin',
          actorRole: role as StaffRoleType,
        });
        setMsg({
          type: 'ok',
          text: editingPlayer
            ? t('খেলোয়াড়ের তথ্য ও স্ট্যাটাস আপডেট হয়েছে।', 'Player details & status updated.')
            : t('নতুন খেলোয়াড় যুক্ত হয়েছে।', 'New player added.'),
        });
      }
      resetForm();
      await onReload();
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t('খেলোয়াড় সেভ করতে ব্যর্থ।', 'Failed to save player.'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (p: PlayerRecord) => {
    if (!user?.email) return;
    try {
      await deletePlayer({
        player: p,
        actorEmail: user.email,
        actorName: effectiveDisplayName || 'Admin',
        actorRole: role as StaffRoleType,
      });
      setConfirmDeleteId(null);
      if (editingPlayer?.id === p.id) resetForm();
      setMsg({
        type: 'ok',
        text: t(`${p.name} কে তালিকা থেকে সরানো হয়েছে।`, `${p.name} removed from list.`),
      });
      await onReload();
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t('মুছতে ব্যর্থ।', 'Failed to delete.'),
      });
    }
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.email || !transferPlayer) return;
    setTransferring(true);
    setMsg(null);
    try {
      await transferOrReleasePlayer({
        playerId: transferPlayer.id,
        targetTeamId: transferTeamId,
        price: transferPrice,
        maxSquadSize: season.maxSquadSize,
        actorEmail: user.email,
        actorName: effectiveDisplayName || 'Admin',
        actorRole: role as StaffRoleType,
      });
      setTransferPlayer(null);
      setMsg({
        type: 'ok',
        text: t('ট্রান্সফার / রিলিজ সফলভাবে সম্পন্ন হয়েছে।', 'Transfer / release completed.'),
      });
      await onReload();
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t('ট্রান্সফার ব্যর্থ হয়েছে।', 'Transfer failed.'),
      });
    } finally {
      setTransferring(false);
    }
  };

  const filteredPlayers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return players.filter((p) => {
      if (filterCategory !== 'all' && p.category !== filterCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.batch.toLowerCase().includes(q) ||
        (p.jerseyNumber || '').toLowerCase().includes(q) ||
        p.playingRole.toLowerCase().includes(q)
      );
    });
  }, [players, searchQuery, filterCategory]);

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-12">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="broadcast-surface rounded-2xl p-5 lg:col-span-5"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <UserCheck className="h-5 w-5 text-teal-400" />
            <h2 className="text-lg font-bold text-slate-100">
              {editingPlayer
                ? t('খেলোয়াড় সম্পাদনা', 'Edit Player')
                : t('নতুন খেলোয়াড় যোগ করুন', 'Add New Player')}
            </h2>
          </div>
          {editingPlayer && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-medium text-teal-300 hover:text-teal-200"
            >
              {t('+ নতুন খেলোয়াড়', '+ New Player')}
            </button>
          )}
        </div>

        <p className="mt-1.5 text-[11px] text-slate-400">
          {t(
            'শুধুমাত্র নাম (*) ও Playing Role (*) বাধ্যতামূলক; বাকি সব তথ্য ঐচ্ছিক (পরে যেকোনো সময় যোগ করা যাবে)।',
            'Only Name (*) & Playing Role (*) are mandatory; all other details are optional and editable later.'
          )}
        </p>

        {msg && (
          <div
            className={`mt-3 rounded-xl border px-3.5 py-2.5 text-xs ${
              msg.type === 'ok'
                ? 'border-teal-500/40 bg-teal-950/50 text-teal-200'
                : 'border-rose-500/40 bg-rose-950/50 text-rose-200'
            }`}
          >
            {msg.text}
          </div>
        )}

        <div className="mt-4 space-y-3.5">
          {/* Photo Upload */}
          <div className="flex items-center gap-4 rounded-xl border border-slate-800 bg-[#070F1E]/75 p-3">
            {croppedPhoto ? (
              <img
                src={croppedPhoto.dataUrl}
                alt={t('ছবি প্রিভিউ', 'Photo preview')}
                className="h-14 w-14 rounded-xl border border-teal-400/50 object-cover"
              />
            ) : (
              <FirestoreAvatar
                photoId={editingPlayer?.photoId}
                alt="Player Photo"
                sizeClass="h-14 w-14"
              />
            )}
            <div className="min-w-0 flex-1">
              <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700">
                <Upload className="h-4 w-4 text-teal-400" />
                <span>{t('ছবি আপলোড ও ক্রপ', 'Upload & Crop Photo')}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>
              <p className="mt-1 text-[11px] text-slate-400">
                {croppedPhoto
                  ? t(`কমপ্রেস সাইজ: ${(croppedPhoto.byteSize / 1024).toFixed(1)} KB`, `Compressed: ${(croppedPhoto.byteSize / 1024).toFixed(1)} KB`)
                  : t('১০০ KB-এর নিচে নিরাপদ কমপ্রেশন', 'Auto-compressed under 100 KB')}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-3">
            <div className="col-span-2">
              <label className="block text-xs font-medium text-slate-200">
                {t('খেলোয়াড়ের নাম', 'Player Name')} <span className="text-amber-400">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('পুরো নাম', 'Full name')}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-400">
                Session <span className="text-[10px]">({t('ঐচ্ছিক', 'Opt')})</span>
              </label>
              <input
                type="text"
                maxLength={32}
                value={batch}
                onChange={(e) => setBatch(e.target.value)}
                placeholder="2023-24"
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-400">
                Jersey # <span className="text-[10px]">({t('ঐচ্ছিক', 'Opt')})</span>
              </label>
              <input
                type="text"
                maxLength={16}
                value={jerseyNumber}
                onChange={(e) => setJerseyNumber(e.target.value)}
                placeholder="10"
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 font-mono-num text-sm text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-200">
                Playing Role <span className="text-amber-400">*</span>
              </label>
              <select
                required
                value={playingRole}
                onChange={(e) => setPlayingRole(e.target.value as PlayingRole)}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
              >
                {(Object.keys(PLAYING_ROLE_BN) as PlayingRole[]).map((r) => (
                  <option key={r} value={r}>
                    {PLAYING_ROLE_BN[r]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-400">
                Category <span className="text-[10px]">({t('ঐচ্ছিক', 'Optional')})</span>
              </label>
              {season.categories.length > 0 && season.useCategories !== false ? (
                <select
                  value={category}
                  onChange={(e) => handleCategoryPick(e.target.value)}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                >
                  {season.categories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="General"
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                />
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-400">
                Batting Style <span className="text-[10px]">({t('ঐচ্ছিক', 'Optional')})</span>
              </label>
              <select
                value={battingStyle}
                onChange={(e) => setBattingStyle(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
              >
                <option value="Right-hand Bat">Right-hand Bat</option>
                <option value="Left-hand Bat">Left-hand Bat</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-400">
                Bowling Style <span className="text-[10px]">({t('ঐচ্ছিক', 'Optional')})</span>
              </label>
              <select
                value={bowlingStyle}
                onChange={(e) => setBowlingStyle(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
              >
                <option value="None">None</option>
                <option value="Right-arm Fast">Right-arm Fast</option>
                <option value="Right-arm Medium">Right-arm Medium</option>
                <option value="Right-arm Off Spin">Right-arm Off Spin</option>
                <option value="Right-arm Leg Spin">Right-arm Leg Spin</option>
                <option value="Left-arm Fast">Left-arm Fast</option>
                <option value="Left-arm Orthodox">Left-arm Orthodox</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-400">
                Base Price <span className="text-[10px]">({t('ঐচ্ছিক', 'Optional')})</span>
              </label>
              <input
                type="number"
                min={0}
                value={basePrice}
                onChange={(e) => setBasePrice(Number(e.target.value) || 0)}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 font-mono-num text-sm text-slate-100"
              />
            </div>
            {editingPlayer && (
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  {t('প্লেয়ার স্ট্যাটাস', 'Player Status')}
                </label>
                <select
                  value={auctionStatus}
                  onChange={(e) =>
                    setAuctionStatus(e.target.value as PlayerRecord['auctionStatus'])
                  }
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                >
                  <option value="pending">Pending (Pool)</option>
                  <option value="on_block">On Block</option>
                  <option value="sold">Sold (Signed)</option>
                  <option value="unsold">Unsold</option>
                </select>
              </div>
            )}
          </div>

          {!editingPlayer && teams.length > 0 && (
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-800 bg-[#070F1E]/60 p-3">
              <div>
                <label className="block text-[11px] font-medium text-teal-300">
                  {t('সরাসরি দল (ঐচ্ছিক / অফলাইন ড্রাফট)', 'Direct Team (Optional / Offline Draft)')}
                </label>
                <select
                  value={directTeamId}
                  onChange={(e) => setDirectTeamId(e.target.value)}
                  className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070F1E] px-2.5 text-xs text-slate-100"
                >
                  <option value="">{t('ফ্রি-পুল (নিলামের জন্য)', 'Free Pool (For Auction)')}</option>
                  {teams.map((tm) => (
                    <option key={tm.id} value={tm.id}>
                      {tm.name} ({tm.shortName})
                    </option>
                  ))}
                </select>
              </div>
              {directTeamId && (
                <div>
                  <label className="block text-[11px] font-medium text-amber-300">
                    {t('সাইনিং মূল্য (0 = ফ্রি)', 'Signing Price (0 = Free)')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={directSigningPrice}
                    onChange={(e) => setDirectSigningPrice(Number(e.target.value))}
                    className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070F1E] px-2.5 font-mono-num text-xs text-amber-300"
                  />
                </div>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-500 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            <span>
              {saving
                ? t('সংরক্ষণ হচ্ছে...', 'Saving...')
                : editingPlayer
                  ? t('আপডেট করুন', 'Update Player')
                  : t('খেলোয়াড় যুক্ত করুন', 'Add Player')}
            </span>
          </button>
        </div>
      </form>

      {/* Player List */}
      <div className="broadcast-surface rounded-2xl p-5 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-slate-100">
            {t('নিবন্ধিত খেলোয়াড়', 'Registered Players')} ({filteredPlayers.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('নাম, জার্সি # বা সেশন খুঁজুন', 'Search name, jersey # or session')}
                className="min-h-[40px] rounded-xl border border-slate-700 bg-[#070F1E] pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500"
              />
            </div>
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className="min-h-[40px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-xs text-slate-200"
            >
              <option value="all">{t('সব ক্যাটাগরি', 'All Categories')}</option>
              {season.categories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 space-y-2.5 max-h-[650px] overflow-y-auto pr-1">
          {filteredPlayers.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-[#070F1E]/60 p-8 text-center text-sm text-slate-400">
              {t('কোনো খেলোয়াড় পাওয়া যায়নি।', 'No players found.')}
            </div>
          ) : (
            filteredPlayers.map((p) => {
              const team = teams.find((tm) => tm.id === p.teamId);
              return (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#070F1E]/75 p-3.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <FirestoreAvatar photoId={p.photoId} alt={p.name} sizeClass="h-11 w-11" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-semibold text-slate-100">{p.name}</span>
                        {p.jerseyNumber && (
                          <span className="font-mono-num text-xs font-bold text-teal-300">
                            #{p.jerseyNumber}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                        {p.batch && (
                          <>
                            <span>{t('সেশন', 'Session')}: {p.batch}</span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span>{p.playingRole}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-300">{p.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num">
                          {team
                            ? `${team.shortName} (${(p.soldPrice || 0).toLocaleString('en-US')})`
                            : `Base ${p.basePrice.toLocaleString('en-US')}`}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setTransferPlayer(p);
                        setTransferTeamId(p.teamId ? '' : teams[0]?.id || '');
                        setTransferPrice(p.soldPrice || p.basePrice);
                      }}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-amber-500/30 px-2.5 text-xs font-medium text-amber-200 hover:bg-amber-950/40"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" />
                      <span>{t('ট্রান্সফার', 'Transfer')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(p)}
                      className="inline-flex min-h-[38px] items-center justify-center rounded-xl border border-slate-700 px-2.5 text-slate-200 hover:bg-slate-800"
                      aria-label={t('সম্পাদনা', 'Edit')}
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </button>
                    {confirmDeleteId === p.id ? (
                      <button
                        type="button"
                        onClick={() => void handleDelete(p)}
                        className="min-h-[38px] rounded-xl bg-rose-600 px-2.5 text-xs font-semibold text-white"
                      >
                        {t('নিশ্চিত', 'Confirm')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(p.id)}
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

      {/* Transfer / Release Modal */}
      {transferPlayer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleTransferSubmit(e)}
            className="broadcast-surface w-full max-w-md rounded-2xl p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold text-slate-100">
                {t('খেলোয়াড় ট্রান্সফার / রিলিজ', 'Transfer / Release Player')}
              </h3>
              <button
                type="button"
                onClick={() => setTransferPlayer(null)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-sm text-slate-300">
              {transferPlayer.name}
              {transferPlayer.batch ? ` (${transferPlayer.batch})` : ` · ${transferPlayer.playingRole}`}
            </p>

            <div className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  {t('গন্তব্য', 'Destination')}
                </label>
                <select
                  value={transferTeamId}
                  onChange={(e) => setTransferTeamId(e.target.value)}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-sm text-slate-100"
                >
                  <option value="">
                    {t('রিলিজ করুন (Free Pool-এ ফেরত)', 'Release (Return to Free Pool)')}
                  </option>
                  {teams
                    .filter((tm) => tm.id !== transferPlayer.teamId)
                    .map((tm) => (
                      <option key={tm.id} value={tm.id}>
                        {tm.name} ({t('বাজেট', 'Budget')}: {tm.budgetRemaining.toLocaleString('en-US')})
                      </option>
                    ))}
                </select>
              </div>

              {transferTeamId && (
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
              )}

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setTransferPlayer(null)}
                  className="min-h-[44px] flex-1 rounded-xl border border-slate-700 bg-slate-800 text-sm font-medium text-slate-200"
                >
                  {t('বাতিল', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={transferring}
                  className="min-h-[44px] flex-1 rounded-xl bg-teal-600 text-sm font-semibold text-white hover:bg-teal-500 disabled:opacity-50"
                >
                  {transferring ? t('প্রসেস হচ্ছে...', 'Processing...') : t('নিশ্চিত করুন', 'Confirm')}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      <PhotoCropModal
        isOpen={cropOpen}
        imageSrc={rawImageSrc}
        title={t('খেলোয়াড়ের ছবি ক্রপ করুন', 'Crop Player Photo')}
        onCancel={() => setCropOpen(false)}
        onConfirm={(res) => {
          setCroppedPhoto(res);
          setCropOpen(false);
        }}
      />
    </div>
  );
};

