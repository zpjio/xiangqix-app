import { DifficultyLevel, RankProfile, RankTier } from '../types/xiangqi';

export interface AiDifficultyProfile {
  id: DifficultyLevel;
  name: string;
  rankHint: string;
  elo: number;
  persona: string;
}

export const AI_DIFFICULTY_PROFILES: AiDifficultyProfile[] = [
  { id: 'beginner', name: '初级', rankHint: '业1-业2', elo: 900, persona: '行棋温和，适合入门练手' },
  { id: 'intermediate', name: '中级', rankHint: '业3-业4', elo: 1180, persona: '攻守均衡，熟悉常规开局' },
  { id: 'advanced', name: '高级', rankHint: '业5-业6', elo: 1480, persona: '中局配合紧密，善抓破绽' },
  { id: 'master', name: '大师', rankHint: '业7-业9', elo: 1860, persona: '算路严密，攻防节奏紧凑' },
  { id: 'grandmaster', name: '特大', rankHint: '神1-神3', elo: 2260, persona: '深层计算，精准杀招' },
];

export const AI_PROFILE_MAP: Record<DifficultyLevel, AiDifficultyProfile> = AI_DIFFICULTY_PROFILES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<DifficultyLevel, AiDifficultyProfile>
);

export function normalizeDifficulty(raw: unknown): DifficultyLevel {
  if (raw === 'beginner' || raw === 'novice') return 'beginner';
  if (raw === 'intermediate' || raw === 'casual' || raw === 'amateur') return 'intermediate';
  if (raw === 'advanced' || raw === 'club') return 'advanced';
  if (raw === 'master' || raw === 'provincial') return 'master';
  if (raw === 'grandmaster') return 'grandmaster';
  return 'intermediate';
}

export const XIANGQI_RANK_TIERS: RankTier[] = [
  { id: 'am-1', name: '业余1级', shortName: '业1', minElo: 0, maxElo: 849, recommendedDifficulty: 'beginner' },
  { id: 'am-2', name: '业余2级', shortName: '业2', minElo: 850, maxElo: 999, recommendedDifficulty: 'beginner' },
  { id: 'am-3', name: '业余3级', shortName: '业3', minElo: 1000, maxElo: 1149, recommendedDifficulty: 'intermediate' },
  { id: 'am-4', name: '业余4级', shortName: '业4', minElo: 1150, maxElo: 1299, recommendedDifficulty: 'intermediate' },
  { id: 'am-5', name: '业余5级', shortName: '业5', minElo: 1300, maxElo: 1449, recommendedDifficulty: 'advanced' },
  { id: 'am-6', name: '业余6级', shortName: '业6', minElo: 1450, maxElo: 1599, recommendedDifficulty: 'advanced' },
  { id: 'am-7', name: '业余7级', shortName: '业7', minElo: 1600, maxElo: 1749, recommendedDifficulty: 'master' },
  { id: 'am-8', name: '业余8级', shortName: '业8', minElo: 1750, maxElo: 1899, recommendedDifficulty: 'master' },
  { id: 'am-9', name: '业余9级', shortName: '业9', minElo: 1900, maxElo: 2049, recommendedDifficulty: 'master' },
  { id: 'god-1', name: '神1', shortName: '神1', minElo: 2050, maxElo: 2199, recommendedDifficulty: 'grandmaster' },
  { id: 'god-2', name: '神2', shortName: '神2', minElo: 2200, maxElo: 2349, recommendedDifficulty: 'grandmaster' },
  { id: 'god-3', name: '神3', shortName: '神3', minElo: 2350, maxElo: 9999, recommendedDifficulty: 'grandmaster' },
];

export function getMatchedDifficultyForElo(elo: number): DifficultyLevel {
  return getRankForElo(elo).current.recommendedDifficulty;
}

export const DEFAULT_RANK_PROFILE: RankProfile = {
  elo: 1000,
  peakElo: 1000,
  rankedGames: 0,
  wins: 0,
  losses: 0,
  draws: 0,
  winStreak: 0,
  promotionReadyTierId: null,
  lastDelta: null,
  promotedHistory: [],
};

export function getRankForElo(elo: number): {
  current: RankTier;
  next: RankTier | null;
  progressPct: number;
  pointsToNext: number;
} {
  let currentIdx = 0;
  for (let i = 0; i < XIANGQI_RANK_TIERS.length; i++) {
    const t = XIANGQI_RANK_TIERS[i];
    if (elo >= t.minElo && elo <= t.maxElo) {
      currentIdx = i;
      break;
    }
  }
  const current = XIANGQI_RANK_TIERS[currentIdx];
  const next = currentIdx + 1 < XIANGQI_RANK_TIERS.length ? XIANGQI_RANK_TIERS[currentIdx + 1] : null;
  if (!next) {
    return { current, next: null, progressPct: 100, pointsToNext: 0 };
  }
  const span = Math.max(1, next.minElo - current.minElo);
  const progressPct = Math.max(0, Math.min(100, Math.round(((elo - current.minElo) / span) * 100)));
  const pointsToNext = Math.max(0, next.minElo - elo);
  return { current, next, progressPct, pointsToNext };
}

export function calculateEloDelta(
  playerElo: number,
  opponentElo: number,
  outcome: 1 | 0.5 | 0,
  gamesPlayed: number
): number {
  const expected = 1 / (1 + Math.pow(10, (opponentElo - playerElo) / 400));
  const k = gamesPlayed < 12 ? 36 : playerElo < 1800 ? 28 : 20;
  let delta = Math.round(k * (outcome - expected));
  if (outcome === 1 && delta < 4) delta = 4;
  if (outcome === 0 && delta > -3) delta = -3;
  return delta;
}

export function applyRankedMatchOutcome(
  profile: RankProfile,
  aiDifficulty: DifficultyLevel,
  outcome: 1 | 0.5 | 0,
  isPromotionTrial: boolean
): {
  nextProfile: RankProfile;
  delta: number;
  promotedTo: RankTier | null;
} {
  const aiElo = AI_PROFILE_MAP[aiDifficulty]?.elo ?? 1200;
  const rawDelta = calculateEloDelta(profile.elo, aiElo, outcome, profile.rankedGames);
  const beforeRank = getRankForElo(profile.elo);

  let nextElo = Math.max(600, profile.elo + rawDelta);
  let promotionReadyTierId = profile.promotionReadyTierId;
  let promotedTo: RankTier | null = null;
  const promotedHistory = [...profile.promotedHistory];

  if (isPromotionTrial && promotionReadyTierId) {
    const targetTier = XIANGQI_RANK_TIERS.find((t) => t.id === promotionReadyTierId) || beforeRank.next;
    if (outcome === 1 && targetTier) {
      nextElo = Math.max(nextElo, targetTier.minElo + 12);
      promotionReadyTierId = null;
      promotedTo = targetTier;
      promotedHistory.unshift({ rankName: targetTier.name, achievedAt: Date.now() });
    } else if (outcome === 0) {
      // 晋级挑战失利扣分并暂退门槛之下，需重新积攒积分冲关
      if (beforeRank.next) {
        nextElo = Math.min(nextElo, beforeRank.next.minElo - 18);
      }
      promotionReadyTierId = null;
    }
  } else if (beforeRank.next && nextElo >= beforeRank.next.minElo - 10) {
    // 非晋级赛时卡在门槛前 1 分，解锁晋级挑战赛资格
    if (nextElo >= beforeRank.next.minElo) {
      nextElo = beforeRank.next.minElo - 1;
    }
    promotionReadyTierId = beforeRank.next.id;
  }

  const delta = nextElo - profile.elo;
  const nextProfile: RankProfile = {
    elo: nextElo,
    peakElo: Math.max(profile.peakElo, nextElo),
    rankedGames: profile.rankedGames + 1,
    wins: profile.wins + (outcome === 1 ? 1 : 0),
    losses: profile.losses + (outcome === 0 ? 1 : 0),
    draws: profile.draws + (outcome === 0.5 ? 1 : 0),
    winStreak: outcome === 1 ? profile.winStreak + 1 : 0,
    promotionReadyTierId,
    lastDelta: delta,
    promotedHistory: promotedHistory.slice(0, 20),
  };

  return { nextProfile, delta, promotedTo };
}
