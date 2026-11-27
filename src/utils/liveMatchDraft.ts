import {
  Camp,
  ClockPresetId,
  DifficultyLevel,
  HandicapMode,
} from '../types/xiangqi';
import { normalizeDifficulty } from '../data/rankSystem';

const LIVE_MATCH_DRAFT_KEY = 'xiangqix_live_match_draft_v1';
const MAX_DRAFT_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface ActiveMatchDraft {
  opponentMode: 'ai' | 'local-pvp';
  humanCamp: Camp;
  handicap: HandicapMode;
  difficulty: DifficultyLevel;
  clockPreset: ClockPresetId;
  escortMode: boolean;
  isPromotionTrial: boolean;
  baseFen: string;
  movesIccs: string[];
  redName: string;
  blackName: string;
  redClockMs: number;
  blackClockMs: number;
  updatedAt: number;
}

export function loadActiveMatchDraft(): ActiveMatchDraft | null {
  try {
    const raw = localStorage.getItem(LIVE_MATCH_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveMatchDraft>;
    if (
      !parsed ||
      typeof parsed.baseFen !== 'string' ||
      !Array.isArray(parsed.movesIccs) ||
      parsed.movesIccs.length === 0
    ) {
      return null;
    }
    const updatedAt = typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0;
    if (Date.now() - updatedAt > MAX_DRAFT_AGE_MS) {
      localStorage.removeItem(LIVE_MATCH_DRAFT_KEY);
      return null;
    }
    return {
      opponentMode: parsed.opponentMode === 'local-pvp' ? 'local-pvp' : 'ai',
      humanCamp: parsed.humanCamp === 'black' ? 'black' : 'red',
      handicap: parsed.handicap || 'none',
      difficulty: normalizeDifficulty(parsed.difficulty),
      clockPreset: parsed.clockPreset || 'rapid-10-5',
      escortMode: Boolean(parsed.escortMode),
      isPromotionTrial: Boolean(parsed.isPromotionTrial),
      baseFen: parsed.baseFen,
      movesIccs: parsed.movesIccs.filter((x): x is string => typeof x === 'string'),
      redName: parsed.redName || '红方',
      blackName: parsed.blackName || '黑方',
      redClockMs: typeof parsed.redClockMs === 'number' ? Math.max(0, parsed.redClockMs) : 0,
      blackClockMs: typeof parsed.blackClockMs === 'number' ? Math.max(0, parsed.blackClockMs) : 0,
      updatedAt,
    };
  } catch {
    return null;
  }
}

export function saveActiveMatchDraft(draft: ActiveMatchDraft): void {
  try {
    localStorage.setItem(LIVE_MATCH_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // ignore quota errors
  }
}

export function clearActiveMatchDraft(): void {
  try {
    localStorage.removeItem(LIVE_MATCH_DRAFT_KEY);
  } catch {
    // ignore
  }
}
