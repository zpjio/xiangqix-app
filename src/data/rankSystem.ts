import { DifficultyLevel, RankProfile, RankTier } from '../types/xiangqi';

export interface AiDifficultyProfile {
  id: DifficultyLevel;
  name: string;
  shortName: string;
  rankHint: string;
  elo: number;
  persona: string;
}

export const AI_DIFFICULTY_PROFILES: AiDifficultyProfile[] = [
  { id: 'am-1', name: '业余1级', shortName: '业1', rankHint: '750分', elo: 750, persona: '入门陪练，节奏温和，适合熟悉行棋与吃子' },
  { id: 'am-2', name: '业余2级', shortName: '业2', rankHint: '900分', elo: 900, persona: '基础走子稳妥，偶有漏着方便练习捉子' },
  { id: 'am-3', name: '业余3级', shortName: '业3', rankHint: '1050分', elo: 1050, persona: '业余新手同级，攻防有来有回，留有战术空间' },
  { id: 'am-4', name: '业余4级', shortName: '业4', rankHint: '1200分', elo: 1200, persona: '能防基本一步杀，中局仍会给出反击破绽' },
  { id: 'am-5', name: '业余5级', shortName: '业5', rankHint: '1360分', elo: 1360, persona: '熟悉常规开局，开始注重子力协同与攻防' },
  { id: 'am-6', name: '业余6级', shortName: '业6', rankHint: '1520分', elo: 1520, persona: '具备中局战术嗅觉，善抓明显漏着与抽将' },
  { id: 'am-7', name: '业余7级', shortName: '业7', rankHint: '1680分', elo: 1680, persona: '算路扎实均衡，中残局转换紧凑稳健' },
  { id: 'am-8', name: '业余8级', shortName: '业8', rankHint: '1840分', elo: 1840, persona: '攻杀果断老练，善于兑子扩大先手优势' },
  { id: 'am-9', name: '业余9级', shortName: '业9', rankHint: '2000分', elo: 2000, persona: '业余顶尖水准，布局严密且少有低级失误' },
  { id: 'pro-1', name: '专业1级', shortName: '专1', rankHint: '2140分', elo: 2140, persona: '专业级算路精度，中残局反击犀利' },
  { id: 'pro-2', name: '专业2级', shortName: '专2', rankHint: '2280分', elo: 2280, persona: '深层迭代计算，高强度全域攻防压制' },
  { id: 'pro-3', name: '专业3级', shortName: '专3', rankHint: '2420分', elo: 2420, persona: '满血引擎算力，极致精准的巅峰挑战' },
];

export const AI_PROFILE_MAP: Record<DifficultyLevel, AiDifficultyProfile> = AI_DIFFICULTY_PROFILES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<DifficultyLevel, AiDifficultyProfile>
);

const VALID_DIFFICULTIES = new Set<string>(AI_DIFFICULTY_PROFILES.map((p) => p.id));

export function normalizeDifficulty(raw: unknown): DifficultyLevel {
  if (typeof raw === 'string') {
    if (VALID_DIFFICULTIES.has(raw)) return raw as DifficultyLevel;
    if (raw === 'god-1') return 'pro-1';
    if (raw === 'god-2') return 'pro-2';
    if (raw === 'god-3') return 'pro-3';
    if (raw === 'beginner' || raw === 'novice') return 'am-1';
    if (raw === 'intermediate' || raw === 'casual' || raw === 'amateur') return 'am-3';
    if (raw === 'advanced' || raw === 'club') return 'am-6';
    if (raw === 'master' || raw === 'provincial') return 'am-8';
    if (raw === 'grandmaster') return 'pro-2';
  }
  return 'am-3';
}

export const XIANGQI_RANK_TIERS: RankTier[] = [
  { id: 'am-1', name: '业余1级', shortName: '业1', minElo: 0, maxElo: 849, recommendedDifficulty: 'am-1' },
  { id: 'am-2', name: '业余2级', shortName: '业2', minElo: 850, maxElo: 999, recommendedDifficulty: 'am-2' },
  { id: 'am-3', name: '业余3级', shortName: '业3', minElo: 1000, maxElo: 1149, recommendedDifficulty: 'am-3' },
  { id: 'am-4', name: '业余4级', shortName: '业4', minElo: 1150, maxElo: 1299, recommendedDifficulty: 'am-4' },
  { id: 'am-5', name: '业余5级', shortName: '业5', minElo: 1300, maxElo: 1449, recommendedDifficulty: 'am-5' },
  { id: 'am-6', name: '业余6级', shortName: '业6', minElo: 1450, maxElo: 1599, recommendedDifficulty: 'am-6' },
  { id: 'am-7', name: '业余7级', shortName: '业7', minElo: 1600, maxElo: 1749, recommendedDifficulty: 'am-7' },
  { id: 'am-8', name: '业余8级', shortName: '业8', minElo: 1750, maxElo: 1899, recommendedDifficulty: 'am-8' },
  { id: 'am-9', name: '业余9级', shortName: '业9', minElo: 1900, maxElo: 2049, recommendedDifficulty: 'am-9' },
  { id: 'pro-1', name: '专业1级', shortName: '专1', minElo: 2050, maxElo: 2199, recommendedDifficulty: 'pro-1' },
  { id: 'pro-2', name: '专业2级', shortName: '专2', minElo: 2200, maxElo: 2349, recommendedDifficulty: 'pro-2' },
  { id: 'pro-3', name: '专业3级', shortName: '专3', minElo: 2350, maxElo: 9999, recommendedDifficulty: 'pro-3' },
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
  quickAssessmentCompletedAt: null,
  quickAssessmentBestScore: 0,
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
  const normalizedDiff = normalizeDifficulty(aiDifficulty);
  const aiElo = AI_PROFILE_MAP[normalizedDiff]?.elo ?? 1050;
  const rawDelta = calculateEloDelta(profile.elo, aiElo, outcome, profile.rankedGames);
  const beforeRank = getRankForElo(profile.elo);

  let nextElo = Math.max(600, profile.elo + rawDelta);
  let promotionReadyTierId = profile.promotionReadyTierId
    ? profile.promotionReadyTierId.replace(/^god-/, 'pro-')
    : null;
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
    quickAssessmentCompletedAt: profile.quickAssessmentCompletedAt ?? null,
    quickAssessmentBestScore: profile.quickAssessmentBestScore ?? 0,
    quickAssessmentLastElo: profile.quickAssessmentLastElo,
  };

  return { nextProfile, delta, promotedTo };
}
