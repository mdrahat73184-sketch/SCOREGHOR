import { Timestamp } from 'firebase/firestore';

export const SUPER_ADMIN_EMAIL = 'mdrahat73184@gmail.com';

export type StaffRoleType = 'super_admin' | 'admin' | 'moderator' | 'team_manager';
export type EffectiveRole = StaffRoleType | 'visitor';
export type SeasonStatus = 'upcoming' | 'auction' | 'live' | 'completed';

export interface PlayerCategoryConfig {
  id: string;
  name: string;
  basePrice: number;
  minIncrement: number;
}

export interface SeasonConfig {
  id: string;
  name: string;
  year: number;
  location?: string;
  logoPhotoId?: string;
  ownerUid?: string;
  status: SeasonStatus;
  oversPerInnings: number;
  winPoints?: number;
  drawPoints?: number;
  useCategories?: boolean;
  teamBudget: number;
  minSquadSize: number;
  maxSquadSize: number;
  categories: PlayerCategoryConfig[];
  groups: string[];
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface AppStateDoc {
  activeSeasonId: string;
  currentMatchId?: string;
  updatedAt?: Timestamp | Date | null;
}

export interface UserProfileDoc {
  uid: string;
  displayName: string;
  updatedAt?: Timestamp | Date | null;
}

export interface StaffRoleRecord {
  email: string;
  displayName: string;
  role: StaffRoleType;
  teamId?: string;
  seasonId?: string;
  assignedByEmail: string;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface ActivityLogEntry {
  id: string;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  createdAt?: Timestamp | Date | null;
}

export interface TeamRecord {
  id: string;
  seasonId: string;
  name: string;
  shortName: string;
  primaryColor: string;
  secondaryColor: string;
  logoPhotoId?: string;
  coverPhotoId?: string;
  captainPlayerId?: string;
  managerName?: string;
  groupName?: string;
  budgetTotal: number;
  budgetSpent: number;
  budgetRemaining: number;
  squadCount: number;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export type PlayingRole = 'Batsman' | 'Bowler' | 'All-Rounder' | 'Wicket-Keeper';
export type AuctionPlayerStatus = 'pending' | 'on_block' | 'sold' | 'unsold';

export interface TransferHistoryEntry {
  fromTeamId: string;
  toTeamId: string;
  fromTeamName: string;
  toTeamName: string;
  type: 'auction' | 'transfer' | 'release' | 'manual';
  price: number;
  dateIso: string;
}

export interface PlayerRecord {
  id: string;
  seasonId: string;
  name: string;
  batch: string;
  jerseyNumber?: string;
  playingRole: PlayingRole;
  battingStyle: string;
  bowlingStyle?: string;
  category: string;
  basePrice: number;
  soldPrice?: number;
  teamId?: string;
  auctionStatus: AuctionPlayerStatus;
  photoId?: string;
  transferHistory?: TransferHistoryEntry[];
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface PhotoDoc {
  dataUrl: string;
  mimeType: 'image/jpeg' | 'image/webp' | 'image/png';
  entityType: 'player' | 'team' | 'season';
  entityId: string;
  updatedAt?: Timestamp | Date | null;
}

export type AuctionStageStatus = 'idle' | 'live' | 'paused' | 'sold' | 'unsold';

export interface AuctionStateDoc {
  seasonId: string;
  status: AuctionStageStatus;
  currentPlayerId?: string;
  currentCategory?: string;
  currentBid: number;
  highestBidderTeamId?: string;
  highestBidderTeamName?: string;
  timerEndsAtMs?: number;
  roundNumber: number;
  lastResolution?: {
    playerId?: string;
    playerName: string;
    outcome: 'sold' | 'unsold';
    teamId?: string;
    teamName?: string;
    teamShortName?: string;
    teamColor?: string;
    price?: number;
    atMs: number;
  };
  updatedAt?: Timestamp | Date | null;
}

export interface AuctionBidRecord {
  id: string;
  playerId: string;
  teamId: string;
  teamName: string;
  amount: number;
  bidderEmail: string;
  createdAt?: Timestamp | Date | null;
}

export type AuctionBidDoc = AuctionBidRecord;

export type MatchStage = 'group' | 'qualifier' | 'eliminator' | 'semi' | 'final';
export type MatchStatus = 'scheduled' | 'toss' | 'live' | 'innings_break' | 'completed';

export interface InningsSummary {
  battingTeamId: string;
  bowlingTeamId: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  oversText: string;
  allOut: boolean;
  extras: number;
  strikerId?: string;
  nonStrikerId?: string;
  bowlerId?: string;
}

export interface MatchRecord {
  id: string;
  seasonId: string;
  matchNumber: number;
  stage: MatchStage;
  groupName?: string;
  teamAId: string;
  teamBId: string;
  scheduledAt?: string;
  venue?: string;
  oversLimit: number;
  status: MatchStatus;
  activeScorerUid?: string;
  activeScorerName?: string;
  tossWinnerTeamId?: string;
  tossDecision?: 'bat' | 'bowl';
  playingXI_A?: string[];
  playingXI_B?: string[];
  currentInnings?: 1 | 2;
  innings1Summary?: InningsSummary;
  innings2Summary?: InningsSummary;
  resultText?: string;
  winnerTeamId?: string;
  manOfTheMatchPlayerId?: string;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export type ExtrasType = 'none' | 'wide' | 'noball' | 'bye' | 'legbye';
export type DismissalType =
  | 'Bowled'
  | 'Caught'
  | 'LBW'
  | 'Run Out'
  | 'Stumped'
  | 'Hit Wicket'
  | 'Retired Hurt';

export interface BallEventRecord {
  id: string;
  inningsNumber: 1 | 2;
  overNumber: number;
  ballInOver: number;
  legalBallNumber: number;
  strikerId: string;
  nonStrikerId: string;
  bowlerId: string;
  runsBat: number;
  extrasType: ExtrasType;
  extrasRuns: number;
  totalRuns: number;
  isLegalDelivery: boolean;
  isWicket: boolean;
  dismissalType?: DismissalType;
  dismissedPlayerId?: string;
  fielderId?: string;
  isFour: boolean;
  isSix: boolean;
  createdByUid: string;
  createdAt?: Timestamp | Date | null;
}

export interface PointsStandingRow {
  teamId: string;
  teamName: string;
  shortName: string;
  primaryColor: string;
  groupName: string;
  played: number;
  won: number;
  lost: number;
  tiedOrNr: number;
  points: number;
  runsFor: number;
  ballsFaced: number;
  runsAgainst: number;
  ballsBowled: number;
  nrr: number;
}

export interface SeasonArchiveDoc {
  id: string;
  seasonName: string;
  year: number;
  championTeamId?: string;
  runnerUpTeamId?: string;
  mvpPlayerId?: string;
  orangeCapPlayerId?: string;
  purpleCapPlayerId?: string;
  standingsSnapshot: PointsStandingRow[];
  completedAt?: Timestamp | Date | null;
}

export interface PlayerAggregateStats {
  playerId: string;
  name: string;
  batch: string;
  jerseyNumber?: string;
  category: string;
  teamId: string;
  teamShortName: string;
  playingRole: PlayingRole;
  photoId?: string;
  matches: number;
  inningsBatted: number;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  thirties: number;
  fifties: number;
  highestScore: number;
  notOuts: number;
  strikeRate: number;
  average: number;
  wickets: number;
  ballsBowled: number;
  runsConceded: number;
  maidens: number;
  dotBallsBowled: number;
  economy: number;
  bestBowlingWickets: number;
  bestBowlingRuns: number;
  catches: number;
  stumpings: number;
  runOuts: number;
  catchesOrRunouts: number;
  mvpPoints: number;
}

export interface QuickMatchPlayer {
  id: string;
  name: string;
}

export interface QuickMatchRecord {
  id: string;
  ownerUid?: string;
  scorerName: string;
  title: string;
  venue?: string;
  oversLimit: number;
  teamAName: string;
  teamAShort: string;
  teamAColor: string;
  teamBName: string;
  teamBShort: string;
  teamBColor: string;
  teamAPlayers: QuickMatchPlayer[];
  teamBPlayers: QuickMatchPlayer[];
  tossWinner: 'A' | 'B';
  tossDecision: 'bat' | 'bowl';
  status: 'live' | 'innings_break' | 'completed';
  currentInnings: 1 | 2;
  strikerId?: string;
  nonStrikerId?: string;
  bowlerId?: string;
  balls: BallEventRecord[];
  winnerSide?: 'A' | 'B' | 'tie';
  resultText?: string;
  motmName?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export type VisitorTab = 'live' | 'fixtures' | 'stats' | 'teams' | 'players' | 'auction';

export const ROLE_LABELS_BN: Record<EffectiveRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  moderator: 'স্কোরার (Scorer)',
  team_manager: 'Team Manager',
  visitor: 'Visitor',
};

export const ROLE_LABELS_EN: Record<EffectiveRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  moderator: 'Scorer',
  team_manager: 'Team Manager',
  visitor: 'Visitor',
};

export const SEASON_STATUS_BN: Record<SeasonStatus, string> = {
  upcoming: 'আসন্ন',
  auction: 'নিলাম চলমান',
  live: 'টুর্নামেন্ট চলমান',
  completed: 'সমাপ্ত',
};

export const SEASON_STATUS_EN: Record<SeasonStatus, string> = {
  upcoming: 'Upcoming',
  auction: 'Auction Live',
  live: 'Tournament Live',
  completed: 'Completed',
};

export const MATCH_STAGE_BN: Record<MatchStage, string> = {
  group: 'Group Stage',
  qualifier: 'Qualifier',
  eliminator: 'Eliminator',
  semi: 'Semi-Final',
  final: 'Final',
};

export const PLAYING_ROLE_BN: Record<PlayingRole, string> = {
  Batsman: 'ব্যাটার (Batsman)',
  Bowler: 'বোলার (Bowler)',
  'All-Rounder': 'অলরাউন্ডার (All-Rounder)',
  'Wicket-Keeper': 'উইকেটকিপার (Wicket-Keeper)',
};

export const DEFAULT_CATEGORIES: PlayerCategoryConfig[] = [
  { id: 'cat_iconic', name: 'Iconic', basePrice: 5000, minIncrement: 500 },
  { id: 'cat_a', name: 'Category A', basePrice: 3500, minIncrement: 300 },
  { id: 'cat_b', name: 'Category B', basePrice: 2500, minIncrement: 250 },
  { id: 'cat_c', name: 'Category C', basePrice: 1800, minIncrement: 200 },
  { id: 'cat_d', name: 'Category D', basePrice: 1200, minIncrement: 100 },
  { id: 'cat_e', name: 'Category E', basePrice: 800, minIncrement: 100 },
];

export const EMAIL_REGEX = /^[^/\s@]+@[^/\s@]+\.[^/\s@]+$/;
export const ID_REGEX = /^[a-zA-Z0-9_-]+$/;
