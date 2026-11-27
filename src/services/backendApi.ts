import { ALL_BUILTIN_REPERTOIRE_TREES } from '../data/proRepertoires';
import {
  AccountAuthMethod,
  AccountSessionState,
  Camp,
  LinkedDevice,
  ProRepertoireTree,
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

function buildApiUrl(routePath: string): string {
  return API_BASE_URL ? `${API_BASE_URL}${routePath}` : routePath;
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

export interface VisionBoardToFenResult {
  ok: boolean;
  fen?: string;
  activeTurn?: Camp;
  wasFlipped?: boolean;
  title?: string;
  summary?: string;
  message?: string;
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

/**
 * 统一账号 SSO 鉴权交换：默认直连同源 /api/v1/auth/sso-exchange，离线自动降级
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

  if (params.isOnline) {
    try {
      const reqBody: SsoExchangeRequest = {
        authMethod: params.authMethod,
        credential: params.credential || params.rawIdentifier,
        nickname: params.nickname,
        clientDevice: currentDevice,
      };
      const res = await fetch(buildApiUrl('/api/v1/auth/sso-exchange'), {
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
        return { nextSession, remoteProgress: data.remoteProgress as UserProgress | undefined };
      }
    } catch {
      // Fallback to local session
    }
  }

  const nextSession = buildLoginSession(params.prevSession, {
    authMethod: params.authMethod,
    rawIdentifier: params.rawIdentifier,
    nickname: params.nickname,
    isOnline: params.isOnline,
  });
  setStoredAccessToken(`xqx_local_jwt_${nextSession.profile?.uid || 'guest'}`);
  return { nextSession };
}

/**
 * 双向增量档案同步（POST /api/v1/account/sync）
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

  if (params.isOnline && params.session.isLoggedIn && params.session.profile) {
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

      const sendSync = (bearerToken: string | null) =>
        fetch(buildApiUrl('/api/v1/account/sync'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
          },
          body: JSON.stringify(payload),
        });

      let res = await sendSync(token);
      if (res.status === 401 && params.session.profile) {
        const refreshRes = await fetch(buildApiUrl('/api/v1/auth/sso-exchange'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            authMethod: params.session.profile.authMethod,
            credential: params.session.profile.identifierMask,
            uidHint: params.session.profile.uid,
            nickname: params.session.profile.nickname,
            clientDevice: currentDevice,
          }),
        });
        if (refreshRes.ok) {
          const refreshed = (await refreshRes.json()) as SsoExchangeResponse;
          setStoredAccessToken(refreshed.accessToken);
          res = await sendSync(refreshed.accessToken);
        }
      }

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
      // Fallback to local sync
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

/**
 * 智能识谱（截图/拍照 -> 10×9 FEN 盘面自动摆局）
 */
export async function recognizeBoardImageToFen(imageDataUrl: string): Promise<VisionBoardToFenResult> {
  try {
    const res = await fetch(buildApiUrl('/api/v1/vision/board-to-fen'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageDataUrl }),
    });
    const data = (await res.json()) as VisionBoardToFenResult;
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        message: data.message || `识谱请求未通过（状态码 ${res.status}）`,
      };
    }
    return data;
  } catch {
    return {
      ok: false,
      message: '当前处于离线环境，无法连接识谱服务，请检查网络或使用纯摆局手动摆盘',
    };
  }
}

/**
 * 拉取云端精选棋谱目录（联网请求 /api/v1/library/cloud-catalog，离线自动平滑回退本地预置谱库）
 */
export async function fetchCloudLibraryCatalog(): Promise<{
  items: ProRepertoireTree[];
  fromCloud: boolean;
}> {
  try {
    const res = await fetch(buildApiUrl('/api/v1/library/cloud-catalog'));
    if (res.ok) {
      const data = (await res.json()) as { ok?: boolean; items?: ProRepertoireTree[] };
      if (data.ok && Array.isArray(data.items) && data.items.length > 0) {
        return { items: data.items, fromCloud: true };
      }
    }
  } catch {
    // 离线或静态部署时静默回退至本地内置云谱包
  }
  return { items: ALL_BUILTIN_REPERTOIRE_TREES, fromCloud: false };
}
