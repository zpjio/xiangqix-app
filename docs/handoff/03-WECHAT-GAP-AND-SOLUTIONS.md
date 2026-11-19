# 03. Web 原型 → 微信小程序 (Taro 4) 改造差异与替代方案清单

本文档逐项列出当前 Web 原型中使用到的浏览器专属 API，以及在 **Taro 4 微信小程序** 中的标准替代实现与提审避坑指南。

---

## 一、浏览器 API 与 Taro 4 / 微信小程序 API 对照总表

| 功能模块 | 原型所在文件 | 原型使用的 Web API | 微信小程序 (Taro 4) 替代 API | 改造注意事项 |
| :--- | :--- | :--- | :--- | :--- |
| **本地持久化存储** | `src/utils/storage.ts`<br>`src/utils/liveMatchDraft.ts`<br>`src/utils/accountSession.ts` | `window.localStorage.getItem`<br>`window.localStorage.setItem` | `Taro.getStorageSync(key)`<br>`Taro.setStorageSync(key, data)` | 小程序单 key 上限 1MB，总上限 10MB。可直接存 JSON 对象无需手动 `JSON.stringify`（但保持字符串化更利于跨端一致） |
| **木石落子音效** | `src/utils/soundEffects.ts` | `window.AudioContext` 振荡器实时合成 | `Taro.createInnerAudioContext()` + 4 个短音频文件 (`.mp3`) | 预先创建容量为 4 的音频实例池复用，设置 `obeyMuteSwitch = false`（或跟随用户静音键），避免每次落子新建实例导致安卓内存泄漏 |
| **中文着法唱谱** | `src/utils/soundEffects.ts` | `window.speechSynthesis`<br>`SpeechSynthesisUtterance` | `Taro.createInnerAudioContext()` + 35 个预录单字音频顺序拼接 | 微信小程序**无** `speechSynthesis`。采用本地单字音频拼接（详见 `01-TARO4-ARCHITECTURE.md` 第五节），保留最近 2 手有界队列 |
| **触觉震动反馈** | `src/utils/platformBridge.ts` | `navigator.vibrate(...)` | `Taro.vibrateShort({ type: 'light' \| 'medium' \| 'heavy' })` | `platformBridge.ts` 已预留 `wx.vibrateShort` 分支，Taro 端直接调 `Taro.vibrateShort` 即可 |
| **本地象棋引擎线程** | `src/utils/engineClient.ts`<br>`src/workers/xiangqiEngine.worker.ts` | `new Worker(new URL(..., import.meta.url))` | `Taro.createWorker('workers/xiangqiEngine.js')` | 小程序全局最多同时存在 **1 个 Worker**；离开对弈/复盘页或切换后台时可保持单例复用，通过 `worker.onMessage` / `worker.postMessage` 通信 |
| **拍照/选图识谱** | `src/components/StudioWorkspace.tsx` | `<input type="file" accept="image/*" />` + `FileReader.readAsDataURL` | `Taro.chooseMedia({ count: 1, mediaType: ['image'] })` + `Taro.getFileSystemManager().readFileSync(tempFilePath, 'base64')` | 选图后建议先用 `Taro.compressImage({ quality: 80, compressedWidth: 1080 })` 压缩至 400KB 以内再转 Base64 调 `/api/v1/vision/board-to-fen` |
| **PGN/备份文件导入** | `src/components/StudioWorkspace.tsx`<br>`src/components/SettingsModal.tsx` | `<input type="file" accept=".pgn,.fen,.json" />` | `Taro.chooseMessageFile({ count: 1, type: 'file', extension: ['pgn', 'fen', 'txt', 'json'] })` | 支持直接从**微信聊天会话**中选择棋友发来的 `.pgn` / `.json` 文件，并通过 `FileSystemManager.readFileSync(path, 'utf-8')` 读取文本；同时保留剪贴板一键粘贴导入 |
| **海报生成与保存** | `src/utils/shareCardCanvas.ts` | `document.createElement('canvas')` + `canvas.toBlob` + `<a download>` | 页面隐藏 `<Canvas type="2d" />` + `Taro.canvasToTempFilePath` + `Taro.saveImageToPhotosAlbum` | 若用户首次拒绝相册权限（`errMsg` 含 `auth deny`），需弹窗引导调用 `Taro.openSetting()` 开启相册权限 |
| **动图战报导出** | `src/utils/gifExport.ts` | 内存 GIF 编码 + `<a download="...gif">` | 方案 A：生成临时文件后调 `Taro.shareFileMessage` 或 `Taro.saveImageToPhotosAlbum`<br>方案 B（更推荐）：直接生成高清长图战报 + 小程序原生转发卡片 | 微信聊天对原生小程序卡片（`onShareAppMessage`）的点击率远高于 GIF 文件 |
| **好友分享与残局直达** | `src/utils/shareProtocol.ts` | `window.location.search` (`?duel=...`) + `navigator.clipboard.writeText` | Page `useLoad(options)` 读取 `options.duel` + `useShareAppMessage` 返回 `{ title, path: '/pages/index/index?duel=...', imageUrl }` | 点击分享按钮直接使用 `<Button openType="share">`，并用当前棋盘 Canvas 截图作为分享卡片封面图（5:4 比例） |
| **网络请求与在线状态** | `src/services/backendApi.ts`<br>`src/hooks/usePWAInstall.ts` | `window.fetch` + `navigator.onLine` | `Taro.request` + `Taro.getNetworkType` + `Taro.onNetworkStatusChange` | 小程序后台必须将 API 域名配置进 `request 合法域名`（强制 HTTPS） |

---

## 二、具体模块改造代码示例

### 1. 小程序端 `engineClient.ts` Worker 适配

原型中 `src/utils/engineClient.ts` 使用了标准请求 ID 映射（`reqId`）与主线程同步回退（`fallbackTimer`），这一容错机制在小程序端非常实用（防止部分低端机 Worker 初始化失败）：

```typescript
// packages/app/src/adapters/taroEngineWorker.ts
import Taro from '@tarojs/taro';

let wxWorker: Taro.Worker | null = null;

export function getOrCreateWeappEngineWorker(onMessage: (data: any) => void) {
  if (wxWorker) return wxWorker;
  try {
    wxWorker = Taro.createWorker('workers/xiangqiEngine.js');
    wxWorker.onMessage((res) => {
      onMessage(res);
    });
    return wxWorker;
  } catch {
    // 若容器不支持 Worker，自动触发 engineClient 内置的主线程时间切片 fallback
    return null;
  }
}
```

### 2. 小程序端动态盘面分享卡片 (`useShareAppMessage`)

当棋友在残局或复盘页点击分享时，自动将当前盘面绘制为 5:4 微信分享封面图，并携带 `duel` 编码参数：

```typescript
// 在 Taro 页面组件中
import Taro, { useShareAppMessage } from '@tarojs/taro';
import { encodeDuelShareParam } from '@xiangqix/core';

useShareAppMessage(() => {
  const duelCode = encodeDuelShareParam({
    title: currentTitle,
    fen: currentFen,
    targetSteps: expectedSteps,
    challengerName: nickname,
  });
  return {
    title: `【残局挑战】${currentTitle}：你能几步破局？`,
    path: `/pages/index/index?duel=${encodeURIComponent(duelCode)}`,
    imageUrl: currentBoardSnapshotTempPath, // 由棋盘 Canvas 提前导出的 500x400 临时图路径
  };
});
```

### 3. 拍照识谱图片压缩与 Base64 转换

```typescript
import Taro from '@tarojs/taro';

export async function pickAndEncodeBoardImage(): Promise<string | null> {
  const media = await Taro.chooseMedia({
    count: 1,
    mediaType: ['image'],
    sourceType: ['album', 'camera'],
    sizeType: ['compressed'],
  });
  const rawPath = media.tempFiles?.[0]?.tempFilePath;
  if (!rawPath) return null;

  // 二次压缩确保 Base64 请求体 < 1MB，提升弱网识谱速度
  const compressed = await Taro.compressImage({
    src: rawPath,
    quality: 82,
    compressedWidth: 1080,
  }).catch(() => ({ tempFilePath: rawPath }));

  const fs = Taro.getFileSystemManager();
  const base64 = fs.readFileSync(compressed.tempFilePath, 'base64') as string;
  return `data:image/jpeg;base64,${base64}`;
}
```

---

## 三、微信小程序提审与合规必检清单（避开游戏版号雷区）

1. **服务类目选择**：
   - 推荐选择 **「工具 > 信息查询 / 效率」** 或 **「教育 > 在线教育 / 素质教育」**。
   - **切勿选择「游戏」类目**，否则微信会强制要求上传广电总局游戏版号（ISBN）及自审报告。
2. **名称与界面文案红线**：
   - 小程序名称推荐使用 **`象棋X复盘助手`**、**`象棋X练棋助手`** 或 **`象棋X拆棋复盘`**。
   - 提审版本的 UI 文案中，将容易引发审核员误判为网络游戏的词汇做工具化润色：
     - 「人机对战 / 竞技场」 → 保持原型中的 **「人机拆解演练 / 棋力测评 / 步数打榜」**。
     - 「体力红心 / 商城购买」 → 保持原型中的 **「修业精力 / 积分兑换器物皮肤」**（严禁接入真钱购买红心或虚拟币，尤其在 iOS 端会直接触发虚拟支付驳回）。
3. **隐私保护指引配置**：
   - 在微信公众平台后台《用户隐私保护指引》中勾选声明：
     - **相册（仅写入）**：用于保存复盘战报与残局海报。
     - **相册/摄像头（选图）**：用于上传象棋盘面截图进行智能识谱摆局。
     - **剪贴板**：用于读取/复制 FEN 与 PGN 棋谱文本。
4. **自定义顶栏胶囊避让**：
   - 所有页面顶栏右侧必须预留 `capsuleRightInsetPx`（通常 `94px`），严禁将「设置」「个人中心」按钮被微信原生「`···` / `◎`」胶囊按钮遮挡（这是微信小程序审核高频驳回项）。
