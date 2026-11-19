# 象棋X（移动端）— Taro 4 跨端开发交接文档包

> **版本定位**：V1 首发**微信小程序**（建议名称：`象棋X复盘助手` / `象棋X练棋助手` / `象棋X拆棋复盘`），V2 渐进扩展至 **iOS / Android / HarmonyOS NEXT（纯血鸿蒙）**。  
> **技术底座**：**Taro 4 (React 18 + TypeScript) + 独立纯 TS 业务内核 (`@xiangqix/core`) + 原生 Canvas 2D 双层棋盘**。

---

## 一、交接文档目录索引

| 序号 | 文档路径 | 核心内容 | 目标读者 |
| :---: | :--- | :--- | :--- |
| **00** | [`/docs/handoff/README.md`](./README.md) | 交接总览、现有代码复用地图、里程碑排期与验收清单 | 技术负责人 / 全体开发 |
| **01** | [`/docs/handoff/01-TARO4-ARCHITECTURE.md`](./01-TARO4-ARCHITECTURE.md) | Taro 4 工程结构、主包 2MB 分包设计、`PlatformAdapter` 桥接层、Canvas 2D 双层棋盘、单字语音拼接与引擎分层 | 前端架构师 / 跨端主程 |
| **02** | [`/docs/handoff/02-UX-FLOWS-AND-STATE.md`](./02-UX-FLOWS-AND-STATE.md) | 四大主 Tab + 个人中心交互状态机、走子防误触/防白送拦截、无损分支棋谱树、错题发球机与积分器物解锁规则 | 客户端开发 / 产品 / 测试 |
| **03** | [`/docs/handoff/03-WECHAT-GAP-AND-SOLUTIONS.md`](./03-WECHAT-GAP-AND-SOLUTIONS.md) | Web 原型与微信小程序 API 逐项差异对照表（存储、音效、唱谱、Worker、海报导出、分享、合规审核） | 微信小程序开发工程师 |
| **04** | [`/docs/handoff/04-DESIGN-TOKENS.md`](./04-DESIGN-TOKENS.md) | 东方器物美学视觉规范、三套主题 + 三种盘面 + 三种棋子工艺色值表、小程序胶囊安全区计算与动效参数 | UI 开发 / 视觉 / Canvas 渲染 |
| **04-JSON** | [`/docs/handoff/design-tokens.json`](./design-tokens.json) | 可直接 `import` 到 Taro React 组件与 Canvas 2D 渲染器中的结构化主题与器物色彩 JSON | 客户端开发 |
| **05** | [`/docs/handoff/05-BACKEND-API-CONTRACT.md`](./05-BACKEND-API-CONTRACT.md) | 现有 `/api/v1/*` 接口契约、云端存档无损深度合并规则、`wx.login` 生产鉴权改造与云端多引擎扩展规范 | 后端开发 / 全栈工程师 |
| **06-TEST** | [`/docs/handoff/verify-core-handoff.ts`](./verify-core-handoff.ts) | 零 DOM 依赖核心层跨端回归验收脚本（`npx tsx docs/handoff/verify-core-handoff.ts` 一键验证 6 大核心套件） | 客户端 / 测试工程师 |

---

## 二、现有原型仓库代码「复用地图」

本原型并非静态 UI 稿，其底层象棋规则、多分支 PGN 解析、战术雷达、题库与状态合并均为 **零 DOM 依赖的纯 TypeScript 代码**。迁移至 Taro 4 时请按以下三类划分处理：

### 1. 100% 零修改直接复制到 `@xiangqix/core` 的模块

| 现有路径 | 职责说明 | 跨端兼容性 |
| :--- | :--- | :--- |
| `src/types/xiangqi.ts` | 全量领域模型、状态机类型、接口契约（570+ 行） | 100% 纯 TS，直接复用 |
| `src/utils/xiangqiRules.ts` | 标准象棋走法生成、将军/绝杀/困毙/长将/长捉判定、FEN 编解码、中国纵线记谱 (`炮二平五`) | 100% 纯 TS，直接复用 |
| `src/utils/branchPgn.ts` | 支持递归括号变着 `( ... )` 与 `{ 批注 }` 的多分支 PGN 解析器与无损序列化器 | 100% 纯 TS，直接复用 |
| `src/utils/tacticalRadar.ts` | 盘面攻防雷达（白吃/兑子/捉子/险地提示）、蹩马腿/塞象眼/将帅照面阻挡原因诊断 | 100% 纯 TS，直接复用 |
| `src/utils/tacticalMotifs.ts` | 战术母题特征提取与教练双语态（辛辣老法师 / 古谱温润）实时评注生成 | 100% 纯 TS，直接复用 |
| `src/utils/highlights.ts` | 复盘高光时刻检测（胜负手逆转、弃子攻杀、连将、三步绝杀帧提取） | 100% 纯 TS，直接复用 |
| `src/utils/pointsLedger.ts` | 积分钱包账本、每日签到周期、里程碑幂等发放与流水合并 | 100% 纯 TS，直接复用 |
| `src/utils/craftWorkshop.ts` | 棋盘材质与棋子工艺解锁条件校验（积分或段位荣誉双通道解锁） | 100% 纯 TS，直接复用 |
| `src/data/*.ts`（共 12 个文件） | 每日一局、古谱残局、基本杀法百科、实用残局定式、盲棋特训、专业开局谱树、段位 ELO、修业路径与棋风 MBTI | 100% 纯 TS，直接复用（大体积题库建议在小程序端放分包或 CDN 按需拉取） |
| `src/workers/xiangqiEngine.worker.ts`（核心算法） | 2-Bucket Zobrist 置换表、Mate-Ply 杀棋步数归一化、Aspiration Window、残局 Tapered Eval、Root PVS 搜索 | 剥离末尾 `self.onmessage` 外壳共 15 行后，算法函数 100% 纯 TS，可同时跑在小程序 Worker 或主线程时间切片中 |

### 2. 仅需替换底层 Adapter（保留全部业务逻辑）的模块

| 现有路径 | 当前浏览器依赖 | Taro 4 改造动作 |
| :--- | :--- | :--- |
| `src/utils/storage.ts` | `localStorage.getItem / setItem`（仅 4 处调用） | `normalizeProgressObject` 与 `mergeProgressBackup`（无损深度合并）100% 保留；读写改调 `Taro.getStorageSync / setStorageSync` |
| `src/utils/liveMatchDraft.ts` | `localStorage` | 断点续盘序列化逻辑 100% 保留；读写改调 `Taro.getStorageSync` |
| `src/utils/accountSession.ts` | `localStorage` + `navigator.userAgent` | 会话结构保留；设备信息改用 `Taro.getSystemInfoSync()`，登录对接 `Taro.login()` |
| `src/utils/shareProtocol.ts` | `window.location` + `btoa/atob` | 短码编解码逻辑保留；小程序端改用 Page `options` 参数与 `onShareAppMessage` |
| `src/services/backendApi.ts` | `fetch` + `localStorage` | 接口入参出参 100% 保留；底层请求改用 `Taro.request` |

### 3. 需要针对小程序原生能力重写的视图与媒体模块

| 现有路径 | 改造原因与方案 |
| :--- | :--- |
| `src/utils/soundEffects.ts` | 微信小程序无 `window.speechSynthesis`。木石落子音效与中文唱谱统一改为 **`Taro.createInnerAudioContext()` + 本地预录单字音频包拼接**（详见 `01-TARO4-ARCHITECTURE.md` 第五节） |
| `src/components/XiangqiBoard.tsx` | 原型使用 DOM + SVG 叠层；小程序端为确保低端安卓 60fps 拖拽与水墨特效，建议改用 **原生 Canvas 2D 双层画布组件**（底层静态棋盘 + 顶层动态棋子/箭头/特效） |
| `src/utils/shareCardCanvas.ts` & `gifExport.ts` | 改为小程序离屏 Canvas 2D (`Taro.createOffscreenCanvas` 或页面隐藏 `<Canvas type="2d">`) + `Taro.canvasToTempFilePath` + `Taro.saveImageToPhotosAlbum` |
| `src/components/*Workspace.tsx` | 保持现有 React Hooks 状态逻辑不变，将 HTML 标签（`div/span/button/input`）平滑替换为 Taro 跨端组件（`View/Text/Button/Input`）或开启 `@tarojs/plugin-html` |

---

## 三、建议研发里程碑（V1 微信小程序 → V2 全端）

### Phase 1：内核抽离与 Taro 4 脚手架搭建（第 1 周）
- 初始化 Taro 4 + React 18 + TypeScript + Tailwind (`weapp-tailwindcss`) 工程。
- 将上述「100% 纯 TS 模块」抽离至 `packages/core`，跑通规则、多分支 PGN 与引擎回归测试。
- 实现 `TaroPlatformAdapter`（存储、网络、震动、音频池、胶囊安全区计算）。

### Phase 2：双层 Canvas 2D 棋盘与单字音频唱谱（第 2 周）
- 完成 Canvas 2D 棋盘绘制（三种盘面材质 + 三种立体棋子工艺 + 绿点合法落点 + 战术雷达角标 + 远程杀招箭头）。
- 完成点选、拖拽、防误触二次确认金环、大子防白送拦截弹窗、将军震颤与绝杀朱砂印章演出。
- 接入 35 个象棋单字音频拼接唱谱与木石落子声效。

### Phase 3：四大工作台与微信分包组装（第 3～4 周）
- **主包（< 1.5MB）**：底部导航壳层 + 「修业/闯关」首页 + 每日一局 + 新手破冰。
- **分包 A (`packagePlay`)**：人机/双人对弈 + 断点续盘 + 赛后带教复盘 + 胜率曲线。
- **分包 B (`packageOpening`)**：多分支打谱拆解 + 专业开局谱树记忆训练（含背谱与易错卡点）。
- **分包 C (`packageStudio`)**：残局排局工坊 + 拍照识谱转 FEN + PGN/FEN 导入导出 + 个人中心与器物工坊。

### Phase 4：微信生态闭环与提审上线（第 5 周）
- 接入 `wx.login` 静默登录、云端存档无损合并、微信好友分享卡片直达残局、相册保存战报海报。
- 真机压测（iOS / 中低端 Android 内存与帧率）并以「工具 / 教育学习」类目提审发布。
