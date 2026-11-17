# 象棋X (XiangqiX) · 后端数据库、云同步与桌面端对接全量工程手册

> **适用版本**：Public Beta v2.4（公测上线标准）
> **前端对接服务层**：`/src/services/backendApi.ts`
> **环境变量配置文件**：`/.env.example`（`VITE_API_BASE_URL` / `VITE_CLOUD_ENGINE_URL` / `VITE_DESKTOP_DEEP_LINK_SCHEME`）

---

## 1. 整体技术架构与双模运行机制

象棋X 采用 **Local-First（本地优先）+ 乐观锁增量云同步（Optimistic-Locking Cloud Sync）** 架构：
1. **公测单机沙盒模式（未配置 `VITE_API_BASE_URL` 或用户离线）**：
   - 前端所有对弈、本地 Web Worker 引擎算杀、多分支背谱、错题本间隔复习（Leitner Box）、荣誉工坊器物解锁均在浏览器 `localStorage` 中闭环运行，零延迟、零白屏。
2. **云端生产模式（配置 `VITE_API_BASE_URL="https://api.xiangqix.com"`）**：
   - 前端 `/src/services/backendApi.ts` 自动切换为线上模式，通过 JWT Bearer Token 与后端 PostgreSQL / Redis 集群及 Windows/macOS 桌面端实时同步。

---

## 2. 关系型数据库表结构设计（PostgreSQL 15+ 标准 DDL）

```sql
-- ==========================================
-- 2.1 用户主表与段位/棋风/器物档案 (users)
-- ==========================================
CREATE TABLE users (
    uid VARCHAR(32) PRIMARY KEY,                    -- 如 'xqx_9f8a7b6c'
    phone_hash VARCHAR(64) UNIQUE,                  -- 手机号 SHA-256 摘要（用于唯一下标检索）
    phone_mask VARCHAR(20),                         -- 脱敏展示，如 '138****8888'
    email VARCHAR(128) UNIQUE,                      -- 电子邮箱
    password_bcrypt VARCHAR(128),                   -- 密码哈希（邮箱密码登录用）
    wechat_unionid VARCHAR(64) UNIQUE,              -- 微信开放平台 UnionID（Web/移动端/桌面端互通）
    nickname VARCHAR(32) NOT NULL DEFAULT '书房棋友',
    seal_char VARCHAR(4) NOT NULL DEFAULT '棋',      -- 朱砂方印篆字（1~2字）

    -- 排位与棋风画像
    elo INT NOT NULL DEFAULT 1200,
    peak_elo INT NOT NULL DEFAULT 1200,
    ranked_games INT NOT NULL DEFAULT 0,
    wins INT NOT NULL DEFAULT 0,
    draws INT NOT NULL DEFAULT 0,
    losses INT NOT NULL DEFAULT 0,
    style_profile JSONB NOT NULL DEFAULT '{}'::jsonb, -- ChessStyleProfile 四维向量与 MBTI 代码

    -- 荣誉工坊积分与外观偏好
    points_balance INT NOT NULL DEFAULT 120,
    points_total_earned INT NOT NULL DEFAULT 120,
    unlocked_cosmetics JSONB NOT NULL DEFAULT '["xuanpaper","boxwood-ebony"]'::jsonb,
    cloud_prefs JSONB NOT NULL DEFAULT '{}'::jsonb,   -- 跨端同步的棋具材质、难度、雷达开关

    -- 乐观锁版本号（每次 /api/v1/account/sync 成功后 +1）
    sync_revision BIGINT NOT NULL DEFAULT 1,
    last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_users_elo ON users (elo DESC);

-- ==========================================
-- 2.2 多端登录设备会话表 (user_devices)
-- ==========================================
CREATE TABLE user_devices (
    id VARCHAR(64) PRIMARY KEY,
    uid VARCHAR(32) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    device_name VARCHAR(64) NOT NULL,               -- 如 'MacBook Studio 桌面端' / 'iPhone 端'
    platform VARCHAR(24) NOT NULL,                  -- 'web' | 'mobile' | 'desktop-win' | 'desktop-mac'
    app_label VARCHAR(48) NOT NULL,                 -- 'Web 网页版' | 'PWA 桌面应用' | '桌面书房端'
    refresh_token_hash VARCHAR(64),
    location_hint VARCHAR(64),
    last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_user_devices_uid ON user_devices (uid, last_active_at DESC);

-- ==========================================
-- 2.3 实战错题本与间隔记忆盒表 (user_mistakes)
-- ==========================================
CREATE TABLE user_mistakes (
    uid VARCHAR(32) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    mistake_id VARCHAR(64) NOT NULL,                -- 客户端生成的幂等 ID
    title VARCHAR(128) NOT NULL,
    fen VARCHAR(128) NOT NULL,
    ply INT NOT NULL DEFAULT 1,
    camp VARCHAR(8) NOT NULL,                       -- 'red' | 'black'
    bad_move_iccs VARCHAR(8) NOT NULL,
    bad_move_notation VARCHAR(16) NOT NULL,
    best_move_iccs VARCHAR(8) NOT NULL,
    best_move_notation VARCHAR(16) NOT NULL,
    loss_cp INT NOT NULL DEFAULT 200,
    coach_comment TEXT,
    solved BOOLEAN NOT NULL DEFAULT FALSE,
    review_box SMALLINT NOT NULL DEFAULT 0,         -- Leitner 盒子等级: 0(待巩固), 1(1日), 2(3日), 3(7日已熟练)
    last_reviewed_at TIMESTAMPTZ,
    next_review_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (uid, mistake_id)
);

CREATE INDEX idx_user_mistakes_due ON user_mistakes (uid, next_review_at ASC) WHERE solved = FALSE OR review_box < 3;

-- ==========================================
-- 2.4 多分支开局背谱树与掌握度表 (user_repertoires & user_repertoire_mastery)
-- ==========================================
CREATE TABLE user_custom_repertoires (
    uid VARCHAR(32) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    repertoire_id VARCHAR(64) NOT NULL,
    title VARCHAR(128) NOT NULL,
    subtitle VARCHAR(256),
    category VARCHAR(32) NOT NULL DEFAULT '自建谱库',
    recommended_camp VARCHAR(8) NOT NULL DEFAULT 'red',
    difficulty VARCHAR(16) NOT NULL DEFAULT '进阶',
    pgn_text TEXT NOT NULL,                         -- 含 (变着) 与 {批注} 的完整树状 PGN
    tags JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (uid, repertoire_id)
);

CREATE TABLE user_repertoire_mastery (
    uid VARCHAR(32) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    repertoire_id VARCHAR(64) NOT NULL,             -- 内置或自建谱 ID
    cleared_branch_keys JSONB NOT NULL DEFAULT '[]'::jsonb,
    branch_Stats JSONB NOT NULL DEFAULT '{}'::jsonb, -- 各分支准确率与错误热力节点
    best_accuracy INT NOT NULL DEFAULT 0,
    last_drilled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (uid, repertoire_id)
);

-- ==========================================
-- 2.5 珍藏棋谱与实战历史表 (user_saved_games)
-- ==========================================
CREATE TABLE user_saved_games (
    uid VARCHAR(32) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    game_id VARCHAR(64) NOT NULL,
    title VARCHAR(128) NOT NULL,
    source VARCHAR(16) NOT NULL DEFAULT 'play',     -- 'play' | 'study' | 'studio' | 'import'
    base_fen VARCHAR(128) NOT NULL,
    moves_iccs JSONB NOT NULL DEFAULT '[]'::jsonb,
    red_name VARCHAR(64) NOT NULL DEFAULT '红方',
    black_name VARCHAR(64) NOT NULL DEFAULT '黑方',
    pgn_text TEXT,
    opening_deviation JSONB,                        -- 记录本局首次脱谱手数与对应开局谱 ID
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (uid, game_id)
);

-- ==========================================
-- 2.6 荣誉积分幂等流水账本表 (points_ledger)
-- ==========================================
CREATE TABLE points_ledger (
    tx_id VARCHAR(64) PRIMARY KEY,
    uid VARCHAR(32) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    idempotency_key VARCHAR(128) NOT NULL,          -- 如 'checkin:2026-11-17' 或 'puzzle_first:p-01'
    tx_type VARCHAR(16) NOT NULL,                   -- 'earn' | 'spend'
    action VARCHAR(32) NOT NULL,
    title VARCHAR(128) NOT NULL,
    amount INT NOT NULL,
    balance_after INT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (uid, idempotency_key)
);

-- ==========================================
-- 2.7 闯关题单短链与社区分享表 (shared_puzzle_packs)
-- ==========================================
CREATE TABLE shared_puzzle_packs (
    pack_id VARCHAR(64) PRIMARY KEY,
    creator_uid VARCHAR(32) REFERENCES users(uid) ON DELETE SET NULL,
    title VARCHAR(128) NOT NULL,
    coach_name VARCHAR(64) NOT NULL,
    class_label VARCHAR(64),
    items_json JSONB NOT NULL,                      -- ClubAssignmentQuestion[]
    xqa_token TEXT NOT NULL,                        -- XQA1_ 离线编码串
    challenge_count INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

## 3. Redis 缓存与高并发键值设计

| Key 命名模板 | 类型 | TTL | 用途说明 |
| :--- | :--- | :--- | :--- |
| `xqx:otp:{phone}` | String | `300s` | 手机短信验证码与核验错误次数计数（防爆破，最多 5 次） |
| `xqx:otp:lock:{phone}` | String | `60s` | 60 秒短信重发冷却锁 |
| `xqx:desktop:qr:{qrToken}` | Hash | `180s` | 桌面客户端扫码配对会话状态（`pending` → `scanned` → `confirmed` + `exchangeCode`） |
| `xqx:daily:solve:{YYYY-MM-DD}` | ZSet | `48h` | 每日一局全服破关步数/耗时排行榜（用于实时计算「超越今日 X% 棋友」百分位） |
| `xqx:ratelimit:engine:{uid_or_ip}` | String | `60s` | 云端高深度引擎算杀接口限流（如每分钟最多 20 次请求） |

---

## 4. 核心 RESTful 接口规范（与 `/src/services/backendApi.ts` 一一对应）

### 4.1 发送手机验证码 `POST /api/v1/auth/send-otp`
- **Request**:
  ```json
  { "phone": "13800138888" }
  ```
- **Response (`200 OK`)**:
  ```json
  { "cooldownSec": 60, "message": "验证码已发送" }
  ```

### 4.2 统一 SSO 登录与桌面扫码交换 `POST /api/v1/auth/sso-exchange`
- **Request**:
  ```json
  {
    "authMethod": "phone | email | desktop-qr",
    "credential": "13800138888",
    "otpCode": "8888",
    "nickname": "松风棋士",
    "clientDevice": {
      "id": "device-current-web",
      "name": "Mac 浏览器端",
      "platform": "web",
      "appLabel": "Web 网页版",
      "lastActiveAt": 1763371000000,
      "isCurrent": true
    }
  }
  ```
- **Response (`200 OK`)**:
  ```json
  {
    "uid": "xqx_9f8a7b6c",
    "nickname": "松风棋士",
    "sealChar": "松",
    "identifierMask": "138****8888",
    "accessToken": "eyJhbGciOiJIUzI1NiIs...",
    "linkedDevices": []
  }
  ```

### 4.3 跨端增量档案同步 `POST /api/v1/account/sync`
- **Headers**: `Authorization: Bearer <accessToken>`
- **冲突检测与幂等合并逻辑（Server-Side Merge Rules）**：
  1. 若客户端上传的 `clientRevision < users.sync_revision` 且双端段位分差异 $\ge 30$ ELO 或珍藏棋谱存在未合并分支，可返回 `status: "conflict"` 及 `conflict` 摘要供用户在「个人中心 · 统一账号与备份」中选择「智能合并双端进度」或「以桌面端云档案为准」。
  2. 在常规智能合并（`merge`）下：
     - `solvedPuzzles` 取最小 `bestMoves`；
     - `repertoireMastery` 对 `clearedBranchKeys` 取集合并集（Set Union），`bestAccuracy` 取最大值；
     - `mistakeBook` 按 `id` 合并，同一 `id` 取 `lastReviewedAt` 较新的记录；
     - `pointsWallet.ledger` 按 `idempotencyKey` 去重入库，防止多端重复签到或重复领取首破积分。

### 4.4 云端高深度引擎协同接口（可选挂载）`POST /api/v1/engine/cloud-eval`
- **背景**：前端默认内置离线 Web Worker 象棋引擎（毫秒级响应，支持 1~6 段位 AI 及即时战术雷达）。当桌面版或专业棋手在「研社 / 复盘」中请求 $\ge 18$ 层大师级 NNUE 深度拆解时，可通过环境变量 `VITE_CLOUD_ENGINE_URL` 挂载后端 Pikafish（皮卡鱼）集群：
- **Request**:
  ```json
  {
    "fen": "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1",
    "maxDepth": 20,
    "multiPv": 3,
    "timeLimitMs": 1500
  }
  ```
- **Response**:
  ```json
  {
    "scoreCp": 35,
    "bestMoveIccs": "h2e2",
    "bestMoveNotation": "炮二平五",
    "pvs": [
      { "multipv": 1, "scoreCp": 35, "movesIccs": ["h2e2", "h9g7", "h0g2"] }
    ]
  }
  ```

---

## 5. 桌面客户端（Electron / Tauri）协议唤醒与配对流程

1. **桌面端扫码登录 Web / 移动端**：
   - 桌面端调用 `POST /api/v1/auth/desktop-qr/create` 获取 `qrToken`，渲染配对二维码；
   - 已登录的移动端或 Web 端扫描后调用确认接口，桌面端轮询拿到 `accessToken` 后立即执行一次 `POST /api/v1/account/sync` 拉取全量书房档案。
2. **Web 端一键唤醒桌面客户端深度拆谱**：
   - 前端支持通过自定义 URI 协议 `xiangqix-desktop://open?fen=<url_encoded_fen>&pgn=<base64_pgn>` 直接唤醒本机已安装的象棋X 桌面版客户端。

---

## 6. 微信小程序 (`<web-view>`) 与原生 App (iOS / Android) 容器接入契约

前端已内置跨端容器桥接与性能自适应层（`src/utils/platformBridge.ts` + `src/components/ui/PosterPreviewModal.tsx`），小程序与客户端工程师按以下规范即可实现零缝隙嵌套：

### 6.1 微信小程序胶囊避让与状态栏安全区传参
- 当小程序使用自定义顶栏（`navigationStyle: "custom"`）嵌套 WebView 时，在 `<web-view>` 的 `src` 中附带胶囊与状态栏参数：
  ```text
  https://your-domain.com/?mp=1&customNav=1&capsuleRight=94&statusBarTop=44
  ```
- 前端 `applyPlatformShellAttributes()` 会自动解析并注入 CSS 变量 `--xq-capsule-right-inset: 94px` 与 `--xq-status-bar-top: 44px`，顶栏右侧的「主题 / 设置 / 个人中心」按钮组将自动左移避开微信右上角胶囊按钮。

### 6.2 微信小程序转发卡片同步 (`wx.miniProgram.postMessage`)
- 前端在切换功能模块或载入残局挑战时，会自动调用 `wx.miniProgram.postMessage({ data: { type: 'XIANGQIX_SHARE_SNAPSHOT', title, url, mode } })`。
- 小程序端只需在 `<web-view bindmessage="onWebviewMessage">` 中缓存最新消息，并在 `onShareAppMessage` 中返回对应 `title` 与 `path` 即可实现微信好友卡片一键直达残局。

### 6.3 微信与 App 内高清海报长按保存与相册桥接
- 针对微信内置浏览器、小程序与 App WebView 普遍拦截 `<a download="blob:...">` 的限制，前端在生成「对局战报 / 三步杀招长图 / 每日一局 / 棋风名片」时会自动转换为 `data:image/png;base64,...` 并弹出 **`PosterPreviewModal` 高清预览层**：
  1. **微信 / 小程序内**：用户直接 **长按预览图** 即可调起微信原生「发送给朋友 / 保存图片」菜单；
  2. **原生 App 内**：若宿主注入了 `window.XiangqiNativeBridge.saveImageBase64({ base64, filename, title })`，点击「存入手机相册」将直接通过 Native Bridge 写入系统相册。

### 6.4 音效解锁 (`WeixinJSBridgeReady`) 与跨端触觉振动 (`wx.vibrateShort` / Native Bridge)
- **音效**：`src/utils/soundEffects.ts` 已自动监听微信 `WeixinJSBridgeReady` 事件唤醒 `AudioContext`，确保 iOS / Android 微信内落子第一手即有清脆紫檀木击声。
- **振动**：落子、吃子、将军与绝杀优先调用 `window.XiangqiNativeBridge.vibrate(style)`、`window.ReactNativeWebView.postMessage` 或微信 `wx.vibrateShort({ type })`，再平滑回退至标准 `navigator.vibrate`。

