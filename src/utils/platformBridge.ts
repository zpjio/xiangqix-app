/**
 * 象棋X (XiangqiX) — 微信小程序 / 原生 App (iOS & Android WebView) / PWA 跨端容器桥接与性能适配层
 *
 * 解决问题：
 * 1. 自动识别运行容器：微信小程序 WebView / 微信内置浏览器 H5 / 原生 App (ReactNative/Capacitor/WKWebView) / 独立 PWA / 普通浏览器
 * 2. 微信小程序右上角胶囊按钮避让 (--xq-capsule-right-inset) 与沉浸式状态栏 (--xq-status-bar-top)
 * 3. 原生振动桥接 (wx.vibrateShort / Native JSBridge / navigator.vibrate)
 * 4. 微信与 App 内 Canvas 海报导出回退：在不支持 <a download> 的 WebView 中自动弹出高清 Base64 长按保存预览层
 * 5. 小程序分享卡片参数实时同步 (wx.miniProgram.postMessage)
 */

export type RuntimeContainerType =
  | 'wechat-miniprogram'
  | 'wechat-h5'
  | 'native-app'
  | 'standalone-pwa'
  | 'browser';

export interface PlatformEnvironmentInfo {
  container: RuntimeContainerType;
  label: string;
  isWeChat: boolean;
  isMiniProgram: boolean;
  isNativeApp: boolean;
  isStandalonePwa: boolean;
  isMobileTouch: boolean;
  isLowEndDevice: boolean;
  capsuleRightInsetPx: number;
  statusBarTopPx: number;
}

export interface PosterPreviewEventDetail {
  dataUrl: string;
  filename: string;
  title: string;
}

interface WxMiniProgramGlobal {
  miniProgram?: {
    postMessage?: (data: { data: Record<string, unknown> }) => void;
    navigateTo?: (opts: { url: string }) => void;
    getEnv?: (cb: (res: { miniprogram?: boolean }) => void) => void;
  };
  vibrateShort?: (opts?: { type?: 'heavy' | 'medium' | 'light' }) => void;
  vibrateLong?: () => void;
  getMenuButtonBoundingClientRect?: () => {
    width: number;
    height: number;
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
}

interface NativeAppBridgeGlobal {
  vibrate?: (style: 'light' | 'medium' | 'heavy') => void;
  saveImageBase64?: (payload: { base64: string; filename: string; title?: string }) => Promise<boolean> | boolean;
  sharePayload?: (payload: { title: string; url: string; summary?: string }) => void;
  getSafeAreaInsets?: () => { top?: number; right?: number; bottom?: number; left?: number };
}

declare global {
  interface Window {
    __wxjs_environment?: string;
    wx?: WxMiniProgramGlobal;
    WeixinJSBridge?: {
      invoke?: (api: string, params: Record<string, unknown>, cb?: (res: unknown) => void) => void;
    };
    XiangqiNativeBridge?: NativeAppBridgeGlobal;
    ReactNativeWebView?: {
      postMessage: (msg: string) => void;
    };
    webkit?: {
      messageHandlers?: {
        XiangqiBridge?: {
          postMessage: (msg: Record<string, unknown>) => void;
        };
      };
    };
  }
}

const POSTER_PREVIEW_EVENT = 'xiangqix:open-poster-preview';

let cachedEnvInfo: PlatformEnvironmentInfo | null = null;

export function detectPlatformEnvironment(): PlatformEnvironmentInfo {
  if (cachedEnvInfo) return cachedEnvInfo;

  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      container: 'browser',
      label: 'Web 标准桌面端',
      isWeChat: false,
      isMiniProgram: false,
      isNativeApp: false,
      isStandalonePwa: false,
      isMobileTouch: false,
      isLowEndDevice: false,
      capsuleRightInsetPx: 0,
      statusBarTopPx: 0,
    };
  }

  const ua = navigator.userAgent || '';
  const searchParams = new URLSearchParams(window.location.search);

  const isWeChatUa = /MicroMessenger/i.test(ua);
  const isMiniProgramUa =
    /miniProgram/i.test(ua) ||
    window.__wxjs_environment === 'miniprogram' ||
    searchParams.get('mp') === '1' ||
    searchParams.get('container') === 'miniprogram';

  const isNativeApp =
    Boolean(window.XiangqiNativeBridge) ||
    Boolean(window.ReactNativeWebView) ||
    Boolean(window.webkit?.messageHandlers?.XiangqiBridge) ||
    /XiangqiXApp|Capacitor|Cordova|uni-app|Html5Plus/i.test(ua) ||
    searchParams.get('app') === '1';

  const isStandalonePwa =
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;

  const isMobileTouch =
    /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(ua) ||
    (navigator.maxTouchPoints && navigator.maxTouchPoints > 1);

  const hardwareConcurrency = navigator.hardwareConcurrency || 4;
  const deviceMemory = (navigator as unknown as { deviceMemory?: number }).deviceMemory || 4;
  const isLowEndDevice = hardwareConcurrency <= 4 && deviceMemory <= 3;

  // 计算微信小程序右上角胶囊避让宽度 (默认在小程序全屏顶栏下预留 94px)
  let capsuleRightInsetPx = 0;
  const queryCapsule = Number(searchParams.get('capsuleRight'));
  if (!Number.isNaN(queryCapsule) && queryCapsule > 0) {
    capsuleRightInsetPx = Math.min(140, Math.round(queryCapsule));
  } else if (isMiniProgramUa && searchParams.get('customNav') === '1') {
    try {
      const rect = window.wx?.getMenuButtonBoundingClientRect?.();
      if (rect && rect.width > 0 && window.innerWidth > 0) {
        capsuleRightInsetPx = Math.max(88, Math.round(window.innerWidth - rect.left + 8));
      } else {
        capsuleRightInsetPx = 94;
      }
    } catch {
      capsuleRightInsetPx = 94;
    }
  }

  // 计算原生 App / 小程序自定义状态栏顶部安全间距
  let statusBarTopPx = 0;
  const queryStatusTop = Number(searchParams.get('statusBarTop'));
  if (!Number.isNaN(queryStatusTop) && queryStatusTop >= 0) {
    statusBarTopPx = Math.min(64, Math.round(queryStatusTop));
  } else if (window.XiangqiNativeBridge?.getSafeAreaInsets) {
    try {
      const insets = window.XiangqiNativeBridge.getSafeAreaInsets();
      if (insets?.top && insets.top > 0) {
        statusBarTopPx = Math.round(insets.top);
      }
    } catch {
      // ignore
    }
  }

  let container: RuntimeContainerType = 'browser';
  let label = 'Web 浏览器';
  if (isMiniProgramUa) {
    container = 'wechat-miniprogram';
    label = '微信小程序容器';
  } else if (isWeChatUa) {
    container = 'wechat-h5';
    label = '微信内置浏览器';
  } else if (isNativeApp) {
    container = 'native-app';
    label = '象棋X 原生 App 容器';
  } else if (isStandalonePwa) {
    container = 'standalone-pwa';
    label = '独立安装应用 (PWA)';
  }

  cachedEnvInfo = {
    container,
    label,
    isWeChat: isWeChatUa || isMiniProgramUa,
    isMiniProgram: isMiniProgramUa,
    isNativeApp,
    isStandalonePwa,
    isMobileTouch: Boolean(isMobileTouch),
    isLowEndDevice,
    capsuleRightInsetPx,
    statusBarTopPx,
  };

  return cachedEnvInfo;
}

/**
 * 在应用启动时把容器安全区与性能标记同步到 <html> 属性与 CSS 变量
 */
export function applyPlatformShellAttributes(): PlatformEnvironmentInfo {
  const env = detectPlatformEnvironment();
  if (typeof document === 'undefined') return env;

  const root = document.documentElement;
  root.setAttribute('data-container', env.container);
  if (env.isLowEndDevice) {
    root.setAttribute('data-perf-tier', 'low');
  } else {
    root.setAttribute('data-perf-tier', 'high');
  }

  if (env.capsuleRightInsetPx > 0) {
    root.style.setProperty('--xq-capsule-right-inset', `${env.capsuleRightInsetPx}px`);
  }
  if (env.statusBarTopPx > 0) {
    root.style.setProperty('--xq-status-bar-top', `${env.statusBarTopPx}px`);
  }

  return env;
}

/**
 * 跨端触觉振动反馈：
 * 1. 优先调用原生 App JSBridge (window.XiangqiNativeBridge / ReactNativeWebView / WKWebView)
 * 2. 微信小程序/微信环境调用 wx.vibrateShort({ type })
 * 3. 标准 Android Web 调用 navigator.vibrate
 */
export function triggerCrossPlatformHaptic(
  kind: 'move' | 'capture' | 'check' | 'mate' | 'invalid'
): void {
  if (typeof window === 'undefined') return;
  const style: 'light' | 'medium' | 'heavy' =
    kind === 'mate' || kind === 'check' ? 'heavy' : kind === 'capture' ? 'medium' : 'light';

  try {
    if (window.XiangqiNativeBridge?.vibrate) {
      window.XiangqiNativeBridge.vibrate(style);
      return;
    }
    if (window.ReactNativeWebView?.postMessage) {
      window.ReactNativeWebView.postMessage(
        JSON.stringify({ type: 'HAPTIC_FEEDBACK', payload: { kind, style } })
      );
    }
    if (window.webkit?.messageHandlers?.XiangqiBridge?.postMessage) {
      window.webkit.messageHandlers.XiangqiBridge.postMessage({
        type: 'HAPTIC_FEEDBACK',
        payload: { kind, style },
      });
    }
    if (window.wx?.vibrateShort) {
      window.wx.vibrateShort({ type: style });
      return;
    }
    if (window.WeixinJSBridge?.invoke) {
      window.WeixinJSBridge.invoke('vibrateShort', { type: style });
      return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      if (kind === 'move') navigator.vibrate(10);
      else if (kind === 'capture') navigator.vibrate([14, 24, 14]);
      else if (kind === 'check') navigator.vibrate([20, 28, 20]);
      else if (kind === 'mate') navigator.vibrate([32, 36, 48, 34, 72]);
      else navigator.vibrate([8, 20, 8]);
    }
  } catch {
    // 忽略部分受限容器的振动权限异常
  }
}

/**
 * 向微信小程序或原生 App 同步当前残局/对局分享元数据，以便用户点击微信右上角「...」转发好友时直达残局
 */
export function syncShareStateToContainer(payload: {
  title: string;
  queryOrUrl: string;
  mode?: 'duel' | 'pack' | 'play';
}): void {
  if (typeof window === 'undefined') return;
  try {
    if (window.wx?.miniProgram?.postMessage) {
      window.wx.miniProgram.postMessage({
        data: {
          type: 'XIANGQIX_SHARE_SNAPSHOT',
          title: payload.title,
          url: payload.queryOrUrl,
          mode: payload.mode || 'duel',
          timestamp: Date.now(),
        },
      });
    }
    if (window.ReactNativeWebView?.postMessage) {
      window.ReactNativeWebView.postMessage(
        JSON.stringify({
          type: 'XIANGQIX_SHARE_SNAPSHOT',
          payload,
        })
      );
    }
  } catch {
    // ignore
  }
}

/**
 * 将 Blob 转为 Base64 DataURL（供微信/App 内长按保存图片与 Native 相册桥接使用）
 */
export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('图片编码转换失败'));
      }
    };
    reader.onerror = () => reject(new Error('图片读取失败'));
    reader.readAsDataURL(blob);
  });
}

/**
 * 触发全局海报预览弹层（解决微信/小程序/App WebView 无法直接 <a download> 保存图片的痛点）
 */
export function openPosterPreviewModal(detail: PosterPreviewEventDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<PosterPreviewEventDetail>(POSTER_PREVIEW_EVENT, { detail }));
}

export function subscribePosterPreviewModal(
  handler: (detail: PosterPreviewEventDetail) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (ev: Event) => {
    const customEv = ev as CustomEvent<PosterPreviewEventDetail>;
    if (customEv.detail) {
      handler(customEv.detail);
    }
  };
  window.addEventListener(POSTER_PREVIEW_EVENT, listener);
  return () => window.removeEventListener(POSTER_PREVIEW_EVENT, listener);
}
