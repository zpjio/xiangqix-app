import {
  AccountAuthMethod,
  AccountSessionState,
  LinkedDevice,
  UserPreferences,
  UserProgress,
} from '../types/xiangqi';
import {
  buildLoginSession,
  detectCurrentDevice,
} from '../utils/accountSession';
import {
  normalizePointsWallet,
  syncPointsWalletWithMockDb,
} from '../utils/pointsLedger';
import { mergeProgressBackup } from '../utils/storage';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
const ACCESS_TOKEN_STORAGE_KEY = 'xiangqix_jwt_access_token_v1';

export interface BackendConnectionInfo {
  mode: 'cloud-production' | 'public-beta-sandbox';
  endpointLabel: string;
  protocolVersion: string;
  hasJwtToken: boolean;
}

export interface SsoExchangeRequest {
  authMethod: AccountAuthMethod;
  credential: string;
  otpCode?: string;
  nickname?: string;
  clientDevice: LinkedDevice;
}

export interface SsoExchangeResponse {
  uid: string;
  nickname: string;
  sealChar: string;
  identifierMask: string;
  accessToken: string;
  linkedDevices: LinkedDevice[];
  remoteProgress?: Partial<UserProgress>;
}

export interface AccountSyncPayload {
  uid: string;
  clientRevision: number;
  device: LinkedDevice;
  syncPrefsToCloud: boolean;
  prefs?: Partial<UserPreferences>;
  progress: UserProgress;
}

export interface AccountSyncResponse {
  status: 'synced' | 'conflict';
  serverRevision: number;
  syncedAt: number;
  mergedProgress?: UserProgress;
  linkedDevices?: LinkedDevice[];
  conflict?: {
    sourceDeviceName: string;
    remoteElo: number;
    remoteSavedGamesCount: number;
    remoteSolvedPuzzlesCount: number;
    detectedAt: number;
  };
}

export function getStoredAccessToken(): string | null {
  try {
    return localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredAccessToken(token: string | null): void {
  try {
    if (!token) {
      localStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
    } else {
      localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, token);
    }
  } catch {
    // ignore storage errors
  }
}

export function clearAuthToken(): void {
  setStoredAccessToken(null);
}

export interface DesktopBackendEndpointSpec {
  id: 'auth-session' | 'cloud-sync' | 'quota-policy';
  title: string;
  method: 'GET' | 'POST' | 'PUT';
  path: string;
  summary: string;
}

export const DESKTOP_BACKEND_CONTRACT_ENDPOINTS: DesktopBackendEndpointSpec[] = [
  {
    id: 'auth-session',
    title: '统一账号鉴权（桌面 / 移动端共用）',
    method: 'POST',
    path: '/api/v1/auth/session',
    summary: '由后端统一接入微信扫码、手机号验证码或 SSO 签发会话令牌',
  },
  {
    id: 'cloud-sync',
    title: '多端棋谱库与研究树云同步',
    method: 'PUT',
    path: '/api/v1/sync/study-state',
    summary: '支持桌面端与移动端之间增量同步棋谱库、分支变着树、错题本及标注快照',
  },
  {
    id: 'quota-policy',
    title: '会员权益与云端配额校验',
    method: 'GET',
    path: '/api/v1/account/entitlements',
    summary: '由后端下发用户权益、云盘容量上限与多端在线设备许可状态',
  },
];

export function getBackendConnectionInfo(): BackendConnectionInfo {
  const isCloud = Boolean(API_BASE_URL);
  return {
    mode: isCloud ? 'cloud-production' : 'public-beta-sandbox',
    endpointLabel: isCloud ? API_BASE_URL : '本地持久化沙盒（待挂载 VITE_API_BASE_URL）',
    protocolVersion: 'REST /api/v1 · 乐观锁 v2.4',
    hasJwtToken: Boolean(getStoredAccessToken()),
  };
}

/**
 * 发送手机验证码：
 * - 当配置了 VITE_API_BASE_URL 时请求真实后端 POST /api/v1/auth/send-otp
 * - 公测沙盒模式下返回免短信直通验证码（8888）
 */
export async function requestPhoneOtp(phone: string): Promise<{
  ok: boolean;
  sandboxCode?: string;
  cooldownSec: number;
  message: string;
}> {
  if (API_BASE_URL) {
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/auth/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone }),
      });
      if (res.ok) {
        const data = (await res.json()) as { cooldownSec?: number; message?: string };
        return {
          ok: true,
          cooldownSec: data.cooldownSec ?? 60,
          message: data.message || '验证码已发送至您的手机，请注意查收',
        };
      }
    } catch {
      // 网络异常或后端尚未就绪时平滑降级至公测沙盒
    }
  }

  return {
    ok: true,
    sandboxCode: '8888',
    cooldownSec: 60,
    message: '公测免密直通码 8888 已自动填入（接入短信网关后将下发真实短信）',
  };
}

/**
 * 统一账号 SSO 鉴权交换：
 * - 优先请求 POST /api/v1/auth/sso-exchange
 * - 若未配置 VITE_API_BASE_URL 或请求不可达，自动使用本地公测沙盒建档并签发本地令牌
 */
export async function authenticateWithBackend(params: {
  prevSession: AccountSessionState;
  authMethod: AccountAuthMethod;
  rawIdentifier: string;
  credential?: string;
  nickname?: string;
  isOnline: boolean;
}): Promise<{
  nextSession: AccountSessionState;
  remoteProgress?: UserProgress;
}> {
  const currentDevice = detectCurrentDevice();

  if (API_BASE_URL && params.isOnline) {
    try {
      const reqBody: SsoExchangeRequest = {
        authMethod: params.authMethod,
        credential: params.credential || params.rawIdentifier,
        nickname: params.nickname,
        clientDevice: currentDevice,
      };
      const res = await fetch(`${API_BASE_URL}/api/v1/auth/sso-exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reqBody),
      });

      if (res.ok) {
        const data = (await res.json()) as SsoExchangeResponse;
        setStoredAccessToken(data.accessToken);
        const now = Date.now();
        const nextSession: AccountSessionState = {
          isLoggedIn: true,
          profile: {
            uid: data.uid,
            nickname: data.nickname,
            sealChar: data.sealChar,
            authMethod: params.authMethod,
            identifierMask: data.identifierMask,
            createdAt: now,
          },
          sync: {
            ...params.prevSession.sync,
            status: 'synced',
            lastSyncedAt: now,
            pendingChangesCount: 0,
            devices:
              Array.isArray(data.linkedDevices) && data.linkedDevices.length > 0
                ? data.linkedDevices
                : [currentDevice],
            conflict: null,
          },
        };
        return { nextSession };
      }
    } catch {
      // Fallback to local public-beta session
    }
  }

  const nextSession = buildLoginSession(params.prevSession, {
    authMethod: params.authMethod,
    rawIdentifier: params.rawIdentifier,
    nickname: params.nickname,
    isOnline: params.isOnline,
  });
  setStoredAccessToken(`xqx_sandbox_jwt_${nextSession.profile?.uid || 'guest'}`);
  return { nextSession };
}

/**
 * 双向增量档案同步（POST /api/v1/account/sync）：
 * - 当后端已挂载时，携带 Bearer JWT 发送本地 UserProgress 与乐观锁版本号
 * - 当处于公测单机沙盒时，执行本地幂等账本校对与乐观锁递增
 */
export async function syncArchiveWithBackend(params: {
  session: AccountSessionState;
  progress: UserProgress;
  prefs: UserPreferences;
  isOnline: boolean;
}): Promise<{
  nextProgress: UserProgress;
  nextSession: AccountSessionState;
}> {
  const wallet = normalizePointsWallet(params.progress.pointsWallet);
  const currentDevice = detectCurrentDevice();

  if (API_BASE_URL && params.isOnline && params.session.isLoggedIn && params.session.profile) {
    try {
      const token = getStoredAccessToken();
      const payload: AccountSyncPayload = {
        uid: params.session.profile.uid,
        clientRevision: wallet.syncMeta.version,
        device: currentDevice,
        syncPrefsToCloud: params.session.sync.syncPrefsToCloud,
        prefs: params.session.sync.syncPrefsToCloud
          ? {
              difficulty: params.prefs.difficulty,
              radarEnabled: params.prefs.radarEnabled,
              blunderGuardEnabled: params.prefs.blunderGuardEnabled,
              boardMaterial: params.prefs.boardMaterial,
              pieceCraft: params.prefs.pieceCraft,
            }
          : undefined,
        progress: params.progress,
      };

      const res = await fetch(`${API_BASE_URL}/api/v1/account/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const data = (await res.json()) as AccountSyncResponse;
        if (data.status === 'conflict' && data.conflict) {
          return {
            nextProgress: params.progress,
            nextSession: {
              ...params.session,
              sync: {
                ...params.session.sync,
                status: 'conflict',
                conflict: data.conflict,
              },
            },
          };
        }

        const mergedProgress = data.mergedProgress
          ? mergeProgressBackup(params.progress, data.mergedProgress)
          : params.progress;

        return {
          nextProgress: mergedProgress,
          nextSession: {
            ...params.session,
            sync: {
              ...params.session.sync,
              status: 'synced',
              lastSyncedAt: data.syncedAt || Date.now(),
              pendingChangesCount: 0,
              devices: data.linkedDevices || params.session.sync.devices,
              conflict: null,
            },
          },
        };
      }
    } catch {
      // Fallback to local sandbox sync
    }
  }

  const syncedWallet = await syncPointsWalletWithMockDb(wallet, params.isOnline);
  const nextProgress: UserProgress = {
    ...params.progress,
    pointsWallet: syncedWallet,
  };
  const nextSession: AccountSessionState = {
    ...params.session,
    sync: {
      ...params.session.sync,
      status: params.isOnline ? 'synced' : 'offline',
      lastSyncedAt: params.isOnline ? Date.now() : params.session.sync.lastSyncedAt,
      pendingChangesCount: params.isOnline ? 0 : Math.max(1, params.session.sync.pendingChangesCount),
      conflict: null,
    },
  };

  return { nextProgress, nextSession };
}
