/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { lazy, memo, ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minimize2, Monitor } from 'lucide-react';
import { DesktopHandoffModal, DesktopHandoffPayload } from './components/DesktopHandoffModal';
import { NavigationShell } from './components/NavigationShell';
import type { StudyLoadPayload } from './components/OpeningWorkspace';
import type { PersonalCenterSection } from './components/PersonalCenterDrawer';
import type { ExternalLoadPayload } from './components/PlayWorkspace';
import { PosterPreviewModal } from './components/ui/PosterPreviewModal';
import type { QuickAssessmentOutcome } from './data/assessmentPack';
import { getLocalDateKey, recordDailyPuzzleSolve } from './data/dailyPuzzles';
import { PUZZLE_CHALLENGES } from './data/puzzles';
import { AI_PROFILE_MAP, applyRankedMatchOutcome, getRankForElo } from './data/rankSystem';
import { grantHabitXp, normalizeHabitState } from './data/skillPath';

const loadChallengeWorkspace = () =>
  import('./components/ChallengeWorkspace').then((m) => ({ default: m.ChallengeWorkspace }));
const loadPlayWorkspace = () =>
  import('./components/PlayWorkspace').then((m) => ({ default: m.PlayWorkspace }));
const loadOpeningWorkspace = () =>
  import('./components/OpeningWorkspace').then((m) => ({ default: m.OpeningWorkspace }));
const loadStudioWorkspace = () =>
  import('./components/StudioWorkspace').then((m) => ({ default: m.StudioWorkspace }));

const ChallengeWorkspace = lazy(loadChallengeWorkspace);
const PlayWorkspace = lazy(loadPlayWorkspace);
const OpeningWorkspace = lazy(loadOpeningWorkspace);
const StudioWorkspace = lazy(loadStudioWorkspace);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const PersonalCenterDrawer = lazy(() =>
  import('./components/PersonalCenterDrawer').then((m) => ({ default: m.PersonalCenterDrawer }))
);
const LoginModal = lazy(() =>
  import('./components/LoginModal').then((m) => ({ default: m.LoginModal }))
);
import { useOnlineStatus } from './hooks/usePWAInstall';
import {
  authenticateWithBackend,
  clearAuthToken,
  syncArchiveWithBackend,
} from './services/backendApi';
import {
  AccountAuthMethod,
  AccountSessionState,
  AppTheme,
  ChessStyleProfile,
  DifficultyLevel,
  MistakePuzzleItem,
  MobileTab,
  PointsActionId,
  ProRepertoireTree,
  RankTier,
  RepertoireMasteryRecord,
  SavedGameItem,
  TrainingHabitState,
  UserPreferences,
  UserProgress,
} from './types/xiangqi';
import {
  createSimulatedDesktopDevice,
  detectCurrentDevice,
  generateMockSyncConflict,
  loadAccountSession,
  saveAccountSession,
} from './utils/accountSession';
import {
  grantIdempotentReward,
  normalizePointsWallet,
  performDailyCheckIn,
  POINTS_CONFIG,
  QuotaFeatureId,
  spendPointsDirect,
} from './utils/pointsLedger';
import {
  applyPlatformShellAttributes,
  syncShareStateToContainer,
} from './utils/platformBridge';
import { DuelSharePayload, extractDuelFromTextOrUrl } from './utils/shareProtocol';
import {
  loadPreferences,
  loadProgress,
  mergeProgressBackup,
  ParsedBackupPackage,
  savePreferences,
  saveProgress,
} from './utils/storage';
import { STANDARD_FEN } from './utils/xiangqiRules';

const THEME_COLOR_MAP: Record<AppTheme, string> = {
  eyecare: '#E7E0CD',
  light: '#EFF1ED',
  dark: '#141312',
};

/**
 * 冻结后台隐藏 Tab 的重渲染边界：
 * 当某个工作台处于非激活态（isActive = false）时，阻止由全局 progress / prefs 变更触发的无意义后台重绘，
 * 再次切回该 Tab（next.isActive = true）时立即使用最新 props 同步刷新。
 */
const TabActivityBoundary = memo(
  function TabActivityBoundary({ isActive, children }: { isActive: boolean; children: ReactNode }) {
    return <div className={isActive ? 'block' : 'hidden'}>{children}</div>;
  },
  (prev, next) => !prev.isActive && !next.isActive
);

export default function App() {
  const [activeTab, setActiveTab] = useState<MobileTab>('challenge');
  const [visitedTabs, setVisitedTabs] = useState<Record<MobileTab, boolean>>({
    challenge: true,
    play: false,
    opening: false,
    studio: false,
  });
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadPreferences());
  const [progress, setProgress] = useState<UserProgress>(() => loadProgress());
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [accountSession, setAccountSession] = useState<AccountSessionState>(() => loadAccountSession());

  useEffect(() => {
    setVisitedTabs((prev) => (prev[activeTab] ? prev : { ...prev, [activeTab]: true }));
    syncShareStateToContainer({
      title: `象棋X · 东方器物美学与智能提分工作台`,
      queryOrUrl: typeof window !== 'undefined' ? window.location.href : '/',
      mode: 'play',
    });
  }, [activeTab]);

  useEffect(() => {
    const env = applyPlatformShellAttributes();
    const conn = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    const isSlowNet = Boolean(conn?.saveData || conn?.effectiveType === '2g' || conn?.effectiveType === 'slow-2g');

    // 在弱网或低端小程序/WebView 容器内延后后台分包预热，确保首屏闯关长卷与微单元零卡顿交互
    const delay1 = env.isLowEndDevice || isSlowNet ? 1200 : 260;
    const delay2 = env.isLowEndDevice || isSlowNet ? 2400 : 750;

    const t1 = window.setTimeout(() => {
      void loadPlayWorkspace();
      void loadOpeningWorkspace();
    }, delay1);
    const t2 = window.setTimeout(() => {
      void loadStudioWorkspace();
    }, delay2);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, []);

  const handlePrefetchTab = useCallback((tab: MobileTab) => {
    if (tab === 'challenge') void loadChallengeWorkspace();
    else if (tab === 'play') void loadPlayWorkspace();
    else if (tab === 'opening') void loadOpeningWorkspace();
    else if (tab === 'studio') void loadStudioWorkspace();
  }, []);
  const [accountDrawerOpen, setAccountDrawerOpen] = useState(false);
  const [accountInitialSection, setAccountInitialSection] = useState<PersonalCenterSection>('card');
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const syncTimerRef = useRef<number | null>(null);
  const hasMountedProgressRef = useRef(false);
  const [externalLoad, setExternalLoad] = useState<ExternalLoadPayload | null>(null);
  const [studyLoad, setStudyLoad] = useState<StudyLoadPayload | null>(null);
  const [mysteryChallenge, setMysteryChallenge] = useState<DuelSharePayload | null>(null);
  const [handoffPayload, setHandoffPayload] = useState<DesktopHandoffPayload | null>(null);
  const studyHandoffGetterRef = useRef<(() => DesktopHandoffPayload) | null>(null);
  const studioHandoffGetterRef = useRef<(() => DesktopHandoffPayload) | null>(null);
  const isOnline = useOnlineStatus();
  const [dayKey, setDayKey] = useState(() => getLocalDateKey());
  const [challengeShortcut, setChallengeShortcut] = useState<{
    id: number;
    target: 'daily' | 'mistakes' | 'onboarding' | 'path' | 'repertoire';
  } | null>(null);
  const [studioShortcut, setStudioShortcut] = useState<{
    id: number;
    target: 'archive';
  } | null>(null);
  const [openingQuickJump, setOpeningQuickJump] = useState<{
    id: number;
    repertoireId: string;
    branchIndex: number;
    cursorPly: number;
  } | null>(null);

  const activeWallet = normalizePointsWallet(progress.pointsWallet, false, dayKey);
  const effectivePrefs = prefs;

  // 跨夜切日或后台唤醒时自动刷新当日免费额度与签到状态
  useEffect(() => {
    const syncDay = () => {
      const next = getLocalDateKey();
      setDayKey((cur) => (cur === next ? cur : next));
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncDay();
    };
    window.addEventListener('focus', syncDay);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', syncDay);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // 同步三态主题到 <html> data-theme、Tailwind dark class 与浏览器 theme-color，防抖写入 localStorage
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', prefs.theme);
    root.classList.toggle('dark', prefs.theme === 'dark');

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', THEME_COLOR_MAP[prefs.theme]);
    }
    const t = window.setTimeout(() => savePreferences(prefs), 80);
    return () => window.clearTimeout(t);
  }, [prefs]);

  useEffect(() => {
    const saveTimer = window.setTimeout(() => saveProgress(progress), 120);
    if (!hasMountedProgressRef.current) {
      hasMountedProgressRef.current = true;
      return () => window.clearTimeout(saveTimer);
    }
    setAccountSession((prev) => {
      if (!prev.isLoggedIn) return prev;
      if (!isOnline) {
        return {
          ...prev,
          sync: {
            ...prev.sync,
            status: 'offline',
            pendingChangesCount: prev.sync.pendingChangesCount + 1,
          },
        };
      }
      if (prev.sync.status === 'conflict') return prev;
      return {
        ...prev,
        sync: {
          ...prev.sync,
          status: 'synced',
          lastSyncedAt: Date.now(),
          pendingChangesCount: 0,
        },
      };
    });
    return () => window.clearTimeout(saveTimer);
  }, [progress, isOnline]);

  useEffect(() => {
    const flushStorage = () => {
      savePreferences(prefsRef.current);
      saveProgress(progressRef.current);
    };
    window.addEventListener('pagehide', flushStorage);
    return () => window.removeEventListener('pagehide', flushStorage);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => saveAccountSession(accountSession), 100);
    return () => window.clearTimeout(t);
  }, [accountSession]);

  useEffect(() => {
    return () => {
      if (syncTimerRef.current) {
        window.clearTimeout(syncTimerRef.current);
      }
    };
  }, []);

  const awardPoints = useCallback(
    (params: {
      action: PointsActionId;
      title: string;
      amount: number;
      idempotencyKey: string;
      dailyTaskId?: 'daily_play' | 'daily_puzzle' | 'daily_mistake';
    }) => {
      const curProgress = progressRef.current;
      const curWallet = normalizePointsWallet(curProgress.pointsWallet);
      const res = grantIdempotentReward(curWallet, params);
      if (!res.granted) return false;
      const nextProgress: UserProgress = {
        ...curProgress,
        pointsWallet: res.nextWallet,
      };
      progressRef.current = nextProgress;
      setProgress(nextProgress);
      return true;
    },
    []
  );

  const handleCheckIn = useCallback(() => {
    const curProgress = progressRef.current;
    const curWallet = normalizePointsWallet(curProgress.pointsWallet);
    const res = performDailyCheckIn(curWallet);
    if (res.alreadyCheckedIn || res.awarded <= 0) {
      return {
        awarded: 0,
        consecutiveDays: res.consecutiveDays,
        alreadyCheckedIn: true,
      };
    }
    const nextProgress: UserProgress = {
      ...curProgress,
      pointsWallet: res.nextWallet,
    };
    progressRef.current = nextProgress;
    setProgress(nextProgress);
    return {
      awarded: res.awarded,
      consecutiveDays: res.consecutiveDays,
      alreadyCheckedIn: false,
    };
  }, []);

  const handleConsumePointsFeature = useCallback(
    (_params: {
      feature: QuotaFeatureId;
      gameFingerprint?: string;
      isExemptFree?: boolean;
      exemptReason?: string;
      customTitle?: string;
    }): boolean => {
      // 带教复盘、残局正着提示与 AI 支招已全面免费开放，不再拦截或扣减积分
      return true;
    },
    []
  );

  const handleCompletePlayMatch = useCallback(
    (plyCount: number) => {
      if (plyCount < 10) return;
      const todayKey = getLocalDateKey();
      awardPoints({
        action: 'daily_play',
        title: '每日对弈完赛任务',
        amount: POINTS_CONFIG.DAILY_TASK_REWARDS.daily_play,
        idempotencyKey: `daily_play:${todayKey}`,
        dailyTaskId: 'daily_play',
      });
    },
    [awardPoints]
  );

  const handleOpenChallengeShortcut = useCallback(
    (target: 'daily' | 'mistakes' | 'onboarding' | 'path' | 'repertoire') => {
      setChallengeShortcut({ id: Date.now(), target });
      setActiveTab('challenge');
    },
    []
  );

  const handleConsumeChallengeShortcut = useCallback(() => {
    setChallengeShortcut(null);
  }, []);

  const handleOpenStudioShortcut = useCallback((target: 'archive') => {
    setStudioShortcut({ id: Date.now(), target });
    setActiveTab('studio');
  }, []);

  const handleConsumeStudioShortcut = useCallback(() => {
    setStudioShortcut(null);
  }, []);

  const handleJumpToRepertoire = useCallback(
    (payload: { repertoireId: string; branchIndex: number; cursorPly: number }) => {
      setOpeningQuickJump({ id: Date.now(), ...payload });
      setActiveTab('challenge');
    },
    []
  );

  const handleConsumeOpeningQuickJump = useCallback(() => {
    setOpeningQuickJump(null);
  }, []);

  const handleUpdatePrefs = useCallback((patch: Partial<UserPreferences>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleRouteToPlay = useCallback((payload: Omit<ExternalLoadPayload, 'id'>) => {
    setExternalLoad({ ...payload, id: Date.now() });
    setActiveTab('play');
  }, []);

  const handleTransferToStudy = useCallback((payload: Omit<StudyLoadPayload, 'id'>) => {
    setStudyLoad({ ...payload, id: Date.now() });
    setActiveTab('opening');
  }, []);

  const handleConsumeStudyLoad = useCallback(() => {
    setStudyLoad(null);
  }, []);

  // 启动或 Hash 变化时解析 URL 中的跨端分享参数（兼容桌面版 #share=... 与移动端 ?xqx=XQX1_...）
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const parseIncomingUrl = () => {
      const href = window.location.href;
      const duel = extractDuelFromTextOrUrl(href);
      if (!duel) return;
      if (duel.mode === 'mystery') {
        setMysteryChallenge(duel);
        setActiveTab('challenge');
      } else {
        handleTransferToStudy({
          baseFen: duel.fen,
          movesIccs: duel.movesIccs,
          currentPly: duel.currentPly,
          flipped: duel.flipped,
          title: duel.title || (duel.fromDesktopShare ? '桌面端 #share= 棋谱' : '分享棋谱拆解'),
          redName: duel.redName || '红方',
          blackName: duel.blackName || '黑方',
          autoRunReview: duel.movesIccs.length >= 2,
        });
      }
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch {
        // ignore history errors
      }
    };

    parseIncomingUrl();
    window.addEventListener('hashchange', parseIncomingUrl);
    return () => window.removeEventListener('hashchange', parseIncomingUrl);
  }, [handleTransferToStudy]);

  const handleSaveGame = useCallback(
    (payload: {
      title: string;
      source?: 'study' | 'play' | 'studio' | 'import';
      baseFen: string;
      movesIccs: string[];
      redName: string;
      blackName: string;
      pgnText?: string;
    }) => {
      const newItem: SavedGameItem = {
        id: `game-${Date.now()}`,
        title: payload.title,
        source: payload.source || 'play',
        createdAt: Date.now(),
        baseFen: payload.baseFen,
        movesIccs: payload.movesIccs,
        redName: payload.redName,
        blackName: payload.blackName,
        pgnText: payload.pgnText,
      };
      setProgress((prev) => ({
        ...prev,
        savedGames: [newItem, ...prev.savedGames].slice(0, 60),
      }));
    },
    []
  );

  const handleDeleteSavedGame = useCallback((id: string) => {
    setProgress((prev) => ({
      ...prev,
      savedGames: prev.savedGames.filter((g) => g.id !== id),
    }));
  }, []);

  const handleRenameSavedGame = useCallback((id: string, title: string) => {
    setProgress((prev) => ({
      ...prev,
      savedGames: prev.savedGames.map((g) => (g.id === id ? { ...g, title } : g)),
    }));
  }, []);

  const handleMarkPuzzleSolved = useCallback(
    (puzzleId: string, steps: number) => {
      const cur = progressRef.current;
      const existing = cur.solvedPuzzles[puzzleId];
      const bestMoves = existing ? Math.min(existing.bestMoves, steps) : steps;
      const nextProgress: UserProgress = {
        ...cur,
        solvedPuzzles: {
          ...cur.solvedPuzzles,
          [puzzleId]: { bestMoves, solvedAt: Date.now() },
        },
      };
      progressRef.current = nextProgress;
      setProgress(nextProgress);

      const puzzle = PUZZLE_CHALLENGES.find((p) => p.id === puzzleId);
      const stars = puzzle?.stars ?? 1;
      const amount =
        stars >= 3
          ? POINTS_CONFIG.MILESTONE_REWARDS.puzzle_star_3
          : stars === 2
          ? POINTS_CONFIG.MILESTONE_REWARDS.puzzle_star_2
          : POINTS_CONFIG.MILESTONE_REWARDS.puzzle_star_1;
      awardPoints({
        action: 'puzzle_first',
        title: `首破古谱「${puzzle?.title || puzzleId}」`,
        amount,
        idempotencyKey: `puzzle_first:${puzzleId}`,
      });
    },
    [awardPoints]
  );

  const handleAddMistakes = useCallback((items: MistakePuzzleItem[]) => {
    if (items.length === 0) return;
    setProgress((prev) => {
      const existingIds = new Set(prev.mistakeBook.map((x) => x.id));
      const fresh = items.filter((x) => !existingIds.has(x.id));
      if (fresh.length === 0) return prev;
      return {
        ...prev,
        mistakeBook: [...fresh, ...prev.mistakeBook].slice(0, 80),
      };
    });
  }, []);

  const handleReviewMistakeOutcome = useCallback(
    (id: string, success: boolean) => {
      const now = Date.now();
      const dayMs = 24 * 60 * 60 * 1000;
      const intervals = [dayMs, 3 * dayMs, 7 * dayMs];
      const cur = progressRef.current;
      const nextProgress: UserProgress = {
        ...cur,
        reviewCompletedCount: success ? (cur.reviewCompletedCount || 0) + 1 : cur.reviewCompletedCount || 0,
        mistakeBook: cur.mistakeBook.map((m) => {
          if (m.id !== id) return m;
          if (success) {
            const nextBox = Math.min(3, (m.reviewBox ?? 0) + 1) as 0 | 1 | 2 | 3;
            const intervalMs = intervals[Math.max(0, nextBox - 1)] ?? 7 * dayMs;
            return {
              ...m,
              solved: true,
              reviewBox: nextBox,
              lastReviewedAt: now,
              nextReviewAt: now + intervalMs,
            };
          }
          return {
            ...m,
            solved: false,
            reviewBox: 0,
            lastReviewedAt: now,
            nextReviewAt: 0,
          };
        }),
      };
      progressRef.current = nextProgress;
      setProgress(nextProgress);

      if (success) {
        const todayKey = getLocalDateKey();
        awardPoints({
          action: 'daily_mistake',
          title: '每日错题本巩固（练对 1 题）',
          amount: POINTS_CONFIG.DAILY_TASK_REWARDS.daily_mistake,
          idempotencyKey: `daily_mistake:${todayKey}`,
          dailyTaskId: 'daily_mistake',
        });
      }
    },
    [awardPoints]
  );

  const handleRecordStreakResult = useCallback((score: number) => {
    setProgress((prev) => ({
      ...prev,
      lastStreakScore: score,
      puzzleStreakBest: Math.max(prev.puzzleStreakBest || 0, score),
    }));
  }, []);

  const handleImportBackup = useCallback((mode: 'merge' | 'overwrite', pkg: ParsedBackupPackage) => {
    if (mode === 'overwrite') {
      setPrefs(pkg.prefs);
      setProgress(pkg.progress);
      return;
    }
    setProgress((prev) => mergeProgressBackup(prev, pkg.progress));
  }, []);

  const handleDeleteMistake = useCallback((id: string) => {
    setProgress((prev) => ({
      ...prev,
      mistakeBook: prev.mistakeBook.filter((m) => m.id !== id),
    }));
  }, []);

  const handleMasterTactic = useCallback(
    (tacticId: string, attempts: number) => {
      const cur = progressRef.current;
      const map = cur.masteredTactics || {};
      const existing = map[tacticId];
      const nextProgress: UserProgress = {
        ...cur,
        masteredTactics: {
          ...map,
          [tacticId]: {
            solvedAt: Date.now(),
            attempts: existing ? Math.min(existing.attempts, attempts) : attempts,
          },
        },
      };
      progressRef.current = nextProgress;
      setProgress(nextProgress);
      awardPoints({
        action: 'tactic_first',
        title: '掌握基本杀法图鉴',
        amount: POINTS_CONFIG.MILESTONE_REWARDS.tactic_first,
        idempotencyKey: `tactic_first:${tacticId}`,
      });
    },
    [awardPoints]
  );

  const handleClearEndgame = useCallback(
    (endgameId: string, steps: number) => {
      const cur = progressRef.current;
      const map = cur.endgameClears || {};
      const existing = map[endgameId];
      const nextProgress: UserProgress = {
        ...cur,
        endgameClears: {
          ...map,
          [endgameId]: {
            bestSteps: existing ? Math.min(existing.bestSteps, steps) : steps,
            clearedAt: Date.now(),
          },
        },
      };
      progressRef.current = nextProgress;
      setProgress(nextProgress);
      awardPoints({
        action: 'endgame_first',
        title: '首破实用残局定式',
        amount: POINTS_CONFIG.MILESTONE_REWARDS.endgame_first,
        idempotencyKey: `endgame_first:${endgameId}`,
      });
    },
    [awardPoints]
  );

  const handleClearAntiTrap = useCallback(
    (scenarioId: string, rounds: number) => {
      const cur = progressRef.current;
      const map = cur.antiTrapClears || {};
      const nextProgress: UserProgress = {
        ...cur,
        antiTrapClears: {
          ...map,
          [scenarioId]: {
            clearedAt: Date.now(),
            rounds: Math.max(1, rounds),
          },
        },
      };
      progressRef.current = nextProgress;
      setProgress(nextProgress);
      awardPoints({
        action: 'opening_first',
        title: '首破防飞刀陷阱专题',
        amount: POINTS_CONFIG.MILESTONE_REWARDS.opening_first,
        idempotencyKey: `anti_trap_first:${scenarioId}`,
      });
    },
    [awardPoints]
  );

  const handleClearBlindfold = useCallback(
    (drillId: string, attempts: number) => {
      const cur = progressRef.current;
      const map = cur.blindfoldCleared || {};
      const existing = map[drillId];
      const nextProgress: UserProgress = {
        ...cur,
        blindfoldCleared: {
          ...map,
          [drillId]: {
            clearedAt: Date.now(),
            attempts: existing ? Math.min(existing.attempts, attempts) : attempts,
          },
        },
      };
      progressRef.current = nextProgress;
      setProgress(nextProgress);
      awardPoints({
        action: 'blindfold_first',
        title: '完成盲棋读谱心算',
        amount: POINTS_CONFIG.MILESTONE_REWARDS.blindfold_first,
        idempotencyKey: `blindfold_first:${drillId}`,
      });
    },
    [awardPoints]
  );

  const handleUpdateHabitState = useCallback(
    (updater: (prev: TrainingHabitState) => TrainingHabitState) => {
      const cur = progressRef.current;
      const prevHabit = normalizeHabitState(cur.habitState, cur);
      const nextHabit = updater(prevHabit);
      const nextProgress: UserProgress = {
        ...cur,
        habitState: nextHabit,
      };
      progressRef.current = nextProgress;
      setProgress(nextProgress);
    },
    []
  );

  const handleSpendPointsForHabit = useCallback(
    (action: 'buy_streak_freeze' | 'buy_heart_refill', cost: number, title: string): boolean => {
      const cur = progressRef.current;
      const res = spendPointsDirect(cur.pointsWallet, { action, title, cost });
      if (!res.ok) return false;
      const nextProgress: UserProgress = {
        ...cur,
        pointsWallet: res.nextWallet,
      };
      progressRef.current = nextProgress;
      setProgress(nextProgress);
      return true;
    },
    []
  );

  const handleAwardHabitMilestonePoints = useCallback(
    (
      action: 'micro_lesson_clear' | 'chapter_seal_unlock',
      idempotencySuffix: string,
      title: string
    ) => {
      const amount = action === 'chapter_seal_unlock' ? 35 : 10;
      awardPoints({
        action,
        title,
        amount,
        idempotencyKey: `${action}:${idempotencySuffix}`,
      });
    },
    [awardPoints]
  );

  const handleUpdateRepertoireMastery = useCallback(
    (repertoireId: string, record: RepertoireMasteryRecord) => {
      const cur = progressRef.current;
      const prevClearedCount = cur.repertoireMastery?.[repertoireId]?.clearedBranchKeys.length || 0;
      const gainedNewBranch = record.clearedBranchKeys.length > prevClearedCount;
      const existingDrill = cur.openingDrills[repertoireId];
      const nextOpeningDrills =
        record.clearedBranchKeys.length > 0
          ? {
              ...cur.openingDrills,
              [repertoireId]: {
                bestAccuracy: existingDrill
                  ? Math.max(existingDrill.bestAccuracy, record.bestAccuracy)
                  : record.bestAccuracy,
                completedAt: record.lastDrilledAt || Date.now(),
              },
            }
          : cur.openingDrills;
      const nextHabit = gainedNewBranch
        ? grantHabitXp(normalizeHabitState(cur.habitState, cur), 10, getLocalDateKey()).nextHabit
        : cur.habitState;
      const nextProgress: UserProgress = {
        ...cur,
        habitState: nextHabit,
        openingDrills: nextOpeningDrills,
        repertoireMastery: {
          ...(cur.repertoireMastery || {}),
          [repertoireId]: record,
        },
      };
      progressRef.current = nextProgress;
      setProgress(nextProgress);
      if (record.clearedBranchKeys.length > 0) {
        awardPoints({
          action: 'opening_first',
          title: '通关开局背谱路线',
          amount: POINTS_CONFIG.MILESTONE_REWARDS.opening_first,
          idempotencyKey: `opening_first:rep:${repertoireId}`,
        });
      }
    },
    [awardPoints]
  );

  const handleSaveCustomRepertoire = useCallback((tree: ProRepertoireTree) => {
    setProgress((prev) => {
      const existing = prev.customRepertoires || [];
      const filtered = existing.filter((r) => r.id !== tree.id);
      return {
        ...prev,
        customRepertoires: [tree, ...filtered].slice(0, 40),
      };
    });
  }, []);

  const handleDeleteCustomRepertoire = useCallback((id: string) => {
    setProgress((prev) => ({
      ...prev,
      customRepertoires: (prev.customRepertoires || []).filter((r) => r.id !== id),
    }));
  }, []);

  const handleRecordRankedResult = useCallback(
    (
      outcome: 1 | 0.5 | 0,
      difficulty: DifficultyLevel,
      isPromotionTrial: boolean
    ): { delta: number; promotedTo: RankTier | null } => {
      const res = applyRankedMatchOutcome(progressRef.current.rankProfile, difficulty, outcome, isPromotionTrial);
      const nextProgress = { ...progressRef.current, rankProfile: res.nextProfile };
      progressRef.current = nextProgress;
      setProgress(nextProgress);
      if (res.promotedTo) {
        awardPoints({
          action: 'rank_promotion',
          title: `段位晋升「${res.promotedTo.name}」`,
          amount: POINTS_CONFIG.MILESTONE_REWARDS.rank_promotion,
          idempotencyKey: `rank_promotion:${res.promotedTo.id}`,
        });
      }
      return { delta: res.delta, promotedTo: res.promotedTo };
    },
    [awardPoints]
  );

  const handleRecordDailySolve = useCallback(
    (dateKey: string, steps: number, parSteps: number): number => {
      const res = recordDailyPuzzleSolve(progressRef.current.dailyChallenge, dateKey, steps, parSteps);
      const nextProgress = { ...progressRef.current, dailyChallenge: res.nextState };
      progressRef.current = nextProgress;
      setProgress(nextProgress);
      awardPoints({
        action: 'daily_puzzle',
        title: '每日一局通关奖励',
        amount: POINTS_CONFIG.DAILY_TASK_REWARDS.daily_puzzle,
        idempotencyKey: `daily_puzzle:${dateKey}`,
        dailyTaskId: 'daily_puzzle',
      });
      return res.percentile;
    },
    [awardPoints]
  );

  const handleCompleteOnboarding = useCallback((lessonId: string, attempts: number) => {
    setProgress((prev) => {
      const existing = prev.onboardingCompleted?.[lessonId];
      const bestAttempts = existing ? Math.min(existing.attempts, attempts) : attempts;
      return {
        ...prev,
        onboardingCompleted: {
          ...prev.onboardingCompleted,
          [lessonId]: { attempts: bestAttempts, completedAt: Date.now() },
        },
      };
    });
  }, []);

  const handleUpdateStyleProfile = useCallback((nextStyle: ChessStyleProfile) => {
    setProgress((prev) => ({
      ...prev,
      styleProfile: nextStyle,
    }));
  }, []);

  const handleDismissFirstRunBanner = useCallback(() => {
    setProgress((prev) => ({
      ...prev,
      firstRunBannerDismissed: true,
    }));
  }, []);

  const handleOpenOnboarding = useCallback(() => {
    handleOpenChallengeShortcut('onboarding');
  }, [handleOpenChallengeShortcut]);

  const handleStartEscortMatch = useCallback(() => {
    handleRouteToPlay({
      baseFen: STANDARD_FEN,
      movesIccs: [],
      opponentMode: 'ai',
      handicap: 'double-horse',
      difficulty: 'beginner',
      humanCamp: 'red',
      escortMode: true,
      enableBlunderGuard: true,
      redName: '我方（红）',
      blackName: '初级电脑',
    });
  }, [handleRouteToPlay]);

  const handleStartRatedExam = useCallback(() => {
    const curRank = getRankForElo(progressRef.current.rankProfile.elo);
    const isPromotion = Boolean(progressRef.current.rankProfile.promotionReadyTierId);
    const difficulty = (isPromotion && curRank.next ? curRank.next : curRank.current).recommendedDifficulty;
    const aiName = AI_PROFILE_MAP[difficulty]?.name || '中级';
    handleRouteToPlay({
      baseFen: STANDARD_FEN,
      movesIccs: [],
      opponentMode: 'ai',
      handicap: 'none',
      difficulty,
      humanCamp: 'red',
      isRatedExam: true,
      isPromotionTrial: isPromotion,
      enableAnalysis: false,
      redName: accountSession.profile?.nickname || '我方（红）',
      blackName: isPromotion ? `晋级守关 · ${aiName}` : `考官 · ${aiName}`,
    });
  }, [accountSession.profile?.nickname, handleRouteToPlay]);

  const handleApplyQuickAssessment = useCallback(
    (outcome: QuickAssessmentOutcome, missedMistakes: MistakePuzzleItem[]) => {
      setProgress((prev) => {
        const prevElo = prev.rankProfile.elo;
        const delta = outcome.calibratedElo - prevElo;
        const existingIds = new Set(prev.mistakeBook.map((x) => x.id));
        const freshMistakes = missedMistakes.filter((m) => !existingIds.has(m.id));
        return {
          ...prev,
          rankProfile: {
            ...prev.rankProfile,
            elo: outcome.calibratedElo,
            peakElo: Math.max(prev.rankProfile.peakElo, outcome.calibratedElo),
            lastDelta: delta,
          },
          mistakeBook: [...freshMistakes, ...prev.mistakeBook].slice(0, 80),
        };
      });
    },
    []
  );

  const handleOpenAccount = useCallback((section: PersonalCenterSection = 'card') => {
    setAccountInitialSection(section);
    setAccountDrawerOpen(true);
  }, []);

  const handleLoginSuccess = useCallback(
    (payload: {
      authMethod: AccountAuthMethod;
      rawIdentifier: string;
      nickname?: string;
      otpCode?: string;
      password?: string;
    }) => {
      void (async () => {
        const res = await authenticateWithBackend({
          prevSession: accountSession,
          authMethod: payload.authMethod,
          rawIdentifier: payload.rawIdentifier,
          credential: payload.otpCode || payload.password || payload.rawIdentifier,
          nickname: payload.nickname,
          isOnline,
        });
        setAccountSession(res.nextSession);
        setLoginModalOpen(false);
        setAccountInitialSection('card');
        setAccountDrawerOpen(true);
      })();
    },
    [accountSession, isOnline]
  );

  const handleUpdateAccountProfile = useCallback((patch: { nickname: string; sealChar: string }) => {
    setAccountSession((prev) => {
      if (!prev.profile) return prev;
      return {
        ...prev,
        profile: {
          ...prev.profile,
          nickname: patch.nickname,
          sealChar: patch.sealChar,
        },
      };
    });
  }, []);

  const handleTriggerSync = useCallback(() => {
    setAccountSession((prev) => ({
      ...prev,
      sync: { ...prev.sync, status: 'syncing' },
    }));
    if (syncTimerRef.current) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(async () => {
      const syncResult = await syncArchiveWithBackend({
        session: accountSession,
        progress: progressRef.current,
        prefs: prefsRef.current,
        isOnline,
      });

      setProgress(() => {
        progressRef.current = syncResult.nextProgress;
        return syncResult.nextProgress;
      });

      setAccountSession(syncResult.nextSession);
    }, 320);
  }, [accountSession, isOnline]);

  const handleToggleSyncPrefs = useCallback((enabled: boolean) => {
    setAccountSession((prev) => ({
      ...prev,
      sync: { ...prev.sync, syncPrefsToCloud: enabled },
    }));
  }, []);

  const handleSimulateConflict = useCallback(() => {
    setAccountSession((prev) => ({
      ...prev,
      sync: {
        ...prev.sync,
        status: 'conflict',
        conflict: generateMockSyncConflict(progressRef.current, prev.sync.devices),
      },
    }));
  }, []);

  const handleResolveConflict = useCallback(
    (strategy: 'merge' | 'cloud-override') => {
      const conflict = accountSession.sync.conflict;
      if (conflict) {
        setProgress((prev) => {
          const targetElo =
            strategy === 'merge'
              ? Math.max(prev.rankProfile.elo, conflict.remoteElo)
              : conflict.remoteElo;
          const delta = targetElo - prev.rankProfile.elo;
          return {
            ...prev,
            rankProfile: {
              ...prev.rankProfile,
              elo: targetElo,
              peakElo: Math.max(prev.rankProfile.peakElo, targetElo),
              rankedGames: prev.rankProfile.rankedGames + 1,
              wins: delta > 0 ? prev.rankProfile.wins + 1 : prev.rankProfile.wins,
              lastDelta: delta !== 0 ? delta : prev.rankProfile.lastDelta,
            },
          };
        });
      }
      setAccountSession((prev) => ({
        ...prev,
        sync: {
          ...prev.sync,
          status: isOnline ? 'synced' : 'offline',
          lastSyncedAt: isOnline ? Date.now() : prev.sync.lastSyncedAt,
          pendingChangesCount: 0,
          conflict: null,
        },
      }));
    },
    [accountSession.sync.conflict, isOnline]
  );

  const handleRemoveDevice = useCallback((deviceId: string) => {
    setAccountSession((prev) => ({
      ...prev,
      sync: {
        ...prev.sync,
        devices: prev.sync.devices.filter((d) => d.id !== deviceId || d.isCurrent),
      },
    }));
  }, []);

  const handleAddSimulatedDesktop = useCallback(() => {
    setAccountSession((prev) => ({
      ...prev,
      sync: {
        ...prev.sync,
        devices: [
          ...prev.sync.devices.filter((d) => d.isCurrent),
          createSimulatedDesktopDevice(),
          ...prev.sync.devices.filter((d) => !d.isCurrent),
        ].slice(0, 6),
      },
    }));
  }, []);

  const handleLogout = useCallback(() => {
    if (syncTimerRef.current) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    clearAuthToken();
    setAccountSession((prev) => ({
      ...prev,
      isLoggedIn: false,
      profile: null,
      sync: {
        ...prev.sync,
        status: 'idle',
        lastSyncedAt: null,
        pendingChangesCount: 0,
        conflict: null,
        devices: [detectCurrentDevice()],
      },
    }));
  }, []);

  const walletProgress = useMemo(
    () => ({ ...progress, pointsWallet: activeWallet }),
    [progress, activeWallet]
  );

  const topContextLabel = useMemo(() => {
    if (activeTab === 'challenge') return '棋力评测';
    if (activeTab === 'play') return '实战对弈';
    if (activeTab === 'opening') return '拆棋复盘';
    return '局面编辑';
  }, [activeTab]);

  const handleTriggerTopDesktopHandoff = useCallback(() => {
    if (activeTab === 'opening' && studyHandoffGetterRef.current) {
      setHandoffPayload(studyHandoffGetterRef.current());
      return;
    }
    if (activeTab === 'studio' && studioHandoffGetterRef.current) {
      setHandoffPayload(studioHandoffGetterRef.current());
      return;
    }
    setHandoffPayload({
      title: '象棋X 当前棋局',
      baseFen: STANDARD_FEN,
      currentFen: STANDARD_FEN,
      movesIccs: [],
      currentPly: 0,
      flipped: false,
      redName: '红方',
      blackName: '黑方',
      branchCount: 1,
      annotationCount: 0,
      pgnText: '',
    });
  }, [activeTab]);

  const topActionSlot = useMemo(() => {
    if (activeTab === 'opening' || activeTab === 'studio') {
      return (
        <button
          type="button"
          onClick={handleTriggerTopDesktopHandoff}
          title="扫码或复制链接，在电脑端无缝继续拆解"
          className="min-h-[36px] px-2.5 rounded-xl xq-btn-secondary text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Monitor className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
          <span>电脑续拆</span>
        </button>
      );
    }
    if (activeTab === 'play') {
      const zen = Boolean(effectivePrefs.zenModeEnabled);
      return (
        <button
          type="button"
          onClick={() => handleUpdatePrefs({ zenModeEnabled: !zen })}
          title={zen ? '退出静心对弈模式' : '隐藏辅助提示，专注棋盘'}
          className={`lg:hidden min-h-[36px] px-2.5 rounded-xl text-[12px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
            zen ? 'xq-btn-primary' : 'xq-btn-secondary'
          }`}
        >
          {zen ? <Minimize2 className="w-3.5 h-3.5 shrink-0" /> : <Maximize2 className="w-3.5 h-3.5 shrink-0" />}
          <span>{zen ? '退出静心' : '静心'}</span>
        </button>
      );
    }
    return null;
  }, [activeTab, effectivePrefs.zenModeEnabled, handleTriggerTopDesktopHandoff, handleUpdatePrefs]);

  return (
    <NavigationShell
      activeTab={activeTab}
      theme={effectivePrefs.theme}
      isOnline={isOnline}
      isLoggedIn={accountSession.isLoggedIn}
      nickname={accountSession.profile?.nickname}
      sealChar={accountSession.profile?.sealChar}
      rankShortName={getRankForElo(progress.rankProfile.elo).current.shortName}
      syncStatus={accountSession.sync.status}
      topContextLabel={topContextLabel}
      topActionSlot={topActionSlot}
      onChangeTab={setActiveTab}
      onPrefetchTab={handlePrefetchTab}
      onOpenSettings={() => setSettingsOpen(true)}
      onOpenAccount={() => handleOpenAccount('card')}
    >
      <Suspense
        fallback={
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-8 flex items-center justify-center">
            <span className="text-xs font-medium xq-text-muted">正在展开棋盘案头…</span>
          </div>
        }
      >
        {(visitedTabs.challenge || activeTab === 'challenge') && (
          <TabActivityBoundary isActive={activeTab === 'challenge'}>
            <ChallengeWorkspace
              prefs={effectivePrefs}
              progress={walletProgress}
              userNickname={accountSession.profile?.nickname}
              userSealChar={accountSession.profile?.sealChar}
              mysteryChallenge={mysteryChallenge}
              onClearMysteryChallenge={() => setMysteryChallenge(null)}
              quickShortcut={challengeShortcut}
              onConsumeQuickShortcut={handleConsumeChallengeShortcut}
              repertoireQuickJump={openingQuickJump}
              onConsumeRepertoireQuickJump={handleConsumeOpeningQuickJump}
              onUpdateRepertoireMastery={handleUpdateRepertoireMastery}
              onSaveCustomRepertoire={handleSaveCustomRepertoire}
              onDeleteCustomRepertoire={handleDeleteCustomRepertoire}
              onUpdateHabitState={handleUpdateHabitState}
              onSpendPointsForHabit={handleSpendPointsForHabit}
              onAwardHabitMilestonePoints={handleAwardHabitMilestonePoints}
              onSendToPlay={(p) =>
                handleRouteToPlay({
                  opponentMode: 'local-pvp',
                  ...p,
                })
              }
              onMarkSolved={handleMarkPuzzleSolved}
              onRecordDailySolve={handleRecordDailySolve}
              onReviewMistakeOutcome={handleReviewMistakeOutcome}
              onRecordStreakResult={handleRecordStreakResult}
              onDeleteMistake={handleDeleteMistake}
              onMasterTactic={handleMasterTactic}
              onClearEndgame={handleClearEndgame}
              onClearAntiTrap={handleClearAntiTrap}
              onClearBlindfold={handleClearBlindfold}
              onCompleteOnboarding={handleCompleteOnboarding}
              onConsumeFeature={handleConsumePointsFeature}
              onSendToAnalysis={(p) =>
                handleTransferToStudy({
                  ...p,
                  title: p.title || '专项特训拆解',
                  autoRunReview: false,
                })
              }
              onGoToPlay={() => setActiveTab('play')}
              onStartGraduationMatch={handleStartEscortMatch}
              onStartRatedExam={handleStartRatedExam}
              onApplyQuickAssessment={handleApplyQuickAssessment}
            />
          </TabActivityBoundary>
        )}

        {(visitedTabs.play || activeTab === 'play') && (
          <TabActivityBoundary isActive={activeTab === 'play'}>
            <PlayWorkspace
              isActive={activeTab === 'play'}
              prefs={effectivePrefs}
              rankProfile={progress.rankProfile}
              styleProfile={progress.styleProfile}
              onboardingCompletedCount={Object.keys(progress.onboardingCompleted || {}).length}
              firstRunBannerDismissed={progress.firstRunBannerDismissed}
              externalLoad={externalLoad}
              savedMistakeBook={progress.mistakeBook}
              customRepertoires={progress.customRepertoires}
              pointsWallet={activeWallet}
              onConsumeFeature={handleConsumePointsFeature}
              onCompletePlayMatch={handleCompletePlayMatch}
              onAddMistakes={handleAddMistakes}
              onJumpToRepertoire={handleJumpToRepertoire}
              onSaveCustomRepertoire={handleSaveCustomRepertoire}
              onRecordRankedResult={handleRecordRankedResult}
              onUpdatePrefs={handleUpdatePrefs}
              onUpdateStyleProfile={handleUpdateStyleProfile}
              onDismissFirstRunBanner={handleDismissFirstRunBanner}
              onOpenOnboarding={handleOpenOnboarding}
              onStartEscortMatch={handleStartEscortMatch}
              onSaveGame={(p) => handleSaveGame({ ...p, source: 'play' })}
              onTransferToStudy={handleTransferToStudy}
            />
          </TabActivityBoundary>
        )}

        {(visitedTabs.opening || activeTab === 'opening') && (
          <TabActivityBoundary isActive={activeTab === 'opening'}>
            <OpeningWorkspace
              prefs={effectivePrefs}
              progress={progress}
              studyLoad={studyLoad}
              onConsumeStudyLoad={handleConsumeStudyLoad}
              onJumpToRepertoire={handleJumpToRepertoire}
              onOpenRepertoireLibrary={() => handleOpenChallengeShortcut('repertoire')}
              onAddMistakes={handleAddMistakes}
              onSaveGame={(p) => handleSaveGame({ ...p, source: p.source || 'study' })}
              onSendToPlay={(p) =>
                handleRouteToPlay({
                  opponentMode: 'local-pvp',
                  ...p,
                })
              }
              onOpenDesktopHandoff={setHandoffPayload}
              onSyncHandoffProvider={(getter) => {
                studyHandoffGetterRef.current = getter;
              }}
            />
          </TabActivityBoundary>
        )}

        {(visitedTabs.studio || activeTab === 'studio') && (
          <TabActivityBoundary isActive={activeTab === 'studio'}>
            <StudioWorkspace
              prefs={effectivePrefs}
              progress={progress}
              quickShortcut={studioShortcut}
              onConsumeQuickShortcut={handleConsumeStudioShortcut}
              onAddMistakes={handleAddMistakes}
              onSendToPlay={(p) => handleRouteToPlay(p)}
              onTransferToStudy={handleTransferToStudy}
              onSaveToArchive={(p) => handleSaveGame(p)}
              onSaveToRepertoire={handleSaveCustomRepertoire}
              onRenameSavedGame={handleRenameSavedGame}
              onDeleteSavedGame={handleDeleteSavedGame}
              onOpenDesktopHandoff={setHandoffPayload}
              onSyncHandoffProvider={(getter) => {
                studioHandoffGetterRef.current = getter;
              }}
            />
          </TabActivityBoundary>
        )}
      </Suspense>

      <Suspense fallback={null}>
        {settingsOpen && (
          <SettingsModal
            open={settingsOpen}
            prefs={effectivePrefs}
            progress={walletProgress}
            onUpdatePrefs={handleUpdatePrefs}
            onImportBackup={handleImportBackup}
            onOpenWorkshop={() => {
              setSettingsOpen(false);
              handleOpenAccount('wallet');
            }}
            onClose={() => setSettingsOpen(false)}
          />
        )}

        {accountDrawerOpen && (
          <PersonalCenterDrawer
            open={accountDrawerOpen}
            isOnline={isOnline}
            session={accountSession}
            progress={walletProgress}
            prefs={effectivePrefs}
            initialSection={accountInitialSection}
            suppressEscape={loginModalOpen}
            onClose={() => setAccountDrawerOpen(false)}
            onOpenLogin={() => setLoginModalOpen(true)}
            onUpdateProfile={handleUpdateAccountProfile}
            onUpdatePrefs={handleUpdatePrefs}
            onTriggerSync={handleTriggerSync}
            onToggleSyncPrefs={handleToggleSyncPrefs}
            onSimulateConflict={handleSimulateConflict}
            onResolveConflict={handleResolveConflict}
            onRemoveDevice={handleRemoveDevice}
            onAddSimulatedDesktop={handleAddSimulatedDesktop}
            onLogout={handleLogout}
            onOpenSettings={() => setSettingsOpen(true)}
            onNavigateTab={setActiveTab}
            onOpenChallengeShortcut={handleOpenChallengeShortcut}
            onOpenStudioShortcut={handleOpenStudioShortcut}
            onCheckIn={handleCheckIn}
          />
        )}

        {loginModalOpen && (
          <LoginModal
            open={loginModalOpen}
            progress={progress}
            onClose={() => setLoginModalOpen(false)}
            onLoginSuccess={handleLoginSuccess}
          />
        )}
      </Suspense>

      <DesktopHandoffModal
        open={Boolean(handoffPayload)}
        payload={handoffPayload}
        onClose={() => setHandoffPayload(null)}
      />

      <PosterPreviewModal />
    </NavigationShell>
  );
}
