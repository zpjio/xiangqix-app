import { getLocalDateKey } from '../data/dailyPuzzles';
import {
  PointsActionId,
  PointsTransaction,
  PointsWalletState,
} from '../types/xiangqi';

export type QuotaFeatureId = 'ai_hint' | 'game_review' | 'puzzle_hint';

export const POINTS_CONFIG = {
  WELCOME_BONUS: 100,
  CHECKIN_CYCLE_REWARDS: [10, 10, 15, 15, 20, 20, 40] as const, // 第 1~7 天阶梯奖励
  DAILY_FREE_QUOTAS: {
    ai_hint: 2,
    game_review: 1,
    puzzle_hint: 2,
  },
  FEATURE_COSTS: {
    ai_hint: 10,
    game_review: 20,
    puzzle_hint: 5,
  },
  DAILY_TASK_REWARDS: {
    daily_play: 15,
    daily_puzzle: 25,
    daily_mistake: 10,
  },
  MILESTONE_REWARDS: {
    puzzle_star_1: 15,
    puzzle_star_2: 20,
    puzzle_star_3: 30,
    tactic_first: 15,
    endgame_first: 20,
    blindfold_first: 20,
    opening_first: 15,
    club_assignment: 20,
    rank_promotion: 40,
  },
  MAX_LEDGER_ITEMS: 80,
} as const;

export const FEATURE_DISPLAY_META: Record<
  QuotaFeatureId,
  { name: string; unitLabel: string; cost: number; dailyFree: number }
> = {
  ai_hint: {
    name: '对弈 AI 支招',
    unitLabel: '次',
    cost: POINTS_CONFIG.FEATURE_COSTS.ai_hint,
    dailyFree: POINTS_CONFIG.DAILY_FREE_QUOTAS.ai_hint,
  },
  game_review: {
    name: '全盘深度复盘 / 带教',
    unitLabel: '局',
    cost: POINTS_CONFIG.FEATURE_COSTS.game_review,
    dailyFree: POINTS_CONFIG.DAILY_FREE_QUOTAS.game_review,
  },
  puzzle_hint: {
    name: '残局查看正着',
    unitLabel: '次',
    cost: POINTS_CONFIG.FEATURE_COSTS.puzzle_hint,
    dailyFree: POINTS_CONFIG.DAILY_FREE_QUOTAS.puzzle_hint,
  },
};

function getYesterdayKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() - 1);
  return getLocalDateKey(dt);
}

function makeTxId(action: PointsActionId): string {
  return `tx_${action}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function formatGameFingerprint(baseFen: string, movesIccs: string[]): string {
  const raw = `${baseFen.trim()}|${movesIccs.join(',')}`;
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `g_${(h >>> 0).toString(36)}_${movesIccs.length}`;
}

export function createDefaultPointsWallet(
  grantWelcome = true,
  welcomeTitle = '新棋友迎新礼包（初始启动金）'
): PointsWalletState {
  const today = getLocalDateKey();
  const now = Date.now();
  const welcomeAmount = grantWelcome ? POINTS_CONFIG.WELCOME_BONUS : 0;
  const ledger: PointsTransaction[] = grantWelcome
    ? [
        {
          id: `tx_welcome_${now.toString(36)}`,
          type: 'earn',
          action: 'welcome_bonus',
          title: welcomeTitle,
          amount: welcomeAmount,
          balanceAfter: welcomeAmount,
          createdAt: now,
          idempotencyKey: 'welcome_bonus',
        },
      ]
    : [];

  return {
    balance: welcomeAmount,
    totalEarned: welcomeAmount,
    totalSpent: 0,
    welcomeClaimed: grantWelcome,
    checkIn: {
      lastCheckInDate: null,
      consecutiveDays: 0,
      historyDates: [],
    },
    dailyQuota: {
      dateKey: today,
      hintUsed: 0,
      reviewUsed: 0,
      puzzleHintUsed: 0,
    },
    dailyTasksClaimed: {},
    claimedMilestones: grantWelcome ? ['welcome_bonus'] : [],
    reviewedGameKeys: [],
    ledger,
    syncMeta: {
      version: 1,
      lastSyncedAt: null,
      pendingSync: grantWelcome,
      adapterMode: 'simulated-db',
    },
  };
}

/**
 * 归一化钱包状态：
 * 1) 每日零点切换 dateKey 时自动刷新当日免费额度与每日任务状态
 * 2) 若老用户升级前尚未领取过迎新礼包，自动补发一次迎新礼包（+100）
 */
export function normalizePointsWallet(
  raw: Partial<PointsWalletState> | undefined | null,
  isLegacyUpgrade = false,
  dateKey = getLocalDateKey()
): PointsWalletState {
  const today = dateKey;
  if (!raw || typeof raw !== 'object') {
    return createDefaultPointsWallet(
      true,
      isLegacyUpgrade ? '老棋友升级护航礼（迎新补发）' : '新棋友迎新礼包（初始启动金）'
    );
  }

  const baseBalance = typeof raw.balance === 'number' && Number.isFinite(raw.balance) ? Math.max(0, Math.round(raw.balance)) : 0;
  const baseEarned = typeof raw.totalEarned === 'number' && Number.isFinite(raw.totalEarned) ? Math.max(0, Math.round(raw.totalEarned)) : baseBalance;
  const baseSpent = typeof raw.totalSpent === 'number' && Number.isFinite(raw.totalSpent) ? Math.max(0, Math.round(raw.totalSpent)) : 0;

  const isSameDay = raw.dailyQuota?.dateKey === today;
  const dailyQuota = isSameDay
    ? {
        dateKey: today,
        hintUsed: Math.max(0, Number(raw.dailyQuota?.hintUsed) || 0),
        reviewUsed: Math.max(0, Number(raw.dailyQuota?.reviewUsed) || 0),
        puzzleHintUsed: Math.max(0, Number(raw.dailyQuota?.puzzleHintUsed) || 0),
      }
    : {
        dateKey: today,
        hintUsed: 0,
        reviewUsed: 0,
        puzzleHintUsed: 0,
      };

  // dailyTasksClaimed 键名格式为 `YYYY-MM-DD:taskId`，仅保留当日键防止对象膨胀
  const rawDailyTasks = raw.dailyTasksClaimed || {};
  const dailyTasksClaimed: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(rawDailyTasks)) {
    if (v && k.startsWith(`${today}:`)) {
      dailyTasksClaimed[k] = true;
    }
  }

  const rawCheckIn = raw.checkIn;
  const lastCheckInDate = rawCheckIn?.lastCheckInDate || null;
  const yesterday = getYesterdayKey(today);
  let consecutiveDays = Math.max(0, Math.min(7, Number(rawCheckIn?.consecutiveDays) || 0));
  if (lastCheckInDate && lastCheckInDate !== today && lastCheckInDate !== yesterday) {
    consecutiveDays = 0; // 断签归零
  }

  const historyDates = Array.isArray(rawCheckIn?.historyDates)
    ? Array.from(new Set(rawCheckIn.historyDates.filter((d): d is string => typeof d === 'string'))).slice(-30)
    : [];

  const claimedMilestones = Array.isArray(raw.claimedMilestones)
    ? Array.from(new Set(raw.claimedMilestones.filter((k): k is string => typeof k === 'string')))
    : [];
  const reviewedGameKeys = Array.isArray(raw.reviewedGameKeys)
    ? Array.from(new Set(raw.reviewedGameKeys.filter((k): k is string => typeof k === 'string'))).slice(-60)
    : [];
  const ledger = Array.isArray(raw.ledger)
    ? raw.ledger.filter((t): t is PointsTransaction => Boolean(t && t.id && t.idempotencyKey)).slice(0, POINTS_CONFIG.MAX_LEDGER_ITEMS)
    : [];

  let wallet: PointsWalletState = {
    balance: baseBalance,
    totalEarned: baseEarned,
    totalSpent: baseSpent,
    welcomeClaimed: Boolean(raw.welcomeClaimed || claimedMilestones.includes('welcome_bonus')),
    checkIn: {
      lastCheckInDate,
      consecutiveDays,
      historyDates,
    },
    dailyQuota,
    dailyTasksClaimed,
    claimedMilestones,
    reviewedGameKeys,
    ledger,
    syncMeta: {
      version: Math.max(1, Number(raw.syncMeta?.version) || 1),
      lastSyncedAt: typeof raw.syncMeta?.lastSyncedAt === 'number' ? raw.syncMeta.lastSyncedAt : null,
      pendingSync: Boolean(raw.syncMeta?.pendingSync),
      adapterMode: 'simulated-db',
    },
  };

  if (!wallet.welcomeClaimed) {
    const now = Date.now();
    const bonus = POINTS_CONFIG.WELCOME_BONUS;
    const nextBalance = wallet.balance + bonus;
    const tx: PointsTransaction = {
      id: makeTxId('welcome_bonus'),
      type: 'earn',
      action: 'welcome_bonus',
      title: isLegacyUpgrade ? '老棋友升级护航礼（迎新补发）' : '新棋友迎新礼包（初始启动金）',
      amount: bonus,
      balanceAfter: nextBalance,
      createdAt: now,
      idempotencyKey: 'welcome_bonus',
    };
    wallet = {
      ...wallet,
      balance: nextBalance,
      totalEarned: wallet.totalEarned + bonus,
      welcomeClaimed: true,
      claimedMilestones: ['welcome_bonus', ...wallet.claimedMilestones],
      ledger: [tx, ...wallet.ledger].slice(0, POINTS_CONFIG.MAX_LEDGER_ITEMS),
      syncMeta: {
        ...wallet.syncMeta,
        version: wallet.syncMeta.version + 1,
        pendingSync: true,
      },
    };
  }

  return wallet;
}

export function getRemainingFreeQuota(wallet: PointsWalletState, feature: QuotaFeatureId, dateKey = getLocalDateKey()): number {
  const normalized = wallet.dailyQuota.dateKey === dateKey ? wallet.dailyQuota : { dateKey, hintUsed: 0, reviewUsed: 0, puzzleHintUsed: 0 };
  if (feature === 'ai_hint') {
    return Math.max(0, POINTS_CONFIG.DAILY_FREE_QUOTAS.ai_hint - normalized.hintUsed);
  }
  if (feature === 'game_review') {
    return Math.max(0, POINTS_CONFIG.DAILY_FREE_QUOTAS.game_review - normalized.reviewUsed);
  }
  return Math.max(0, POINTS_CONFIG.DAILY_FREE_QUOTAS.puzzle_hint - normalized.puzzleHintUsed);
}

export function isCheckedInToday(wallet: PointsWalletState, dateKey = getLocalDateKey()): boolean {
  return wallet.checkIn.lastCheckInDate === dateKey;
}

export function getEffectiveConsecutiveDays(wallet: PointsWalletState, dateKey = getLocalDateKey()): number {
  const { lastCheckInDate, consecutiveDays } = wallet.checkIn;
  if (!lastCheckInDate) return 0;
  if (lastCheckInDate === dateKey || lastCheckInDate === getYesterdayKey(dateKey)) {
    return consecutiveDays;
  }
  return 0;
}

export function getNextCheckInReward(wallet: PointsWalletState, dateKey = getLocalDateKey()): {
  nextCycleDay: number; // 1..7
  rewardAmount: number;
  alreadyCheckedIn: boolean;
} {
  const already = isCheckedInToday(wallet, dateKey);
  const currentDays = getEffectiveConsecutiveDays(wallet, dateKey);
  if (already) {
    const dayIdx = Math.max(0, Math.min(6, (currentDays - 1 + 7) % 7));
    return {
      nextCycleDay: dayIdx + 1,
      rewardAmount: POINTS_CONFIG.CHECKIN_CYCLE_REWARDS[dayIdx],
      alreadyCheckedIn: true,
    };
  }
  const nextDay = currentDays >= 7 ? 1 : currentDays + 1;
  return {
    nextCycleDay: nextDay,
    rewardAmount: POINTS_CONFIG.CHECKIN_CYCLE_REWARDS[nextDay - 1],
    alreadyCheckedIn: false,
  };
}

export function performDailyCheckIn(
  rawWallet: PointsWalletState,
  dateKey = getLocalDateKey()
): {
  nextWallet: PointsWalletState;
  awarded: number;
  consecutiveDays: number;
  alreadyCheckedIn: boolean;
  transaction?: PointsTransaction;
} {
  const wallet = normalizePointsWallet(rawWallet, false, dateKey);
  if (wallet.checkIn.lastCheckInDate === dateKey) {
    return {
      nextWallet: wallet,
      awarded: 0,
      consecutiveDays: wallet.checkIn.consecutiveDays,
      alreadyCheckedIn: true,
    };
  }

  const prevEffective = getEffectiveConsecutiveDays(wallet, dateKey);
  const nextDay = prevEffective >= 7 ? 1 : prevEffective + 1;
  const reward = POINTS_CONFIG.CHECKIN_CYCLE_REWARDS[nextDay - 1];
  const nextBalance = wallet.balance + reward;
  const now = Date.now();
  const idemKey = `checkin:${dateKey}`;

  if (wallet.claimedMilestones.includes(idemKey)) {
    return {
      nextWallet: wallet,
      awarded: 0,
      consecutiveDays: wallet.checkIn.consecutiveDays,
      alreadyCheckedIn: true,
    };
  }

  const tx: PointsTransaction = {
    id: makeTxId('daily_checkin'),
    type: 'earn',
    action: 'daily_checkin',
    title: nextDay === 7 ? `第 7 天满签大奖` : `每日签到（连续第 ${nextDay} 天）`,
    amount: reward,
    balanceAfter: nextBalance,
    createdAt: now,
    idempotencyKey: idemKey,
  };

  const nextWallet: PointsWalletState = {
    ...wallet,
    balance: nextBalance,
    totalEarned: wallet.totalEarned + reward,
    checkIn: {
      lastCheckInDate: dateKey,
      consecutiveDays: nextDay,
      historyDates: Array.from(new Set([...wallet.checkIn.historyDates, dateKey])).slice(-30),
    },
    claimedMilestones: [idemKey, ...wallet.claimedMilestones].slice(0, 300),
    ledger: [tx, ...wallet.ledger].slice(0, POINTS_CONFIG.MAX_LEDGER_ITEMS),
    syncMeta: {
      ...wallet.syncMeta,
      version: wallet.syncMeta.version + 1,
      pendingSync: true,
    },
  };

  return {
    nextWallet,
    awarded: reward,
    consecutiveDays: nextDay,
    alreadyCheckedIn: false,
    transaction: tx,
  };
}

export function grantIdempotentReward(
  rawWallet: PointsWalletState,
  params: {
    action: PointsActionId;
    title: string;
    amount: number;
    idempotencyKey: string;
    dailyTaskId?: 'daily_play' | 'daily_puzzle' | 'daily_mistake';
  }
): {
  nextWallet: PointsWalletState;
  granted: boolean;
  amount: number;
  transaction?: PointsTransaction;
} {
  const wallet = normalizePointsWallet(rawWallet);
  const today = getLocalDateKey();

  if (wallet.claimedMilestones.includes(params.idempotencyKey)) {
    return { nextWallet: wallet, granted: false, amount: 0 };
  }
  if (params.dailyTaskId && wallet.dailyTasksClaimed[`${today}:${params.dailyTaskId}`]) {
    return { nextWallet: wallet, granted: false, amount: 0 };
  }

  const amount = Math.max(0, Math.round(params.amount));
  if (amount <= 0) return { nextWallet: wallet, granted: false, amount: 0 };

  const nextBalance = wallet.balance + amount;
  const tx: PointsTransaction = {
    id: makeTxId(params.action),
    type: 'earn',
    action: params.action,
    title: params.title,
    amount,
    balanceAfter: nextBalance,
    createdAt: Date.now(),
    idempotencyKey: params.idempotencyKey,
  };

  const nextDailyTasks = params.dailyTaskId
    ? { ...wallet.dailyTasksClaimed, [`${today}:${params.dailyTaskId}`]: true }
    : wallet.dailyTasksClaimed;

  const nextWallet: PointsWalletState = {
    ...wallet,
    balance: nextBalance,
    totalEarned: wallet.totalEarned + amount,
    dailyTasksClaimed: nextDailyTasks,
    claimedMilestones: [params.idempotencyKey, ...wallet.claimedMilestones].slice(0, 400),
    ledger: [tx, ...wallet.ledger].slice(0, POINTS_CONFIG.MAX_LEDGER_ITEMS),
    syncMeta: {
      ...wallet.syncMeta,
      version: wallet.syncMeta.version + 1,
      pendingSync: true,
    },
  };

  return {
    nextWallet,
    granted: true,
    amount,
    transaction: tx,
  };
}

export interface FeatureConsumeOutcome {
  allowed: boolean;
  source: 'exempt' | 'quota' | 'points' | 'insufficient';
  spent: number;
  remainingQuota: number;
  costIfPaid: number;
  nextWallet: PointsWalletState;
  transaction?: PointsTransaction;
  message: string;
}

export function consumeFeatureQuotaOrPoints(
  rawWallet: PointsWalletState,
  params: {
    feature: QuotaFeatureId;
    gameFingerprint?: string;
    isExemptFree?: boolean;
    exemptReason?: string;
    customTitle?: string;
  }
): FeatureConsumeOutcome {
  const wallet = normalizePointsWallet(rawWallet);
  const meta = FEATURE_DISPLAY_META[params.feature];
  const remainingBefore = getRemainingFreeQuota(wallet, params.feature);

  // 1. 免费豁免（例如护航首战期间、或同一局棋已复盘过不重复扣费）
  if (params.isExemptFree) {
    return {
      allowed: true,
      source: 'exempt',
      spent: 0,
      remainingQuota: remainingBefore,
      costIfPaid: meta.cost,
      nextWallet: wallet,
      message: params.exemptReason || `${meta.name}（护航/同局免扣）`,
    };
  }

  if (
    params.feature === 'game_review' &&
    params.gameFingerprint &&
    wallet.reviewedGameKeys.includes(params.gameFingerprint)
  ) {
    return {
      allowed: true,
      source: 'exempt',
      spent: 0,
      remainingQuota: remainingBefore,
      costIfPaid: meta.cost,
      nextWallet: wallet,
      message: '同局已复盘，直接调阅分析（免重复扣费）',
    };
  }

  const now = Date.now();
  const nextReviewedKeys =
    params.feature === 'game_review' && params.gameFingerprint
      ? Array.from(new Set([...wallet.reviewedGameKeys, params.gameFingerprint])).slice(-60)
      : wallet.reviewedGameKeys;

  // 2. 优先消耗当日免费额度
  if (remainingBefore > 0) {
    const nextQuota = { ...wallet.dailyQuota };
    if (params.feature === 'ai_hint') nextQuota.hintUsed += 1;
    else if (params.feature === 'game_review') nextQuota.reviewUsed += 1;
    else nextQuota.puzzleHintUsed += 1;

    const remainingAfter = remainingBefore - 1;
    const tx: PointsTransaction = {
      id: makeTxId(params.feature),
      type: 'quota',
      action: params.feature,
      title: `${params.customTitle || meta.name}（每日免费额度）`,
      amount: 0,
      balanceAfter: wallet.balance,
      createdAt: now,
      idempotencyKey: `quota:${params.feature}:${now}`,
    };

    const nextWallet: PointsWalletState = {
      ...wallet,
      dailyQuota: nextQuota,
      reviewedGameKeys: nextReviewedKeys,
      ledger: [tx, ...wallet.ledger].slice(0, POINTS_CONFIG.MAX_LEDGER_ITEMS),
      syncMeta: {
        ...wallet.syncMeta,
        version: wallet.syncMeta.version + 1,
        pendingSync: true,
      },
    };

    return {
      allowed: true,
      source: 'quota',
      spent: 0,
      remainingQuota: remainingAfter,
      costIfPaid: meta.cost,
      nextWallet,
      transaction: tx,
      message: `已使用今日免费${meta.name}（今日余 ${remainingAfter} ${meta.unitLabel}）`,
    };
  }

  // 3. 免费额度耗尽 -> 检验余额是否充足
  if (wallet.balance < meta.cost) {
    return {
      allowed: false,
      source: 'insufficient',
      spent: 0,
      remainingQuota: 0,
      costIfPaid: meta.cost,
      nextWallet: wallet,
      message: `今日免费额度已用尽，使用${meta.name}需 ${meta.cost} 积分（当前余额 ${wallet.balance}）`,
    };
  }

  // 4. 扣减积分
  const nextBalance = wallet.balance - meta.cost;
  const tx: PointsTransaction = {
    id: makeTxId(params.feature),
    type: 'spend',
    action: params.feature,
    title: params.customTitle || meta.name,
    amount: -meta.cost,
    balanceAfter: nextBalance,
    createdAt: now,
    idempotencyKey: `spend:${params.feature}:${now}:${Math.random().toString(36).slice(2, 5)}`,
  };

  const nextWallet: PointsWalletState = {
    ...wallet,
    balance: nextBalance,
    totalSpent: wallet.totalSpent + meta.cost,
    reviewedGameKeys: nextReviewedKeys,
    ledger: [tx, ...wallet.ledger].slice(0, POINTS_CONFIG.MAX_LEDGER_ITEMS),
    syncMeta: {
      ...wallet.syncMeta,
      version: wallet.syncMeta.version + 1,
      pendingSync: true,
    },
  };

  return {
    allowed: true,
    source: 'points',
    spent: meta.cost,
    remainingQuota: 0,
    costIfPaid: meta.cost,
    nextWallet,
    transaction: tx,
    message: `${meta.name} -${meta.cost} 积分（余 ${nextBalance}）`,
  };
}

export function spendPointsDirect(
  rawWallet: PointsWalletState | undefined,
  params: {
    action: 'buy_streak_freeze' | 'buy_heart_refill';
    title: string;
    cost: number;
  },
  dateKey = getLocalDateKey()
): {
  ok: boolean;
  nextWallet: PointsWalletState;
  message: string;
} {
  const wallet = normalizePointsWallet(rawWallet, false, dateKey);
  if (wallet.balance < params.cost) {
    return {
      ok: false,
      nextWallet: wallet,
      message: `荣誉积分不足（需 ${params.cost} 积分，当前 ${wallet.balance} 积分）`,
    };
  }
  const now = Date.now();
  const nextBalance = wallet.balance - params.cost;
  const tx: PointsTransaction = {
    id: makeTxId(params.action),
    type: 'spend',
    action: params.action,
    title: params.title,
    amount: -params.cost,
    balanceAfter: nextBalance,
    createdAt: now,
    idempotencyKey: `spend:${params.action}:${now}:${Math.random().toString(36).slice(2, 6)}`,
  };
  const nextWallet: PointsWalletState = {
    ...wallet,
    balance: nextBalance,
    totalSpent: wallet.totalSpent + params.cost,
    ledger: [tx, ...wallet.ledger].slice(0, POINTS_CONFIG.MAX_LEDGER_ITEMS),
    syncMeta: {
      ...wallet.syncMeta,
      version: wallet.syncMeta.version + 1,
      pendingSync: true,
    },
  };
  return {
    ok: true,
    nextWallet,
    message: `${params.title}（-${params.cost} 积分）`,
  };
}

export function mergePointsWallets(
  currentRaw: PointsWalletState | undefined,
  incomingRaw: PointsWalletState | undefined
): PointsWalletState {
  const cur = normalizePointsWallet(currentRaw);
  if (!incomingRaw) return cur;
  const inc = normalizePointsWallet(incomingRaw);

  const txMap = new Map<string, PointsTransaction>();
  for (const t of cur.ledger) txMap.set(t.idempotencyKey || t.id, t);
  for (const t of inc.ledger) {
    const key = t.idempotencyKey || t.id;
    if (!txMap.has(key)) txMap.set(key, t);
  }
  const mergedLedger = Array.from(txMap.values())
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, POINTS_CONFIG.MAX_LEDGER_ITEMS);

  const mergedMilestones = Array.from(new Set([...cur.claimedMilestones, ...inc.claimedMilestones])).slice(0, 400);
  const mergedReviewed = Array.from(new Set([...cur.reviewedGameKeys, ...inc.reviewedGameKeys])).slice(-60);
  const mergedHistoryDates = Array.from(new Set([...cur.checkIn.historyDates, ...inc.checkIn.historyDates]))
    .sort()
    .slice(-30);

  const today = getLocalDateKey();
  const mergedDailyTasks: Record<string, boolean> = {};
  for (const [k, v] of Object.entries({ ...cur.dailyTasksClaimed, ...inc.dailyTasksClaimed })) {
    if (v && k.startsWith(`${today}:`)) mergedDailyTasks[k] = true;
  }

  const useIncBalance = inc.totalEarned + inc.totalSpent > cur.totalEarned + cur.totalSpent;
  const baseWallet = useIncBalance ? inc : cur;

  return {
    ...baseWallet,
    welcomeClaimed: cur.welcomeClaimed || inc.welcomeClaimed,
    checkIn: {
      lastCheckInDate: mergedHistoryDates[mergedHistoryDates.length - 1] || baseWallet.checkIn.lastCheckInDate,
      consecutiveDays: Math.max(cur.checkIn.consecutiveDays, inc.checkIn.consecutiveDays),
      historyDates: mergedHistoryDates,
    },
    dailyQuota: {
      dateKey: today,
      hintUsed: Math.max(
        cur.dailyQuota.dateKey === today ? cur.dailyQuota.hintUsed : 0,
        inc.dailyQuota.dateKey === today ? inc.dailyQuota.hintUsed : 0
      ),
      reviewUsed: Math.max(
        cur.dailyQuota.dateKey === today ? cur.dailyQuota.reviewUsed : 0,
        inc.dailyQuota.dateKey === today ? inc.dailyQuota.reviewUsed : 0
      ),
      puzzleHintUsed: Math.max(
        cur.dailyQuota.dateKey === today ? cur.dailyQuota.puzzleHintUsed : 0,
        inc.dailyQuota.dateKey === today ? inc.dailyQuota.puzzleHintUsed : 0
      ),
    },
    dailyTasksClaimed: mergedDailyTasks,
    claimedMilestones: mergedMilestones,
    reviewedGameKeys: mergedReviewed,
    ledger: mergedLedger,
    syncMeta: {
      version: Math.max(cur.syncMeta.version, inc.syncMeta.version) + 1,
      lastSyncedAt: Date.now(),
      pendingSync: false,
      adapterMode: 'simulated-db',
    },
  };
}

/**
 * 模拟后端数据库同步事务：
 * 后期可直接在函数内部替换为 fetch('/api/points/sync', ...) 与真实数据库对接。
 */
export async function syncPointsWalletWithMockDb(
  wallet: PointsWalletState,
  isOnline: boolean
): Promise<PointsWalletState> {
  if (!isOnline) {
    return {
      ...wallet,
      syncMeta: {
        ...wallet.syncMeta,
        pendingSync: true,
        adapterMode: 'simulated-db',
      },
    };
  }
  await new Promise((resolve) => setTimeout(resolve, 180));
  return {
    ...wallet,
    syncMeta: {
      version: wallet.syncMeta.version + 1,
      lastSyncedAt: Date.now(),
      pendingSync: false,
      adapterMode: 'simulated-db',
    },
  };
}
