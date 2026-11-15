import { getRankForElo } from '../data/rankSystem';
import {
  AccountAuthMethod,
  AccountSessionState,
  DevicePlatform,
  LinkedDevice,
  SyncConflictPreview,
  UserProgress,
} from '../types/xiangqi';

const ACCOUNT_SESSION_KEY = 'xiangqix_account_session_v1';

export interface LocalArchiveDigest {
  elo: number;
  rankName: string;
  rankedGames: number;
  wins: number;
  winRatePct: number;
  savedGamesCount: number;
  solvedPuzzlesCount: number;
  mistakeCount: number;
  dueMistakeCount: number;
  puzzleStreakBest: number;
  dailyBestStreak: number;
}

export function detectCurrentDevice(): LinkedDevice {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isTouch = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const isMac = /Macintosh|Mac OS X/i.test(ua);
  const isWin = /Windows/i.test(ua);
  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true);

  let platform: DevicePlatform = 'web';
  let name = '当前浏览器端';

  if (isTouch) {
    platform = 'mobile';
    name = /iPhone|iPad/i.test(ua) ? 'iPhone / iPad 端' : 'Android 移动端';
  } else if (isMac) {
    platform = 'web';
    name = 'Mac 浏览器端';
  } else if (isWin) {
    platform = 'web';
    name = 'Windows 浏览器端';
  }

  return {
    id: 'device-current-web',
    name,
    platform,
    appLabel: isStandalone ? 'PWA 桌面应用' : 'Web 网页版',
    lastActiveAt: Date.now(),
    isCurrent: true,
    locationHint: '本机当前会话',
  };
}

export function createDefaultAccountSession(): AccountSessionState {
  return {
    isLoggedIn: false,
    profile: null,
    membership: {
      tier: 'free',
      billingCycle: 'yearly',
      expiresAt: null,
      redeemedCodes: [],
    },
    sync: {
      status: 'idle',
      lastSyncedAt: null,
      pendingChangesCount: 0,
      syncPrefsToCloud: true,
      devices: [detectCurrentDevice()],
      conflict: null,
    },
  };
}

export function loadAccountSession(): AccountSessionState {
  const fallback = createDefaultAccountSession();
  try {
    const raw = localStorage.getItem(ACCOUNT_SESSION_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<AccountSessionState>;
    const currentDevice = detectCurrentDevice();
    const rawDevices = Array.isArray(parsed.sync?.devices) ? parsed.sync.devices : [];
    const nonCurrentDevices = rawDevices.filter((d) => d && d.id !== currentDevice.id && !d.isCurrent);

    return {
      isLoggedIn: Boolean(parsed.isLoggedIn && parsed.profile),
      profile: parsed.profile || null,
      membership: {
        tier: parsed.membership?.tier === 'pro' ? 'pro' : 'free',
        billingCycle: parsed.membership?.billingCycle === 'monthly' ? 'monthly' : 'yearly',
        expiresAt: typeof parsed.membership?.expiresAt === 'number' ? parsed.membership.expiresAt : null,
        redeemedCodes: Array.isArray(parsed.membership?.redeemedCodes) ? parsed.membership.redeemedCodes : [],
      },
      sync: {
        status:
          parsed.sync?.status === 'syncing'
            ? parsed.sync?.lastSyncedAt
              ? 'synced'
              : 'idle'
            : parsed.sync?.status || 'idle',
        lastSyncedAt: typeof parsed.sync?.lastSyncedAt === 'number' ? parsed.sync.lastSyncedAt : null,
        pendingChangesCount: typeof parsed.sync?.pendingChangesCount === 'number' ? parsed.sync.pendingChangesCount : 0,
        syncPrefsToCloud: parsed.sync?.syncPrefsToCloud !== false,
        devices: [currentDevice, ...nonCurrentDevices],
        conflict: parsed.sync?.conflict || null,
      },
    };
  } catch {
    return fallback;
  }
}

export function saveAccountSession(session: AccountSessionState): void {
  try {
    localStorage.setItem(ACCOUNT_SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore storage quota errors
  }
}

export function maskIdentifier(method: AccountAuthMethod, raw: string): string {
  const clean = raw.trim();
  if (method === 'phone') {
    if (clean.length >= 7) {
      return `${clean.slice(0, 3)}****${clean.slice(-4)}`;
    }
    return clean || '138****8888';
  }
  if (method === 'email') {
    const [local, domain] = clean.split('@');
    if (local && domain) {
      const prefix = local.slice(0, Math.min(3, local.length));
      return `${prefix}***@${domain}`;
    }
    return clean || 'chess***@xiangqix.app';
  }
  return '桌面端扫码直连';
}

export function deriveSealChar(nickname: string): string {
  const chars = Array.from(nickname.trim());
  if (chars.length === 0) return '棋';
  return chars[0].toUpperCase();
}

export function buildLoginSession(
  prev: AccountSessionState,
  params: {
    authMethod: AccountAuthMethod;
    rawIdentifier: string;
    nickname?: string;
    isOnline: boolean;
  }
): AccountSessionState {
  const now = Date.now();
  const currentDevice = detectCurrentDevice();
  const fallbackName =
    params.authMethod === 'phone'
      ? `棋友${params.rawIdentifier.slice(-4) || '8888'}`
      : params.authMethod === 'email'
      ? params.rawIdentifier.split('@')[0]?.slice(0, 8) || '松风棋士'
      : '书房棋友';
  const nickname = (params.nickname || fallbackName).trim().slice(0, 14) || '书房棋友';

  const desktopCompanion: LinkedDevice = {
    id: params.authMethod === 'desktop-qr' ? 'device-desktop-paired' : 'device-desktop-mac',
    name: params.authMethod === 'desktop-qr' ? '象棋X 桌面客户端' : 'MacBook Studio 桌面端',
    platform: 'desktop-mac',
    appLabel: '桌面端 v1.0 · 已互通',
    lastActiveAt: params.authMethod === 'desktop-qr' ? now : now - 14 * 60 * 1000,
    isCurrent: false,
    locationHint: params.authMethod === 'desktop-qr' ? '刚刚扫码配对' : '最近云同步节点',
  };

  const existingOthers = prev.sync.devices.filter((d) => !d.isCurrent && d.id !== desktopCompanion.id);

  return {
    ...prev,
    isLoggedIn: true,
    profile: {
      uid: `xqx_${Math.abs(hashText(params.rawIdentifier || nickname)).toString(36).slice(0, 8)}`,
      nickname,
      sealChar: deriveSealChar(nickname),
      authMethod: params.authMethod,
      identifierMask: maskIdentifier(params.authMethod, params.rawIdentifier),
      createdAt: prev.profile?.createdAt || now,
    },
    sync: {
      ...prev.sync,
      status: params.isOnline ? 'synced' : 'offline',
      lastSyncedAt: params.isOnline ? now : prev.sync.lastSyncedAt,
      pendingChangesCount: params.isOnline ? 0 : Math.max(1, prev.sync.pendingChangesCount),
      devices: [currentDevice, desktopCompanion, ...existingOthers].slice(0, 5),
      conflict: null,
    },
  };
}

export function createSimulatedDesktopDevice(): LinkedDevice {
  const now = Date.now();
  const isWin = Math.random() > 0.5;
  return {
    id: `device-desktop-${now.toString(36)}`,
    name: isWin ? 'Windows 台式机客户端' : 'macOS 桌面书房端',
    platform: isWin ? 'desktop-win' : 'desktop-mac',
    appLabel: '桌面版 · 离线双端同步',
    lastActiveAt: now,
    isCurrent: false,
    locationHint: '刚刚配对授权',
  };
}

export function buildLocalArchiveDigest(progress: UserProgress): LocalArchiveDigest {
  const { elo, rankedGames, wins } = progress.rankProfile;
  const rankName = getRankForElo(elo).current.name;
  const winRatePct = rankedGames > 0 ? Math.round((wins / rankedGames) * 100) : 0;
  const now = Date.now();
  const dueMistakeCount = progress.mistakeBook.filter(
    (m) => !m.solved || !m.nextReviewAt || m.nextReviewAt <= now
  ).length;

  return {
    elo,
    rankName,
    rankedGames,
    wins,
    winRatePct,
    savedGamesCount: progress.savedGames.length,
    solvedPuzzlesCount: Object.keys(progress.solvedPuzzles).length,
    mistakeCount: progress.mistakeBook.length,
    dueMistakeCount,
    puzzleStreakBest: progress.puzzleStreakBest || 0,
    dailyBestStreak: progress.dailyChallenge.bestStreak || 0,
  };
}

export function generateMockSyncConflict(progress: UserProgress, devices: LinkedDevice[]): SyncConflictPreview {
  const desktop = devices.find((d) => !d.isCurrent);
  return {
    sourceDeviceName: desktop?.name || 'Windows 桌面客户端',
    remoteElo: progress.rankProfile.elo + 24,
    remoteSavedGamesCount: progress.savedGames.length + 2,
    remoteSolvedPuzzlesCount: Object.keys(progress.solvedPuzzles).length + 3,
    detectedAt: Date.now(),
  };
}

export function validateRedeemCode(raw: string): { ok: true; label: string; months: number } | { ok: false; error: string } {
  const code = raw.trim().toUpperCase();
  if (!code) {
    return { ok: false, error: '请输入兑换码或体验口令' };
  }
  if (code === 'XQXPRO' || code === 'XIANGQIX') {
    return { ok: true, label: '墨友 Pro 体验礼遇（+1 年）', months: 12 };
  }
  if (code === 'XQX30') {
    return { ok: true, label: '墨友 Pro 月卡体验（+30 天）', months: 1 };
  }
  return { ok: false, error: '兑换码无效，可尝试输入体验码 XQXPRO' };
}

export function formatSyncRelativeTime(ts: number | null): string {
  if (!ts) return '尚未同步';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 15) return '刚刚';
  if (diffSec < 60) return `${diffSec} 秒前`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  return new Date(ts).toLocaleDateString();
}

function hashText(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
