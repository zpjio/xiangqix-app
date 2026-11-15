import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Brain,
  CheckCircle2,
  ChevronLeft,
  Eye,
  EyeOff,
  RotateCcw,
} from 'lucide-react';
import { BLINDFOLD_DRILLS } from '../data/blindfoldDrills';
import { BlindfoldDrillItem, BlindfoldModeType, Camp, UserPreferences, UserProgress } from '../types/xiangqi';
import { engineClient } from '../utils/engineClient';
import {
  playCheckmateFanfareSound,
  playInvalidTapSound,
  playWoodClackSound,
  speakXiangqiMove,
  triggerHapticFeedback,
} from '../utils/soundEffects';
import {
  applyMoveOnBoard,
  BoardMatrix,
  coordsToIccs,
  evaluateBoardEndState,
  formatChineseMove,
  getLegalMovesForSquare,
  iccsToCoords,
  isCampInCheck,
  parseFen,
  serializeFen,
} from '../utils/xiangqiRules';
import { SegmentedTabs } from './ui/SegmentedTabs';
import { BoardMoveEffect, SealStampInfo, XiangqiBoard } from './XiangqiBoard';

interface BlindfoldTrainViewProps {
  prefs: UserPreferences;
  progress: UserProgress;
  onClearBlindfold: (drillId: string, attempts: number) => void;
}

type DrillFilter = 'all' | BlindfoldModeType;

export const BlindfoldTrainView: React.FC<BlindfoldTrainViewProps> = ({
  prefs,
  progress,
  onClearBlindfold,
}) => {
  const [filter, setFilter] = useState<DrillFilter>('all');
  const [selectedDrill, setSelectedDrill] = useState<BlindfoldDrillItem | null>(null);

  // 共享棋盘与尝试状态
  const [board, setBoard] = useState<BoardMatrix>(() => parseFen(BLINDFOLD_DRILLS[0].baseFen).board);
  const [turn, setTurn] = useState<Camp>('red');
  const [movesIccs, setMovesIccs] = useState<string[]>([]);
  const [movesNotation, setMovesNotation] = useState<string[]>([]);
  const [lastMove, setLastMove] = useState<{ fromRow: number; fromCol: number; toRow: number; toCol: number } | null>(null);
  const [selectedSquare, setSelectedSquare] = useState<{ row: number; col: number } | null>(null);
  const [moveEffect, setMoveEffect] = useState<BoardMoveEffect | null>(null);
  const [solvedNow, setSolvedNow] = useState(false);
  const [failedNow, setFailedNow] = useState(false);
  const [sealDismissed, setSealDismissed] = useState(false);
  const [isResponding, setIsResponding] = useState(false);
  const [attempts, setAttempts] = useState(1);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // 读谱心算模式：验证成功后展示最终盘面与逐步核对
  const [readRevealStep, setReadRevealStep] = useState<number>(0);

  // 全盲隐子模式：记忆偷看控制
  const [isPeeking, setIsPeeking] = useState(true);

  const clearedMap = progress.blindfoldCleared || {};
  const clearedCount = Object.keys(clearedMap).length;

  const filteredDrills = useMemo(() => {
    if (filter === 'all') return BLINDFOLD_DRILLS;
    return BLINDFOLD_DRILLS.filter((d) => d.mode === filter);
  }, [filter]);

  useEffect(() => {
    if (!moveEffect) return;
    const t = window.setTimeout(() => setMoveEffect(null), 900);
    return () => window.clearTimeout(t);
  }, [moveEffect]);

  const loadDrill = useCallback((drill: BlindfoldDrillItem) => {
    const parsed = parseFen(drill.baseFen);
    setSelectedDrill(drill);
    setBoard(parsed.board);
    setTurn(parsed.turn);
    setMovesIccs([]);
    setMovesNotation([]);
    setLastMove(null);
    setSelectedSquare(null);
    setMoveEffect(null);
    setSolvedNow(false);
    setFailedNow(false);
    setSealDismissed(false);
    setIsResponding(false);
    setAttempts(1);
    setStatusMessage(null);
    setReadRevealStep(0);
    setIsPeeking(drill.mode === 'full-blind');
  }, []);

  // 读谱心算模式的中文着法流与终局棋盘预计算
  const readModeData = useMemo(() => {
    if (!selectedDrill || selectedDrill.mode !== 'read-target') return null;
    const parsed = parseFen(selectedDrill.baseFen);
    let curBoard = parsed.board;
    const notations: string[] = [];
    const boardsByStep: BoardMatrix[] = [curBoard];
    const lastsByStep: ({ fromRow: number; fromCol: number; toRow: number; toCol: number } | null)[] = [null];

    for (const iccs of selectedDrill.sequenceIccs) {
      const c = iccsToCoords(iccs);
      if (!c) break;
      notations.push(formatChineseMove(curBoard, c.fromRow, c.fromCol, c.toRow, c.toCol));
      curBoard = applyMoveOnBoard(curBoard, c.fromRow, c.fromCol, c.toRow, c.toCol).nextBoard;
      boardsByStep.push(curBoard);
      lastsByStep.push(c);
    }

    return {
      notations,
      boardsByStep,
      lastsByStep,
      totalSteps: notations.length,
    };
  }, [selectedDrill]);

  const executeBlindMove = useCallback(
    (
      fromRow: number,
      fromCol: number,
      toRow: number,
      toCol: number,
      curBoard: BoardMatrix,
      curTurn: Camp,
      historyIccs: string[]
    ) => {
      if (!selectedDrill) return;
      const notation = formatChineseMove(curBoard, fromRow, fromCol, toRow, toCol);
      const iccs = coordsToIccs(fromRow, fromCol, toRow, toCol);
      const { nextBoard, captured } = applyMoveOnBoard(curBoard, fromRow, fromCol, toRow, toCol);
      const nextTurn: Camp = curTurn === 'red' ? 'black' : 'red';
      const inChk = isCampInCheck(nextBoard, nextTurn);
      const end = evaluateBoardEndState(nextBoard, nextTurn, 0);
      const isMate = end?.reason === 'checkmate' || end?.reason === 'stalemate';
      const nextHist = [...historyIccs, iccs];

      setBoard(nextBoard);
      setTurn(nextTurn);
      setMovesIccs(nextHist);
      setMovesNotation((prev) => [...prev, notation]);
      setLastMove({ fromRow, fromCol, toRow, toCol });
      setSelectedSquare(null);
      setMoveEffect({
        id: Date.now(),
        row: toRow,
        col: toCol,
        isCapture: !!captured,
        isCheck: inChk,
        capturedPiece: captured,
        calloutText: isMate ? '绝杀' : inChk ? '將軍' : captured ? '吃' : undefined,
      });

      playWoodClackSound(toRow, toCol, { isCapture: !!captured, isCheck: inChk, enabled: prefs.soundEnabled });
      if (isMate && end?.winner === 'red') {
        playCheckmateFanfareSound(prefs.soundEnabled);
      }
      // 盲棋下强制播报或至少保持语音清晰提示
      speakXiangqiMove(notation, { isCapture: !!captured, isCheck: inChk, isMate, enabled: prefs.voiceEnabled });
      triggerHapticFeedback(isMate ? 'mate' : inChk ? 'check' : captured ? 'capture' : 'move', prefs.hapticsEnabled);

      if (end) {
        if (end.winner === 'red') {
          setSolvedNow(true);
          setIsPeeking(true);
          setSealDismissed(false);
          setStatusMessage(`全盲破杀达成！显子复盘检验：共 ${Math.ceil(nextHist.length / 2)} 步绝杀`);
          onClearBlindfold(selectedDrill.id, attempts);
        } else {
          setFailedNow(true);
          setIsPeeking(true);
          setStatusMessage('盲走落入下风或未成杀，已显子复盘，可重新挑战');
        }
        return;
      }

      if (curTurn === 'red' && selectedDrill.solutionIccs && Math.ceil(nextHist.length / 2) > Math.ceil(selectedDrill.solutionIccs.length / 2)) {
        setFailedNow(true);
        setIsPeeking(true);
        setStatusMessage('步数超出预期杀招路线，已为你显示真实盘面');
      }
    },
    [selectedDrill, prefs.soundEnabled, prefs.voiceEnabled, prefs.hapticsEnabled, onClearBlindfold, attempts]
  );

  // 全盲模式下黑方自动应手
  useEffect(() => {
    if (!selectedDrill || selectedDrill.mode !== 'full-blind' || isPeeking || turn !== 'black' || solvedNow || failedNow) {
      return;
    }
    let cancelled = false;
    setIsResponding(true);

    const timer = window.setTimeout(async () => {
      try {
        const stepIdx = movesIccs.length;
        const sol = selectedDrill.solutionIccs || [];
        const onScript = stepIdx < sol.length && movesIccs.every((m, idx) => m === sol[idx]);
        let replyIccs: string | null = null;
        if (onScript) {
          replyIccs = sol[stepIdx];
        } else {
          const fen = serializeFen(board, 'black', 0, Math.floor(stepIdx / 2) + 1);
          const res = await engineClient.pickBotMove(fen, 'master');
          replyIccs = res.iccs;
        }
        if (cancelled) return;
        setIsResponding(false);
        if (replyIccs) {
          const c = iccsToCoords(replyIccs);
          if (c) executeBlindMove(c.fromRow, c.fromCol, c.toRow, c.toCol, board, 'black', movesIccs);
        }
      } catch {
        if (!cancelled) setIsResponding(false);
      }
    }, 520);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setIsResponding(false);
    };
  }, [selectedDrill, isPeeking, turn, solvedNow, failedNow, movesIccs, board, executeBlindMove]);

  const handleBoardClick = (row: number, col: number) => {
    if (!selectedDrill || solvedNow || failedNow) return;

    // 1. 读谱心算模式：点击目标落点
    if (selectedDrill.mode === 'read-target') {
      const target = selectedDrill.expectedTargetCoord;
      if (!target) return;
      if (row === target.row && col === target.col) {
        playCheckmateFanfareSound(prefs.soundEnabled);
        triggerHapticFeedback('mate', prefs.hapticsEnabled);
        setSolvedNow(true);
        setReadRevealStep(readModeData?.totalSteps ?? 0);
        setStatusMessage(`心算精准！坐标命中 ${selectedDrill.targetPieceLabel || '目标落点'}，下方可逐步核对推演过程`);
        onClearBlindfold(selectedDrill.id, attempts);
      } else {
        playInvalidTapSound(prefs.soundEnabled);
        triggerHapticFeedback('invalid', prefs.hapticsEnabled);
        setAttempts((a) => a + 1);
        const rowHint = row < target.row ? '再往红方一侧' : row > target.row ? '再往黑方一侧' : '横向纵线方向';
        setStatusMessage(`位置略有偏差（建议${rowHint}推演各手棋子坐标），请再心算一遍`);
      }
      return;
    }

    // 2. 全盲隐子模式：先记住，点击「开始盲走」后才允许走子
    if (isPeeking || isResponding || turn !== 'red') {
      if (isPeeking) {
        setStatusMessage('请先点击「我记住了 · 隐藏棋子盲走」开始测试');
      }
      return;
    }

    if (!selectedSquare) {
      const p = board[row][col];
      if (p && p.camp === 'red') {
        setSelectedSquare({ row, col });
        setStatusMessage(null);
        triggerHapticFeedback('move', prefs.hapticsEnabled);
      } else {
        playInvalidTapSound(prefs.soundEnabled);
        triggerHapticFeedback('invalid', prefs.hapticsEnabled);
        setAttempts((a) => a + 1);
        setStatusMessage('记忆中此处并无红方棋子，请回忆红子准确方位');
      }
      return;
    }

    if (selectedSquare.row === row && selectedSquare.col === col) {
      setSelectedSquare(null);
      return;
    }

    const legals = getLegalMovesForSquare(board, selectedSquare.row, selectedSquare.col);
    if (legals.some((m) => m.toRow === row && m.toCol === col)) {
      setStatusMessage(null);
      executeBlindMove(selectedSquare.row, selectedSquare.col, row, col, board, 'red', movesIccs);
    } else {
      const clickedOwn = board[row][col];
      if (clickedOwn && clickedOwn.camp === 'red') {
        setSelectedSquare({ row, col });
        triggerHapticFeedback('move', prefs.hapticsEnabled);
      } else {
        playInvalidTapSound(prefs.soundEnabled);
        triggerHapticFeedback('invalid', prefs.hapticsEnabled);
        setAttempts((a) => a + 1);
        setSelectedSquare(null);
        setStatusMessage('该落点不符合象棋走法或子力未到位，已取消选子');
      }
    }
  };

  const peekBriefly = () => {
    if (!selectedDrill || selectedDrill.mode !== 'full-blind' || solvedNow || failedNow) return;
    setIsPeeking(true);
    window.setTimeout(() => {
      setIsPeeking(false);
    }, 1800);
  };

  const sealStamp: SealStampInfo | null = useMemo(() => {
    if (sealDismissed || !solvedNow || !selectedDrill) return null;
    return {
      text: selectedDrill.mode === 'read-target' ? '心算成' : '盲杀成',
      tone: 'red',
      subtitle: selectedDrill.title,
    };
  }, [sealDismissed, solvedNow, selectedDrill]);

  if (!selectedDrill) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <div className="text-sm font-bold font-serif-sc xq-text-primary flex items-center gap-2">
              <Brain className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
              <span>盲棋记忆与读谱心算训练</span>
            </div>
            <div className="text-xs xq-text-secondary mt-0.5 font-mono-tabular">
              已通过 {clearedCount} / {BLINDFOLD_DRILLS.length} 项训练 · 在脱离视觉依赖中淬炼大局坐标感
            </div>
          </div>

          <div className="overflow-x-auto no-scrollbar max-w-full self-start sm:self-auto">
            <SegmentedTabs
              ariaLabel="盲棋训练模式过滤"
              value={filter}
              onChange={setFilter}
              items={[
                { id: 'all', label: `全部 (${BLINDFOLD_DRILLS.length})` },
                { id: 'read-target', label: '读谱心算' },
                { id: 'full-blind', label: '全盲隐子' },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredDrills.map((d) => {
            const cleared = clearedMap[d.id];
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => loadDrill(d)}
                className="text-left p-4 rounded-2xl border xq-surface hover:border-[var(--xq-border-strong)] transition-colors cursor-pointer flex flex-col justify-between gap-3"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-serif-sc font-bold text-base xq-text-primary truncate">{d.title}</h3>
                    {cleared ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-jade)' }} />
                    ) : (
                      <Brain className="w-4 h-4 shrink-0 xq-text-muted" />
                    )}
                  </div>
                  <div className="text-xs xq-text-muted mt-1 flex items-center gap-1.5">
                    <span style={{ color: d.mode === 'full-blind' ? 'var(--xq-eval-red)' : 'var(--xq-accent-gold)' }}>
                      {d.mode === 'full-blind' ? '全盲隐子' : '读谱心算'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{d.difficulty}</span>
                  </div>
                  <p className="text-xs xq-text-secondary leading-relaxed mt-2 line-clamp-2">{d.description}</p>
                </div>

                <div
                  className="flex items-center justify-between text-xs pt-2.5 border-t"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <span style={{ color: cleared ? 'var(--xq-accent-jade)' : 'var(--xq-text-secondary)' }}>
                    {cleared ? `已通过 · ${cleared.attempts} 次完成` : '开始训练'}
                  </span>
                  <span className="font-medium flex items-center gap-0.5" style={{ color: 'var(--xq-accent-gold)' }}>
                    进入盲盘 <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const activeIdx = BLINDFOLD_DRILLS.findIndex((d) => d.id === selectedDrill.id);
  const nextDrill = activeIdx >= 0 && activeIdx + 1 < BLINDFOLD_DRILLS.length ? BLINDFOLD_DRILLS[activeIdx + 1] : null;
  const displayBoard =
    selectedDrill.mode === 'read-target' && solvedNow && readModeData
      ? readModeData.boardsByStep[readRevealStep] || board
      : board;
  const displayLastMove =
    selectedDrill.mode === 'read-target' && solvedNow && readModeData
      ? readModeData.lastsByStep[readRevealStep] || null
      : lastMove;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,560px)_1fr] gap-5 items-start">
      <div className="flex flex-col gap-2.5 sm:gap-3">
        <div className="xq-board-stage flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSelectedDrill(null)}
            className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>返回盲棋</span>
          </button>

          <div className="text-right min-w-0">
            <div className="font-serif-sc font-bold text-sm xq-text-primary truncate">{selectedDrill.title}</div>
            <div className="text-[11px] xq-text-muted truncate">
              {selectedDrill.mode === 'full-blind'
                ? isPeeking
                  ? '先记忆子力方位'
                  : '隐子盲走中（轻点交叉点选子/落子）'
                : '读谱推演后在底盘点出目标位置'}
            </div>
          </div>
        </div>

        {/* 任务提示卡片 */}
        <div
          className="xq-board-stage p-2.5 sm:p-3.5 rounded-xl border xq-elevated text-xs xq-text-primary leading-relaxed"
          style={{ borderColor: 'var(--xq-accent-gold)' }}
        >
          <div className="font-semibold mb-1" style={{ color: 'var(--xq-accent-gold)' }}>
            {selectedDrill.mode === 'read-target' ? '读谱心算指令' : '全盲记忆指令'}
          </div>
          <p>{selectedDrill.promptText}</p>
          {selectedDrill.mode === 'read-target' && readModeData && (
            <div className="flex flex-wrap gap-1.5 mt-2">
              {readModeData.notations.map((n, i) => (
                <span
                  key={i}
                  className="px-2 py-1 rounded-lg xq-surface border font-serif-sc font-medium"
                  style={{
                    borderColor:
                      solvedNow && readRevealStep === i + 1 ? 'var(--xq-accent-jade)' : 'var(--xq-border-subtle)',
                    color: i % 2 === 0 ? 'var(--xq-eval-red)' : 'var(--xq-text-primary)',
                  }}
                >
                  {i + 1}. {n}
                </span>
              ))}
            </div>
          )}
        </div>

        <XiangqiBoard
          board={displayBoard}
          flipped={false}
          craftStyle={prefs.pieceCraft}
          boardMaterial={prefs.boardMaterial}
          showCoordinates
          blindfoldMode={selectedDrill.mode === 'full-blind' && !isPeeking && !solvedNow && !failedNow ? 'hide-pieces' : 'none'}
          selectedSquare={selectedSquare}
          legalTargets={[]}
          lastMove={displayLastMove}
          moveEffect={moveEffect}
          inkEffectsEnabled={prefs.inkEffectsEnabled !== false}
          inCheckCamp={isCampInCheck(displayBoard, turn) ? turn : null}
          sealStamp={sealStamp}
          onDismissSeal={() => setSealDismissed(true)}
          onSquareClick={handleBoardClick}
        />

        {/* 全盲记忆控制按钮 */}
        {selectedDrill.mode === 'full-blind' && !solvedNow && !failedNow && (
          <div className="xq-board-stage grid grid-cols-2 gap-2">
            {isPeeking ? (
              <button
                type="button"
                onClick={() => {
                  setIsPeeking(false);
                  setStatusMessage(null);
                }}
                className="col-span-2 min-h-[46px] px-4 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <EyeOff className="w-4 h-4 shrink-0" />
                <span>我记住了 · 隐藏棋子开始盲走</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={peekBriefly}
                  className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Eye className="w-4 h-4 shrink-0" />
                  <span>偷看 1.8 秒</span>
                </button>
                <button
                  type="button"
                  onClick={() => loadDrill(selectedDrill)}
                  className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-4 h-4 shrink-0" />
                  <span>重头记忆</span>
                </button>
              </>
            )}
          </div>
        )}

        {/* 读谱模式核对滑块 */}
        {selectedDrill.mode === 'read-target' && solvedNow && readModeData && (
          <div
            className="xq-board-stage p-3 rounded-xl border xq-elevated flex items-center justify-between gap-2"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            <button
              type="button"
              disabled={readRevealStep <= 0}
              onClick={() => setReadRevealStep((s) => Math.max(0, s - 1))}
              className="min-h-[42px] px-3 rounded-lg xq-btn-secondary text-xs font-medium cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              上一步
            </button>
            <span className="text-xs font-mono-tabular xq-text-secondary">
              演进复盘：{readRevealStep} / {readModeData.totalSteps} 手
            </span>
            <button
              type="button"
              disabled={readRevealStep >= readModeData.totalSteps}
              onClick={() => setReadRevealStep((s) => Math.min(readModeData.totalSteps, s + 1))}
              className="min-h-[42px] px-3 rounded-lg xq-btn-secondary text-xs font-medium cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              下一步
            </button>
          </div>
        )}

        {statusMessage && (
          <div
            className="xq-board-stage p-3 rounded-xl border xq-elevated flex flex-wrap items-center justify-between gap-2"
            style={{ borderColor: solvedNow ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)' }}
          >
            <span
              className="text-xs font-semibold"
              style={{ color: solvedNow ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)' }}
            >
              {statusMessage}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => loadDrill(selectedDrill)}
                className="min-h-[42px] px-3 rounded-lg xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                再练一次
              </button>
              {solvedNow && nextDrill && (
                <button
                  type="button"
                  onClick={() => loadDrill(nextDrill)}
                  className="min-h-[42px] px-3 rounded-lg xq-btn-primary text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <span>下一题</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <aside
        className="rounded-2xl border p-4 sm:p-5 xq-surface flex flex-col gap-3"
        style={{ borderColor: 'var(--xq-border-subtle)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold font-serif-sc xq-text-primary">盲棋实况播报</h3>
          <span className="text-xs font-mono-tabular xq-text-muted">{movesNotation.length} 手</span>
        </div>
        <p className="text-xs xq-text-secondary leading-relaxed">{selectedDrill.description}</p>
        {movesNotation.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-2 border-t" style={{ borderColor: 'var(--xq-border-subtle)' }}>
            {movesNotation.map((m, i) => (
              <span
                key={i}
                className="px-2 py-1 rounded-lg text-xs font-serif-sc xq-elevated"
                style={{ color: i % 2 === 0 ? 'var(--xq-eval-red)' : 'var(--xq-text-primary)' }}
              >
                {i + 1}. {m}
              </span>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
};
