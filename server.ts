import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { ALL_BUILTIN_REPERTOIRE_TREES } from './src/data/proRepertoires';
import { mergeProgressBackup, normalizeProgressObject } from './src/utils/storage';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(__dirname, '.data');
const DB_FILE = path.join(DATA_DIR, 'xiangqix-db.json');

interface StoredDevice {
  id: string;
  name: string;
  platform: 'mobile' | 'web' | 'desktop-mac' | 'desktop-win';
  appLabel: string;
  lastActiveAt: number;
  isCurrent?: boolean;
  locationHint: string;
}

interface StoredAccountRecord {
  uid: string;
  authMethod: string;
  credentialHash: string;
  identifierMask: string;
  nickname: string;
  sealChar: string;
  revision: number;
  updatedAt: number;
  linkedDevices: StoredDevice[];
  progress?: Record<string, unknown>;
  prefs?: Record<string, unknown>;
}

interface ArenaLeaderboardItem {
  id: string;
  nickname: string;
  sealChar: string;
  steps: number;
  elo: number;
  submittedAt: number;
}

interface PersistentStore {
  accounts: Record<string, StoredAccountRecord>;
  tokens: Record<string, string>;
  arena: Record<string, ArenaLeaderboardItem[]>;
}

function loadStore(): PersistentStore {
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistentStore>;
      return {
        accounts: parsed.accounts && typeof parsed.accounts === 'object' ? parsed.accounts : {},
        tokens: parsed.tokens && typeof parsed.tokens === 'object' ? parsed.tokens : {},
        arena: parsed.arena && typeof parsed.arena === 'object' ? parsed.arena : {},
      };
    }
  } catch {
    // ignore corrupted store and initialize fresh
  }
  return { accounts: {}, tokens: {}, arena: {} };
}

function saveStore(store: PersistentStore): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpFile = `${DB_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf-8');
    fs.renameSync(tmpFile, DB_FILE);
  } catch {
    // ignore fs write errors in read-only sandboxes
  }
}

const dbStore: PersistentStore = loadStore();

function verifyBearerUid(req: Request): string | null {
  const authHeader = String(req.headers.authorization || '').trim();
  if (!authHeader.toLowerCase().startsWith('bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  return dbStore.tokens[token] || null;
}

function maskIdentifier(method: string, raw: string): string {
  const clean = raw.trim();
  if (method === 'wechat') {
    return '微信一键登录';
  }
  if (method === 'phone' && /^\d{7,15}$/.test(clean)) {
    return `${clean.slice(0, 3)}****${clean.slice(-4)}`;
  }
  if (clean.includes('@')) {
    const [u, domain] = clean.split('@');
    return `${(u || 'user').slice(0, 2)}***@${domain || 'mail'}`;
  }
  return clean.length > 4 ? `${clean.slice(0, 2)}***${clean.slice(-2)}` : '棋友档案';
}

function normalizeAndValidateXiangqiFen(
  rawBoardFen: string,
  activeTurn: 'w' | 'b'
): { valid: boolean; fen: string; reason?: string } {
  const cleanPart = rawBoardFen.trim().split(/\s+/)[0] || '';
  const rows = cleanPart.split('/');
  if (rows.length !== 10) {
    return {
      valid: false,
      fen: '',
      reason: `识别到的棋盘行数为 ${rows.length} 行（标准中国象棋需为 10 行 9 列），请确保截图完整包含楚河汉界与九宫底线`,
    };
  }

  const validPieces = new Set(['r', 'n', 'b', 'a', 'k', 'c', 'p', 'R', 'N', 'B', 'A', 'K', 'C', 'P']);
  let redKings = 0;
  let blackKings = 0;
  const normalizedRows: string[] = [];

  for (let r = 0; r < 10; r++) {
    const rowStr = rows[r] || '';
    let colCount = 0;
    let rebuilt = '';
    let emptyRun = 0;

    for (const ch of rowStr) {
      if (ch >= '1' && ch <= '9') {
        const n = Number(ch);
        colCount += n;
        emptyRun += n;
      } else if (validPieces.has(ch)) {
        if (emptyRun > 0) {
          rebuilt += String(emptyRun);
          emptyRun = 0;
        }
        rebuilt += ch;
        colCount += 1;
        if (ch === 'K') redKings += 1;
        if (ch === 'k') blackKings += 1;
      } else if (ch === 'h' || ch === 'H') {
        const mapped = ch === 'H' ? 'N' : 'n';
        if (emptyRun > 0) {
          rebuilt += String(emptyRun);
          emptyRun = 0;
        }
        rebuilt += mapped;
        colCount += 1;
      } else if (ch === 'e' || ch === 'E') {
        const mapped = ch === 'E' ? 'B' : 'b';
        if (emptyRun > 0) {
          rebuilt += String(emptyRun);
          emptyRun = 0;
        }
        rebuilt += mapped;
        colCount += 1;
      }
    }
    if (emptyRun > 0) {
      rebuilt += String(emptyRun);
    }

    if (colCount !== 9) {
      return {
        valid: false,
        fen: '',
        reason: `第 ${r + 1} 横线识别列数为 ${colCount}（需为 9 列），建议裁掉截图周围多余聊天框后重试`,
      };
    }
    normalizedRows.push(rebuilt);
  }

  if (redKings !== 1 || blackKings !== 1) {
    return {
      valid: false,
      fen: '',
      reason: `未完整识别到双方将帅（红帅 ${redKings}、黑将 ${blackKings}），请确认棋盘清晰无遮挡`,
    };
  }

  const turnToken = activeTurn === 'b' ? 'b' : 'w';
  return {
    valid: true,
    fen: `${normalizedRows.join('/')} ${turnToken} - - 0 1`,
  };
}

function getSeededArenaEntries(puzzleKey: string, parSteps: number): ArenaLeaderboardItem[] {
  let hash = 0;
  for (let i = 0; i < puzzleKey.length; i++) {
    hash = (hash * 31 + puzzleKey.charCodeAt(i)) >>> 0;
  }
  const baseSteps = Math.max(1, parSteps || 3);
  const presets = [
    { nickname: '岭南橘隐', sealChar: '橘', delta: 0, elo: 1780 },
    { nickname: '竹溪观弈', sealChar: '竹', delta: 0, elo: 1640 },
    { nickname: '长安快马', sealChar: '马', delta: 1, elo: 1520 },
    { nickname: '姑苏听雨', sealChar: '苏', delta: 1, elo: 1455 },
    { nickname: '津门飞炮', sealChar: '炮', delta: 2, elo: 1380 },
  ];
  const now = Date.now();
  return presets.map((p, idx) => ({
    id: `seed-${puzzleKey}-${idx}`,
    nickname: p.nickname,
    sealChar: p.sealChar,
    steps: baseSteps + p.delta + ((hash + idx) % 2 === 0 && idx >= 3 ? 1 : 0),
    elo: p.elo + ((hash >> idx) % 45),
    submittedAt: now - (idx + 1) * 1800_000,
  }));
}

function getGenAiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  app.get('/api/v1/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'xiangqix-api',
      visionReady: Boolean((process.env.GEMINI_API_KEY || '').trim()),
      timestamp: Date.now(),
    });
  });

  app.post('/api/v1/auth/send-otp', (req: Request, res: Response) => {
    const phone = String(req.body?.phone || '').trim();
    if (!phone) {
      res.status(400).json({ ok: false, message: '请输入有效手机号' });
      return;
    }
    res.json({
      ok: true,
      sandboxCode: '8888',
      cooldownSec: 60,
      message: '验证码 8888 已自动填入',
    });
  });

  const handleAuthSession = (req: Request, res: Response) => {
    const authMethod = String(req.body?.authMethod || 'phone');
    const credential = String(req.body?.credential || '').trim() || 'guest';
    const requestedUid = String(req.body?.uidHint || '').trim();
    const requestedNickname = String(req.body?.nickname || '').trim();
    const clientDevice = req.body?.clientDevice as StoredDevice | undefined;

    const credHash = crypto.createHash('sha256').update(`${authMethod}:${credential}`).digest('hex').slice(0, 16);
    const derivedUid = `u_${credHash.slice(0, 10)}`;
    let uid = derivedUid;
    if (/^u_[a-zA-Z0-9_-]{6,24}$/.test(requestedUid)) {
      const candidate = dbStore.accounts[requestedUid];
      const deviceMatched = Boolean(
        clientDevice?.id && candidate?.linkedDevices?.some((d) => d.id === clientDevice.id)
      );
      const credMatched = Boolean(
        candidate &&
          (candidate.credentialHash === credHash ||
            (candidate.identifierMask === credential && deviceMatched))
      );
      if (!candidate || credMatched) {
        uid = requestedUid;
      }
    }
    const now = Date.now();
    const existing = dbStore.accounts[uid];

    const nickname =
      requestedNickname ||
      existing?.nickname ||
      `棋友${credHash.slice(0, 4).toUpperCase()}`;
    const sealChar = existing?.sealChar || Array.from(nickname)[0] || '棋';
    const identifierMask = existing?.identifierMask || maskIdentifier(authMethod, credential);

    const mergedDevices: StoredDevice[] = [];
    if (clientDevice && clientDevice.id) {
      mergedDevices.push({ ...clientDevice, lastActiveAt: now, isCurrent: true });
    }
    for (const dev of existing?.linkedDevices || []) {
      if (!clientDevice || dev.id !== clientDevice.id) {
        mergedDevices.push({ ...dev, isCurrent: false });
      }
    }

    const record: StoredAccountRecord = {
      uid,
      authMethod,
      credentialHash: existing?.credentialHash || credHash,
      identifierMask,
      nickname,
      sealChar,
      revision: existing ? existing.revision : 1,
      updatedAt: now,
      linkedDevices: mergedDevices.slice(0, 6),
      progress: existing?.progress,
      prefs: existing?.prefs,
    };

    const accessToken = `xqx_jwt_${uid}_${crypto.randomBytes(12).toString('hex')}`;
    dbStore.accounts[uid] = record;

    // Keep at most 5 active tokens per uid to prevent unbounded store growth
    const existingTokensForUid = Object.entries(dbStore.tokens)
      .filter(([, ownerUid]) => ownerUid === uid)
      .map(([tok]) => tok);
    if (existingTokensForUid.length >= 5) {
      for (const staleTok of existingTokensForUid.slice(0, existingTokensForUid.length - 4)) {
        delete dbStore.tokens[staleTok];
      }
    }
    dbStore.tokens[accessToken] = uid;
    saveStore(dbStore);

    res.json({
      uid,
      nickname: record.nickname,
      sealChar: record.sealChar,
      identifierMask: record.identifierMask,
      accessToken,
      linkedDevices: record.linkedDevices,
      remoteProgress: record.progress,
    });
  };

  app.post('/api/v1/auth/sso-exchange', handleAuthSession);
  app.post('/api/v1/auth/session', handleAuthSession);

  const handleSync = (req: Request, res: Response) => {
    const uid = String(req.body?.uid || '').trim();
    if (!uid) {
      res.status(400).json({ message: '缺少账号标识 uid' });
      return;
    }

    const tokenUid = verifyBearerUid(req);
    if (!tokenUid || tokenUid !== uid) {
      res.status(401).json({
        status: 'unauthorized',
        message: '鉴权令牌缺失或已失效，请重新验证会话',
      });
      return;
    }

    const now = Date.now();
    const existing = dbStore.accounts[uid];
    const incomingRaw = (req.body?.progress || {}) as Record<string, unknown>;
    const incomingPrefs = req.body?.prefs as Record<string, unknown> | undefined;
    const device = req.body?.device as StoredDevice | undefined;

    const mergedDevices: StoredDevice[] = [];
    if (device && device.id) {
      mergedDevices.push({ ...device, lastActiveAt: now, isCurrent: true });
    }
    for (const d of existing?.linkedDevices || []) {
      if (!device || d.id !== device.id) {
        mergedDevices.push({ ...d, isCurrent: false });
      }
    }

    const nextRevision = (existing?.revision || 0) + 1;
    const incomingNormalized = normalizeProgressObject(incomingRaw);
    const mergedProgress = existing?.progress
      ? mergeProgressBackup(normalizeProgressObject(existing.progress), incomingNormalized)
      : incomingNormalized;

    dbStore.accounts[uid] = {
      uid,
      authMethod: existing?.authMethod || 'phone',
      credentialHash: existing?.credentialHash || uid,
      identifierMask: existing?.identifierMask || '棋友档案',
      nickname: existing?.nickname || '象棋X棋友',
      sealChar: existing?.sealChar || '棋',
      revision: nextRevision,
      updatedAt: now,
      linkedDevices: mergedDevices.slice(0, 6),
      progress: mergedProgress as unknown as Record<string, unknown>,
      prefs: incomingPrefs ? { ...(existing?.prefs || {}), ...incomingPrefs } : existing?.prefs,
    };
    saveStore(dbStore);

    res.json({
      status: 'synced',
      serverRevision: nextRevision,
      syncedAt: now,
      mergedProgress,
      linkedDevices: mergedDevices.slice(0, 6),
    });
  };

  app.post('/api/v1/account/sync', handleSync);
  app.put('/api/v1/sync/study-state', handleSync);

  app.get('/api/v1/account/entitlements', (_req: Request, res: Response) => {
    res.json({
      tier: 'public-free-all',
      maxSavedGames: 200,
      maxDevices: 6,
      visionEnabled: true,
    });
  });

  app.get('/api/v1/library/cloud-catalog', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      updatedAt: Date.now(),
      items: ALL_BUILTIN_REPERTOIRE_TREES.slice(0, 60),
    });
  });

  app.get('/api/v1/arena/leaderboard', (req: Request, res: Response) => {
    const puzzleKey = String(req.query.puzzleKey || 'daily:default').slice(0, 64);
    const parSteps = Math.max(1, Number(req.query.parSteps || 3));
    const userSubmitted = dbStore.arena[puzzleKey] || [];
    const seeded = getSeededArenaEntries(puzzleKey, parSteps);

    const byNick = new Map<string, ArenaLeaderboardItem>();
    for (const item of [...seeded, ...userSubmitted]) {
      const prev = byNick.get(item.nickname);
      if (!prev || item.steps < prev.steps || (item.steps === prev.steps && item.elo > prev.elo)) {
        byNick.set(item.nickname, item);
      }
    }

    const sorted = Array.from(byNick.values())
      .sort((a, b) => (a.steps !== b.steps ? a.steps - b.steps : b.elo - a.elo))
      .slice(0, 10);

    res.json({
      ok: true,
      puzzleKey,
      entries: sorted,
    });
  });

  app.post('/api/v1/arena/leaderboard', (req: Request, res: Response) => {
    const puzzleKey = String(req.body?.puzzleKey || '').trim().slice(0, 64);
    const nickname = String(req.body?.nickname || '本机棋友').trim().slice(0, 16) || '本机棋友';
    const sealChar = Array.from(String(req.body?.sealChar || '棋').trim())[0] || '棋';
    const steps = Math.max(1, Math.min(99, Math.round(Number(req.body?.steps || 1))));
    const elo = Math.max(800, Math.min(3200, Math.round(Number(req.body?.elo || 1200))));
    const parSteps = Math.max(1, Math.min(30, Math.round(Number(req.body?.parSteps || steps))));

    if (!puzzleKey) {
      res.status(400).json({ ok: false, message: '缺少关卡标识 puzzleKey' });
      return;
    }

    const list = dbStore.arena[puzzleKey] || [];
    const entry: ArenaLeaderboardItem = {
      id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      nickname,
      sealChar,
      steps,
      elo,
      submittedAt: Date.now(),
    };
    const filtered = list.filter((x) => x.nickname !== nickname);
    const prevBest = list.find((x) => x.nickname === nickname);
    if (!prevBest || steps <= prevBest.steps) {
      dbStore.arena[puzzleKey] = [entry, ...filtered].slice(0, 30);
    }
    saveStore(dbStore);

    const seeded = getSeededArenaEntries(puzzleKey, parSteps);
    const mergedMap = new Map<string, ArenaLeaderboardItem>();
    for (const item of [...seeded, ...(dbStore.arena[puzzleKey] || [])]) {
      const p = mergedMap.get(item.nickname);
      if (!p || item.steps < p.steps) mergedMap.set(item.nickname, item);
    }
    const sorted = Array.from(mergedMap.values()).sort((a, b) =>
      a.steps !== b.steps ? a.steps - b.steps : b.elo - a.elo
    );
    const userRank = sorted.findIndex((x) => x.nickname === nickname) + 1;

    res.json({
      ok: true,
      puzzleKey,
      userRank: userRank > 0 ? userRank : sorted.length,
      entries: sorted.slice(0, 10),
    });
  });

  app.post('/api/v1/vision/board-to-fen', async (req: Request, res: Response) => {
    const ai = getGenAiClient();
    if (!ai) {
      res.status(503).json({
        ok: false,
        message: '智能识谱服务尚未配置密钥，请在平台 Settings > Secrets 中检查 GEMINI_API_KEY',
      });
      return;
    }

    const rawDataUrl = String(req.body?.imageDataUrl || '').trim();
    const match = rawDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) {
      res.status(400).json({
        ok: false,
        message: '请上传有效的中国象棋棋盘截图或照片（PNG / JPG / WEBP）',
      });
      return;
    }

    const mimeType = match[1];
    const base64Data = match[2];

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: base64Data,
              },
            },
            {
              text: [
                '请精确识别这张中国象棋棋盘图像，并输出标准 10 行 9 列中国象棋 FEN 盘面部分（boardFen）。',
                '规则说明：',
                '1. 从棋盘最上方第 1 横线（row 0）到最下方第 10 横线（row 9），共 10 行，用 "/" 分隔；每行从左到右共 9 个交叉点，连续空位用数字 1-9 表示。',
                '2. 红方棋子使用大写字母：帅=K, 仕/士=A, 相/象=B, 马/傌=N, 车/俥=R, 炮/砲=C, 兵=P。',
                '3. 黑方棋子使用小写字母：将=k, 士=a, 象=b, 马/馬=n, 车/車=r, 炮/砲=c, 卒=p。',
                '4. 若图中黑方在上方、红方在下方，redAtBottom 为 true；若红方在上方、黑方在下方（翻转视角），请先还原为“黑上红下”的标准方向再输出 boardFen，并将 wasFlipped 设为 true。',
                '5. 若图中无法找到中国象棋棋盘，请将 isXiangqiBoard 设为 false。',
              ].join('\n'),
            },
          ],
        },
        config: {
          systemInstruction:
            '你是专业的中国象棋视觉排局识别器。严禁臆造不存在的棋子，逐行逐列核对每行相加严格等于 9 列，共 10 行。',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              isXiangqiBoard: {
                type: Type.BOOLEAN,
                description: '图像中是否包含可识别的中国象棋棋盘',
              },
              boardFen: {
                type: Type.STRING,
                description: '10行9列盘面FEN（不含空格后缀），例如 rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR',
              },
              activeTurn: {
                type: Type.STRING,
                description: '轮走方，"w" 代表红先，"b" 代表黑先（默认 "w"）',
              },
              wasFlipped: {
                type: Type.BOOLEAN,
                description: '原图是否为红上黑下的翻转视角',
              },
              suggestedTitle: {
                type: Type.STRING,
                description: '简短中文局面名称（如“古谱中局拆解”或“车马冷着残局”，不超过12字）',
              },
              pieceSummary: {
                type: Type.STRING,
                description: '简短子力核对摘要，例如“红车马炮双兵 对 黑车双炮单缺象”',
              },
            },
            required: ['isXiangqiBoard', 'boardFen', 'activeTurn', 'wasFlipped', 'suggestedTitle', 'pieceSummary'],
          },
        },
      });

      const jsonStr = (response.text ?? '{}').trim();
      const parsed = JSON.parse(jsonStr) as {
        isXiangqiBoard?: boolean;
        boardFen?: string;
        activeTurn?: string;
        wasFlipped?: boolean;
        suggestedTitle?: string;
        pieceSummary?: string;
      };

      if (!parsed.isXiangqiBoard || !parsed.boardFen) {
        res.status(422).json({
          ok: false,
          message: '未在图片中检测到清晰的中国象棋棋盘，请上传包含完整十横九纵棋盘的截图',
        });
        return;
      }

      const turnCode: 'w' | 'b' = parsed.activeTurn === 'b' ? 'b' : 'w';
      const check = normalizeAndValidateXiangqiFen(parsed.boardFen, turnCode);
      if (!check.valid) {
        res.status(422).json({
          ok: false,
          message: check.reason || '识别出的盘面行列数不完整，请尝试裁剪棋盘区域后重试',
        });
        return;
      }

      res.json({
        ok: true,
        fen: check.fen,
        activeTurn: turnCode === 'b' ? 'black' : 'red',
        wasFlipped: Boolean(parsed.wasFlipped),
        title: (parsed.suggestedTitle || '识谱摆局').slice(0, 20),
        summary: (parsed.pieceSummary || '已完成 10×9 盘面校验').slice(0, 60),
      });
    } catch (err: unknown) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      if (rawMsg.includes('PERMISSION_DENIED') || rawMsg.includes('API_KEY_INVALID') || rawMsg.includes('403')) {
        res.status(403).json({
          ok: false,
          message: '识谱密钥校验未通过，请在 Settings > Secrets 面板检查 API Key 配置',
        });
        return;
      }
      if (rawMsg.includes('RESOURCE_EXHAUSTED') || rawMsg.includes('429')) {
        res.status(429).json({
          ok: false,
          message: '当前识谱请求较密集，请稍候片刻再试，或在 Settings > Secrets 中切换更高配额密钥',
        });
        return;
      }
      res.status(502).json({
        ok: false,
        message: `识谱解析未完成：${rawMsg.slice(0, 120)}`,
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`XiangqiX full-stack server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
