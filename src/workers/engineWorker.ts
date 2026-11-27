// 本地中国象棋 Web Worker 引擎
// Alpha-Beta + 迭代加深 + Zobrist 置换表 + 静态吃子搜索 (Quiescence) + 棋子位置价值表 (PST)

const EMPTY = 0;
const R_KING = 1;
const R_ADVISOR = 2;
const R_ELEPHANT = 3;
const R_HORSE = 4;
const R_ROOK = 5;
const R_CANNON = 6;
const R_PAWN = 7;

const B_KING = -1;
const B_ADVISOR = -2;
const B_ELEPHANT = -3;
const B_HORSE = -4;
const B_ROOK = -5;
const B_CANNON = -6;
const B_PAWN = -7;

const PIECE_VALUES = [0, 10000, 130, 130, 420, 920, 460, 75];

// 红方视角 PST (10行 x 9列，row 0 为黑方底线，row 9 为红方底线)
const PST_PAWN_RED = [
  [ 9,  9,  9, 11, 13, 11,  9,  9,  9],
  [19, 24, 34, 42, 44, 42, 34, 24, 19],
  [19, 24, 32, 37, 37, 37, 32, 24, 19],
  [19, 23, 27, 29, 30, 29, 27, 23, 19],
  [14, 18, 20, 27, 29, 27, 20, 18, 14],
  [ 7,  0, 13,  0, 16,  0, 13,  0,  7],
  [ 7,  0,  7,  0, 15,  0,  7,  0,  7],
  [ 0,  0,  0,  0,  0,  0,  0,  0,  0],
  [ 0,  0,  0,  0,  0,  0,  0,  0,  0],
  [ 0,  0,  0,  0,  0,  0,  0,  0,  0],
];

const PST_HORSE_RED = [
  [ 4,  8, 16, 12,  4, 12, 16,  8,  4],
  [ 4, 10, 28, 16,  8, 16, 28, 10,  4],
  [12, 14, 16, 20, 18, 20, 16, 14, 12],
  [ 8, 24, 18, 24, 20, 24, 18, 24,  8],
  [12, 16, 14, 26, 24, 26, 14, 16, 12],
  [ 8, 12, 18, 16, 20, 16, 18, 12,  8],
  [ 4, 10, 16, 14, 12, 14, 16, 10,  4],
  [ 4,  8, 16, 12, 14, 12, 16,  8,  4],
  [ 0,  4,  8,  8,  4,  8,  8,  4,  0],
  [ 0, -4,  0,  0,  0,  0,  0, -4,  0],
];

const PST_ROOK_RED = [
  [14, 14, 12, 18, 16, 18, 12, 14, 14],
  [16, 20, 18, 24, 26, 24, 18, 20, 16],
  [12, 12, 12, 18, 18, 18, 12, 12, 12],
  [12, 18, 16, 22, 22, 22, 16, 18, 12],
  [12, 14, 12, 18, 18, 18, 12, 14, 12],
  [12, 16, 14, 20, 20, 20, 14, 16, 12],
  [ 6, 10,  8, 14, 14, 14,  8, 10,  6],
  [ 4,  8,  6, 14, 12, 14,  6,  8,  4],
  [ 8,  4,  8, 16,  8, 16,  8,  4,  8],
  [-2, 10,  6, 14, 12, 14,  6, 10, -2],
];

const PST_CANNON_RED = [
  [ 6,  4,  0,-10,-12,-10,  0,  4,  6],
  [ 2,  2,  0, -4,-14, -4,  0,  2,  2],
  [ 2,  2,  0,-10, -8,-10,  0,  2,  2],
  [ 0,  0, -2,  4, 10,  4, -2,  0,  0],
  [ 0,  0,  0,  2,  8,  2,  0,  0,  0],
  [-2,  0,  4,  2,  6,  2,  4,  0, -2],
  [ 0,  0,  0,  2,  4,  2,  0,  0,  0],
  [ 4,  0,  8,  6, 14,  6,  8,  0,  4],
  [ 0,  2,  4,  6,  6,  6,  4,  2,  0],
  [ 0,  0,  2,  6,  6,  6,  2,  0,  0],
];

// Deterministic PRNG for Zobrist keys
let seed = 0x9e3779b9;
function nextRand32(): number {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return seed >>> 0;
}

const ZOBRIST_HI = new Uint32Array(15 * 90);
const ZOBRIST_LO = new Uint32Array(15 * 90);
for (let i = 0; i < ZOBRIST_HI.length; i++) {
  ZOBRIST_HI[i] = nextRand32();
  ZOBRIST_LO[i] = nextRand32();
}
const ZOBRIST_TURN_HI = nextRand32();
const ZOBRIST_TURN_LO = nextRand32();

const TT_BUCKETS = 1 << 16; // 65536 buckets x 2 slots = 131072 entries
const TT_BUCKET_MASK = TT_BUCKETS - 1;
const TT_TOTAL_ENTRIES = TT_BUCKETS * 2;
const ttKeyHi = new Uint32Array(TT_TOTAL_ENTRIES);
const ttKeyLo = new Uint32Array(TT_TOTAL_ENTRIES);
const ttScore = new Int32Array(TT_TOTAL_ENTRIES);
const ttDepth = new Int8Array(TT_TOTAL_ENTRIES);
const ttFlag = new Uint8Array(TT_TOTAL_ENTRIES); // 0 empty, 1 exact, 2 lower, 3 upper
const ttAgeArr = new Uint8Array(TT_TOTAL_ENTRIES);
const ttBestMove = new Int32Array(TT_TOTAL_ENTRIES);
let currentTtAge = 1;

function toTtScore(score: number, ply: number): number {
  if (score > 25000) return score + ply;
  if (score < -25000) return score - ply;
  return score;
}

function fromTtScore(score: number, ply: number): number {
  if (score > 25000) return score - ply;
  if (score < -25000) return score + ply;
  return score;
}

function probeTt(
  hashHi: number,
  hashLo: number
): { hitSlot: number; move: number } {
  const base = ((hashLo ^ hashHi) & TT_BUCKET_MASK) << 1;
  for (let s = 0; s < 2; s++) {
    const idx = base + s;
    if (ttFlag[idx] !== 0 && ttKeyHi[idx] === hashHi && ttKeyLo[idx] === hashLo) {
      return { hitSlot: idx, move: ttBestMove[idx] };
    }
  }
  return { hitSlot: -1, move: 0 };
}

function storeTt(
  hashHi: number,
  hashLo: number,
  depth: number,
  ply: number,
  score: number,
  flag: number,
  bestMove: number
): void {
  const base = ((hashLo ^ hashHi) & TT_BUCKET_MASK) << 1;
  const slot0 = base;
  const slot1 = base + 1;

  // Slot 0: Depth + Current-Age Preferred; Slot 1: Always-Replace fallback
  let target = slot1;
  if (
    ttFlag[slot0] === 0 ||
    (ttKeyHi[slot0] === hashHi && ttKeyLo[slot0] === hashLo) ||
    ttAgeArr[slot0] !== currentTtAge ||
    depth >= ttDepth[slot0]
  ) {
    // Demote previous slot0 entry into slot1 if it was a different position from current search
    if (
      ttFlag[slot0] !== 0 &&
      (ttKeyHi[slot0] !== hashHi || ttKeyLo[slot0] !== hashLo) &&
      ttAgeArr[slot0] === currentTtAge
    ) {
      ttKeyHi[slot1] = ttKeyHi[slot0];
      ttKeyLo[slot1] = ttKeyLo[slot0];
      ttScore[slot1] = ttScore[slot0];
      ttDepth[slot1] = ttDepth[slot0];
      ttFlag[slot1] = ttFlag[slot0];
      ttAgeArr[slot1] = ttAgeArr[slot0];
      ttBestMove[slot1] = ttBestMove[slot0];
    }
    target = slot0;
  }

  // Preserve previous bestMove if an upper-bound fail-low didn't find a new move
  const prevMove =
    ttKeyHi[target] === hashHi && ttKeyLo[target] === hashLo ? ttBestMove[target] : 0;

  ttKeyHi[target] = hashHi;
  ttKeyLo[target] = hashLo;
  ttScore[target] = toTtScore(score, ply);
  ttDepth[target] = depth;
  ttFlag[target] = flag;
  ttAgeArr[target] = currentTtAge;
  ttBestMove[target] = bestMove !== 0 ? bestMove : prevMove;
}

const KILLER1 = new Int32Array(64);
const KILLER2 = new Int32Array(64);
const HISTORY = new Int32Array(90 * 90);

const FEN_CODE: Record<string, number> = {
  K: R_KING, A: R_ADVISOR, B: R_ELEPHANT, E: R_ELEPHANT, N: R_HORSE, H: R_HORSE, R: R_ROOK, C: R_CANNON, P: R_PAWN,
  k: B_KING, a: B_ADVISOR, b: B_ELEPHANT, e: B_ELEPHANT, n: B_HORSE, h: B_HORSE, r: B_ROOK, c: B_CANNON, p: B_PAWN,
};

function parseFenFast(fen: string): { board: Int8Array; side: number } {
  const board = new Int8Array(90);
  const parts = fen.trim().split(/\s+/);
  const rows = (parts[0] || '').split('/');
  for (let r = 0; r < Math.min(10, rows.length); r++) {
    let c = 0;
    for (const ch of rows[r]) {
      if (ch >= '1' && ch <= '9') {
        c += Number(ch);
      } else {
        const code = FEN_CODE[ch];
        if (code !== undefined && c < 9) {
          board[r * 9 + c] = code;
          c++;
        }
      }
    }
  }
  const side = (parts[1] || 'w').toLowerCase() === 'b' ? -1 : 1;
  return { board, side };
}

function encodeMove(from: number, to: number): number {
  return (from << 8) | to;
}

function moveToIccs(move: number): string {
  const from = move >> 8;
  const to = move & 0xff;
  const fc = from % 9;
  const fr = (from / 9) | 0;
  const tc = to % 9;
  const tr = (to / 9) | 0;
  const files = 'abcdefghi';
  return `${files[fc]}${9 - fr}${files[tc]}${9 - tr}`;
}

function computeHash(board: Int8Array, side: number): [number, number] {
  let hi = 0;
  let lo = 0;
  for (let i = 0; i < 90; i++) {
    const p = board[i];
    if (p !== 0) {
      const idx = (p + 7) * 90 + i;
      hi = (hi ^ ZOBRIST_HI[idx]) >>> 0;
      lo = (lo ^ ZOBRIST_LO[idx]) >>> 0;
    }
  }
  if (side === -1) {
    hi = (hi ^ ZOBRIST_TURN_HI) >>> 0;
    lo = (lo ^ ZOBRIST_TURN_LO) >>> 0;
  }
  return [hi, lo];
}

const STANDARD_BOOK_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';
const BOOK_LINES: string[][] = [
  // 中炮对屏风马主流变化
  ['b2e2', 'h9g7', 'b0c2', 'c9e7', 'a0b0', 'b9c7', 'c3c4', 'g6g5', 'h0g2', 'a9b9'],
  ['b2e2', 'h9g7', 'b0c2', 'i9h9', 'a0b0', 'b9c7', 'c3c4', 'h7i7', 'b0b6', 'g6g5'],
  ['b2e2', 'h9g7', 'b0c2', 'b9c7', 'h0g2', 'i9h9', 'g3g4', 'c6c5', 'h2h6', 'h7i7'],
  ['b2e2', 'h9g7', 'b0c2', 'i9h9', 'a0b0', 'b9c7', 'c3c4', 'c6c5', 'b0b6', 'c9e7'],
  ['b2e2', 'h9g7', 'b0c2', 'i9h9', 'a0b0', 'c6c5', 'h0g2', 'b9c7', 'h2i2', 'a9b9'],
  ['b2e2', 'b9c7', 'b0c2', 'h9g7', 'a0b0', 'd9e8', 'h0g2', 'a9b9'],
  // 中炮对反宫马 / 单提马 / 飞象 / 龟背炮
  ['b2e2', 'b7f7', 'b0c2', 'b9c7', 'h0g2', 'h9g7', 'i0h0', 'a9b9'],
  ['b2e2', 'b9c7', 'b0c2', 'h7f7', 'h0g2', 'h9g7', 'g3g4', 'd9e8'],
  ['b2e2', 'h9g7', 'b0c2', 'b9a7', 'a0b0', 'a9b9', 'h0g2', 'd9e8'],
  ['b2e2', 'c9e7', 'h0g2', 'h9g7', 'i0h0', 'b9c7', 'b0c2', 'a9b9'],
  ['b2e2', 'b9c7', 'b0c2', 'h9g7', 'h0g2', 'h7h9', 'i0h0', 'a9b9'],
  ['b2e2', 'b7d7', 'b0c2', 'h9g7', 'a0b0', 'b9c7'],
  // 顺手炮与列手炮
  ['b2e2', 'b7e7', 'b0c2', 'b9c7', 'a0b0', 'a9b9', 'h0g2', 'h9g7'],
  ['b2e2', 'b7e7', 'b0c2', 'h9g7', 'a0b0', 'i9h9', 'b0b4', 'b9c7'],
  ['b2e2', 'h7e7', 'b0c2', 'h9g7', 'a0b0', 'i9h9', 'h0g2', 'b9c7'],
  // 仙人指路系列
  ['c3c4', 'h7c7', 'b0c2', 'h9g7', 'c0e2', 'i9h9', 'h0g2', 'b9a7'],
  ['c3c4', 'g6g5', 'b2c2', 'h9g7', 'h0g2', 'b9c7', 'i0h0', 'c9e7'],
  ['c3c4', 'c9e7', 'b2e2', 'h9g7', 'h0g2', 'b9c7'],
  ['c3c4', 'h9g7', 'b2e2', 'b9c7', 'b0c2', 'd9e8'],
  // 飞相局系列
  ['c0e2', 'b7e7', 'b0c2', 'h9g7', 'h0g2', 'i9h9', 'i0h0', 'b9c7'],
  ['c0e2', 'h7e7', 'h0g2', 'h9g7', 'b0c2', 'b9c7', 'i0h0', 'a9b9'],
  ['c0e2', 'c6c5', 'b0c2', 'b9c7', 'h0g2', 'h9g7', 'g3g4', 'd9e8'],
  ['c0e2', 'h9g7', 'b0c2', 'g6g5', 'h2f2', 'b9c7'],
  // 起马局 / 过宫炮 / 仕角炮
  ['h0g2', 'c6c5', 'g3g4', 'h9g7', 'b0c2', 'b9c7', 'a0b0', 'd9e8'],
  ['h0g2', 'h9g7', 'b2e2', 'b9c7', 'b0c2', 'i9h9'],
  ['b2f2', 'h9g7', 'b0c2', 'b7e7', 'h0g2', 'b9c7', 'a0b0', 'i9h9'],
  ['b2f2', 'h7e7', 'h0g2', 'h9g7', 'i0h0', 'b9c7', 'b0c2', 'a9b9'],
  ['b2d2', 'h9g7', 'h0g2', 'c6c5', 'b0c2', 'b9c7', 'i0h0', 'a9b9'],
];

function mirrorBookIccs(iccs: string): string {
  const files = 'abcdefghi';
  const f1 = files[8 - files.indexOf(iccs[0])];
  const f2 = files[8 - files.indexOf(iccs[2])];
  return `${f1}${iccs[1]}${f2}${iccs[3]}`;
}

interface BookEntry {
  moves: string[];
  ply: number;
}

const BOOK_MAP = new Map<string, BookEntry>();

function initOpeningBook() {
  const files = 'abcdefghi';
  const registerLine = (line: string[]) => {
    const { board, side: startSide } = parseFenFast(STANDARD_BOOK_FEN);
    let curSide = startSide;
    for (let ply = 0; ply < line.length; ply++) {
      const iccs = line[ply];
      const fc = files.indexOf(iccs[0]);
      const fr = 9 - Number(iccs[1]);
      const tc = files.indexOf(iccs[2]);
      const tr = 9 - Number(iccs[3]);
      if (fc < 0 || tc < 0 || fr < 0 || fr > 9 || tr < 0 || tr > 9) break;
      const fromIdx = fr * 9 + fc;
      const toIdx = tr * 9 + tc;
      if (!sameSide(board[fromIdx], curSide)) break;

      const [hi, lo] = computeHash(board, curSide);
      const key = `${hi}:${lo}`;
      const existing = BOOK_MAP.get(key);
      if (!existing) {
        BOOK_MAP.set(key, { moves: [iccs], ply });
      } else {
        if (!existing.moves.includes(iccs)) existing.moves.push(iccs);
        existing.ply = Math.min(existing.ply, ply);
      }

      board[toIdx] = board[fromIdx];
      board[fromIdx] = EMPTY;
      curSide = -curSide;
    }
  };

  for (const line of BOOK_LINES) {
    registerLine(line);
    registerLine(line.map(mirrorBookIccs));
  }
}

initOpeningBook();

function isRed(p: number): boolean {
  return p > 0;
}

function sameSide(p: number, side: number): boolean {
  return side === 1 ? p > 0 : p < 0;
}

function findKingIdx(board: Int8Array, side: number): number {
  const target = side === 1 ? R_KING : B_KING;
  const rStart = side === 1 ? 7 : 0;
  const rEnd = side === 1 ? 9 : 2;
  for (let r = rStart; r <= rEnd; r++) {
    for (let c = 3; c <= 5; c++) {
      if (board[r * 9 + c] === target) return r * 9 + c;
    }
  }
  for (let i = 0; i < 90; i++) {
    if (board[i] === target) return i;
  }
  return -1;
}

const ORTHO_DIRS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
] as const;

const HORSE_CHECKS = [
  [-2, -1, -1, -1],
  [-2, 1, -1, 1],
  [2, -1, 1, -1],
  [2, 1, 1, 1],
  [-1, -2, -1, -1],
  [1, -2, 1, -1],
  [-1, 2, -1, 1],
  [1, 2, 1, 1],
] as const;

const ELEPHANT_DIRS = [
  [-2, -2, -1, -1],
  [-2, 2, -1, 1],
  [2, -2, 1, -1],
  [2, 2, 1, 1],
] as const;

const HORSE_JUMPS = [
  [-2, -1, -1, 0],
  [-2, 1, -1, 0],
  [2, -1, 1, 0],
  [2, 1, 1, 0],
  [-1, -2, 0, -1],
  [1, -2, 0, -1],
  [-1, 2, 0, 1],
  [1, 2, 0, 1],
] as const;

// Precomputed 1D piece+PST value tables for Red (side > 0) and Black (side < 0) across 90 squares
const RED_SQUARE_VALUE: Int16Array[] = Array.from({ length: 8 }, () => new Int16Array(90));
const BLACK_SQUARE_VALUE: Int16Array[] = Array.from({ length: 8 }, () => new Int16Array(90));

for (let absP = 1; absP <= 7; absP++) {
  const baseVal = PIECE_VALUES[absP];
  const pstTable =
    absP === 4
      ? PST_HORSE_RED
      : absP === 5
      ? PST_ROOK_RED
      : absP === 6
      ? PST_CANNON_RED
      : absP === 7
      ? PST_PAWN_RED
      : null;

  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 9; c++) {
      const idx = r * 9 + c;
      RED_SQUARE_VALUE[absP][idx] = baseVal + (pstTable ? pstTable[r][c] : 0);
      BLACK_SQUARE_VALUE[absP][idx] = baseVal + (pstTable ? pstTable[9 - r][c] : 0);
    }
  }
}

// Pre-allocated scratch buffer for move ordering scores (64 plies * 128 max moves)
const MOVE_SCORE_SCRATCH = new Int32Array(64 * 128);

function isInCheck(board: Int8Array, side: number): boolean {
  const kIdx = findKingIdx(board, side);
  if (kIdx < 0) return true;
  const kr = (kIdx / 9) | 0;
  const kc = kIdx % 9;
  const enemyKing = side === 1 ? B_KING : R_KING;
  const enemyRook = side === 1 ? B_ROOK : R_ROOK;
  const enemyCannon = side === 1 ? B_CANNON : R_CANNON;
  const enemyHorse = side === 1 ? B_HORSE : R_HORSE;
  const enemyPawn = side === 1 ? B_PAWN : R_PAWN;

  // Orthogonal rays (rook, cannon, facing king)
  for (let d = 0; d < 4; d++) {
    const dr = ORTHO_DIRS[d][0];
    const dc = ORTHO_DIRS[d][1];
    let r = kr + dr;
    let c = kc + dc;
    let jumped = false;
    while (r >= 0 && r < 10 && c >= 0 && c < 9) {
      const p = board[r * 9 + c];
      if (p !== 0) {
        if (!jumped) {
          if (p === enemyRook || p === enemyKing) return true;
          jumped = true;
        } else {
          if (p === enemyCannon) return true;
          break;
        }
      }
      r += dr;
      c += dc;
    }
  }

  // Horse attacks (reverse check: horse at (kr+dr, kc+dc), leg at (kr+lr, kc+lc))
  for (let i = 0; i < 8; i++) {
    const hcEntry = HORSE_CHECKS[i];
    const hr = kr + hcEntry[0];
    const hc = kc + hcEntry[1];
    if (hr >= 0 && hr < 10 && hc >= 0 && hc < 9 && board[hr * 9 + hc] === enemyHorse) {
      if (board[(kr + hcEntry[2]) * 9 + (kc + hcEntry[3])] === 0) return true;
    }
  }

  // Pawn attacks
  const forwardEnemyFromKing = side === 1 ? -1 : 1; // Black pawn attacks downward (+1), so from Red king look upward (-1)
  const pr = kr + forwardEnemyFromKing;
  if (pr >= 0 && pr < 10 && board[pr * 9 + kc] === enemyPawn) return true;
  if (kc > 0 && board[kr * 9 + kc - 1] === enemyPawn) return true;
  if (kc < 8 && board[kr * 9 + kc + 1] === enemyPawn) return true;

  return false;
}

function generatePseudoMoves(board: Int8Array, side: number, capturesOnly: boolean): number[] {
  const moves: number[] = [];
  for (let idx = 0; idx < 90; idx++) {
    const p = board[idx];
    if (p === 0 || !sameSide(p, side)) continue;
    const absP = p < 0 ? -p : p;
    const r = (idx / 9) | 0;
    const c = idx % 9;

    if (absP === 1) {
      // King
      const rMin = side === 1 ? 7 : 0;
      const rMax = side === 1 ? 9 : 2;
      if (r > rMin) {
        const to = (r - 1) * 9 + c;
        const t = board[to];
        if ((t === 0 && !capturesOnly) || (t !== 0 && !sameSide(t, side))) moves.push((idx << 8) | to);
      }
      if (r < rMax) {
        const to = (r + 1) * 9 + c;
        const t = board[to];
        if ((t === 0 && !capturesOnly) || (t !== 0 && !sameSide(t, side))) moves.push((idx << 8) | to);
      }
      if (c > 3) {
        const to = r * 9 + c - 1;
        const t = board[to];
        if ((t === 0 && !capturesOnly) || (t !== 0 && !sameSide(t, side))) moves.push((idx << 8) | to);
      }
      if (c < 5) {
        const to = r * 9 + c + 1;
        const t = board[to];
        if ((t === 0 && !capturesOnly) || (t !== 0 && !sameSide(t, side))) moves.push((idx << 8) | to);
      }
    } else if (absP === 2) {
      // Advisor
      const rMin = side === 1 ? 7 : 0;
      const rMax = side === 1 ? 9 : 2;
      if (r > rMin && c > 3) {
        const to = (r - 1) * 9 + c - 1;
        const t = board[to];
        if ((t === 0 && !capturesOnly) || (t !== 0 && !sameSide(t, side))) moves.push((idx << 8) | to);
      }
      if (r > rMin && c < 5) {
        const to = (r - 1) * 9 + c + 1;
        const t = board[to];
        if ((t === 0 && !capturesOnly) || (t !== 0 && !sameSide(t, side))) moves.push((idx << 8) | to);
      }
      if (r < rMax && c > 3) {
        const to = (r + 1) * 9 + c - 1;
        const t = board[to];
        if ((t === 0 && !capturesOnly) || (t !== 0 && !sameSide(t, side))) moves.push((idx << 8) | to);
      }
      if (r < rMax && c < 5) {
        const to = (r + 1) * 9 + c + 1;
        const t = board[to];
        if ((t === 0 && !capturesOnly) || (t !== 0 && !sameSide(t, side))) moves.push((idx << 8) | to);
      }
    } else if (absP === 3) {
      // Elephant
      const rMin = side === 1 ? 5 : 0;
      const rMax = side === 1 ? 9 : 4;
      for (let d = 0; d < 4; d++) {
        const ed = ELEPHANT_DIRS[d];
        const nr = r + ed[0];
        const nc = c + ed[1];
        if (nr >= rMin && nr <= rMax && nc >= 0 && nc < 9 && board[(r + ed[2]) * 9 + (c + ed[3])] === 0) {
          const to = nr * 9 + nc;
          const t = board[to];
          if ((t === 0 && !capturesOnly) || (t !== 0 && !sameSide(t, side))) moves.push((idx << 8) | to);
        }
      }
    } else if (absP === 4) {
      // Horse
      for (let d = 0; d < 8; d++) {
        const hj = HORSE_JUMPS[d];
        const nr = r + hj[0];
        const nc = c + hj[1];
        if (nr >= 0 && nr < 10 && nc >= 0 && nc < 9 && board[(r + hj[2]) * 9 + (c + hj[3])] === 0) {
          const to = nr * 9 + nc;
          const t = board[to];
          if ((t === 0 && !capturesOnly) || (t !== 0 && !sameSide(t, side))) moves.push((idx << 8) | to);
        }
      }
    } else if (absP === 5) {
      // Rook
      for (let d = 0; d < 4; d++) {
        const dr = ORTHO_DIRS[d][0];
        const dc = ORTHO_DIRS[d][1];
        let nr = r + dr;
        let nc = c + dc;
        while (nr >= 0 && nr < 10 && nc >= 0 && nc < 9) {
          const to = nr * 9 + nc;
          const t = board[to];
          if (t === 0) {
            if (!capturesOnly) moves.push((idx << 8) | to);
          } else {
            if (!sameSide(t, side)) moves.push((idx << 8) | to);
            break;
          }
          nr += dr;
          nc += dc;
        }
      }
    } else if (absP === 6) {
      // Cannon
      for (let d = 0; d < 4; d++) {
        const dr = ORTHO_DIRS[d][0];
        const dc = ORTHO_DIRS[d][1];
        let nr = r + dr;
        let nc = c + dc;
        let jumped = false;
        while (nr >= 0 && nr < 10 && nc >= 0 && nc < 9) {
          const to = nr * 9 + nc;
          const t = board[to];
          if (!jumped) {
            if (t === 0) {
              if (!capturesOnly) moves.push((idx << 8) | to);
            } else {
              jumped = true;
            }
          } else {
            if (t !== 0) {
              if (!sameSide(t, side)) moves.push((idx << 8) | to);
              break;
            }
          }
          nr += dr;
          nc += dc;
        }
      }
    } else if (absP === 7) {
      // Pawn
      const fwd = side === 1 ? -1 : 1;
      const crossed = side === 1 ? r <= 4 : r >= 5;
      const nr = r + fwd;
      if (nr >= 0 && nr < 10) {
        const to = nr * 9 + c;
        const t = board[to];
        if ((t === 0 && !capturesOnly) || (t !== 0 && !sameSide(t, side))) moves.push((idx << 8) | to);
      }
      if (crossed) {
        if (c > 0) {
          const to = r * 9 + c - 1;
          const t = board[to];
          if ((t === 0 && !capturesOnly) || (t !== 0 && !sameSide(t, side))) moves.push((idx << 8) | to);
        }
        if (c < 8) {
          const to = r * 9 + c + 1;
          const t = board[to];
          if ((t === 0 && !capturesOnly) || (t !== 0 && !sameSide(t, side))) moves.push((idx << 8) | to);
        }
      }
    }
  }
  return moves;
}

function evaluateBoard(board: Int8Array, side: number): number {
  let redScore = 0;
  let blackScore = 0;
  let redAdvisors = 0;
  let blackAdvisors = 0;
  let redElephants = 0;
  let blackElephants = 0;
  let redRooks = 0;
  let blackRooks = 0;
  let redHorses = 0;
  let blackHorses = 0;
  let redCannons = 0;
  let blackCannons = 0;
  let totalNonKingPieces = 0;
  let redKingSq = 85;
  let blackKingSq = 4;

  for (let i = 0; i < 90; i++) {
    const p = board[i];
    if (p === 0) continue;
    if (p > 0) {
      redScore += RED_SQUARE_VALUE[p][i];
      if (p === 1) redKingSq = i;
      else {
        totalNonKingPieces++;
        if (p === 2) redAdvisors++;
        else if (p === 3) redElephants++;
        else if (p === 4) redHorses++;
        else if (p === 5) redRooks++;
        else if (p === 6) redCannons++;
      }
    } else {
      const absP = -p;
      blackScore += BLACK_SQUARE_VALUE[absP][i];
      if (absP === 1) blackKingSq = i;
      else {
        totalNonKingPieces++;
        if (absP === 2) blackAdvisors++;
        else if (absP === 3) blackElephants++;
        else if (absP === 4) blackHorses++;
        else if (absP === 5) blackRooks++;
        else if (absP === 6) blackCannons++;
      }
    }
  }

  // Phase taper: 24 in full opening, 0 in pure king+pawn endgame
  const rawPhase =
    (redRooks + blackRooks) * 4 +
    (redHorses + blackHorses) * 2 +
    (redCannons + blackCannons) * 2;
  const phase = rawPhase > 24 ? 24 : rawPhase;
  const endgameWeight = 24 - phase; // 0 (opening) .. 24 (deep endgame)

  // 1. 士相全联防加成 & 残缺士相受车炮威慑惩罚（缺士怕双车，缺相畏火炮）
  if (redAdvisors === 2 && redElephants === 2) redScore += 28;
  if (blackAdvisors === 2 && blackElephants === 2) blackScore += 28;

  if (redAdvisors < 2 && blackRooks > 0) {
    blackScore += (2 - redAdvisors) * blackRooks * 22;
  }
  if (blackAdvisors < 2 && redRooks > 0) {
    redScore += (2 - blackAdvisors) * redRooks * 22;
  }
  if (redElephants < 2 && blackCannons > 0) {
    blackScore += (2 - redElephants) * blackCannons * 16;
  }
  if (blackElephants < 2 && redCannons > 0) {
    redScore += (2 - blackElephants) * redCannons * 16;
  }

  // 2. 马炮中残局消长（马随子减而灵，炮随子少而衰；无架孤炮大幅折减）
  if (endgameWeight >= 8) {
    const horseBonus = ((endgameWeight * 32) / 24) | 0;
    const cannonPenalty = ((endgameWeight * 26) / 24) | 0;
    redScore += redHorses * horseBonus - redCannons * cannonPenalty;
    blackScore += blackHorses * horseBonus - blackCannons * cannonPenalty;

    if (totalNonKingPieces <= 3) {
      redScore -= redCannons * 46;
      blackScore -= blackCannons * 46;
    }
  }

  // 3. 残局过河高兵逼宫与老帅占中助战
  if (endgameWeight >= 10) {
    const bkRow = (blackKingSq / 9) | 0;
    const bkCol = blackKingSq % 9;
    const rkRow = (redKingSq / 9) | 0;
    const rkCol = redKingSq % 9;

    // 老帅占中路控制肋道加分
    if (rkCol === 4) redScore += 10;
    if (bkCol === 4) blackScore += 10;

    // 扫描过河兵卒与敌将曼哈顿距离（越逼近九宫核心分值越高，但沉底老兵略减）
    for (let i = 0; i < 90; i++) {
      const p = board[i];
      if (p === R_PAWN) {
        const pr = (i / 9) | 0;
        if (pr <= 4) {
          const pc = i % 9;
          const dist = Math.abs(pr - bkRow) + Math.abs(pc - bkCol);
          if (pr === 0) redScore -= 14; // 底兵无进退锐气
          else redScore += Math.max(0, 6 - dist) * 7;
        }
      } else if (p === B_PAWN) {
        const pr = (i / 9) | 0;
        if (pr >= 5) {
          const pc = i % 9;
          const dist = Math.abs(pr - rkRow) + Math.abs(pc - rkCol);
          if (pr === 9) blackScore -= 14;
          else blackScore += Math.max(0, 6 - dist) * 7;
        }
      }
    }
  } else {
    // 开中局中炮镇中加成
    if (board[7 * 9 + 4] === R_CANNON) redScore += 18;
    if (board[2 * 9 + 4] === B_CANNON) blackScore += 18;
  }

  const raw = redScore - blackScore;
  return side === 1 ? raw : -raw;
}

let searchDeadline = 0;
let searchAborted = false;
let nodeCount = 0;

function scoreMoveOrder(board: Int8Array, move: number, ttMove: number, ply: number): number {
  if (move === ttMove) return 2_000_000;
  const from = move >> 8;
  const to = move & 0xff;
  const captured = board[to];
  if (captured !== 0) {
    const attacker = board[from];
    const capVal = PIECE_VALUES[captured < 0 ? -captured : captured];
    const attVal = PIECE_VALUES[attacker < 0 ? -attacker : attacker];
    return 1_000_000 + capVal * 10 - attVal;
  }
  if (ply < 64) {
    if (move === KILLER1[ply]) return 900_000;
    if (move === KILLER2[ply]) return 800_000;
  }
  return HISTORY[from * 90 + to];
}

function orderMoves(board: Int8Array, moves: number[], ttMove: number, ply: number) {
  const len = moves.length;
  if (len <= 1) return;
  const baseOffset = (ply < 63 ? ply : 63) * 128;
  for (let i = 0; i < len; i++) {
    MOVE_SCORE_SCRATCH[baseOffset + i] = scoreMoveOrder(board, moves[i], ttMove, ply);
  }
  for (let i = 1; i < len; i++) {
    const m = moves[i];
    const s = MOVE_SCORE_SCRATCH[baseOffset + i];
    let j = i - 1;
    while (j >= 0 && MOVE_SCORE_SCRATCH[baseOffset + j] < s) {
      moves[j + 1] = moves[j];
      MOVE_SCORE_SCRATCH[baseOffset + j + 1] = MOVE_SCORE_SCRATCH[baseOffset + j];
      j--;
    }
    moves[j + 1] = m;
    MOVE_SCORE_SCRATCH[baseOffset + j + 1] = s;
  }
}

let activeMaxQDepth = 4;
let activeBypassTt = false;

function quiescence(board: Int8Array, side: number, alpha: number, beta: number, qDepth: number): number {
  nodeCount++;
  if ((nodeCount & 1023) === 0 && performance.now() > searchDeadline) {
    searchAborted = true;
    return 0;
  }

  const standPat = evaluateBoard(board, side);
  if (standPat >= beta) return beta;
  if (alpha < standPat) alpha = standPat;
  if (qDepth >= activeMaxQDepth) return alpha;

  const captures = generatePseudoMoves(board, side, true);
  orderMoves(board, captures, 0, 63);

  for (const m of captures) {
    const from = m >> 8;
    const to = m & 0xff;
    const cap = board[to];
    if ((cap < 0 ? -cap : cap) === 1) return 29000; // King captured

    const moving = board[from];
    board[to] = moving;
    board[from] = EMPTY;

    if (!isInCheck(board, side)) {
      const score = -quiescence(board, -side, -beta, -alpha, qDepth + 1);
      board[from] = moving;
      board[to] = cap;
      if (searchAborted) return 0;
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    } else {
      board[from] = moving;
      board[to] = cap;
    }
  }
  return alpha;
}

function hasMajorPieces(board: Int8Array, side: number): boolean {
  for (let i = 0; i < 90; i++) {
    const p = board[i];
    if (p === 0 || !sameSide(p, side)) continue;
    const absP = p < 0 ? -p : p;
    if (absP === 4 || absP === 5 || absP === 6) return true;
  }
  return false;
}

function alphaBeta(
  board: Int8Array,
  side: number,
  depth: number,
  alpha: number,
  beta: number,
  ply: number,
  hashHi: number,
  hashLo: number,
  allowNull = true
): number {
  nodeCount++;
  if ((nodeCount & 1023) === 0 && performance.now() > searchDeadline) {
    searchAborted = true;
    return 0;
  }

  const isPvNode = beta - alpha > 1;
  const ttProbe = activeBypassTt ? { hitSlot: -1, move: 0 } : probeTt(hashHi, hashLo);
  const ttMove = ttProbe.move;
  if (!activeBypassTt && ttProbe.hitSlot >= 0 && !isPvNode && ttDepth[ttProbe.hitSlot] >= depth) {
    const hitIdx = ttProbe.hitSlot;
    const cached = fromTtScore(ttScore[hitIdx], ply);
    const flag = ttFlag[hitIdx];
    if (flag === 1) return cached;
    if (flag === 2 && cached >= beta) return cached;
    if (flag === 3 && cached <= alpha) return cached;
  }

  if (depth <= 0) {
    if (activeMaxQDepth <= 0) {
      return evaluateBoard(board, side);
    }
    return quiescence(board, side, alpha, beta, 0);
  }

  const inCheck = isInCheck(board, side);
  const effectiveDepth = inCheck && ply < 10 ? depth + 1 : depth;

  // Null-Move Pruning (R = 2) in non-PV, non-check positions with major pieces
  if (allowNull && !isPvNode && !inCheck && effectiveDepth >= 3 && hasMajorPieces(board, side)) {
    const staticEval = evaluateBoard(board, side);
    if (staticEval >= beta) {
      const nullHi = (hashHi ^ ZOBRIST_TURN_HI) >>> 0;
      const nullLo = (hashLo ^ ZOBRIST_TURN_LO) >>> 0;
      const nullScore = -alphaBeta(
        board,
        -side,
        effectiveDepth - 3,
        -beta,
        -beta + 1,
        ply + 1,
        nullHi,
        nullLo,
        false
      );
      if (searchAborted) return 0;
      if (nullScore >= beta && nullScore < 25000) {
        return beta;
      }
    }
  }

  const moves = generatePseudoMoves(board, side, false);
  orderMoves(board, moves, ttMove, ply);

  let legalCount = 0;
  let bestMove = 0;
  let bestScore = -30000;
  const origAlpha = alpha;

  for (const m of moves) {
    const from = m >> 8;
    const to = m & 0xff;
    const moving = board[from];
    const cap = board[to];

    board[to] = moving;
    board[from] = EMPTY;

    if (isInCheck(board, side)) {
      board[from] = moving;
      board[to] = cap;
      continue;
    }
    legalCount++;

    // Update incremental hash
    const movIdx = (moving + 7) * 90;
    let nextHi = (hashHi ^ ZOBRIST_HI[movIdx + from] ^ ZOBRIST_HI[movIdx + to] ^ ZOBRIST_TURN_HI) >>> 0;
    let nextLo = (hashLo ^ ZOBRIST_LO[movIdx + from] ^ ZOBRIST_LO[movIdx + to] ^ ZOBRIST_TURN_LO) >>> 0;
    if (cap !== 0) {
      const capIdx = (cap + 7) * 90 + to;
      nextHi = (nextHi ^ ZOBRIST_HI[capIdx]) >>> 0;
      nextLo = (nextLo ^ ZOBRIST_LO[capIdx]) >>> 0;
    }

    let score: number;
    if (legalCount === 1) {
      score = -alphaBeta(board, -side, effectiveDepth - 1, -beta, -alpha, ply + 1, nextHi, nextLo, true);
    } else {
      const givesCheck = isInCheck(board, -side);
      const isKiller = ply < 64 && (m === KILLER1[ply] || m === KILLER2[ply]);
      const canReduce = effectiveDepth >= 3 && legalCount >= 4 && cap === 0 && !inCheck && !givesCheck && !isKiller;
      const reducedDepth = canReduce ? effectiveDepth - 2 : effectiveDepth - 1;

      score = -alphaBeta(board, -side, reducedDepth, -alpha - 1, -alpha, ply + 1, nextHi, nextLo, true);

      if (!searchAborted && score > alpha && canReduce) {
        score = -alphaBeta(board, -side, effectiveDepth - 1, -alpha - 1, -alpha, ply + 1, nextHi, nextLo, true);
      }
      if (!searchAborted && isPvNode && score > alpha && score < beta) {
        score = -alphaBeta(board, -side, effectiveDepth - 1, -beta, -alpha, ply + 1, nextHi, nextLo, true);
      }
    }

    board[from] = moving;
    board[to] = cap;

    if (searchAborted) return 0;

    if (score > bestScore) {
      bestScore = score;
      bestMove = m;
      if (score > alpha) {
        alpha = score;
        if (alpha >= beta) {
          if (cap === 0 && ply < 64) {
            KILLER2[ply] = KILLER1[ply];
            KILLER1[ply] = m;
            HISTORY[from * 90 + to] += depth * depth;
          }
          break;
        }
      }
    }
  }

  if (legalCount === 0) {
    // Checkmate or stalemate: both lose in Xiangqi!
    return -29000 + ply;
  }

  const outFlag = bestScore <= origAlpha ? 3 : bestScore >= beta ? 2 : 1;
  if (!activeBypassTt) {
    storeTt(hashHi, hashLo, depth, ply, bestScore, outFlag, bestMove);
  }

  return bestScore;
}

function getLegalMovesFast(board: Int8Array, side: number): number[] {
  const pseudo = generatePseudoMoves(board, side, false);
  const legal: number[] = [];
  for (const m of pseudo) {
    const from = m >> 8;
    const to = m & 0xff;
    const moving = board[from];
    const cap = board[to];
    board[to] = moving;
    board[from] = EMPTY;
    if (!isInCheck(board, side)) {
      legal.push(m);
    }
    board[from] = moving;
    board[to] = cap;
  }
  return legal;
}

function extractPv(board: Int8Array, side: number, firstMove: number, maxLen = 5): string[] {
  const clone = new Int8Array(board);
  let curSide = side;
  const pv: string[] = [];
  let curMove = firstMove;
  const seen = new Set<string>();

  for (let i = 0; i < maxLen && curMove !== 0; i++) {
    const from = curMove >> 8;
    const to = curMove & 0xff;
    const moving = clone[from];
    if (moving === 0 || !sameSide(moving, curSide)) break;
    pv.push(moveToIccs(curMove));
    clone[to] = moving;
    clone[from] = EMPTY;
    curSide = -curSide;

    const [hi, lo] = computeHash(clone, curSide);
    const key = `${hi}:${lo}`;
    if (seen.has(key)) break;
    seen.add(key);

    const probe = probeTt(hi, lo);
    if (probe.hitSlot >= 0 && probe.move !== 0) {
      curMove = probe.move;
    } else {
      break;
    }
  }
  return pv;
}

function scoreToWinRateRed(scoreCpRed: number): number {
  if (scoreCpRed > 20000) return 100;
  if (scoreCpRed < -20000) return 0;
  const pct = 100 / (1 + Math.exp(-scoreCpRed / 330));
  return Math.max(1, Math.min(99, Math.round(pct)));
}

function searchPosition(
  fen: string,
  options: { maxDepth: number; timeLimitMs: number; multiPv?: number; maxQDepth?: number; bypassTt?: boolean }
) {
  const t0 = performance.now();
  activeMaxQDepth = options.maxQDepth ?? 4;
  activeBypassTt = Boolean(options.bypassTt);
  const { board, side } = parseFenFast(fen);
  const legalMoves = getLegalMovesFast(board, side);

  if (legalMoves.length === 0) {
    const redScore = side === 1 ? -29000 : 29000;
    return {
      fen,
      depth: 0,
      nodes: 1,
      timeMs: Math.round(performance.now() - t0),
      scoreCp: redScore,
      winRateRed: scoreToWinRateRed(redScore),
      bestMoveIccs: null,
      threatMoveIccs: null,
      pvs: [],
      mateIn: 0,
    };
  }

  HISTORY.fill(0);
  KILLER1.fill(0);
  KILLER2.fill(0);
  currentTtAge = (currentTtAge + 1) & 0xff;
  if (currentTtAge === 0) currentTtAge = 1;

  nodeCount = 0;
  searchDeadline = t0 + options.timeLimitMs;
  searchAborted = false;

  const multiPv = Math.min(options.multiPv || 1, legalMoves.length);
  let completedDepth = 1;
  let rootResults: { move: number; scoreSide: number }[] = legalMoves.map((m) => ({
    move: m,
    scoreSide: 0,
  }));

  const [rootHi, rootLo] = computeHash(board, side);
  const rootProbe = activeBypassTt ? { hitSlot: -1, move: 0 } : probeTt(rootHi, rootLo);

  for (let depth = 1; depth <= options.maxDepth; depth++) {
    const iterResults: { move: number; scoreSide: number }[] = [];
    let abortedThisDepth = false;

    const ordered = rootResults.map((r) => r.move);
    if (depth === 1) {
      orderMoves(board, ordered, rootProbe.move, 0);
    }

    const prevBestScore = rootResults[0]?.scoreSide ?? 0;
    const useAspiration = multiPv === 1 && depth >= 3 && Math.abs(prevBestScore) < 20000;
    let rootCutoffAlpha = -30000;

    for (let i = 0; i < ordered.length; i++) {
      const m = ordered[i];
      const from = m >> 8;
      const to = m & 0xff;
      const moving = board[from];
      const cap = board[to];

      board[to] = moving;
      board[from] = EMPTY;

      const movIdx = (moving + 7) * 90;
      let nextHi = (rootHi ^ ZOBRIST_HI[movIdx + from] ^ ZOBRIST_HI[movIdx + to] ^ ZOBRIST_TURN_HI) >>> 0;
      let nextLo = (rootLo ^ ZOBRIST_LO[movIdx + from] ^ ZOBRIST_LO[movIdx + to] ^ ZOBRIST_TURN_LO) >>> 0;
      if (cap !== 0) {
        const capIdx = (cap + 7) * 90 + to;
        nextHi = (nextHi ^ ZOBRIST_HI[capIdx]) >>> 0;
        nextLo = (nextLo ^ ZOBRIST_LO[capIdx]) >>> 0;
      }

      let score: number;
      if (i === 0 && useAspiration) {
        const aspAlpha = prevBestScore - 48;
        const aspBeta = prevBestScore + 48;
        score = -alphaBeta(board, -side, depth - 1, -aspBeta, -aspAlpha, 1, nextHi, nextLo);
        if (!searchAborted && (score <= aspAlpha || score >= aspBeta)) {
          score = -alphaBeta(board, -side, depth - 1, -30000, 30000, 1, nextHi, nextLo);
        }
      } else if (i < multiPv) {
        score = -alphaBeta(board, -side, depth - 1, -30000, 30000, 1, nextHi, nextLo);
      } else {
        // Principal Variation Search null-window cutoff for moves outside current top-K
        score = -alphaBeta(board, -side, depth - 1, -rootCutoffAlpha - 1, -rootCutoffAlpha, 1, nextHi, nextLo);
        if (!searchAborted && score > rootCutoffAlpha) {
          score = -alphaBeta(board, -side, depth - 1, -30000, -rootCutoffAlpha, 1, nextHi, nextLo);
        }
      }

      board[from] = moving;
      board[to] = cap;

      if (searchAborted) {
        abortedThisDepth = true;
        break;
      }
      iterResults.push({ move: m, scoreSide: score });

      if (multiPv === 1) {
        if (score > rootCutoffAlpha) rootCutoffAlpha = score;
      } else if (iterResults.length >= multiPv) {
        // Maintain the K-th highest score as the Multi-PV cutoff bound
        const topScores = iterResults.map((r) => r.scoreSide).sort((a, b) => b - a);
        rootCutoffAlpha = topScores[multiPv - 1];
      }
    }

    if (abortedThisDepth) break;
    iterResults.sort((a, b) => b.scoreSide - a.scoreSide);
    rootResults = iterResults;
    completedDepth = depth;
    storeTt(rootHi, rootLo, depth, 0, rootResults[0].scoreSide, 1, rootResults[0].move);

    if (Math.abs(rootResults[0].scoreSide) > 25000) break;
  }

  const topScoreSide = rootResults[0].scoreSide;
  const topScoreRed = side === 1 ? topScoreSide : -topScoreSide;

  // Estimate opponent's immediate threat (null-move 2-ply look)
  let threatMoveIccs: string | null = null;
  if (!isInCheck(board, side)) {
    const oppMoves = getLegalMovesFast(board, -side);
    if (oppMoves.length > 0) {
      let bestThreat = 0;
      let bestThreatGain = -1;
      for (const om of oppMoves) {
        const to = om & 0xff;
        const cap = board[to];
        const capVal = cap !== 0 ? PIECE_VALUES[cap < 0 ? -cap : cap] : 0;
        const moving = board[om >> 8];
        board[to] = moving;
        board[om >> 8] = EMPTY;
        const givesCheck = isInCheck(board, side) ? 200 : 0;
        board[om >> 8] = moving;
        board[to] = cap;
        const gain = capVal + givesCheck;
        if (gain > bestThreatGain && gain >= 200) {
          bestThreatGain = gain;
          bestThreat = om;
        }
      }
      if (bestThreat !== 0) {
        threatMoveIccs = moveToIccs(bestThreat);
      }
    }
  }

  const pvs = rootResults.slice(0, multiPv).map((r, idx) => {
    const cpRed = side === 1 ? r.scoreSide : -r.scoreSide;
    return {
      rank: idx + 1,
      scoreCp: cpRed,
      winRateRed: scoreToWinRateRed(cpRed),
      movesIccs: extractPv(board, side, r.move, 5),
    };
  });

  const mateIn =
    Math.abs(topScoreSide) > 25000 ? Math.max(1, Math.ceil((29000 - Math.abs(topScoreSide)) / 2)) : null;

  return {
    fen,
    depth: completedDepth,
    nodes: nodeCount,
    timeMs: Math.round(performance.now() - t0),
    scoreCp: topScoreRed,
    winRateRed: scoreToWinRateRed(topScoreRed),
    bestMoveIccs: moveToIccs(rootResults[0].move),
    threatMoveIccs,
    pvs,
    mateIn,
    rankedMoves: rootResults.slice(0, Math.max(6, multiPv)).map((r) => ({
      iccs: moveToIccs(r.move),
      scoreSide: r.scoreSide,
    })),
  };
}

interface BotStrengthSpec {
  maxDepth: number;
  maxQDepth: number;
  timeLimitMs: number;
  multiPv: number;
  bypassTt: boolean;
  bookProb: number;
  bookMaxPly: number;
  noiseCp: number;
  blunderChance: number;
  maxSpreadCp: number;
}

function getBotStrengthSpec(rawDiff: string): BotStrengthSpec {
  const normalized =
    rawDiff === 'beginner' || rawDiff === 'novice'
      ? 'am-1'
      : rawDiff === 'intermediate' || rawDiff === 'casual' || rawDiff === 'amateur'
      ? 'am-3'
      : rawDiff === 'advanced' || rawDiff === 'club'
      ? 'am-6'
      : rawDiff === 'master' || rawDiff === 'provincial'
      ? 'am-8'
      : rawDiff === 'grandmaster'
      ? 'pro-2'
      : rawDiff === 'god-1'
      ? 'pro-1'
      : rawDiff === 'god-2'
      ? 'pro-2'
      : rawDiff === 'god-3'
      ? 'pro-3'
      : rawDiff;

  switch (normalized) {
    case 'am-1':
      return { maxDepth: 1, maxQDepth: 0, timeLimitMs: 45, multiPv: 10, bypassTt: true, bookProb: 0, bookMaxPly: 0, noiseCp: 340, blunderChance: 0.22, maxSpreadCp: 480 };
    case 'am-2':
      return { maxDepth: 1, maxQDepth: 0, timeLimitMs: 60, multiPv: 8, bypassTt: true, bookProb: 0, bookMaxPly: 0, noiseCp: 220, blunderChance: 0.14, maxSpreadCp: 340 };
    case 'am-3':
      return { maxDepth: 1, maxQDepth: 1, timeLimitMs: 80, multiPv: 6, bypassTt: true, bookProb: 0, bookMaxPly: 0, noiseCp: 145, blunderChance: 0.08, maxSpreadCp: 220 };
    case 'am-4':
      return { maxDepth: 2, maxQDepth: 1, timeLimitMs: 115, multiPv: 5, bypassTt: true, bookProb: 0.25, bookMaxPly: 2, noiseCp: 110, blunderChance: 0.05, maxSpreadCp: 165 };
    case 'am-5':
      return { maxDepth: 2, maxQDepth: 2, timeLimitMs: 155, multiPv: 4, bypassTt: true, bookProb: 0.55, bookMaxPly: 4, noiseCp: 78, blunderChance: 0.02, maxSpreadCp: 115 };
    case 'am-6':
      return { maxDepth: 3, maxQDepth: 2, timeLimitMs: 220, multiPv: 4, bypassTt: false, bookProb: 0.78, bookMaxPly: 6, noiseCp: 50, blunderChance: 0, maxSpreadCp: 75 };
    case 'am-7':
      return { maxDepth: 3, maxQDepth: 3, timeLimitMs: 290, multiPv: 3, bypassTt: false, bookProb: 0.9, bookMaxPly: 8, noiseCp: 30, blunderChance: 0, maxSpreadCp: 45 };
    case 'am-8':
      return { maxDepth: 4, maxQDepth: 4, timeLimitMs: 390, multiPv: 3, bypassTt: false, bookProb: 1.0, bookMaxPly: 10, noiseCp: 16, blunderChance: 0, maxSpreadCp: 24 };
    case 'am-9':
      return { maxDepth: 4, maxQDepth: 4, timeLimitMs: 490, multiPv: 2, bypassTt: false, bookProb: 1.0, bookMaxPly: 12, noiseCp: 8, blunderChance: 0, maxSpreadCp: 12 };
    case 'pro-1':
      return { maxDepth: 5, maxQDepth: 4, timeLimitMs: 610, multiPv: 2, bypassTt: false, bookProb: 1.0, bookMaxPly: 16, noiseCp: 4, blunderChance: 0, maxSpreadCp: 6 };
    case 'pro-2':
      return { maxDepth: 5, maxQDepth: 4, timeLimitMs: 780, multiPv: 1, bypassTt: false, bookProb: 1.0, bookMaxPly: 20, noiseCp: 0, blunderChance: 0, maxSpreadCp: 0 };
    case 'pro-3':
      return { maxDepth: 6, maxQDepth: 4, timeLimitMs: 1050, multiPv: 1, bypassTt: false, bookProb: 1.0, bookMaxPly: 24, noiseCp: 0, blunderChance: 0, maxSpreadCp: 0 };
    default:
      return { maxDepth: 1, maxQDepth: 1, timeLimitMs: 80, multiPv: 6, bypassTt: true, bookProb: 0, bookMaxPly: 0, noiseCp: 145, blunderChance: 0.08, maxSpreadCp: 220 };
  }
}

self.onmessage = (e: MessageEvent) => {
  const msg = e.data;
  if (!msg || !msg.type) return;

  if (msg.type === 'analyze') {
    const res = searchPosition(msg.fen, {
      maxDepth: msg.maxDepth ?? 4,
      timeLimitMs: msg.timeLimitMs ?? 450,
      multiPv: msg.multiPv ?? 3,
    });
    self.postMessage({ type: 'analyzeResult', requestId: msg.requestId, result: res });
  } else if (msg.type === 'playMove') {
    const diff = msg.difficulty as string;
    const spec = getBotStrengthSpec(diff);
    const recentFens: string[] = Array.isArray(msg.recentFens) ? msg.recentFens : [];

    // 优先查紧凑开局库（按 12 级棋力决定采用率与覆盖深度）
    const { board: rootBoardForBook, side: rootSideForBook } = parseFenFast(msg.fen);
    const [bookHi, bookLo] = computeHash(rootBoardForBook, rootSideForBook);
    const bookEntry = BOOK_MAP.get(`${bookHi}:${bookLo}`);
    if (bookEntry && bookEntry.moves.length > 0 && spec.bookProb > 0) {
      const allowBook =
        bookEntry.ply < spec.bookMaxPly && (spec.bookProb >= 1 || Math.random() < spec.bookProb);

      if (allowBook) {
        const recentKeys = new Set<string>();
        for (const rf of recentFens) {
          const parsedRf = parseFenFast(rf);
          const [rHi, rLo] = computeHash(parsedRf.board, parsedRf.side);
          recentKeys.add(`${rHi}:${rLo}`);
        }
        const files = 'abcdefghi';
        const candidates = bookEntry.moves.filter((iccs) => {
          const fc = files.indexOf(iccs[0]);
          const fr = 9 - Number(iccs[1]);
          const tc = files.indexOf(iccs[2]);
          const tr = 9 - Number(iccs[3]);
          const fromIdx = fr * 9 + fc;
          const toIdx = tr * 9 + tc;
          const moving = rootBoardForBook[fromIdx];
          if (!sameSide(moving, rootSideForBook)) return false;
          const cap = rootBoardForBook[toIdx];
          if (cap !== 0 && sameSide(cap, rootSideForBook)) return false;
          rootBoardForBook[toIdx] = moving;
          rootBoardForBook[fromIdx] = EMPTY;
          const illegal = isInCheck(rootBoardForBook, rootSideForBook);
          const [nHi, nLo] = computeHash(rootBoardForBook, -rootSideForBook);
          rootBoardForBook[fromIdx] = moving;
          rootBoardForBook[toIdx] = cap;
          return !illegal && !recentKeys.has(`${nHi}:${nLo}`);
        });

        if (candidates.length > 0) {
          const picked = candidates[Math.floor(Math.random() * candidates.length)];
          const staticScoreRed = evaluateBoard(rootBoardForBook, 1);
          self.postMessage({
            type: 'playMoveResult',
            requestId: msg.requestId,
            iccs: picked,
            scoreCp: staticScoreRed,
            fromBook: true,
          });
          return;
        }
      }
    }

    const res = searchPosition(msg.fen, {
      maxDepth: spec.maxDepth,
      maxQDepth: spec.maxQDepth,
      timeLimitMs: spec.timeLimitMs,
      multiPv: spec.multiPv,
      bypassTt: spec.bypassTt,
    });
    let ranked = res.rankedMoves || [];

    // 若近期存在重复局面，评估每个候选着法是否会触发长将/循环判负或丢优势和棋
    if (recentFens.length >= 2 && ranked.length > 1) {
      const repCountMap = new Map<string, number>();
      for (const rf of recentFens) {
        const parsedRf = parseFenFast(rf);
        const [rHi, rLo] = computeHash(parsedRf.board, parsedRf.side);
        const key = `${rHi}:${rLo}`;
        repCountMap.set(key, (repCountMap.get(key) || 0) + 1);
      }

      const { board: rootBoard, side: rootSide } = parseFenFast(msg.fen);
      ranked = ranked
        .map((r) => {
          const files = 'abcdefghi';
          const fc = files.indexOf(r.iccs[0]);
          const fr = 9 - Number(r.iccs[1]);
          const tc = files.indexOf(r.iccs[2]);
          const tr = 9 - Number(r.iccs[3]);
          const fromIdx = fr * 9 + fc;
          const toIdx = tr * 9 + tc;
          const moving = rootBoard[fromIdx];
          const cap = rootBoard[toIdx];
          rootBoard[toIdx] = moving;
          rootBoard[fromIdx] = EMPTY;

          const givesCheck = isInCheck(rootBoard, -rootSide);
          const [nHi, nLo] = computeHash(rootBoard, -rootSide);
          const occ = repCountMap.get(`${nHi}:${nLo}`) || 0;

          rootBoard[fromIdx] = moving;
          rootBoard[toIdx] = cap;

          let adjusted = r.scoreSide;
          if (occ >= 2) {
            if (givesCheck) adjusted -= 25000;
            else if (r.scoreSide > 20) adjusted -= 420;
          } else if (occ === 1 && givesCheck && r.scoreSide > -120) {
            adjusted -= 95;
          }
          return { iccs: r.iccs, scoreSide: adjusted };
        })
        .sort((a, b) => b.scoreSide - a.scoreSide);
    }

    let chosenIccs = ranked[0]?.iccs || res.bestMoveIccs;

    if (ranked.length > 1 && (spec.noiseCp > 0 || spec.maxSpreadCp > 0)) {
      const bestScore = ranked[0].scoreSide;
      // 高段位出现绝杀时不失手；低段位在普通局面下引入拟人评估波动与偶发漏着
      const isForcedMateWin = bestScore >= 24000 && spec.noiseCp <= 120;
      if (!isForcedMateWin) {
        if (spec.blunderChance > 0 && ranked.length >= 3 && Math.random() < spec.blunderChance) {
          const nonSuicide = ranked.filter((r) => r.scoreSide > -20000);
          const blunderPool = nonSuicide.slice(1, Math.min(nonSuicide.length, Math.max(4, spec.multiPv)));
          if (blunderPool.length > 0) {
            chosenIccs = blunderPool[Math.floor(Math.random() * blunderPool.length)].iccs;
          }
        } else {
          const eligible = ranked.filter(
            (r) => r.scoreSide > -20000 && bestScore - r.scoreSide <= spec.maxSpreadCp
          );
          const pool = eligible.length > 0 ? eligible : [ranked[0]];
          let bestNoisy = -Infinity;
          for (const item of pool) {
            const jitter = (Math.random() * 2 - 1) * spec.noiseCp;
            const noisyScore = item.scoreSide + jitter;
            if (noisyScore > bestNoisy) {
              bestNoisy = noisyScore;
              chosenIccs = item.iccs;
            }
          }
        }
      }
    }

    self.postMessage({
      type: 'playMoveResult',
      requestId: msg.requestId,
      iccs: chosenIccs,
      scoreCp: res.scoreCp,
      fromBook: false,
    });
  } else if (msg.type === 'reviewGame') {
    const fens: string[] = msg.fens || [];
    const results: { plyIndex: number; scoreCp: number; winRateRed: number; bestMoveIccs: string | null }[] = [];

    // Stage 1: Fast full-game baseline scan
    for (let i = 0; i < fens.length; i++) {
      const res = searchPosition(fens[i], { maxDepth: 3, timeLimitMs: 70, multiPv: 1 });
      results.push({
        plyIndex: i,
        scoreCp: res.scoreCp,
        winRateRed: res.winRateRed,
        bestMoveIccs: res.bestMoveIccs,
      });
      self.postMessage({
        type: 'reviewProgress',
        requestId: msg.requestId,
        completed: i + 1,
        total: fens.length,
      });
    }

    // Stage 2: Deep verification pass on top critical swing positions (|Δcp| >= 130)
    const swingPairs: { idx: number; swing: number }[] = [];
    for (let i = 1; i < results.length; i++) {
      const prevCp = results[i - 1].scoreCp;
      const curCp = results[i].scoreCp;
      if (Math.abs(prevCp) > 24000 && Math.abs(curCp) > 24000) continue;
      const swing = Math.abs(curCp - prevCp);
      if (swing >= 130) {
        swingPairs.push({ idx: i, swing });
      }
    }
    swingPairs.sort((a, b) => b.swing - a.swing);

    const deepTargets = new Set<number>();
    for (const sp of swingPairs.slice(0, 5)) {
      deepTargets.add(sp.idx - 1);
      deepTargets.add(sp.idx);
    }

    const deepList = Array.from(deepTargets).sort((a, b) => a - b);
    if (deepList.length > 0) {
      const grandTotal = fens.length + deepList.length;
      for (let k = 0; k < deepList.length; k++) {
        const plyIdx = deepList[k];
        const deepRes = searchPosition(fens[plyIdx], { maxDepth: 5, timeLimitMs: 180, multiPv: 1 });
        results[plyIdx] = {
          plyIndex: plyIdx,
          scoreCp: deepRes.scoreCp,
          winRateRed: deepRes.winRateRed,
          bestMoveIccs: deepRes.bestMoveIccs,
        };
        self.postMessage({
          type: 'reviewProgress',
          requestId: msg.requestId,
          completed: fens.length + k + 1,
          total: grandTotal,
        });
      }
    }

    self.postMessage({
      type: 'reviewResult',
      requestId: msg.requestId,
      results,
    });
  }
};
