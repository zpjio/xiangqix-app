import { Camp, GamePhase, MistakePuzzleItem, Piece, PieceType } from '../types/xiangqi';
import {
  applyMoveOnBoard,
  BoardMatrix,
  findGeneral,
  getLegalMovesForSquare,
  iccsToCoords,
  isCampInCheck,
  parseFen,
  PIECE_LABELS,
} from './xiangqiRules';

export interface TacticalMotifHit {
  id:
    | 'double-check'
    | 'discovered-check'
    | 'smothered-palace'
    | 'iron-bolt'
    | 'double-cannon'
    | 'slot-horse'
    | 'corner-horse'
    | 'bare-king'
    | 'sea-bottom-moon'
    | 'royal-fork'
    | 'fork'
    | 'sacrifice-initiative';
  name: string;
  summary: string;
}

const PIECE_VALUE_SIMPLE: Record<PieceType, number> = {
  general: 10000,
  rook: 900,
  cannon: 450,
  horse: 420,
  advisor: 200,
  elephant: 200,
  pawn: 120,
};

function countCheckingAttackers(board: BoardMatrix, attackerCamp: Camp, defenderGen: { row: number; col: number }): Piece[] {
  const attackers: Piece[] = [];
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 9; c++) {
      const p = board[r][c];
      if (!p || p.camp !== attackerCamp || p.type === 'general') continue;
      const moves = getLegalMovesForSquare(board, r, c);
      if (moves.some((m) => m.toRow === defenderGen.row && m.toCol === defenderGen.col)) {
        attackers.push(p);
      }
    }
  }
  return attackers;
}

function isLineClearBetween(board: BoardMatrix, r1: number, c1: number, r2: number, c2: number): number {
  let count = 0;
  if (r1 === r2) {
    const minC = Math.min(c1, c2);
    const maxC = Math.max(c1, c2);
    for (let c = minC + 1; c < maxC; c++) {
      if (board[r1][c]) count++;
    }
    return count;
  }
  if (c1 === c2) {
    const minR = Math.min(r1, r2);
    const maxR = Math.max(r1, r2);
    for (let r = minR + 1; r < maxR; r++) {
      if (board[r][c1]) count++;
    }
    return count;
  }
  return -1;
}

/**
 * 识别一步象棋着法中蕴含的传统战术杀法与中局手筋
 */
export function detectTacticalMotifs(
  fenBefore: string,
  moveIccs: string
): TacticalMotifHit[] {
  const coords = iccsToCoords(moveIccs);
  if (!coords) return [];
  const { board: boardBefore } = parseFen(fenBefore);
  const moving = boardBefore[coords.fromRow]?.[coords.fromCol];
  if (!moving) return [];

  const camp = moving.camp;
  const enemyCamp: Camp = camp === 'red' ? 'black' : 'red';
  const { nextBoard, captured } = applyMoveOnBoard(
    boardBefore,
    coords.fromRow,
    coords.fromCol,
    coords.toRow,
    coords.toCol
  );

  const hits: TacticalMotifHit[] = [];
  const enemyGen = findGeneral(nextBoard, enemyCamp);
  const ownGen = findGeneral(nextBoard, camp);
  if (!enemyGen) return hits;

  const givesCheck = isCampInCheck(nextBoard, enemyCamp);
  const checkingPieces = givesCheck ? countCheckingAttackers(nextBoard, camp, enemyGen) : [];
  const movedPieceChecks = checkingPieces.some((p) => p.row === coords.toRow && p.col === coords.toCol);

  // 1. 双将 (Double Check)
  if (checkingPieces.length >= 2) {
    hits.push({
      id: 'double-check',
      name: '双将杀势',
      summary: '双子同时照将，迫使对方将帅唯能移动应将，杀力极烈',
    });
  } else if (givesCheck && !movedPieceChecks && checkingPieces.length === 1) {
    // 2. 闪将 / 闪击抽车
    const movedTargets = getLegalMovesForSquare(nextBoard, coords.toRow, coords.toCol);
    const attacksEnemyRook = movedTargets.some((t) => {
      const tp = nextBoard[t.toRow][t.toCol];
      return tp && tp.camp === enemyCamp && tp.type === 'rook';
    });
    hits.push({
      id: 'discovered-check',
      name: attacksEnemyRook ? '闪将抽车' : '闪将先手',
      summary: attacksEnemyRook
        ? '移子亮出后方大子照将，同时瞄准对方主力战车实施抽吃'
        : '腾挪让路亮出暗伏照将，抢占绝对先手',
    });
  }

  // 3. 重炮 (Double Cannons aligned with General)
  if (givesCheck) {
    const cannonChecker = checkingPieces.find((p) => p.type === 'cannon');
    if (cannonChecker) {
      let hasFriendlyCannonScreen = false;
      if (cannonChecker.col === enemyGen.col) {
        const minR = Math.min(cannonChecker.row, enemyGen.row);
        const maxR = Math.max(cannonChecker.row, enemyGen.row);
        for (let r = minR + 1; r < maxR; r++) {
          const mid = nextBoard[r][enemyGen.col];
          if (mid && mid.camp === camp && mid.type === 'cannon') {
            hasFriendlyCannonScreen = true;
          }
        }
      } else if (cannonChecker.row === enemyGen.row) {
        const minC = Math.min(cannonChecker.col, enemyGen.col);
        const maxC = Math.max(cannonChecker.col, enemyGen.col);
        for (let c = minC + 1; c < maxC; c++) {
          const mid = nextBoard[enemyGen.row][c];
          if (mid && mid.camp === camp && mid.type === 'cannon') {
            hasFriendlyCannonScreen = true;
          }
        }
      }
      if (hasFriendlyCannonScreen) {
        hits.push({
          id: 'double-cannon',
          name: '重炮催杀',
          summary: '双炮同线叠架照将，虚实相生令敌方垫拆两难',
        });
      }
    }
  }

  // 4. 铁门栓 (Center Cannon pinning center + Rook/Pawn invading palace)
  const hasCenterCannonLock = (() => {
    for (let r = 0; r < 10; r++) {
      const p = nextBoard[r][4];
      if (p && p.camp === camp && p.type === 'cannon') {
        if (enemyGen.col === 4 && isLineClearBetween(nextBoard, r, 4, enemyGen.row, 4) >= 1) {
          return true;
        }
      }
    }
    return false;
  })();

  if (
    givesCheck &&
    hasCenterCannonLock &&
    (moving.type === 'rook' || moving.type === 'pawn') &&
    coords.toCol >= 3 &&
    coords.toCol <= 5
  ) {
    hits.push({
      id: 'iron-bolt',
      name: '铁门栓',
      summary: '中炮镇锁中宫士路，车兵直插肋道破门逼宫',
    });
  }

  // 5. 闷宫 (Enemy advisors block own king's escape in center)
  if (givesCheck && enemyGen.col === 4) {
    let enemyAdvisorsAround = 0;
    for (let r = (enemyCamp === 'black' ? 0 : 7); r <= (enemyCamp === 'black' ? 2 : 9); r++) {
      for (let c = 3; c <= 5; c++) {
        const p = nextBoard[r][c];
        if (p && p.camp === enemyCamp && p.type === 'advisor') enemyAdvisorsAround++;
      }
    }
    if (enemyAdvisorsAround === 2 && moving.type === 'cannon') {
      hits.push({
        id: 'smothered-palace',
        name: '闷宫杀势',
        summary: '借对方双士塞死九宫退路，飞炮架中实施闷宫威慑',
      });
    }
  }

  // 6. 卧槽马 / 挂角马
  if (moving.type === 'horse') {
    const targetSlotRow = camp === 'red' ? 1 : 8;
    const targetCornerRow = camp === 'red' ? 2 : 7;
    if (coords.toRow === targetSlotRow && (coords.toCol === 2 || coords.toCol === 6)) {
      hits.push({
        id: 'slot-horse',
        name: '卧槽马',
        summary: '跃马直抵九宫侧翼咽喉（卧槽位），兼备照将与抽车重威',
      });
    } else if (givesCheck && coords.toRow === targetCornerRow && (coords.toCol === 3 || coords.toCol === 5)) {
      hits.push({
        id: 'corner-horse',
        name: '挂角马',
        summary: '跃马卡住九宫斜角照将，锁死将帅上下腾挪空间',
      });
    }
  }

  // 7. 白脸将 (借帅助杀)
  if (
    givesCheck &&
    ownGen &&
    Math.abs(ownGen.col - enemyGen.col) <= 1 &&
    (moving.type === 'rook' || moving.type === 'pawn')
  ) {
    const checkCol = ownGen.col;
    const blockersOnGenFile = isLineClearBetween(nextBoard, ownGen.row, checkCol, enemyGen.row, checkCol);
    if (blockersOnGenFile === 0 && ownGen.col !== enemyGen.col) {
      hits.push({
        id: 'bare-king',
        name: '白脸将（对面笑）',
        summary: '妙借己方帅（将）露面封锁肋道，车兵侧翼协同逼宫',
      });
    }
  }

  // 8. 海底捞月
  const enemyBackRow = camp === 'red' ? 0 : 9;
  if (givesCheck && coords.toRow === enemyBackRow && (moving.type === 'rook' || moving.type === 'cannon')) {
    hits.push({
      id: 'sea-bottom-moon',
      name: '沉底逼宫',
      summary: '重子深入敌阵底线叫将，动摇九宫根基',
    });
  }

  // 9. 一子双捉 / 抽吃 (Fork)
  if (hits.length === 0) {
    const legalAfter = getLegalMovesForSquare(nextBoard, coords.toRow, coords.toCol);
    const threatenedMajors: Piece[] = [];
    for (const t of legalAfter) {
      const tp = nextBoard[t.toRow][t.toCol];
      if (!tp || tp.camp !== enemyCamp) continue;
      if (tp.type === 'rook' || tp.type === 'cannon' || tp.type === 'horse') {
        if (PIECE_VALUE_SIMPLE[tp.type] > PIECE_VALUE_SIMPLE[moving.type] || !isSquareProtectedSimple(nextBoard, enemyCamp, t.toRow, t.toCol)) {
          threatenedMajors.push(tp);
        }
      }
    }
    if (givesCheck && threatenedMajors.length >= 1) {
      const targetName = PIECE_LABELS[enemyCamp][threatenedMajors[0].type];
      hits.push({
        id: 'royal-fork',
        name: `照将抽${targetName}`,
        summary: `先手叫将同时瞄准对方「${targetName}」，一石二鸟稳夺子力`,
      });
    } else if (threatenedMajors.length >= 2) {
      const n1 = PIECE_LABELS[enemyCamp][threatenedMajors[0].type];
      const n2 = PIECE_LABELS[enemyCamp][threatenedMajors[1].type];
      hits.push({
        id: 'fork',
        name: '一子双捉',
        summary: `落子要津同时威慑对方「${n1}」与「${n2}」，令敌首尾难顾`,
      });
    } else if (
      captured &&
      PIECE_VALUE_SIMPLE[captured.type] >= 420 &&
      PIECE_VALUE_SIMPLE[moving.type] < PIECE_VALUE_SIMPLE[captured.type]
    ) {
      hits.push({
        id: 'sacrifice-initiative',
        name: '以小博大',
        summary: `果断擒获对方主力「${PIECE_LABELS[enemyCamp][captured.type]}」，扩大盘面实利`,
      });
    }
  }

  return hits;
}

function isSquareProtectedSimple(board: BoardMatrix, defenderCamp: Camp, sqRow: number, sqCol: number): boolean {
  const clone = board.map((row) => row.map((c) => (c ? { ...c } : null)));
  // Place a dummy enemy pawn so getLegalMovesForSquare checks capture legality
  clone[sqRow][sqCol] = {
    id: 'dummy',
    camp: defenderCamp === 'red' ? 'black' : 'red',
    type: 'pawn',
    row: sqRow,
    col: sqCol,
  };
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 9; c++) {
      if (r === sqRow && c === sqCol) continue;
      const p = clone[r][c];
      if (!p || p.camp !== defenderCamp) continue;
      const moves = getLegalMovesForSquare(clone, r, c);
      if (moves.some((m) => m.toRow === sqRow && m.toCol === sqCol)) return true;
    }
  }
  return false;
}

export interface SkillPrescriptionReport {
  totalMistakes: number;
  unsolvedCount: number;
  weakestPhase: GamePhase;
  weakestPhaseLabel: string;
  phaseCounts: Record<GamePhase, number>;
  avgLossPawns: string;
  primarySymptom: string;
  prescriptionSummary: string;
  recommendedActionLabel: string;
  recommendedKind: 'mistake-rx' | 'tactic' | 'endgame' | 'daily';
  rxItems: MistakePuzzleItem[];
}

/**
 * 聚合用户错题本生成「棋力病历卡与今日靶向处方」
 */
export function analyzeMistakeWeaknessProfile(mistakeBook: MistakePuzzleItem[]): SkillPrescriptionReport | null {
  if (!mistakeBook || mistakeBook.length === 0) return null;

  const phaseCounts: Record<GamePhase, number> = {
    opening: 0,
    middlegame: 0,
    endgame: 0,
  };

  let totalLossCp = 0;
  let missedTacticCount = 0;

  for (const item of mistakeBook) {
    const phase: GamePhase = item.ply <= 16 ? 'opening' : item.ply >= 56 ? 'endgame' : 'middlegame';
    phaseCounts[phase]++;
    totalLossCp += item.lossCp || 180;
    const motifs = detectTacticalMotifs(item.fen, item.bestMoveIccs);
    if (motifs.length > 0) missedTacticCount++;
  }

  let weakestPhase: GamePhase = 'middlegame';
  if (phaseCounts.opening > phaseCounts.middlegame && phaseCounts.opening >= phaseCounts.endgame) {
    weakestPhase = 'opening';
  } else if (phaseCounts.endgame > phaseCounts.middlegame && phaseCounts.endgame > phaseCounts.opening) {
    weakestPhase = 'endgame';
  }

  const weakestPhaseLabel =
    weakestPhase === 'opening' ? '布局定式期（前16手）' : weakestPhase === 'endgame' ? '残局收官期（56手后）' : '中局搏杀期（17-55手）';

  const now = Date.now();
  const sortedRx = [...mistakeBook].sort((a, b) => {
    const aDue = !a.solved || (a.nextReviewAt ?? 0) <= now ? 1 : 0;
    const bDue = !b.solved || (b.nextReviewAt ?? 0) <= now ? 1 : 0;
    if (aDue !== bDue) return bDue - aDue;
    return (b.lossCp || 0) - (a.lossCp || 0);
  });

  const rxItems = sortedRx.slice(0, 3);
  const unsolvedCount = mistakeBook.filter((m) => !m.solved).length;
  const avgLossPawns = (totalLossCp / mistakeBook.length / 100).toFixed(1);

  let primarySymptom = '中局子力受攻漏算与攻防转换脱节';
  let prescriptionSummary = '优先完成 3 道高损实战败着重练，强化受攻子保护与先手反击意识。';
  let recommendedKind: SkillPrescriptionReport['recommendedKind'] = rxItems.length > 0 ? 'mistake-rx' : 'tactic';
  let recommendedActionLabel = rxItems.length > 0 ? `启动 ${rxItems.length} 题靶向纠错` : '加练基本杀法';

  if (missedTacticCount >= Math.ceil(mistakeBook.length * 0.35)) {
    primarySymptom = `战术嗅觉盲区（累计漏看 ${missedTacticCount} 次闪击/卧槽/双捉先手）`;
    prescriptionSummary = '实战中多次错失一锤定音的战术手筋，建议先刷完今日错题处方，再温习基本杀法百科。';
  } else if (weakestPhase === 'opening') {
    primarySymptom = '前 16 手出子效率偏缓，易被对方抢占中路或肋道先手';
    prescriptionSummary = '开局阶段失误占比最高，建议通过靶向错题矫正出子次序，配合定式背谱巩固主武器。';
  } else if (weakestPhase === 'endgame') {
    primarySymptom = '残局简化与收官算度不足，优势盘面易走缓或漏防冷着';
    prescriptionSummary = '残局失误集中，完成错题处方后建议加练「实用残局定式」车兵/马兵必胜例。';
    if (unsolvedCount === 0) {
      recommendedKind = 'endgame';
      recommendedActionLabel = '特训残局定式';
    }
  }

  return {
    totalMistakes: mistakeBook.length,
    unsolvedCount,
    weakestPhase,
    weakestPhaseLabel,
    phaseCounts,
    avgLossPawns,
    primarySymptom,
    prescriptionSummary,
    recommendedActionLabel,
    recommendedKind,
    rxItems,
  };
}
