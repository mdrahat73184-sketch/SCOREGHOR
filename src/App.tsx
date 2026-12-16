import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  Calendar,
  Gavel,
  Home,
  Languages,
  Radio,
  Shield,
  Trophy,
  UserCheck,
  Users,
  Zap,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomeHub } from './components/HomeHub';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { QuickMatchModal } from './components/QuickMatchModal';
import { StaffLoginModal } from './components/StaffLoginModal';
import { StaffPanel } from './components/StaffPanel';
import { VisitorView } from './components/VisitorView';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import scoreghorLogo from './assets/images/scoreghor_logo_1797352743232.jpg';
import { db, handleFirestoreError, OperationType } from './lib/firebase';
import { fetchAllSeasonBalls, fetchSeasonArchives, fetchSeasonMatches } from './services/matchService';
import { subscribePublicQuickMatches } from './services/quickMatchService';
import { fetchAppState, fetchSeasons } from './services/staffService';
import { fetchSeasonPlayers, fetchSeasonTeams } from './services/teamPlayerService';
import {
  AppStateDoc,
  BallEventRecord,
  MatchRecord,
  PlayerRecord,
  QuickMatchRecord,
  SeasonArchiveDoc,
  SeasonConfig,
  TeamRecord,
  VisitorTab,
} from './types/npl';
import { computePointsAndPlayerStats } from './utils/cricketStats';

type ViewScreen = 'home' | 'tournament' | 'staff';

const Shell: React.FC = () => {
  const { user, effectiveDisplayName } = useAuth();
  const { lang, toggleLang, t } = useLanguage();

  const [viewScreen, setViewScreen] = useState<ViewScreen>('home');
  const [activeTab, setActiveTab] = useState<VisitorTab>('live');
  const [selectedSeasonId, setSelectedSeasonId] = useState<string | null>(null);
  const [staffCreateMode, setStaffCreateMode] = useState(false);

  const [loginOpen, setLoginOpen] = useState(false);
  const [quickMatchOpen, setQuickMatchOpen] = useState(false);
  const [activeQuickMatch, setActiveQuickMatch] = useState<QuickMatchRecord | null>(null);

  const [appState, setAppState] = useState<AppStateDoc | null>(null);
  const [seasons, setSeasons] = useState<SeasonConfig[]>([]);
  const [quickMatches, setQuickMatches] = useState<QuickMatchRecord[]>([]);
  const [teams, setTeams] = useState<TeamRecord[]>([]);
  const [players, setPlayers] = useState<PlayerRecord[]>([]);
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [ballsByMatch, setBallsByMatch] = useState<Map<string, BallEventRecord[]>>(new Map());
  const [archives, setArchives] = useState<SeasonArchiveDoc[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  const navItems: {
    id: VisitorTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = useMemo(
    () => [
      { id: 'live', label: t('লাইভ হাব', 'Live Hub'), icon: Radio },
      { id: 'fixtures', label: t('সূচি', 'Fixtures'), icon: Calendar },
      { id: 'stats', label: t('পয়েন্ট', 'Points'), icon: Trophy },
      { id: 'teams', label: t('দল', 'Teams'), icon: Users },
      { id: 'players', label: t('খেলোয়াড়', 'Players'), icon: UserCheck },
      { id: 'auction', label: t('নিলাম', 'Auction'), icon: Gavel },
    ],
    [t]
  );

  // Real-time listeners for appState, seasons, archives, and quickMatches
  useEffect(() => {
    const unsubAppState = onSnapshot(
      doc(db, 'appState', 'current'),
      (snap) => {
        if (snap.exists()) {
          setAppState(snap.data() as AppStateDoc);
        } else {
          setAppState(null);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, 'appState/current')
    );

    const unsubSeasons = onSnapshot(
      query(collection(db, 'seasons'), limit(30)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<SeasonConfig, 'id'>) }))
          .sort((a, b) => b.year - a.year);
        setSeasons(list);
        setLoadingData(false);
      },
      (err) => {
        setLoadingData(false);
        handleFirestoreError(err, OperationType.LIST, 'seasons');
      }
    );

    const unsubArchives = onSnapshot(
      query(collection(db, 'seasonArchives'), limit(20)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<SeasonArchiveDoc, 'id'>) }))
          .sort((a, b) => b.year - a.year);
        setArchives(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'seasonArchives')
    );

    const unsubQuick = subscribePublicQuickMatches((list) => {
      setQuickMatches(list);
    });

    return () => {
      unsubAppState();
      unsubSeasons();
      unsubArchives();
      unsubQuick();
    };
  }, []);

  const activeSeason = useMemo(() => {
    if (!seasons.length) return null;
    if (selectedSeasonId) {
      const picked = seasons.find((s) => s.id === selectedSeasonId);
      if (picked) return picked;
    }
    if (appState?.activeSeasonId) {
      return seasons.find((s) => s.id === appState.activeSeasonId) || seasons[0];
    }
    return seasons[0];
  }, [seasons, selectedSeasonId, appState?.activeSeasonId]);

  const activeSeasonId = activeSeason?.id || '';
  const featuredMatchId = appState?.currentMatchId;

  // Real-time listeners for teams, players, and matches of the active/selected tournament
  useEffect(() => {
    if (!activeSeasonId) {
      setTeams([]);
      setPlayers([]);
      setMatches([]);
      setBallsByMatch(new Map());
      return;
    }

    const unsubTeams = onSnapshot(
      query(collection(db, 'teams'), where('seasonId', '==', activeSeasonId), limit(50)),
      (snap) => {
        setTeams(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<TeamRecord, 'id'>) }))
            .sort((a, b) => a.name.localeCompare(b.name))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'teams')
    );

    const unsubPlayers = onSnapshot(
      query(collection(db, 'players'), where('seasonId', '==', activeSeasonId), limit(300)),
      (snap) => {
        setPlayers(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<PlayerRecord, 'id'>) }))
            .sort((a, b) => a.name.localeCompare(b.name))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'players')
    );

    const unsubMatches = onSnapshot(
      query(collection(db, 'matches'), where('seasonId', '==', activeSeasonId), limit(150)),
      (snap) => {
        setMatches(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<MatchRecord, 'id'>) }))
            .sort((a, b) => a.matchNumber - b.matchNumber)
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'matches')
    );

    return () => {
      unsubTeams();
      unsubPlayers();
      unsubMatches();
    };
  }, [activeSeasonId]);

  // Real-time ball-by-ball listeners for all started/completed matches so Points & Stats stay live
  const activeMatchKey = useMemo(
    () =>
      matches
        .filter((m) => m.status !== 'scheduled')
        .map((m) => m.id)
        .join(','),
    [matches]
  );

  useEffect(() => {
    const ids = activeMatchKey ? activeMatchKey.split(',').filter(Boolean) : [];
    if (ids.length === 0) {
      setBallsByMatch(new Map());
      return;
    }

    const idSet = new Set(ids);
    setBallsByMatch((prev) => {
      const next = new Map(prev);
      for (const k of next.keys()) {
        if (!idSet.has(k)) next.delete(k);
      }
      return next;
    });

    const unsubs = ids.map((matchId) => {
      const path = `matches/${matchId}/balls`;
      return onSnapshot(
        query(collection(db, 'matches', matchId, 'balls'), orderBy('createdAt', 'asc'), limit(600)),
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<BallEventRecord, 'id'>),
          }));
          setBallsByMatch((prev) => {
            const next = new Map(prev);
            next.set(matchId, list);
            return next;
          });
        },
        (err) => handleFirestoreError(err, OperationType.LIST, path)
      );
    });

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [activeMatchKey]);

  const loadPublicSeasonData = useCallback(async () => {
    try {
      const [latestState, allSeasons, archiveList] = await Promise.all([
        fetchAppState(),
        fetchSeasons(),
        fetchSeasonArchives(),
      ]);
      setAppState(latestState);
      setSeasons(allSeasons);
      setArchives(archiveList);
      const targetId = selectedSeasonId || latestState?.activeSeasonId;
      const chosenSeason = targetId
        ? allSeasons.find((s) => s.id === targetId) || allSeasons[0] || null
        : allSeasons[0] || null;
      if (chosenSeason) {
        const [tList, pList, mList] = await Promise.all([
          fetchSeasonTeams(chosenSeason.id),
          fetchSeasonPlayers(chosenSeason.id),
          fetchSeasonMatches(chosenSeason.id),
        ]);
        setTeams(tList);
        setPlayers(pList);
        setMatches(mList);
        const ballsMap = await fetchAllSeasonBalls(mList);
        setBallsByMatch(ballsMap);
      }
    } finally {
      setLoadingData(false);
    }
  }, [selectedSeasonId]);

  useEffect(() => {
    if (!user && viewScreen === 'staff') {
      setViewScreen('home');
    }
  }, [user, viewScreen]);

  const { standings, playerStats } = useMemo(
    () =>
      computePointsAndPlayerStats({
        teams,
        players,
        matches,
        ballsByMatch,
        winPoints: activeSeason?.winPoints ?? 3,
        drawPoints: activeSeason?.drawPoints ?? 1,
      }),
    [teams, players, matches, ballsByMatch, activeSeason?.winPoints, activeSeason?.drawPoints]
  );

  const handleOpenTournamentVisitor = (seasonId: string) => {
    setSelectedSeasonId(seasonId);
    setActiveTab('live');
    setViewScreen('tournament');
  };

  const handleOpenQuickMatch = (qm: QuickMatchRecord | null) => {
    setActiveQuickMatch(qm);
    setQuickMatchOpen(true);
  };

  const handleCreateNewTournament = () => {
    setStaffCreateMode(true);
    setViewScreen('staff');
  };

  const handleOpenTournamentStaff = (seasonId: string) => {
    setSelectedSeasonId(seasonId);
    setStaffCreateMode(false);
    setViewScreen('staff');
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#070F1E] text-slate-100">
      {/* Top Bar */}
      <header className="broadcast-glass sticky top-0 z-40 h-14 w-full border-b border-slate-800/80">
        <div className="mx-auto flex h-full w-full max-w-6xl items-center justify-between gap-2 px-3 sm:px-4 md:gap-4 md:px-6">
          <button
            type="button"
            onClick={() => setViewScreen('home')}
            className="flex min-w-0 shrink-0 items-center gap-2 font-display text-base font-bold tracking-wide text-white whitespace-nowrap focus-visible:outline-2 focus-visible:outline-teal-400 sm:text-lg"
          >
            <img
              src={scoreghorLogo}
              alt="ScoreGhor Logo"
              referrerPolicy="no-referrer"
              className="h-8 w-8 shrink-0 rounded-lg border border-amber-400/40 object-cover"
            />
            <span>
              SCORE<span className="text-amber-400">GHOR</span>
            </span>
          </button>

          {/* Desktop Navigation */}
          <nav
            className="hidden min-w-0 items-center gap-4 md:flex"
            aria-label={t('প্রধান নেভিগেশন', 'Primary Navigation')}
          >
            <button
              type="button"
              onClick={() => setViewScreen('home')}
              className={`inline-flex min-h-[40px] items-center gap-1.5 border-b-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                viewScreen === 'home'
                  ? 'border-teal-400 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              <Home className="h-3.5 w-3.5" />
              <span>{t('হোম', 'Home')}</span>
            </button>
            {viewScreen === 'tournament' &&
              navItems.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`min-h-[40px] border-b-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'border-teal-400 text-white'
                        : 'border-transparent text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
          </nav>

          {/* Right Controls */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => handleOpenQuickMatch(null)}
              className="hidden min-h-[36px] items-center gap-1 rounded-xl border border-teal-500/40 bg-teal-500/15 px-2.5 text-xs font-semibold text-teal-200 transition-colors hover:bg-teal-500/25 sm:inline-flex whitespace-nowrap"
            >
              <Zap className="h-3.5 w-3.5 text-amber-300" />
              <span>{t('কুইক ম্যাচ', 'Quick Match')}</span>
            </button>
            <button
              type="button"
              onClick={toggleLang}
              title={t('Switch to English', 'বাংলায় দেখুন')}
              aria-label={t('ভাষা পরিবর্তন করুন', 'Switch language')}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-700 bg-[#070F1E]/80 px-2 text-xs font-bold text-slate-200 transition-colors hover:border-teal-400 hover:text-teal-300 whitespace-nowrap sm:px-2.5"
            >
              <Languages className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
              <span>{lang === 'bn' ? 'EN' : 'বাং'}</span>
            </button>
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setLoginOpen(true)}
              className={`inline-flex min-h-[36px] max-w-[140px] items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 sm:max-w-[180px] sm:px-3 ${
                user
                  ? 'bg-teal-600 text-white hover:bg-teal-500'
                  : 'border border-amber-400/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
              }`}
            >
              <Shield className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {user
                  ? effectiveDisplayName || user.displayName || t('অ্যাকাউন্ট', 'Account')
                  : t('লগইন', 'Login')}
              </span>
            </button>
          </div>
        </div>
      </header>

      <main className="w-full min-w-0">
        {viewScreen === 'home' && (
          <HomeHub
            seasons={seasons}
            quickMatches={quickMatches}
            loadingData={loadingData}
            onSelectTournament={handleOpenTournamentVisitor}
            onOpenQuickMatch={handleOpenQuickMatch}
            onOpenLogin={() => setLoginOpen(true)}
          />
        )}

        {viewScreen === 'tournament' && (
          <VisitorView
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            activeSeason={activeSeason}
            featuredMatchId={featuredMatchId}
            teams={teams}
            players={players}
            matches={matches}
            standings={standings}
            playerStats={playerStats}
            archives={archives}
            loadingData={loadingData}
            onOpenLogin={() => setLoginOpen(true)}
            onBackToHome={() => setViewScreen('home')}
          />
        )}

        {viewScreen === 'staff' && user && (
          <StaffPanel
            activeSeason={activeSeason}
            seasons={seasons}
            teams={teams}
            players={players}
            matches={matches}
            standings={standings}
            playerStats={playerStats}
            initialCreateTournament={staffCreateMode}
            onClearCreateIntent={() => setStaffCreateMode(false)}
            onSelectSeasonId={(id) => setSelectedSeasonId(id)}
            onRefreshPublicData={loadPublicSeasonData}
            onBackToVisitor={() =>
              setViewScreen(activeSeason ? 'tournament' : 'home')
            }
          />
        )}
      </main>

      {/* Developer Signature Footer */}
      <footer className="mx-auto w-full max-w-6xl px-4 pb-20 pt-6 md:px-6 md:pb-8">
        <div className="h-px w-full bg-gradient-to-r from-transparent via-slate-800 to-transparent" />
        <div className="mt-4 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-center text-xs text-slate-500">
          <span className="font-display tracking-widest text-slate-400">
            SCORE<span className="text-amber-400/80">GHOR</span>
          </span>
          <span aria-hidden="true" className="text-slate-700">·</span>
          <span>{t('ডিজাইন ও ডেভেলপমেন্ট', 'Crafted by')}</span>
          <a
            href="https://www.facebook.com/ri.rahat.2003"
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t('ডেভেলপার RI-এর ফেসবুক প্রোফাইল', 'Developer RI Facebook profile')}
            className="group relative inline-flex items-baseline gap-1 font-display text-sm font-bold tracking-[0.2em] text-slate-200 transition-colors hover:text-amber-300"
          >
            <span>RI</span>
            <span
              aria-hidden="true"
              className="absolute -bottom-0.5 left-0 right-0 h-[1.5px] rounded-full bg-gradient-to-r from-amber-400 via-teal-400 to-amber-400 opacity-75 transition-all group-hover:opacity-100"
            />
          </a>
        </div>
      </footer>

      {/* Mobile Bottom Navigation */}
      {viewScreen === 'tournament' && (
        <nav
          aria-label={t('মোবাইল নেভিগেশন', 'Mobile Navigation')}
          className="broadcast-glass pb-safe fixed bottom-0 left-0 right-0 z-40 border-t border-slate-800 md:hidden"
        >
          <div className="grid h-16 grid-cols-6 items-center">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex h-full flex-col items-center justify-center gap-1 transition-colors ${
                    isActive ? 'text-teal-300' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  <span className="text-[10px] font-medium whitespace-nowrap">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {viewScreen === 'home' && (
        <nav
          aria-label={t('মোবাইল নেভিগেশন', 'Mobile Navigation')}
          className="broadcast-glass pb-safe fixed bottom-0 left-0 right-0 z-40 border-t border-slate-800 md:hidden"
        >
          <div className="grid h-14 grid-cols-3 items-center">
            <button
              type="button"
              onClick={() => setViewScreen('home')}
              className="flex h-full flex-col items-center justify-center gap-0.5 text-teal-300"
            >
              <Home className="h-4 w-4" aria-hidden="true" />
              <span className="text-[10px] font-semibold">{t('হোম', 'Home')}</span>
            </button>
            <button
              type="button"
              onClick={() => handleOpenQuickMatch(null)}
              className="flex h-full flex-col items-center justify-center gap-0.5 text-slate-300 hover:text-amber-300"
            >
              <Zap className="h-4 w-4 text-amber-300" aria-hidden="true" />
              <span className="text-[10px] font-semibold">{t('কুইক ম্যাচ', 'Quick Match')}</span>
            </button>
            <button
              type="button"
              onClick={() => setLoginOpen(true)}
              className="flex h-full flex-col items-center justify-center gap-0.5 text-slate-300 hover:text-teal-300"
            >
              <Shield className="h-4 w-4 text-teal-400" aria-hidden="true" />
              <span className="text-[10px] font-semibold">
                {user ? t('ম্যানেজ', 'Manage') : t('লগইন', 'Login')}
              </span>
            </button>
          </div>
        </nav>
      )}

      <StaffLoginModal
        isOpen={loginOpen}
        seasons={seasons}
        onClose={() => setLoginOpen(false)}
        onCreateNewTournament={handleCreateNewTournament}
        onOpenTournament={handleOpenTournamentStaff}
      />

      <QuickMatchModal
        isOpen={quickMatchOpen}
        initialMatch={activeQuickMatch}
        onClose={() => {
          setQuickMatchOpen(false);
          setActiveQuickMatch(null);
        }}
        onSaved={(qm) => {
          setActiveQuickMatch(qm);
        }}
      />

      <OfflineIndicator />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <LanguageProvider>
        <AuthProvider>
          <Shell />
        </AuthProvider>
      </LanguageProvider>
    </ErrorBoundary>
  );
}
