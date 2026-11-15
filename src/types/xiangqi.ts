export type Camp = 'red' | 'black';

export type PieceType =
  | 'general'
  | 'advisor'
  | 'elephant'
  | 'horse'
  | 'rook'
  | 'cannon'
  | 'pawn';

export interface Piece {
  id: string;
  camp: Camp;
  type: PieceType;
  row: number; // 0 (Black top) .. 9 (Red bottom)
  col: number; // 0 (left) .. 8 (right)
}

export type AppTheme = 'eyecare' | 'light' | 'dark';
export type PieceCraftStyle = 'boxwood-ebony' | 'ebony-gilt' | 'jade-white';
export type BoardMaterial = 'xuanpaper' | 'nanmu' | 'qinghua';
export type MobileTab = 'play' | 'opening' | 'challenge' | 'studio';

export type DifficultyLevel = 'novice' | 'casual' | 'club' | 'provincial' | 'master' | 'grandmaster';
export type PlayOpponentMode = 'ai' | 'local-pvp';
export type HandicapMode = 'none' | 'yield-first' | 'left-horse' | 'double-horse';
export type ClockPresetId = 'none' | 'blitz-5-3' | 'rapid-10-5' | 'classical-20-10';

export type MoveQuality = 'brilliant' | 'good' | 'neutral' | 'inaccuracy' | 'mistake' | 'blunder';
export type GamePhase = 'opening' | 'middlegame' | 'endgame';
export type RepetitionActionType = 'check' | 'chase' | 'idle';

export interface MoveRepetitionTag {
  camp: Camp;
  posKey: string;
  action: RepetitionActionType;
  chasedKeys: string[];
}

export interface MoveRecord {
  id: string;
  ply: number;
  camp: Camp;
  fromRow: number;
  fromCol: number;
  toRow: number;
  toCol: number;
  iccs: string;
  notation: string; // 中文纵线记谱，如 "炮二平五"
  captured: Piece | null;
  isCheck: boolean;
  fenAfter: string;
  evalAfter?: number; // centipawns from Red perspective
  winRateRed?: number; // 0..100
  quality?: MoveQuality;
  deltaCp?: number;
  bestMoveIccs?: string;
  bestMoveNotation?: string;
  phase?: GamePhase;
  coachComment?: string;
  comment?: string;
}

export interface PvLine {
  rank: number;
  scoreCp: number;
  winRateRed: number;
  movesIccs: string[];
  movesNotation: string[];
}

export interface EngineEvaluation {
  fen: string;
  depth: number;
  nodes: number;
  timeMs: number;
  scoreCp: number; // Red-relative centipawns
  winRateRed: number; // 0..100
  bestMoveIccs: string | null;
  bestMoveNotation: string | null;
  threatMoveIccs: string | null;
  threatMoveNotation: string | null;
  pvs: PvLine[];
  mateIn?: number | null;
}

export interface GameReviewSummary {
  redAccuracy: number;
  blackAccuracy: number;
  brilliantCount: { red: number; black: number };
  goodCount: { red: number; black: number };
  mistakeCount: { red: number; black: number };
  blunderCount: { red: number; black: number };
  keyTurningPly: number | null;
}

export interface GameEndState {
  winner: Camp | 'draw';
  reason:
    | 'checkmate'
    | 'stalemate'
    | 'perpetual-check'
    | 'perpetual-chase'
    | 'perpetual-combined'
    | 'resign'
    | 'timeout'
    | 'draw-agreement'
    | 'draw-repetition'
    | 'draw-60-moves'
    | 'draw-insufficient';
  label: string;
  detail: string;
}

export interface SandboxBranch {
  branchStartPly: number;
  baseFen: string;
  moves: MoveRecord[];
  activePly: number;
}

export interface PuzzleChallenge {
  id: string;
  title: string;
  source: string; // e.g., 《适情雅趣》, 《百局象棋谱》, 基础杀法
  category: 'ancient' | 'tactics';
  difficulty: '进阶' | '高难' | '绝杀';
  stars: 1 | 2 | 3;
  fen: string;
  hintIdea: string;
  expectedSteps: number;
  solutionIccs: string[];
  responses?: Record<string, string>;
}

export interface MistakePuzzleItem {
  id: string;
  title: string;
  createdAt: number;
  fen: string;
  camp: Camp;
  ply: number;
  badMoveIccs: string;
  badMoveNotation: string;
  bestMoveIccs: string;
  bestMoveNotation: string;
  lossCp: number;
  coachComment?: string;
  solved: boolean;
  reviewBox?: 0 | 1 | 2 | 3;
  lastReviewedAt?: number;
  nextReviewAt?: number;
}

export interface OpeningNode {
  iccs: string;
  notation: string;
  comment: string;
}

export interface OpeningRepertoire {
  id: string;
  name: string;
  category: '中炮体系' | '顺逆列炮' | '柔缓布局';
  difficulty: '入门' | '进阶' | '高阶';
  summary: string;
  moves: OpeningNode[];
}

export interface SavedGameItem {
  id: string;
  title: string;
  source: 'study' | 'play' | 'studio' | 'import';
  createdAt: number;
  baseFen: string;
  movesIccs: string[];
  redName: string;
  blackName: string;
  pgnText?: string;
}

export interface RankTier {
  id: string;
  name: string;
  shortName: string;
  minElo: number;
  maxElo: number;
  recommendedDifficulty: DifficultyLevel;
}

export interface RankProfile {
  elo: number;
  peakElo: number;
  rankedGames: number;
  wins: number;
  losses: number;
  draws: number;
  winStreak: number;
  promotionReadyTierId: string | null;
  lastDelta: number | null;
  promotedHistory: { rankName: string; achievedAt: number }[];
}

export interface DailyChallengeRecord {
  steps: number;
  parSteps: number;
  solvedAt: number;
  percentile: number;
}

export interface DailyChallengeState {
  solvedDates: Record<string, DailyChallengeRecord>;
  currentStreak: number;
  bestStreak: number;
}

export interface HighlightMoment {
  id: string;
  ply: number;
  camp: Camp;
  notation: string;
  type: 'turnaround' | 'sacrifice' | 'check-chain' | 'checkmate';
  title: string;
  subtitle: string;
  scoreSwingCp: number;
  fenAfter: string;
}

export type CoachPersona = 'sharp' | 'classic' | 'off';

export interface ChessStyleAxes {
  aggression: number; // 0 (D 稳守) .. 100 (A 猛攻)
  tactical: number; // 0 (S 阵地) .. 100 (T 杀伐)
  risk: number; // 0 (C 精密) .. 100 (R 冒险)
  pace: number; // 0 (M 深思) .. 100 (F 闪电)
}

export interface ChessStyleProfile {
  axes: ChessStyleAxes;
  gamesSampled: number;
  quizCompleted: boolean;
  updatedAt: number;
}

export interface UserProgress {
  solvedPuzzles: Record<string, { bestMoves: number; solvedAt: number }>;
  openingDrills: Record<string, { bestAccuracy: number; completedAt: number }>;
  onboardingCompleted: Record<string, { attempts: number; completedAt: number }>;
  savedGames: SavedGameItem[];
  mistakeBook: MistakePuzzleItem[];
  rankProfile: RankProfile;
  dailyChallenge: DailyChallengeState;
  styleProfile: ChessStyleProfile;
  firstRunBannerDismissed?: boolean;
  onboardingTriageCompleted?: boolean;
  puzzleStreakBest?: number;
  lastStreakScore?: number;
  reviewCompletedCount?: number;
}

export interface UserPreferences {
  theme: AppTheme;
  pieceCraft: PieceCraftStyle;
  boardMaterial: BoardMaterial;
  soundEnabled: boolean;
  voiceEnabled: boolean;
  inkEffectsEnabled: boolean;
  hapticsEnabled: boolean;
  confirmMove: boolean;
  showCoordinates: boolean;
  analysisEnabled: boolean;
  showThreatArrow: boolean;
  radarEnabled: boolean;
  blunderGuardEnabled?: boolean;
  zenModeEnabled?: boolean;
  aiBanterEnabled?: boolean;
  coachPersona: CoachPersona;
  difficulty: DifficultyLevel;
  clockPreset: ClockPresetId;
}

export type AccountAuthMethod = 'phone' | 'email' | 'desktop-qr';
export type MembershipTier = 'free' | 'pro';
export type BillingCycle = 'monthly' | 'yearly';
export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'conflict' | 'offline';
export type DevicePlatform = 'web' | 'desktop-mac' | 'desktop-win' | 'mobile';

export interface LinkedDevice {
  id: string;
  name: string;
  platform: DevicePlatform;
  appLabel: string;
  lastActiveAt: number;
  isCurrent: boolean;
  locationHint: string;
}

export interface AccountProfile {
  uid: string;
  nickname: string;
  sealChar: string;
  authMethod: AccountAuthMethod;
  identifierMask: string;
  createdAt: number;
}

export interface MembershipState {
  tier: MembershipTier;
  billingCycle: BillingCycle;
  expiresAt: number | null;
  redeemedCodes: string[];
}

export interface SyncConflictPreview {
  sourceDeviceName: string;
  remoteElo: number;
  remoteSavedGamesCount: number;
  remoteSolvedPuzzlesCount: number;
  detectedAt: number;
}

export interface CloudSyncState {
  status: SyncStatus;
  lastSyncedAt: number | null;
  pendingChangesCount: number;
  syncPrefsToCloud: boolean;
  devices: LinkedDevice[];
  conflict: SyncConflictPreview | null;
}

export interface AccountSessionState {
  isLoggedIn: boolean;
  profile: AccountProfile | null;
  membership: MembershipState;
  sync: CloudSyncState;
}

