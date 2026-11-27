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
export type XiangqiThemeId = 'xuan-rosewood' | 'imperial-lacquer' | 'song-celadon';
export type XiangqiFontScheme = 'kaiti-serif' | 'calligraphy-brush' | 'seal-script';
export type BoardEffectsLevel = 'full' | 'light';
export type MobileTab = 'play' | 'opening' | 'challenge' | 'studio';

export type DifficultyLevel =
  | 'am-1'
  | 'am-2'
  | 'am-3'
  | 'am-4'
  | 'am-5'
  | 'am-6'
  | 'am-7'
  | 'am-8'
  | 'am-9'
  | 'pro-1'
  | 'pro-2'
  | 'pro-3';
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

export type SavedGameCategory = 'modern' | 'ancient' | 'endgame' | 'opening' | 'saved' | 'cloud';

export interface CustomArchiveFolder {
  id: string;
  name: string;
  createdAt: number;
}

export interface SavedGameItem {
  id: string;
  title: string;
  source: 'study' | 'play' | 'studio' | 'import' | 'desktop' | 'cloud';
  createdAt: number;
  baseFen: string;
  movesIccs: string[];
  redName: string;
  blackName: string;
  pgnText?: string;
  starred?: boolean;
  cloudCatalogId?: string;
  syncedAt?: number;
  category?: SavedGameCategory;
  event?: string;
  result?: 'red' | 'black' | 'draw' | 'ongoing';
  folderId?: string;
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
  quickAssessmentCompletedAt?: number | null;
  quickAssessmentBestScore?: number;
  quickAssessmentLastElo?: number;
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

export type TacticCategory = 'rook' | 'horse' | 'cannon' | 'pawn-king';

export interface TacticEncyclopediaItem {
  id: string;
  name: string;
  category: TacticCategory;
  categoryLabel: string;
  mnemonic: string; // 一句顺口溜/口诀
  keyRoles: string; // 关键子力配合要点
  fen: string;
  demoIccs: string[]; // 标准演示着法序列（含黑方应对）
  demoNotes: string[]; // 对应每一步白话讲解
  drillHint: string;
  expectedSteps: number; // 红方需走的破局步数
  solutionIccs: string[]; // 红黑交互破杀正解序列
}

export type EndgameCategory = 'pawn' | 'horse' | 'cannon' | 'rook';

export interface EndgameTheoryItem {
  id: string;
  title: string;
  category: EndgameCategory;
  categoryLabel: string;
  goal: 'win' | 'draw';
  goalLabel: string;
  maxSteps: number; // 红方限着回合数（半回合按红方走棋数计）
  keyPrinciple: string;
  fen: string;
  openingHintIccs?: string;
}

export type BlindfoldModeType = 'read-target' | 'full-blind';

export interface BlindfoldDrillItem {
  id: string;
  title: string;
  mode: BlindfoldModeType;
  difficulty: '初阶' | '进阶' | '高阶';
  description: string;
  baseFen: string;
  sequenceIccs: string[]; // 前置推演着法流（读谱心算模式展示并让学员脑内推演；全盲模式做起点）
  promptText: string;
  targetPieceLabel?: string; // 读谱心算模式：询问某子最终落点或下一步杀招
  expectedTargetCoord?: { row: number; col: number }; // 读谱心算：点选落点校验
  solutionIccs?: string[]; // 全盲连续走子校验序列
}

export interface ParsedStudyNode {
  id: string;
  parentId: string | null;
  childrenIds: string[];
  ply: number;
  camp: Camp;
  iccs: string;
  notation: string;
  fenAfter: string;
  comment?: string;
  variationLabel?: string;
}

export interface ParsedBranchPgnResult {
  baseFen: string;
  rootId: string;
  nodes: Record<string, ParsedStudyNode>;
  mainLineIds: string[];
  totalBranches: number;
  redName?: string;
  blackName?: string;
  title?: string;
  error?: string;
}

export interface ClubAssignmentQuestion {
  id: string;
  title: string;
  kind: 'tactic' | 'endgame' | 'puzzle';
  fen: string;
  hintIdea: string;
  expectedSteps: number;
  solutionIccs: string[];
}

export interface ClubAssignmentPack {
  packId: string;
  title: string;
  coachName: string;
  classLabel?: string;
  createdAt?: number;
  items: ClubAssignmentQuestion[];
}

export interface ClubAssignmentItemResult {
  questionId: string;
  title: string;
  passed: boolean;
  attempts: number;
  timeSec: number;
  wrongMoveNotation?: string;
}

export interface ClubAssignmentReceipt {
  packId: string;
  packTitle: string;
  coachName: string;
  studentName: string;
  completedAt: number;
  totalTimeSec: number;
  passedCount: number;
  totalCount: number;
  results: ClubAssignmentItemResult[];
  receiptToken?: string;
}

export type PointsTransactionType = 'earn' | 'spend' | 'quota';

export type PointsActionId =
  | 'welcome_bonus'
  | 'daily_checkin'
  | 'daily_play'
  | 'daily_puzzle'
  | 'daily_mistake'
  | 'puzzle_first'
  | 'tactic_first'
  | 'endgame_first'
  | 'blindfold_first'
  | 'opening_first'
  | 'club_assignment'
  | 'rank_promotion'
  | 'micro_lesson_clear'
  | 'chapter_seal_unlock'
  | 'buy_streak_freeze'
  | 'buy_heart_refill'
  | 'ai_hint'
  | 'game_review'
  | 'puzzle_hint';

export interface PointsTransaction {
  id: string;
  type: PointsTransactionType;
  action: PointsActionId;
  title: string;
  amount: number; // positive for earn, negative for spend, 0 for free quota
  balanceAfter: number;
  createdAt: number;
  idempotencyKey: string;
}

export interface PointsDailyQuotaState {
  dateKey: string;
  hintUsed: number;
  reviewUsed: number;
  puzzleHintUsed: number;
}

export interface PointsCheckInState {
  lastCheckInDate: string | null;
  consecutiveDays: number; // 0..7 cycle
  historyDates: string[];
}

export interface PointsSyncMeta {
  version: number;
  lastSyncedAt: number | null;
  pendingSync: boolean;
  adapterMode: 'simulated-db';
}

export interface PointsWalletState {
  balance: number;
  totalEarned: number;
  totalSpent: number;
  welcomeClaimed: boolean;
  checkIn: PointsCheckInState;
  dailyQuota: PointsDailyQuotaState;
  dailyTasksClaimed: Record<string, boolean>;
  claimedMilestones: string[];
  reviewedGameKeys: string[];
  ledger: PointsTransaction[];
  syncMeta: PointsSyncMeta;
}

export type ProRepertoireCategory = '入门定式' | '锦标赛主武器' | '飞刀与防坑' | '后手反击库' | '自建谱库';

export interface ProRepertoireTree {
  id: string;
  title: string;
  subtitle: string;
  category: ProRepertoireCategory;
  recommendedCamp: Camp;
  difficulty: '入门' | '进阶' | '高阶' | '省市赛' | '大师级';
  pgnText: string;
  tags: string[];
  isCustom?: boolean;
  createdAt?: number;
}

export interface RepertoireMasteryRecord {
  repertoireId: string;
  clearedBranchKeys: string[];
  weakNodeIds: string[];
  totalDrills: number;
  bestAccuracy: number;
  lastDrilledAt: number;
}

export type WeeklyLeagueTierId = 'bronze' | 'silver' | 'gold' | 'zitan' | 'grandmaster';

export interface NodeMasteryProgress {
  stars: 1 | 2 | 3;
  bestAccuracy: number;
  clearedCount: number;
  clearedAt: number;
}

export interface TrainingHabitState {
  dailyGoalXp: 15 | 30 | 50;
  dailyXpMap: Record<string, number>;
  streakDays: number;
  bestStreakDays: number;
  lastActiveDate: string | null;
  streakFreezeCount: number; // 0..2 断签护身符库存
  lastFreezeSavedDate: string | null;
  hearts: number; // 0..5 红心体力
  maxHearts: number;
  lastHeartUpdatedAt: number;
  clearedNodes: Record<string, NodeMasteryProgress>;
  collectedSeals: string[]; // 已解锁章节朱砂方印 ID
  leagueWeekKey: string;
  leagueTier: WeeklyLeagueTierId;
  weeklyXp: number;
  challengedPeerIds: string[];
}

export interface UserProgress {
  solvedPuzzles: Record<string, { bestMoves: number; solvedAt: number }>;
  openingDrills: Record<string, { bestAccuracy: number; completedAt: number }>;
  onboardingCompleted: Record<string, { attempts: number; completedAt: number }>;
  masteredTactics?: Record<string, { solvedAt: number; attempts: number }>;
  endgameClears?: Record<string, { bestSteps: number; clearedAt: number }>;
  antiTrapClears?: Record<string, { clearedAt: number; rounds: number }>;
  blindfoldCleared?: Record<string, { clearedAt: number; attempts: number }>;
  repertoireMastery?: Record<string, RepertoireMasteryRecord>;
  customRepertoires?: ProRepertoireTree[];
  customArchiveFolders?: CustomArchiveFolder[];
  savedGames: SavedGameItem[];
  mistakeBook: MistakePuzzleItem[];
  rankProfile: RankProfile;
  dailyChallenge: DailyChallengeState;
  styleProfile: ChessStyleProfile;
  pointsWallet?: PointsWalletState;
  habitState?: TrainingHabitState;
  firstRunBannerDismissed?: boolean;
  onboardingTriageCompleted?: boolean;
  puzzleStreakBest?: number;
  lastStreakScore?: number;
  reviewCompletedCount?: number;
}

export interface UserPreferences {
  theme: AppTheme;
  boardThemeId?: XiangqiThemeId;
  fontScheme?: XiangqiFontScheme;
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
  autoMatchAiDifficulty?: boolean;
  clockPreset: ClockPresetId;
}

export type AccountAuthMethod = 'wechat' | 'phone' | 'email' | 'desktop-qr';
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
  sync: CloudSyncState;
}


