import { ChessStyleProfile, DifficultyLevel, MistakePuzzleItem, NodeMasteryProgress, UserPreferences, UserProgress } from '../types/xiangqi';
import { DEFAULT_RANK_PROFILE, getRankForElo, normalizeDifficulty } from '../data/rankSystem';
import { createDefaultHabitState, normalizeHabitState } from '../data/skillPath';
import { resolveFontScheme, resolveXiangqiThemeId, themeIdToLegacyCraft } from '../data/xiangqiThemes';
import { createDefaultPointsWallet, mergePointsWallets, normalizePointsWallet } from './pointsLedger';

const PREFS_KEY = 'xiangqix_mobile_prefs_v1';
const PROGRESS_KEY = 'xiangqix_mobile_progress_v1';

export const DEFAULT_STYLE_PROFILE: ChessStyleProfile = {
  axes: {
    aggression: 54,
    tactical: 56,
    risk: 48,
    pace: 55,
  },
  gamesSampled: 0,
  quizCompleted: false,
  updatedAt: 0,
};

export const DEFAULT_PREFS: UserPreferences = {
  theme: 'dark',
  boardThemeId: 'xuan-rosewood',
  fontScheme: 'kaiti-serif',
  pieceCraft: 'boxwood-ebony',
  boardMaterial: 'xuanpaper',
  soundEnabled: true,
  voiceEnabled: true,
  inkEffectsEnabled: true,
  hapticsEnabled: true,
  confirmMove: false,
  showCoordinates: true,
  analysisEnabled: false,
  showThreatArrow: true,
  radarEnabled: false,
  blunderGuardEnabled: false,
  zenModeEnabled: false,
  aiBanterEnabled: false,
  coachPersona: 'off',
  difficulty: 'am-3',
  autoMatchAiDifficulty: true,
  clockPreset: 'rapid-10-5',
};

export const DEFAULT_PROGRESS: UserProgress = {
  solvedPuzzles: {},
  openingDrills: {},
  onboardingCompleted: {},
  masteredTactics: {},
  endgameClears: {},
  antiTrapClears: {},
  blindfoldCleared: {},
  repertoireMastery: {},
  customRepertoires: [],
  customArchiveFolders: [],
  savedGames: [],
  mistakeBook: [],
  rankProfile: DEFAULT_RANK_PROFILE,
  dailyChallenge: {
    solvedDates: {},
    currentStreak: 0,
    bestStreak: 0,
  },
  styleProfile: DEFAULT_STYLE_PROFILE,
  pointsWallet: createDefaultPointsWallet(true),
  habitState: createDefaultHabitState(DEFAULT_RANK_PROFILE.elo),
  firstRunBannerDismissed: false,
  onboardingTriageCompleted: false,
  puzzleStreakBest: 0,
  lastStreakScore: 0,
  reviewCompletedCount: 0,
};

function migrateDifficulty(raw: unknown): DifficultyLevel {
  return normalizeDifficulty(raw);
}

function normalizeMistakeItem(m: MistakePuzzleItem): MistakePuzzleItem {
  const box = typeof m.reviewBox === 'number' && m.reviewBox >= 0 && m.reviewBox <= 3 ? (m.reviewBox as 0 | 1 | 2 | 3) : m.solved ? 1 : 0;
  const nextReviewAt =
    typeof m.nextReviewAt === 'number'
      ? m.nextReviewAt
      : m.solved
      ? (m.lastReviewedAt || m.createdAt || Date.now()) + 3 * 24 * 60 * 60 * 1000
      : 0;
  return {
    ...m,
    reviewBox: box,
    nextReviewAt,
  };
}

export function loadPreferences(): UserPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw);
    const boardThemeId = resolveXiangqiThemeId(
      parsed.boardThemeId,
      parsed.boardMaterial,
      parsed.pieceCraft
    );
    const legacyCraft = themeIdToLegacyCraft(boardThemeId);
    const fontScheme = resolveFontScheme(parsed.fontScheme);
    return {
      ...DEFAULT_PREFS,
      ...parsed,
      boardThemeId,
      fontScheme,
      boardMaterial: legacyCraft.boardMaterial,
      pieceCraft: legacyCraft.pieceCraft,
      zenModeEnabled: false,
      difficulty: migrateDifficulty(parsed.difficulty),
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePreferences(prefs: UserPreferences) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export function normalizeProgressObject(parsed: Record<string, any>): UserProgress {
  const solvedPuzzles = parsed.solvedPuzzles || {};
  const openingDrills = parsed.openingDrills || {};
  const onboardingCompleted = parsed.onboardingCompleted || {};
  const savedGames = Array.isArray(parsed.savedGames) ? parsed.savedGames : [];
  const rawMistakes: MistakePuzzleItem[] = Array.isArray(parsed.mistakeBook) ? parsed.mistakeBook : [];
  const mistakeBook = rawMistakes.map(normalizeMistakeItem);
  const rankProfile = parsed.rankProfile
    ? {
        ...DEFAULT_RANK_PROFILE,
        ...parsed.rankProfile,
        quickAssessmentCompletedAt:
          typeof parsed.rankProfile.quickAssessmentCompletedAt === 'number'
            ? parsed.rankProfile.quickAssessmentCompletedAt
            : null,
        quickAssessmentBestScore:
          typeof parsed.rankProfile.quickAssessmentBestScore === 'number'
            ? parsed.rankProfile.quickAssessmentBestScore
            : 0,
        quickAssessmentLastElo:
          typeof parsed.rankProfile.quickAssessmentLastElo === 'number'
            ? parsed.rankProfile.quickAssessmentLastElo
            : undefined,
      }
    : DEFAULT_RANK_PROFILE;
  const hasLegacyActivity =
    rankProfile.rankedGames > 0 ||
    Object.keys(onboardingCompleted).length > 0 ||
    Object.keys(openingDrills).length > 0 ||
    Object.keys(solvedPuzzles).length > 0 ||
    savedGames.length > 0 ||
    !!parsed.firstRunBannerDismissed;

  const partialForHabit: Partial<UserProgress> = {
    solvedPuzzles,
    onboardingCompleted,
    masteredTactics: parsed.masteredTactics || {},
    endgameClears: parsed.endgameClears || {},
    blindfoldCleared: parsed.blindfoldCleared || {},
    rankProfile,
    dailyChallenge: parsed.dailyChallenge || DEFAULT_PROGRESS.dailyChallenge,
  };

  return {
    solvedPuzzles,
    openingDrills,
    onboardingCompleted,
    masteredTactics: parsed.masteredTactics || {},
    endgameClears: parsed.endgameClears || {},
    antiTrapClears: parsed.antiTrapClears || {},
    blindfoldCleared: parsed.blindfoldCleared || {},
    repertoireMastery: parsed.repertoireMastery || {},
    customRepertoires: Array.isArray(parsed.customRepertoires) ? parsed.customRepertoires : [],
    customArchiveFolders: Array.isArray(parsed.customArchiveFolders)
      ? parsed.customArchiveFolders
          .filter((f): f is { id: string; name: string; createdAt: number } =>
            Boolean(f && typeof f.id === 'string' && typeof f.name === 'string')
          )
          .slice(0, 30)
      : [],
    savedGames,
    mistakeBook,
    rankProfile,
    dailyChallenge: parsed.dailyChallenge
      ? {
          solvedDates: parsed.dailyChallenge.solvedDates || {},
          currentStreak: parsed.dailyChallenge.currentStreak || 0,
          bestStreak: parsed.dailyChallenge.bestStreak || 0,
        }
      : DEFAULT_PROGRESS.dailyChallenge,
    styleProfile: parsed.styleProfile
      ? {
          ...DEFAULT_STYLE_PROFILE,
          ...parsed.styleProfile,
          axes: {
            ...DEFAULT_STYLE_PROFILE.axes,
            ...(parsed.styleProfile.axes || {}),
          },
        }
      : DEFAULT_STYLE_PROFILE,
    pointsWallet: normalizePointsWallet(parsed.pointsWallet, hasLegacyActivity),
    habitState: normalizeHabitState(parsed.habitState, partialForHabit),
    firstRunBannerDismissed: !!parsed.firstRunBannerDismissed,
    onboardingTriageCompleted:
      typeof parsed.onboardingTriageCompleted === 'boolean'
        ? parsed.onboardingTriageCompleted
        : hasLegacyActivity,
    puzzleStreakBest: typeof parsed.puzzleStreakBest === 'number' ? parsed.puzzleStreakBest : 0,
    lastStreakScore: typeof parsed.lastStreakScore === 'number' ? parsed.lastStreakScore : 0,
    reviewCompletedCount: typeof parsed.reviewCompletedCount === 'number' ? parsed.reviewCompletedCount : 0,
  };
}

export function loadProgress(): UserProgress {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return DEFAULT_PROGRESS;
    const parsed = JSON.parse(raw);
    return normalizeProgressObject(parsed);
  } catch {
    return DEFAULT_PROGRESS;
  }
}

export function saveProgress(progress: UserProgress) {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // ignore
  }
}

export interface BackupSummary {
  exportedAt: number;
  elo: number;
  rankName: string;
  rankedGames: number;
  savedGamesCount: number;
  solvedPuzzlesCount: number;
  onboardingCount: number;
  mistakeCount: number;
  puzzleStreakBest: number;
  pointsBalance: number;
}

export interface ParsedBackupPackage {
  prefs: UserPreferences;
  progress: UserProgress;
  summary: BackupSummary;
}

export function exportBackupPayload(prefs: UserPreferences, progress: UserProgress): string {
  return JSON.stringify(
    {
      app: 'xiangqix',
      version: 1,
      exportedAt: Date.now(),
      prefs,
      progress,
    },
    null,
    2
  );
}

export function parseBackupPayload(rawText: string): ParsedBackupPackage {
  const obj = JSON.parse(rawText);
  if (!obj || obj.app !== 'xiangqix' || !obj.progress || typeof obj.progress !== 'object') {
    throw new Error('无效的象棋X 备份文件（格式不匹配或已损坏）');
  }

  const nextPrefs: UserPreferences = {
    ...DEFAULT_PREFS,
    ...(obj.prefs && typeof obj.prefs === 'object' ? obj.prefs : {}),
    difficulty: migrateDifficulty(obj.prefs?.difficulty),
  };

  const nextProgress = normalizeProgressObject(obj.progress);
  const rankName = getRankForElo(nextProgress.rankProfile.elo).current.name;

  return {
    prefs: nextPrefs,
    progress: nextProgress,
    summary: {
      exportedAt: typeof obj.exportedAt === 'number' ? obj.exportedAt : Date.now(),
      elo: nextProgress.rankProfile.elo,
      rankName,
      rankedGames: nextProgress.rankProfile.rankedGames,
      savedGamesCount: nextProgress.savedGames.length,
      solvedPuzzlesCount: Object.keys(nextProgress.solvedPuzzles).length,
      onboardingCount: Object.keys(nextProgress.onboardingCompleted).length,
      mistakeCount: nextProgress.mistakeBook.length,
      puzzleStreakBest: nextProgress.puzzleStreakBest || 0,
      pointsBalance: nextProgress.pointsWallet?.balance ?? 0,
    },
  };
}

export function mergeProgressBackup(current: UserProgress, incoming: UserProgress): UserProgress {
  const solvedPuzzles = { ...current.solvedPuzzles };
  for (const [k, v] of Object.entries(incoming.solvedPuzzles)) {
    if (!solvedPuzzles[k] || v.bestMoves < solvedPuzzles[k].bestMoves) {
      solvedPuzzles[k] = v;
    }
  }

  const openingDrills = { ...current.openingDrills };
  for (const [k, v] of Object.entries(incoming.openingDrills)) {
    if (!openingDrills[k] || v.bestAccuracy > openingDrills[k].bestAccuracy) {
      openingDrills[k] = v;
    }
  }

  const onboardingCompleted = { ...current.onboardingCompleted };
  for (const [k, v] of Object.entries(incoming.onboardingCompleted)) {
    if (!onboardingCompleted[k] || v.attempts < onboardingCompleted[k].attempts) {
      onboardingCompleted[k] = v;
    }
  }

  const gameMap = new Map(current.savedGames.map((g) => [g.id, g]));
  const cloudIdToGameId = new Map<string, string>();
  for (const g of current.savedGames) {
    if (g.cloudCatalogId) cloudIdToGameId.set(g.cloudCatalogId, g.id);
  }
  for (const g of incoming.savedGames) {
    const matchedId =
      gameMap.has(g.id) ? g.id : g.cloudCatalogId ? cloudIdToGameId.get(g.cloudCatalogId) : undefined;
    const prev = matchedId ? gameMap.get(matchedId) : undefined;
    if (!prev) {
      gameMap.set(g.id, g);
      if (g.cloudCatalogId) cloudIdToGameId.set(g.cloudCatalogId, g.id);
    } else {
      const keepIncomingPgn = (g.pgnText?.length || 0) > (prev.pgnText?.length || 0);
      gameMap.set(prev.id, {
        ...prev,
        ...(keepIncomingPgn ? g : {}),
        id: prev.id,
        starred: Boolean(prev.starred || g.starred),
        cloudCatalogId: prev.cloudCatalogId || g.cloudCatalogId,
        folderId: g.folderId ?? prev.folderId,
        category: g.category ?? prev.category,
        event: g.event ?? prev.event,
        result: g.result ?? prev.result,
        syncedAt: Math.max(prev.syncedAt || 0, g.syncedAt || 0) || undefined,
        pgnText: keepIncomingPgn ? g.pgnText : prev.pgnText,
      });
    }
  }
  const mergedGames = Array.from(gameMap.values());
  mergedGames.sort((a, b) => {
    if (Boolean(a.starred) !== Boolean(b.starred)) return a.starred ? -1 : 1;
    return b.createdAt - a.createdAt;
  });

  const folderMap = new Map((current.customArchiveFolders || []).map((f) => [f.id, f]));
  for (const f of incoming.customArchiveFolders || []) {
    if (!folderMap.has(f.id)) folderMap.set(f.id, f);
  }

  const mistakeMap = new Map<string, MistakePuzzleItem>();
  for (const m of current.mistakeBook) mistakeMap.set(m.id, m);
  for (const m of incoming.mistakeBook) {
    const existing = mistakeMap.get(m.id);
    if (!existing || (m.reviewBox ?? 0) > (existing.reviewBox ?? 0)) {
      mistakeMap.set(m.id, m);
    }
  }

  const mergedDailyDates = {
    ...current.dailyChallenge.solvedDates,
    ...incoming.dailyChallenge.solvedDates,
  };

  const useIncomingRank = incoming.rankProfile.rankedGames > current.rankProfile.rankedGames;
  const baseRankProfile = useIncomingRank ? incoming.rankProfile : current.rankProfile;
  const curQaAt = current.rankProfile.quickAssessmentCompletedAt ?? null;
  const incQaAt = incoming.rankProfile.quickAssessmentCompletedAt ?? null;
  const mergedQaAt =
    curQaAt && incQaAt ? Math.max(curQaAt, incQaAt) : curQaAt ?? incQaAt;
  const mergedRankProfile = {
    ...baseRankProfile,
    quickAssessmentCompletedAt: mergedQaAt,
    quickAssessmentBestScore: Math.max(
      current.rankProfile.quickAssessmentBestScore || 0,
      incoming.rankProfile.quickAssessmentBestScore || 0
    ),
    quickAssessmentLastElo:
      mergedQaAt === incQaAt && incQaAt !== null
        ? incoming.rankProfile.quickAssessmentLastElo ?? current.rankProfile.quickAssessmentLastElo
        : current.rankProfile.quickAssessmentLastElo ?? incoming.rankProfile.quickAssessmentLastElo,
  };

  const repertoireMastery = { ...(current.repertoireMastery || {}) };
  for (const [k, v] of Object.entries(incoming.repertoireMastery || {})) {
    const existing = repertoireMastery[k];
    if (!existing) {
      repertoireMastery[k] = v;
    } else {
      const mergedCleared = Array.from(new Set([...(existing.clearedBranchKeys || []), ...(v.clearedBranchKeys || [])]));
      const mergedWeak = Array.from(new Set([...(existing.weakNodeIds || []), ...(v.weakNodeIds || [])]));
      repertoireMastery[k] = {
        repertoireId: k,
        clearedBranchKeys: mergedCleared,
        weakNodeIds: mergedWeak,
        totalDrills: Math.max(existing.totalDrills, v.totalDrills),
        bestAccuracy: Math.max(existing.bestAccuracy, v.bestAccuracy),
        lastDrilledAt: Math.max(existing.lastDrilledAt, v.lastDrilledAt),
      };
    }
  }

  const customRepMap = new Map((current.customRepertoires || []).map((r) => [r.id, r]));
  for (const r of incoming.customRepertoires || []) {
    if (!customRepMap.has(r.id)) customRepMap.set(r.id, r);
  }

  const curHabit = normalizeHabitState(current.habitState, current);
  const incHabit = normalizeHabitState(incoming.habitState, incoming);
  const mergedClearedNodes: Record<string, NodeMasteryProgress> = { ...curHabit.clearedNodes };
  for (const [nodeId, rec] of Object.entries(incHabit.clearedNodes)) {
    const prev = mergedClearedNodes[nodeId];
    if (!prev) {
      mergedClearedNodes[nodeId] = rec;
    } else {
      mergedClearedNodes[nodeId] = {
        stars: Math.max(prev.stars, rec.stars) as 1 | 2 | 3,
        bestAccuracy: Math.max(prev.bestAccuracy, rec.bestAccuracy),
        clearedCount: Math.max(prev.clearedCount, rec.clearedCount),
        clearedAt: Math.max(prev.clearedAt, rec.clearedAt),
      };
    }
  }
  const mergedDailyXp: Record<string, number> = { ...curHabit.dailyXpMap };
  for (const [k, v] of Object.entries(incHabit.dailyXpMap)) {
    mergedDailyXp[k] = Math.max(mergedDailyXp[k] || 0, v);
  }

  return {
    ...current,
    solvedPuzzles,
    openingDrills,
    onboardingCompleted,
    masteredTactics: { ...(current.masteredTactics || {}), ...(incoming.masteredTactics || {}) },
    endgameClears: { ...(current.endgameClears || {}), ...(incoming.endgameClears || {}) },
    antiTrapClears: { ...(current.antiTrapClears || {}), ...(incoming.antiTrapClears || {}) },
    blindfoldCleared: { ...(current.blindfoldCleared || {}), ...(incoming.blindfoldCleared || {}) },
    repertoireMastery,
    customRepertoires: Array.from(customRepMap.values()).slice(0, 40),
    customArchiveFolders: Array.from(folderMap.values()).slice(0, 30),
    savedGames: mergedGames.slice(0, 80),
    mistakeBook: Array.from(mistakeMap.values()).slice(0, 80),
    rankProfile: mergedRankProfile,
    dailyChallenge: {
      solvedDates: mergedDailyDates,
      currentStreak: Math.max(current.dailyChallenge.currentStreak, incoming.dailyChallenge.currentStreak),
      bestStreak: Math.max(current.dailyChallenge.bestStreak, incoming.dailyChallenge.bestStreak),
    },
    styleProfile:
      incoming.styleProfile.gamesSampled > current.styleProfile.gamesSampled
        ? incoming.styleProfile
        : current.styleProfile,
    pointsWallet: mergePointsWallets(current.pointsWallet, incoming.pointsWallet),
    habitState: normalizeHabitState(
      {
        ...curHabit,
        dailyGoalXp: incHabit.dailyGoalXp || curHabit.dailyGoalXp,
        dailyXpMap: mergedDailyXp,
        streakDays: Math.max(curHabit.streakDays, incHabit.streakDays),
        bestStreakDays: Math.max(curHabit.bestStreakDays, incHabit.bestStreakDays),
        lastActiveDate:
          incHabit.lastActiveDate && (!curHabit.lastActiveDate || incHabit.lastActiveDate > curHabit.lastActiveDate)
            ? incHabit.lastActiveDate
            : curHabit.lastActiveDate,
        streakFreezeCount: Math.max(curHabit.streakFreezeCount, incHabit.streakFreezeCount),
        hearts: Math.max(curHabit.hearts, incHabit.hearts),
        clearedNodes: mergedClearedNodes,
        collectedSeals: Array.from(new Set([...curHabit.collectedSeals, ...incHabit.collectedSeals])),
        weeklyXp: Math.max(curHabit.weeklyXp, incHabit.weeklyXp),
        challengedPeerIds: Array.from(new Set([...curHabit.challengedPeerIds, ...incHabit.challengedPeerIds])),
      },
      current
    ),
    firstRunBannerDismissed: current.firstRunBannerDismissed || incoming.firstRunBannerDismissed,
    onboardingTriageCompleted: current.onboardingTriageCompleted || incoming.onboardingTriageCompleted,
    puzzleStreakBest: Math.max(current.puzzleStreakBest || 0, incoming.puzzleStreakBest || 0),
    lastStreakScore: Math.max(current.lastStreakScore || 0, incoming.lastStreakScore || 0),
    reviewCompletedCount: Math.max(current.reviewCompletedCount || 0, incoming.reviewCompletedCount || 0),
  };
}

