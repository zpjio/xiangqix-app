# 05. 后端 API 接口契约与生产环境演进规范

本文档包含当前原型服务端（`server.ts`）已实现的完整 `/api/v1/*` 接口契约，以及微信小程序上线生产环境所需的 **微信登录 (`wx.login`)**、**云端多引擎分析**与**数据库表结构演进方案**。

---

## 一、现有已实现 API 接口契约（与原型 `server.ts` 100% 同步）

### 1. 服务健康与能力探测
- **Endpoint**：`GET /api/v1/health`
- **Response (`200 OK`)**：
  ```json
  {
    "ok": true,
    "service": "xiangqix-api",
    "visionReady": true,
    "timestamp": 1732000000000
  }
  ```

### 2. 发送手机验证码
- **Endpoint**：`POST /api/v1/auth/send-otp`
- **Request Body**：
  ```json
  { "phone": "13800138000" }
  ```
- **Response (`200 OK`)**：
  ```json
  {
    "ok": true,
    "cooldownSec": 60,
    "message": "验证码已发送"
  }
  ```

### 3. 登录 / 会话令牌签发（支持手机、邮箱、桌面端扫码及微信扩展）
- **Endpoint**：`POST /api/v1/auth/session`（别名：`POST /api/v1/auth/sso-exchange`）
- **Request Body**：
  ```json
  {
    "authMethod": "phone",
    "credential": "13800138000",
    "uidHint": "u_a1b2c3d4e5",
    "nickname": "岭南棋友",
    "clientDevice": {
      "id": "dev_weapp_01",
      "name": "微信小程序 · iPhone 16",
      "platform": "mobile",
      "appLabel": "象棋X复盘助手 v1.0",
      "lastActiveAt": 1732000000000,
      "locationHint": "微信小程序"
    }
  }
  ```
- **Response (`200 OK`)**：
  ```json
  {
    "uid": "u_a1b2c3d4e5",
    "nickname": "岭南棋友",
    "sealChar": "岭",
    "identifierMask": "138****8000",
    "accessToken": "xqx_jwt_u_a1b2c3d4e5_...",
    "linkedDevices": [ ... ],
    "remoteProgress": { ... }
  }
  ```

### 4. 多端云存档深度合并同步（需 Bearer Token 鉴权）
- **Endpoint**：`POST /api/v1/account/sync`（别名：`PUT /api/v1/sync/study-state`）
- **Headers**：`Authorization: Bearer <accessToken>`
- **Request Body**：
  ```json
  {
    "uid": "u_a1b2c3d4e5",
    "progress": { ... },
    "prefs": { ... },
    "device": {
      "id": "dev_weapp_01",
      "name": "微信小程序",
      "platform": "mobile",
      "appLabel": "象棋X复盘助手",
      "lastActiveAt": 1732000000000,
      "locationHint": "微信小程序"
    }
  }
  ```
- **服务端无损合并规则（`mergeProgressBackup`）**：
  - **绝不粗暴整包覆盖**！服务端直接调用共享核心层 `src/utils/storage.ts` 中的 `mergeProgressBackup(serverProgress, clientProgress)`：
    - `solvedPuzzles` / `endgameClears`：取双端**最少破局步数（`Math.min`）**。
    - `openingDrills` / `repertoireMastery`：取双端**最高准确率（`Math.max`）**与已通关分支并集（`Set Union`）。
    - `savedGames`：按 `id` 去重合并；同一棋谱若一端包含更完整的分支 `pgnText`，保留更完整的版本。
    - `mistakeBook`：按 `id` 合并，保留更高的复习箱等级（`reviewBox`）。
    - `pointsWallet`：按流水 `idempotencyKey` 幂等合并账本，重算真实余额，杜绝多端重复领奖或丢分。
    - `habitState`：合并章节印章 `collectedSeals` 并集、各节点最高星级及连续打卡天数。
- **Response (`200 OK`)**：
  ```json
  {
    "status": "synced",
    "serverRevision": 12,
    "syncedAt": 1732000005000,
    "mergedProgress": { ... },
    "linkedDevices": [ ... ]
  }
  ```

### 5. 单局残局破关步数擂台榜
- **拉取榜单**：`GET /api/v1/arena/leaderboard?puzzleKey=daily:2026-11-19&parSteps=3`
- **提交成绩**：`POST /api/v1/arena/leaderboard`
  ```json
  {
    "puzzleKey": "daily:2026-11-19",
    "nickname": "岭南棋友",
    "sealChar": "岭",
    "steps": 3,
    "elo": 1520,
    "parSteps": 3
  }
  ```
- **Response (`200 OK`)**：
  ```json
  {
    "ok": true,
    "puzzleKey": "daily:2026-11-19",
    "userRank": 1,
    "entries": [
      { "id": "...", "nickname": "岭南棋友", "sealChar": "岭", "steps": 3, "elo": 1520, "submittedAt": 1732000000000 }
    ]
  }
  ```

### 6. 拍照/截图智能识谱转 FEN
- **Endpoint**：`POST /api/v1/vision/board-to-fen`
- **Request Body**：
  ```json
  {
    "imageDataUrl": "data:image/jpeg;base64,/9j/4AAQSkZJRg..."
  }
  ```
- **服务端强校验保障（`normalizeAndValidateXiangqiFen`）**：
  - 自动校验返回盘面是否严格为 **10 行 × 9 列**，且**红帅（`K`）与黑将（`k`）各仅 1 枚**。
  - 若原图是黑下红上的翻转视角（`wasFlipped: true`），自动翻转还原为标准「黑上红下」FEN。
- **Response (`200 OK`)**：
  ```json
  {
    "ok": true,
    "fen": "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1",
    "activeTurn": "red",
    "wasFlipped": false,
    "title": "中局车马冷着",
    "summary": "红车马炮双兵 对 黑车双炮单缺象"
  }
  ```

---

## 二、生产环境必须新增的 2 个接口（微信小程序与桌面端打通）

### 1. 微信小程序静默登录与桌面端 UnionID 绑定
- **Endpoint**：`POST /api/v1/auth/weapp-login`
- **流程说明**：
  1. 小程序启动时调用 `const { code } = await Taro.login()`。
  2. 发送 `code` 到服务端 `/api/v1/auth/weapp-login`。
  3. 服务端调用微信官方 `jscode2session` 接口换取 `openid` 与 `unionid`（**注意**：将小程序与桌面端「象棋X」绑定到同一个**微信开放平台账号**下，两端微信登录即可共享同一个 `unionid`，天然实现桌面端与小程序账号无缝互通！）。
  4. 服务端签发标准 JWT `accessToken` 并返回 `mergedProgress`。

### 2. 云端多引擎深度分析接口（与桌面端「象棋X」共享算力）
- **Endpoint**：`POST /api/v1/engine/cloud-analyze`
- **用途**：当用户在小程序端点击「云端大师深度拆解 / 多引擎对比」时调用。
- **Request Body**：
  ```json
  {
    "fen": "r1bakab1r/9/1cn2c1n1/p1p1p1p1p/9/2P6/P3P1P1P/1CN1C2N1/9/R1BAKAB1R w - - 0 5",
    "engines": ["pikafish-nnue", "cyclone-cloud"],
    "movetimeMs": 1500,
    "multiPv": 3
  }
  ```
- **Response (`200 OK`)**：
  ```json
  {
    "ok": true,
    "results": [
      {
        "engineId": "pikafish-nnue",
        "engineName": "皮卡鱼 NNUE (32核云算力)",
        "depth": 26,
        "nodes": 8420000,
        "scoreCp": 68,
        "winRateRed": 56.4,
        "mateIn": null,
        "pvs": [
          {
            "rank": 1,
            "scoreCp": 68,
            "winRateRed": 56.4,
            "movesIccs": ["h2e2", "h9g7", "h0g2"],
            "movesNotation": ["炮二平五", "马8进7", "马二进三"]
          }
        ]
      }
    ]
  }
  ```

---

## 三、生产环境数据库建表建议（PostgreSQL）

原型中为了开箱即用采用了原子 JSON 文件存储（`.data/xiangqix-db.json`）。生产环境建议迁移至 **PostgreSQL**（利用 `JSONB` 存储高频演进的 `progress` 档案，兼顾关系查询与 `mergeProgressBackup` 深度合并灵活性）：

```sql
-- 1. 棋友账号主表（支持微信 UnionID、手机号与桌面端互通）
CREATE TABLE users (
  uid VARCHAR(32) PRIMARY KEY,
  wx_openid VARCHAR(64) UNIQUE,
  wx_unionid VARCHAR(64) UNIQUE,
  phone_hash VARCHAR(64) UNIQUE,
  identifier_mask VARCHAR(32) NOT NULL,
  nickname VARCHAR(32) NOT NULL,
  seal_char VARCHAR(4) NOT NULL DEFAULT '棋',
  elo INTEGER NOT NULL DEFAULT 1200,
  revision INTEGER NOT NULL DEFAULT 1,
  progress_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  prefs_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  linked_devices JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. 每日一局与古谱残局步数擂台榜
CREATE TABLE arena_scores (
  id BIGSERIAL PRIMARY KEY,
  puzzle_key VARCHAR(64) NOT NULL,
  uid VARCHAR(32) NOT NULL,
  nickname VARCHAR(32) NOT NULL,
  seal_char VARCHAR(4) NOT NULL,
  steps SMALLINT NOT NULL,
  elo INTEGER NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (puzzle_key, uid)
);

CREATE INDEX idx_arena_puzzle_rank ON arena_scores (puzzle_key, steps ASC, elo DESC);
```
