import { STANDARD_FEN } from './xiangqiRules';

export interface DuelSharePayload {
  fen: string;
  movesIccs: string[];
  title?: string;
  redName?: string;
  blackName?: string;
  mode?: 'duel' | 'mystery';
  hintIdea?: string;
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64url: string): string {
  const padLen = (4 - (b64url.length % 4)) % 4;
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function encodeDuelToken(payload: DuelSharePayload): string {
  const compact: Record<string, unknown> = {};
  if (payload.fen && payload.fen !== STANDARD_FEN) {
    compact.f = payload.fen;
  }
  if (payload.movesIccs.length > 0) {
    compact.m = payload.movesIccs.join('');
  }
  if (payload.title) compact.t = payload.title.slice(0, 40);
  if (payload.redName) compact.r = payload.redName.slice(0, 20);
  if (payload.blackName) compact.b = payload.blackName.slice(0, 20);
  if (payload.mode === 'mystery') compact.k = 'm';
  if (payload.hintIdea) compact.h = payload.hintIdea.slice(0, 60);
  return `XQX1_${toBase64Url(JSON.stringify(compact))}`;
}

export function decodeDuelToken(rawToken: string): DuelSharePayload | null {
  try {
    const clean = rawToken.trim().replace(/^XQX1_/, '');
    if (!clean) return null;
    const obj = JSON.parse(fromBase64Url(clean)) as {
      f?: string;
      m?: string;
      t?: string;
      r?: string;
      b?: string;
      k?: string;
      h?: string;
    };
    const fen = typeof obj.f === 'string' && obj.f.includes('/') ? obj.f : STANDARD_FEN;
    const movesIccs: string[] = [];
    if (typeof obj.m === 'string') {
      for (let i = 0; i + 4 <= obj.m.length; i += 4) {
        movesIccs.push(obj.m.slice(i, i + 4));
      }
    }
    return {
      fen,
      movesIccs,
      title: typeof obj.t === 'string' ? obj.t : undefined,
      redName: typeof obj.r === 'string' ? obj.r : undefined,
      blackName: typeof obj.b === 'string' ? obj.b : undefined,
      mode: obj.k === 'm' ? 'mystery' : 'duel',
      hintIdea: typeof obj.h === 'string' ? obj.h : undefined,
    };
  } catch {
    return null;
  }
}

export function buildDuelShareUrl(token: string): string {
  if (typeof window === 'undefined') return `?xqx=${encodeURIComponent(token)}`;
  const url = new URL(window.location.href);
  url.search = `?xqx=${encodeURIComponent(token)}`;
  url.hash = '';
  return url.toString();
}

export function buildDuelCommandText(payload: DuelSharePayload): {
  token: string;
  url: string;
  commandText: string;
} {
  const token = encodeDuelToken(payload);
  const url = buildDuelShareUrl(token);
  const label = payload.title || (payload.mode === 'mystery' ? '悬念残局自测' : '棋局推演');
  const commandText =
    payload.mode === 'mystery'
      ? `【象棋X·悬念残局】《${label}》来试试几步能破局？点链接直接载入推演：${url}（口令 ${token}）`
      : `【象棋X·棋谱局面】《${label}》打开链接或复制整段至「研社→导入导出」即刻拆招：${token} ${url}`;
  return { token, url, commandText };
}

export function extractDuelFromTextOrUrl(input: string): DuelSharePayload | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/[?&#]xqx=([A-Za-z0-9_-]+)/);
  if (urlMatch?.[1]) {
    const decoded = decodeDuelToken(decodeURIComponent(urlMatch[1]));
    if (decoded) return decoded;
  }

  const tokenMatch = trimmed.match(/XQX1_[A-Za-z0-9_-]+/);
  if (tokenMatch?.[0]) {
    const decoded = decodeDuelToken(tokenMatch[0]);
    if (decoded) return decoded;
  }

  return null;
}
