import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Gavel,
  Pause,
  Play,
  RotateCcw,
  Shuffle,
  Timer,
  Users,
  UserX,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  placeAuctionBid,
  putPlayerOnBlock,
  resetAuctionToIdle,
  resolveCurrentAuctionPlayer,
  undoLastAuctionStep,
  updateAuctionClockOrStatus,
} from '../services/auctionService';
import { transferOrReleasePlayer } from '../services/teamPlayerService';
import {
  AuctionBidDoc,
  AuctionStateDoc,
  PlayerRecord,
  SeasonConfig,
  StaffRoleType,
  TeamRecord,
} from '../types/npl';
import { FirestoreAvatar } from './FirestoreAvatar';

interface AuctionStageProps {
  season: SeasonConfig;
  teams: TeamRecord[];
  players: PlayerRecord[];
  onReload?: () => Promise<void>;
}

export const AuctionStage: React.FC<AuctionStageProps> = ({
  season,
  teams: initialTeams,
  players: initialPlayers,
  onReload,
}) => {
  const { user, role, staffProfile } = useAuth();
  const { t } = useLanguage();
  const isAdmin = role === 'super_admin' || role === 'admin';
  const isTeamManager = role === 'team_manager';

  const [liveTeams, setLiveTeams] = useState<TeamRecord[]>(initialTeams);
  const [livePlayers, setLivePlayers] = useState<PlayerRecord[]>(initialPlayers);
  const [auctionState, setAuctionState] = useState<AuctionStateDoc | null>(null);
  const [recentBids, setRecentBids] = useState<AuctionBidDoc[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>(
    season.categories[0]?.name || 'all'
  );
  const [selectedSquadTeamId, setSelectedSquadTeamId] = useState<string>('all');
  const [directTeamId, setDirectTeamId] = useState<string>('');
  const [directPrice, setDirectPrice] = useState<number>(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setLiveTeams(initialTeams);
  }, [initialTeams]);

  useEffect(() => {
    setLivePlayers(initialPlayers);
  }, [initialPlayers]);

  useEffect(() => {
    const interval = setInterval(() => setNowMs(Date.now()), 300);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!season.id) return;
    const path = `auctions/${season.id}`;
    const unsubAuction = onSnapshot(
      doc(db, 'auctions', season.id),
      (snap) => {
        if (snap.exists()) {
          setAuctionState(snap.data() as AuctionStateDoc);
        } else {
          setAuctionState(null);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, path)
    );

    const bidsPath = `auctions/${season.id}/bids`;
    const unsubBids = onSnapshot(
      query(collection(db, 'auctions', season.id, 'bids'), orderBy('createdAt', 'desc'), limit(20)),
      (snap) => {
        setRecentBids(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<AuctionBidDoc, 'id'>),
          }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, bidsPath)
    );

    const unsubTeams = onSnapshot(
      query(collection(db, 'teams'), where('seasonId', '==', season.id), limit(50)),
      (snap) => {
        setLiveTeams(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<TeamRecord, 'id'>) }))
            .sort((a, b) => a.name.localeCompare(b.name))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'teams')
    );

    const unsubPlayers = onSnapshot(
      query(collection(db, 'players'), where('seasonId', '==', season.id), limit(300)),
      (snap) => {
        setLivePlayers(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<PlayerRecord, 'id'>) }))
            .sort((a, b) => a.name.localeCompare(b.name))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'players')
    );

    return () => {
      unsubAuction();
      unsubBids();
      unsubTeams();
      unsubPlayers();
    };
  }, [season.id]);

  const teamsById = useMemo(() => new Map(liveTeams.map((tm) => [tm.id, tm])), [liveTeams]);

  const currentPlayer = useMemo(
    () => livePlayers.find((p) => p.id === auctionState?.currentPlayerId) || null,
    [livePlayers, auctionState?.currentPlayerId]
  );

  useEffect(() => {
    if (currentPlayer) {
      setDirectPrice(auctionState?.currentBid || currentPlayer.basePrice || 0);
    }
  }, [currentPlayer?.id, auctionState?.currentBid]);

  const highestTeam = useMemo(
    () => liveTeams.find((tm) => tm.id === auctionState?.highestBidderTeamId) || null,
    [liveTeams, auctionState?.highestBidderTeamId]
  );

  const soldOutcomeTeam = useMemo(() => {
    if (auctionState?.status !== 'sold') return null;
    const resTeamId = auctionState.lastResolution?.teamId || auctionState.highestBidderTeamId;
    return resTeamId ? teamsById.get(resTeamId) || null : null;
  }, [auctionState, teamsById]);

  const categoryConfig = useMemo(() => {
    const catName = currentPlayer?.category || auctionState?.currentCategory;
    return (
      season.categories.find((c) => c.name === catName) ||
      season.categories[0] || { id: 'default', name: 'Default', basePrice: 1000, minIncrement: 100 }
    );
  }, [season.categories, currentPlayer?.category, auctionState?.currentCategory]);

  const queuePlayers = useMemo(() => {
    return livePlayers.filter((p) => {
      if (selectedCategory !== 'all' && p.category !== selectedCategory) return false;
      return p.auctionStatus === 'pending' || p.auctionStatus === 'unsold';
    });
  }, [livePlayers, selectedCategory]);

  const soldPlayers = useMemo(() => {
    return livePlayers
      .filter((p) => p.auctionStatus === 'sold' && Boolean(p.teamId))
      .sort((a, b) => (b.soldPrice || 0) - (a.soldPrice || 0));
  }, [livePlayers]);

  const managerTeam = useMemo(
    () =>
      isTeamManager && staffProfile?.teamId
        ? liveTeams.find((tm) => tm.id === staffProfile.teamId) || null
        : null,
    [isTeamManager, staffProfile?.teamId, liveTeams]
  );

  const secondsLeft = useMemo(() => {
    if (!auctionState?.timerEndsAtMs || auctionState.status !== 'live') return 0;
    return Math.max(0, Math.ceil((auctionState.timerEndsAtMs - nowMs) / 1000));
  }, [auctionState?.timerEndsAtMs, auctionState?.status, nowMs]);

  const nextBidAmount = useMemo(() => {
    if (!auctionState) return 0;
    if (!auctionState.highestBidderTeamId) {
      return auctionState.currentBid;
    }
    return auctionState.currentBid + categoryConfig.minIncrement;
  }, [auctionState, categoryConfig.minIncrement]);

  const handlePutOnBlock = async (player: PlayerRecord) => {
    if (!user?.email) return;
    setBusy(true);
    setFeedback(null);
    try {
      await putPlayerOnBlock({
        seasonId: season.id,
        player,
        timerSeconds: 25,
        actorEmail: user.email,
        actorName: user.displayName || staffProfile?.displayName || 'Admin',
        actorRole: role as StaffRoleType,
      });
      if (onReload) await onReload();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : t('ব্যর্থ হয়েছে।', 'Action failed.') });
    } finally {
      setBusy(false);
    }
  };

  const handlePickRandom = () => {
    const pendingOnly = queuePlayers.filter((p) => p.auctionStatus === 'pending');
    const pool = pendingOnly.length ? pendingOnly : queuePlayers;
    if (pool.length === 0) {
      setFeedback({
        type: 'err',
        text: t('এই ক্যাটাগরিতে আর কোনো অবিক্রিত খেলোয়াড় নেই।', 'No unsold players remaining in this category.'),
      });
      return;
    }
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    void handlePutOnBlock(chosen);
  };

  const handleBid = async (teamId: string, amount: number) => {
    if (!user?.email) return;
    setBusy(true);
    setFeedback(null);
    try {
      await placeAuctionBid({
        seasonId: season.id,
        teamId,
        bidAmount: amount,
        maxSquadSize: season.maxSquadSize,
        bidderEmail: user.email,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'বিড ব্যর্থ হয়েছে।' });
    } finally {
      setBusy(false);
    }
  };

  const handleResolve = async (outcome: 'sold' | 'unsold') => {
    if (!user?.email) return;
    setBusy(true);
    setFeedback(null);
    try {
      const summary = await resolveCurrentAuctionPlayer({
        seasonId: season.id,
        outcome,
        maxSquadSize: season.maxSquadSize,
        actorEmail: user.email,
        actorName: user.displayName || staffProfile?.displayName || 'Admin',
        actorRole: role as StaffRoleType,
      });
      setFeedback({ type: 'ok', text: summary });
      if (onReload) await onReload();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'সিদ্ধান্ত ব্যর্থ হয়েছে।' });
    } finally {
      setBusy(false);
    }
  };

  const handleDirectSellToTeam = async () => {
    if (!user?.email || !currentPlayer || !directTeamId) return;
    const chosenTeam = teamsById.get(directTeamId);
    if (!chosenTeam) return;
    setBusy(true);
    setFeedback(null);
    try {
      await transferOrReleasePlayer({
        playerId: currentPlayer.id,
        targetTeamId: directTeamId,
        price: directPrice,
        maxSquadSize: season.maxSquadSize,
        mode: 'manual',
        actorEmail: user.email,
        actorName: user.displayName || staffProfile?.displayName || 'Admin',
        actorRole: role as StaffRoleType,
      });
      await resetAuctionToIdle(season.id);
      setDirectTeamId('');
      setFeedback({
        type: 'ok',
        text: `${currentPlayer.name} সরাসরি ${chosenTeam.name} দলে (${directPrice}) বিক্রি হয়েছে!`,
      });
      if (onReload) await onReload();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'সরাসরি বিক্রি ব্যর্থ হয়েছে।' });
    } finally {
      setBusy(false);
    }
  };

  const handleUndo = async () => {
    if (!user?.email) return;
    setBusy(true);
    setFeedback(null);
    try {
      const summary = await undoLastAuctionStep({
        seasonId: season.id,
        actorEmail: user.email,
        actorName: user.displayName || staffProfile?.displayName || 'Admin',
        actorRole: role as StaffRoleType,
      });
      setFeedback({ type: 'ok', text: summary });
      if (onReload) await onReload();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Undo ব্যর্থ হয়েছে।' });
    } finally {
      setBusy(false);
    }
  };

  const visibleTeamSquads = useMemo(() => {
    if (selectedSquadTeamId === 'all') return liveTeams;
    return liveTeams.filter((tm) => tm.id === selectedSquadTeamId);
  }, [liveTeams, selectedSquadTeamId]);

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'ok'
              ? 'border-teal-500/40 bg-teal-950/50 text-teal-200'
              : 'border-rose-500/40 bg-rose-950/50 text-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Main Live Auction Stage */}
      <section
        className="broadcast-surface relative overflow-hidden rounded-2xl p-5 sm:p-7"
        style={{
          borderColor: highestTeam ? `${highestTeam.primaryColor}66` : undefined,
        }}
      >
        {/* SOLD / UNSOLD Broadcast Status Badge with Buyer Info */}
        <AnimatePresence>
          {(auctionState?.status === 'sold' || auctionState?.status === 'unsold') && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              className={`pointer-events-none absolute right-5 top-5 z-20 rounded-xl border px-4 py-2 text-right shadow-lg backdrop-blur-md ${
                auctionState.status === 'sold'
                  ? 'border-amber-400/70 bg-amber-950/90 text-amber-200'
                  : 'border-rose-400/70 bg-rose-950/90 text-rose-200'
              }`}
            >
              <div className="font-display text-xl font-bold tracking-wide sm:text-2xl">
                {auctionState.status === 'sold' ? 'SOLD' : 'UNSOLD'}
              </div>
              {auctionState.status === 'sold' && (soldOutcomeTeam || auctionState.lastResolution) && (
                <div className="font-mono-num text-xs font-bold text-teal-300">
                  → {soldOutcomeTeam?.shortName || auctionState.lastResolution?.teamName} ·{' '}
                  {(
                    auctionState.lastResolution?.price ??
                    auctionState.currentBid ??
                    0
                  ).toLocaleString('en-US')}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <Gavel className="h-5 w-5 text-amber-400" />
            <div>
              <h2 className="text-lg font-bold text-slate-100">
                {t('লাইভ প্লেয়ার নিলাম মঞ্চ', 'Live Player Auction')}
              </h2>
              <p className="text-xs text-slate-400">
                {season.name} · {t('স্কোয়াডভুক্ত / বিক্রিত:', 'Sold / Signed:')}{' '}
                <span className="font-mono-num text-teal-300">
                  {soldPlayers.length}/{livePlayers.length}
                </span>{' '}
                {t('জন', '')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {auctionState?.status === 'live' && (
              <div
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 font-mono-num text-sm font-bold ${
                  secondsLeft <= 5
                    ? 'border-rose-500/50 bg-rose-950/60 text-rose-300'
                    : 'border-teal-500/40 bg-teal-950/50 text-teal-300'
                }`}
              >
                <Timer className="h-4 w-4" />
                <span>{secondsLeft}s</span>
              </div>
            )}
            <span className="text-xs font-semibold uppercase tracking-wide text-amber-300">
              {auctionState?.status || 'idle'}
            </span>
          </div>
        </div>

        {/* Crystal-Clear SOLD Outcome Banner (Who bought whom & price) */}
        {auctionState?.status === 'sold' && auctionState.lastResolution && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-400/50 bg-gradient-to-r from-amber-950/50 via-[#0A182D] to-teal-950/40 p-4">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-6 w-6 shrink-0 text-amber-400" />
              <div>
                <div className="text-xs font-medium text-amber-300">
                  {t('বিক্রি সম্পন্ন (Player Sold)', 'Player Sold')}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-base font-bold text-white">
                  <span>{auctionState.lastResolution.playerName}</span>
                  <ArrowRight className="h-4 w-4 text-teal-400" />
                  <span className="text-teal-300">
                    {soldOutcomeTeam?.name || auctionState.lastResolution.teamName}
                  </span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              {soldOutcomeTeam && (
                <FirestoreAvatar
                  photoId={soldOutcomeTeam.logoPhotoId}
                  alt={soldOutcomeTeam.name}
                  kind="team"
                  accentColor={soldOutcomeTeam.primaryColor}
                  shortLabel={soldOutcomeTeam.shortName}
                  sizeClass="h-10 w-10"
                />
              )}
              <div className="text-right">
                <div className="text-[11px] text-slate-400">{t('বিক্রয়মূল্য', 'Sold Price')}</div>
                <div className="font-mono-num text-xl font-bold text-amber-300">
                  {(auctionState.lastResolution.price ?? auctionState.currentBid ?? 0).toLocaleString('en-US')}
                </div>
              </div>
            </div>
          </div>
        )}

        {currentPlayer ? (
          <div className="mt-6 grid gap-6 lg:grid-cols-12 lg:items-center">
            {/* Player Spotlight */}
            <div className="flex items-center gap-4 lg:col-span-6">
              <FirestoreAvatar
                photoId={currentPlayer.photoId}
                alt={currentPlayer.name}
                sizeClass="h-24 w-24 sm:h-28 sm:w-28"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-teal-300">
                  {currentPlayer.category} · {currentPlayer.playingRole}
                  {currentPlayer.jerseyNumber ? ` · #${currentPlayer.jerseyNumber}` : ''}
                </div>
                <h3 className="mt-1 text-2xl font-bold text-white sm:text-3xl">
                  {currentPlayer.name}
                </h3>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-300">
                  {currentPlayer.batch && (
                    <>
                      <span>
                        {t('সেশন:', 'Session:')} {currentPlayer.batch}
                      </span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  <span>{currentPlayer.battingStyle}</span>
                  {currentPlayer.bowlingStyle && currentPlayer.bowlingStyle !== 'None' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{currentPlayer.bowlingStyle}</span>
                    </>
                  )}
                </div>
                <div className="mt-2 font-mono-num text-xs text-slate-400">
                  Base Price: {currentPlayer.basePrice.toLocaleString('en-US')} · Min Increment:{' '}
                  {categoryConfig.minIncrement.toLocaleString('en-US')}
                </div>
              </div>
            </div>

            {/* Live Bid Readout */}
            <div className="rounded-2xl border border-slate-800 bg-[#070F1E]/90 p-5 lg:col-span-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-xs text-slate-400">
                    {auctionState?.status === 'sold'
                      ? t('চূড়ান্ত বিক্রয়মূল্য', 'Final Sold Price')
                      : t('বর্তমান সর্বোচ্চ বিড', 'Current Highest Bid')}
                  </div>
                  <motion.div
                    key={auctionState?.currentBid}
                    initial={{ y: 4, opacity: 0.5 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ duration: 0.16, ease: 'easeOut' }}
                    className="font-mono-num mt-1 text-3xl font-bold text-amber-300 sm:text-4xl"
                  >
                    {(auctionState?.currentBid || 0).toLocaleString('en-US')}
                  </motion.div>
                </div>

                <div className="text-right">
                  <div className="text-xs text-slate-400">
                    {auctionState?.status === 'sold'
                      ? t('কিনেছে যে দল', 'Bought By')
                      : t('সর্বোচ্চ বিডার দল', 'Highest Bidder')}
                  </div>
                  {highestTeam ? (
                    <div className="mt-1 flex items-center justify-end gap-2.5">
                      <FirestoreAvatar
                        photoId={highestTeam.logoPhotoId}
                        alt={highestTeam.name}
                        kind="team"
                        accentColor={highestTeam.primaryColor}
                        shortLabel={highestTeam.shortName}
                        sizeClass="h-8 w-8"
                      />
                      <div className="text-left">
                        <div className="text-base font-bold text-white">{highestTeam.name}</div>
                        <div className="font-display text-[11px] text-teal-300">
                          {highestTeam.shortName}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-1 text-sm text-slate-400">
                      {t('কোনো বিড পড়েনি', 'No bids yet')}
                    </div>
                  )}
                </div>
              </div>

              {/* Team Manager One-Tap Bid Controls (Own team only + own budget only) */}
              {isTeamManager && (
                <div className="mt-5 border-t border-slate-800 pt-4">
                  {managerTeam ? (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1.5 text-slate-300">
                          <Wallet className="h-3.5 w-3.5 text-teal-400" />
                          <span>{managerTeam.name}</span>
                        </span>
                        <span className="font-mono-num text-teal-300">
                          {t('বাজেট:', 'Budget:')}{' '}
                          {managerTeam.budgetRemaining.toLocaleString('en-US')} ·{' '}
                          {t('স্কোয়াড:', 'Squad:')} {managerTeam.squadCount}/{season.maxSquadSize}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          disabled={
                            busy ||
                            auctionState?.status !== 'live' ||
                            auctionState?.highestBidderTeamId === managerTeam.id ||
                            managerTeam.budgetRemaining < nextBidAmount ||
                            managerTeam.squadCount >= season.maxSquadSize
                          }
                          onClick={() => void handleBid(managerTeam.id, nextBidAmount)}
                          className="min-h-[48px] rounded-xl bg-teal-600 px-4 text-sm font-bold text-white transition-colors hover:bg-teal-500 disabled:opacity-40"
                        >
                          {t('বিড', 'Bid')} {nextBidAmount.toLocaleString('en-US')}
                        </button>
                        <button
                          type="button"
                          disabled={
                            busy ||
                            auctionState?.status !== 'live' ||
                            auctionState?.highestBidderTeamId === managerTeam.id ||
                            managerTeam.budgetRemaining < nextBidAmount + categoryConfig.minIncrement ||
                            managerTeam.squadCount >= season.maxSquadSize
                          }
                          onClick={() =>
                            void handleBid(
                              managerTeam.id,
                              nextBidAmount + categoryConfig.minIncrement
                            )
                          }
                          className="min-h-[48px] rounded-xl border border-amber-400/50 bg-amber-500/15 px-4 text-sm font-bold text-amber-200 transition-colors hover:bg-amber-500/25 disabled:opacity-40"
                        >
                          + {t('জাম্প', 'Jump')}{' '}
                          {(nextBidAmount + categoryConfig.minIncrement).toLocaleString('en-US')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-amber-300">
                      {t(
                        'আপনার ইমেইলের সাথে এখনো কোনো টিম যুক্ত করা হয়নি।',
                        'No team is assigned to your account yet.'
                      )}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="mt-6 rounded-xl border border-slate-800 bg-[#070F1E]/70 p-8 text-center">
            <p className="text-base font-semibold text-slate-200">
              {t('বর্তমানে নিলাম মঞ্চে কোনো খেলোয়াড় নেই', 'No player is currently on the block')}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              {t(
                'নিলাম বা অফলাইন ডিরেক্ট ড্রাফটে কেনা সব খেলোয়াড়ের তালিকা নিচে টিম অনুযায়ী দেখা যাবে।',
                'All players sold or signed directly are shown by team below.'
              )}
            </p>
          </div>
        )}

        {/* Admin Auctioneer Controls */}
        {isAdmin && (
          <div className="mt-6 space-y-4 border-t border-slate-800 pt-5">
            <div className="flex flex-wrap items-center gap-2.5">
              {auctionState?.status === 'live' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void updateAuctionClockOrStatus({ seasonId: season.id, status: 'paused' })
                  }
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 text-xs font-semibold text-slate-100"
                >
                  <Pause className="h-4 w-4 text-amber-400" />
                  <span>{t('বিরতি (Pause)', 'Pause')}</span>
                </button>
              ) : (
                currentPlayer && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void updateAuctionClockOrStatus({
                        seasonId: season.id,
                        status: 'live',
                        extendSeconds: 20,
                      })
                    }
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 text-xs font-semibold text-slate-100"
                  >
                    <Play className="h-4 w-4 text-teal-400" />
                    <span>{t('চালু করুন', 'Resume')}</span>
                  </button>
                )
              )}

              {currentPlayer && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void updateAuctionClockOrStatus({
                        seasonId: season.id,
                        extendSeconds: 15,
                      })
                    }
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 text-xs font-semibold text-slate-200"
                  >
                    <Clock className="h-4 w-4 text-teal-300" />
                    <span>+15s</span>
                  </button>

                  <button
                    type="button"
                    disabled={busy || !auctionState?.highestBidderTeamId}
                    onClick={() => void handleResolve('sold')}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-amber-500 px-4 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
                  >
                    <span>SOLD</span>
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleResolve('unsold')}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 text-xs font-bold text-rose-200 hover:bg-rose-900/50 disabled:opacity-40"
                  >
                    <UserX className="h-4 w-4" />
                    <span>UNSOLD</span>
                  </button>
                </>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleUndo()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-700 px-3.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Undo</span>
              </button>
            </div>

            {/* Admin Manual Quick Bid on Behalf of Any Team */}
            {currentPlayer && auctionState?.status === 'live' && (
              <div>
                <div className="mb-2 text-xs font-medium text-slate-400">
                  {t(
                    `ম্যানেজার/টিম অনুযায়ী দ্রুত বিড (${nextBidAmount.toLocaleString('en-US')})`,
                    `Quick Bid by Team (${nextBidAmount.toLocaleString('en-US')})`
                  )}
                </div>
                <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-4">
                  {liveTeams.map((tm) => {
                    const canBid =
                      auctionState.highestBidderTeamId !== tm.id &&
                      tm.budgetRemaining >= nextBidAmount &&
                      tm.squadCount < season.maxSquadSize;
                    return (
                      <button
                        key={tm.id}
                        type="button"
                        disabled={busy || !canBid}
                        onClick={() => void handleBid(tm.id, nextBidAmount)}
                        className="flex min-h-[44px] items-center justify-between gap-2 rounded-xl border border-slate-700 bg-[#070F1E] px-3 py-2 text-left text-xs transition-colors hover:border-teal-400 disabled:opacity-40"
                      >
                        <span className="truncate font-bold text-slate-100">{tm.shortName}</span>
                        <span className="font-mono-num text-teal-300">
                          {tm.budgetRemaining.toLocaleString('en-US')}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 1-Click Direct / Offline Sell for current player */}
            {currentPlayer && (
              <div className="rounded-xl border border-slate-800 bg-[#070F1E]/75 p-3.5">
                <div className="mb-2 text-xs font-semibold text-teal-300">
                  {t(
                    'অফলাইন বা মৌখিক নিলামে সরাসরি টিমে বিক্রি করুন',
                    'Direct / Offline Instant Sell to Team'
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={directTeamId}
                    onChange={(e) => setDirectTeamId(e.target.value)}
                    className="min-h-[40px] flex-1 rounded-xl border border-slate-700 bg-[#0D1B2E] px-3 text-xs text-slate-100"
                  >
                    <option value="">{t('দল নির্বাচন করুন', 'Select Team')}</option>
                    {liveTeams.map((tm) => (
                      <option key={tm.id} value={tm.id}>
                        {tm.name} ({tm.shortName}) — {tm.budgetRemaining.toLocaleString('en-US')}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={0}
                    step={50}
                    value={directPrice}
                    onChange={(e) => setDirectPrice(Number(e.target.value))}
                    className="min-h-[40px] w-28 rounded-xl border border-slate-700 bg-[#0D1B2E] px-3 font-mono-num text-xs text-white"
                  />
                  <button
                    type="button"
                    disabled={busy || !directTeamId}
                    onClick={() => void handleDirectSellToTeam()}
                    className="min-h-[40px] rounded-xl bg-teal-600 px-4 text-xs font-bold text-white hover:bg-teal-500 disabled:opacity-40"
                  >
                    {t('সরাসরি বিক্রি সম্পন্ন', 'Assign Now')}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Clear Team-by-Team Acquired Players Breakdown + Sold Log */}
      <section className="broadcast-surface rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <Users className="h-5 w-5 text-teal-400" />
            <div>
              <h3 className="text-base font-bold text-slate-100">
                {t('কোন দল কোন খেলোয়াড় কিনেছে (টিম অনুযায়ী স্কোয়াড)', 'Team Acquisitions & Squads')}
              </h3>
              <p className="text-xs text-slate-400">
                {t(
                  'নিলাম ও সরাসরি ড্রাফটে দলভুক্ত প্রতিটি খেলোয়াড়ের তালিকা ও বিক্রয়মূল্য',
                  'Every player acquired via live auction or direct team signing'
                )}
              </p>
            </div>
          </div>

          <select
            value={selectedSquadTeamId}
            onChange={(e) => setSelectedSquadTeamId(e.target.value)}
            className="min-h-[38px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-xs text-slate-200"
          >
            <option value="all">
              {t('সব দল', 'All Teams')} ({liveTeams.length})
            </option>
            {liveTeams.map((tm) => (
              <option key={tm.id} value={tm.id}>
                {tm.name} ({tm.shortName})
              </option>
            ))}
          </select>
        </div>

        {/* Team Acquisition Cards */}
        <div className="grid gap-4 md:grid-cols-2">
          {visibleTeamSquads.map((team) => {
            const acquired = livePlayers
              .filter((p) => p.teamId === team.id)
              .sort((a, b) => (b.soldPrice || 0) - (a.soldPrice || 0));
            const showBudget = !isTeamManager || managerTeam?.id === team.id;

            return (
              <div
                key={team.id}
                className="rounded-xl border border-slate-800 bg-[#070F1E]/80 p-4 space-y-3"
                style={{ borderColor: `${team.primaryColor}40` }}
              >
                <div className="flex items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <FirestoreAvatar
                      photoId={team.logoPhotoId}
                      alt={team.name}
                      kind="team"
                      accentColor={team.primaryColor}
                      shortLabel={team.shortName}
                      sizeClass="h-10 w-10"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: team.primaryColor }}
                        />
                        <h4 className="truncate text-sm font-bold text-white">{team.name}</h4>
                        <span className="font-display text-xs text-amber-300">{team.shortName}</span>
                      </div>
                      <div className="font-mono-num text-[11px] text-slate-400">
                        {t('খেলোয়াড়:', 'Players:')} {acquired.length}/{season.maxSquadSize}
                      </div>
                    </div>
                  </div>

                  {showBudget && (
                    <div className="text-right">
                      <div className="text-[10px] text-slate-400">
                        {t('অবশিষ্ট বাজেট', 'Budget Left')}
                      </div>
                      <div className="font-mono-num text-sm font-bold text-teal-300">
                        {team.budgetRemaining.toLocaleString('en-US')}
                      </div>
                    </div>
                  )}
                </div>

                {acquired.length === 0 ? (
                  <p className="py-2 text-xs text-slate-500">
                    {t('এখনো কোনো খেলোয়াড় কেনা হয়নি।', 'No players acquired yet.')}
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                    {acquired.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-[#0D1B2E]/70 px-3 py-2 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <FirestoreAvatar photoId={p.photoId} alt={p.name} sizeClass="h-7 w-7" />
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-slate-100">
                              {p.name}
                              {p.jerseyNumber ? (
                                <span className="ml-1 font-mono-num text-[10px] text-teal-300">
                                  #{p.jerseyNumber}
                                </span>
                              ) : null}
                              {team.captainPlayerId === p.id ? ' (C)' : ''}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {p.playingRole}
                              {p.batch ? ` · ${t('সেশন:', 'Session:')} ${p.batch}` : ''} · {p.category}
                            </div>
                          </div>
                        </div>
                        <span className="font-mono-num shrink-0 font-bold text-amber-300">
                          {(p.soldPrice || 0) > 0
                            ? (p.soldPrice || 0).toLocaleString('en-US')
                            : 'Direct'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Completed Sold Players Summary Feed */}
        {soldPlayers.length > 0 && (
          <div className="border-t border-slate-800 pt-4">
            <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
              {t('সকল বিক্রিত / দলভুক্ত খেলোয়াড়', 'All Sold / Signed Players')} ({soldPlayers.length})
            </h4>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {soldPlayers.map((p) => {
                const buyer = p.teamId ? teamsById.get(p.teamId) : undefined;
                return (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#070F1E]/75 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-bold text-slate-100">{p.name}</div>
                      <div className="truncate text-[11px] text-slate-400">
                        {p.playingRole} · {p.category}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-semibold text-teal-300">
                        → {buyer?.shortName || buyer?.name || 'Team'}
                      </div>
                      <div className="font-mono-num text-[11px] font-bold text-amber-300">
                        {(p.soldPrice || 0) > 0
                          ? (p.soldPrice || 0).toLocaleString('en-US')
                          : 'Direct'}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Bottom Split: Queue (for Admin) + Bid Log */}
      <div className="grid gap-6 lg:grid-cols-12">
        {isAdmin && (
          <section className="broadcast-surface rounded-2xl p-5 lg:col-span-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-bold text-slate-100">
                {t('নিলাম কিউ', 'Auction Queue')} ({queuePlayers.length})
              </h3>
              <div className="flex items-center gap-2">
                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="min-h-[38px] rounded-xl border border-slate-700 bg-[#070F1E] px-3 text-xs text-slate-200"
                >
                  <option value="all">{t('সব ক্যাটাগরি', 'All Categories')}</option>
                  {season.categories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busy || queuePlayers.length === 0}
                  onClick={handlePickRandom}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-teal-600 px-3 text-xs font-semibold text-white hover:bg-teal-500 disabled:opacity-40"
                >
                  <Shuffle className="h-3.5 w-3.5" />
                  <span>{t('র‍্যান্ডম তুলুন', 'Random Pick')}</span>
                </button>
              </div>
            </div>

            <div className="mt-4 max-h-72 space-y-2 overflow-y-auto pr-1">
              {queuePlayers.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">
                  {t('এই ক্যাটাগরিতে আর খেলোয়াড় বাকি নেই।', 'No players remaining in this category.')}
                </p>
              ) : (
                queuePlayers.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#070F1E]/70 p-3"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-slate-100">
                        {p.name}
                        {p.jerseyNumber ? (
                          <span className="ml-1.5 font-mono-num text-xs text-teal-300">
                            #{p.jerseyNumber}
                          </span>
                        ) : null}
                      </div>
                      <div className="text-xs text-slate-400">
                        {p.batch ? `${t('সেশন:', 'Session:')} ${p.batch} · ` : ''}{p.playingRole} · Base{' '}
                        <span className="font-mono-num">{p.basePrice.toLocaleString('en-US')}</span>
                        {p.auctionStatus === 'unsold' && ' · Unsold'}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handlePutOnBlock(p)}
                      className="min-h-[36px] shrink-0 rounded-xl border border-teal-500/40 bg-teal-500/15 px-3 text-xs font-semibold text-teal-200 hover:bg-teal-500/25"
                    >
                      {t('নিলামে তুলুন', 'Put on Block')}
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        )}

        <section
          className={`broadcast-surface rounded-2xl p-5 ${
            isAdmin ? 'lg:col-span-6' : 'lg:col-span-12'
          }`}
        >
          <h3 className="text-base font-bold text-slate-100">
            {t('সাম্প্রতিক লাইভ বিড লগ', 'Recent Bid Log')}
          </h3>
          <div className="mt-4 space-y-2">
            {recentBids.length === 0 ? (
              <p className="text-xs text-slate-500">
                {t('এখনো কোনো বিড রেকর্ড হয়নি।', 'No bids recorded yet.')}
              </p>
            ) : (
              recentBids.slice(0, 8).map((b) => {
                const bidPlayer = livePlayers.find((p) => p.id === b.playerId);
                return (
                  <div
                    key={b.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#070F1E]/70 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-teal-300">{b.teamName}</span>
                      {bidPlayer && (
                        <span className="text-slate-400"> · {bidPlayer.name}</span>
                      )}
                    </div>
                    <span className="font-mono-num shrink-0 font-bold text-amber-300">
                      {b.amount.toLocaleString('en-US')}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
