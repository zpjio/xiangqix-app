/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChallengeWorkspace } from './components/ChallengeWorkspace';
import { NavigationShell } from './components/NavigationShell';
import { NewcomerTriageChoice, NewcomerTriageModal } from './components/NewcomerTriageModal';
import { OpeningWorkspace } from './components/OpeningWorkspace';
import { ExternalLoadPayload, PlayWorkspace } from './components/PlayWorkspace';
import { SettingsModal } from './components/SettingsModal';
import { StudioWorkspace } from './components/StudioWorkspace';
import { recordDailyPuzzleSolve } from './data/dailyPuzzles';
import { applyRankedMatchOutcome } from './data/rankSystem';
import { useOnlineStatus } from './hooks/usePWAInstall';
import {
  AppTheme,
  ChessStyleProfile,
  DifficultyLevel,
  MistakePuzzleItem,
  MobileTab,
  RankTier,
  SavedGameItem,
  UserPreferences,
  UserProgress,
} from './types/xiangqi';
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
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadPreferences());
  const [progress, setProgress] = useState<UserProgress>(() => loadProgress());
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [externalLoad, setExternalLoad] = useState<ExternalLoadPayload | null>(null);
  const [mysteryChallenge, setMysteryChallenge] = useState<DuelSharePayload | null>(null);
  const [autoOpenOnboardingToken, setAutoOpenOnboardingToken] = useState(0);
  const [triageSuppressedForDuel] = useState<boolean>(() =>
    typeof window !== 'undefined' ? Boolean(extractDuelFromTextOrUrl(window.location.href)) : false
  );
  const isOnline = useOnlineStatus();

  // 同步三态主题到 <html> data-theme、Tailwind dark class 与浏览器 theme-color
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', prefs.theme);
    root.classList.toggle('dark', prefs.theme === 'dark');

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', THEME_COLOR_MAP[prefs.theme]);
    }
    savePreferences(prefs);
  }, [prefs]);

  useEffect(() => {
    saveProgress(progress);
  }, [progress]);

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

  const handleToggleSound = useCallback(() => {
    setPrefs((prev) => ({ ...prev, soundEnabled: !prev.soundEnabled }));
  }, []);

  const handleRouteToPlay = useCallback((payload: Omit<ExternalLoadPayload, 'id'>) => {
    setExternalLoad({ ...payload, id: Date.now() });
    setActiveTab('play');
  }, []);

  // 启动时解析 URL 中的约战二维码/口令参数 (?xqx=XQX1_...)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const duel = extractDuelFromTextOrUrl(window.location.href);
    if (!duel) return;
    if (duel.mode === 'mystery') {
      setMysteryChallenge(duel);
      setActiveTab('challenge');
    } else {
      handleRouteToPlay({
        baseFen: duel.fen,
        movesIccs: duel.movesIccs,
        redName: duel.redName || '约战红方',
        blackName: duel.blackName || '约战黑方',
        enableAnalysis: true,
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

  const handleMarkPuzzleSolved = useCallback((puzzleId: string, steps: number) => {
    setProgress((prev) => {
      const existing = prev.solvedPuzzles[puzzleId];
      const bestMoves = existing ? Math.min(existing.bestMoves, steps) : steps;
      return {
        ...prev,
        solvedPuzzles: {
          ...prev.solvedPuzzles,
          [puzzleId]: { bestMoves, solvedAt: Date.now() },
        },
      };
    });
  }, []);

  const handleCompleteOpeningDrill = useCallback((openingId: string, accuracy: number) => {
    setProgress((prev) => {
      const existing = prev.openingDrills[openingId];
      const bestAccuracy = existing ? Math.max(existing.bestAccuracy, accuracy) : accuracy;
      return {
        ...prev,
        openingDrills: {
          ...prev.openingDrills,
          [openingId]: { bestAccuracy, completedAt: Date.now() },
        },
      };
    });
  }, []);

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

  const handleReviewMistakeOutcome = useCallback((id: string, success: boolean) => {
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const intervals = [dayMs, 3 * dayMs, 7 * dayMs];
    setProgress((prev) => ({
      ...prev,
      reviewCompletedCount: success ? (prev.reviewCompletedCount || 0) + 1 : prev.reviewCompletedCount || 0,
      mistakeBook: prev.mistakeBook.map((m) => {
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
    }));
  }, []);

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
      return { delta: res.delta, promotedTo: res.promotedTo };
    },
    []
  );

  const handleRecordDailySolve = useCallback((dateKey: string, steps: number, parSteps: number): number => {
    const res = recordDailyPuzzleSolve(progressRef.current.dailyChallenge, dateKey, steps, parSteps);
    const nextProgress = { ...progressRef.current, dailyChallenge: res.nextState };
    progressRef.current = nextProgress;
    setProgress(nextProgress);
    return res.percentile;
  }, []);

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
    setAutoOpenOnboardingToken((t) => t + 1);
    setActiveTab('opening');
  }, []);

  const handleStartEscortMatch = useCallback(() => {
    handleRouteToPlay({
      baseFen: STANDARD_FEN,
      movesIccs: [],
      opponentMode: 'ai',
      handicap: 'double-horse',
      difficulty: 'novice',
      humanCamp: 'red',
      escortMode: true,
      enableRadar: true,
      enableAnalysis: true,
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

  return (
    <NavigationShell
      activeTab={activeTab}
      theme={prefs.theme}
      soundEnabled={prefs.soundEnabled}
      isOnline={isOnline}
      onChangeTab={setActiveTab}
      onCycleTheme={handleCycleTheme}
      onToggleSound={handleToggleSound}
      onOpenSettings={() => setSettingsOpen(true)}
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

      {activeTab === 'challenge' && (
        <ChallengeWorkspace
          prefs={prefs}
          progress={progress}
          mysteryChallenge={mysteryChallenge}
          onClearMysteryChallenge={() => setMysteryChallenge(null)}
          onMarkSolved={handleMarkPuzzleSolved}
          onRecordDailySolve={handleRecordDailySolve}
          onReviewMistakeOutcome={handleReviewMistakeOutcome}
          onRecordStreakResult={handleRecordStreakResult}
          onDeleteMistake={handleDeleteMistake}
          onSendToAnalysis={(p) =>
            handleRouteToPlay({
              ...p,
              enableAnalysis: true,
              opponentMode: 'local-pvp',
            })
          }
          onGoToPlay={() => setActiveTab('play')}
        />
      )}

      {activeTab === 'opening' && (
        <OpeningWorkspace
          prefs={prefs}
          progress={progress}
          autoOpenOnboardingToken={autoOpenOnboardingToken}
          onCompleteOnboarding={handleCompleteOnboarding}
          onCompleteDrill={handleCompleteOpeningDrill}
          onGoToPlay={() => setActiveTab('play')}
          onStartGraduationMatch={handleStartEscortMatch}
          onSendToPlay={(p) =>
            handleRouteToPlay({
              enableAnalysis: true,
              opponentMode: 'local-pvp',
              ...p,
            })
          }
        />
      )}

      {activeTab === 'studio' && (
        <StudioWorkspace
          prefs={prefs}
          progress={progress}
          onSendToPlay={(p) => handleRouteToPlay(p)}
          onSaveToArchive={(p) => handleSaveGame(p)}
          onRenameSavedGame={handleRenameSavedGame}
          onDeleteSavedGame={handleDeleteSavedGame}
        />
      )}

      <SettingsModal
        open={settingsOpen}
        prefs={prefs}
        progress={progress}
        onUpdatePrefs={handleUpdatePrefs}
        onImportBackup={handleImportBackup}
        onClose={() => setSettingsOpen(false)}
      />

      <NewcomerTriageModal
        open={!progress.onboardingTriageCompleted && !triageSuppressedForDuel}
        onSelect={handleTriageChoice}
        onClose={handleDismissTriage}
      />
    </NavigationShell>
  );
}
