import { Camp, GameEndState, HandicapMode, MoveRepetitionTag, Piece, PieceType, RepetitionActionType } from '../types/xiangqi';

export const STANDARD_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

export const PIECE_LABELS: Record<Camp, Record<PieceType, string>> = {
  red: {
    general: '帥',
    advisor: '仕',
    elephant: '相',
    horse: '傌',
    rook: '俥',
    cannon: '炮',
    pawn: '兵',
  },
  black: {
    general: '將',
    advisor: '士',
    elephant: '象',
    horse: '馬',
    rook: '車',
    cannon: '砲',
    pawn: '卒',
  },
};

export const PIECE_LIMITS: Record<PieceType, number> = {
  general: 1,
  advisor: 2,
  elephant: 2,
  horse: 2,
  rook: 2,
  cannon: 2,
  pawn: 5,
};

const FEN_CHAR_MAP: Record<string, { camp: Camp; type: PieceType }> = {
  K: { camp: 'red', type: 'general' },
  A: { camp: 'red', type: 'advisor' },
  B: { camp: 'red', type: 'elephant' },
  E: { camp: 'red', type: 'elephant' },
  N: { camp: 'red', type: 'horse' },
  H: { camp: 'red', type: 'horse' },
  R: { camp: 'red', type: 'rook' },
  C: { camp: 'red', type: 'cannon' },
  P: { camp: 'red', type: 'pawn' },
  k: { camp: 'black', type: 'general' },
  a: { camp: 'black', type: 'advisor' },
  b: { camp: 'black', type: 'elephant' },
  e: { camp: 'black', type: 'elephant' },
  n: { camp: 'black', type: 'horse' },
  h: { camp: 'black', type: 'horse' },
  r: { camp: 'black', type: 'rook' },
  c: { camp: 'black', type: 'cannon' },
  p: { camp: 'black', type: 'pawn' },
};

const PIECE_TO_FEN: Record<Camp, Record<PieceType, string>> = {
  red: {
    general: 'K',
    advisor: 'A',
    elephant: 'B',
    horse: 'N',
    rook: 'R',
    cannon: 'C',
    pawn: 'P',
  },
  black: {
    general: 'k',
    advisor: 'a',
    elephant: 'b',
    horse: 'n',
    rook: 'r',
    cannon: 'c',
    pawn: 'p',
  },
};

const RED_CHINESE_NUMS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const BLACK_ARABIC_NUMS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export type BoardMatrix = (Piece | null)[][];

export function createEmptyBoard(): BoardMatrix {
  return Array.from({ length: 10 }, () => Array<Piece | null>(9).fill(null));
}

export function piecesToBoard(pieces: Piece[]): BoardMatrix {
  const board = createEmptyBoard();
  for (const p of pieces) {
    if (p.row >= 0 && p.row < 10 && p.col >= 0 && p.col < 9) {
      board[p.row][p.col] = { ...p };
    }
  }
  return board;
}

export function boardToPieces(board: BoardMatrix): Piece[] {
  const res: Piece[] = [];
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 9; c++) {
      const p = board[r][c];
      if (p) res.push({ ...p, row: r, col: c });
    }
  }
  return res;
}

export function cloneBoard(board: BoardMatrix): BoardMatrix {
  return board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

interface CachedFenResult {
  board: BoardMatrix;
  pieces: Piece[];
  turn: Camp;
  halfmove: number;
  fullmove: number;
}

const FEN_PARSE_CACHE = new Map<string, CachedFenResult>();
const MAX_FEN_CACHE_SIZE = 256;

export function parseFen(fen: string): {
  board: BoardMatrix;
  pieces: Piece[];
  turn: Camp;
  halfmove: number;
  fullmove: number;
  error?: string;
} {
  const trimmed = fen.trim();
  const cached = FEN_PARSE_CACHE.get(trimmed);
  if (cached) {
    const pieces = cached.pieces.map((p) => ({ ...p }));
    const board = createEmptyBoard();
    for (const p of pieces) {
      board[p.row][p.col] = p;
    }
    return {
      board,
      pieces,
      turn: cached.turn,
      halfmove: cached.halfmove,
      fullmove: cached.fullmove,
    };
  }

  const parts = trimmed.split(/\s+/);
  if (parts.length === 0 || !parts[0]) {
    return { board: createEmptyBoard(), pieces: [], turn: 'red', halfmove: 0, fullmove: 1, error: 'FEN 字符串为空' };
  }
  const rows = parts[0].split('/');
  if (rows.length !== 10) {
    return {
      board: createEmptyBoard(),
      pieces: [],
      turn: 'red',
      halfmove: 0,
      fullmove: 1,
      error: `FEN 棋盘行数应为 10 行，当前为 ${rows.length} 行`,
    };
  }

  const board = createEmptyBoard();
  const pieces: Piece[] = [];
  let idSeq = 1;

  for (let r = 0; r < 10; r++) {
    let c = 0;
    for (const ch of rows[r]) {
      if (ch >= '1' && ch <= '9') {
        c += Number(ch);
      } else {
        const info = FEN_CHAR_MAP[ch];
        if (!info) {
          return {
            board: createEmptyBoard(),
            pieces: [],
            turn: 'red',
            halfmove: 0,
            fullmove: 1,
            error: `FEN 第 ${r + 1} 行包含非法字符 "${ch}"`,
          };
        }
        if (c >= 9) {
          return {
            board: createEmptyBoard(),
            pieces: [],
            turn: 'red',
            halfmove: 0,
            fullmove: 1,
            error: `FEN 第 ${r + 1} 行列数超过 9 列`,
          };
        }
        const piece: Piece = {
          id: `${info.camp[0]}${info.type[0]}${idSeq++}`,
          camp: info.camp,
          type: info.type,
          row: r,
          col: c,
        };
        board[r][c] = piece;
        pieces.push(piece);
        c++;
      }
    }
    if (c !== 9) {
      return {
        board: createEmptyBoard(),
        pieces: [],
        turn: 'red',
        halfmove: 0,
        fullmove: 1,
        error: `FEN 第 ${r + 1} 行列数不足 9 列（当前 ${c} 列）`,
      };
    }
  }

  const turnStr = (parts[1] || 'w').toLowerCase();
  const turn: Camp = turnStr === 'b' ? 'black' : 'red';
  const halfmove = Math.max(0, Number.parseInt(parts[4] || '0', 10) || 0);
  const fullmove = Math.max(1, Number.parseInt(parts[5] || '1', 10) || 1);

  if (FEN_PARSE_CACHE.size >= MAX_FEN_CACHE_SIZE) {
    const oldestKey = FEN_PARSE_CACHE.keys().next().value;
    if (oldestKey !== undefined) {
      FEN_PARSE_CACHE.delete(oldestKey);
    }
  }
  const snapPieces = pieces.map((p) => ({ ...p }));
  const snapBoard = createEmptyBoard();
  for (const p of snapPieces) {
    snapBoard[p.row][p.col] = p;
  }
  FEN_PARSE_CACHE.set(trimmed, {
    board: snapBoard,
    pieces: snapPieces,
    turn,
    halfmove,
    fullmove,
  });

  return { board, pieces, turn, halfmove, fullmove };
}

export function serializeFen(board: BoardMatrix, turn: Camp, halfmove = 0, fullmove = 1): string {
  const rows: string[] = [];
  for (let r = 0; r < 10; r++) {
    let rowStr = '';
    let empty = 0;
    for (let c = 0; c < 9; c++) {
      const p = board[r][c];
      if (!p) {
        empty++;
      } else {
        if (empty > 0) {
          rowStr += String(empty);
          empty = 0;
        }
        rowStr += PIECE_TO_FEN[p.camp][p.type];
      }
    }
    if (empty > 0) rowStr += String(empty);
    rows.push(rowStr);
  }
  return `${rows.join('/')} ${turn === 'red' ? 'w' : 'b'} - - ${halfmove} ${fullmove}`;
}

export function createInitialBoardForHandicap(
  handicap: HandicapMode,
  concededBy: Camp = 'black'
): { board: BoardMatrix; turn: Camp } {
  const parsed = parseFen(STANDARD_FEN);
  const board = parsed.board;
  let turn: Camp = 'red';

  if (handicap === 'yield-first') {
    turn = 'black';
  } else if (handicap === 'left-horse') {
    if (concededBy === 'black') {
      board[0][7] = null; // Black's left horse (file 8 / col 7 from Black's seat)
    } else {
      board[9][1] = null; // Red's left horse (file 8 / col 1 from Red's seat)
    }
  } else if (handicap === 'double-horse') {
    if (concededBy === 'black') {
      board[0][1] = null;
      board[0][7] = null;
    } else {
      board[9][1] = null;
      board[9][7] = null;
    }
  }
  return { board, turn };
}

export function coordsToIccs(fromRow: number, fromCol: number, toRow: number, toCol: number): string {
  const files = 'abcdefghi';
  return `${files[fromCol]}${9 - fromRow}${files[toCol]}${9 - toRow}`;
}

export function iccsToCoords(iccs: string): {
  fromRow: number;
  fromCol: number;
  toRow: number;
  toCol: number;
} | null {
  const s = iccs.trim().toLowerCase();
  if (!/^[a-i][0-9][a-i][0-9]$/.test(s)) return null;
  const files = 'abcdefghi';
  return {
    fromCol: files.indexOf(s[0]),
    fromRow: 9 - Number(s[1]),
    toCol: files.indexOf(s[2]),
    toRow: 9 - Number(s[3]),
  };
}

export function findGeneral(board: BoardMatrix, camp: Camp): { row: number; col: number } | null {
  const rStart = camp === 'red' ? 7 : 0;
  const rEnd = camp === 'red' ? 9 : 2;
  for (let r = rStart; r <= rEnd; r++) {
    for (let c = 3; c <= 5; c++) {
      const p = board[r][c];
      if (p && p.camp === camp && p.type === 'general') {
        return { row: r, col: c };
      }
    }
  }
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 9; c++) {
      const p = board[r][c];
      if (p && p.camp === camp && p.type === 'general') {
        return { row: r, col: c };
      }
    }
  }
  return null;
}

export function areGeneralsFacing(board: BoardMatrix): boolean {
  const redG = findGeneral(board, 'red');
  const blackG = findGeneral(board, 'black');
  if (!redG || !blackG || redG.col !== blackG.col) return false;
  const col = redG.col;
  const minR = Math.min(redG.row, blackG.row);
  const maxR = Math.max(redG.row, blackG.row);
  for (let r = minR + 1; r < maxR; r++) {
    if (board[r][col]) return false;
  }
  return true;
}

function generatePseudoMovesForPiece(board: BoardMatrix, row: number, col: number): { toRow: number; toCol: number }[] {
  const piece = board[row][col];
  if (!piece) return [];
  const moves: { toRow: number; toCol: number }[] = [];
  const { camp, type } = piece;

  const canLand = (r: number, c: number) => {
    if (r < 0 || r > 9 || c < 0 || c > 8) return false;
    const target = board[r][c];
    return !target || target.camp !== camp;
  };

  if (type === 'general') {
    const rMin = camp === 'red' ? 7 : 0;
    const rMax = camp === 'red' ? 9 : 2;
    const dirs = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ];
    for (const [dr, dc] of dirs) {
      const nr = row + dr;
      const nc = col + dc;
      if (nr >= rMin && nr <= rMax && nc >= 3 && nc <= 5 && canLand(nr, nc)) {
        moves.push({ toRow: nr, toCol: nc });
      }
    }
  } else if (type === 'advisor') {
    const rMin = camp === 'red' ? 7 : 0;
    const rMax = camp === 'red' ? 9 : 2;
    const dirs = [
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ];
    for (const [dr, dc] of dirs) {
      const nr = row + dr;
      const nc = col + dc;
      if (nr >= rMin && nr <= rMax && nc >= 3 && nc <= 5 && canLand(nr, nc)) {
        moves.push({ toRow: nr, toCol: nc });
      }
    }
  } else if (type === 'elephant') {
    const rMin = camp === 'red' ? 5 : 0;
    const rMax = camp === 'red' ? 9 : 4;
    const dirs = [
      [-2, -2, -1, -1],
      [-2, 2, -1, 1],
      [2, -2, 1, -1],
      [2, 2, 1, 1],
    ];
    for (const [dr, dc, er, ec] of dirs) {
      const nr = row + dr;
      const nc = col + dc;
      if (nr >= rMin && nr <= rMax && nc >= 0 && nc <= 8 && !board[row + er][col + ec] && canLand(nr, nc)) {
        moves.push({ toRow: nr, toCol: nc });
      }
    }
  } else if (type === 'horse') {
    const jumps = [
      [-2, -1, -1, 0],
      [-2, 1, -1, 0],
      [2, -1, 1, 0],
      [2, 1, 1, 0],
      [-1, -2, 0, -1],
      [1, -2, 0, -1],
      [-1, 2, 0, 1],
      [1, 2, 0, 1],
    ];
    for (const [dr, dc, lr, lc] of jumps) {
      const nr = row + dr;
      const nc = col + dc;
      const legR = row + lr;
      const legC = col + lc;
      if (nr >= 0 && nr <= 9 && nc >= 0 && nc <= 8 && !board[legR][legC] && canLand(nr, nc)) {
        moves.push({ toRow: nr, toCol: nc });
      }
    }
  } else if (type === 'rook') {
    const dirs = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ];
    for (const [dr, dc] of dirs) {
      let nr = row + dr;
      let nc = col + dc;
      while (nr >= 0 && nr <= 9 && nc >= 0 && nc <= 8) {
        const target = board[nr][nc];
        if (!target) {
          moves.push({ toRow: nr, toCol: nc });
        } else {
          if (target.camp !== camp) moves.push({ toRow: nr, toCol: nc });
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
  } else if (type === 'cannon') {
    const dirs = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ];
    for (const [dr, dc] of dirs) {
      let nr = row + dr;
      let nc = col + dc;
      let jumped = false;
      while (nr >= 0 && nr <= 9 && nc >= 0 && nc <= 8) {
        const target = board[nr][nc];
        if (!jumped) {
          if (!target) {
            moves.push({ toRow: nr, toCol: nc });
          } else {
            jumped = true;
          }
        } else {
          if (target) {
            if (target.camp !== camp) moves.push({ toRow: nr, toCol: nc });
            break;
          }
        }
        nr += dr;
        nc += dc;
      }
    }
  } else if (type === 'pawn') {
    const forward = camp === 'red' ? -1 : 1;
    const crossedRiver = camp === 'red' ? row <= 4 : row >= 5;
    if (canLand(row + forward, col)) {
      moves.push({ toRow: row + forward, toCol: col });
    }
    if (crossedRiver) {
      if (canLand(row, col - 1)) moves.push({ toRow: row, toCol: col - 1 });
      if (canLand(row, col + 1)) moves.push({ toRow: row, toCol: col + 1 });
    }
  }

  return moves;
}

export function isCampInCheck(board: BoardMatrix, camp: Camp): boolean {
  const gen = findGeneral(board, camp);
  if (!gen) return true;
  if (areGeneralsFacing(board)) return true;
  const enemy: Camp = camp === 'red' ? 'black' : 'red';
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 9; c++) {
      const p = board[r][c];
      if (p && p.camp === enemy) {
        const attacks = generatePseudoMovesForPiece(board, r, c);
        if (attacks.some((m) => m.toRow === gen.row && m.toCol === gen.col)) {
          return true;
        }
      }
    }
  }
  return false;
}

export function applyMoveOnBoard(
  board: BoardMatrix,
  fromRow: number,
  fromCol: number,
  toRow: number,
  toCol: number
): { nextBoard: BoardMatrix; captured: Piece | null } {
  const nextBoard = cloneBoard(board);
  const moving = nextBoard[fromRow][fromCol];
  const captured = nextBoard[toRow][toCol];
  if (moving) {
    nextBoard[toRow][toCol] = { ...moving, row: toRow, col: toCol };
  }
  nextBoard[fromRow][fromCol] = null;
  return { nextBoard, captured };
}

export function getLegalMovesForSquare(board: BoardMatrix, row: number, col: number): { toRow: number; toCol: number }[] {
  const piece = board[row][col];
  if (!piece) return [];
  const pseudo = generatePseudoMovesForPiece(board, row, col);
  return pseudo.filter((m) => {
    const { nextBoard } = applyMoveOnBoard(board, row, col, m.toRow, m.toCol);
    return !isCampInCheck(nextBoard, piece.camp);
  });
}

export function getAllLegalMoves(
  board: BoardMatrix,
  camp: Camp
): { fromRow: number; fromCol: number; toRow: number; toCol: number }[] {
  const res: { fromRow: number; fromCol: number; toRow: number; toCol: number }[] = [];
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 9; c++) {
      const p = board[r][c];
      if (p && p.camp === camp) {
        const targets = getLegalMovesForSquare(board, r, c);
        for (const t of targets) {
          res.push({ fromRow: r, fromCol: c, toRow: t.toRow, toCol: t.toCol });
        }
      }
    }
  }
  return res;
}

export function formatChineseMove(
  board: BoardMatrix,
  fromRow: number,
  fromCol: number,
  toRow: number,
  toCol: number
): string {
  const piece = board[fromRow][fromCol];
  if (!piece) return coordsToIccs(fromRow, fromCol, toRow, toCol);

  const { camp, type } = piece;
  const label = PIECE_LABELS[camp][type];
  const fileNames = camp === 'red' ? RED_CHINESE_NUMS : BLACK_ARABIC_NUMS;
  const fromFile = camp === 'red' ? fileNames[8 - fromCol] : fileNames[fromCol];
  const toFile = camp === 'red' ? fileNames[8 - toCol] : fileNames[toCol];

  // Check identical pieces on same file
  const sameFileRows: number[] = [];
  for (let r = 0; r < 10; r++) {
    const p = board[r][fromCol];
    if (p && p.camp === camp && p.type === type) {
      sameFileRows.push(r);
    }
  }
  // Order from front (enemy side) to back (own side)
  sameFileRows.sort((a, b) => (camp === 'red' ? a - b : b - a));

  let prefix = `${label}${fromFile}`;
  if (sameFileRows.length === 2) {
    const idx = sameFileRows.indexOf(fromRow);
    prefix = `${idx === 0 ? '前' : '后'}${label}`;
  } else if (sameFileRows.length >= 3) {
    const idx = sameFileRows.indexOf(fromRow);
    if (idx === 0) prefix = `前${label}`;
    else if (idx === sameFileRows.length - 1) prefix = `后${label}`;
    else if (sameFileRows.length === 3) prefix = `中${label}`;
    else prefix = `${RED_CHINESE_NUMS[idx]}${label}`;
  }

  let dir = '平';
  let suffix = toFile;
  if (toRow !== fromRow) {
    const isForward = camp === 'red' ? toRow < fromRow : toRow > fromRow;
    dir = isForward ? '进' : '退';
    if (type === 'general' || type === 'rook' || type === 'cannon' || type === 'pawn') {
      const dist = Math.abs(toRow - fromRow);
      suffix = camp === 'red' ? RED_CHINESE_NUMS[dist - 1] : BLACK_ARABIC_NUMS[dist - 1];
    } else {
      suffix = toFile;
    }
  }

  return `${prefix}${dir}${suffix}`;
}

export function parseChineseMove(
  board: BoardMatrix,
  camp: Camp,
  token: string
): { fromRow: number; fromCol: number; toRow: number; toCol: number } | null {
  const clean = token.trim().replace(/[+#!?]+$/g, '');
  if (!clean) return null;

  // Check if ICCS directly
  const iccsDirect = iccsToCoords(clean);
  if (iccsDirect) {
    const p = board[iccsDirect.fromRow][iccsDirect.fromCol];
    if (p && p.camp === camp) {
      const legal = getLegalMovesForSquare(board, iccsDirect.fromRow, iccsDirect.fromCol);
      if (legal.some((m) => m.toRow === iccsDirect.toRow && m.toCol === iccsDirect.toCol)) {
        return iccsDirect;
      }
    }
  }

  // Normalize character variants to compare against formatChineseMove
  const normalize = (s: string) =>
    s
      .replace(/帅/g, '帥')
      .replace(/将/g, '將')
      .replace(/马/g, '馬')
      .replace(/傌/g, '馬')
      .replace(/车/g, '車')
      .replace(/俥/g, '車')
      .replace(/砲/g, '炮')
      .replace(/１/g, '1')
      .replace(/２/g, '2')
      .replace(/３/g, '3')
      .replace(/４/g, '4')
      .replace(/５/g, '5')
      .replace(/６/g, '6')
      .replace(/７/g, '7')
      .replace(/８/g, '8')
      .replace(/９/g, '9')
      .replace(/仕/g, '士')
      .replace(/相/g, '象')
      .replace(/兵/g, '卒');

  const normTarget = normalize(clean);
  const allMoves = getAllLegalMoves(board, camp);
  for (const m of allMoves) {
    const formatted = formatChineseMove(board, m.fromRow, m.fromCol, m.toRow, m.toCol);
    if (normalize(formatted) === normTarget) {
      return m;
    }
  }
  return null;
}

export function hasAttackingPieces(board: BoardMatrix): boolean {
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 9; c++) {
      const p = board[r][c];
      if (!p) continue;
      if (p.type === 'rook' || p.type === 'cannon' || p.type === 'horse' || p.type === 'pawn') {
        return true;
      }
    }
  }
  return false;
}

const AXF_PIECE_WEIGHTS: Record<PieceType, number> = {
  general: 10000,
  rook: 900,
  cannon: 450,
  horse: 420,
  advisor: 200,
  elephant: 200,
  pawn: 100,
};

function getAxfPieceValue(p: Piece): number {
  if (p.type === 'pawn') {
    const crossed = p.camp === 'red' ? p.row <= 4 : p.row >= 5;
    return crossed ? 200 : 100;
  }
  return AXF_PIECE_WEIGHTS[p.type];
}

function canPieceLegallyAttackSquare(
  board: BoardMatrix,
  attRow: number,
  attCol: number,
  targetRow: number,
  targetCol: number
): boolean {
  const piece = board[attRow][attCol];
  if (!piece) return false;
  const pseudo = generatePseudoMovesForPiece(board, attRow, attCol);
  if (!pseudo.some((m) => m.toRow === targetRow && m.toCol === targetCol)) return false;
  const { nextBoard } = applyMoveOnBoard(board, attRow, attCol, targetRow, targetCol);
  return !isCampInCheck(nextBoard, piece.camp);
}

function isTargetProtectedByCamp(
  boardAfterCapture: BoardMatrix,
  defenderCamp: Camp,
  sqRow: number,
  sqCol: number
): boolean {
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 9; c++) {
      const p = boardAfterCapture[r][c];
      if (!p || p.camp !== defenderCamp) continue;
      if (canPieceLegallyAttackSquare(boardAfterCapture, r, c, sqRow, sqCol)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * 亚象联（AXF）单步战术性质分类：
 * - 'check': 照将
 * - 'chase': 真捉（排除将帅捉、未过河兵卒捉、同型主动兑子以及无赚受护兑子）
 * - 'idle' : 闲着 / 兑子
 */
export function classifyMoveRepetitionAction(
  boardBefore: BoardMatrix,
  fromRow: number,
  fromCol: number,
  toRow: number,
  toCol: number,
  boardAfter: BoardMatrix
): { action: RepetitionActionType; chasedKeys: string[] } {
  const moving = boardBefore[fromRow][fromCol];
  if (!moving) return { action: 'idle', chasedKeys: [] };

  const oppCamp: Camp = moving.camp === 'red' ? 'black' : 'red';
  if (isCampInCheck(boardAfter, oppCamp)) {
    return { action: 'check', chasedKeys: [] };
  }

  const chasedKeys: string[] = [];

  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 9; c++) {
      const att = boardAfter[r][c];
      if (!att || att.camp !== moving.camp) continue;
      // 亚象联规则：将/帅及未过河兵/卒捉子不作“捉”论
      if (att.type === 'general') continue;
      if (att.type === 'pawn') {
        const crossed = att.camp === 'red' ? r <= 4 : r >= 5;
        if (!crossed) continue;
      }

      const isMovedAttacker = r === toRow && c === toCol;
      const targets = generatePseudoMovesForPiece(boardAfter, r, c);

      for (const t of targets) {
        const tgt = boardAfter[t.toRow][t.toCol];
        if (!tgt || tgt.camp !== oppCamp) continue;
        if (tgt.type === 'general') continue;
        // 未过河兵卒不算被真捉
        if (tgt.type === 'pawn') {
          const tgtCrossed = tgt.camp === 'red' ? tgt.row <= 4 : tgt.row >= 5;
          if (!tgtCrossed) continue;
        }

        // 本步走子方刚形成的合法攻击（自身到达或闪击打开路线）
        if (!canPieceLegallyAttackSquare(boardAfter, r, c, t.toRow, t.toCol)) continue;
        if (!isMovedAttacker && canPieceLegallyAttackSquare(boardBefore, r, c, t.toRow, t.toCol)) {
          continue;
        }

        // 若是同兵种主动面对面互吃（如车对车、炮对炮、马对马），属“兑”非“捉”
        if (
          att.type === tgt.type &&
          (att.type === 'rook' || att.type === 'cannon' || att.type === 'horse') &&
          canPieceLegallyAttackSquare(boardAfter, t.toRow, t.toCol, r, c)
        ) {
          continue;
        }

        // 模拟己方吃掉目标后，对方能否合法反吃
        const { nextBoard: afterCap } = applyMoveOnBoard(boardAfter, r, c, t.toRow, t.toCol);
        const protectedTarget = isTargetProtectedByCamp(afterCap, oppCamp, t.toRow, t.toCol);

        if (!protectedTarget) {
          if (!chasedKeys.includes(tgt.id)) chasedKeys.push(tgt.id);
        } else {
          const gain = getAxfPieceValue(tgt) - getAxfPieceValue(att);
          if (gain >= 200) {
            if (!chasedKeys.includes(tgt.id)) chasedKeys.push(tgt.id);
          }
        }
      }
    }
  }

  if (chasedKeys.length > 0) {
    return { action: 'chase', chasedKeys };
  }
  return { action: 'idle', chasedKeys: [] };
}

type SideCycleVerdict = 'perpetual-check' | 'perpetual-chase' | 'perpetual-combined' | 'permitted';

function evaluateSideCycleVerdict(sideTags: MoveRepetitionTag[]): SideCycleVerdict {
  if (sideTags.length === 0) return 'permitted';
  const allCheck = sideTags.every((t) => t.action === 'check');
  if (allCheck) return 'perpetual-check';

  const allChase = sideTags.every((t) => t.action === 'chase');
  if (allChase) {
    // 若循环步中每步皆捉子（允许交替换子或连捉同子），判定为长捉
    return 'perpetual-chase';
  }

  const allCheckOrChase = sideTags.every((t) => t.action === 'check' || t.action === 'chase');
  if (allCheckOrChase) {
    return 'perpetual-combined';
  }

  return 'permitted';
}

const VERDICT_LABEL: Record<Exclude<SideCycleVerdict, 'permitted'>, string> = {
  'perpetual-check': '长将',
  'perpetual-chase': '长捉',
  'perpetual-combined': '一将一捉',
};

export function adjudicateCycleRepetition(tags: MoveRepetitionTag[]): GameEndState | null {
  if (tags.length < 5) return null;
  const last = tags[tags.length - 1];
  const occIndices: number[] = [];
  for (let i = 0; i < tags.length; i++) {
    if (tags[i].posKey === last.posKey) occIndices.push(i);
  }
  if (occIndices.length < 3) return null;

  const firstOccIdx = occIndices[occIndices.length - 3];
  const cycleSlice = tags.slice(firstOccIdx + 1);
  if (cycleSlice.length < 4) return null;

  const redVerdict = evaluateSideCycleVerdict(cycleSlice.filter((t) => t.camp === 'red'));
  const blackVerdict = evaluateSideCycleVerdict(cycleSlice.filter((t) => t.camp === 'black'));

  const redFouls = redVerdict !== 'permitted';
  const blackFouls = blackVerdict !== 'permitted';

  if (redFouls && !blackFouls) {
    return {
      winner: 'black',
      reason: redVerdict,
      label: '黑方胜',
      detail: `红方「${VERDICT_LABEL[redVerdict]}」三次循环违例，依亚象联棋规判负`,
    };
  }
  if (blackFouls && !redFouls) {
    return {
      winner: 'red',
      reason: blackVerdict,
      label: '红方胜',
      detail: `黑方「${VERDICT_LABEL[blackVerdict]}」三次循环违例，依亚象联棋规判负`,
    };
  }
  if (redFouls && blackFouls) {
    return {
      winner: 'draw',
      reason: 'draw-repetition',
      label: '和棋',
      detail: `双方「${VERDICT_LABEL[redVerdict]}对${VERDICT_LABEL[blackVerdict]}」三次循环不变，依规判和`,
    };
  }

  return {
    winner: 'draw',
    reason: 'draw-repetition',
    label: '和棋',
    detail: '双方三次重复同一局面且均无禁止着法，依亚象联棋规不变作和',
  };
}

export interface FoulWarningInfo {
  level: 'warn' | 'loss';
  label: string;
}

export function getPreMoveFoulWarnings(
  board: BoardMatrix,
  turn: Camp,
  historyTags: MoveRepetitionTag[],
  fromRow: number,
  fromCol: number,
  legalTargets: { toRow: number; toCol: number }[]
): Map<string, FoulWarningInfo> {
  const map = new Map<string, FoulWarningInfo>();
  if (historyTags.length < 2 || legalTargets.length === 0) return map;

  const oppTurn: Camp = turn === 'red' ? 'black' : 'red';

  for (const t of legalTargets) {
    const { nextBoard } = applyMoveOnBoard(board, fromRow, fromCol, t.toRow, t.toCol);
    const nextFenBoard = serializeFen(nextBoard, oppTurn, 0, 1).split(' ').slice(0, 2).join(' ');
    const actionInfo = classifyMoveRepetitionAction(board, fromRow, fromCol, t.toRow, t.toCol, nextBoard);
    if (actionInfo.action === 'idle') continue;

    const simTag: MoveRepetitionTag = {
      camp: turn,
      posKey: nextFenBoard,
      action: actionInfo.action,
      chasedKeys: actionInfo.chasedKeys,
    };
    const nextTags = [...historyTags, simTag];
    const verdict = adjudicateCycleRepetition(nextTags);

    if (verdict && verdict.winner === oppTurn) {
      const kind = actionInfo.action === 'check' ? '长将' : '长捉';
      map.set(`${t.toRow},${t.toCol}`, {
        level: 'loss',
        label: `违例判负（${kind}）`,
      });
      continue;
    }

    // 检查是否已达到第 2 次循环同形且存在持续捉/将风险
    const prevIdx = historyTags.findIndex((h) => h.posKey === nextFenBoard);
    if (prevIdx >= 0) {
      const slice = nextTags.slice(prevIdx + 1).filter((x) => x.camp === turn);
      if (slice.length > 0 && slice.every((x) => x.action !== 'idle')) {
        map.set(`${t.toRow},${t.toCol}`, {
          level: 'warn',
          label: actionInfo.action === 'check' ? '连将预警（再重复将判负）' : '连捉预警（再重复将判负）',
        });
      }
    }
  }

  return map;
}

export function hasTurnFoulRisk(
  board: BoardMatrix,
  turn: Camp,
  historyTags: MoveRepetitionTag[]
): FoulWarningInfo | null {
  if (historyTags.length < 3) return null;
  const all = getAllLegalMoves(board, turn);
  let warnHit: FoulWarningInfo | null = null;
  for (const m of all) {
    const res = getPreMoveFoulWarnings(board, turn, historyTags, m.fromRow, m.fromCol, [{ toRow: m.toRow, toCol: m.toCol }]);
    const info = res.get(`${m.toRow},${m.toCol}`);
    if (info) {
      if (info.level === 'loss') return info;
      warnHit = info;
    }
  }
  return warnHit;
}

const DISPLAY_PIECE_POINTS: Record<PieceType, number> = {
  general: 0,
  rook: 9,
  cannon: 4.5,
  horse: 4,
  advisor: 2,
  elephant: 2,
  pawn: 1,
};

export function computeCapturedAndMaterial(
  board: BoardMatrix,
  capturedMoves: { captured: Piece | null }[]
): {
  capturedByRed: Piece[];
  capturedByBlack: Piece[];
  redScore: number;
  blackScore: number;
  netRedAdvantage: number;
} {
  const capturedByRed: Piece[] = [];
  const capturedByBlack: Piece[] = [];
  for (const m of capturedMoves) {
    if (!m.captured) continue;
    if (m.captured.camp === 'black') capturedByRed.push(m.captured);
    else capturedByBlack.push(m.captured);
  }

  let redScore = 0;
  let blackScore = 0;
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 9; c++) {
      const p = board[r][c];
      if (!p) continue;
      let pts = DISPLAY_PIECE_POINTS[p.type];
      if (p.type === 'pawn') {
        const crossed = p.camp === 'red' ? r <= 4 : r >= 5;
        if (crossed) pts = 2;
      }
      if (p.camp === 'red') redScore += pts;
      else blackScore += pts;
    }
  }

  const orderScore = (p: Piece) => DISPLAY_PIECE_POINTS[p.type];
  capturedByRed.sort((a, b) => orderScore(b) - orderScore(a));
  capturedByBlack.sort((a, b) => orderScore(b) - orderScore(a));

  return {
    capturedByRed,
    capturedByBlack,
    redScore,
    blackScore,
    netRedAdvantage: Number((redScore - blackScore).toFixed(1)),
  };
}

export function evaluateBoardEndState(
  board: BoardMatrix,
  turn: Camp,
  halfmoveClock: number,
  recentTags?: MoveRepetitionTag[]
): GameEndState | null {
  const redG = findGeneral(board, 'red');
  const blackG = findGeneral(board, 'black');
  if (!redG) {
    return { winner: 'black', reason: 'checkmate', label: '黑方胜', detail: '红帅已被擒获' };
  }
  if (!blackG) {
    return { winner: 'red', reason: 'checkmate', label: '红方胜', detail: '黑将已被擒获' };
  }

  // 完整亚象联三次循环裁决（长将 / 长捉 / 一将一捉 / 双方不变作和）
  if (recentTags && recentTags.length >= 5) {
    const repEnd = adjudicateCycleRepetition(recentTags);
    if (repEnd) return repEnd;
  }

  const legal = getAllLegalMoves(board, turn);
  if (legal.length === 0) {
    const inCheck = isCampInCheck(board, turn);
    const winner: Camp = turn === 'red' ? 'black' : 'red';
    return {
      winner,
      reason: inCheck ? 'checkmate' : 'stalemate',
      label: winner === 'red' ? '红方胜' : '黑方胜',
      detail: inCheck
        ? `${turn === 'red' ? '红方' : '黑方'}被将死（绝杀）`
        : `${turn === 'red' ? '红方' : '黑方'}无子可动（困毙判负）`,
    };
  }

  if (!hasAttackingPieces(board)) {
    return {
      winner: 'draw',
      reason: 'draw-insufficient',
      label: '和棋',
      detail: '双方均无过河或进攻子力，自然和棋',
    };
  }

  if (halfmoveClock >= 120) {
    return {
      winner: 'draw',
      reason: 'draw-60-moves',
      label: '和棋',
      detail: '连续 60 回合无吃子，依规判和',
    };
  }

  return null;
}

export function isSetupPiecePlacementAllowed(
  camp: Camp,
  type: PieceType,
  row: number,
  col: number
): { allowed: boolean; reason?: string } {
  if (row < 0 || row > 9 || col < 0 || col > 8) {
    return { allowed: false, reason: '落点超出棋盘边界' };
  }
  if (type === 'general') {
    const inPalace = col >= 3 && col <= 5 && (camp === 'red' ? row >= 7 && row <= 9 : row >= 0 && row <= 2);
    return inPalace ? { allowed: true } : { allowed: false, reason: '将/帅仅可置于己方九宫内' };
  }
  if (type === 'advisor') {
    const valid =
      camp === 'red'
        ? (row === 9 && (col === 3 || col === 5)) || (row === 8 && col === 4) || (row === 7 && (col === 3 || col === 5))
        : (row === 0 && (col === 3 || col === 5)) || (row === 1 && col === 4) || (row === 2 && (col === 3 || col === 5));
    return valid ? { allowed: true } : { allowed: false, reason: '士/仕仅可置于己方九宫斜格' };
  }
  if (type === 'elephant') {
    const valid =
      camp === 'red'
        ? (row === 9 && (col === 2 || col === 6)) ||
          (row === 7 && (col === 0 || col === 4 || col === 8)) ||
          (row === 5 && (col === 2 || col === 6))
        : (row === 0 && (col === 2 || col === 6)) ||
          (row === 2 && (col === 0 || col === 4 || col === 8)) ||
          (row === 4 && (col === 2 || col === 6));
    return valid ? { allowed: true } : { allowed: false, reason: '相/象不能过河，且仅可置于七个象位' };
  }
  if (type === 'pawn') {
    if (camp === 'red') {
      if (row >= 7) return { allowed: false, reason: '红兵不可放置于底二线（第8、9行）' };
      if (row >= 5 && col % 2 !== 0) return { allowed: false, reason: '未过河红兵仅限一三五七九路' };
    } else {
      if (row <= 2) return { allowed: false, reason: '黑卒不可放置于底二线（第1、2行）' };
      if (row <= 4 && col % 2 !== 0) return { allowed: false, reason: '未过河黑卒仅限 1、3、5、7、9 路' };
    }
  }
  return { allowed: true };
}

export function validateSetupPosition(board: BoardMatrix, turn: Camp): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const redG = findGeneral(board, 'red');
  const blackG = findGeneral(board, 'black');
  if (!redG) errors.push('缺少红方「帥」');
  if (!blackG) errors.push('缺少黑方「將」');
  if (redG && blackG && areGeneralsFacing(board)) {
    errors.push('红帥与黑將不可直接照面');
  }
  const waitingCamp: Camp = turn === 'red' ? 'black' : 'red';
  if (redG && blackG && isCampInCheck(board, waitingCamp)) {
    errors.push(`当前轮到${turn === 'red' ? '红方' : '黑方'}走棋，但${waitingCamp === 'red' ? '红方' : '黑方'}已处于被将军状态`);
  }
  return { valid: errors.length === 0, errors };
}

export function parseImportText(input: string): {
  baseFen: string;
  movesIccs: string[];
  redName?: string;
  blackName?: string;
  title?: string;
  error?: string;
} {
  const text = input.trim();
  if (!text) return { baseFen: STANDARD_FEN, movesIccs: [], error: '请输入 FEN 串或 PGN 棋谱文本' };

  // Check if plain FEN
  const firstLine = text.split(/\r?\n/)[0].trim();
  if (!text.includes('[') && firstLine.includes('/') && firstLine.split('/').length === 10) {
    const parsed = parseFen(firstLine);
    if (parsed.error) return { baseFen: STANDARD_FEN, movesIccs: [], error: parsed.error };
    return { baseFen: serializeFen(parsed.board, parsed.turn, parsed.halfmove, parsed.fullmove), movesIccs: [] };
  }

  // Parse PGN headers
  const headers: Record<string, string> = {};
  const headerRegex = /^\s*\[([A-Za-z0-9_]+)\s+"([^"]*)"\]\s*$/gm;
  let match: RegExpExecArray | null;
  while ((match = headerRegex.exec(text)) !== null) {
    headers[match[1].toLowerCase()] = match[2];
  }

  let baseFen = STANDARD_FEN;
  if (headers.fen) {
    const parsedFen = parseFen(headers.fen);
    if (parsedFen.error) {
      return { baseFen: STANDARD_FEN, movesIccs: [], error: `PGN 内置 FEN 无效：${parsedFen.error}` };
    }
    baseFen = serializeFen(parsedFen.board, parsedFen.turn, parsedFen.halfmove, parsedFen.fullmove);
  }

  // Strip headers, comments {...}, ; comments, and result tokens
  let body = text
    .replace(/^\s*\[[^\]]*\]\s*$/gm, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/;[^\n]*/g, ' ')
    .replace(/\([^)]*\)/g, ' ');

  const rawTokens = body
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && !/^\d+\.+$/.test(t) && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t));

  // Strip leading move numbers attached like "1.炮二平五"
  const moveTokens = rawTokens.map((t) => t.replace(/^\d+\.+/, '')).filter(Boolean);

  const state = parseFen(baseFen);
  let board = state.board;
  let turn = state.turn;
  const movesIccs: string[] = [];

  for (let i = 0; i < moveTokens.length; i++) {
    const tok = moveTokens[i];
    const parsedMove = parseChineseMove(board, turn, tok);
    if (!parsedMove) {
      return {
        baseFen,
        movesIccs,
        error: `第 ${i + 1} 步着法「${tok}」在当前局面下不合法或无法识别`,
      };
    }
    movesIccs.push(coordsToIccs(parsedMove.fromRow, parsedMove.fromCol, parsedMove.toRow, parsedMove.toCol));
    board = applyMoveOnBoard(board, parsedMove.fromRow, parsedMove.fromCol, parsedMove.toRow, parsedMove.toCol).nextBoard;
    turn = turn === 'red' ? 'black' : 'red';
  }

  return {
    baseFen,
    movesIccs,
    redName: headers.red || headers.white,
    blackName: headers.black,
    title: headers.event || headers.title,
  };
}

export function exportPgnText(params: {
  title: string;
  redName: string;
  blackName: string;
  baseFen: string;
  moves: { notation: string; iccs: string }[];
  result?: string;
}): string {
  const lines = [
    `[Game "Chinese Chess"]`,
    `[Event "${params.title || '象棋X对局'}"]`,
    `[Red "${params.redName || '红方'}"]`,
    `[Black "${params.blackName || '黑方'}"]`,
    `[Result "${params.result || '*'}"]`,
  ];
  if (params.baseFen && params.baseFen !== STANDARD_FEN) {
    lines.push(`[FEN "${params.baseFen}"]`);
  }
  lines.push('');

  const moveParts: string[] = [];
  for (let i = 0; i < params.moves.length; i += 2) {
    const round = Math.floor(i / 2) + 1;
    const redMove = params.moves[i]?.notation || '';
    const blackMove = params.moves[i + 1]?.notation;
    if (blackMove) {
      moveParts.push(`${round}. ${redMove} ${blackMove}`);
    } else {
      moveParts.push(`${round}. ${redMove}`);
    }
  }
  if (params.result) moveParts.push(params.result);
  lines.push(moveParts.join(' '));
  return lines.join('\n');
}
