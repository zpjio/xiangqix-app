import { Camp, CoachPersona, MoveRecord, Piece, PieceType } from '../types/xiangqi';
import {
  applyMoveOnBoard,
  areGeneralsFacing,
  BoardMatrix,
  coordsToIccs,
  findGeneral,
  formatChineseMove,
  getAllLegalMoves,
  getLegalMovesForSquare,
  isCampInCheck,
} from './xiangqiRules';

export interface ThreatSquareInfo {
  row: number;
  col: number;
  piece: Piece;
  reason: string;
  severity: 'high' | 'medium';
}

export interface UnsafeDropInfo {
  reason: string;
  lossValue: number;
}

export type CaptureQuality = 'free' | 'good' | 'trade' | 'risky';

export interface BoardTacticalOverlay {
  threatenedSquares: ThreatSquareInfo[];
  unsafeDropTargets: Map<string, UnsafeDropInfo>;
  captureTargets: Map<string, CaptureQuality>;
}

export interface BlockedSquareFeedback {
  row: number;
  col: number;
  blockerPos?: { row: number; col: number };
  label: string;
  detail: string;
}

export interface CoachCommentary {
  id: number;
  tag: string;
  headline: string;
  detail: string;
  tone: 'praise' | 'warn' | 'blunder' | 'info';
}

const PIECE_DISPLAY_NAME: Record<PieceType, string> = {
  general: '老帅/老将',
  advisor: '仕/士',
  elephant: '相/象',
  horse: '马',
  rook: '大车',
  cannon: '炮',
  pawn: '兵/卒',
};

export function getPieceTacticalValue(piece: Piece): number {
  switch (piece.type) {
    case 'general':
      return 10000;
    case 'rook':
      return 900;
    case 'cannon':
      return 450;
    case 'horse':
      return 400;
    case 'advisor':
      return 200;
    case 'elephant':
      return 200;
    case 'pawn': {
      const crossed = piece.camp === 'red' ? piece.row <= 4 : piece.row >= 5;
      return crossed ? 180 : 100;
    }
  }
}

/**
 * 计算某个棋盘位置能直接攻击目标格的所有指定阵营棋子（包含假想保护己方子）
 */
function getAttackersOnSquare(
  board: BoardMatrix,
  targetRow: number,
  targetCol: number,
  attackerCamp: Camp
): { row: number; col: number; piece: Piece; value: number }[] {
  const list: { row: number; col: number; piece: Piece; value: number }[] = [];

  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 9; c++) {
      const p = board[r][c];
      if (!p || p.camp !== attackerCamp) continue;
      if (r === targetRow && c === targetCol) continue;

      if (canPiecePseudoAttack(board, r, c, p, targetRow, targetCol)) {
        list.push({ row: r, col: c, piece: p, value: getPieceTacticalValue(p) });
      }
    }
  }

  list.sort((a, b) => a.value - b.value);
  return list;
}

function canPiecePseudoAttack(
  board: BoardMatrix,
  fromR: number,
  fromC: number,
  piece: Piece,
  toR: number,
  toC: number
): boolean {
  const dr = toR - fromR;
  const dc = toC - fromC;

  switch (piece.type) {
    case 'general': {
      if (Math.abs(dr) + Math.abs(dc) !== 1) return false;
      const rMin = piece.camp === 'red' ? 7 : 0;
      const rMax = piece.camp === 'red' ? 9 : 2;
      return toR >= rMin && toR <= rMax && toC >= 3 && toC <= 5;
    }
    case 'advisor': {
      if (Math.abs(dr) !== 1 || Math.abs(dc) !== 1) return false;
      const rMin = piece.camp === 'red' ? 7 : 0;
      const rMax = piece.camp === 'red' ? 9 : 2;
      return toR >= rMin && toR <= rMax && toC >= 3 && toC <= 5;
    }
    case 'elephant': {
      if (Math.abs(dr) !== 2 || Math.abs(dc) !== 2) return false;
      const rMin = piece.camp === 'red' ? 5 : 0;
      const rMax = piece.camp === 'red' ? 9 : 4;
      if (toR < rMin || toR > rMax) return false;
      const eyeR = fromR + dr / 2;
      const eyeC = fromC + dc / 2;
      return !board[eyeR][eyeC];
    }
    case 'horse': {
      if (!((Math.abs(dr) === 2 && Math.abs(dc) === 1) || (Math.abs(dr) === 1 && Math.abs(dc) === 2))) {
        return false;
      }
      const legR = Math.abs(dr) === 2 ? fromR + dr / 2 : fromR;
      const legC = Math.abs(dc) === 2 ? fromC + dc / 2 : fromC;
      return !board[legR][legC];
    }
    case 'rook': {
      if (dr !== 0 && dc !== 0) return false;
      const stepR = dr === 0 ? 0 : dr > 0 ? 1 : -1;
      const stepC = dc === 0 ? 0 : dc > 0 ? 1 : -1;
      let r = fromR + stepR;
      let c = fromC + stepC;
      while (r !== toR || c !== toC) {
        if (board[r][c]) return false;
        r += stepR;
        c += stepC;
      }
      return true;
    }
    case 'cannon': {
      if (dr !== 0 && dc !== 0) return false;
      const stepR = dr === 0 ? 0 : dr > 0 ? 1 : -1;
      const stepC = dc === 0 ? 0 : dc > 0 ? 1 : -1;
      let r = fromR + stepR;
      let c = fromC + stepC;
      let screens = 0;
      while (r !== toR || c !== toC) {
        if (board[r][c]) screens++;
        r += stepR;
        c += stepC;
      }
      return screens === 1;
    }
    case 'pawn': {
      const forward = piece.camp === 'red' ? -1 : 1;
      const crossed = piece.camp === 'red' ? fromR <= 4 : fromR >= 5;
      if (dr === forward && dc === 0) return true;
      if (crossed && dr === 0 && Math.abs(dc) === 1) return true;
      return false;
    }
  }
}

/**
 * 计算当前轮次方视角下的「危险雷达」透视层（<10ms 同步完成）
 */
export function analyzeBoardTactics(
  board: BoardMatrix,
  turn: Camp,
  selectedSquare: { row: number; col: number } | null,
  legalTargets: { toRow: number; toCol: number }[]
): BoardTacticalOverlay {
  const enemy: Camp = turn === 'red' ? 'black' : 'red';
  const threatenedSquares: ThreatSquareInfo[] = [];

  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 9; c++) {
      const p = board[r][c];
      if (!p || p.camp !== turn || p.type === 'general') continue;

      const attackers = getAttackersOnSquare(board, r, c, enemy);
      if (attackers.length === 0) continue;

      const defenders = getAttackersOnSquare(board, r, c, turn);
      const myVal = getPieceTacticalValue(p);
      const minAttacker = attackers[0];

      if (defenders.length === 0) {
        threatenedSquares.push({
          row: r,
          col: c,
          piece: p,
          severity: myVal >= 400 ? 'high' : 'medium',
          reason: `你的${PIECE_DISPLAY_NAME[p.type]}没人保护，正被对方${PIECE_DISPLAY_NAME[minAttacker.piece.type]}瞄着`,
        });
      } else if (minAttacker.value + 50 < myVal) {
        threatenedSquares.push({
          row: r,
          col: c,
          piece: p,
          severity: 'high',
          reason: `对方想用便宜的${PIECE_DISPLAY_NAME[minAttacker.piece.type]}换你的${PIECE_DISPLAY_NAME[p.type]}`,
        });
      }
    }
  }

  threatenedSquares.sort((a, b) => {
    const sevDiff = (b.severity === 'high' ? 1 : 0) - (a.severity === 'high' ? 1 : 0);
    if (sevDiff !== 0) return sevDiff;
    return getPieceTacticalValue(b.piece) - getPieceTacticalValue(a.piece);
  });

  const unsafeDropTargets = new Map<string, UnsafeDropInfo>();
  const captureTargets = new Map<string, CaptureQuality>();

  if (selectedSquare) {
    const moving = board[selectedSquare.row][selectedSquare.col];
    if (moving && moving.camp === turn) {
      const myVal = getPieceTacticalValue(moving);

      for (const t of legalTargets) {
        const targetEnemy = board[t.toRow][t.toCol];
        const { nextBoard } = applyMoveOnBoard(board, selectedSquare.row, selectedSquare.col, t.toRow, t.toCol);

        const attackersAfter = getAttackersOnSquare(nextBoard, t.toRow, t.toCol, enemy);
        const defendersAfter = getAttackersOnSquare(nextBoard, t.toRow, t.toCol, turn);

        const capturedVal = targetEnemy ? getPieceTacticalValue(targetEnemy) : 0;

        if (targetEnemy) {
          if (attackersAfter.length === 0) {
            captureTargets.set(`${t.toRow},${t.toCol}`, 'free');
          } else if (capturedVal > myVal + 50) {
            captureTargets.set(`${t.toRow},${t.toCol}`, 'good');
          } else if (Math.abs(capturedVal - myVal) <= 50) {
            captureTargets.set(`${t.toRow},${t.toCol}`, 'trade');
          } else {
            captureTargets.set(`${t.toRow},${t.toCol}`, 'risky');
          }
        }

        if (moving.type !== 'general' && attackersAfter.length > 0) {
          const minAtk = attackersAfter[0];
          const isUndefended = defendersAfter.length === 0;
          const isBadTrade = minAtk.value + 80 < myVal;

          // 如果走过去被白吃（净亏 >= 150）或者以大换小，标为高危送子点
          if (isUndefended && myVal - capturedVal >= 150) {
            unsafeDropTargets.set(`${t.toRow},${t.toCol}`, {
              lossValue: myVal - capturedVal,
              reason: `落这里会被对方${PIECE_DISPLAY_NAME[minAtk.piece.type]}白吃！`,
            });
          } else if (isBadTrade && myVal - minAtk.value - capturedVal >= 150) {
            unsafeDropTargets.set(`${t.toRow},${t.toCol}`, {
              lossValue: myVal - minAtk.value - capturedVal,
              reason: `落这里对方用${PIECE_DISPLAY_NAME[minAtk.piece.type]}换你大子，血亏！`,
            });
          }
        }
      }
    }
  }

  return { threatenedSquares, unsafeDropTargets, captureTargets };
}

/**
 * 零基础微关卡/新手点击无效落点时，给出「为什么不能走」的白话原理解释
 */
export function diagnoseBlockedMove(
  board: BoardMatrix,
  fromRow: number,
  fromCol: number,
  toRow: number,
  toCol: number
): BlockedSquareFeedback | null {
  const piece = board[fromRow][fromCol];
  if (!piece) return null;

  const dr = toRow - fromRow;
  const dc = toCol - fromCol;
  if (dr === 0 && dc === 0) return null;
  const target = board[toRow][toCol];

  if (target && target.camp === piece.camp) {
    return {
      row: toRow,
      col: toCol,
      label: '自己人',
      detail: '不能吃自己阵营的棋子哦',
    };
  }

  if (piece.type === 'general') {
    const rMin = piece.camp === 'red' ? 7 : 0;
    const rMax = piece.camp === 'red' ? 9 : 2;
    if (toRow < rMin || toRow > rMax || toCol < 3 || toCol > 5) {
      return {
        row: toRow,
        col: toCol,
        label: '不出九宫',
        detail: '老帅/老将只能在自家 3×3 的九宫格内活动。',
      };
    }
    if (Math.abs(dr) + Math.abs(dc) !== 1) {
      return {
        row: toRow,
        col: toCol,
        label: '帅走一步',
        detail: '老帅/老将只能横着或竖着走一格，不能斜走或连跨两格。',
      };
    }
  }

  if (piece.type === 'advisor') {
    const rMin = piece.camp === 'red' ? 7 : 0;
    const rMax = piece.camp === 'red' ? 9 : 2;
    if (toRow < rMin || toRow > rMax || toCol < 3 || toCol > 5) {
      return {
        row: toRow,
        col: toCol,
        label: '仕守九宫',
        detail: '仕/士是贴身侍卫，不能走出九宫格范围。',
      };
    }
    if (Math.abs(dr) !== 1 || Math.abs(dc) !== 1) {
      return {
        row: toRow,
        col: toCol,
        label: '仕走斜线',
        detail: '仕/士只能沿着九宫格的斜线走一格。',
      };
    }
  }

  if (piece.type === 'rook') {
    if (dr !== 0 && dc !== 0) {
      return {
        row: toRow,
        col: toCol,
        label: '车走直线',
        detail: '大车只能横冲直撞走直线，不能斜着走。',
      };
    }
    const stepR = dr === 0 ? 0 : dr > 0 ? 1 : -1;
    const stepC = dc === 0 ? 0 : dc > 0 ? 1 : -1;
    let r = fromRow + stepR;
    let c = fromCol + stepC;
    while (r !== toRow || c !== toCol) {
      if (board[r][c]) {
        return {
          row: toRow,
          col: toCol,
          blockerPos: { row: r, col: c },
          label: '前方有子',
          detail: '大车不能隔子跳跃，必须停在挡路棋子之前或吃掉第一个敌子。',
        };
      }
      r += stepR;
      c += stepC;
    }
  }

  if (piece.type === 'horse') {
    if ((Math.abs(dr) === 2 && Math.abs(dc) === 1) || (Math.abs(dr) === 1 && Math.abs(dc) === 2)) {
      const legR = Math.abs(dr) === 2 ? fromRow + dr / 2 : fromRow;
      const legC = Math.abs(dc) === 2 ? fromCol + dc / 2 : fromCol;
      if (board[legR][legC]) {
        return {
          row: toRow,
          col: toCol,
          blockerPos: { row: legR, col: legC },
          label: '蹩马腿',
          detail: '马走“日”字，前面紧贴的这颗棋子把马腿绊住啦，绕个方向跳吧！',
        };
      }
    } else {
      return {
        row: toRow,
        col: toCol,
        label: '马走日',
        detail: '马只能走横一竖二或横二竖一的“日”字对角线。',
      };
    }
  }

  if (piece.type === 'elephant') {
    if (Math.abs(dr) === 2 && Math.abs(dc) === 2) {
      const crossedRiver = piece.camp === 'red' ? toRow <= 4 : toRow >= 5;
      if (crossedRiver) {
        return {
          row: toRow,
          col: toCol,
          label: '相不过河',
          detail: '相/象是守护自家地盘的，不能跨越楚河汉界！',
        };
      }
      const eyeR = fromRow + dr / 2;
      const eyeC = fromCVal(fromCol, dc);
      if (board[eyeR][eyeC]) {
        return {
          row: toRow,
          col: toCol,
          blockerPos: { row: eyeR, col: eyeC },
          label: '塞象眼',
          detail: '“田”字正中间有棋子挡住了象眼，飞不过去！',
        };
      }
    } else {
      return {
        row: toRow,
        col: toCol,
        label: '相走田',
        detail: '相/象只能沿着“田”字对角线斜飞两格。',
      };
    }
  }

  if (piece.type === 'cannon') {
    if (dr !== 0 && dc !== 0) {
      return {
        row: toRow,
        col: toCol,
        label: '炮走直线',
        detail: '炮只能横着或竖着走直线，不能斜走。',
      };
    }
    const stepR = dr === 0 ? 0 : dr > 0 ? 1 : -1;
    const stepC = dc === 0 ? 0 : dc > 0 ? 1 : -1;
    let r = fromRow + stepR;
    let c = fromCol + stepC;
    let count = 0;
    while (r !== toRow || c !== toCol) {
      if (board[r][c]) count++;
      r += stepR;
      c += stepC;
    }
    if (target && count === 0) {
      return {
        row: toRow,
        col: toCol,
        label: '需炮架',
        detail: '“炮打隔子”！吃敌方棋子时，中间必须恰好隔着 1 颗棋子当炮架。',
      };
    }
    if (target && count > 1) {
      return {
        row: toRow,
        col: toCol,
        label: '隔太多',
        detail: '中间隔了超过 1 颗棋子，炮弹打不过去啦。',
      };
    }
    if (!target && count > 0) {
      return {
        row: toRow,
        col: toCol,
        label: '炮行无隔',
        detail: '炮不吃子移动时，路上不能越过任何棋子。',
      };
    }
  }

  if (piece.type === 'pawn') {
    const forward = piece.camp === 'red' ? -1 : 1;
    const crossed = piece.camp === 'red' ? fromRow <= 4 : fromRow >= 5;
    if (dr === -forward) {
      return {
        row: toRow,
        col: toCol,
        label: '兵不回头',
        detail: '小兵/卒勇往直前，永远不能往回退！',
      };
    }
    if (!crossed && dr === 0 && Math.abs(dc) === 1) {
      return {
        row: toRow,
        col: toCol,
        label: '未过河',
        detail: '过河之前的小兵只能直走一步，过了楚河汉界才能左右横走！',
      };
    }
    if (Math.abs(dr) + Math.abs(dc) !== 1 || (dr !== forward && dr !== 0)) {
      return {
        row: toRow,
        col: toCol,
        label: '兵走一格',
        detail: '小兵/卒每次只能走一格，不能斜走或跨两格。',
      };
    }
  }

  // 检查是否因会造成送将或将帅照面被禁止
  const legal = getLegalMovesForSquare(board, fromRow, fromCol);
  if (!legal.some((m) => m.toRow === toRow && m.toCol === toCol)) {
    const { nextBoard } = applyMoveOnBoard(board, fromRow, fromCol, toRow, toCol);
    if (areGeneralsFacing(nextBoard)) {
      return {
        row: toRow,
        col: toCol,
        label: '不可照面',
        detail: '红帅与黑将不能在同一直线上无遮挡直接碰面（白脸将规则）！',
      };
    }
    if (isCampInCheck(nextBoard, piece.camp)) {
      return {
        row: toRow,
        col: toCol,
        label: '必须应将',
        detail: '老帅正被攻击，或者这步走完老帅会被直接吃掉！',
      };
    }
  }

  return null;
}

function fromCVal(fromCol: number, dc: number): number {
  return fromCol + dc / 2;
}

/**
 * 统计落子方这一步在落子后同时攻击了敌方多少个有价值子力（用于识别「捉双」）
 */
function countForkTargets(boardAfter: BoardMatrix, camp: Camp, toRow: number, toCol: number): Piece[] {
  const moving = boardAfter[toRow][toCol];
  if (!moving) return [];
  const enemy: Camp = camp === 'red' ? 'black' : 'red';
  const myVal = getPieceTacticalValue(moving);
  const targets: Piece[] = [];

  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 9; c++) {
      const t = boardAfter[r][c];
      if (!t || t.camp !== enemy || t.type === 'general') continue;
      if (!canPiecePseudoAttack(boardAfter, toRow, toCol, moving, r, c)) continue;
      const tVal = getPieceTacticalValue(t);
      const defenders = getAttackersOnSquare(boardAfter, r, c, enemy);
      if (defenders.length === 0 || tVal > myVal) {
        targets.push(t);
      }
    }
  }
  return targets;
}

/**
 * 检查是否形成马后炮或重炮杀势
 */
function detectSpecialTactic(boardAfter: BoardMatrix, camp: Camp, toRow: number, toCol: number): string | null {
  const moving = boardAfter[toRow][toCol];
  if (!moving) return null;
  const enemy: Camp = camp === 'red' ? 'black' : 'red';
  const enemyKing = findGeneral(boardAfter, enemy);
  if (!enemyKing) return null;

  if (moving.type === 'cannon' && isCampInCheck(boardAfter, enemy)) {
    const dr = enemyKing.row - toRow;
    const dc = enemyKing.col - toCol;
    if (dr === 0 || dc === 0) {
      const stepR = dr === 0 ? 0 : dr > 0 ? 1 : -1;
      const stepC = dc === 0 ? 0 : dc > 0 ? 1 : -1;
      let r = toRow + stepR;
      let c = toCol + stepC;
      let screenPiece: Piece | null = null;
      let screenCount = 0;
      while (r !== enemyKing.row || c !== enemyKing.col) {
        const mid = boardAfter[r][c];
        if (mid) {
          screenCount++;
          screenPiece = mid;
        }
        r += stepR;
        c += stepC;
      }
      if (screenCount === 1 && screenPiece && screenPiece.camp === camp) {
        if (screenPiece.type === 'horse') return '马后炮';
        if (screenPiece.type === 'cannon') return '重炮将军';
      }
    }
  }
  return null;
}

/**
 * 本地规则 + 拟人双语态白话教练生成器（<5ms）
 */
export function generateCoachComment(params: {
  boardBefore: BoardMatrix;
  boardAfter: BoardMatrix;
  move: MoveRecord;
  humanCamp: Camp;
  isAiMode: boolean;
  persona: CoachPersona;
  deltaCp?: number;
  isMate?: boolean;
}): CoachCommentary | null {
  const { boardBefore, boardAfter, move, humanCamp, isAiMode, persona, deltaCp, isMate } = params;
  if (persona === 'off') return null;

  const isSharp = persona === 'sharp';
  const isHumanMove = !isAiMode || move.camp === humanCamp;
  const camp = move.camp;
  const enemy: Camp = camp === 'red' ? 'black' : 'red';
  const movingPiece = boardAfter[move.toRow][move.toCol];

  // 1. 绝杀时刻
  if (isMate) {
    return {
      id: Date.now(),
      tag: '绝杀定音',
      tone: 'praise',
      headline: isHumanMove
        ? isSharp
          ? '漂亮！一剑封喉直接送对面回老家！'
          : '妙手绝杀，棋局已然尘埃落定。'
        : isSharp
        ? '完蛋，防线被彻底打穿了，下把稳着点！'
        : '对手杀势已成，不妨复盘查看关键转折点。',
      detail: `${move.notation} 锁定胜局，敌方老将无路可逃。`,
    };
  }

  // 2. 非人类落子：只点评高危动作或精彩压迫，避免每步抢话
  if (!isHumanMove) {
    if (move.isCheck) {
      return {
        id: Date.now(),
        tag: '防线警报',
        tone: 'warn',
        headline: isSharp ? '对面直接叫将了！快保护好老帅！' : '敌方施以将军，须优先解围应将。',
        detail: `对手走出 ${move.notation}，当前只能垫子、吃掉进攻子或躲避老帅。`,
      };
    }
    const oppForks = countForkTargets(boardAfter, camp, move.toRow, move.toCol);
    if (oppForks.length >= 2) {
      return {
        id: Date.now(),
        tag: '捉双危机',
        tone: 'warn',
        headline: isSharp
          ? `小心！对面一招${PIECE_DISPLAY_NAME[movingPiece?.type ?? 'rook']}同时盯上你俩大子了！`
          : `注意防范：敌方 ${move.notation} 形成双吃威胁。`,
        detail: `先救价值更高的 ${PIECE_DISPLAY_NAME[oppForks[0].type]}，或者反击将军抢先手！`,
      };
    }
    return null;
  }

  // 3. 人类落子：检测特殊杀招 / 捉双 / 送子 / 白吃 / 引擎大幅波动
  const specialTactic = detectSpecialTactic(boardAfter, camp, move.toRow, move.toCol);
  if (specialTactic) {
    return {
      id: Date.now(),
      tag: specialTactic,
      tone: 'praise',
      headline: isSharp
        ? `哇塞，${specialTactic}都给你摆出来了，对面头皮要发麻了！`
        : `经典「${specialTactic}」出手，攻势如潮。`,
      detail: `${move.notation} 利用精妙配合直接威胁九宫。`,
    };
  }

  // 检查是否送子（落子后被更低价值或无根白吃）
  if (movingPiece && movingPiece.type !== 'general') {
    const myVal = getPieceTacticalValue(movingPiece);
    const capturedVal = move.captured ? getPieceTacticalValue(move.captured) : 0;
    const attackers = getAttackersOnSquare(boardAfter, move.toRow, move.toCol, enemy);
    const defenders = getAttackersOnSquare(boardAfter, move.toRow, move.toCol, camp);

    if (attackers.length > 0) {
      const minAtk = attackers[0];
      if ((defenders.length === 0 && myVal - capturedVal >= 350) || (minAtk.value + 100 < myVal && myVal - minAtk.value - capturedVal >= 250)) {
        return {
          id: Date.now(),
          tag: '白送大子',
          tone: 'blunder',
          headline: isSharp
            ? `喂！这步把${PIECE_DISPLAY_NAME[movingPiece.type]}直接快递送到对面嘴边啦！`
            : `此手稍嫌冒险，${PIECE_DISPLAY_NAME[movingPiece.type]}恐遭白吃之虞。`,
          detail: `对手的${PIECE_DISPLAY_NAME[minAtk.piece.type]}正盯着这个位置，建议悔棋或下次开启「丢子预警」避坑。`,
        };
      }
    }
  }

  // 检查捉双
  const forks = countForkTargets(boardAfter, camp, move.toRow, move.toCol);
  if (forks.length >= 2) {
    return {
      id: Date.now(),
      tag: '一箭双雕',
      tone: 'praise',
      headline: isSharp
        ? `老六打法上线！一手同时瞄着对面 ${PIECE_DISPLAY_NAME[forks[0].type]} 和 ${PIECE_DISPLAY_NAME[forks[1].type]}，他顾头不顾尾！`
        : `妙着「捉双」，${move.notation} 一手兼攻双子，对手顾此失彼。`,
      detail: `对面最多只能保住其中一颗棋子，下回合稳赚子力。`,
    };
  }

  // 检查白吃高价值棋子
  if (move.captured) {
    const capVal = getPieceTacticalValue(move.captured);
    const defendersOfCaptured = getAttackersOnSquare(boardAfter, move.toRow, move.toCol, enemy);
    if (capVal >= 400 && defendersOfCaptured.length === 0) {
      return {
        id: Date.now(),
        tag: '精准狩猎',
        tone: 'praise',
        headline: isSharp
          ? `白嫖一个${PIECE_DISPLAY_NAME[move.captured.type]}！对面估计拍大腿了。`
          : `敏锐捕捉战机，净得敌方${PIECE_DISPLAY_NAME[move.captured.type]}。`,
        detail: `${move.notation} 白吃对方无根大子，优势扩大！`,
      };
    }
  }

  // 检查是否刚把危险棋子救出火海
  if (movingPiece && movingPiece.type !== 'general') {
    const oldAttackers = getAttackersOnSquare(boardBefore, move.fromRow, move.fromCol, enemy);
    const oldDefenders = getAttackersOnSquare(boardBefore, move.fromRow, move.fromCol, camp);
    const newAttackers = getAttackersOnSquare(boardAfter, move.toRow, move.toCol, enemy);
    const wasThreatened =
      oldAttackers.length > 0 &&
      (oldDefenders.length === 0 || oldAttackers[0].value + 50 < getPieceTacticalValue(movingPiece));
    if (wasThreatened && newAttackers.length === 0 && getPieceTacticalValue(movingPiece) >= 400) {
      return {
        id: Date.now(),
        tag: '化险为夷',
        tone: 'info',
        headline: isSharp
          ? `反应挺快嘛，及时把${PIECE_DISPLAY_NAME[movingPiece.type]}从鬼门关拉回来了。`
          : `审时度势，及时将${PIECE_DISPLAY_NAME[movingPiece.type]}撤离险境。`,
        detail: `保住主力大子比盲目对攻更重要，稳住阵脚！`,
      };
    }
  }

  if (move.isCheck) {
    return {
      id: Date.now(),
      tag: '主动将军',
      tone: 'praise',
      headline: isSharp
        ? `一声“将军”气势拉满！看看对面怎么拆招。`
        : `亮剑将军，牵制敌军阵型。`,
      detail: `${move.notation} 迫使对方必须优先应付老将安危。`,
    };
  }

  // 引擎评估大跌提示
  if (deltaCp !== undefined && deltaCp < -220) {
    return {
      id: Date.now(),
      tag: '局面转折',
      tone: 'warn',
      headline: isSharp
        ? `哎呀，这步走完胜率往下掉了一截，是不是漏看啥杀招了？`
        : `此着略显仓促，局势稍有让先。`,
      detail: `可点击「支招」查看引擎推荐的更优思路。`,
    };
  }

  // 常规开局/中局鼓励（克制节奏）
  if (move.ply <= 6) {
    const sharpLines = [
      '开局出子很利索，记住：先动车马炮，别光推边缘小兵！',
      '节奏不错，争取先把大车和双马都开出来干活。',
      '阵型舒展，中路稳住才有底气抢先手。',
    ];
    const classicLines = [
      '开局布阵井然，正合“先出大子、稳固中宫”之道。',
      '落子沉稳，两翼子力正蓄势待发。',
      '步调从容，待机而动乃弈棋上策。',
    ];
    const idx = move.ply % sharpLines.length;
    return {
      id: Date.now(),
      tag: '开局布阵',
      tone: 'info',
      headline: isSharp ? sharpLines[idx] : classicLines[idx],
      detail: `${move.notation} 已落定。`,
    };
  }

  return null;
}

export interface SmartMoveRiskResult {
  riskKind: 'major-hang' | 'king-danger';
  headline: string;
  reason: string;
  pieceLabel: string;
  moveNotation: string;
  threatArrowIccs?: string;
  intendedArrowIccs: string;
  safeSuggestions: string[];
}

/**
 * 智能分层防误触评估：
 * 1) 绝杀/险招拦截：走完后对手存在一步直接绝杀，或动帅/将步入险境；
 * 2) 大子送吃拦截：车、马、炮落入敌方合法火力网且净亏 >= 350 分。
 * 常规合法步返回 null，实现零延迟直落。
 */
export function evaluateSmartMoveRisk(
  board: BoardMatrix,
  turn: Camp,
  fromRow: number,
  fromCol: number,
  toRow: number,
  toCol: number,
  coachPersona: CoachPersona = 'off'
): SmartMoveRiskResult | null {
  const piece = board[fromRow]?.[fromCol];
  if (!piece || piece.camp !== turn) return null;

  const enemy: Camp = turn === 'red' ? 'black' : 'red';
  const moveNotation = formatChineseMove(board, fromRow, fromCol, toRow, toCol);
  const intendedArrowIccs = coordsToIccs(fromRow, fromCol, toRow, toCol);
  const { nextBoard, captured } = applyMoveOnBoard(board, fromRow, fromCol, toRow, toCol);

  // 若本步走完直接将死对方，当然无需拦截
  const enemyAllMoves = getAllLegalMoves(nextBoard, enemy);
  if (enemyAllMoves.length === 0) return null;

  // 辅助：为当前棋子挑选最多 2 步更安全的替代走法
  const pickSafeAlternatives = (): string[] => {
    const legals = getLegalMovesForSquare(board, fromRow, fromCol);
    const out: string[] = [];
    for (const m of legals) {
      if (m.toRow === toRow && m.toCol === toCol) continue;
      const sim = applyMoveOnBoard(board, fromRow, fromCol, m.toRow, m.toCol);
      const att = getAttackersOnSquare(sim.nextBoard, m.toRow, m.toCol, enemy);
      const def = getAttackersOnSquare(sim.nextBoard, m.toRow, m.toCol, turn);
      const safeSquare = att.length === 0 || (def.length > 0 && att[0].value >= getPieceTacticalValue(piece));
      if (!safeSquare) continue;
      // 避免推荐仍被一步杀的走法
      const oppCheckingMate = getAllLegalMoves(sim.nextBoard, enemy).some((em) => {
        const afterEm = applyMoveOnBoard(sim.nextBoard, em.fromRow, em.fromCol, em.toRow, em.toCol).nextBoard;
        return isCampInCheck(afterEm, turn) && getAllLegalMoves(afterEm, turn).length === 0;
      });
      if (oppCheckingMate) continue;
      out.push(formatChineseMove(board, fromRow, fromCol, m.toRow, m.toCol));
      if (out.length >= 2) break;
    }
    return out;
  };

  // 1) 将帅险招检测：检查走完后对手是否有一击绝杀
  for (const em of enemyAllMoves) {
    const { nextBoard: afterEnemyCheck } = applyMoveOnBoard(
      nextBoard,
      em.fromRow,
      em.fromCol,
      em.toRow,
      em.toCol
    );
    if (!isCampInCheck(afterEnemyCheck, turn)) continue;
    const myReplies = getAllLegalMoves(afterEnemyCheck, turn);
    if (myReplies.length === 0) {
      const killerPiece = nextBoard[em.fromRow]?.[em.fromCol];
      const killerLabel = killerPiece ? PIECE_DISPLAY_NAME[killerPiece.type] : '敌子';
      const killerNotation = formatChineseMove(nextBoard, em.fromRow, em.fromCol, em.toRow, em.toCol);
      const isSharp = coachPersona === 'sharp';
      return {
        riskKind: 'king-danger',
        headline: isSharp ? '等等，这步走完老将要没命啦！' : '将帅险招：防对手一步绝杀',
        reason: `走「${moveNotation}」后，对手可借${killerLabel}走「${killerNotation}」直接绝杀（盘面红虚线已标出）。`,
        pieceLabel: PIECE_DISPLAY_NAME[piece.type],
        moveNotation,
        threatArrowIccs: coordsToIccs(em.fromRow, em.fromCol, em.toRow, em.toCol),
        intendedArrowIccs,
        safeSuggestions: pickSafeAlternatives(),
      };
    }
  }

  // 若直接动将/帅，且落点会立即遭到敌方照将并只剩 <= 1 步应着，给出险招提示
  if (piece.type === 'general') {
    for (const em of enemyAllMoves) {
      const { nextBoard: afterEnemyCheck } = applyMoveOnBoard(
        nextBoard,
        em.fromRow,
        em.fromCol,
        em.toRow,
        em.toCol
      );
      if (!isCampInCheck(afterEnemyCheck, turn)) continue;
      const myReplies = getAllLegalMoves(afterEnemyCheck, turn);
      if (myReplies.length <= 1) {
        const killerPiece = nextBoard[em.fromRow]?.[em.fromCol];
        const killerLabel = killerPiece ? PIECE_DISPLAY_NAME[killerPiece.type] : '敌子';
        const killerNotation = formatChineseMove(nextBoard, em.fromRow, em.fromCol, em.toRow, em.toCol);
        return {
          riskKind: 'king-danger',
          headline: '将帅险招：出宫恐遭紧逼',
          reason: `走「${moveNotation}」后，对手${killerLabel}「${killerNotation}」照将仅余唯一应手，极易陷入被动。`,
          pieceLabel: PIECE_DISPLAY_NAME[piece.type],
          moveNotation,
          threatArrowIccs: coordsToIccs(em.fromRow, em.fromCol, em.toRow, em.toCol),
          intendedArrowIccs,
          safeSuggestions: pickSafeAlternatives(),
        };
      }
    }
  }

  // 2) 大子白送检测（车、马、炮）
  if (piece.type === 'rook' || piece.type === 'horse' || piece.type === 'cannon') {
    const pseudoAttackers = getAttackersOnSquare(nextBoard, toRow, toCol, enemy);
    // 过滤出真正合法可吃子的敌方攻击者（排除被牵制不能动的伪攻击）
    const legalAttackers = pseudoAttackers.filter((a) =>
      getLegalMovesForSquare(nextBoard, a.row, a.col).some((m) => m.toRow === toRow && m.toCol === toCol)
    );
    if (legalAttackers.length > 0) {
      const myVal = getPieceTacticalValue(piece);
      const capVal = captured ? getPieceTacticalValue(captured) : 0;
      const defenders = getAttackersOnSquare(nextBoard, toRow, toCol, turn);
      const primaryAttacker = legalAttackers[0];
      const netLoss =
        defenders.length === 0
          ? myVal - capVal
          : myVal - primaryAttacker.value - capVal;

      if (netLoss >= 350) {
        const myName = PIECE_DISPLAY_NAME[piece.type];
        const attackerName = PIECE_DISPLAY_NAME[primaryAttacker.piece.type];
        const isSharp = coachPersona === 'sharp';
        const headline =
          defenders.length === 0
            ? isSharp
              ? `手滑了吧？这步等于白送${myName}！`
              : `大子送吃提醒：${myName}恐白送`
            : isSharp
            ? `这笔买卖血亏，拿${myName}去换对方${attackerName}？`
            : `子力亏损提醒：${myName}落点吃亏`;

        const reason =
          defenders.length === 0
            ? `走「${moveNotation}」后此格无己方根子保护，对手${attackerName}可直接白吃（红虚线已标出）。`
            : `走「${moveNotation}」落入对手${attackerName}火力，即使兑子也净亏约 ${(netLoss / 100).toFixed(1)} 兵。`;

        return {
          riskKind: 'major-hang',
          headline,
          reason,
          pieceLabel: myName,
          moveNotation,
          threatArrowIccs: coordsToIccs(primaryAttacker.row, primaryAttacker.col, toRow, toCol),
          intendedArrowIccs,
          safeSuggestions: pickSafeAlternatives(),
        };
      }
    }
  }

  return null;
}

export interface PlainReviewDiagnosis {
  category: string;
  tone: 'crimson' | 'amber' | 'jade' | 'muted';
  summary: string;
  pawnLossText: string | null;
}

/**
 * 将引擎分差与着法质量翻译为人类一眼秒懂的白话复盘结论
 */
export function synthesizePlainReviewSummary(move: MoveRecord): PlainReviewDiagnosis {
  const deltaAbs = Math.abs(move.deltaCp ?? 0);
  const pawnLoss = deltaAbs >= 40 ? `${(deltaAbs / 100).toFixed(1)} 兵` : null;
  const bestLabel = move.bestMoveNotation || '';

  if (move.quality === 'brilliant') {
    return {
      category: '逆转妙手',
      tone: 'jade',
      summary: move.coachComment || `「${move.notation}」直击要害，一举扭转局势并抢占主动权。`,
      pawnLossText: null,
    };
  }

  const isMateMissed =
    Math.abs(move.evalAfter ?? 0) >= 8000 ||
    deltaAbs >= 2500 ||
    (move.coachComment ? /绝杀|杀棋|漏杀/.test(move.coachComment) : false);

  if (move.quality === 'blunder') {
    const category = isMateMissed ? '漏杀失机' : deltaAbs >= 380 ? '失子险着' : '严重缓手';
    const fallback = bestLabel
      ? `实战「${move.notation}」${isMateMissed ? '错失致命攻势' : `让出约 ${pawnLoss || '大子'}优势`}，正着「${bestLabel}」可稳守反击。`
      : `实战「${move.notation}」破绽较大，导致局势明显滑坡。`;
    return {
      category,
      tone: 'crimson',
      summary: move.coachComment || fallback,
      pawnLossText: isMateMissed ? '杀机' : pawnLoss ? `-${pawnLoss}` : null,
    };
  }

  if (move.quality === 'mistake') {
    const category = isMateMissed ? '漏杀失机' : deltaAbs >= 280 ? '阵型受损' : '丢先缓手';
    const fallback = bestLabel
      ? `实战「${move.notation}」节奏偏缓，改走「${bestLabel}」更能保持先手与子力配合。`
      : `实战「${move.notation}」略有亏损，让对方获得喘息之机。`;
    return {
      category,
      tone: 'amber',
      summary: move.coachComment || fallback,
      pawnLossText: pawnLoss ? `-${pawnLoss}` : null,
    };
  }

  return {
    category: move.quality === 'good' ? '精准正着' : '稳健过渡',
    tone: move.quality === 'good' ? 'jade' : 'muted',
    summary: move.coachComment || `「${move.notation}」步调稳健，符合局面需求。`,
    pawnLossText: null,
  };
}

