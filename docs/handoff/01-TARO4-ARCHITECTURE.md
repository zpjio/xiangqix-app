# 01. Taro 4 跨端工程架构与微信小程序分包规范

本文档定义「象棋X」移动端从当前 React Web 原型迁移至 **Taro 4（V1 微信小程序，V2 iOS / Android / HarmonyOS NEXT）** 的标准技术架构。

---

## 一、Monorepo 工程目录结构设计

建议采用 `pnpm workspace` 组织，将**与平台无关的象棋核心业务**与**Taro 4 跨端视图壳层**物理隔离，确保核心层在微信小程序、iOS、Android、鸿蒙及桌面端之间 100% 共享：

```text
xiangqix-mobile/
├── packages/
│   ├── core/                         # [@xiangqix/core] 零 DOM 依赖的纯 TS 核心包
│   │   ├── src/
│   │   │   ├── types/xiangqi.ts      # 原型 src/types/xiangqi.ts 直接迁入
│   │   │   ├── rules/xiangqiRules.ts # 原型 src/utils/xiangqiRules.ts 直接迁入
│   │   │   ├── pgn/branchPgn.ts      # 原型 src/utils/branchPgn.ts 直接迁入
│   │   │   ├── radar/                # tacticalRadar.ts + tacticalMotifs.ts + highlights.ts
│   │   │   ├── engine/               # Zobrist TT + PVS + Tapered Eval 纯 TS 引擎核心
│   │   │   ├── state/                # storage 归一化/深度合并、pointsLedger、craftWorkshop
│   │   │   ├── data/                 # 题库、开局库、段位体系、修业路径元数据
│   │   │   └── adapter/              # PlatformAdapter 抽象接口定义
│   │   └── package.json
│   │
│   └── app/                          # [@xiangqix/app] Taro 4 (React 18 + TS) 跨端客户端
│       ├── config/                   # Taro 编译配置 (weapp / h5 / rn / harmony)
│       ├── src/
│       │   ├── app.config.ts         # 小程序主包、分包、Worker 与窗口配置
│       │   ├── app.tsx               # 根容器（注入 TaroPlatformAdapter 与全局主题）
│       │   ├── adapters/             # Taro 平台实现 (storage / audio / haptic / share / request)
│       │   ├── components/
│       │   │   ├── board-canvas/     # 原生 Canvas 2D 双层高性能棋盘组件
│       │   │   └── ui/               # BottomSheet、SegmentedTabs、BoardStagePrimitives
│       │   ├── pages/                # 主包页面（仅放高频入口，严控主包体积 < 1.5MB）
│       │   │   └── index/            # 底部导航 Shell + 修业闯关首页 + 每日一局
│       │   ├── packagePlay/          # 分包 A：人机/双人对弈 + 断点续盘 + 带教复盘
│       │   ├── packageOpening/       # 分包 B：多分支拆棋打谱 + 专业开局谱树背谱训练
│       │   ├── packageStudio/        # 分包 C：排局工坊 + 拍照识谱 + 杀法/残局/盲棋专修
│       │   └── workers/              # 小程序本地轻量搜索 Worker
│       └── package.json
└── pnpm-workspace.yaml
```

---

## 二、微信小程序 2MB 主包限制与分包预加载配置

微信小程序要求**主包体积不超过 2MB**（全部分包总和不超过 20MB）。原型中包含大量精选古谱残局、专业开局谱树以及音效资源，必须在 `app.config.ts` 中实施**分包 + 预下载（`preloadRule`）+ Worker 独立目录**：

```typescript
// packages/app/src/app.config.ts
export default defineAppConfig({
  pages: [
    'pages/index/index', // 主包：底部导航容器 + 修业路径首页 + 每日一局 + 新手破冰
  ],
  subPackages: [
    {
      root: 'packagePlay',
      name: 'play',
      pages: [
        'pages/match/index',   // 人机对弈 / 双人同屏 / 断点续盘
        'pages/review/index',  // 赛后胜率曲线 + 带教复盘纠偏
      ],
    },
    {
      root: 'packageOpening',
      name: 'opening',
      pages: [
        'pages/study/index',      // 多分支棋谱拆解与变着树推演
        'pages/repertoire/index', // 专业开局谱树记忆训练与卡点特训
      ],
    },
    {
      root: 'packageStudio',
      name: 'studio',
      pages: [
        'pages/editor/index',     // 自由摆局工坊 + 拍照识谱转 FEN
        'pages/special/index',    // 基本杀法百科 / 残局定式 / 盲棋特训 / 错题发球机
        'pages/workshop/index',   // 器物工坊与云存档管理
      ],
    },
  ],
  preloadRule: {
    'pages/index/index': {
      network: 'all',
      packages: ['play', 'opening'], // 首屏渲染完毕后自动静默预热对弈与打谱分包
    },
  },
  workers: 'workers', // 本地象棋搜索 Worker 目录
  window: {
    navigationStyle: 'custom', // 启用自定义顶栏，配合 capsuleRightInsetPx 避让右上角胶囊
    backgroundColor: '#E7E0CD',
  },
});
```

### 静态资源体积控制铁律
1. **音频文件不进主包**：35 个单字唱谱音频与木石落子音频（约 220KB MP3）放入 CDN（首次启动后通过 `Taro.downloadFile` + `FileSystemManager.saveFile` 持久化至本地缓存目录 `wx.env.USER_DATA_PATH`），或放入 `packagePlay` 分包。
2. **大型题库按分包按需引入**：
   - 主包仅打包 `onboardingLessons.ts`（新手 4 关）+ 当日 `dailyPuzzles.ts` 摘要。
   - `proRepertoires.ts`（专业开局谱树）仅在 `packageOpening` 中静态引入。
   - `puzzles.ts`、`tacticEncyclopedia.ts`、`endgameTheory.ts`、`blindfoldDrills.ts` 放入 `packageStudio` 或通过接口下发。
3. **字体瘦身**：小程序禁止把完整 10MB 的中文字体包打进主包。棋子与印章使用到的汉字仅限 **`帥將仕士相象馬傌車俥炮砲兵卒绝杀將軍吃脱险胜败和破局棋`**（不足 40 字），使用 `fontmin` 提取出 **< 18KB 的子集 WOFF2**，通过 `Taro.loadFontFace` 动态加载。

---

## 三、`PlatformAdapter` 跨端抽象接口规范

在 `@xiangqix/core` 中定义统一的平台适配器接口，业务层彻底告别 `window` / `localStorage`：

```typescript
// packages/core/src/adapter/PlatformAdapter.ts
export type HapticKind = 'move' | 'capture' | 'check' | 'mate' | 'invalid';

export interface SystemSafeInsets {
  statusBarTopPx: number;
  capsuleRightInsetPx: number;
  safeBottomPx: number;
  windowWidth: number;
  windowHeight: number;
  isLowEndDevice: boolean;
}

export interface PlatformAdapter {
  readonly platform: 'weapp' | 'ios' | 'android' | 'harmony' | 'web';

  // 1. 键值持久化存储
  getStorageJSON<T>(key: string, fallback: T): T;
  setStorageJSON<T>(key: string, value: T): void;
  removeStorage(key: string): void;

  // 2. 触感与声效
  triggerHaptic(kind: HapticKind, enabled?: boolean): void;
  playMoveAudio(opts: {
    row: number;
    col: number;
    isCapture?: boolean;
    isCheck?: boolean;
    isMate?: boolean;
    enabled?: boolean;
  }): void;
  speakMoveNotation(
    notation: string,
    opts?: { isCapture?: boolean; isCheck?: boolean; isMate?: boolean; enabled?: boolean }
  ): void;

  // 3. 系统安全区与硬件分级
  getSystemSafeInsets(): SystemSafeInsets;

  // 4. 剪贴板与相册
  setClipboardText(text: string): Promise<boolean>;
  saveCanvasImageToAlbum(tempFilePath: string): Promise<boolean>;
}
```

### Taro 端安全区与胶囊避让标准实现
微信小程序启用 `navigationStyle: 'custom'` 后，顶部栏右侧必须避开微信原生胶囊按钮：

```typescript
// packages/app/src/adapters/systemInsets.ts
import Taro from '@tarojs/taro';
import type { SystemSafeInsets } from '@xiangqix/core';

export function getTaroSystemSafeInsets(): SystemSafeInsets {
  const sys = Taro.getSystemInfoSync();
  const statusBarTopPx = sys.statusBarHeight || 20;
  let capsuleRightInsetPx = 0;

  if (Taro.getEnv() === Taro.ENV_TYPE.WEAPP && typeof Taro.getMenuButtonBoundingClientRect === 'function') {
    const rect = Taro.getMenuButtonBoundingClientRect();
    if (rect && rect.width > 0) {
      capsuleRightInsetPx = Math.max(88, Math.round(sys.windowWidth - rect.left + 8));
    } else {
      capsuleRightInsetPx = 94;
    }
  }

  const safeBottomPx = sys.safeArea ? Math.max(0, sys.screenHeight - sys.safeArea.bottom) : 0;
  const isLowEndDevice = (sys.benchmarkLevel !== undefined && sys.benchmarkLevel > 0 && sys.benchmarkLevel < 15);

  return {
    statusBarTopPx,
    capsuleRightInsetPx,
    safeBottomPx,
    windowWidth: sys.windowWidth,
    windowHeight: sys.windowHeight,
    isLowEndDevice,
  };
}
```

---

## 四、原生 Canvas 2D 双层棋盘渲染架构（60fps 关键）

在微信小程序与移动端中，**严禁使用 90 个 DOM `<View>` 节点配合 `setData` 驱动棋子拖拽与水墨粒子**，否则在中低端安卓机上拖拽会有明显掉帧。

### 双层 Canvas 2D 拆分方案

```text
+-------------------------------------------------------+
| 顶层交互与动态层 <Canvas type="2d" id="xq-dynamic" />   |
| - 32 枚立体棋子 (黄杨乌木 / 乌木描金 / 羊脂白玉)          |
| - 选中呼吸光环、二次确认金环、拖拽悬浮放大棋子            |
| - 绿点合法落点、战术雷达「白吃/兑/危/险」徽标             |
| - 引擎推荐绿箭 / 对手杀招红虚线箭                        |
| - 吃子水墨扩散、木屑飞散粒子、将军红框震颤                |
+-------------------------------------------------------+
| 底层静态盘面层 <Canvas type="2d" id="xq-static" />      |
| - 紫檀外框 + 宣纸/金丝楠木/青花素笺底纹                  |
| - 十横九纵网格线、九宫斜线、炮兵十字花标、「楚河汉界」     |
| - 纵线一至九与阿拉伯数字 1-9 坐标刻字                    |
| * 仅在初始化、翻转视角 (flipped) 或切换材质时重绘 1 次！   |
+-------------------------------------------------------+
```

### 拖拽零 `setData` 优化守则
1. **手势命中换算**：在顶层 Canvas 的 `onTouchStart / onTouchMove / onTouchEnd` 中，直接通过 `(touch.x - padding) / cellSize` 在内存中换算行列坐标 `(row, col)`（当 `flipped === true` 时做 `row = 9 - row, col = 8 - col` 映射）。
2. **`requestAnimationFrame` 直绘**：拖拽移动过程中，**不触发 React `setState`**，直接更新 Canvas 渲染控制器内的 `dragPos = { x, y }` 并通过 `canvas.requestAnimationFrame` 重绘顶层画布；直到 `onTouchEnd` 合法落子确认后，才触发一次 React 状态更新（`onMove(fromRow, fromCol, toRow, toCol)`）。

---

## 五、0 延迟中文着法唱谱架构（预录单字音频拼接）

微信小程序不支持浏览器 `window.speechSynthesis`。为彻底解决跨端 TTS 音色不一、断句吞音、云端延迟问题，移动端采用 **「本地预录单字音节拼接引擎」**。

### 1. 仅需录制的 36 个原子音频文件清单（总计 ~200KB MP3，单文件 350ms～500ms）

| 类别 | 音节 key 与对应汉字 | 数量 |
| :--- | :--- | :---: |
| **棋子（7）** | `ju`(车/居)、`ma`(马)、`pao`(炮)、`xiang`(相/象)、`shi`(仕/士)、`shuai`(帅)、`jiang`(将)、`bing`(兵)、`zu`(卒) | 9 |
| **动作与位置（6）** | `jin`(进)、`tui`(退)、`ping`(平)、`qian`(前)、`hou`(后)、`zhong`(中) | 6 |
| **数字（9）** | `n1`(一) ～ `n9`(九) | 9 |
| **战术呼号（4）** | `chi`(吃)、`jiangjun`(将军！)、`juesha`(绝杀！)、`gongxi`(恭喜晋级) | 4 |
| **物理音效（4）** | `clack_normal`(落子)、`clack_capture`(吃子重音)、`clack_check`(将军金石音)、`invalid_tap`(非法落子) | 4 |

### 2. 着法字符串转音节序列算法（可直接复用原型 `normalizeSpokenNotation`）

```typescript
// 示例：将 "炮二平五" + { isCheck: true } 拆解为音频轨队列
const CHAR_TO_CLIP: Record<string, string> = {
  居: 'ju', 车: 'ju', 马: 'ma', 炮: 'pao', 相: 'xiang', 象: 'xiang',
  士: 'shi', 仕: 'shi', 帅: 'shuai', 将: 'jiang', 兵: 'bing', 卒: 'zu',
  进: 'jin', 退: 'tui', 平: 'ping', 前: 'qian', 后: 'hou', 中: 'zhong',
  一: 'n1', 二: 'n2', 三: 'n3', 四: 'n4', 五: 'n5', 六: 'n6', 七: 'n7', 八: 'n8', 九: 'n9',
};

export function notationToAudioClips(
  notation: string,
  opts: { isCapture?: boolean; isCheck?: boolean; isMate?: boolean } = {}
): string[] {
  const norm = normalizeSpokenNotation(notation); // 如 "馬8進7" -> "马八进七"
  const clips: string[] = [];
  for (const ch of norm) {
    if (CHAR_TO_CLIP[ch]) clips.push(CHAR_TO_CLIP[ch]);
  }
  if (opts.isMate) clips.push('juesha');
  else if (opts.isCheck) clips.push('jiangjun');
  else if (opts.isCapture) clips.push('chi');
  return clips;
}
```
> **极速连播技巧**：或者直接用离线脚本把全部合法 4 字着法预合成为精灵音频（Audio Sprite），但在小程序中，用两个 `InnerAudioContext` 交替预加载并以 `260ms` 步进衔接播放 4 个单字音频，听感已经非常连贯自然，且包体积最小。

---

## 六、象棋引擎分层架构（本地轻量 Worker + 云端多引擎）

为了与桌面端「象棋X」形成核心联动，同时兼顾微信小程序无网/弱网可用性，引擎采用**双轨驱动**：

1. **L1 本地轻量引擎（离线秒回 · 零成本）**
   - 直接复用原型 `src/workers/xiangqiEngine.worker.ts` 中的 TypeScript 搜索内核（已搭载 2-Bucket Zobrist 置换表、Mate-Ply 杀棋步数归一化、Aspiration Window、残局 Tapered Eval、开局库）。
   - 在小程序中通过 `Taro.createWorker('workers/xiangqiEngine.js')` 运行在独立 Worker 线程，负责：
     - 人机对弈（入门～省市冠级 AI 落子）
     - 错题本 5 回合实战发球机陪练
     - 残局定式大师防守陪练
     - 走子即时好棋/失误/漏着定性评估
2. **L2 云端多引擎集群（高阶拆棋复盘 · 桌面端同源能力）**
   - 当用户在「多分支拆棋」或「全盘深度复盘」开启 **多引擎对比分析（如 Pikafish NNUE + 旋风/象棋X云引擎）** 时，通过后端 `/api/v1/engine/cloud-analyze` 接口请求云端算力，返回多路 PV 候选着法、精确胜率与杀棋倒计时。

---

## 七、V2 演进至 iOS / Android / HarmonyOS NEXT 路径

- **HarmonyOS NEXT（纯血鸿蒙）**：Taro 4 官方提供 `@tarojs/plugin-platform-harmony-hybrid` 与 ArkTS 原生编译支持。由于核心逻辑全部在 `@xiangqix/core`，棋盘为标准 Canvas 2D，无需重写业务即可构建 HAP 包上架华为应用市场。
- **iOS & Android 原生 App**：
  - 方案 1：使用 Taro 4 React Native 端或 Capacitor 封装构建。
  - 方案 2（推荐给高阶棋迷版）：App 端通过原生 C++ 插件（iOS ObjC++ / Android JNI / 鸿蒙 NAPI）内置本地 **Pikafish NNUE 引擎**，通过 `PlatformAdapter` 无缝替换 L1 Worker 引擎，实现手机端离线特级大师棋力。
