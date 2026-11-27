import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  RotateCcw,
  Sparkles,
  Swords,
} from 'lucide-react';
import { Camp, DifficultyLevel, UserPreferences } from '../types/xiangqi';
import { engineClient } from '../utils/engineClient';
import {
  applyMoveOnBoard,
  coordsToIccs,
  evaluateBoardEndState,
  formatChineseMove,
  getAllLegalMoves,
  iccsToCoords,
  isCampInCheck,
  parseFen,
  serializeFen,
} from '../utils/xiangqiRules';
import { playInvalidTapSound, playWoodClackSound } from '../utils/soundEffects';
import { BoardArrow, XiangqiBoard } from './XiangqiBoard';

export interface MicroPracticeTask {
  id: string;
  sourceKind: 'mistake' | 'anti-trap' | 'tactic' | 'endgame';
  title: string;
  subtitle: string;
  fen: string;
  camp: Camp;
  solutionIccs: string[];
  badMoveIccs?: string;
  badMoveLabel?: string;
  bestMoveLabel?: string;
  lossCp?: number;
  principle: string;
  sparringRounds?: number;
  sparringDifficulty?: DifficultyLevel;
}

export interface MicroPracticeReceipt {
  taskId: string;
  sourceKind: MicroPracticeTask['sourceKind'];
  solvedCleanly: boolean;
  attemptsOnKeyMove: number;
  sparringCompletedRounds: number;
  sparringTargetRounds: number;
  finalEvalCp: number;
  wonByCheckmate: boolean;
}

interface MicroPracticeRunnerProps {
  task: MicroPracticeTask;
  prefs: UserPreferences;
  onExit: () => void;
  onComplete: (receipt: MicroPracticeReceipt) => void;
  onNextTask?: () => void;
  hasNextTask?: boolean;
}

type RunnerStage = 'solve' | 'sparring' | 'receipt';

function formatPawnScore(cp: number, camp: Camp): string {
  const rel = camp === 'red' ? cp : -cp;
  const pawns = rel / 100;
  if (Math.abs(pawns) >= 50) {
    return pawns > 0 ? '胜势确立' : '陷入败势';
  }
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(1)} 兵`;
}

export const MicroPracticeRunner: React.FC<MicroPracticeRunnerProps> = ({
  task,
  prefs,
  onExit,
  onComplete,
  onNextTask,
  hasNextTask,
}) => {
  const initialParsed = useMemo(() => parseFen(task.fen), [task.fen]);
  const [board, setBoard] = useState(initialParsed.board);
  const [turn, setTurn] = useState<Camp>(initialParsed.turn);
  const [stage, setStage] = useState<RunnerStage>('solve');
  const [solutionCursor, setSolutionCursor] = useState(0);
  const [selectedSquare, setSelectedSquare] = useState<{ row: number; col: number } | null>(null);
  const [lastMove, setLastMove] = useState<{ fromRow: number; fromCol: number; toRow: number; toCol: number } | null>(null);
  const [wrongMoveIccs, setWrongMoveIccs] = useState<string | null>(null);
  const [showHintArrow, setShowHintArrow] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string>(task.principle);

  const targetRounds = task.sparringRounds ?? 3;
  const [sparringRound, setSparringRound] = useState(0);
  const [aiThinking, setAiThinking] = useState(false);
  const [liveEvalCp, setLiveEvalCp] = useState<number>(0);
  const [wonByCheckmate, setWonByCheckmate] = useState(false);
  const [receiptSent, setReceiptSent] = useState(false);
  const recentFensRef = useRef<string[]>([task.fen]);
  const timerRef = useRef<number | null>(null);

  const resetRunner = useCallback(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const parsed = parseFen(task.fen);
    setBoard(parsed.board);
    setTurn(parsed.turn);
    setStage('solve');
    setSolutionCursor(0);
    setSelectedSquare(null);
    setLastMove(null);
    setWrongMoveIccs(null);
    setShowHintArrow(false);
    setAttempts(0);
    setSparringRound(0);
    setAiThinking(false);
    setLiveEvalCp(0);
    setWonByCheckmate(false);
    setReceiptSent(false);
    setStatusMessage(task.principle);
    recentFensRef.current = [task.fen];
  }, [task]);

  useEffect(() => {
    resetRunner();
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [resetRunner]);

  const legalMoves = useMemo(() => {
    if (stage === 'receipt' || aiThinking || turn !== task.camp) return [];
    return getAllLegalMoves(board, turn);
  }, [board, turn, stage, aiThinking, task.camp]);

  const selectedTargets = useMemo(() => {
    if (!selectedSquare) return [];
    return legalMoves
      .filter((m) => m.fromRow === selectedSquare.row && m.fromCol === selectedSquare.col)
      .map((m) => ({ toRow: m.toRow, toCol: m.toCol }));
  }, [legalMoves, selectedSquare]);

  const inCheckCamp = useMemo(() => {
    if (isCampInCheck(board, 'red')) return 'red';
    if (isCampInCheck(board, 'black')) return 'black';
    return null;
  }, [board]);

  const finishWithReceipt = useCallback(
    async (finalBoard: typeof board, finalTurn: Camp, completedRounds: number, mated: boolean) => {
      let evalCp = task.camp === 'red' ? 320 : -320;
      if (mated) {
        evalCp = task.camp === 'red' ? 9999 : -9999;
      } else {
        try {
          const evalRes = await engineClient.analyze(serializeFen(finalBoard, finalTurn), {
            maxDepth: 4,
            timeLimitMs: 360,
            multiPv: 1,
          });
          evalCp = evalRes.scoreCp;
        } catch {
          // keep fallback estimate
        }
      }
      setLiveEvalCp(evalCp);
      setWonByCheckmate(mated);
      setStage('receipt');
      if (!receiptSent) {
        setReceiptSent(true);
        onComplete({
          taskId: task.id,
          sourceKind: task.sourceKind,
          solvedCleanly: attempts === 0 && !showHintArrow,
          attemptsOnKeyMove: attempts,
          sparringCompletedRounds: completedRounds,
          sparringTargetRounds: targetRounds,
          finalEvalCp: evalCp,
          wonByCheckmate: mated,
        });
      }
    },
    [attempts, onComplete, receiptSent, showHintArrow, targetRounds, task.camp, task.id, task.sourceKind]
  );

  const runEngineSparringReply = useCallback(
    (nextBoard: typeof board, nextTurn: Camp, completedHumanRounds: number) => {
      const fenNow = serializeFen(nextBoard, nextTurn);
      const status = evaluateBoardEndState(nextBoard, nextTurn, 0);
      if (status) {
        const mated = status.winner === task.camp;
        void finishWithReceipt(nextBoard, nextTurn, completedHumanRounds, mated);
        return;
      }

      if (completedHumanRounds >= targetRounds) {
        void finishWithReceipt(nextBoard, nextTurn, completedHumanRounds, false);
        return;
      }

      setAiThinking(true);
      timerRef.current = window.setTimeout(async () => {
        try {
          const reply = await engineClient.pickBotMove(
            fenNow,
            task.sparringDifficulty || 'am-3',
            recentFensRef.current
          );
          if (!reply?.iccs) {
            setAiThinking(false);
            void finishWithReceipt(nextBoard, nextTurn, completedHumanRounds, true);
            return;
          }
          const coords = iccsToCoords(reply.iccs);
          if (!coords) {
            setAiThinking(false);
            void finishWithReceipt(nextBoard, nextTurn, completedHumanRounds, false);
            return;
          }
          const { nextBoard: afterAi, captured } = applyMoveOnBoard(
            nextBoard,
            coords.fromRow,
            coords.fromCol,
            coords.toRow,
            coords.toCol
          );
          const afterTurn: Camp = nextTurn === 'red' ? 'black' : 'red';
          const notation = formatChineseMove(
            nextBoard,
            coords.fromRow,
            coords.fromCol,
            coords.toRow,
            coords.toCol
          );
          recentFensRef.current = [...recentFensRef.current.slice(-6), serializeFen(afterAi, afterTurn)];
          setBoard(afterAi);
          setTurn(afterTurn);
          setLastMove(coords);
          setAiThinking(false);
          if (prefs.soundEnabled) {
            playWoodClackSound(coords.toRow, coords.toCol, {
              isCapture: Boolean(captured),
              isCheck: isCampInCheck(afterAi, afterTurn),
              enabled: true,
            });
          }
          setStatusMessage(
            `对手应以「${notation}」，请继续稳守或扩大优势（第 ${Math.min(
              completedHumanRounds + 1,
              targetRounds
            )}/${targetRounds} 回合）。`
          );

          const postStatus = evaluateBoardEndState(afterAi, afterTurn, 0);
          if (postStatus) {
            void finishWithReceipt(afterAi, afterTurn, completedHumanRounds, postStatus.winner === task.camp);
          }
        } catch {
          setAiThinking(false);
          void finishWithReceipt(nextBoard, nextTurn, completedHumanRounds, false);
        }
      }, 320);
    },
    [finishWithReceipt, prefs.soundEnabled, targetRounds, task.camp, task.sparringDifficulty]
  );

  const executeHumanMove = useCallback(
    (fromRow: number, fromCol: number, toRow: number, toCol: number) => {
      if (stage === 'receipt' || aiThinking || turn !== task.camp) return;
      const isLegal = legalMoves.some(
        (m) => m.fromRow === fromRow && m.fromCol === fromCol && m.toRow === toRow && m.toCol === toCol
      );
      if (!isLegal) return;

      const iccs = coordsToIccs(fromRow, fromCol, toRow, toCol);
      const notation = formatChineseMove(board, fromRow, fromCol, toRow, toCol);

      if (stage === 'solve') {
        const expectedIccs = task.solutionIccs[solutionCursor];
        if (expectedIccs && iccs !== expectedIccs) {
          setAttempts((n) => n + 1);
          setWrongMoveIccs(iccs);
          setSelectedSquare(null);
          if (prefs.soundEnabled) playInvalidTapSound(true);
          setStatusMessage(`「${notation}」未切中要害（红虚线箭头），可再试一手或点击「看提示」对比正着。`);
          return;
        }

        const { nextBoard, captured } = applyMoveOnBoard(board, fromRow, fromCol, toRow, toCol);
        const nextTurn: Camp = turn === 'red' ? 'black' : 'red';
        setBoard(nextBoard);
        setTurn(nextTurn);
        setLastMove({ fromRow, fromCol, toRow, toCol });
        setSelectedSquare(null);
        setWrongMoveIccs(null);
        setShowHintArrow(false);
        recentFensRef.current = [...recentFensRef.current.slice(-6), serializeFen(nextBoard, nextTurn)];
        if (prefs.soundEnabled) {
          playWoodClackSound(toRow, toCol, {
            isCapture: Boolean(captured),
            isCheck: isCampInCheck(nextBoard, nextTurn),
            enabled: true,
          });
        }

        const status = evaluateBoardEndState(nextBoard, nextTurn, 0);
        if (status && status.winner === task.camp) {
          setStatusMessage(`正着「${notation}」一击绝杀！`);
          void finishWithReceipt(nextBoard, nextTurn, targetRounds, true);
          return;
        }

        const nextIndex = solutionCursor + 1;
        if (nextIndex < task.solutionIccs.length) {
          const replyIccs = task.solutionIccs[nextIndex];
          const replyCoords = iccsToCoords(replyIccs);
          if (replyCoords) {
            setAiThinking(true);
            setStatusMessage(`好棋「${notation}」！对手被迫应招，请继续走下一步杀招。`);
            timerRef.current = window.setTimeout(() => {
              const { nextBoard: afterReply, captured: repCap } = applyMoveOnBoard(
                nextBoard,
                replyCoords.fromRow,
                replyCoords.fromCol,
                replyCoords.toRow,
                replyCoords.toCol
              );
              const afterTurn: Camp = nextTurn === 'red' ? 'black' : 'red';
              setBoard(afterReply);
              setTurn(afterTurn);
              setLastMove(replyCoords);
              setSolutionCursor(nextIndex + 1);
              setAiThinking(false);
              if (prefs.soundEnabled) {
                playWoodClackSound(replyCoords.toRow, replyCoords.toCol, {
                  isCapture: Boolean(repCap),
                  isCheck: isCampInCheck(afterReply, afterTurn),
                  enabled: true,
                });
              }
              if (nextIndex + 1 >= task.solutionIccs.length) {
                if (targetRounds <= 0) {
                  void finishWithReceipt(afterReply, afterTurn, 0, false);
                } else {
                  setStage('sparring');
                  setSparringRound(0);
                  setStatusMessage(`破招成功！请继续与引擎实战稳守 ${targetRounds} 回合以巩固棋感。`);
                }
              }
            }, 340);
            return;
          }
        }

        if (targetRounds <= 0) {
          void finishWithReceipt(nextBoard, nextTurn, 0, false);
          return;
        }
        setStage('sparring');
        setSparringRound(0);
        setStatusMessage(`找到正着「${notation}」！进入 3 回合微实战：稳守胜势。`);
        runEngineSparringReply(nextBoard, nextTurn, 0);
        return;
      }

      if (stage === 'sparring') {
        const { nextBoard, captured } = applyMoveOnBoard(board, fromRow, fromCol, toRow, toCol);
        const nextTurn: Camp = turn === 'red' ? 'black' : 'red';
        const nextRound = sparringRound + 1;
        setBoard(nextBoard);
        setTurn(nextTurn);
        setLastMove({ fromRow, fromCol, toRow, toCol });
        setSelectedSquare(null);
        setSparringRound(nextRound);
        recentFensRef.current = [...recentFensRef.current.slice(-6), serializeFen(nextBoard, nextTurn)];
        if (prefs.soundEnabled) {
          playWoodClackSound(toRow, toCol, {
            isCapture: Boolean(captured),
            isCheck: isCampInCheck(nextBoard, nextTurn),
            enabled: true,
          });
        }
        runEngineSparringReply(nextBoard, nextTurn, nextRound);
      }
    },
    [
      aiThinking,
      board,
      finishWithReceipt,
      legalMoves,
      prefs.soundEnabled,
      runEngineSparringReply,
      solutionCursor,
      sparringRound,
      stage,
      targetRounds,
      task.camp,
      task.solutionIccs,
      turn,
    ]
  );

  const handleSquareClick = useCallback(
    (row: number, col: number) => {
      if (stage === 'receipt' || aiThinking || turn !== task.camp) return;
      const clicked = board[row][col];
      if (selectedSquare) {
        if (selectedSquare.row === row && selectedSquare.col === col) {
          setSelectedSquare(null);
          return;
        }
        const matched = legalMoves.find(
          (m) =>
            m.fromRow === selectedSquare.row &&
            m.fromCol === selectedSquare.col &&
            m.toRow === row &&
            m.toCol === col
        );
        if (matched) {
          executeHumanMove(matched.fromRow, matched.fromCol, matched.toRow, matched.toCol);
          return;
        }
      }
      if (clicked && clicked.camp === task.camp) {
        setSelectedSquare({ row, col });
      } else {
        setSelectedSquare(null);
      }
    },
    [aiThinking, board, executeHumanMove, legalMoves, selectedSquare, stage, task.camp, turn]
  );

  const boardArrows = useMemo<BoardArrow[]>(() => {
    const list: BoardArrow[] = [];
    if (stage === 'solve') {
      const badIccs = wrongMoveIccs || (solutionCursor === 0 ? task.badMoveIccs : undefined);
      if (badIccs) {
        list.push({
          iccs: badIccs,
          color: '#C73E3A',
          dashed: true,
          label: wrongMoveIccs ? '误着' : '原着',
        });
      }
      if (showHintArrow && task.solutionIccs[solutionCursor]) {
        list.push({
          iccs: task.solutionIccs[solutionCursor],
          color: '#1F9E6B',
          label: '正着',
        });
      }
    }
    return list;
  }, [showHintArrow, solutionCursor, stage, task.badMoveIccs, task.solutionIccs, wrongMoveIccs]);

  const flipped = task.camp === 'black';

  return (
    <div className="w-full max-w-5xl mx-auto flex flex-col lg:grid lg:grid-cols-[minmax(0,520px)_minmax(300px,1fr)] lg:items-start gap-3 lg:gap-5 py-1">
      {/* 左侧/主视区：紧凑顶栏 + 棋盘 + 底部拇指栏 */}
      <div className="flex flex-col gap-2 w-full">
        <div className="flex items-center justify-between gap-2 min-h-[40px]">
          <button
            type="button"
            onClick={onExit}
            className="min-h-[40px] px-2.5 -ml-1 rounded-xl text-[13px] font-semibold xq-text-secondary hover:text-[var(--xq-text-primary)] hover:bg-[var(--xq-bg-hover)] transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            返回
          </button>

          <div className="min-w-0 text-center flex-1">
            <div className="text-[13.5px] font-bold xq-text-primary truncate">{task.title}</div>
            <div className="text-[11px] xq-text-muted truncate font-mono-tabular">
              {stage === 'solve'
                ? '第 1 幕 · 找关键正着'
                : stage === 'sparring'
                ? `第 2 幕 · 稳守胜势 ${Math.min(sparringRound + 1, targetRounds)}/${targetRounds}`
                : '第 3 幕 · 成长回执'}
            </div>
          </div>

          <span
            className="text-[11.5px] font-semibold font-mono-tabular whitespace-nowrap shrink-0"
            style={{ color: 'var(--xq-accent-gold)' }}
          >
            {stage === 'solve' ? '1/3' : stage === 'sparring' ? '2/3' : '3/3'}
          </span>
        </div>

        {/* 棋盘舞台 */}
        <div className="xq-board-stage mx-auto w-full max-w-[min(100%,calc(100dvh-270px))] lg:max-w-[520px]">
          <XiangqiBoard
            board={board}
            flipped={flipped}
            themeId={prefs.boardThemeId}
            fontScheme={prefs.fontScheme}
            effectsLevel="full"
            soundEnabled={prefs.soundEnabled}
            craftStyle={prefs.pieceCraft}
            boardMaterial={prefs.boardMaterial}
            showCoordinates={prefs.showCoordinates}
            selectedSquare={selectedSquare}
            legalTargets={selectedTargets}
            lastMove={lastMove}
            arrows={boardArrows}
            inkEffectsEnabled={prefs.inkEffectsEnabled}
            inCheckCamp={inCheckCamp}
            canDragPiece={(p) => stage !== 'receipt' && !aiThinking && p.camp === task.camp && turn === task.camp}
            getLegalTargetsForDrag={(r, c) =>
              legalMoves.filter((m) => m.fromRow === r && m.fromCol === c).map((m) => ({ toRow: m.toRow, toCol: m.toCol }))
            }
            onDropMove={executeHumanMove}
            onSquareClick={handleSquareClick}
          />
        </div>

        {/* 棋盘下极简讲解条 */}
        <div
          className="rounded-xl border xq-elevated px-3.5 py-2.5 text-[12.5px] leading-relaxed"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="font-semibold xq-text-primary inline-flex items-center gap-1.5">
              {stage === 'sparring' ? (
                <Swords className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
              ) : stage === 'receipt' ? (
                <CheckCircle2 className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-jade)' }} />
              ) : (
                <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-crimson)' }} />
              )}
              {stage === 'solve'
                ? '破招指引'
                : stage === 'sparring'
                ? aiThinking
                  ? '引擎思考应对中…'
                  : `微实战巩固（第 ${Math.min(sparringRound + 1, targetRounds)}/${targetRounds} 回合）`
                : '本次巩固完成'}
            </span>
            {typeof task.lossCp === 'number' && task.lossCp > 0 && stage === 'solve' && (
              <span
                className="text-[11px] font-semibold font-mono-tabular whitespace-nowrap"
                style={{ color: 'var(--xq-accent-crimson)' }}
              >
                原着亏 {(task.lossCp / 100).toFixed(1)} 兵
              </span>
            )}
          </div>
          <p className="text-[12.5px] xq-text-secondary">{statusMessage}</p>
        </div>

        {/* 底部拇指操作栏 */}
        {stage !== 'receipt' ? (
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={resetRunner}
              className="min-h-[44px] rounded-xl xq-btn-secondary text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              重练本局
            </button>
            <button
              type="button"
              disabled={stage !== 'solve'}
              onClick={() => setShowHintArrow((v) => !v)}
              className="min-h-[44px] rounded-xl xq-btn-secondary text-[13px] font-semibold disabled:opacity-40 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Eye className="w-4 h-4" style={{ color: 'var(--xq-accent-jade)' }} />
              {showHintArrow ? '隐藏正着' : '看提示'}
            </button>
            <button
              type="button"
              onClick={onExit}
              className="min-h-[44px] rounded-xl xq-btn-secondary text-[13px] font-medium xq-text-secondary inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
            >
              稍后再练
            </button>
          </div>
        ) : (
          /* 第 3 幕：真实定量成长回执 */
          <div
            className="rounded-xl border xq-elevated p-4 space-y-3"
            style={{ borderColor: 'var(--xq-accent-jade)' }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11.5px] font-semibold" style={{ color: 'var(--xq-accent-jade)' }}>
                  成长回执
                </div>
                <div className="text-[16px] font-bold xq-text-primary mt-0.5">
                  {wonByCheckmate ? '绝杀通关 · 棋感已巩固' : '成功稳守胜势 · 漏着已巩固'}
                </div>
              </div>
              <CheckCircle2 className="w-6 h-6 shrink-0" style={{ color: 'var(--xq-accent-jade)' }} />
            </div>

            <div
              className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] xq-text-secondary font-mono-tabular border-y py-2.5"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            >
              {typeof task.lossCp === 'number' && task.lossCp > 0 ? (
                <>
                  <span>原着亏 {(task.lossCp / 100).toFixed(1)} 兵</span>
                  <span className="opacity-40">→</span>
                  <span className="font-bold" style={{ color: 'var(--xq-accent-jade)' }}>
                    现局面 {wonByCheckmate ? '一击绝杀' : formatPawnScore(liveEvalCp, task.camp)}
                  </span>
                </>
              ) : (
                <>
                  <span>
                    关键正着：{attempts === 0 && !showHintArrow ? '一次命中' : `尝试 ${attempts + 1} 次`}
                  </span>
                  <span className="opacity-40">·</span>
                  <span className="font-bold" style={{ color: 'var(--xq-accent-jade)' }}>
                    终局评估 {wonByCheckmate ? '绝杀' : formatPawnScore(liveEvalCp, task.camp)}
                  </span>
                </>
              )}
              {task.sourceKind === 'mistake' && (
                <>
                  <span className="opacity-40">·</span>
                  <span>间隔复习箱已升级</span>
                </>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={resetRunner}
                className="min-h-[44px] rounded-xl xq-btn-secondary text-[13px] font-semibold whitespace-nowrap cursor-pointer"
              >
                再练一遍
              </button>
              {hasNextTask && onNextTask ? (
                <button
                  type="button"
                  onClick={onNextTask}
                  className="min-h-[44px] rounded-xl xq-btn-primary text-[13px] font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  下一题微实战
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onExit}
                  className="min-h-[44px] rounded-xl xq-btn-primary text-[13px] font-bold whitespace-nowrap cursor-pointer"
                >
                  返回棋力评测
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 桌面端右侧棋理卡片 */}
      <aside
        className="hidden lg:flex flex-col gap-3 rounded-2xl border xq-elevated p-4"
        style={{ borderColor: 'var(--xq-border-subtle)' }}
      >
        <div>
          <div className="text-[11px] font-semibold xq-text-muted">{task.subtitle}</div>
          <h3 className="text-[16px] font-bold xq-text-primary mt-0.5">{task.title}</h3>
        </div>

        <div
          className="space-y-2 text-[12.5px] xq-text-secondary border-t pt-3"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          <div className="font-semibold xq-text-primary">三幕训练流程</div>
          <div className={stage === 'solve' ? 'xq-text-primary font-semibold' : 'opacity-65'}>
            1. 破招找正着（红/绿箭头对比，无扣血惩罚）
          </div>
          <div className={stage === 'sparring' ? 'xq-text-primary font-semibold' : 'opacity-65'}>
            2. 连战引擎 {targetRounds} 回合，把优势走稳
          </div>
          <div className={stage === 'receipt' ? 'font-semibold' : 'opacity-65'} style={stage === 'receipt' ? { color: 'var(--xq-accent-jade)' } : undefined}>
            3. 生成分值扭转回执并更新间隔复习
          </div>
        </div>

        {(task.badMoveLabel || task.bestMoveLabel) && (
          <div
            className="border-t pt-3 space-y-1.5 text-[12px]"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            {task.badMoveLabel && (
              <div style={{ color: 'var(--xq-accent-crimson)' }}>原着/陷阱：{task.badMoveLabel}</div>
            )}
            {showHintArrow && task.bestMoveLabel && (
              <div style={{ color: 'var(--xq-accent-jade)' }}>正着参考：{task.bestMoveLabel}</div>
            )}
          </div>
        )}

        <div
          className="border-t pt-3 text-[12.5px] leading-relaxed xq-text-secondary"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          <div className="text-[11px] font-semibold xq-text-muted mb-1">核心棋理</div>
          {task.principle}
        </div>
      </aside>
    </div>
  );
};
