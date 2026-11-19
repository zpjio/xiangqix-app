/**
 * 象棋X (@xiangqix/core) 跨端核心层零 DOM 依赖回归验收测试集
 *
 * 运行方式：
 *   npx tsx docs/handoff/verify-core-handoff.ts
 *
 * 用途：
 *   供接手 Taro 4 微信小程序 / iOS / Android / HarmonyOS NEXT 的研发同事一键验证：
 *   1. 中国象棋规则引擎（走法生成、蹩马腿、塞象眼、飞将、将死/困毙、中国纵线记谱）
 *   2. 多分支 PGN 树解析与无损往返序列化（主变 + 分支变着 + 单手中文批注）
 *   3. 战术雷达（受攻险地检测、蹩马腿/塞象眼可视化阻挡诊断）
 *   4. 多端云存档无损深度合并（mergeProgressBackup）与积分账本幂等性
 *   5. 东方器物工坊（荣誉积分解锁校验与偏好安全回退）
 */

import assert from 'node:assert/strict';
import {
  applyMoveOnBoard,
  evaluateBoardEndState,
  formatChineseMove,
  getLegalMovesForSquare,
  isCampInCheck,
  parseFen,
  serializeFen,
  STANDARD_FEN,
} from '../../src/utils/xiangqiRules';
import {
  parseBranchedPgn,
  restoreStudyBranchesFromPgn,
  serializeStudyBranchesToPgn,
} from '../../src/utils/branchPgn';
import { analyzeBoardTactics, diagnoseBlockedMove } from '../../src/utils/tacticalRadar';
import { DEFAULT_PREFS, DEFAULT_PROGRESS, mergeProgressBackup } from '../../src/utils/storage';
import { createDefaultPointsWallet, grantIdempotentReward } from '../../src/utils/pointsLedger';
import {
  isBoardMaterialUnlocked,
  isPieceCraftUnlocked,
  sanitizeUnlockedPreferences,
} from '../../src/utils/craftWorkshop';

function runCoreHandoffVerification() {
  // 1. 标准起始局面与纵线记谱校验
  const start = parseFen(STANDARD_FEN);
  assert.equal(start.turn, 'red');
  const redRightCannonMoves = getLegalMovesForSquare(start.board, 7, 7);
  assert.ok(redRightCannonMoves.some((m) => m.toRow === 7 && m.toCol === 4), '红右炮应可平五');
  const cannonNotation = formatChineseMove(start.board, 7, 7, 7, 4);
  assert.equal(cannonNotation, '炮二平五');

  const afterCannon = applyMoveOnBoard(start.board, 7, 7, 7, 4);
  const fenAfterCannon = serializeFen(afterCannon.nextBoard, 'black', 0, 1);
  assert.ok(fenAfterCannon.includes(' b '), '走子后应切换为黑方行棋');

  // 2. 蹩马腿阻挡原因诊断校验
  const customBlockedFen = '4k4/9/9/9/9/9/9/4P4/4N4/4K4 w - - 0 1';
  const blockedPos = parseFen(customBlockedFen);
  const horseDiag = diagnoseBlockedMove(blockedPos.board, 8, 4, 6, 3);
  assert.ok(horseDiag && horseDiag.label.includes('蹩马腿'), '应准确识别蹩马腿阻挡文案');
  assert.deepEqual(horseDiag?.blockerPos, { row: 7, col: 4 }, '应准确返回马腿阻挡格坐标');

  // 3. 对面笑一步绝杀与将军判定校验
  const mateFen = '3k5/9/3K5/9/9/9/9/9/9/R8 w - - 0 1';
  const matePos = parseFen(mateFen);
  const afterRookMate = applyMoveOnBoard(matePos.board, 9, 0, 0, 0);
  assert.equal(isCampInCheck(afterRookMate.nextBoard, 'black'), true);
  const endState = evaluateBoardEndState(afterRookMate.nextBoard, 'black', 0);
  assert.equal(endState?.winner, 'red');
  assert.equal(endState?.reason, 'checkmate');

  // 4. 多分支 PGN + 中文批注无损往返序列化校验
  const pgnOut = serializeStudyBranchesToPgn({
    title: '中炮对屏风马与顺炮研究',
    redName: '红方',
    blackName: '黑方',
    baseFen: STANDARD_FEN,
    branches: [
      {
        id: 'main',
        label: '主变',
        forkPly: 0,
        moves: [
          { ply: 1, camp: 'red', iccs: 'h2e2', notation: '炮二平五', comment: '当头炮正着' },
          { ply: 2, camp: 'black', iccs: 'h9g7', notation: '马8进7', comment: '屏风马应手' },
        ],
      },
      {
        id: 'var-1',
        label: '变1 · 顺炮',
        forkPly: 1,
        moves: [
          { ply: 1, camp: 'red', iccs: 'h2e2', notation: '炮二平五' },
          { ply: 2, camp: 'black', iccs: 'h7e7', notation: '炮8平5', comment: '顺炮横车对直车' },
        ],
      },
    ],
  });
  const parsedTree = parseBranchedPgn(pgnOut);
  assert.equal(parsedTree.totalBranches, 1, '多分支 PGN 应包含 1 处括号变着分叉');
  const restored = restoreStudyBranchesFromPgn(pgnOut);
  assert.ok(restored && restored.branches.length === 2, '应完整还原主变与顺炮共 2 条路线');
  assert.equal(restored?.branches[0].moves[0].comment, '当头炮正着');
  assert.equal(restored?.branches[1].moves[1].comment, '顺炮横车对直车');

  // 5. 多端存档深度合并与积分幂等校验
  let walletA = createDefaultPointsWallet(false);
  walletA = grantIdempotentReward(walletA, {
    action: 'daily_puzzle',
    title: '每日一局破关',
    amount: 20,
    idempotencyKey: 'daily_puzzle:2026-11-19',
    dailyTaskId: 'daily_puzzle',
  }).nextWallet;

  let walletB = createDefaultPointsWallet(false);
  walletB = grantIdempotentReward(walletB, {
    action: 'daily_puzzle',
    title: '每日一局破关',
    amount: 20,
    idempotencyKey: 'daily_puzzle:2026-11-19',
    dailyTaskId: 'daily_puzzle',
  }).nextWallet;
  walletB = grantIdempotentReward(walletB, {
    action: 'daily_play',
    title: '每日对弈完赛',
    amount: 15,
    idempotencyKey: 'daily_play:2026-11-19',
    dailyTaskId: 'daily_play',
  }).nextWallet;

  const progressA = {
    ...DEFAULT_PROGRESS,
    solvedPuzzles: { p1: { bestMoves: 5, solvedAt: 100 } },
    pointsWallet: walletA,
  };
  const progressB = {
    ...DEFAULT_PROGRESS,
    solvedPuzzles: { p1: { bestMoves: 3, solvedAt: 200 }, p2: { bestMoves: 4, solvedAt: 300 } },
    pointsWallet: walletB,
  };
  const merged = mergeProgressBackup(progressA, progressB);
  assert.equal(merged.solvedPuzzles.p1.bestMoves, 3, '深度合并应保留最少破局步数');
  assert.ok(merged.solvedPuzzles.p2, '深度合并应保留新增通关残局');
  assert.equal(
    merged.pointsWallet?.balance,
    walletB.balance,
    '相同 idempotencyKey 的积分奖励在多端合并时严禁重复累加'
  );

  // 6. 战术雷达与器物荣誉解锁校验
  const radar = analyzeBoardTactics(start.board, 'red', { row: 7, col: 7 }, redRightCannonMoves);
  assert.ok(radar.captureTargets.size > 0, '起始局面红炮应识别出中卒吃子目标');

  const starterWalletWithWelcome = createDefaultPointsWallet(true); // 含迎新礼包 100 荣誉积分
  assert.equal(
    isBoardMaterialUnlocked('nanmu', starterWalletWithWelcome),
    true,
    '累计获得 100 荣誉积分应解锁金丝楠木棋盘'
  );
  assert.equal(
    isPieceCraftUnlocked('jade-white', starterWalletWithWelcome),
    false,
    '未达 180 荣誉积分时羊脂白玉应保持锁定'
  );
  const sanitized = sanitizeUnlockedPreferences(
    { ...DEFAULT_PREFS, pieceCraft: 'jade-white' },
    starterWalletWithWelcome
  );
  assert.equal(sanitized.pieceCraft, 'boxwood-ebony', '未解锁器物应安全回退至默认黄杨木雕');

  console.log('CORE_HANDOFF_VERIFICATION_PASSED: 6/6 suites OK (0 DOM dependencies)');
}

runCoreHandoffVerification();
