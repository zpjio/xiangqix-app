/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NavigationShell } from './components/NavigationShell';
import { NewcomerTriageChoice, NewcomerTriageModal } from './components/NewcomerTriageModal';
import type { PersonalCenterSection } from './components/PersonalCenterDrawer';
import { ExternalLoadPayload, PlayWorkspace } from './components/PlayWorkspace';
import { PointsFeedbackToast, PointsToastPayload } from './components/PointsFeedbackToast';
import { getLocalDateKey, recordDailyPuzzleSolve } from './data/dailyPuzzles';
import { PUZZLE_CHALLENGES } from './data/puzzles';
import { applyRankedMatchOutcome } from './data/rankSystem';

const loadChallengeWorkspace = () =>
  import('./components/ChallengeWorkspace').then((m) => ({ default: m.ChallengeWorkspace }));
const loadOpeningWorkspace = () =>
  import('./components/OpeningWorkspace').then((m) => ({ default: m.OpeningWorkspace }));
const loadStudioWorkspace = () =>
  import('./components/StudioWorkspace').then((m) => ({ default: m.StudioWorkspace }));

const ChallengeWorkspace = lazy(loadChallengeWorkspace);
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
const InsufficientPointsModal = lazy(() =>
  import('./components/InsufficientPointsModal').then((m) => ({ default: m.InsufficientPointsModal }))
);
import { useOnlineStatus } from './hooks/usePWAInstall';
import {
  AccountAuthMethod,
  AccountSessionState,
  AppTheme,
  ChessStyleProfile,
  ClubAssignmentPack,
  ClubAssignmentReceipt,
  DifficultyLevel,
  MistakePuzzleItem,
  MobileTab,
  PointsActionId,
  ProRepertoireTree,
  RankTier,
  RepertoireMasteryRecord,
  SavedGameItem,
  UserPreferences,
  UserProgress,
} from './types/xiangqi';
import {
  buildLoginSession,
  createSimulatedDesktopDevice,
  detectCurrentDevice,
  generateMockSyncConflict,
  loadAccountSession,
  saveAccountSession,
} from './utils/accountSession';
import { decodeAssignmentPack } from './utils/assignmentProtocol';
import {
  consumeFeatureQuotaOrPoints,
  FEATURE_DISPLAY_META,
  grantIdempotentReward,
  normalizePointsWallet,
  performDailyCheckIn,
  POINTS_CONFIG,
  QuotaFeatureId,
  syncPointsWalletWithMockDb,
} from './utils/pointsLedger';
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

const THEME_CYCLE: AppTheme[] = ['eyecare', 'light', 'dark'];
const THEME_COLOR_MAP: Record<AppTheme, string> = {
  eyecare: '#E7E0CD',
  light: '#EFF1ED',
  dark: '#141312',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<MobileTab>('play');
  const [visitedTabs, setVisitedTabs] = useState<Record<MobileTab, boolean>>({
    play: true,
    opening: false,
    challenge: false,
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
  }, [activeTab]);

  useEffect(() => {
    const t1 = window.setTimeout(() => {
      void loadOpeningWorkspace();
      void loadChallengeWorkspace();
    }, 180);
    const t2 = window.setTimeout(() => {
      void loadStudioWorkspace();
    }, 600);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, []);

  const handlePrefetchTab = useCallback((tab: MobileTab) => {
    if (tab === 'opening') void loadOpeningWorkspace();
    else if (tab === 'challenge') void loadChallengeWorkspace();
    else if (tab === 'studio') void loadStudioWorkspace();
  }, []);
  const [accountDrawerOpen, setAccountDrawerOpen] = useState(false);
  const [accountInitialSection, setAccountInitialSection] = useState<PersonalCenterSection>('card');
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const syncTimerRef = useRef<number | null>(null);
  const hasMountedProgressRef = useRef(false);
  const [externalLoad, setExternalLoad] = useState<ExternalLoadPayload | null>(null);
  const [mysteryChallenge, setMysteryChallenge] = useState<DuelSharePayload | null>(null);
  const [incomingAssignmentPack, setIncomingAssignmentPack] = useState<ClubAssignmentPack | null>(null);
  const [triageSuppressedForDuel] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? Boolean(extractDuelFromTextOrUrl(window.location.href) || decodeAssignmentPack(window.location.href))
      : false
  );
  const isOnline = useOnlineStatus();
  const [dayKey, setDayKey] = useState(() => getLocalDateKey());
  const [challengeShortcut, setChallengeShortcut] = useState<{
    id: number;
    target: 'daily' | 'mistakes' | 'onboarding';
  } | null>(null);
  const [studioShortcut, setStudioShortcut] = useState<{
    id: number;
    target: 'student' | 'coach' | 'archive';
  } | null>(null);
  const [pointsToast, setPointsToast] = useState<PointsToastPayload | null>(null);
  const pointsToastTimerRef = useRef<number | null>(null);
  const lastEarnToastRef = useRef<{ at: number; title: string; amount: number } | null>(null);
  const [insufficientFeature, setInsufficientFeature] = useState<QuotaFeatureId | null>(null);

  const activeWallet = normalizePointsWallet(progress.pointsWallet, false, dayKey);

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
      if (pointsToastTimerRef.current) {
        window.clearTimeout(pointsToastTimerRef.current);
      }
    };
  }, []);

  const pushPointsToast = useCallback((payload: Omit<PointsToastPayload, 'id'>, earnAmount = 0) => {
    if (pointsToastTimerRef.current) {
      window.clearTimeout(pointsToastTimerRef.current);
    }
    const now = Date.now();
    let finalPayload = payload;
    if (payload.kind === 'earn' && earnAmount > 0) {
      const prev = lastEarnToastRef.current;
      if (prev && now - prev.at <= 500) {
        const combinedAmount = prev.amount + earnAmount;
        const combinedTitle = `${prev.title} + ${payload.title}`;
        finalPayload = {
          kind: 'earn',
          title: combinedTitle,
          deltaText: `+${combinedAmount} 积分`,
        };
        lastEarnToastRef.current = { at: now, title: combinedTitle, amount: combinedAmount };
      } else {
        lastEarnToastRef.current = { at: now, title: payload.title, amount: earnAmount };
      }
    } else {
      lastEarnToastRef.current = null;
    }

    setPointsToast({ ...finalPayload, id: now + Math.floor(Math.random() * 100) });
    pointsToastTimerRef.current = window.setTimeout(() => {
      setPointsToast(null);
      lastEarnToastRef.current = null;
      pointsToastTimerRef.current = null;
    }, 2600);
  }, []);

  // 首次获赠迎新礼包（或老棋友升级补发）时展示一次轻量到账浮窗
  const welcomeToastShownRef = useRef(false);
  useEffect(() => {
    if (welcomeToastShownRef.current) return;
    welcomeToastShownRef.current = true;
    const w = normalizePointsWallet(progressRef.current.pointsWallet);
    const firstTx = w.ledger[0];
    if (
      w.ledger.length === 1 &&
      firstTx?.action === 'welcome_bonus' &&
      Date.now() - firstTx.createdAt < 6000
    ) {
      pushPointsToast(
        {
          kind: 'earn',
          title: firstTx.title,
          deltaText: `+${firstTx.amount} 积分`,
        },
        firstTx.amount
      );
    }
  }, [pushPointsToast]);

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
      pushPointsToast(
        {
          kind: 'earn',
          title: params.title,
          deltaText: `+${res.amount} 积分`,
        },
        res.amount
      );
      return true;
    },
    [pushPointsToast]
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
    pushPointsToast(
      {
        kind: 'earn',
        title: res.transaction?.title || `每日签到（连续第 ${res.consecutiveDays} 天）`,
        deltaText: `+${res.awarded} 积分`,
      },
      res.awarded
    );
    return {
      awarded: res.awarded,
      consecutiveDays: res.consecutiveDays,
      alreadyCheckedIn: false,
    };
  }, [pushPointsToast]);

  const handleConsumePointsFeature = useCallback(
    (params: {
      feature: QuotaFeatureId;
      gameFingerprint?: string;
      isExemptFree?: boolean;
      exemptReason?: string;
      customTitle?: string;
    }): boolean => {
      const curProgress = progressRef.current;
      const curWallet = normalizePointsWallet(curProgress.pointsWallet);
      const outcome = consumeFeatureQuotaOrPoints(curWallet, params);

      if (!outcome.allowed) {
        setInsufficientFeature(params.feature);
        return false;
      }

      if (outcome.nextWallet !== curWallet) {
        const nextProgress: UserProgress = {
          ...curProgress,
          pointsWallet: outcome.nextWallet,
        };
        progressRef.current = nextProgress;
        setProgress(nextProgress);
      }

      const meta = FEATURE_DISPLAY_META[params.feature];
      if (outcome.source === 'points') {
        pushPointsToast({
          kind: 'spend',
          title: `${params.customTitle || meta.name}（余 ${outcome.nextWallet.balance}）`,
          deltaText: `-${outcome.spent} 积分`,
        });
      } else if (outcome.source === 'quota') {
        pushPointsToast({
          kind: 'quota',
          title: `${params.customTitle || meta.name} · 今日免费余 ${outcome.remainingQuota} ${meta.unitLabel}`,
          deltaText: '免费额度',
        });
      } else if (params.isExemptFree) {
        pushPointsToast({
          kind: 'quota',
          title: outcome.message,
          deltaText: '护航免扣',
        });
      }
      return true;
    },
    [pushPointsToast]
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

  const handleOpenChallengeShortcut = useCallback((target: 'daily' | 'mistakes' | 'onboarding') => {
    setChallengeShortcut({ id: Date.now(), target });
    setActiveTab('challenge');
  }, []);

  const handleConsumeChallengeShortcut = useCallback(() => {
    setChallengeShortcut(null);
  }, []);

  const handleOpenStudioShortcut = useCallback((target: 'student' | 'coach' | 'archive') => {
    setStudioShortcut({ id: Date.now(), target });
    setActiveTab('studio');
  }, []);

  const handleConsumeStudioShortcut = useCallback(() => {
    setStudioShortcut(null);
  }, []);

  const handleUpdatePrefs = useCallback((patch: Partial<UserPreferences>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleCycleTheme = useCallback(() => {
    setPrefs((prev) => {
      const idx = THEME_CYCLE.indexOf(prev.theme);
      const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
      return { ...prev, theme: next };
    });
  }, []);

  const handleRouteToPlay = useCallback((payload: Omit<ExternalLoadPayload, 'id'>) => {
    setExternalLoad({ ...payload, id: Date.now() });
    setActiveTab('play');
  }, []);

  // 启动时解析 URL 中的局面分享二维码/口令参数 (?xqx=XQX1_... 或 ?xqa=XQA1_...)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const xqaPack = decodeAssignmentPack(window.location.href);
    if (xqaPack) {
      setIncomingAssignmentPack(xqaPack);
      setActiveTab('studio');
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch {
        // ignore history errors
      }
      return;
    }

    const duel = extractDuelFromTextOrUrl(window.location.href);
    if (!duel) return;
    if (duel.mode === 'mystery') {
      setMysteryChallenge(duel);
      setActiveTab('challenge');
    } else {
      handleRouteToPlay({
        baseFen: duel.fen,
        movesIccs: duel.movesIccs,
        redName: duel.redName || '红方',
        blackName: duel.blackName || '黑方',
        opponentMode: 'local-pvp',
      });
    }
    try {
      window.history.replaceState({}, '', window.location.pathname);
    } catch {
      // ignore history errors
    }
  }, [handleRouteToPlay]);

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

  const handleSaveClubReceipt = useCallback(
    (receipt: ClubAssignmentReceipt) => {
      const cur = progressRef.current;
      const nextProgress: UserProgress = {
        ...cur,
        clubReceipts: {
          ...(cur.clubReceipts || {}),
          [receipt.packId]: receipt,
        },
      };
      progressRef.current = nextProgress;
      setProgress(nextProgress);
      awardPoints({
        action: 'club_assignment',
        title: `完成棋社作业「${receipt.packTitle}」`,
        amount: POINTS_CONFIG.MILESTONE_REWARDS.club_assignment,
        idempotencyKey: `club_assignment:${receipt.packId}`,
      });
    },
    [awardPoints]
  );

  const handleUpdateRepertoireMastery = useCallback(
    (repertoireId: string, record: RepertoireMasteryRecord) => {
      const cur = progressRef.current;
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
      const nextProgress: UserProgress = {
        ...cur,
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

  const handleSaveCustomClubPack = useCallback((pack: ClubAssignmentPack) => {
    setProgress((prev) => {
      const existing = prev.customClubPacks || [];
      const filtered = existing.filter((p) => p.packId !== pack.packId);
      return {
        ...prev,
        customClubPacks: [pack, ...filtered].slice(0, 30),
      };
    });
  }, []);

  const handleDeleteCustomClubPack = useCallback((packId: string) => {
    setProgress((prev) => ({
      ...prev,
      customClubPacks: (prev.customClubPacks || []).filter((p) => p.packId !== packId),
    }));
  }, []);

  const handleAddGradedReceipts = useCallback((receipts: ClubAssignmentReceipt[]) => {
    if (receipts.length === 0) return;
    setProgress((prev) => {
      const existing = prev.gradedClubReceipts || [];
      const map = new Map<string, ClubAssignmentReceipt>();
      for (const item of existing) {
        const key = item.receiptToken || `${item.packId}:${item.studentName}:${item.completedAt}`;
        map.set(key, item);
      }
      for (const item of receipts) {
        const key = item.receiptToken || `${item.packId}:${item.studentName}:${item.completedAt}`;
        map.set(key, item);
      }
      const nextList = Array.from(map.values()).sort((a, b) => b.completedAt - a.completedAt);
      return {
        ...prev,
        gradedClubReceipts: nextList.slice(0, 120),
      };
    });
  }, []);

  const handleClearGradedReceipts = useCallback(() => {
    setProgress((prev) => ({
      ...prev,
      gradedClubReceipts: [],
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
      difficulty: 'novice',
      humanCamp: 'red',
      escortMode: true,
      enableBlunderGuard: true,
      redName: '我方（红）',
      blackName: '护航陪练 · 初学童子',
    });
  }, [handleRouteToPlay]);

  const handleDismissTriage = useCallback(() => {
    setProgress((prev) => ({
      ...prev,
      onboardingTriageCompleted: true,
    }));
  }, []);

  const handleTriageChoice = useCallback(
    (choice: NewcomerTriageChoice) => {
      if (choice === 'zero-base') {
        setProgress((prev) => ({
          ...prev,
          onboardingTriageCompleted: true,
        }));
        handleOpenOnboarding();
        return;
      }

      if (choice === 'escort-play') {
        setProgress((prev) => ({
          ...prev,
          onboardingTriageCompleted: true,
          firstRunBannerDismissed: true,
        }));
        handleStartEscortMatch();
        return;
      }

      // 老棋手：静默跳过新手引导，直接停留在标准自由对弈
      setProgress((prev) => ({
        ...prev,
        onboardingTriageCompleted: true,
        firstRunBannerDismissed: true,
      }));
      setActiveTab('play');
    },
    [handleOpenOnboarding, handleStartEscortMatch]
  );

  const handleOpenAccount = useCallback((section: PersonalCenterSection = 'card') => {
    setAccountInitialSection(section);
    setAccountDrawerOpen(true);
  }, []);

  const handleLoginSuccess = useCallback(
    (payload: { authMethod: AccountAuthMethod; rawIdentifier: string; nickname?: string }) => {
      setAccountSession((prev) => buildLoginSession(prev, { ...payload, isOnline }));
      setLoginModalOpen(false);
      setAccountInitialSection('card');
      setAccountDrawerOpen(true);
    },
    [isOnline]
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
      const syncedWallet = await syncPointsWalletWithMockDb(
        normalizePointsWallet(progressRef.current.pointsWallet),
        isOnline
      );
      setProgress((prev) => {
        const next = { ...prev, pointsWallet: syncedWallet };
        progressRef.current = next;
        return next;
      });
      setAccountSession((prev) => ({
        ...prev,
        sync: {
          ...prev.sync,
          status: isOnline ? 'synced' : 'offline',
          lastSyncedAt: isOnline ? Date.now() : prev.sync.lastSyncedAt,
          pendingChangesCount: isOnline ? 0 : Math.max(1, prev.sync.pendingChangesCount),
          conflict: null,
        },
      }));
    }, 360);
  }, [isOnline]);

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

  return (
    <NavigationShell
      activeTab={activeTab}
      theme={prefs.theme}
      isOnline={isOnline}
      isLoggedIn={accountSession.isLoggedIn}
      nickname={accountSession.profile?.nickname}
      sealChar={accountSession.profile?.sealChar}
      syncStatus={accountSession.sync.status}
      pointsBalance={activeWallet.balance}
      onChangeTab={setActiveTab}
      onPrefetchTab={handlePrefetchTab}
      onCycleTheme={handleCycleTheme}
      onOpenSettings={() => setSettingsOpen(true)}
      onOpenAccount={() => handleOpenAccount('card')}
    >
      <div className={activeTab === 'play' ? 'block' : 'hidden'}>
        <PlayWorkspace
          isActive={activeTab === 'play'}
          prefs={prefs}
          rankProfile={progress.rankProfile}
          styleProfile={progress.styleProfile}
          onboardingCompletedCount={Object.keys(progress.onboardingCompleted || {}).length}
          firstRunBannerDismissed={progress.firstRunBannerDismissed}
          externalLoad={externalLoad}
          savedMistakeBook={progress.mistakeBook}
          pointsWallet={activeWallet}
          onConsumeFeature={handleConsumePointsFeature}
          onCompletePlayMatch={handleCompletePlayMatch}
          onAddMistakes={handleAddMistakes}
          onRecordRankedResult={handleRecordRankedResult}
          onUpdatePrefs={handleUpdatePrefs}
          onUpdateStyleProfile={handleUpdateStyleProfile}
          onDismissFirstRunBanner={handleDismissFirstRunBanner}
          onOpenOnboarding={handleOpenOnboarding}
          onStartEscortMatch={handleStartEscortMatch}
          onSaveGame={(p) => handleSaveGame({ ...p, source: 'play' })}
        />
      </div>

      <Suspense
        fallback={
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-8 flex items-center justify-center">
            <span className="text-xs font-medium xq-text-muted">正在展开棋盘案头…</span>
          </div>
        }
      >
        {(visitedTabs.challenge || activeTab === 'challenge') && (
          <div className={activeTab === 'challenge' ? 'block' : 'hidden'}>
            <ChallengeWorkspace
              prefs={prefs}
              progress={walletProgress}
              mysteryChallenge={mysteryChallenge}
              onClearMysteryChallenge={() => setMysteryChallenge(null)}
              quickShortcut={challengeShortcut}
              onConsumeQuickShortcut={handleConsumeChallengeShortcut}
              onMarkSolved={handleMarkPuzzleSolved}
              onRecordDailySolve={handleRecordDailySolve}
              onReviewMistakeOutcome={handleReviewMistakeOutcome}
              onRecordStreakResult={handleRecordStreakResult}
              onDeleteMistake={handleDeleteMistake}
              onMasterTactic={handleMasterTactic}
              onClearEndgame={handleClearEndgame}
              onClearBlindfold={handleClearBlindfold}
              onCompleteOnboarding={handleCompleteOnboarding}
              onConsumeFeature={handleConsumePointsFeature}
              onSendToAnalysis={(p) =>
                handleRouteToPlay({
                  ...p,
                  opponentMode: 'local-pvp',
                })
              }
              onGoToPlay={() => setActiveTab('play')}
              onStartGraduationMatch={handleStartEscortMatch}
            />
          </div>
        )}

        {(visitedTabs.opening || activeTab === 'opening') && (
          <div className={activeTab === 'opening' ? 'block' : 'hidden'}>
            <OpeningWorkspace
              prefs={prefs}
              progress={progress}
              onUpdateRepertoireMastery={handleUpdateRepertoireMastery}
              onSaveCustomRepertoire={handleSaveCustomRepertoire}
              onDeleteCustomRepertoire={handleDeleteCustomRepertoire}
              onSendToPlay={(p) =>
                handleRouteToPlay({
                  opponentMode: 'local-pvp',
                  ...p,
                })
              }
            />
          </div>
        )}

        {(visitedTabs.studio || activeTab === 'studio') && (
          <div className={activeTab === 'studio' ? 'block' : 'hidden'}>
            <StudioWorkspace
              prefs={prefs}
              progress={progress}
              incomingAssignmentPack={incomingAssignmentPack}
              onClearIncomingAssignmentPack={() => setIncomingAssignmentPack(null)}
              quickShortcut={studioShortcut}
              onConsumeQuickShortcut={handleConsumeStudioShortcut}
              onSaveClubReceipt={handleSaveClubReceipt}
              onSaveCustomPack={handleSaveCustomClubPack}
              onDeleteCustomPack={handleDeleteCustomClubPack}
              onAddGradedReceipts={handleAddGradedReceipts}
              onClearGradedReceipts={handleClearGradedReceipts}
              onAddMistakes={handleAddMistakes}
              onSendToPlay={(p) => handleRouteToPlay(p)}
              onSaveToArchive={(p) => handleSaveGame(p)}
              onSaveToRepertoire={handleSaveCustomRepertoire}
              onRenameSavedGame={handleRenameSavedGame}
              onDeleteSavedGame={handleDeleteSavedGame}
            />
          </div>
        )}
      </Suspense>

      <Suspense fallback={null}>
        {settingsOpen && (
          <SettingsModal
            open={settingsOpen}
            prefs={prefs}
            progress={progress}
            onUpdatePrefs={handleUpdatePrefs}
            onImportBackup={handleImportBackup}
            onClose={() => setSettingsOpen(false)}
          />
        )}

        {accountDrawerOpen && (
          <PersonalCenterDrawer
            open={accountDrawerOpen}
            isOnline={isOnline}
            session={accountSession}
            progress={walletProgress}
            initialSection={accountInitialSection}
            suppressEscape={loginModalOpen}
            onClose={() => setAccountDrawerOpen(false)}
            onOpenLogin={() => setLoginModalOpen(true)}
            onUpdateProfile={handleUpdateAccountProfile}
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

        {Boolean(insufficientFeature) && (
          <InsufficientPointsModal
            open={Boolean(insufficientFeature)}
            feature={insufficientFeature}
            wallet={activeWallet}
            onClose={() => setInsufficientFeature(null)}
            onQuickCheckIn={handleCheckIn}
            onNavigateTab={setActiveTab}
            onOpenChallengeShortcut={handleOpenChallengeShortcut}
            onOpenWallet={() => handleOpenAccount('wallet')}
          />
        )}
      </Suspense>

      <NewcomerTriageModal
        open={!progress.onboardingTriageCompleted && !triageSuppressedForDuel}
        onSelect={handleTriageChoice}
        onClose={handleDismissTriage}
      />

      <PointsFeedbackToast toast={pointsToast} />
    </NavigationShell>
  );
}
