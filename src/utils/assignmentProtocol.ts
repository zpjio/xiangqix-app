import { ClubAssignmentPack, ClubAssignmentReceipt } from '../types/xiangqi';
import { STANDARD_FEN } from './xiangqiRules';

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

export function encodeAssignmentPack(pack: ClubAssignmentPack): string {
  const compact = {
    p: pack.packId,
    t: pack.title,
    c: pack.coachName,
    l: pack.classLabel,
    i: pack.items.map((item) => ({
      id: item.id,
      t: item.title,
      k: item.kind,
      f: item.fen === STANDARD_FEN ? '' : item.fen,
      h: item.hintIdea,
      e: item.expectedSteps,
      s: item.solutionIccs.join(''),
    })),
  };
  return `XQA1_${toBase64Url(JSON.stringify(compact))}`;
}

export function decodeAssignmentPack(rawInput: string): ClubAssignmentPack | null {
  try {
    const trimmed = rawInput.trim();
    if (!trimmed) return null;

    let token = trimmed;
    const urlMatch = trimmed.match(/[?&#]xqa=([A-Za-z0-9_-]+)/);
    if (urlMatch?.[1]) {
      token = decodeURIComponent(urlMatch[1]);
    } else {
      const tokenMatch = trimmed.match(/XQA1_[A-Za-z0-9_-]+/);
      if (tokenMatch?.[0]) token = tokenMatch[0];
    }

    if (!token.startsWith('XQA1_')) return null;
    const obj = JSON.parse(fromBase64Url(token.slice(5))) as {
      p?: string;
      t?: string;
      c?: string;
      l?: string;
      i?: {
        id?: string;
        t?: string;
        k?: 'tactic' | 'endgame' | 'puzzle';
        f?: string;
        h?: string;
        e?: number;
        s?: string;
      }[];
    };

    if (!obj || !Array.isArray(obj.i) || obj.i.length === 0) return null;

    return {
      packId: obj.p || `pack-${Date.now()}`,
      title: obj.t || '棋社课后专项题单',
      coachName: obj.c || '棋社教练',
      classLabel: obj.l,
      items: obj.i.map((raw, idx) => {
        const solutionIccs: string[] = [];
        const s = raw.s || '';
        for (let k = 0; k + 4 <= s.length; k += 4) {
          solutionIccs.push(s.slice(k, k + 4));
        }
        return {
          id: raw.id || `q-${idx + 1}`,
          title: raw.t || `第 ${idx + 1} 题`,
          kind: raw.k || 'puzzle',
          fen: raw.f && raw.f.includes('/') ? raw.f : STANDARD_FEN,
          hintIdea: raw.h || '观察将帅与主要攻击子力配合',
          expectedSteps: Math.max(1, raw.e || Math.ceil(solutionIccs.length / 2)),
          solutionIccs,
        };
      }),
    };
  } catch {
    return null;
  }
}

export function buildAssignmentShareUrl(token: string): string {
  if (typeof window === 'undefined') return `?xqa=${encodeURIComponent(token)}`;
  const url = new URL(window.location.href);
  url.search = `?xqa=${encodeURIComponent(token)}`;
  url.hash = '';
  return url.toString();
}

export function encodeAssignmentReceipt(receipt: Omit<ClubAssignmentReceipt, 'receiptToken'>): string {
  const compact = {
    p: receipt.packId,
    pt: receipt.packTitle,
    c: receipt.coachName,
    s: receipt.studentName,
    at: receipt.completedAt,
    tm: receipt.totalTimeSec,
    ok: receipt.passedCount,
    tot: receipt.totalCount,
    r: receipt.results.map((x) => ({
      q: x.questionId,
      t: x.title,
      p: x.passed ? 1 : 0,
      a: x.attempts,
      s: x.timeSec,
      w: x.wrongMoveNotation,
    })),
  };
  return `XQR1_${toBase64Url(JSON.stringify(compact))}`;
}
