import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  BookMarked,
  CalendarDays,
  CheckCircle2,
  Flame,
  Heart,
  ImageDown,
  Lightbulb,
  Lock,
  QrCode,
  RotateCcw,
  Search,
  Shield,
  Sparkles,
  Star,
  Swords,
  Trash2,
  Trophy,
  Undo2,
  Zap,
} from 'lucide-react';
import { getDailyPuzzleForDate, getLocalDateKey } from '../data/dailyPuzzles';
import { ENDGAME_THEORY_LIST } from '../data/endgameTheory';
import { ONBOARDING_LESSONS } from '../data/onboardingLessons';
import { PUZZLE_CHALLENGES } from '../data/puzzles';
import { getRankForElo } from '../data/rankSystem';
import {
  ALL_SKILL_PATH_NODES,
  buildHeartRefillQuestions,
  buildWeeklyLeagueStandings,
  getMsUntilNextHeart,
  getNextActiveNode,
  grantHabitXp,
  HEART_FULL_REFILL_COST_POINTS,
  MAX_STREAK_FREEZES,
  MicroDrillQuestion,
  normalizeHabitState,
  SKILL_PATH_CHAPTERS,
  SkillPathChapter,
  SkillPathNode,
  STREAK_FREEZE_COST_POINTS,
  WEEKLY_LEAGUE_TIERS,
} from '../data/skillPath';
import { ALL_BUILTIN_REPERTOIRE_TREES } from '../data/proRepertoires';
import { TACTIC_ENCYCLOPEDIA } from '../data/tacticEncyclopedia';
import {
  Camp,
  DifficultyLevel,
  MistakePuzzleItem,
  Piece,
  ProRepertoireTree,
  PuzzleChallenge,
  RepertoireMasteryRecord,
  TrainingHabitState,
  UserPreferences,
  UserProgress,
} from '../types/xiangqi';
import {
  ArenaLeaderboardEntry,
  fetchArenaLeaderboard,
  submitArenaLeaderboardScore,
} from '../services/backendApi';
import { engineClient } from '../utils/engineClient';
import { QuotaFeatureId } from '../utils/pointsLedger';
import { analyzeMistakeWeaknessProfile } from '../utils/tacticalMotifs';
import {
  shareOrDownloadDailyStreakCard,
  shareOrDownloadThreeStepKillPoster,
  ThreeStepKillFrame,
} from '../utils/shareCardCanvas';
import { buildDuelShareUrl, DuelSharePayload, encodeDuelToken } from '../utils/shareProtocol';
import {
  playCheckmateFanfareSound,
  playInvalidTapSound,
  playStreakChimeSound,
  playWoodClackSound,
  speakXiangqiMove,
  triggerHapticFeedback,
} from '../utils/soundEffects';
import {
  applyMoveOnBoard,
  BoardMatrix,
  coordsToIccs,
  evaluateBoardEndState,
  formatChineseMove,
  getLegalMovesForSquare,
  iccsToCoords,
  isCampInCheck,
  parseFen,
  serializeFen,
  STANDARD_FEN,
} from '../utils/xiangqiRules';
import { LessonSessionSummaryPayload, SkillPathLessonRunner } from './SkillPathLessonRunner';
import { BoardActionDock, BoardStageHeader } from './ui/BoardStagePrimitives';
import { BottomSheetModal } from './ui/BottomSheetModal';
import { SegmentedTabs } from './ui/SegmentedTabs';
import { BoardArrow, BoardMoveEffect, SealStampInfo, XiangqiBoard } from './XiangqiBoard';

const loadTacticEncyclopediaView = () =>
  import('./TacticEncyclopediaView').then((m) => ({ default: m.TacticEncyclopediaView }));
const loadEndgameTheoryView = () =>
  import('./EndgameTheoryView').then((m) => ({ default: m.EndgameTheoryView }));
const loadBlindfoldTrainView = () =>
  import('./BlindfoldTrainView').then((m) => ({ default: m.BlindfoldTrainView }));
const loadOnboardingStage = () =>
  import('./OnboardingStage').then((m) => ({ default: m.OnboardingStage }));
const loadProRepertoireTrainer = () =>
  import('./ProRepertoireTrainer').then((m) => ({ default: m.ProRepertoireTrainer }));
const loadShareChallengeModal = () =>
  import('./ShareChallengeModal').then((m) => ({ default: m.ShareChallengeModal }));

const TacticEncyclopediaView = lazy(loadTacticEncyclopediaView);
const EndgameTheoryView = lazy(loadEndgameTheoryView);
const BlindfoldTrainView = lazy(loadBlindfoldTrainView);
const OnboardingStage = lazy(loadOnboardingStage);
const ProRepertoireTrainer = lazy(loadProRepertoireTrainer);
const ShareChallengeModal = lazy(loadShareChallengeModal);

interface ChallengeWorkspaceProps {
  prefs: UserPreferences;
  progress: UserProgress;
  userNickname?: string;
  userSealChar?: string;
  mysteryChallenge?: DuelSharePayload | null;
  onClearMysteryChallenge?: () => void;
  quickShortcut?: {
    id: number;
    target: 'daily' | 'mistakes' | 'onboarding' | 'path' | 'repertoire';
  } | null;
  onConsumeQuickShortcut?: () => void;
  repertoireQuickJump?: {
    id: number;
    repertoireId: string;
    branchIndex?: number;
    cursorPly?: number;
  } | null;
  onConsumeRepertoireQuickJump?: () => void;
  onUpdateRepertoireMastery: (repertoireId: string, record: RepertoireMasteryRecord) => void;
  onSaveCustomRepertoire: (tree: ProRepertoireTree) => void;
  onDeleteCustomRepertoire: (id: string) => void;
  onUpdateHabitState?: (updater: (prev: TrainingHabitState) => TrainingHabitState) => void;
  onSpendPointsForHabit?: (
    action: 'buy_streak_freeze' | 'buy_heart_refill',
    cost: number,
    title: string
  ) => boolean;
  onAwardHabitMilestonePoints?: (
    action: 'micro_lesson_clear' | 'chapter_seal_unlock',
    idempotencySuffix: string,
    title: string
  ) => void;
  onSendToPlay: (payload: {
    baseFen: string;
    movesIccs: string[];
    redName: string;
    blackName: string;
    opponentMode?: 'ai' | 'local-pvp';
    difficulty?: DifficultyLevel;
    humanCamp?: Camp;
    enableAnalysis?: boolean;
  }) => void;
  onMarkSolved: (puzzleId: string, steps: number) => void;
  onRecordDailySolve: (dateKey: string, steps: number, parSteps: number) => number;
  onReviewMistakeOutcome: (id: string, success: boolean) => void;
  onRecordStreakResult: (score: number) => void;
  onDeleteMistake: (id: string) => void;
  onMasterTactic: (tacticId: string, attempts: number) => void;
  onClearEndgame: (endgameId: string, steps: number) => void;
  onClearBlindfold: (drillId: string, attempts: number) => void;
  onCompleteOnboarding: (lessonId: string, attempts: number) => void;
  onConsumeFeature?: (params: {
    feature: QuotaFeatureId;
    gameFingerprint?: string;
    isExemptFree?: boolean;
    exemptReason?: string;
    customTitle?: string;
  }) => boolean;
  onSendToAnalysis: (payload: {
    baseFen: string;
    movesIccs: string[];
    currentPly?: number;
    flipped?: boolean;
    title?: string;
    redName: string;
    blackName: string;
  }) => void;
  onGoToPlay?: () => void;
  onStartGraduationMatch?: () => void;
}

interface StreakState {
  active: boolean;
  lives: number;
  maxLives: number;
  score: number;
  stage: number;
  queue: PuzzleChallenge[];
  gameOver: boolean;
  bestEver: number;
}

function shuffleList<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildProgressiveStreakQueue(): PuzzleChallenge[] {
  const s1 = shuffleList(PUZZLE_CHALLENGES.filter((p) => p.stars === 1));
  const s2 = shuffleList(PUZZLE_CHALLENGES.filter((p) => p.stars === 2));
  const s3 = shuffleList(PUZZLE_CHALLENGES.filter((p) => p.stars >= 3));
  return [...s1.slice(0, 4), ...s2.slice(0, 5), ...s3, ...s1.slice(4), ...s2.slice(5)];
}

function reviewBoxLabel(box?: number): string {
  if (!box || box <= 0) return '待巩固';
  if (box === 1) return '1日复习框';
  if (box === 2) return '3日复习框';
  return '已熟练';
}

export const ChallengeWorkspace: React.FC<ChallengeWorkspaceProps> = ({
  prefs,
  progress,
  userNickname,
  userSealChar,
  mysteryChallenge,
  onClearMysteryChallenge,
  quickShortcut,
  onConsumeQuickShortcut,
  repertoireQuickJump,
  onConsumeRepertoireQuickJump,
  onUpdateRepertoireMastery,
  onSaveCustomRepertoire,
  onDeleteCustomRepertoire,
  onUpdateHabitState,
  onSpendPointsForHabit,
  onAwardHabitMilestonePoints,
  onSendToPlay,
  onMarkSolved,
  onRecordDailySolve,
  onReviewMistakeOutcome,
  onRecordStreakResult,
  onDeleteMistake,
  onMasterTactic,
  onClearEndgame,
  onClearBlindfold,
  onCompleteOnboarding,
  onConsumeFeature,
  onSendToAnalysis,
  onGoToPlay,
  onStartGraduationMatch,
}) => {
  const [hubTab, setHubTab] = useState<'path' | 'refill' | 'league' | 'library'>('path');
  const [freeLibMode, setFreeLibMode] = useState<
    'repertoire' | 'tactics' | 'endgame' | 'ancient' | 'blindfold' | 'onboarding'
  >('repertoire');
  const [isDrillingRepertoire, setIsDrillingRepertoire] = useState(false);
  const [localRepJump, setLocalRepJump] = useState<{
    id: number;
    repertoireId: string;
    branchIndex?: number;
    cursorPly?: number;
  } | null>(null);
  const [activeRunnerSession, setActiveRunnerSession] = useState<{
    mode: 'node' | 'heart-refill';
    chapter?: SkillPathChapter;
    node?: SkillPathNode;
    questions: MicroDrillQuestion[];
  } | null>(null);
  const [habitSheetOpen, setHabitSheetOpen] = useState<'goal' | 'hearts' | null>(null);
  const [habitToast, setHabitToast] = useState<string | null>(null);
  const [clockTickMs, setClockTickMs] = useState(() => Date.now());
  const [selectedPuzzle, setSelectedPuzzle] = useState<PuzzleChallenge | null>(null);
  const [selectedMistake, setSelectedMistake] = useState<MistakePuzzleItem | null>(null);
  const [isDailyMode, setIsDailyMode] = useState(false);
  const [isMysteryMode, setIsMysteryMode] = useState(false);
  const [dailySolvePercentile, setDailySolvePercentile] = useState<number | null>(null);
  const [arenaEntries, setArenaEntries] = useState<ArenaLeaderboardEntry[]>([]);
  const [arenaUserRank, setArenaUserRank] = useState<number | null>(null);
  const [exportingStreakCard, setExportingStreakCard] = useState(false);
  const [exportingKillPoster, setExportingKillPoster] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [reviewBannerDismissed, setReviewBannerDismissed] = useState(false);
  const [streakState, setStreakState] = useState<StreakState | null>(null);

  const weaknessProfile = useMemo(
    () => analyzeMistakeWeaknessProfile(progress.mistakeBook),
    [progress.mistakeBook]
  );

  const [categoryFilter, setCategoryFilter] = useState<'all' | 'ancient' | 'tactics'>('all');
  const [onlyUnsolved, setOnlyUnsolved] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // 古谱关卡内对局状态
  const [board, setBoard] = useState<BoardMatrix>(() => parseFen(PUZZLE_CHALLENGES[0].fen).board);
  const [turn, setTurn] = useState<Camp>('red');
  const [movesIccs, setMovesIccs] = useState<string[]>([]);
  const [movesNotation, setMovesNotation] = useState<string[]>([]);
  const [lastMove, setLastMove] = useState<{ fromRow: number; fromCol: number; toRow: number; toCol: number } | null>(null);
  const [selectedSquare, setSelectedSquare] = useState<{ row: number; col: number } | null>(null);
  const [pendingTapTarget, setPendingTapTarget] = useState<{ row: number; col: number } | null>(null);
  const [hintTier, setHintTier] = useState<0 | 1 | 2 | 3>(0);
  const [fallbackHint, setFallbackHint] = useState<{ iccs: string; notation: string } | null>(null);
  const [isComputingHint, setIsComputingHint] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [solvedNow, setSolvedNow] = useState(false);
  const [failedNow, setFailedNow] = useState(false);
  const [sealDismissed, setSealDismissed] = useState(false);
  const [isResponding, setIsResponding] = useState(false);
  const [isCheckingStreakMove, setIsCheckingStreakMove] = useState(false);
  const [moveEffect, setMoveEffect] = useState<BoardMoveEffect | null>(null);
  const streakTimerRef = useRef<number | null>(null);
  const streakStateRef = useRef<StreakState | null>(streakState);
  streakStateRef.current = streakState;
  const puzzleSessionRef = useRef(0);

  // 错题复练与 5 回合实战发球机状态
  const [mistakeShowHint, setMistakeShowHint] = useState(false);
  const [mistakeChecking, setMistakeChecking] = useState(false);
  const [sparringState, setSparringState] = useState<{
    active: boolean;
    startPly: number;
    maxPlies: number;
    completed: boolean;
  } | null>(null);
  const [mountNow] = useState(() => Date.now());

  const todayInfo = useMemo(() => getDailyPuzzleForDate(getLocalDateKey()), []);
  const todayDailyRecord = progress.dailyChallenge.solvedDates[todayInfo.dateKey];
  const currentRank = useMemo(() => getRankForElo(progress.rankProfile.elo).current, [progress.rankProfile.elo]);

  const solvedCount = Object.keys(progress.solvedPuzzles).length;
  const onboardingDoneCount = Object.keys(progress.onboardingCompleted || {}).length;
  const totalRepertoireCount = ALL_BUILTIN_REPERTOIRE_TREES.length + (progress.customRepertoires?.length || 0);
  const clearedRepertoireCount = Object.keys(progress.openingDrills || {}).length;
  const totalCount = PUZZLE_CHALLENGES.length;
  const solvedPct = Math.round((solvedCount / totalCount) * 100);

  const mistakeSolvedCount = useMemo(
    () => progress.mistakeBook.filter((m) => m.solved).length,
    [progress.mistakeBook]
  );

  // P1-A 到期需复习错题队列
  const dueMistakes = useMemo(
    () =>
      progress.mistakeBook.filter(
        (m) => !m.solved || (m.nextReviewAt !== undefined && m.nextReviewAt <= mountNow)
      ),
    [progress.mistakeBook, mountNow]
  );

  const [visiblePuzzlesCount, setVisiblePuzzlesCount] = useState(12);
  const [visibleMistakesCount, setVisibleMistakesCount] = useState(12);

  useEffect(() => {
    setVisiblePuzzlesCount(12);
  }, [categoryFilter, onlyUnsolved, searchQuery]);

  useEffect(() => {
    if (hubTab === 'refill') {
      setVisibleMistakesCount(12);
    }
  }, [hubTab]);

  const habit = useMemo(
    () => normalizeHabitState(progress.habitState, progress, getLocalDateKey(), clockTickMs),
    [progress.habitState, progress, clockTickMs]
  );

  // 红心未满时每秒刷新恢复倒计时，满格后自动停表
  useEffect(() => {
    if (habit.hearts >= habit.maxHearts) return;
    const t = window.setInterval(() => {
      const now = Date.now();
      setClockTickMs(now);
      if (onUpdateHabitState) {
        onUpdateHabitState((prev) => {
          const normalized = normalizeHabitState(prev, progress, getLocalDateKey(), now);
          if (normalized.hearts !== prev.hearts) return normalized;
          return prev;
        });
      }
    }, 1000);
    return () => window.clearInterval(t);
  }, [habit.hearts, habit.maxHearts, onUpdateHabitState, progress]);

  useEffect(() => {
    if (!habitToast) return;
    const t = window.setTimeout(() => setHabitToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [habitToast]);

  const updateHabit = useCallback(
    (updater: (prev: TrainingHabitState) => TrainingHabitState) => {
      if (onUpdateHabitState) {
        onUpdateHabitState((prev) => updater(normalizeHabitState(prev, progress)));
      }
    },
    [onUpdateHabitState, progress]
  );

  const todayDateKey = getLocalDateKey();
  const todayXp = habit.dailyXpMap[todayDateKey] || 0;
  const dailyGoalPct = Math.min(100, Math.round((todayXp / habit.dailyGoalXp) * 100));
  const nextActiveFrontier = useMemo(() => getNextActiveNode(habit), [habit]);
  const msUntilNextHeart = getMsUntilNextHeart(habit, clockTickMs);
  const nextHeartCountdownText = useMemo(() => {
    if (habit.hearts >= habit.maxHearts) return '已满';
    const sec = Math.max(0, Math.ceil(msUntilNextHeart / 1000));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }, [habit.hearts, habit.maxHearts, msUntilNextHeart]);

  const leagueInfo = useMemo(
    () =>
      buildWeeklyLeagueStandings({
        habit,
        userElo: progress.rankProfile.elo,
        nickname: userNickname,
        sealChar: userSealChar,
        nowMs: clockTickMs,
      }),
    [habit, progress.rankProfile.elo, userNickname, userSealChar, clockTickMs]
  );

  const pointsBalance = progress.pointsWallet?.balance ?? 0;

  const startNodeSession = useCallback(
    (chapter: SkillPathChapter, node: SkillPathNode) => {
      if (habit.hearts <= 0) {
        setHabitSheetOpen('hearts');
        return;
      }
      setActiveRunnerSession({
        mode: 'node',
        chapter,
        node,
        questions: node.questions,
      });
    },
    [habit.hearts]
  );

  const startHeartRefillSession = useCallback(
    (count = 3) => {
      const { questions } = buildHeartRefillQuestions(progress, count);
      setHabitSheetOpen(null);
      setActiveRunnerSession({
        mode: 'heart-refill',
        questions,
      });
    },
    [progress]
  );

  const handleFinishRunnerSession = useCallback(
    (summary: LessonSessionSummaryPayload) => {
      updateHabit((prev) => {
        const xpGrant = grantHabitXp(prev, summary.xpEarned, getLocalDateKey());
        let next = xpGrant.nextHabit;
        if (summary.mode === 'node' && summary.node) {
          const existing = next.clearedNodes[summary.node.id];
          next = {
            ...next,
            clearedNodes: {
              ...next.clearedNodes,
              [summary.node.id]: {
                stars: Math.max(existing?.stars || 1, summary.stars) as 1 | 2 | 3,
                bestAccuracy: Math.max(existing?.bestAccuracy || 0, summary.accuracyPct),
                clearedCount: (existing?.clearedCount || 0) + 1,
                clearedAt: Date.now(),
              },
            },
          };
        }
        if (summary.unlockedSeal && !next.collectedSeals.includes(summary.unlockedSeal.id)) {
          next = {
            ...next,
            collectedSeals: [...next.collectedSeals, summary.unlockedSeal.id],
          };
        }
        return next;
      });

      if (summary.mode === 'node' && summary.node) {
        onAwardHabitMilestonePoints?.(
          'micro_lesson_clear',
          `${summary.node.id}:${getLocalDateKey()}`,
          `通关微单元《${summary.node.title}》`
        );
      }
      if (summary.unlockedSeal) {
        onAwardHabitMilestonePoints?.(
          'chapter_seal_unlock',
          summary.unlockedSeal.id,
          `集齐卷末朱砂印「${summary.unlockedSeal.name}」`
        );
      }
    },
    [updateHabit, onAwardHabitMilestonePoints]
  );

  const handleBuyFullHearts = useCallback((): boolean => {
    if (!onSpendPointsForHabit) return false;
    const ok = onSpendPointsForHabit('buy_heart_refill', HEART_FULL_REFILL_COST_POINTS, '红心体力满格补给');
    if (ok) {
      updateHabit((prev) => ({
        ...prev,
        hearts: prev.maxHearts,
        lastHeartUpdatedAt: Date.now(),
      }));
      setHabitToast('已补满 5 颗红心体力');
    }
    return ok;
  }, [onSpendPointsForHabit, updateHabit]);

  const handleBuyStreakFreeze = useCallback(() => {
    if (habit.streakFreezeCount >= MAX_STREAK_FREEZES) {
      setHabitToast(`断签护身符最多储备 ${MAX_STREAK_FREEZES} 枚`);
      return;
    }
    if (!onSpendPointsForHabit) return;
    const ok = onSpendPointsForHabit('buy_streak_freeze', STREAK_FREEZE_COST_POINTS, '兑换断签护身符');
    if (ok) {
      updateHabit((prev) => ({
        ...prev,
        streakFreezeCount: Math.min(MAX_STREAK_FREEZES, prev.streakFreezeCount + 1),
      }));
      setHabitToast('已装备 +1 枚断签护身符');
    }
  }, [habit.streakFreezeCount, onSpendPointsForHabit, updateHabit]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadTacticEncyclopediaView();
      void loadEndgameTheoryView();
      void loadBlindfoldTrainView();
      void loadOnboardingStage();
    }, 350);
    return () => window.clearTimeout(timer);
  }, []);

  const filteredPuzzles = useMemo(() => {
    return PUZZLE_CHALLENGES.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (onlyUnsolved && progress.solvedPuzzles[p.id]) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        if (!p.title.toLowerCase().includes(q) && !p.source.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [categoryFilter, onlyUnsolved, searchQuery, progress.solvedPuzzles]);

  const visiblePuzzles = useMemo(
    () => filteredPuzzles.slice(0, visiblePuzzlesCount),
    [filteredPuzzles, visiblePuzzlesCount]
  );

  const visibleMistakes = useMemo(
    () => progress.mistakeBook.slice(0, visibleMistakesCount),
    [progress.mistakeBook, visibleMistakesCount]
  );

  const clearStreakTimer = useCallback(() => {
    if (streakTimerRef.current !== null) {
      window.clearTimeout(streakTimerRef.current);
      streakTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearStreakTimer, [clearStreakTimer]);

  const loadPuzzle = useCallback(
    (p: PuzzleChallenge, daily = false, mystery = false) => {
      puzzleSessionRef.current += 1;
      clearStreakTimer();
      const parsed = parseFen(p.fen);
      setSelectedMistake(null);
      setSelectedPuzzle(p);
      setIsDailyMode(daily);
      setIsMysteryMode(mystery);
      setDailySolvePercentile(null);
      setBoard(parsed.board);
      setTurn(parsed.turn);
      setMovesIccs([]);
      setMovesNotation([]);
      setLastMove(null);
      setSelectedSquare(null);
      setPendingTapTarget(null);
      setMoveEffect(null);
      setHintTier(0);
      setFallbackHint(null);
      setIsComputingHint(false);
      setStatusMessage(null);
      setSolvedNow(false);
      setFailedNow(false);
      setSealDismissed(false);
      setIsResponding(false);
      setIsCheckingStreakMove(false);
    },
    [clearStreakTimer]
  );

  const startStreakMode = useCallback(() => {
    const queue = buildProgressiveStreakQueue();
    const first = queue[0];
    setStreakState({
      active: true,
      lives: 3,
      maxLives: 3,
      score: 0,
      stage: 1,
      queue,
      gameOver: false,
      bestEver: progress.puzzleStreakBest || 0,
    });
    loadPuzzle(first, false, false);
  }, [loadPuzzle, progress.puzzleStreakBest]);

  const exitStreakMode = useCallback(() => {
    puzzleSessionRef.current += 1;
    clearStreakTimer();
    setIsCheckingStreakMove(false);
    setStreakState(null);
    setSelectedPuzzle(null);
    setIsDailyMode(false);
    setIsMysteryMode(false);
  }, [clearStreakTimer]);

  // P2-C 外部悬念残局直达载入
  useEffect(() => {
    if (!mysteryChallenge) return;
    setStreakState(null);
    const virtualPuzzle: PuzzleChallenge = {
      id: 'mystery-challenge-live',
      title: mysteryChallenge.title || '悬念残局自测',
      source: mysteryChallenge.redName ? `${mysteryChallenge.redName} 出题` : '棋友分享',
      category: 'tactics',
      difficulty: '绝杀',
      stars: 2,
      fen: mysteryChallenge.fen,
      hintIdea: mysteryChallenge.hintIdea || '细察对方将门破绽与大子连线，独立寻找绝杀路线。',
      expectedSteps: 2,
      solutionIccs: [],
    };
    loadPuzzle(virtualPuzzle, false, true);
  }, [mysteryChallenge, loadPuzzle]);

  // 积分钱包 / 补给引导 / 破冰直达
  useEffect(() => {
    if (!quickShortcut) return;
    clearStreakTimer();
    setStreakState(null);
    setActiveRunnerSession(null);
    if (quickShortcut.target === 'daily') {
      setHubTab('library');
      setFreeLibMode('ancient');
      loadPuzzle(todayInfo.puzzle, true, false);
    } else if (quickShortcut.target === 'onboarding') {
      setSelectedPuzzle(null);
      setSelectedMistake(null);
      setHubTab('path');
      const ch1 = SKILL_PATH_CHAPTERS[0];
      const pendingNode = ch1.nodes.find((n) => !habit.clearedNodes[n.id]) || ch1.nodes[0];
      if (habit.hearts > 0) {
        setActiveRunnerSession({
          mode: 'node',
          chapter: ch1,
          node: pendingNode,
          questions: pendingNode.questions,
        });
      }
    } else if (quickShortcut.target === 'repertoire') {
      setSelectedPuzzle(null);
      setSelectedMistake(null);
      setHubTab('library');
      setFreeLibMode('repertoire');
    } else if (quickShortcut.target === 'path') {
      setSelectedPuzzle(null);
      setSelectedMistake(null);
      setHubTab('path');
    } else {
      setSelectedPuzzle(null);
      setSelectedMistake(null);
      setHubTab('refill');
    }
    onConsumeQuickShortcut?.();
  }, [quickShortcut, clearStreakTimer, loadPuzzle, todayInfo.puzzle, onConsumeQuickShortcut, habit.clearedNodes, habit.hearts]);

  useEffect(() => {
    if (!repertoireQuickJump) return;
    clearStreakTimer();
    setStreakState(null);
    setActiveRunnerSession(null);
    setSelectedPuzzle(null);
    setSelectedMistake(null);
    setLocalRepJump(repertoireQuickJump);
    setHubTab('library');
    setFreeLibMode('repertoire');
    onConsumeRepertoireQuickJump?.();
  }, [repertoireQuickJump, clearStreakTimer, onConsumeRepertoireQuickJump]);

  const loadMistake = useCallback(
    (item: MistakePuzzleItem) => {
      clearStreakTimer();
      setStreakState(null);
      setIsMysteryMode(false);
      const parsed = parseFen(item.fen);
      setSelectedPuzzle(null);
      setIsDailyMode(false);
      setSelectedMistake(item);
      setBoard(parsed.board);
      setTurn(item.camp);
      setMovesIccs([]);
      setMovesNotation([]);
      setLastMove(null);
      setSelectedSquare(null);
      setPendingTapTarget(null);
      setMoveEffect(null);
      setHintTier(0);
      setFallbackHint(null);
      setIsComputingHint(false);
      setStatusMessage(null);
      setSolvedNow(false);
      setFailedNow(false);
      setSealDismissed(false);
      setIsResponding(false);
      setMistakeShowHint(false);
      setMistakeChecking(false);
      setSparringState(null);
    },
    [clearStreakTimer]
  );

  useEffect(() => {
    if (!moveEffect) return;
    const t = window.setTimeout(() => setMoveEffect(null), 920);
    return () => window.clearTimeout(t);
  }, [moveEffect]);

  const activeCamp: Camp = selectedMistake ? selectedMistake.camp : 'red';
  const streakLocked = !!(streakState?.active && streakState.gameOver);

  const legalTargets = useMemo(() => {
    if (
      !selectedSquare ||
      solvedNow ||
      failedNow ||
      isResponding ||
      isCheckingStreakMove ||
      mistakeChecking ||
      streakLocked ||
      turn !== activeCamp
    ) {
      return [];
    }
    const p = board[selectedSquare.row][selectedSquare.col];
    if (!p || p.camp !== activeCamp) return [];
    return getLegalMovesForSquare(board, selectedSquare.row, selectedSquare.col);
  }, [
    selectedSquare,
    board,
    turn,
    activeCamp,
    solvedNow,
    failedNow,
    isResponding,
    isCheckingStreakMove,
    mistakeChecking,
    streakLocked,
  ]);

  const canDragPiece = useCallback(
    (piece: Piece) => {
      if (
        (!selectedPuzzle && !selectedMistake) ||
        solvedNow ||
        failedNow ||
        isResponding ||
        isCheckingStreakMove ||
        mistakeChecking ||
        streakLocked ||
        turn !== activeCamp
      ) {
        return false;
      }
      return piece.camp === activeCamp;
    },
    [
      selectedPuzzle,
      selectedMistake,
      solvedNow,
      failedNow,
      isResponding,
      isCheckingStreakMove,
      mistakeChecking,
      streakLocked,
      turn,
      activeCamp,
    ]
  );

  const getLegalTargetsForDrag = useCallback(
    (row: number, col: number) => getLegalMovesForSquare(board, row, col),
    [board]
  );

  // 杀法连击扣血判定辅助（纯状态更新，避免 StrictMode 重复触发副作用）
  const handleStreakMistake = useCallback(
    (reason: string, puzzleRef: PuzzleChallenge) => {
      const cur = streakStateRef.current;
      if (!cur || !cur.active || cur.gameOver) return;
      const nextLives = cur.lives - 1;
      playInvalidTapSound(prefs.soundEnabled);
      triggerHapticFeedback('invalid', prefs.hapticsEnabled);

      if (nextLives <= 0) {
        setStreakState((prev) =>
          prev
            ? {
                ...prev,
                lives: 0,
                gameOver: true,
                bestEver: Math.max(prev.bestEver, prev.score),
              }
            : prev
        );
        onRecordStreakResult(cur.score);
        setFailedNow(true);
        setStatusMessage(`${reason}，3 滴血已耗尽`);
        return;
      }

      setStreakState((prev) => (prev ? { ...prev, lives: nextLives } : prev));
      setFailedNow(true);
      setStatusMessage(`${reason}（扣 1 滴血 · 剩余 ${nextLives}/3），即将重置本题`);
      clearStreakTimer();
      streakTimerRef.current = window.setTimeout(() => {
        loadPuzzle(puzzleRef, false, false);
      }, 850);
    },
    [prefs.soundEnabled, prefs.hapticsEnabled, onRecordStreakResult, clearStreakTimer, loadPuzzle]
  );

  // 古谱残局走子
  const executeMove = useCallback(
    async (
      fromRow: number,
      fromCol: number,
      toRow: number,
      toCol: number,
      curBoard: BoardMatrix,
      curTurn: Camp,
      historyIccs: string[]
    ) => {
      const notation = formatChineseMove(curBoard, fromRow, fromCol, toRow, toCol);
      const iccs = coordsToIccs(fromRow, fromCol, toRow, toCol);
      const { nextBoard, captured } = applyMoveOnBoard(curBoard, fromRow, fromCol, toRow, toCol);
      const nextTurn: Camp = curTurn === 'red' ? 'black' : 'red';
      const inChk = isCampInCheck(nextBoard, nextTurn);
      const end = evaluateBoardEndState(nextBoard, nextTurn, 0);
      const isMate = end?.reason === 'checkmate';

      setBoard(nextBoard);
      setTurn(nextTurn);
      const nextHist = [...historyIccs, iccs];
      setMovesIccs(nextHist);
      setMovesNotation((prev) => [...prev, notation]);
      setLastMove({ fromRow, fromCol, toRow, toCol });
      setSelectedSquare(null);
      setPendingTapTarget(null);
      setHintTier(0);
      setFallbackHint(null);
      setMoveEffect({
        id: Date.now(),
        row: toRow,
        col: toCol,
        isCapture: !!captured,
        isCheck: inChk,
        capturedPiece: captured,
        calloutText: isMate ? '绝杀' : inChk ? '將軍' : captured ? '吃' : undefined,
      });
      playWoodClackSound(toRow, toCol, { isCapture: !!captured, isCheck: inChk, enabled: prefs.soundEnabled });
      if (isMate) {
        if (streakState?.active) {
          playStreakChimeSound(streakState.score + 1, prefs.soundEnabled);
        } else {
          playCheckmateFanfareSound(prefs.soundEnabled);
        }
      }
      speakXiangqiMove(notation, { isCapture: !!captured, isCheck: inChk, isMate, enabled: prefs.voiceEnabled });
      triggerHapticFeedback(isMate ? 'mate' : inChk ? 'check' : captured ? 'capture' : 'move', prefs.hapticsEnabled);

      if (end) {
        if (end.winner === 'red') {
          const steps = Math.ceil(nextHist.length / 2);
          setSolvedNow(true);
          setSealDismissed(false);
          if (selectedPuzzle) {
            if (!isMysteryMode) {
              onMarkSolved(selectedPuzzle.id, steps);
            }
            if (streakState?.active && !streakState.gameOver) {
              const nextScore = streakState.score + 1;
              const nextBest = Math.max(streakState.bestEver, nextScore);
              onRecordStreakResult(nextScore);
              setStatusMessage(`连击 ${nextScore} 题命中绝杀！准备下一题…`);
              const nextStage = streakState.stage + 1;
              let nextQueue = streakState.queue;
              if (nextStage - 1 >= nextQueue.length) {
                nextQueue = [...nextQueue, ...buildProgressiveStreakQueue()];
              }
              const nextPuzzle = nextQueue[nextStage - 1];
              setStreakState((prev) =>
                prev
                  ? {
                      ...prev,
                      score: nextScore,
                      stage: nextStage,
                      queue: nextQueue,
                      bestEver: nextBest,
                    }
                  : prev
              );
              clearStreakTimer();
              streakTimerRef.current = window.setTimeout(() => {
                loadPuzzle(nextPuzzle, false, false);
              }, 680);
              return;
            }
            if (isDailyMode) {
              const pct = onRecordDailySolve(todayInfo.dateKey, steps, selectedPuzzle.expectedSteps);
              setDailySolvePercentile(pct);
              updateHabit((prev) => grantHabitXp(prev, 15, getLocalDateKey()).nextHabit);
              setStatusMessage(`每日一局破关（+15 XP）！共走 ${steps} 步，超越今日 ${pct}% 棋友`);
            } else if (isMysteryMode) {
              updateHabit((prev) => grantHabitXp(prev, 10, getLocalDateKey()).nextHabit);
              setStatusMessage(`破局成功（+10 XP）！共走 ${steps} 步独立擒王`);
            } else {
              updateHabit((prev) => grantHabitXp(prev, 10, getLocalDateKey()).nextHabit);
              setStatusMessage(`绝杀破关（+10 XP）！共走 ${steps} 步完成挑战`);
            }

            if (!isMysteryMode) {
              const puzzleKey = isDailyMode ? `daily:${todayInfo.dateKey}` : `puzzle:${selectedPuzzle.id}`;
              void submitArenaLeaderboardScore({
                puzzleKey,
                nickname: userNickname || '本机棋友',
                sealChar: userSealChar || '棋',
                steps,
                elo: progress.rankProfile.elo,
                parSteps: selectedPuzzle.expectedSteps,
              }).then((res) => {
                if (res.entries.length > 0) setArenaEntries(res.entries);
                if (res.userRank) setArenaUserRank(res.userRank);
              });
            }
          }
          return;
        }

        if (streakState?.active && !streakState.gameOver && selectedPuzzle) {
          handleStreakMistake('走错或失利', selectedPuzzle);
          return;
        }
        setFailedNow(true);
        setSealDismissed(false);
        setStatusMessage(end.detail);
        return;
      }

      // 杀法连击模式下若红方未按正着走出且未直接成杀，锁定黑方应手并轻量校验是否丢掉强制杀棋
      if (
        curTurn === 'red' &&
        streakState?.active &&
        !streakState.gameOver &&
        selectedPuzzle &&
        (historyIccs.length >= selectedPuzzle.solutionIccs.length ||
          iccs !== selectedPuzzle.solutionIccs[historyIccs.length])
      ) {
        const snapSession = puzzleSessionRef.current;
        setIsCheckingStreakMove(true);
        try {
          const fen = serializeFen(nextBoard, 'black', 0, Math.floor(nextHist.length / 2) + 1);
          const checkEval = await engineClient.analyze(fen, { maxDepth: 4, timeLimitMs: 180, multiPv: 1 });
          if (puzzleSessionRef.current !== snapSession) return;
          setIsCheckingStreakMove(false);
          if (checkEval.scoreCp < 15000) {
            handleStreakMistake(`「${notation}」错失连续杀招`, selectedPuzzle);
          }
        } catch {
          if (puzzleSessionRef.current !== snapSession) return;
          setIsCheckingStreakMove(false);
          handleStreakMistake(`「${notation}」偏离连杀正轨`, selectedPuzzle);
        }
      }
    },
    [
      prefs.soundEnabled,
      prefs.voiceEnabled,
      prefs.hapticsEnabled,
      selectedPuzzle,
      onMarkSolved,
      isDailyMode,
      isMysteryMode,
      onRecordDailySolve,
      todayInfo.dateKey,
      streakState,
      onRecordStreakResult,
      clearStreakTimer,
      loadPuzzle,
      handleStreakMistake,
      userNickname,
      userSealChar,
      progress.rankProfile.elo,
      updateHabit,
    ]
  );

  // 进入单局残局挑战时拉取同局破关步数擂台榜
  useEffect(() => {
    if (!selectedPuzzle || isMysteryMode || streakState?.active) {
      setArenaEntries([]);
      setArenaUserRank(null);
      return;
    }
    let cancelled = false;
    const puzzleKey = isDailyMode ? `daily:${todayInfo.dateKey}` : `puzzle:${selectedPuzzle.id}`;
    setArenaUserRank(null);
    void fetchArenaLeaderboard(puzzleKey, selectedPuzzle.expectedSteps).then((entries) => {
      if (!cancelled) setArenaEntries(entries);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedPuzzle, isDailyMode, isMysteryMode, streakState?.active, todayInfo.dateKey]);

  // 错题本复练走子判定（含 P1-A 间隔复习框结算）
  const executeMistakeMove = useCallback(
    async (fromRow: number, fromCol: number, toRow: number, toCol: number) => {
      if (!selectedMistake) return;
      const iccs = coordsToIccs(fromRow, fromCol, toRow, toCol);
      const notation = formatChineseMove(board, fromRow, fromCol, toRow, toCol);
      const { nextBoard, captured } = applyMoveOnBoard(board, fromRow, fromCol, toRow, toCol);
      const nextTurn: Camp = selectedMistake.camp === 'red' ? 'black' : 'red';
      const inChk = isCampInCheck(nextBoard, nextTurn);

      setBoard(nextBoard);
      setTurn(nextTurn);
      setMovesIccs([iccs]);
      setMovesNotation([notation]);
      setLastMove({ fromRow, fromCol, toRow, toCol });
      setSelectedSquare(null);
      setPendingTapTarget(null);
      setMoveEffect({
        id: Date.now(),
        row: toRow,
        col: toCol,
        isCapture: !!captured,
        isCheck: inChk,
        capturedPiece: captured,
        calloutText: inChk ? '將軍' : captured ? '吃' : undefined,
      });
      playWoodClackSound(toRow, toCol, { isCapture: !!captured, isCheck: inChk, enabled: prefs.soundEnabled });
      speakXiangqiMove(notation, { isCapture: !!captured, isCheck: inChk, enabled: prefs.voiceEnabled });
      triggerHapticFeedback(inChk ? 'check' : captured ? 'capture' : 'move', prefs.hapticsEnabled);

      if (iccs === selectedMistake.bestMoveIccs) {
        setSolvedNow(true);
        setSealDismissed(false);
        updateHabit((prev) => {
          const restored = Math.min(prev.maxHearts, prev.hearts + 1);
          return grantHabitXp({ ...prev, hearts: restored }, 8, getLocalDateKey()).nextHabit;
        });
        setStatusMessage(`精准命中正着「${selectedMistake.bestMoveNotation}」！红心 +1 · 修业 +8 XP`);
        onReviewMistakeOutcome(selectedMistake.id, true);
        return;
      }

      if (iccs === selectedMistake.badMoveIccs) {
        setFailedNow(true);
        onReviewMistakeOutcome(selectedMistake.id, false);
        setStatusMessage(`「${notation}」正是当年实战错着，已重置复习周期，建议重练找出正着`);
        return;
      }

      // 容错检验：若玩家走出另一路同等高分正着（差距 <= 35cp），同样算答对
      setMistakeChecking(true);
      try {
        const res = await engineClient.analyze(selectedMistake.fen, { maxDepth: 4, timeLimitMs: 300, multiPv: 3 });
        const bestScore = res.pvs[0]?.scoreCp ?? res.scoreCp;
        const matchedPv = res.pvs.find((pv) => pv.movesIccs[0] === iccs);
        const sideSign = selectedMistake.camp === 'red' ? 1 : -1;
        const diff = matchedPv ? (bestScore - matchedPv.scoreCp) * sideSign : 999;

        if (matchedPv && diff <= 35) {
          setSolvedNow(true);
          setSealDismissed(false);
          updateHabit((prev) => {
            const restored = Math.min(prev.maxHearts, prev.hearts + 1);
            return grantHabitXp({ ...prev, hearts: restored }, 8, getLocalDateKey()).nextHabit;
          });
          setStatusMessage(`走出高水平替代正着「${notation}」（红心 +1 · 修业 +8 XP）`);
          onReviewMistakeOutcome(selectedMistake.id, true);
        } else {
          setFailedNow(true);
          onReviewMistakeOutcome(selectedMistake.id, false);
          setStatusMessage(`「${notation}」略显缓手，本局更佳应手为「${selectedMistake.bestMoveNotation}」`);
        }
      } catch {
        setFailedNow(true);
        onReviewMistakeOutcome(selectedMistake.id, false);
        setStatusMessage(`本局正着为「${selectedMistake.bestMoveNotation}」，可点击重练再试`);
      } finally {
        setMistakeChecking(false);
      }
    },
    [
      selectedMistake,
      board,
      prefs.soundEnabled,
      prefs.voiceEnabled,
      prefs.hapticsEnabled,
      onReviewMistakeOutcome,
      updateHabit,
    ]
  );

  // 启动错题本 5 回合实战发球机（在找对第 1 步正着后继续与 AI 推演 5 回合 = 10 手）
  const handleStartMistakeSparring = useCallback(() => {
    if (!selectedMistake) return;
    // 确保棋盘处于走出第 1 步正着后的局面
    const parsed = parseFen(selectedMistake.fen);
    const bestCoords = iccsToCoords(selectedMistake.bestMoveIccs);
    if (!bestCoords) return;
    const notation = formatChineseMove(
      parsed.board,
      bestCoords.fromRow,
      bestCoords.fromCol,
      bestCoords.toRow,
      bestCoords.toCol
    );
    const { nextBoard } = applyMoveOnBoard(
      parsed.board,
      bestCoords.fromRow,
      bestCoords.fromCol,
      bestCoords.toRow,
      bestCoords.toCol
    );
    const oppTurn: Camp = selectedMistake.camp === 'red' ? 'black' : 'red';
    setBoard(nextBoard);
    setTurn(oppTurn);
    setMovesIccs([selectedMistake.bestMoveIccs]);
    setMovesNotation([notation]);
    setLastMove(bestCoords);
    setSelectedSquare(null);
    setPendingTapTarget(null);
    setSolvedNow(false);
    setFailedNow(false);
    setSealDismissed(true);
    setSparringState({
      active: true,
      startPly: 1,
      maxPlies: 10,
      completed: false,
    });
    setStatusMessage('实战发球机已启动：请与大师 AI 续推 5 回合，巩固正着优势！');
  }, [selectedMistake]);

  // 错题发球机模式下的走子执行（支持玩家与 AI 交替走满 5 回合）
  const executeSparringMove = useCallback(
    (
      fromRow: number,
      fromCol: number,
      toRow: number,
      toCol: number,
      curBoard: BoardMatrix,
      curTurn: Camp,
      historyIccs: string[]
    ) => {
      if (!selectedMistake || !sparringState?.active) return;
      const notation = formatChineseMove(curBoard, fromRow, fromCol, toRow, toCol);
      const iccs = coordsToIccs(fromRow, fromCol, toRow, toCol);
      const { nextBoard, captured } = applyMoveOnBoard(curBoard, fromRow, fromCol, toRow, toCol);
      const nextTurn: Camp = curTurn === 'red' ? 'black' : 'red';
      const inChk = isCampInCheck(nextBoard, nextTurn);
      const end = evaluateBoardEndState(nextBoard, nextTurn, 0);
      const isMate = end?.reason === 'checkmate' || end?.reason === 'stalemate';
      const nextHist = [...historyIccs, iccs];

      setBoard(nextBoard);
      setTurn(nextTurn);
      setMovesIccs(nextHist);
      setMovesNotation((prev) => [...prev, notation]);
      setLastMove({ fromRow, fromCol, toRow, toCol });
      setSelectedSquare(null);
      setPendingTapTarget(null);
      setMoveEffect({
        id: Date.now(),
        row: toRow,
        col: toCol,
        isCapture: !!captured,
        isCheck: inChk,
        capturedPiece: captured,
        calloutText: isMate ? '绝杀' : inChk ? '將軍' : captured ? '吃' : undefined,
      });

      playWoodClackSound(toRow, toCol, { isCapture: !!captured, isCheck: inChk, enabled: prefs.soundEnabled });
      speakXiangqiMove(notation, { isCapture: !!captured, isCheck: inChk, isMate, enabled: prefs.voiceEnabled });
      triggerHapticFeedback(isMate ? 'mate' : inChk ? 'check' : captured ? 'capture' : 'move', prefs.hapticsEnabled);

      const elapsedPlies = nextHist.length - sparringState.startPly;
      if (end) {
        setSparringState((prev) => (prev ? { ...prev, completed: true } : prev));
        if (end.winner === selectedMistake.camp) {
          setSolvedNow(true);
          setSealDismissed(false);
          setStatusMessage('发球机推演大捷！已成功将正着优势转化为胜势');
        } else {
          setFailedNow(true);
          setStatusMessage(`发球机推演结束：${end.detail}`);
        }
        return;
      }

      if (elapsedPlies >= sparringState.maxPlies) {
        setSparringState((prev) => (prev ? { ...prev, completed: true } : prev));
        setSolvedNow(true);
        setSealDismissed(false);
        setStatusMessage('已完成 5 回合实战发球机对抗！正着后续行棋稳健');
      } else {
        const curRound = Math.min(5, Math.floor(elapsedPlies / 2) + 1);
        setStatusMessage(`实战发球机推演中 · 第 ${curRound}/5 回合`);
      }
    },
    [selectedMistake, sparringState, prefs.soundEnabled, prefs.voiceEnabled, prefs.hapticsEnabled]
  );

  // 错题发球机模式下 AI 自动应手
  useEffect(() => {
    if (
      !selectedMistake ||
      !sparringState?.active ||
      sparringState.completed ||
      turn === selectedMistake.camp ||
      solvedNow ||
      failedNow
    ) {
      return;
    }
    let cancelled = false;
    setIsResponding(true);
    const timer = window.setTimeout(async () => {
      try {
        const fen = serializeFen(board, turn, 0, Math.floor(movesIccs.length / 2) + 1);
        const res = await engineClient.pickBotMove(fen, 'master');
        if (cancelled) return;
        setIsResponding(false);
        if (res.iccs) {
          const c = iccsToCoords(res.iccs);
          if (c) {
            executeSparringMove(c.fromRow, c.fromCol, c.toRow, c.toCol, board, turn, movesIccs);
          }
        }
      } catch {
        if (!cancelled) setIsResponding(false);
      }
    }, 420);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setIsResponding(false);
    };
  }, [selectedMistake, sparringState, turn, solvedNow, failedNow, board, movesIccs, executeSparringMove]);

  const handleUndoStep = useCallback(() => {
    if (selectedMistake) {
      loadMistake(selectedMistake);
      return;
    }
    if (!selectedPuzzle || movesIccs.length === 0 || streakState?.active) return;
    const removeCount = turn === 'red' && movesIccs.length >= 2 ? 2 : 1;
    const nextHist = movesIccs.slice(0, Math.max(0, movesIccs.length - removeCount));
    const parsed = parseFen(selectedPuzzle.fen);
    let b = parsed.board;
    let t = parsed.turn;
    const nextNotations: string[] = [];
    let last: { fromRow: number; fromCol: number; toRow: number; toCol: number } | null = null;

    for (const iccs of nextHist) {
      const c = iccsToCoords(iccs);
      if (!c) break;
      nextNotations.push(formatChineseMove(b, c.fromRow, c.fromCol, c.toRow, c.toCol));
      b = applyMoveOnBoard(b, c.fromRow, c.fromCol, c.toRow, c.toCol).nextBoard;
      t = t === 'red' ? 'black' : 'red';
      last = c;
    }

    setBoard(b);
    setTurn(t);
    setMovesIccs(nextHist);
    setMovesNotation(nextNotations);
    setLastMove(last);
    setSelectedSquare(null);
    setPendingTapTarget(null);
    setHintTier(0);
    setFallbackHint(null);
    setStatusMessage(null);
    setSolvedNow(false);
    setFailedNow(false);
    setSealDismissed(false);
    setIsResponding(false);
  }, [selectedMistake, loadMistake, selectedPuzzle, movesIccs, streakState?.active, turn]);

  // 古谱与悬念残局黑方自动应手
  useEffect(() => {
    if (!selectedPuzzle || selectedMistake || turn !== 'black' || solvedNow || failedNow || streakLocked || isCheckingStreakMove) {
      return;
    }
    let cancelled = false;
    setIsResponding(true);

    const timer = setTimeout(async () => {
      try {
        const stepIdx = movesIccs.length;
        const scriptedMatches =
          stepIdx < selectedPuzzle.solutionIccs.length &&
          movesIccs.every((m, idx) => m === selectedPuzzle.solutionIccs[idx]);

        let replyIccs: string | null = null;
        if (scriptedMatches) {
          replyIccs = selectedPuzzle.solutionIccs[stepIdx];
        } else {
          const fen = serializeFen(board, 'black', 0, Math.floor(stepIdx / 2) + 1);
          const res = await engineClient.pickBotMove(fen, 'master');
          replyIccs = res.iccs;
        }

        if (cancelled) return;
        setIsResponding(false);
        if (replyIccs) {
          const c = iccsToCoords(replyIccs);
          if (c) {
            void executeMove(c.fromRow, c.fromCol, c.toRow, c.toCol, board, 'black', movesIccs);
          }
        }
      } catch {
        if (!cancelled) setIsResponding(false);
      }
    }, 450);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      setIsResponding(false);
    };
  }, [selectedPuzzle, selectedMistake, turn, solvedNow, failedNow, streakLocked, isCheckingStreakMove, movesIccs, board, executeMove]);

  const handleSquareClick = (row: number, col: number) => {
    if (
      (!selectedPuzzle && !selectedMistake) ||
      solvedNow ||
      failedNow ||
      isResponding ||
      isCheckingStreakMove ||
      mistakeChecking ||
      streakLocked ||
      turn !== activeCamp
    ) {
      return;
    }
    const clicked = board[row][col];

    if (selectedSquare) {
      if (selectedSquare.row === row && selectedSquare.col === col) {
        setSelectedSquare(null);
        setPendingTapTarget(null);
        return;
      }
      if (legalTargets.some((t) => t.toRow === row && t.toCol === col)) {
        if (prefs.confirmMove) {
          if (!pendingTapTarget || pendingTapTarget.row !== row || pendingTapTarget.col !== col) {
            setPendingTapTarget({ row, col });
            triggerHapticFeedback('move', prefs.hapticsEnabled);
            return;
          }
        }
        setPendingTapTarget(null);
        if (selectedMistake) {
          if (sparringState?.active && !sparringState.completed) {
            executeSparringMove(selectedSquare.row, selectedSquare.col, row, col, board, turn, movesIccs);
          } else {
            void executeMistakeMove(selectedSquare.row, selectedSquare.col, row, col);
          }
        } else {
          void executeMove(selectedSquare.row, selectedSquare.col, row, col, board, 'red', movesIccs);
        }
        return;
      }
    }

    if (clicked && clicked.camp === activeCamp) {
      setSelectedSquare({ row, col });
      setPendingTapTarget(null);
    } else if (selectedSquare) {
      playInvalidTapSound(prefs.soundEnabled);
      triggerHapticFeedback('invalid', prefs.hapticsEnabled);
      setSelectedSquare(null);
      setPendingTapTarget(null);
    }
  };

  const handleDropMove = useCallback(
    (fromRow: number, fromCol: number, toRow: number, toCol: number) => {
      if (
        (!selectedPuzzle && !selectedMistake) ||
        solvedNow ||
        failedNow ||
        isResponding ||
        isCheckingStreakMove ||
        mistakeChecking ||
        streakLocked ||
        turn !== activeCamp
      ) {
        return;
      }
      setPendingTapTarget(null);
      if (selectedMistake) {
        if (sparringState?.active && !sparringState.completed) {
          executeSparringMove(fromRow, fromCol, toRow, toCol, board, turn, movesIccs);
        } else {
          void executeMistakeMove(fromRow, fromCol, toRow, toCol);
        }
      } else {
        void executeMove(fromRow, fromCol, toRow, toCol, board, 'red', movesIccs);
      }
    },
    [
      selectedPuzzle,
      selectedMistake,
      solvedNow,
      failedNow,
      isResponding,
      isCheckingStreakMove,
      mistakeChecking,
      streakLocked,
      turn,
      activeCamp,
      sparringState,
      executeSparringMove,
      executeMistakeMove,
      executeMove,
      board,
      movesIccs,
    ]
  );

  // 古谱三阶渐进提示计算
  const isOnScript = useMemo(() => {
    if (!selectedPuzzle || selectedPuzzle.solutionIccs.length === 0) return false;
    const stepIdx = movesIccs.length;
    return (
      stepIdx < selectedPuzzle.solutionIccs.length &&
      movesIccs.every((m, idx) => m === selectedPuzzle.solutionIccs[idx])
    );
  }, [selectedPuzzle, movesIccs]);

  useEffect(() => {
    if (!selectedPuzzle || hintTier < 2 || isOnScript || turn !== 'red' || solvedNow || failedNow) {
      return;
    }
    let cancelled = false;
    setIsComputingHint(true);
    const fen = serializeFen(board, 'red', 0, Math.floor(movesIccs.length / 2) + 1);
    engineClient
      .analyze(fen, { maxDepth: 4, timeLimitMs: 360, multiPv: 1 })
      .then((res) => {
        if (cancelled) return;
        setIsComputingHint(false);
        if (res.bestMoveIccs) {
          setFallbackHint({
            iccs: res.bestMoveIccs,
            notation: res.bestMoveNotation || res.bestMoveIccs,
          });
        }
      })
      .catch(() => {
        if (!cancelled) setIsComputingHint(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPuzzle, hintTier, isOnScript, turn, solvedNow, failedNow, board, movesIccs.length]);

  const hintDetails = useMemo(() => {
    if (!selectedPuzzle || hintTier === 0) return null;
    const stepIdx = movesIccs.length;
    const nextIccs = isOnScript ? selectedPuzzle.solutionIccs[stepIdx] : fallbackHint?.iccs || null;
    const coords = nextIccs ? iccsToCoords(nextIccs) : null;
    const moveText = coords
      ? formatChineseMove(board, coords.fromRow, coords.fromCol, coords.toRow, coords.toCol)
      : fallbackHint?.notation || null;
    return { nextIccs, coords, moveText, offScript: !isOnScript };
  }, [selectedPuzzle, hintTier, movesIccs.length, isOnScript, fallbackHint, board]);

  const hintSquare = useMemo(() => {
    if (selectedMistake && mistakeShowHint) {
      const c = iccsToCoords(selectedMistake.bestMoveIccs);
      return c ? { row: c.fromRow, col: c.fromCol } : null;
    }
    return hintTier >= 2 && hintDetails?.coords ? { row: hintDetails.coords.fromRow, col: hintDetails.coords.fromCol } : null;
  }, [selectedMistake, mistakeShowHint, hintTier, hintDetails]);

  const arrows: BoardArrow[] = useMemo(() => {
    if (selectedMistake && (mistakeShowHint || solvedNow)) {
      return [
        {
          iccs: selectedMistake.bestMoveIccs,
          color: 'var(--xq-accent-jade)',
          label: selectedMistake.bestMoveNotation,
        },
      ];
    }
    if (hintTier >= 3 && hintDetails?.nextIccs) {
      return [{ iccs: hintDetails.nextIccs, color: 'var(--xq-accent-jade)', label: hintDetails.moveText || '正着' }];
    }
    return [];
  }, [selectedMistake, mistakeShowHint, solvedNow, hintTier, hintDetails]);

  const sealStamp: SealStampInfo | null = useMemo(() => {
    if (sealDismissed) return null;
    if (selectedPuzzle && solvedNow) {
      let defeatedKingPos: { row: number; col: number } | null = null;
      for (let r = 0; r < 10; r++) {
        for (let c = 0; c < 9; c++) {
          const piece = board[r][c];
          if (piece && piece.type === 'general' && piece.camp === 'black') {
            defeatedKingPos = { row: r, col: c };
            break;
          }
        }
        if (defeatedKingPos) break;
      }
      return {
        text: '绝杀',
        tone: 'red',
        variant: 'mate',
        subtitle: isMysteryMode
          ? '悬念破局成功'
          : isDailyMode
          ? '每日一局破关擒王'
          : streakState?.active
          ? `连击 ${streakState.score} 题达成`
          : '古谱破关擒王',
        defeatedKingPos,
        lethalMovePos: lastMove ? { row: lastMove.toRow, col: lastMove.toCol } : null,
      };
    }
    if (selectedMistake && solvedNow) return { text: '纠偏', tone: selectedMistake.camp };
    return null;
  }, [sealDismissed, selectedPuzzle, selectedMistake, solvedNow, board, isDailyMode, isMysteryMode, streakState, lastMove]);

  const handleExportDailyCard = useCallback(async () => {
    if (exportingStreakCard) return;
    setExportingStreakCard(true);
    try {
      const token = encodeDuelToken({
        fen: todayInfo.puzzle.fen,
        movesIccs: [],
        title: `每日一局 #${todayInfo.dailyNumber} · ${todayInfo.puzzle.title}`,
        redName: '挑战者（红）',
        blackName: todayInfo.puzzle.source,
      });
      await shareOrDownloadDailyStreakCard({
        dateKey: todayInfo.dateKey,
        dailyNumber: todayInfo.dailyNumber,
        puzzleTitle: todayInfo.puzzle.title,
        stepsUsed: todayDailyRecord?.steps ?? todayInfo.puzzle.expectedSteps,
        parSteps: todayInfo.puzzle.expectedSteps,
        percentile: todayDailyRecord?.percentile ?? dailySolvePercentile ?? 92,
        streakDays: Math.max(1, progress.dailyChallenge.currentStreak),
        rankName: currentRank.name,
        board: parseFen(todayInfo.puzzle.fen).board,
        boardMaterial: prefs.boardMaterial,
        qrUrl: buildDuelShareUrl(token),
      });
    } finally {
      setExportingStreakCard(false);
    }
  }, [
    exportingStreakCard,
    todayInfo,
    todayDailyRecord,
    dailySolvePercentile,
    progress.dailyChallenge.currentStreak,
    currentRank.name,
    prefs.boardMaterial,
  ]);

  const handleExportPuzzleKillPoster = useCallback(
    async (targetPuzzle: PuzzleChallenge, playedIccs?: string[]) => {
      if (exportingKillPoster) return;
      const rawSeq =
        playedIccs && playedIccs.length > 0 ? playedIccs : targetPuzzle.solutionIccs;
      if (rawSeq.length === 0) return;

      setExportingKillPoster(true);
      try {
        const parsed = parseFen(targetPuzzle.fen);
        let curBoard = parsed.board;
        let curTurn: Camp = parsed.turn;
        const frames: {
          boardBefore: BoardMatrix;
          boardAfter: BoardMatrix;
          fromRow: number;
          fromCol: number;
          toRow: number;
          toCol: number;
          notation: string;
          camp: Camp;
          plyNumber: number;
        }[] = [];

        for (let i = 0; i < rawSeq.length; i++) {
          const iccs = rawSeq[i];
          const coords = iccsToCoords(iccs);
          if (!coords) break;
          const notation = formatChineseMove(
            curBoard,
            coords.fromRow,
            coords.fromCol,
            coords.toRow,
            coords.toCol
          );
          const { nextBoard } = applyMoveOnBoard(
            curBoard,
            coords.fromRow,
            coords.fromCol,
            coords.toRow,
            coords.toCol
          );
          frames.push({
            boardBefore: curBoard,
            boardAfter: nextBoard,
            fromRow: coords.fromRow,
            fromCol: coords.fromCol,
            toRow: coords.toRow,
            toCol: coords.toCol,
            notation,
            camp: curTurn,
            plyNumber: i + 1,
          });
          curBoard = nextBoard;
          curTurn = curTurn === 'red' ? 'black' : 'red';
        }

        const picked = frames.slice(-3);
        if (picked.length === 0) return;
        const stepLabels =
          picked.length === 3
            ? ['第一折 · 破卫逼宫', '第二折 · 困兽犹斗', '第三折 · 一锤定音']
            : picked.map((_, idx) => `第 ${idx + 1} 折 · 关键杀着`);

        const posterFrames: ThreeStepKillFrame[] = picked.map((f, idx) => ({
          boardBefore: f.boardBefore,
          boardAfter: f.boardAfter,
          fromRow: f.fromRow,
          fromCol: f.fromCol,
          toRow: f.toRow,
          toCol: f.toCol,
          notation: f.notation,
          camp: f.camp,
          stepTitle: `${stepLabels[idx] || `第 ${idx + 1} 折`}（第 ${f.plyNumber} 手）`,
        }));

        const token = encodeDuelToken({
          fen: targetPuzzle.fen,
          movesIccs: [],
          title: `三步杀招挑战 · ${targetPuzzle.title}`,
          redName: '挑战者（红）',
          blackName: targetPuzzle.source,
        });

        await shareOrDownloadThreeStepKillPoster({
          title: `三步杀招图解 · ${targetPuzzle.title}`,
          subtitle: `${targetPuzzle.source} · ${targetPuzzle.difficulty} · 红先 ${targetPuzzle.expectedSteps} 步杀`,
          frames: posterFrames,
          boardMaterial: prefs.boardMaterial,
          rankName: currentRank.name,
          sealChar: '殺',
          qrUrl: buildDuelShareUrl(token),
        });
      } finally {
        setExportingKillPoster(false);
      }
    },
    [exportingKillPoster, currentRank.name, prefs.boardMaterial]
  );

  // 多邻国式 3 分钟微单元闯关 / 错题回血专注运行台
  if (activeRunnerSession && !selectedPuzzle && !selectedMistake) {
    return (
      <SkillPathLessonRunner
        mode={activeRunnerSession.mode}
        chapter={activeRunnerSession.chapter}
        node={activeRunnerSession.node}
        initialQuestions={activeRunnerSession.questions}
        prefs={prefs}
        progress={progress}
        habit={habit}
        pointsBalance={pointsBalance}
        onUpdateHabit={updateHabit}
        onBuyFullHeartsWithPoints={onSpendPointsForHabit ? handleBuyFullHearts : undefined}
        onCompleteOnboarding={onCompleteOnboarding}
        onMasterTactic={onMasterTactic}
        onClearEndgame={onClearEndgame}
        onMarkPuzzleSolved={onMarkSolved}
        onClearBlindfold={onClearBlindfold}
        onReviewMistakeOutcome={onReviewMistakeOutcome}
        onFinishSession={handleFinishRunnerSession}
        onExit={() => setActiveRunnerSession(null)}
      />
    );
  }

  // 武功秘籍内完整破冰 12 关独立舞台
  if (!selectedPuzzle && !selectedMistake && hubTab === 'library' && freeLibMode === 'onboarding') {
    return (
      <Suspense
        fallback={
          <div className="py-8 text-center text-xs font-medium xq-text-muted">正在展开破冰微课…</div>
        }
      >
        <OnboardingStage
          prefs={prefs}
          progress={progress}
          onCompleteLesson={(lessonId, attempts) => {
            onCompleteOnboarding(lessonId, attempts);
            updateHabit((prev) => grantHabitXp(prev, 8, getLocalDateKey()).nextHabit);
          }}
          onExitToLibrary={() => setFreeLibMode('ancient')}
          onStartGraduationMatch={() => {
            setFreeLibMode('ancient');
            if (onStartGraduationMatch) {
              onStartGraduationMatch();
            } else {
              onGoToPlay?.();
            }
          }}
          onGoToPlay={() => {
            setFreeLibMode('ancient');
            onGoToPlay?.();
          }}
        />
      </Suspense>
    );
  }

  // ========== 专项特训主舞台（多邻国高粘性微习惯中枢） ==========
  if (!selectedPuzzle && !selectedMistake) {
    const clearedNodeTotal = Object.keys(habit.clearedNodes).length;
    const allNodeTotal = ALL_SKILL_PATH_NODES.length;
    const ringRadius = 9;
    const ringCircumference = 2 * Math.PI * ringRadius;
    const ringStrokeOffset = ringCircumference * (1 - dailyGoalPct / 100);

    return (
      <div className="w-full min-w-0 flex flex-col gap-3.5 sm:gap-4 max-w-6xl mx-auto">
        {habitToast && (
          <div
            className="fixed top-16 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-xl text-xs font-medium shadow-lg whitespace-nowrap"
            style={{ backgroundColor: 'var(--xq-text-primary)', color: 'var(--xq-text-inverse)' }}
          >
            {habitToast}
          </div>
        )}

        {/* 顶部修业状态条（连胜薪火 · 今日修业环 · 红心体力 · 周晋级榜；手机端进入背谱棋盘时自动收起释放整屏空间） */}
        <div
          className={`${
            hubTab === 'library' && freeLibMode === 'repertoire' && isDrillingRepertoire
              ? 'hidden lg:grid'
              : 'grid'
          } grid-cols-4 gap-1.5 sm:gap-2.5 p-2 sm:p-2.5 rounded-2xl border xq-surface`}
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          {/* 1. 连胜薪火与护身符 */}
          <button
            type="button"
            onClick={() => setHabitSheetOpen('goal')}
            className="min-h-[46px] px-2 sm:px-3 rounded-xl hover:bg-[var(--xq-bg-hover)] flex items-center justify-center sm:justify-between gap-1.5 cursor-pointer transition-colors"
            title="查看每日连胜与断签护身符"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <Flame
                className={`w-4 h-4 shrink-0 ${habit.streakDays > 0 ? 'fill-current' : ''}`}
                style={{ color: habit.streakDays > 0 ? 'var(--xq-eval-red)' : 'var(--xq-text-muted)' }}
              />
              <div className="text-left min-w-0">
                <div className="text-xs sm:text-sm font-bold font-mono-tabular xq-text-primary leading-tight whitespace-nowrap">
                  {habit.streakDays} 天
                </div>
                <div className="text-[10px] xq-text-muted hidden sm:block whitespace-nowrap">
                  连胜 · 护符×{habit.streakFreezeCount}
                </div>
              </div>
            </div>
            {habit.streakFreezeCount > 0 && (
              <Shield
                className="w-3.5 h-3.5 shrink-0 hidden md:block"
                style={{ color: 'var(--xq-accent-jade)' }}
              />
            )}
          </button>

          {/* 2. 今日修业目标进度环 */}
          <button
            type="button"
            onClick={() => setHabitSheetOpen('goal')}
            className="min-h-[46px] px-2 sm:px-3 rounded-xl hover:bg-[var(--xq-bg-hover)] flex items-center justify-center sm:justify-start gap-1.5 cursor-pointer transition-colors"
            title="调整每日修业目标（15/30/50 XP）"
          >
            <svg className="w-5 h-5 -rotate-90 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <circle
                cx="12"
                cy="12"
                r={ringRadius}
                fill="none"
                stroke="var(--xq-border-strong)"
                strokeWidth="2.6"
              />
              <circle
                cx="12"
                cy="12"
                r={ringRadius}
                fill="none"
                stroke={dailyGoalPct >= 100 ? 'var(--xq-accent-jade)' : 'var(--xq-accent-gold)'}
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringStrokeOffset}
              />
            </svg>
            <div className="text-left min-w-0">
              <div className="text-xs sm:text-sm font-bold font-mono-tabular xq-text-primary leading-tight whitespace-nowrap">
                {todayXp}/{habit.dailyGoalXp}
              </div>
              <div className="text-[10px] xq-text-muted hidden sm:block whitespace-nowrap">
                {dailyGoalPct >= 100 ? '今日已达标' : '今日修业 XP'}
              </div>
            </div>
          </button>

          {/* 3. 红心体力与错题回血 */}
          <button
            type="button"
            onClick={() => setHabitSheetOpen('hearts')}
            className="min-h-[46px] px-2 sm:px-3 rounded-xl hover:bg-[var(--xq-bg-hover)] flex items-center justify-center sm:justify-start gap-1.5 cursor-pointer transition-colors"
            title="红心体力：练错题可免费回血"
          >
            <Heart
              className={`w-4 h-4 shrink-0 ${habit.hearts > 0 ? 'fill-current' : ''}`}
              style={{ color: 'var(--xq-eval-red)' }}
            />
            <div className="text-left min-w-0">
              <div className="text-xs sm:text-sm font-bold font-mono-tabular xq-text-primary leading-tight whitespace-nowrap">
                {habit.hearts}/{habit.maxHearts}
              </div>
              <div className="text-[10px] font-mono-tabular xq-text-muted hidden sm:block whitespace-nowrap">
                {habit.hearts < habit.maxHearts ? `${nextHeartCountdownText} +1` : '体力充沛'}
              </div>
            </div>
          </button>

          {/* 4. 同段位周晋级雅榜 */}
          <button
            type="button"
            onClick={() => setHubTab('league')}
            className="min-h-[46px] px-2 sm:px-3 rounded-xl hover:bg-[var(--xq-bg-hover)] flex items-center justify-center sm:justify-start gap-1.5 cursor-pointer transition-colors"
            title="查看本周棋院晋级排行榜"
          >
            <Trophy className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
            <div className="text-left min-w-0">
              <div className="text-xs sm:text-sm font-bold font-mono-tabular xq-text-primary leading-tight whitespace-nowrap">
                #{leagueInfo.userRank}
              </div>
              <div className="text-[10px] xq-text-muted hidden sm:block truncate">
                {leagueInfo.tierMeta.shortName}
              </div>
            </div>
          </button>
        </div>

        {/* 二级主导航切换：闯关长卷 · 错题回血 · 周晋级榜 · 武功秘籍（手机端深入背谱单谱训练时自动收起释放棋盘空间） */}
        <div
          className={`${
            hubTab === 'library' && freeLibMode === 'repertoire' && isDrillingRepertoire
              ? 'hidden lg:flex'
              : 'flex'
          } items-center justify-between gap-2 flex-wrap min-w-0`}
        >
          <div className="w-full sm:w-auto min-w-0 overflow-x-auto no-scrollbar max-w-full">
            <SegmentedTabs
              ariaLabel="专项特训视图切换"
              value={hubTab}
              onChange={(nextTab) => {
                if (nextTab !== 'library') setIsDrillingRepertoire(false);
                setHubTab(nextTab);
              }}
              items={[
                { id: 'path', label: '闯关长卷' },
                {
                  id: 'refill',
                  label: `错题回血${dueMistakes.length > 0 ? ` (${dueMistakes.length})` : ''}`,
                },
                { id: 'league', label: '周晋级榜' },
                { id: 'library', label: '武功秘籍' },
              ]}
            />
          </div>
          <span className="hidden md:inline text-xs font-mono-tabular xq-text-muted">
            主线已通 {clearedNodeTotal}/{allNodeTotal} 节 · 朱砂印 {habit.collectedSeals.length}/{SKILL_PATH_CHAPTERS.length} 枚
          </span>
        </div>

        {/* ==================== 视图 1：阶梯章节闯关长卷 ==================== */}
        {hubTab === 'path' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start min-w-0">
            {/* 左侧 7 列：宣纸卷轴式 5 卷 S 型阶梯路径 */}
            <div className="lg:col-span-7 min-w-0 flex flex-col gap-5">
              {SKILL_PATH_CHAPTERS.map((chapter, chapterIdx) => {
                const chapterClearedCount = chapter.nodes.filter((n) => Boolean(habit.clearedNodes[n.id])).length;
                const hasSeal = habit.collectedSeals.includes(chapter.seal.id);

                return (
                  <section
                    key={chapter.id}
                    className="rounded-2xl border p-4 sm:p-5 xq-surface flex flex-col gap-4"
                    style={{ borderColor: 'var(--xq-border-subtle)' }}
                  >
                    {/* 卷首大纲横幅 + 朱砂方印 */}
                    <div
                      className="flex items-start justify-between gap-3 pb-3.5 border-b"
                      style={{ borderColor: 'var(--xq-border-subtle)' }}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="text-[11px] font-mono-tabular xq-text-muted flex items-center flex-wrap gap-2">
                          <span>
                            {chapter.volumeLabel} · 进度 {chapterClearedCount}/{chapter.nodes.length} 节
                          </span>
                          {chapter.id === 'ch-3-opening' && (
                            <button
                              type="button"
                              onClick={() => {
                                setHubTab('library');
                                setFreeLibMode('repertoire');
                              }}
                              className="font-sans font-semibold hover:underline cursor-pointer"
                              style={{ color: 'var(--xq-accent-gold)' }}
                            >
                              多分支背谱库 →
                            </button>
                          )}
                        </div>
                        <h2 className="text-base sm:text-lg font-serif-sc font-bold xq-text-primary">
                          {chapter.title}
                        </h2>
                        <p className="text-xs xq-text-secondary leading-relaxed">{chapter.subtitle}</p>
                      </div>

                      {/* 卷末可收集篆刻朱砂方印 */}
                      <div
                        className="w-12 h-12 rounded-xl border-2 flex flex-col items-center justify-center shrink-0 select-none"
                        style={{
                          borderColor: hasSeal ? 'var(--xq-eval-red)' : 'var(--xq-border-strong)',
                          color: hasSeal ? 'var(--xq-eval-red)' : 'var(--xq-text-muted)',
                          backgroundColor: 'var(--xq-bg-elevated)',
                          opacity: hasSeal ? 1 : 0.55,
                        }}
                        title={
                          hasSeal
                            ? `已集齐「${chapter.seal.name}」：${chapter.seal.description}`
                            : `通关本卷全部小节即可加盖「${chapter.seal.name}」`
                        }
                      >
                        <span className="font-serif-sc font-black text-sm leading-none">
                          {chapter.seal.sealText}
                        </span>
                        <span className="text-[9px] mt-0.5">{hasSeal ? '已钤印' : '待解锁'}</span>
                      </div>
                    </div>

                    {/* 卷内 S 型蜿蜒微单元节点序列 */}
                    <div className="relative flex flex-col items-center gap-3 py-1">
                      {chapter.nodes.map((node, nodeIdx) => {
                        const mastery = habit.clearedNodes[node.id];
                        const isCleared = Boolean(mastery);
                        const isFrontier = nextActiveFrontier.node.id === node.id && !isCleared;
                        const prevNodeCleared =
                          nodeIdx === 0 || Boolean(habit.clearedNodes[chapter.nodes[nodeIdx - 1].id]);
                        // 每卷第 1 节默认开放跳章试炼，杜绝有基础棋友被锁死在入门关
                        const isUnlocked = isCleared || isFrontier || prevNodeCleared || nodeIdx === 0 || chapterIdx === 0;
                        const offsetShiftClass =
                          node.offsetStep < 0
                            ? '-translate-x-3 sm:-translate-x-6'
                            : node.offsetStep > 0
                            ? 'translate-x-3 sm:translate-x-6'
                            : '';

                        if (isFrontier) {
                          return (
                            <div
                              key={node.id}
                              className="w-full rounded-2xl border-2 p-3.5 sm:p-4 xq-elevated flex flex-col gap-2.5 transition-all"
                              style={{ borderColor: 'var(--xq-accent-gold)' }}
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="flex items-center gap-3 min-w-0">
                                  <div
                                    className="w-12 h-12 rounded-2xl flex items-center justify-center font-serif-sc font-black text-xl shrink-0"
                                    style={{
                                      backgroundColor: 'var(--xq-accent-gold)',
                                      color: '#FFFFFF',
                                    }}
                                  >
                                    {node.badgeGlyph}
                                  </div>
                                  <div className="min-w-0">
                                    <div
                                      className="text-[11px] font-semibold"
                                      style={{ color: 'var(--xq-accent-gold)' }}
                                    >
                                      当前主线关卡 · 约 {node.estimatedMinutes} 分钟 · +{node.xpReward} XP
                                    </div>
                                    <h3 className="text-sm sm:text-base font-serif-sc font-bold xq-text-primary truncate">
                                      {node.title}
                                    </h3>
                                    <p className="text-xs xq-text-secondary truncate mt-0.5">{node.subtitle}</p>
                                  </div>
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => startNodeSession(chapter, node)}
                                className="w-full min-h-[46px] px-4 rounded-xl xq-btn-primary text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                              >
                                <span>
                                  {habit.hearts > 0
                                    ? `开始闯关（共 ${node.questions.length} 题）`
                                    : '红心已空 · 先回血再闯关'}
                                </span>
                                <ArrowRight className="w-4 h-4 shrink-0" />
                              </button>
                            </div>
                          );
                        }

                        return (
                          <div
                            key={node.id}
                            className={`w-[calc(100%-28px)] sm:w-full max-w-[340px] flex flex-col items-center ${offsetShiftClass}`}
                          >
                            <button
                              type="button"
                              disabled={!isUnlocked}
                              onClick={() => startNodeSession(chapter, node)}
                              className={`w-full min-h-[60px] px-3.5 py-2.5 rounded-2xl border flex items-center justify-between gap-3 text-left transition-colors ${
                                isUnlocked
                                  ? 'xq-elevated hover:border-[var(--xq-border-strong)] cursor-pointer'
                                  : 'opacity-55 cursor-not-allowed'
                              }`}
                              style={{
                                borderColor: isCleared ? 'var(--xq-accent-jade)' : 'var(--xq-border-subtle)',
                              }}
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div
                                  className="w-11 h-11 rounded-full border-2 flex items-center justify-center font-serif-sc font-bold text-base shrink-0"
                                  style={{
                                    borderColor: isCleared
                                      ? 'var(--xq-accent-jade)'
                                      : isUnlocked
                                      ? 'var(--xq-accent-gold)'
                                      : 'var(--xq-border-strong)',
                                    color: isCleared
                                      ? 'var(--xq-accent-jade)'
                                      : isUnlocked
                                      ? 'var(--xq-text-primary)'
                                      : 'var(--xq-text-muted)',
                                    backgroundColor: 'var(--xq-bg-surface)',
                                  }}
                                >
                                  {!isUnlocked ? <Lock className="w-4 h-4" /> : node.badgeGlyph}
                                </div>
                                <div className="min-w-0">
                                  <div className="text-sm font-serif-sc font-bold xq-text-primary truncate">
                                    {node.title}
                                  </div>
                                  <div className="text-[11px] xq-text-muted truncate font-mono-tabular">
                                    {node.questions.length} 题 · +{node.xpReward} XP
                                    {node.isBossNode ? ' · 卷末试炼' : ''}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                {isCleared && mastery ? (
                                  <div className="flex items-center gap-0.5" aria-label={`已获 ${mastery.stars} 星`}>
                                    {[1, 2, 3].map((st) => (
                                      <Star
                                        key={st}
                                        className={`w-3.5 h-3.5 ${st <= mastery.stars ? 'fill-current' : 'opacity-25'}`}
                                        style={{ color: 'var(--xq-accent-gold)' }}
                                      />
                                    ))}
                                  </div>
                                ) : isUnlocked ? (
                                  <span
                                    className="text-xs font-semibold whitespace-nowrap"
                                    style={{ color: 'var(--xq-accent-gold)' }}
                                  >
                                    可挑战
                                  </span>
                                ) : (
                                  <span className="text-[11px] xq-text-muted whitespace-nowrap">待解锁</span>
                                )}
                              </div>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>

            {/* 右侧 5 列：修业伴读侧栏（每日一局快捷卡 + 错题回血站 + 本周晋级微榜） */}
            <aside className="lg:col-span-5 min-w-0 flex flex-col gap-3.5 lg:sticky lg:top-4">
              {/* 每日一局快捷挑战卡 */}
              <div
                className="rounded-2xl border p-4 xq-surface flex flex-col gap-3"
                style={{ borderColor: 'var(--xq-accent-gold)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold flex items-center gap-1.5" style={{ color: 'var(--xq-accent-gold)' }}>
                    <CalendarDays className="w-4 h-4 shrink-0" />
                    <span className="font-mono-tabular">每日一局 #{todayInfo.dailyNumber}</span>
                  </span>
                  <span className="text-xs font-mono-tabular xq-text-muted">
                    {todayDailyRecord ? '今日已打卡' : '+15 XP'}
                  </span>
                </div>
                <div>
                  <h3 className="text-base font-serif-sc font-bold xq-text-primary">{todayInfo.puzzle.title}</h3>
                  <p className="text-xs xq-text-secondary mt-0.5">
                    {todayInfo.puzzle.source} · {todayInfo.puzzle.difficulty} · 红先 {todayInfo.puzzle.expectedSteps} 步杀
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => loadPuzzle(todayInfo.puzzle, true)}
                    className="flex-1 min-h-[44px] px-3.5 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <span>{todayDailyRecord ? '重温今日残局' : '挑战今日一局'}</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                  {todayDailyRecord && (
                    <button
                      type="button"
                      disabled={exportingStreakCard}
                      onClick={handleExportDailyCard}
                      className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50"
                    >
                      <ImageDown className="w-3.5 h-3.5" />
                      <span>海报</span>
                    </button>
                  )}
                </div>
              </div>

              {/* 棋力病历卡 · 今日靶向处方（有实战错题沉淀时自动生成个性化弱项诊断） */}
              {weaknessProfile && (
                <div
                  className="rounded-2xl border p-4 xq-surface flex flex-col gap-2.5"
                  style={{ borderColor: 'var(--xq-accent-jade)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-sm font-serif-sc font-bold flex items-center gap-1.5"
                      style={{ color: 'var(--xq-accent-jade)' }}
                    >
                      <Zap className="w-4 h-4 shrink-0" />
                      <span>棋力病历卡 · 靶向处方</span>
                    </span>
                    <span className="text-xs font-mono-tabular xq-text-muted">
                      均损 {weaknessProfile.avgLossPawns} 兵
                    </span>
                  </div>
                  <div className="text-xs font-semibold xq-text-primary">{weaknessProfile.primarySymptom}</div>
                  <div className="text-[11px] xq-text-muted font-mono-tabular flex items-center flex-wrap gap-1.5">
                    <span>开局失着 {weaknessProfile.phaseCounts.opening}</span>
                    <span aria-hidden="true">·</span>
                    <span>中局漏算 {weaknessProfile.phaseCounts.middlegame}</span>
                    <span aria-hidden="true">·</span>
                    <span>残局失精 {weaknessProfile.phaseCounts.endgame}</span>
                  </div>
                  <p className="text-xs xq-text-secondary leading-relaxed">
                    {weaknessProfile.prescriptionSummary}
                  </p>
                  {weaknessProfile.rxItems[0] && (
                    <button
                      type="button"
                      onClick={() => loadMistake(weaknessProfile.rxItems[0])}
                      className="w-full min-h-[44px] px-3.5 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <span>一键靶向攻坚 · {weaknessProfile.rxItems[0].title}</span>
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  )}
                </div>
              )}

              {/* 错题复练回血闭环卡 */}
              <div
                className="rounded-2xl border p-4 xq-surface flex flex-col gap-2.5"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-serif-sc font-bold xq-text-primary flex items-center gap-1.5">
                    <Heart className="w-4 h-4 fill-current" style={{ color: 'var(--xq-eval-red)' }} />
                    <span>错题复练回血营</span>
                  </span>
                  <span className="text-xs font-mono-tabular xq-text-muted">
                    待巩固 {dueMistakes.length} 题
                  </span>
                </div>
                <p className="text-xs xq-text-secondary leading-relaxed">
                  {progress.mistakeBook.length > 0
                    ? `优先从你实战复盘沉淀的 ${progress.mistakeBook.length} 道错题中抽题，每答对 1 题立回 +1 红心。`
                    : '暂无实战错题时，自动抽取高频基本杀法巩固，随时免费补满红心体力。'}
                </p>
                <button
                  type="button"
                  onClick={() => startHeartRefillSession(3)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl xq-btn-secondary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                  <span>开启 3 题巩固回血（免扣红心 · +24 XP）</span>
                </button>
              </div>

              {/* 同段位周晋级雅榜微缩预览 */}
              <div
                className="rounded-2xl border p-4 xq-surface flex flex-col gap-2.5"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-serif-sc font-bold xq-text-primary flex items-center gap-1.5">
                    <Trophy className="w-4 h-4" style={{ color: 'var(--xq-accent-gold)' }} />
                    <span>{leagueInfo.tierMeta.name}</span>
                  </span>
                  <span className="text-xs font-mono-tabular xq-text-muted">
                    剩 {leagueInfo.daysLeftInWeek} 天结算
                  </span>
                </div>
                <div className="text-xs xq-text-secondary font-mono-tabular">
                  当前位列第 <strong className="xq-text-primary">#{leagueInfo.userRank}</strong> 名 · 本周{' '}
                  <strong style={{ color: 'var(--xq-accent-gold)' }}>{habit.weeklyXp} XP</strong>（前{' '}
                  {leagueInfo.tierMeta.promoteTopN} 名晋级）
                </div>
                <button
                  type="button"
                  onClick={() => setHubTab('league')}
                  className="w-full min-h-[42px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <span>查看完整榜单与同院切磋</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* ==================== 视图 2：错题回血营与实战错题本 ==================== */}
        {hubTab === 'refill' && (
          <div className="flex flex-col gap-4">
            <div
              className="rounded-2xl border p-4 sm:p-5 xq-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3.5"
              style={{ borderColor: 'var(--xq-accent-gold)' }}
            >
              <div className="space-y-1 min-w-0">
                <div className="text-xs font-mono-tabular" style={{ color: 'var(--xq-eval-red)' }}>
                  当前红心 {habit.hearts}/{habit.maxHearts} · 待复习错题 {dueMistakes.length} 道
                </div>
                <h2 className="text-base sm:text-lg font-serif-sc font-bold xq-text-primary">
                  错题复练回血闭环 · 化实战软肋为肌肉记忆
                </h2>
                <p className="text-xs xq-text-secondary leading-relaxed">
                  回血专场走错不扣红心；每答对 1 题当场恢复 +1 颗红心并推进间隔记忆复习框，亦可开启 5 回合实战发球机对抗。
                </p>
              </div>
              <button
                type="button"
                onClick={() => startHeartRefillSession(3)}
                className="min-h-[46px] px-4 rounded-xl xq-btn-primary text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Heart className="w-4 h-4 fill-current shrink-0" />
                <span>连练 3 题快速回血</span>
              </button>
            </div>

            {progress.mistakeBook.length === 0 ? (
              <div
                className="p-8 rounded-2xl border xq-surface text-center flex flex-col items-center gap-2.5"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <BookMarked className="w-8 h-8" style={{ color: 'var(--xq-accent-gold)' }} />
                <div className="text-sm font-bold font-serif-sc xq-text-primary">个人错题本暂无收录</div>
                <p className="text-xs xq-text-secondary max-w-md leading-relaxed">
                  在对弈终局转入「拆棋复盘」运行全盘审局后，亏损较大的失着可一键收入此处，随时用于回血与纠偏演练。
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {visibleMistakes.map((m) => (
                    <div
                      key={m.id}
                      className="xq-card-virtual p-4 rounded-2xl border xq-surface flex flex-col justify-between gap-3"
                      style={{ borderColor: 'var(--xq-border-subtle)' }}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-serif-sc font-bold text-sm xq-text-primary truncate">{m.title}</h3>
                          {m.solved ? (
                            <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-jade)' }} />
                          ) : (
                            <BookMarked className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                          )}
                        </div>
                        <div className="text-xs xq-text-muted mt-1 flex items-center flex-wrap gap-1.5">
                          <span>{m.camp === 'red' ? '红方执子' : '黑方执子'}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            实战误走 <strong className="font-serif-sc">{m.badMoveNotation}</strong>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular" style={{ color: 'var(--xq-eval-red)' }}>
                            亏 {(m.lossCp / 100).toFixed(1)} 兵
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular">{reviewBoxLabel(m.reviewBox)}</span>
                        </div>
                        {m.coachComment && (
                          <p className="text-[11px] xq-text-secondary mt-2 line-clamp-2 leading-relaxed">
                            {m.coachComment}
                          </p>
                        )}
                      </div>

                      <div
                        className="flex items-center justify-between pt-2.5 border-t gap-2"
                        style={{ borderColor: 'var(--xq-border-subtle)' }}
                      >
                        <button
                          type="button"
                          onClick={() => onDeleteMistake(m.id)}
                          title="移除该错题"
                          aria-label="移除该错题"
                          className="min-w-[44px] min-h-[44px] rounded-xl xq-btn-secondary xq-text-muted flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => loadMistake(m)}
                          className="min-h-[44px] px-3.5 rounded-xl xq-btn-primary text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <span>{m.solved ? '发球机巩固' : '单题深练'}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {progress.mistakeBook.length > visibleMistakesCount && (
                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      onClick={() => setVisibleMistakesCount((prev) => prev + 24)}
                      className="min-h-[42px] px-5 rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer"
                    >
                      展开更多错题（剩余 {progress.mistakeBook.length - visibleMistakesCount} 道）
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ==================== 视图 3：同段位周晋级雅榜 ==================== */}
        {hubTab === 'league' && (
          <div className="flex flex-col gap-4 max-w-3xl mx-auto w-full">
            <div
              className="rounded-2xl border p-4 sm:p-5 xq-surface flex flex-col gap-3"
              style={{ borderColor: 'var(--xq-accent-gold)' }}
            >
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                  <div className="text-xs font-mono-tabular xq-text-muted">
                    同段位周晋级赛 · 距本周日晚结算剩余 {leagueInfo.daysLeftInWeek} 天
                  </div>
                  <h2 className="text-lg sm:text-xl font-serif-sc font-bold xq-text-primary mt-0.5">
                    {leagueInfo.tierMeta.name} · 当前第 #{leagueInfo.userRank} 名
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setHubTab('path')}
                  className="min-h-[42px] px-3.5 rounded-xl xq-btn-primary text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <span>闯关赚取 XP</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* 五阶棋院晋升序列指示 */}
              <div className="grid grid-cols-5 gap-1.5 pt-1">
                {WEEKLY_LEAGUE_TIERS.map((t) => {
                  const active = t.id === habit.leagueTier;
                  return (
                    <div
                      key={t.id}
                      className="py-1.5 px-1 rounded-xl border text-center text-[11px] font-serif-sc font-semibold truncate"
                      style={{
                        borderColor: active ? 'var(--xq-accent-gold)' : 'var(--xq-border-subtle)',
                        backgroundColor: active ? 'var(--xq-bg-elevated)' : 'transparent',
                        color: active ? 'var(--xq-accent-gold)' : 'var(--xq-text-muted)',
                      }}
                    >
                      {t.shortName}
                    </div>
                  );
                })}
              </div>
            </div>

            <div
              className="rounded-2xl border overflow-hidden xq-surface divide-y"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            >
              {leagueInfo.standings.map((row, idx) => {
                const prevZone = idx > 0 ? leagueInfo.standings[idx - 1].zone : row.zone;
                const showPromoteDivider = prevZone === 'promote' && row.zone !== 'promote';
                const showDemoteDivider = prevZone !== 'demote' && row.zone === 'demote';

                return (
                  <React.Fragment key={row.id}>
                    {showPromoteDivider && (
                      <div
                        className="px-4 py-1.5 text-[11px] font-medium text-center xq-elevated"
                        style={{ color: 'var(--xq-accent-jade)' }}
                      >
                        ↑ 前 {leagueInfo.tierMeta.promoteTopN} 名周日结算晋级更高棋院 ↑
                      </div>
                    )}
                    {showDemoteDivider && (
                      <div
                        className="px-4 py-1.5 text-[11px] font-medium text-center xq-elevated"
                        style={{ color: 'var(--xq-eval-red)' }}
                      >
                        ↓ 末 {leagueInfo.tierMeta.demoteBottomN} 名处于降级预警区 ↓
                      </div>
                    )}
                    <div
                      className="px-3.5 sm:px-4 py-3 flex items-center justify-between gap-2.5"
                      style={{
                        backgroundColor: row.isCurrentUser ? 'var(--xq-bg-elevated)' : 'transparent',
                      }}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-6 text-center font-mono-tabular text-xs sm:text-sm font-bold shrink-0"
                          style={{
                            color:
                              row.zone === 'promote'
                                ? 'var(--xq-accent-jade)'
                                : row.zone === 'demote'
                                ? 'var(--xq-eval-red)'
                                : 'var(--xq-text-muted)',
                          }}
                        >
                          {row.rank}
                        </span>
                        <div
                          className="w-9 h-9 rounded-xl border flex items-center justify-center font-serif-sc font-bold text-sm shrink-0"
                          style={{
                            borderColor: row.isCurrentUser ? 'var(--xq-accent-gold)' : 'var(--xq-border-strong)',
                            color: row.isCurrentUser ? 'var(--xq-eval-red)' : 'var(--xq-text-primary)',
                          }}
                        >
                          {row.sealChar}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-serif-sc font-bold xq-text-primary truncate">
                            {row.nickname}
                          </div>
                          <div className="text-[11px] xq-text-muted font-mono-tabular truncate">
                            {row.elo} ELO · {row.styleTag}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <span
                          className="font-mono-tabular text-xs sm:text-sm font-bold"
                          style={{ color: row.isCurrentUser ? 'var(--xq-accent-gold)' : 'var(--xq-text-primary)' }}
                        >
                          {row.weeklyXp} XP
                        </span>
                        {!row.isCurrentUser && (
                          <button
                            type="button"
                            onClick={() => {
                              updateHabit((prev) => {
                                const already = prev.challengedPeerIds.includes(row.id);
                                const nextBase = already ? prev : grantHabitXp(prev, 5, getLocalDateKey()).nextHabit;
                                return {
                                  ...nextBase,
                                  challengedPeerIds: already
                                    ? prev.challengedPeerIds
                                    : [...prev.challengedPeerIds, row.id],
                                };
                              });
                              onSendToPlay({
                                baseFen: STANDARD_FEN,
                                movesIccs: [],
                                redName: userNickname || '我方（红）',
                                blackName: `${row.nickname}（${row.styleTag}）`,
                                opponentMode: 'ai',
                                difficulty: leagueInfo.tierMeta.aiSparDifficulty,
                                humanCamp: 'red',
                              });
                            }}
                            className="min-h-[38px] px-2.5 rounded-lg xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <Swords className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                            <span>{row.challenged ? '再战' : '切磋'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        )}

        {/* ==================== 视图 4：武功秘籍全览（开 · 中 · 残 · 心算 四大训练支柱） ==================== */}
        {hubTab === 'library' && (
          <div className="w-full min-w-0 flex flex-col gap-3.5">
            <div
              className={`${
                freeLibMode === 'repertoire' && isDrillingRepertoire ? 'hidden lg:flex' : 'flex'
              } flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0`}
            >
              <div className="w-full sm:w-auto min-w-0 overflow-x-auto no-scrollbar max-w-full">
                <SegmentedTabs
                  size="sm"
                  ariaLabel="武功秘籍分类切换"
                  value={freeLibMode}
                  onChange={(nextMode) => {
                    if (nextMode !== 'repertoire') setIsDrillingRepertoire(false);
                    setFreeLibMode(nextMode);
                  }}
                  items={[
                    {
                      id: 'repertoire',
                      label: `开局背谱 (${clearedRepertoireCount}/${totalRepertoireCount})`,
                    },
                    {
                      id: 'tactics',
                      label: `基本杀法 (${Object.keys(progress.masteredTactics || {}).length}/${TACTIC_ENCYCLOPEDIA.length})`,
                    },
                    {
                      id: 'endgame',
                      label: `实用残局 (${Object.keys(progress.endgameClears || {}).length}/${ENDGAME_THEORY_LIST.length})`,
                    },
                    { id: 'ancient', label: `古谱连击 (${solvedCount}/${totalCount})` },
                    { id: 'blindfold', label: '盲棋心算' },
                    { id: 'onboarding', label: `破冰微课 (${onboardingDoneCount}/${ONBOARDING_LESSONS.length})` },
                  ]}
                />
              </div>
              <span className="hidden xl:inline text-[11px] xq-text-muted font-mono-tabular whitespace-nowrap">
                开 · 中 · 残 · 心算独门绝学
              </span>
            </div>

            {freeLibMode === 'ancient' && (
              <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                {/* 每日一局 */}
                <div
                  className="p-3 sm:p-5 rounded-2xl border xq-elevated flex flex-col justify-between gap-2.5 sm:gap-3"
                  style={{ borderColor: 'var(--xq-accent-gold)' }}
                >
                  <div className="min-w-0">
                    <div
                      className="flex items-center flex-wrap gap-1.5 text-[11px] sm:text-xs font-semibold"
                      style={{ color: 'var(--xq-accent-gold)' }}
                    >
                      <CalendarDays className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                      <span className="font-mono-tabular">每日 #{todayInfo.dailyNumber}</span>
                    </div>
                    <h2 className="text-sm sm:text-lg font-bold font-serif-sc xq-text-primary mt-1 truncate">
                      {todayInfo.puzzle.title}
                    </h2>
                    <p className="text-[11px] sm:text-xs xq-text-secondary mt-0.5 line-clamp-1 sm:line-clamp-none">
                      {todayDailyRecord
                        ? `今日已破关（${todayDailyRecord.steps} 步）`
                        : `${todayInfo.puzzle.source} · ${todayInfo.puzzle.expectedSteps} 步杀`}
                    </p>
                  </div>
                  <div className="flex items-center justify-end gap-1.5 sm:gap-2 shrink-0 flex-wrap">
                    {todayDailyRecord && (
                      <button
                        type="button"
                        disabled={exportingStreakCard}
                        onClick={handleExportDailyCard}
                        className="hidden sm:flex min-h-[40px] px-3 rounded-xl xq-btn-secondary text-xs font-medium items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <ImageDown className="w-4 h-4 shrink-0" />
                        <span>{exportingStreakCard ? '合成中…' : '战绩卡'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => loadPuzzle(todayInfo.puzzle, true)}
                      className="w-full sm:w-auto min-h-[40px] sm:min-h-[44px] px-3 sm:px-4 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <span>{todayDailyRecord ? '重刷今日局' : '迎战今日局'}</span>
                      <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                    </button>
                  </div>
                </div>

                {/* 3 滴血杀法连击挑战 */}
                <div
                  className="p-3 sm:p-5 rounded-2xl border xq-surface flex flex-col justify-between gap-2.5 sm:gap-3"
                  style={{ borderColor: 'var(--xq-border-strong)' }}
                >
                  <div className="min-w-0">
                    <div
                      className="flex items-center flex-wrap gap-1.5 text-[11px] sm:text-xs font-semibold"
                      style={{ color: 'var(--xq-eval-red)' }}
                    >
                      <Zap className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                      <span>杀法连击 · 最高 {progress.puzzleStreakBest || 0}</span>
                    </div>
                    <h2 className="text-sm sm:text-lg font-bold font-serif-sc xq-text-primary mt-1 truncate">
                      3 滴血无提示闯关
                    </h2>
                    <p className="text-[11px] sm:text-xs xq-text-secondary mt-0.5 line-clamp-1 sm:line-clamp-none">
                      1★→3★ 连续破关，考验一眼杀棋直觉
                    </p>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={startStreakMode}
                      className="w-full sm:w-auto min-h-[40px] sm:min-h-[44px] px-3 sm:px-4 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <span>开始连击</span>
                      <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {freeLibMode === 'repertoire' ? (
              <Suspense
                fallback={
                  <div className="py-8 text-center text-xs font-medium xq-text-muted">正在展开多分支开局背谱库…</div>
                }
              >
                <ProRepertoireTrainer
                  prefs={prefs}
                  progress={progress}
                  quickJump={localRepJump}
                  onConsumeQuickJump={() => setLocalRepJump(null)}
                  onActiveTreeChange={setIsDrillingRepertoire}
                  onUpdateMastery={onUpdateRepertoireMastery}
                  onSaveCustomRepertoire={onSaveCustomRepertoire}
                  onDeleteCustomRepertoire={onDeleteCustomRepertoire}
                  onLoadIntoStudy={(payload) =>
                    onSendToAnalysis({
                      baseFen: payload.baseFen,
                      movesIccs: payload.movesIccs,
                      currentPly: payload.currentPly,
                      flipped: payload.flipped,
                      title: payload.title,
                      redName: payload.redName,
                      blackName: payload.blackName,
                    })
                  }
                  onSendToPlay={onSendToPlay}
                />
              </Suspense>
            ) : freeLibMode === 'tactics' ? (
              <Suspense
                fallback={
                  <div className="py-8 text-center text-xs font-medium xq-text-muted">正在加载基本杀法库…</div>
                }
              >
                <TacticEncyclopediaView
                  prefs={prefs}
                  progress={progress}
                  onMasterTactic={(id, att) => {
                    onMasterTactic(id, att);
                    updateHabit((prev) => grantHabitXp(prev, 10, getLocalDateKey()).nextHabit);
                  }}
                />
              </Suspense>
            ) : freeLibMode === 'endgame' ? (
              <Suspense
                fallback={
                  <div className="py-8 text-center text-xs font-medium xq-text-muted">正在加载实用残局库…</div>
                }
              >
                <EndgameTheoryView
                  prefs={prefs}
                  progress={progress}
                  onClearEndgame={(id, st) => {
                    onClearEndgame(id, st);
                    updateHabit((prev) => grantHabitXp(prev, 12, getLocalDateKey()).nextHabit);
                  }}
                />
              </Suspense>
            ) : freeLibMode === 'blindfold' ? (
              <Suspense
                fallback={
                  <div className="py-8 text-center text-xs font-medium xq-text-muted">正在加载盲棋心算台…</div>
                }
              >
                <BlindfoldTrainView
                  prefs={prefs}
                  progress={progress}
                  onClearBlindfold={(id, att) => {
                    onClearBlindfold(id, att);
                    updateHabit((prev) => grantHabitXp(prev, 12, getLocalDateKey()).nextHabit);
                  }}
                />
              </Suspense>
            ) : (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="self-start overflow-x-auto no-scrollbar max-w-full">
                    <SegmentedTabs
                      ariaLabel="残局分类筛选"
                      value={categoryFilter}
                      onChange={setCategoryFilter}
                      items={[
                        { id: 'all', label: '全部' },
                        { id: 'tactics', label: '经典杀法' },
                        { id: 'ancient', label: '古谱名局' },
                      ]}
                    />
                  </div>

                  <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
                    <div className="relative flex-1 sm:w-52">
                      <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 xq-text-muted pointer-events-none" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="搜索残局名称或典籍"
                        className="w-full min-h-[44px] pl-8 pr-3 py-2 rounded-xl border text-xs xq-surface xq-text-primary focus:outline-none focus:border-[var(--xq-accent-gold)]"
                        style={{ borderColor: 'var(--xq-border-subtle)' }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setOnlyUnsolved((v) => !v)}
                      className={`min-h-[44px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                        onlyUnsolved ? 'xq-btn-primary' : 'xq-btn-secondary'
                      }`}
                    >
                      仅看未破
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {visiblePuzzles.map((p) => {
                    const solved = progress.solvedPuzzles[p.id];
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => loadPuzzle(p)}
                        className="xq-card-virtual text-left p-4 rounded-2xl border xq-surface hover:border-[var(--xq-border-strong)] transition-colors cursor-pointer flex flex-col justify-between gap-3"
                        style={{ borderColor: 'var(--xq-border-subtle)' }}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="font-serif-sc font-bold text-base xq-text-primary truncate">{p.title}</h3>
                            {solved ? (
                              <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-jade)' }} />
                            ) : (
                              <Trophy className="w-4 h-4 shrink-0 xq-text-muted" />
                            )}
                          </div>
                          <div className="text-xs xq-text-muted mt-1 flex items-center gap-1.5">
                            <span>{p.source}</span>
                            <span aria-hidden="true">·</span>
                            <span>{p.difficulty}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">{p.expectedSteps} 步杀</span>
                          </div>
                        </div>
                        <div
                          className="flex items-center justify-between text-xs pt-2.5 border-t"
                          style={{ borderColor: 'var(--xq-border-subtle)' }}
                        >
                          <span style={{ color: solved ? 'var(--xq-accent-jade)' : 'var(--xq-text-secondary)' }}>
                            {solved ? `已破关 · 最优 ${solved.bestMoves} 步` : '待挑战'}
                          </span>
                          <span
                            className="font-medium flex items-center gap-0.5"
                            style={{ color: 'var(--xq-accent-gold)' }}
                          >
                            入局 <ArrowRight className="w-3.5 h-3.5" />
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {filteredPuzzles.length > visiblePuzzlesCount && (
                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      onClick={() => setVisiblePuzzlesCount((prev) => prev + 24)}
                      className="min-h-[42px] px-5 rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer"
                    >
                      展开更多残局（剩余 {filteredPuzzles.length - visiblePuzzlesCount} 局）
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* 连胜薪火与每日目标设置抽屉 */}
        <BottomSheetModal
          open={habitSheetOpen === 'goal'}
          onClose={() => setHabitSheetOpen(null)}
          title="每日修业目标与连胜薪火"
          titleIcon={<Flame className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-eval-red)' }} />}
          closeLabel="关闭窗口"
          maxWidthClass="sm:max-w-md"
          alignMobileCenter
        >
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-3 divide-x rounded-xl border py-3 xq-surface text-center" style={{ borderColor: 'var(--xq-border-subtle)' }}>
              <div>
                <div className="text-[11px] xq-text-muted">当前连胜</div>
                <div className="text-base font-bold font-mono-tabular xq-text-primary">{habit.streakDays} 天</div>
              </div>
              <div>
                <div className="text-[11px] xq-text-muted">最长纪录</div>
                <div className="text-base font-bold font-mono-tabular xq-text-primary">{habit.bestStreakDays} 天</div>
              </div>
              <div>
                <div className="text-[11px] xq-text-muted">断签护身符</div>
                <div className="text-base font-bold font-mono-tabular" style={{ color: 'var(--xq-accent-jade)' }}>
                  {habit.streakFreezeCount}/{MAX_STREAK_FREEZES} 枚
                </div>
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold xq-text-secondary mb-2">设定每日修业目标档位</div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { xp: 15, name: '闲庭 · 15 XP', sub: '每日 1 节' },
                    { xp: 30, name: '笃行 · 30 XP', sub: '每日 2 节' },
                    { xp: 50, name: '精进 · 50 XP', sub: '冲榜推荐' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.xp}
                    type="button"
                    onClick={() => updateHabit((prev) => ({ ...prev, dailyGoalXp: opt.xp }))}
                    className={`min-h-[54px] px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                      habit.dailyGoalXp === opt.xp ? 'xq-btn-primary font-semibold' : 'xq-btn-secondary'
                    }`}
                  >
                    <span className="text-xs whitespace-nowrap">{opt.name}</span>
                    <span className="text-[10px] opacity-80 whitespace-nowrap">{opt.sub}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3.5 rounded-xl border xq-surface flex flex-col gap-2.5" style={{ borderColor: 'var(--xq-border-subtle)' }}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold xq-text-primary flex items-center gap-1.5">
                  <Shield className="w-4 h-4" style={{ color: 'var(--xq-accent-jade)' }} />
                  <span>断签护身符（荣誉工坊兑换）</span>
                </span>
                <span className="text-xs font-mono-tabular xq-text-muted">余额 {pointsBalance} 积分</span>
              </div>
              <p className="text-xs xq-text-secondary leading-relaxed">
                装备后若某日忙于俗务漏签，次日上线将自动消耗 1 枚护身符，守护你的连胜火苗不灭。
              </p>
              <button
                type="button"
                disabled={
                  habit.streakFreezeCount >= MAX_STREAK_FREEZES || pointsBalance < STREAK_FREEZE_COST_POINTS
                }
                onClick={handleBuyStreakFreeze}
                className="w-full min-h-[44px] px-3.5 rounded-xl xq-btn-secondary text-xs font-semibold cursor-pointer disabled:opacity-45"
              >
                {habit.streakFreezeCount >= MAX_STREAK_FREEZES
                  ? `护身符已满（${MAX_STREAK_FREEZES}/${MAX_STREAK_FREEZES}）`
                  : `消耗 ${STREAK_FREEZE_COST_POINTS} 荣誉积分兑换 1 枚`}
              </button>
            </div>
          </div>
        </BottomSheetModal>

        {/* 红心体力与免费回血抽屉 */}
        <BottomSheetModal
          open={habitSheetOpen === 'hearts'}
          onClose={() => setHabitSheetOpen(null)}
          title="红心体力与错题回血"
          titleIcon={<Heart className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-eval-red)' }} />}
          closeLabel="关闭窗口"
          maxWidthClass="sm:max-w-md"
          alignMobileCenter
        >
          <div className="flex flex-col gap-3.5">
            <div className="flex items-center justify-between p-3.5 rounded-xl xq-surface">
              <div className="flex items-center gap-1.5">
                {Array.from({ length: habit.maxHearts }).map((_, idx) => (
                  <Heart
                    key={idx}
                    className={`w-5 h-5 ${idx < habit.hearts ? 'fill-current' : 'opacity-25'}`}
                    style={{ color: 'var(--xq-eval-red)' }}
                  />
                ))}
              </div>
              <span className="text-xs font-mono-tabular xq-text-secondary">
                {habit.hearts < habit.maxHearts ? `下颗恢复 ${nextHeartCountdownText}` : '5/5 已满格'}
              </span>
            </div>

            <p className="text-xs xq-text-secondary leading-relaxed">
              主线微单元走错一步扣 1 心，促使落子前先算清变化。红心不足时无需等待或付费，进入错题回血专练每过 1 题立回 +1 心！
            </p>

            <button
              type="button"
              onClick={() => startHeartRefillSession(3)}
              className="w-full min-h-[46px] px-4 rounded-xl xq-btn-primary text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>免费练错题 · 每题立回 +1 红心</span>
            </button>

            {habit.hearts < habit.maxHearts && onSpendPointsForHabit && (
              <button
                type="button"
                disabled={pointsBalance < HEART_FULL_REFILL_COST_POINTS}
                onClick={handleBuyFullHearts}
                className="w-full min-h-[44px] px-4 rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer disabled:opacity-45"
              >
                消耗 {HEART_FULL_REFILL_COST_POINTS} 荣誉积分立即补满（当前余 {pointsBalance} 分）
              </button>
            )}
          </div>
        </BottomSheetModal>

        <span className="hidden">
          <Award className="w-0 h-0" />
        </span>
      </div>
    );
  }

  // 错题本复练视图（5回合发球机深练）
  if (selectedMistake) {
    const idx = progress.mistakeBook.findIndex((m) => m.id === selectedMistake.id);
    const nextMistake = idx >= 0 && idx + 1 < progress.mistakeBook.length ? progress.mistakeBook[idx + 1] : null;

    return (
      <div className="w-full min-w-0 grid grid-cols-1 lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)] gap-4 lg:gap-5 items-start">
        <div className="min-w-0 flex flex-col gap-2.5 sm:gap-3">
          <BoardStageHeader
            backLabel="返回回血营"
            onBack={() => {
              setSelectedMistake(null);
              setHubTab('refill');
            }}
            title={selectedMistake.title}
            subtitle={`${selectedMistake.camp === 'red' ? '红方寻正着' : '黑方寻正着'} · 原漏着 ${selectedMistake.badMoveNotation} · ${reviewBoxLabel(selectedMistake.reviewBox)}`}
          />

          <XiangqiBoard
            board={board}
            flipped={selectedMistake.camp === 'black'}
            craftStyle={prefs.pieceCraft}
            boardMaterial={prefs.boardMaterial}
            showCoordinates={prefs.showCoordinates}
            selectedSquare={selectedSquare}
            legalTargets={legalTargets}
            lastMove={lastMove}
            hintSquare={hintSquare}
            arrows={arrows}
            moveEffect={moveEffect}
            inkEffectsEnabled={prefs.inkEffectsEnabled !== false}
            inCheckCamp={isCampInCheck(board, turn) ? turn : null}
            pendingConfirmTarget={pendingTapTarget}
            sealStamp={sealStamp}
            onDismissSeal={() => setSealDismissed(true)}
            canDragPiece={canDragPiece}
            getLegalTargetsForDrag={getLegalTargetsForDrag}
            onDropMove={handleDropMove}
            onSquareClick={handleSquareClick}
          />

          {(mistakeShowHint || solvedNow) && (
            <div className="xq-board-stage p-3 rounded-xl border xq-elevated text-xs xq-text-primary leading-relaxed" style={{ borderColor: 'var(--xq-border-subtle)' }}>
              <span className="font-semibold mr-1.5" style={{ color: 'var(--xq-accent-gold)' }}>
                教练提示：
              </span>
              <span>
                本局面建议走出 <strong className="font-serif-sc">{selectedMistake.bestMoveNotation}</strong>
                {selectedMistake.coachComment ? `。${selectedMistake.coachComment}` : ''}
              </span>
            </div>
          )}

          {statusMessage && (
            <div
              className="xq-board-stage p-3 rounded-xl border xq-elevated flex flex-wrap items-center justify-between gap-2"
              style={{
                borderColor: solvedNow || sparringState?.active ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)',
              }}
            >
              <span
                className="text-xs font-semibold"
                style={{
                  color: solvedNow || sparringState?.active ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)',
                }}
              >
                {statusMessage}
              </span>
              <div className="flex items-center flex-wrap gap-2">
                {solvedNow && !sparringState?.active && (
                  <button
                    type="button"
                    onClick={handleStartMistakeSparring}
                    className="min-h-[42px] px-3 rounded-lg xq-btn-primary text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Swords className="w-3.5 h-3.5 shrink-0" />
                    <span>继续与 AI 推演 5 回合（发球机）</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => loadMistake(selectedMistake)}
                  className="min-h-[42px] px-3 rounded-lg xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  再试一次
                </button>
                {solvedNow && nextMistake && (
                  <button
                    type="button"
                    onClick={() => loadMistake(nextMistake)}
                    className="min-h-[42px] px-3 rounded-lg xq-btn-primary text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <span>下一题</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          <BoardActionDock
            columns={3}
            items={[
              {
                key: 'reset',
                label: '重练此题',
                icon: <RotateCcw className="w-3.5 h-3.5 shrink-0" />,
                onClick: () => loadMistake(selectedMistake),
              },
              {
                key: 'hint',
                label: '查看正着',
                icon: <Lightbulb className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />,
                onClick: () => setMistakeShowHint(true),
              },
              {
                key: 'analyze',
                label: '转拆棋',
                icon: <ArrowRight className="w-3.5 h-3.5 shrink-0" />,
                variant: 'primary',
                onClick: () =>
                  onSendToAnalysis({
                    baseFen: selectedMistake.fen,
                    movesIccs: [selectedMistake.bestMoveIccs],
                    redName: selectedMistake.camp === 'red' ? '纠偏方（红）' : '对手',
                    blackName: selectedMistake.camp === 'black' ? '纠偏方（黑）' : '对手',
                  }),
              },
            ]}
          />
        </div>

        <aside className="min-w-0 rounded-2xl border p-4 sm:p-5 xq-surface flex flex-col gap-3" style={{ borderColor: 'var(--xq-border-subtle)' }}>
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold font-serif-sc xq-text-primary">错题纠偏诊断</h3>
            <span className="text-xs font-mono-tabular" style={{ color: 'var(--xq-eval-red)' }}>
              原亏 {(selectedMistake.lossCp / 100).toFixed(1)} 兵
            </span>
          </div>
          <div className="p-3 rounded-xl xq-elevated text-xs flex flex-col gap-1.5">
            <div>
              <span className="xq-text-muted">实战错着：</span>
              <span className="font-serif-sc font-bold" style={{ color: 'var(--xq-eval-red)' }}>
                {selectedMistake.badMoveNotation}
              </span>
            </div>
            {selectedMistake.coachComment && (
              <p className="xq-text-secondary leading-relaxed">{selectedMistake.coachComment}</p>
            )}
          </div>
          {mistakeChecking && (
            <div className="text-xs xq-text-muted">本地引擎正在评估您的替代应手…</div>
          )}
        </aside>
      </div>
    );
  }

  // 古谱残局 / 连击 / 悬念挑战实战视图
  const activePuzzle = selectedPuzzle!;
  return (
    <div className="w-full min-w-0 grid grid-cols-1 lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)] gap-4 lg:gap-5 items-start">
      <div className="min-w-0 flex flex-col gap-2.5 sm:gap-3">
        {/* P0-B 连击模式状态 HUD */}
        {streakState?.active && (
          <div
            className="xq-board-stage px-3.5 py-2.5 rounded-xl border xq-elevated flex items-center justify-between gap-2"
            style={{ borderColor: 'var(--xq-accent-gold)' }}
          >
            <div className="flex items-center gap-2 text-xs font-mono-tabular xq-text-primary flex-wrap">
              <span>第 {streakState.stage} 题</span>
              <span aria-hidden="true">·</span>
              <span style={{ color: 'var(--xq-accent-jade)' }}>连击 {streakState.score}</span>
              <span aria-hidden="true">·</span>
              <span className="xq-text-muted">最高 {streakState.bestEver}</span>
            </div>
            <div className="flex items-center gap-1 shrink-0" aria-label={`剩余生命 ${streakState.lives} / 3`}>
              {Array.from({ length: streakState.maxLives }).map((_, i) => (
                <Heart
                  key={i}
                  className={`w-4 h-4 ${i < streakState.lives ? 'fill-current' : 'opacity-30'}`}
                  style={{ color: i < streakState.lives ? 'var(--xq-eval-red)' : 'var(--xq-text-muted)' }}
                />
              ))}
              <span className="text-xs font-mono-tabular ml-1 xq-text-secondary">
                {streakState.lives}/{streakState.maxLives}
              </span>
            </div>
          </div>
        )}

        <BoardStageHeader
          backLabel={streakState?.active ? '退出连击' : '返回秘籍'}
          onBack={() => {
            if (streakState?.active) {
              exitStreakMode();
            } else {
              setSelectedPuzzle(null);
              setIsDailyMode(false);
              setIsMysteryMode(false);
              onClearMysteryChallenge?.();
            }
          }}
          leftExtra={
            !streakState?.active ? (
              <button
                type="button"
                onClick={() => setShareModalOpen(true)}
                className="min-h-[44px] px-2.5 rounded-xl xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <QrCode className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                <span>分享码</span>
              </button>
            ) : undefined
          }
          title={`${isMysteryMode ? '悬念残局 · ' : isDailyMode ? `每日一局 #${todayInfo.dailyNumber} · ` : ''}${activePuzzle.title}`}
          subtitle={
            isMysteryMode
              ? `${activePuzzle.source} · 红先独立寻杀`
              : `${activePuzzle.source} · ${activePuzzle.difficulty} · 红先 ${activePuzzle.expectedSteps} 步杀`
          }
        />

        <XiangqiBoard
          board={board}
          flipped={false}
          craftStyle={prefs.pieceCraft}
          boardMaterial={prefs.boardMaterial}
          showCoordinates={prefs.showCoordinates}
          selectedSquare={selectedSquare}
          legalTargets={legalTargets}
          lastMove={lastMove}
          hintSquare={hintSquare}
          arrows={arrows}
          moveEffect={moveEffect}
          inkEffectsEnabled={prefs.inkEffectsEnabled !== false}
          inCheckCamp={isCampInCheck(board, turn) ? turn : null}
          pendingConfirmTarget={pendingTapTarget}
          sealStamp={sealStamp}
          onDismissSeal={() => setSealDismissed(true)}
          canDragPiece={canDragPiece}
          getLegalTargetsForDrag={getLegalTargetsForDrag}
          onDropMove={handleDropMove}
          onSquareClick={handleSquareClick}
        />

        {/* P0-B 连击结束结算卡 */}
        {streakState?.active && streakState.gameOver && (
          <div
            className="xq-board-stage p-4 rounded-2xl border xq-elevated flex flex-col gap-3"
            style={{ borderColor: 'var(--xq-accent-gold)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-serif-sc font-bold text-base xq-text-primary">
                <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                <span>杀法连击挑战结算</span>
              </div>
              <span className="text-xs font-mono-tabular xq-text-muted">最高 {streakState.bestEver} 题</span>
            </div>
            <div className="text-sm xq-text-secondary">
              本次连续闯过 <strong className="font-mono-tabular text-lg xq-text-primary">{streakState.score}</strong> 题，
              {streakState.score >= streakState.bestEver && streakState.score > 0
                ? '已刷新个人最高连击纪录！'
                : '继续保持一眼杀棋直觉！'}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={startStreakMode}
                className="min-h-[44px] px-3 rounded-xl xq-btn-primary text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                再来一轮
              </button>
              <button
                type="button"
                onClick={exitStreakMode}
                className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                返回秘籍
              </button>
            </div>
          </div>
        )}

        {/* 提示与破关状态栏 */}
        {hintTier >= 1 && (
          <div className="xq-board-stage p-3 rounded-xl border xq-elevated text-xs xq-text-primary leading-relaxed" style={{ borderColor: 'var(--xq-border-subtle)' }}>
            <span className="font-semibold mr-1.5" style={{ color: 'var(--xq-accent-gold)' }}>
              {hintDetails?.offScript
                ? hintTier === 1
                  ? isMysteryMode
                    ? '思路提示：'
                    : '已偏离古谱原着：'
                  : isComputingHint
                  ? '本地引擎算杀中…'
                  : '引擎实时引导：'
                : hintTier === 1
                ? '思路口诀：'
                : hintTier === 2
                ? '关键棋子已高亮：'
                : '推荐正着：'}
            </span>
            <span>
              {hintDetails?.offScript
                ? hintTier >= 3 && hintDetails.moveText
                  ? `建议走 ${hintDetails.moveText}（${activePuzzle.hintIdea}）`
                  : hintTier === 2
                  ? `已高亮关键出击棋子（${activePuzzle.hintIdea}）`
                  : isMysteryMode
                  ? activePuzzle.hintIdea
                  : `当前已走出预置主线，再次点击可按需提示关键棋子（${activePuzzle.hintIdea}）`
                : hintTier === 3 && hintDetails?.moveText
                ? `请走 ${hintDetails.moveText}（${activePuzzle.hintIdea}）`
                : activePuzzle.hintIdea}
            </span>
          </div>
        )}

        {statusMessage && !(streakState?.active && streakState.gameOver) && (
          <div
            className="xq-board-stage p-3 rounded-xl border xq-elevated flex flex-wrap items-center justify-between gap-2"
            style={{ borderColor: solvedNow ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)' }}
          >
            <span className="text-xs font-semibold" style={{ color: solvedNow ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)' }}>
              {statusMessage}
            </span>
            <div className="flex items-center gap-2">
              {solvedNow && isDailyMode && (
                <button
                  type="button"
                  disabled={exportingStreakCard}
                  onClick={handleExportDailyCard}
                  className="min-h-[42px] px-3 rounded-lg xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:pointer-events-none"
                >
                  <ImageDown className="w-3.5 h-3.5" />
                  <span>{exportingStreakCard ? '生成中…' : '战绩分享卡'}</span>
                </button>
              )}
              {solvedNow && !streakState?.active && (
                <button
                  type="button"
                  disabled={exportingKillPoster}
                  onClick={() => handleExportPuzzleKillPoster(activePuzzle, movesIccs)}
                  className="min-h-[42px] px-3 rounded-lg xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:pointer-events-none"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                  <span>{exportingKillPoster ? '生成中…' : '三步杀长图'}</span>
                </button>
              )}
              {!streakState?.active && (
                <button
                  type="button"
                  onClick={() => loadPuzzle(activePuzzle, isDailyMode, isMysteryMode)}
                  className="min-h-[42px] px-3 rounded-lg xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  再试一次
                </button>
              )}
              {solvedNow && isMysteryMode && onGoToPlay && (
                <button
                  type="button"
                  onClick={() => {
                    onClearMysteryChallenge?.();
                    onGoToPlay();
                  }}
                  className="min-h-[42px] px-3 rounded-lg xq-btn-primary text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <span>去自由对弈</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              {solvedNow &&
                !isDailyMode &&
                !isMysteryMode &&
                !streakState?.active &&
                (() => {
                  const idx = PUZZLE_CHALLENGES.findIndex((p) => p.id === activePuzzle.id);
                  const nextPuzzle = idx >= 0 && idx + 1 < PUZZLE_CHALLENGES.length ? PUZZLE_CHALLENGES[idx + 1] : null;
                  if (!nextPuzzle) return null;
                  return (
                    <button
                      type="button"
                      onClick={() => loadPuzzle(nextPuzzle)}
                      className="min-h-[42px] px-3 rounded-lg xq-btn-primary text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <span>下一关</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  );
                })()}
            </div>
          </div>
        )}

        <BoardActionDock
          columns={4}
          items={[
            {
              key: 'undo',
              label: '悔棋',
              icon: <Undo2 className="w-3.5 h-3.5 shrink-0" />,
              disabled: movesIccs.length === 0 || !!streakState?.active,
              onClick: handleUndoStep,
            },
            {
              key: 'reset',
              label: '重摆',
              icon: <RotateCcw className="w-3.5 h-3.5 shrink-0" />,
              disabled: !!streakState?.active,
              onClick: () => loadPuzzle(activePuzzle, isDailyMode, isMysteryMode),
            },
            {
              key: 'hint',
              label: streakState?.active
                ? '无提示'
                : hintTier === 0
                ? '提示'
                : hintTier === 1
                ? '点子'
                : hintTier === 2
                ? '正着'
                : '已示正着',
              icon: <Lightbulb className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />,
              disabled: solvedNow || !!streakState?.active || hintTier >= 3,
              onClick: () => {
                if (hintTier >= 3) return;
                if (hintTier === 2 && onConsumeFeature) {
                  onConsumeFeature({
                    feature: 'puzzle_hint',
                    customTitle: `残局查看正着（${activePuzzle.title}）`,
                  });
                }
                setHintTier((t) => (t < 3 ? ((t + 1) as 1 | 2 | 3) : 3));
              },
            },
            {
              key: 'analyze',
              label: '转拆棋',
              icon: <ArrowRight className="w-3.5 h-3.5 shrink-0" />,
              variant: 'primary',
              onClick: () =>
                onSendToAnalysis({
                  baseFen: activePuzzle.fen,
                  movesIccs,
                  redName: '挑战者（红）',
                  blackName: activePuzzle.source,
                }),
            },
          ]}
        />
      </div>

      {/* 右侧解题与同局步数擂台榜栏 */}
      <aside
        className={`min-w-0 rounded-2xl border p-3.5 sm:p-5 xq-surface flex-col gap-3.5 ${
          movesNotation.length === 0 && arenaEntries.length === 0 ? 'hidden lg:flex' : 'flex'
        }`}
        style={{ borderColor: 'var(--xq-border-subtle)' }}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold font-serif-sc xq-text-primary">
            {streakState?.active ? '连击实况' : '闯关记录'}
          </h3>
          <span className="text-xs font-mono-tabular xq-text-muted">{movesNotation.length} 手</span>
        </div>
        {movesNotation.length === 0 ? (
          <div className="p-4 rounded-xl text-xs xq-text-muted text-center xq-elevated">
            {isMysteryMode
              ? '悬念挑战已隐藏参考着法，请红方先手寻杀，黑方将全力防守'
              : '由红方先手破局，黑方将自动应手'}
          </div>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {movesNotation.map((m, idx) => (
              <span
                key={idx}
                className="px-2.5 py-1 rounded-lg text-xs font-serif-sc xq-elevated font-medium"
                style={{ color: idx % 2 === 0 ? 'var(--xq-eval-red)' : 'var(--xq-text-primary)' }}
              >
                {idx + 1}. {m}
              </span>
            ))}
          </div>
        )}

        {arenaEntries.length > 0 && !streakState?.active && (
          <div
            className="pt-3 border-t flex flex-col gap-2"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-serif-sc font-bold xq-text-primary flex items-center gap-1.5">
                <Trophy className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                <span>同局破关步数擂台</span>
              </span>
              <span className="text-[11px] font-mono-tabular xq-text-muted">
                {arenaUserRank ? `我的排名 #${arenaUserRank}` : `标准 ${activePuzzle.expectedSteps} 步杀`}
              </span>
            </div>
            <div className="rounded-xl overflow-hidden divide-y xq-elevated" style={{ borderColor: 'var(--xq-border-subtle)' }}>
              {arenaEntries.slice(0, 5).map((item, idx) => {
                const isMe = item.nickname === (userNickname || '本机棋友');
                return (
                  <div
                    key={item.id}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-4 font-mono-tabular font-bold shrink-0"
                        style={{ color: idx === 0 ? 'var(--xq-accent-gold)' : 'var(--xq-text-muted)' }}
                      >
                        {idx + 1}
                      </span>
                      <span className="font-serif-sc font-semibold truncate xq-text-primary">
                        {item.nickname}
                        {isMe ? '（我）' : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 font-mono-tabular shrink-0">
                      <span className="xq-text-muted text-[11px]">{item.elo}</span>
                      <span
                        className="font-bold"
                        style={{
                          color:
                            item.steps <= activePuzzle.expectedSteps
                              ? 'var(--xq-accent-jade)'
                              : 'var(--xq-text-primary)',
                        }}
                      >
                        {item.steps} 步
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </aside>

      {shareModalOpen && (
        <Suspense fallback={null}>
          <ShareChallengeModal
            open={shareModalOpen}
            title={isDailyMode ? `每日一局 #${todayInfo.dailyNumber} · ${activePuzzle.title}` : activePuzzle.title}
            subtitle={`${activePuzzle.source} · 红先 ${activePuzzle.expectedSteps} 步杀 · 扫码直达破关`}
            fen={activePuzzle.fen}
            movesIccs={[]}
            redName="挑战者（红）"
            blackName={activePuzzle.source}
            board={parseFen(activePuzzle.fen).board}
            boardMaterial={prefs.boardMaterial}
            rankLabel={currentRank.name}
            allowMysteryToggle
            defaultMode="mystery"
            hintIdea={activePuzzle.hintIdea}
            onClose={() => setShareModalOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
};
