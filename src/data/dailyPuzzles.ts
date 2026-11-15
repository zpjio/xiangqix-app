import { DailyChallengeState, PuzzleChallenge } from '../types/xiangqi';
import { PUZZLE_CHALLENGES } from './puzzles';

const DAILY_BONUS_PUZZLES: PuzzleChallenge[] = [
  {
    id: 'daily-horse-cannon-pin',
    title: '双炮借马 · 绝杀定式',
    source: '每日精武局',
    category: 'tactics',
    difficulty: '高难',
    stars: 2,
    fen: '3k1a3/4p4/3p5/9/4N4/9/9/1C7/9/4K4 w - - 0 1',
    hintIdea: '八路炮先平六路借卒叫将（b2→d2）逼黑将归中，红马随即跃入卧槽（e5→f7）绝杀。',
    expectedSteps: 2,
    solutionIccs: ['b2d2', 'd9e9', 'e5f7'],
  },
  {
    id: 'daily-iron-cannon-bolt',
    title: '炮镇中宫 · 重车铁门',
    source: '每日精武局',
    category: 'tactics',
    difficulty: '进阶',
    stars: 1,
    fen: '4k4/3ap4/4a4/9/9/9/2R6/4C4/9/4K4 w - - 0 1',
    hintIdea: '中炮与帅位连线封死中路，七路重车一沉到底（c3→c9）即成“铁门栓”绝杀。',
    expectedSteps: 1,
    solutionIccs: ['c3c9'],
  },
  {
    id: 'daily-sac-rook-smother',
    title: '高兵护车 · 大刀剜心',
    source: '《橘中秘》选萃',
    category: 'ancient',
    difficulty: '高难',
    stars: 2,
    fen: '3pkp3/1R2a4/4P4/9/9/9/9/9/9/4K4 w - - 0 1',
    hintIdea: '高兵看住花心，二线重车横劈黑中士（b8→e8）借兵护车一击封喉。',
    expectedSteps: 1,
    solutionIccs: ['b8e8'],
  },
];

const DAILY_POOL: PuzzleChallenge[] = [...PUZZLE_CHALLENGES, ...DAILY_BONUS_PUZZLES];

export function getLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getPreviousDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() - 1);
  return getLocalDateKey(dt);
}

function hashDateSeed(dateKey: string): number {
  let h = 2166136261;
  for (let i = 0; i < dateKey.length; i++) {
    h ^= dateKey.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

export function getDailyPuzzleForDate(dateKey = getLocalDateKey()): {
  dateKey: string;
  puzzle: PuzzleChallenge;
  dailyNumber: number;
} {
  const seed = hashDateSeed(dateKey);
  const idx = seed % DAILY_POOL.length;
  const baseEpoch = new Date(2026, 0, 1).getTime();
  const [y, m, d] = dateKey.split('-').map(Number);
  const curTime = new Date(y, m - 1, d).getTime();
  const dailyNumber = Math.max(1, Math.round((curTime - baseEpoch) / 86400000) + 1);
  return {
    dateKey,
    puzzle: DAILY_POOL[idx],
    dailyNumber,
  };
}

export function computeDailyBeatPercentile(steps: number, parSteps: number, dateKey: string): number {
  const extra = Math.max(0, steps - parSteps);
  const jitter = hashDateSeed(dateKey) % 5;
  if (extra === 0) return Math.min(99, 93 + jitter);
  if (extra === 1) return 76 + jitter;
  if (extra === 2) return 58 + jitter;
  return Math.max(32, 46 - extra * 4);
}

export function recordDailyPuzzleSolve(
  prev: DailyChallengeState,
  dateKey: string,
  steps: number,
  parSteps: number
): {
  nextState: DailyChallengeState;
  percentile: number;
} {
  const percentile = computeDailyBeatPercentile(steps, parSteps, dateKey);
  const existing = prev.solvedDates[dateKey];
  const bestSteps = existing ? Math.min(existing.steps, steps) : steps;
  const bestPct = existing ? Math.max(existing.percentile, percentile) : percentile;

  const solvedDates = {
    ...prev.solvedDates,
    [dateKey]: {
      steps: bestSteps,
      parSteps,
      solvedAt: Date.now(),
      percentile: bestPct,
    },
  };

  // 从今日起向前回溯连续打卡天数
  let streak = 0;
  let cursor = dateKey;
  while (solvedDates[cursor]) {
    streak += 1;
    cursor = getPreviousDateKey(cursor);
  }

  return {
    nextState: {
      solvedDates,
      currentStreak: streak,
      bestStreak: Math.max(prev.bestStreak, streak),
    },
    percentile: bestPct,
  };
}
