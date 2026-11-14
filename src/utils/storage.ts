import { ChessStyleProfile, DifficultyLevel, UserPreferences, UserProgress } from '../types/xiangqi';
import { DEFAULT_RANK_PROFILE } from '../data/rankSystem';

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
  theme: 'eyecare',
  pieceCraft: 'boxwood-ebony',
  boardMaterial: 'xuanpaper',
  soundEnabled: true,
  voiceEnabled: true,
  inkEffectsEnabled: true,
  hapticsEnabled: true,
  confirmMove: false,
  showCoordinates: true,
  analysisEnabled: true,
  showThreatArrow: true,
  radarEnabled: true,
  coachPersona: 'sharp',
  difficulty: 'casual',
  clockPreset: 'rapid-10-5',
};

export const DEFAULT_PROGRESS: UserProgress = {
  solvedPuzzles: {},
  openingDrills: {},
  onboardingCompleted: {},
  savedGames: [],
  mistakeBook: [],
  rankProfile: DEFAULT_RANK_PROFILE,
  dailyChallenge: {
    solvedDates: {},
    currentStreak: 0,
    bestStreak: 0,
  },
  styleProfile: DEFAULT_STYLE_PROFILE,
  firstRunBannerDismissed: false,
};

function migrateDifficulty(raw: unknown): DifficultyLevel {
  if (raw === 'beginner') return 'novice';
  if (raw === 'amateur') return 'casual';
  if (
    raw === 'novice' ||
    raw === 'casual' ||
    raw === 'club' ||
    raw === 'provincial' ||
    raw === 'master' ||
    raw === 'grandmaster'
  ) {
    return raw;
  }
  return 'casual';
}

export function loadPreferences(): UserPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_PREFS,
      ...parsed,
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

export function loadProgress(): UserProgress {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return DEFAULT_PROGRESS;
    const parsed = JSON.parse(raw);
    return {
      solvedPuzzles: parsed.solvedPuzzles || {},
      openingDrills: parsed.openingDrills || {},
      onboardingCompleted: parsed.onboardingCompleted || {},
      savedGames: Array.isArray(parsed.savedGames) ? parsed.savedGames : [],
      mistakeBook: Array.isArray(parsed.mistakeBook) ? parsed.mistakeBook : [],
      rankProfile: parsed.rankProfile
        ? { ...DEFAULT_RANK_PROFILE, ...parsed.rankProfile }
        : DEFAULT_RANK_PROFILE,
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
      firstRunBannerDismissed: !!parsed.firstRunBannerDismissed,
    };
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
