import { DifficultyLevel, RankProfile, RankTier } from '../types/xiangqi';

export interface AiDifficultyProfile {
  id: DifficultyLevel;
  name: string;
  rankHint: string;
  elo: number;
  persona: string;
}

export const AI_DIFFICULTY_PROFILES: AiDifficultyProfile[] = [
  { id: 'novice', name: '初学童子', rankHint: '约9级', elo: 850, persona: '行棋温和，适合刚掌握马象走法的棋友' },
  { id: 'casual', name: '市井棋友', rankHint: '约6级', elo: 1120, persona: '重视常规兑子，偶露破绽可捉双抽子' },
  { id: 'club', name: '茶馆好手', rankHint: '约2级', elo: 1400, persona: '熟悉主流开局定式，擅长中局炮马配合' },
  { id: 'provincial', name: '省市业段', rankHint: '约2段', elo: 1720, persona: '算路严密四层深算，攻守转换节奏紧凑' },
  { id: 'master', name: '棋协大师', rankHint: '约2100', elo: 2100, persona: '深谋五层杀招，善抓缓手强攻肋道' },
  { id: 'grandmaster', name: '特级宗师', rankHint: '约2400', elo: 2400, persona: '全速六层极深搜索，几乎不犯低级战术失误' },
];

export const AI_PROFILE_MAP: Record<DifficultyLevel, AiDifficultyProfile> = AI_DIFFICULTY_PROFILES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<DifficultyLevel, AiDifficultyProfile>
);

export const XIANGQI_RANK_TIERS: RankTier[] = [
  { id: 'kyu-9', name: '业余九级', shortName: '9级', minElo: 0, maxElo: 899, recommendedDifficulty: 'novice' },
  { id: 'kyu-8', name: '业余八级', shortName: '8级', minElo: 900, maxElo: 1029, recommendedDifficulty: 'novice' },
  { id: 'kyu-7', name: '业余七级', shortName: '7级', minElo: 1030, maxElo: 1159, recommendedDifficulty: 'casual' },
  { id: 'kyu-5', name: '业余五级', shortName: '5级', minElo: 1160, maxElo: 1299, recommendedDifficulty: 'casual' },
  { id: 'kyu-3', name: '业余三级', shortName: '3级', minElo: 1300, maxElo: 1449, recommendedDifficulty: 'club' },
  { id: 'kyu-1', name: '业余一级', shortName: '1级', minElo: 1450, maxElo: 1599, recommendedDifficulty: 'club' },
  { id: 'dan-1', name: '业余初段', shortName: '初段', minElo: 1600, maxElo: 1749, recommendedDifficulty: 'provincial' },
  { id: 'dan-3', name: '业余三段', shortName: '三段', minElo: 1750, maxElo: 1899, recommendedDifficulty: 'provincial' },
  { id: 'local-master', name: '地方名手', shortName: '名手', minElo: 1900, maxElo: 2049, recommendedDifficulty: 'master' },
  { id: 'club-master', name: '棋协大师', shortName: '棋协', minElo: 2050, maxElo: 2199, recommendedDifficulty: 'master' },
  { id: 'master', name: '象棋大师', shortName: '大师', minElo: 2200, maxElo: 2349, recommendedDifficulty: 'grandmaster' },
  { id: 'grandmaster', name: '特级大师', shortName: '特大', minElo: 2350, maxElo: 9999, recommendedDifficulty: 'grandmaster' },
];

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
