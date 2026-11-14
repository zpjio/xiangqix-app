import { DailyChallengeState, PuzzleChallenge } from '../types/xiangqi';
import { PUZZLE_CHALLENGES } from './puzzles';

const DAILY_BONUS_PUZZLES: PuzzleChallenge[] = [
  {
    id: 'daily-horse-cannon-pin',
    title: '双马饮泉 · 借炮催杀',
    source: '每日精武局',
    category: 'tactics',
    difficulty: '高难',
    stars: 2,
    fen: '3k5/4a4/3a5/9/4N4/9/2N6/4C4/9/4K4 w - - 0 1',
    hintIdea: '红马跃至七线卧槽叫将（c3→d5→f6），配合双马连环锁将门成杀。',
    expectedSteps: 2,
    solutionIccs: ['e5d7', 'd9e9', 'c3d5'],
  },
  {
    id: 'daily-iron-cannon-bolt',
    title: '炮镇中宫 · 重车铁门',
    source: '每日精武局',
    category: 'tactics',
    difficulty: '进阶',
    stars: 1,
    fen: '4k4/3aa4/9/9/9/9/3R5/4C4/9/4K4 w - - 0 1',
    hintIdea: '中炮与帅位连线封死中路，肋车一沉到底即成“铁门栓”定式。',
    expectedSteps: 1,
    solutionIccs: ['d3d9'],
  },
  {
    id: 'daily-sac-rook-smother',
    title: '弃车借卒 · 巧破士象',
    source: '《橘中秘》选萃',
    category: 'ancient',
    difficulty: '高难',
    stars: 2,
    fen: '3aka3/4P4/9/9/9/4R4/9/4C4/9/4K4 w - - 0 1',
    hintIdea: '先以高兵借中炮之威控制将门，肋车精准砍士即可打开杀局。',
    expectedSteps: 1,
    solutionIccs: ['e4e8'],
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
