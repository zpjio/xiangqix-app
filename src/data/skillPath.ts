import { getLocalDateKey } from './dailyPuzzles';
import {
  DifficultyLevel,
  NodeMasteryProgress,
  TrainingHabitState,
  UserProgress,
  WeeklyLeagueTierId,
} from '../types/xiangqi';

export const HEART_REGEN_INTERVAL_MS = 30 * 60 * 1000; // 每 30 分钟自然恢复 1 颗红心
export const MAX_HEARTS_DEFAULT = 5;
export const MAX_STREAK_FREEZES = 2;

export interface WeeklyLeagueTierMeta {
  id: WeeklyLeagueTierId;
  name: string;
  shortName: string;
  promoteTopN: number;
  demoteBottomN: number;
  minBaseXp: number;
  aiSparDifficulty: DifficultyLevel;
}

export const WEEKLY_LEAGUE_TIERS: WeeklyLeagueTierMeta[] = [
  {
    id: 'bronze',
    name: '青铜棋案',
    shortName: '青铜案',
    promoteTopN: 5,
    demoteBottomN: 0,
    minBaseXp: 25,
    aiSparDifficulty: 'am-1',
  },
  {
    id: 'silver',
    name: '白银书斋',
    shortName: '白银案',
    promoteTopN: 5,
    demoteBottomN: 3,
    minBaseXp: 55,
    aiSparDifficulty: 'am-3',
  },
  {
    id: 'gold',
    name: '鎏金讲堂',
    shortName: '黄金案',
    promoteTopN: 5,
    demoteBottomN: 3,
    minBaseXp: 95,
    aiSparDifficulty: 'am-6',
  },
  {
    id: 'zitan',
    name: '紫檀雅院',
    shortName: '紫檀案',
    promoteTopN: 4,
    demoteBottomN: 3,
    minBaseXp: 145,
    aiSparDifficulty: 'am-8',
  },
  {
    id: 'grandmaster',
    name: '国手殿堂',
    shortName: '宗师阁',
    promoteTopN: 3,
    demoteBottomN: 3,
    minBaseXp: 210,
    aiSparDifficulty: 'pro-2',
  },
];

export function getIsoWeekKey(date = new Date()): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function parseDateKeyToUtcDays(dateKey: string): number | null {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return Math.floor(Date.UTC(parts[0], parts[1] - 1, parts[2]) / 86400000);
}

function inferInitialLeagueTier(elo: number): WeeklyLeagueTierId {
  if (elo >= 1650) return 'grandmaster';
  if (elo >= 1450) return 'zitan';
  if (elo >= 1280) return 'gold';
  if (elo >= 1150) return 'silver';
  return 'bronze';
}

export function createDefaultHabitState(elo = 1200, nowMs = Date.now()): TrainingHabitState {
  return {
    dailyGoalXp: 30,
    dailyXpMap: {},
    streakDays: 0,
    bestStreakDays: 0,
    lastActiveDate: null,
    streakFreezeCount: 1,
    lastFreezeSavedDate: null,
    hearts: MAX_HEARTS_DEFAULT,
    maxHearts: MAX_HEARTS_DEFAULT,
    lastHeartUpdatedAt: nowMs,
    clearedNodes: {},
    collectedSeals: [],
    leagueWeekKey: getIsoWeekKey(new Date(nowMs)),
    leagueTier: inferInitialLeagueTier(elo),
    weeklyXp: 0,
    challengedPeerIds: [],
  };
}

/**
 * 归一化修业习惯状态：
 * 1. 自动结算每 30 分钟 +1 红心的离线自然恢复；
 * 2. 跨日校验连胜薪火：若昨日漏签且持有护身符，自动消耗 1 枚护身符保住连胜天数；
 * 3. 自然周切换时自动重置本周修业值并根据上周表现升降棋院等级。
 */
export function normalizeHabitState(
  raw: Partial<TrainingHabitState> | undefined | null,
  progressContext?: Partial<UserProgress>,
  todayKey = getLocalDateKey(),
  nowMs = Date.now()
): TrainingHabitState {
  const elo = progressContext?.rankProfile?.elo ?? 1200;
  const base = createDefaultHabitState(elo, nowMs);
  const mergedCleared: Record<string, NodeMasteryProgress> = {
    ...(raw?.clearedNodes || {}),
  };
  const sealSet = new Set<string>(Array.isArray(raw?.collectedSeals) ? raw!.collectedSeals! : []);

  const maxHearts = MAX_HEARTS_DEFAULT;
  let hearts =
    typeof raw?.hearts === 'number' && Number.isFinite(raw.hearts)
      ? Math.max(0, Math.min(maxHearts, Math.round(raw.hearts)))
      : maxHearts;
  let lastHeartUpdatedAt =
    typeof raw?.lastHeartUpdatedAt === 'number' && Number.isFinite(raw.lastHeartUpdatedAt)
      ? raw.lastHeartUpdatedAt
      : nowMs;

  if (hearts < maxHearts && nowMs > lastHeartUpdatedAt) {
    const elapsed = nowMs - lastHeartUpdatedAt;
    const recovered = Math.floor(elapsed / HEART_REGEN_INTERVAL_MS);
    if (recovered > 0) {
      hearts = Math.min(maxHearts, hearts + recovered);
      lastHeartUpdatedAt =
        hearts >= maxHearts ? nowMs : lastHeartUpdatedAt + recovered * HEART_REGEN_INTERVAL_MS;
    }
  } else if (hearts >= maxHearts) {
    lastHeartUpdatedAt = nowMs;
  }

  let streakDays = Math.max(
    typeof raw?.streakDays === 'number' ? raw.streakDays : 0,
    progressContext?.dailyChallenge?.currentStreak || 0
  );
  const bestStreakDays = Math.max(
    typeof raw?.bestStreakDays === 'number' ? raw.bestStreakDays : 0,
    streakDays,
    progressContext?.dailyChallenge?.bestStreak || 0
  );
  const lastActiveDate = typeof raw?.lastActiveDate === 'string' ? raw.lastActiveDate : null;
  let streakFreezeCount =
    typeof raw?.streakFreezeCount === 'number'
      ? Math.max(0, Math.min(MAX_STREAK_FREEZES, Math.round(raw.streakFreezeCount)))
      : base.streakFreezeCount;
  let lastFreezeSavedDate =
    typeof raw?.lastFreezeSavedDate === 'string' ? raw.lastFreezeSavedDate : null;

  if (lastActiveDate && lastActiveDate !== todayKey && streakDays > 0) {
    const lastDays = parseDateKeyToUtcDays(lastActiveDate);
    const curDays = parseDateKeyToUtcDays(todayKey);
    if (lastDays !== null && curDays !== null) {
      const gap = curDays - lastDays;
      if (gap === 2 && streakFreezeCount > 0 && lastFreezeSavedDate !== todayKey) {
        streakFreezeCount -= 1;
        lastFreezeSavedDate = todayKey;
      } else if (gap > 2 || (gap === 2 && lastFreezeSavedDate !== todayKey)) {
        streakDays = 0;
      }
    }
  }

  const currentWeekKey = getIsoWeekKey(new Date(nowMs));
  const tierOrder: WeeklyLeagueTierId[] = ['bronze', 'silver', 'gold', 'zitan', 'grandmaster'];
  let leagueTier: WeeklyLeagueTierId =
    raw?.leagueTier && tierOrder.includes(raw.leagueTier)
      ? raw.leagueTier
      : inferInitialLeagueTier(elo);
  let weeklyXp = typeof raw?.weeklyXp === 'number' ? Math.max(0, Math.round(raw.weeklyXp)) : 0;
  let challengedPeerIds = Array.isArray(raw?.challengedPeerIds) ? raw!.challengedPeerIds! : [];

  if (raw?.leagueWeekKey && raw.leagueWeekKey !== currentWeekKey) {
    const tierIdx = tierOrder.indexOf(leagueTier);
    const tierMeta = WEEKLY_LEAGUE_TIERS[tierIdx];
    if (weeklyXp >= tierMeta.minBaseXp * 1.6 && tierIdx < tierOrder.length - 1) {
      leagueTier = tierOrder[tierIdx + 1];
    } else if (weeklyXp < tierMeta.minBaseXp * 0.35 && tierIdx > 0) {
      leagueTier = tierOrder[tierIdx - 1];
    }
    weeklyXp = 0;
    challengedPeerIds = [];
  }

  const rawDailyMap = raw?.dailyXpMap && typeof raw.dailyXpMap === 'object' ? raw.dailyXpMap : {};
  const trimmedKeys = Object.keys(rawDailyMap).sort().slice(-21);
  const dailyXpMap: Record<string, number> = {};
  for (const k of trimmedKeys) {
    const v = Number(rawDailyMap[k]);
    if (Number.isFinite(v) && v > 0) dailyXpMap[k] = Math.round(v);
  }

  const goalRaw = raw?.dailyGoalXp;
  const dailyGoalXp: 15 | 30 | 50 = goalRaw === 15 || goalRaw === 30 || goalRaw === 50 ? goalRaw : 30;

  return {
    dailyGoalXp,
    dailyXpMap,
    streakDays,
    bestStreakDays,
    lastActiveDate,
    streakFreezeCount,
    lastFreezeSavedDate,
    hearts,
    maxHearts,
    lastHeartUpdatedAt,
    clearedNodes: mergedCleared,
    collectedSeals: Array.from(sealSet),
    leagueWeekKey: currentWeekKey,
    leagueTier,
    weeklyXp,
    challengedPeerIds,
  };
}

export function grantHabitXp(
  habit: TrainingHabitState,
  xpAmount: number,
  todayKey = getLocalDateKey()
): {
  nextHabit: TrainingHabitState;
  streakIncremented: boolean;
  dailyGoalJustReached: boolean;
} {
  const prevTodayXp = habit.dailyXpMap[todayKey] || 0;
  const nextTodayXp = prevTodayXp + Math.max(0, Math.round(xpAmount));
  const dailyGoalJustReached = prevTodayXp < habit.dailyGoalXp && nextTodayXp >= habit.dailyGoalXp;

  let streakDays = habit.streakDays;
  let streakIncremented = false;
  if (habit.lastActiveDate !== todayKey && xpAmount > 0) {
    streakDays = habit.streakDays + 1;
    streakIncremented = true;
  }
  const bestStreakDays = Math.max(habit.bestStreakDays, streakDays);

  return {
    nextHabit: {
      ...habit,
      dailyXpMap: {
        ...habit.dailyXpMap,
        [todayKey]: nextTodayXp,
      },
      streakDays,
      bestStreakDays,
      lastActiveDate: xpAmount > 0 ? todayKey : habit.lastActiveDate,
      weeklyXp: habit.weeklyXp + Math.max(0, Math.round(xpAmount)),
    },
    streakIncremented,
    dailyGoalJustReached,
  };
}
