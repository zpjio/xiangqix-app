import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Lightbulb,
  Play,
  RotateCcw,
  Swords,
} from 'lucide-react';
import { TACTIC_ENCYCLOPEDIA } from '../data/tacticEncyclopedia';
import { Camp, Piece, TacticCategory, TacticEncyclopediaItem, UserPreferences, UserProgress } from '../types/xiangqi';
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
import { BoardArrow, BoardMoveEffect, SealStampInfo, XiangqiBoard } from './XiangqiBoard';

interface TacticEncyclopediaViewProps {
  prefs: UserPreferences;
  progress: UserProgress;
  onMasterTactic: (tacticId: string, attempts: number) => void;
}

type CategoryFilter = 'all' | TacticCategory;
type TacticMode = 'demo' | 'drill';

export const TacticEncyclopediaView: React.FC<TacticEncyclopediaViewProps> = ({
  prefs,
  progress,
  onMasterTactic,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [selectedTactic, setSelectedTactic] = useState<TacticEncyclopediaItem | null>(null);
  const [mode, setMode] = useState<TacticMode>('demo');

  // 演示模式状态
  const [demoStep, setDemoStep] = useState(0);

  // 实战破杀模式状态
  const [board, setBoard] = useState<BoardMatrix>(() => parseFen(TACTIC_ENCYCLOPEDIA[0].fen).board);
  const [turn, setTurn] = useState<Camp>('red');
  const [movesIccs, setMovesIccs] = useState<string[]>([]);
  const [lastMove, setLastMove] = useState<{ fromRow: number; fromCol: number; toRow: number; toCol: number } | null>(null);
  const [selectedSquare, setSelectedSquare] = useState<{ row: number; col: number } | null>(null);
  const [pendingTapTarget, setPendingTapTarget] = useState<{ row: number; col: number } | null>(null);
  const [moveEffect, setMoveEffect] = useState<BoardMoveEffect | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [solvedNow, setSolvedNow] = useState(false);
  const [failedNow, setFailedNow] = useState(false);
  const [sealDismissed, setSealDismissed] = useState(false);
  const [isResponding, setIsResponding] = useState(false);
  const [attempts, setAttempts] = useState(1);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const masteredMap = progress.masteredTactics || {};
  const masteredCount = Object.keys(masteredMap).length;

  const filteredList = useMemo(() => {
    if (categoryFilter === 'all') return TACTIC_ENCYCLOPEDIA;
    return TACTIC_ENCYCLOPEDIA.filter((t) => t.category === categoryFilter);
  }, [categoryFilter]);

  useEffect(() => {
    if (!moveEffect) return;
    const t = window.setTimeout(() => setMoveEffect(null), 900);
    return () => window.clearTimeout(t);
  }, [moveEffect]);

  const openTactic = useCallback((item: TacticEncyclopediaItem, initialMode: TacticMode = 'demo') => {
    const parsed = parseFen(item.fen);
    setSelectedTactic(item);
    setMode(initialMode);
    setDemoStep(0);
    setBoard(parsed.board);
    setTurn(parsed.turn);
    setMovesIccs([]);
    setLastMove(null);
    setSelectedSquare(null);
    setPendingTapTarget(null);
    setMoveEffect(null);
    setShowHint(false);
    setSolvedNow(false);
    setFailedNow(false);
    setSealDismissed(false);
    setIsResponding(false);
    setAttempts(1);
    setStatusMessage(null);
  }, []);

  const resetDrill = useCallback(
    (incrementAttempt = false) => {
      if (!selectedTactic) return;
      const parsed = parseFen(selectedTactic.fen);
      setBoard(parsed.board);
      setTurn(parsed.turn);
      setMovesIccs([]);
      setLastMove(null);
      setSelectedSquare(null);
      setPendingTapTarget(null);
      setMoveEffect(null);
      setShowHint(false);
      setSolvedNow(false);
      setFailedNow(false);
      setSealDismissed(false);
      setIsResponding(false);
      setStatusMessage(null);
      if (incrementAttempt) setAttempts((a) => a + 1);
    },
    [selectedTactic]
  );

  // 演示模式下计算当前盘面
  const demoSnapshot = useMemo(() => {
    if (!selectedTactic) return null;
    const parsed = parseFen(selectedTactic.fen);
    let b = parsed.board;
    let t: Camp = parsed.turn;
    let last: { fromRow: number; fromCol: number; toRow: number; toCol: number } | null = null;
    const notations: string[] = [];
    const limit = Math.min(demoStep, selectedTactic.demoIccs.length);

    for (let i = 0; i < limit; i++) {
      const c = iccsToCoords(selectedTactic.demoIccs[i]);
      if (!c) break;
      notations.push(formatChineseMove(b, c.fromRow, c.fromCol, c.toRow, c.toCol));
      b = applyMoveOnBoard(b, c.fromRow, c.fromCol, c.toRow, c.toCol).nextBoard;
      t = t === 'red' ? 'black' : 'red';
      last = c;
    }

    return {
      board: b,
      turn: t,
      lastMove: last,
      notations,
      currentNote:
        limit === 0
          ? `起始阵型：${selectedTactic.keyRoles}。点击「下一步」拆解本杀法每一步的协同逻辑。`
          : selectedTactic.demoNotes[limit - 1] || '',
      nextArrowIccs: limit < selectedTactic.demoIccs.length ? selectedTactic.demoIccs[limit] : null,
    };
  }, [selectedTactic, demoStep]);

  const executeDrillMove = useCallback(
    (
      fromRow: number,
      fromCol: number,
      toRow: number,
      toCol: number,
      curBoard: BoardMatrix,
      curTurn: Camp,
      historyIccs: string[]
    ) => {
      if (!selectedTactic) return;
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
      setLastMove({ fromRow, fromCol, toRow, toCol });
      setSelectedSquare(null);
      setPendingTapTarget(null);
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
      speakXiangqiMove(notation, { isCapture: !!captured, isCheck: inChk, isMate, enabled: prefs.voiceEnabled });
      triggerHapticFeedback(isMate ? 'mate' : inChk ? 'check' : captured ? 'capture' : 'move', prefs.hapticsEnabled);

      if (end) {
        if (end.winner === 'red') {
          setSolvedNow(true);
          setSealDismissed(false);
          setStatusMessage(`完美使出「${selectedTactic.name}」！共 ${Math.ceil(nextHist.length / 2)} 步成杀`);
          onMasterTactic(selectedTactic.id, attempts);
        } else {
          setFailedNow(true);
          setSealDismissed(false);
          setStatusMessage('未能一举成杀，点击「重摆」再试一次');
        }
        return;
      }

      if (curTurn === 'red' && Math.ceil(nextHist.length / 2) > selectedTactic.expectedSteps + 1) {
        setFailedNow(true);
        setStatusMessage(`已超出本式杀法预期步数（${selectedTactic.expectedSteps} 步），建议重摆紧盯杀门`);
      }
    },
    [selectedTactic, prefs.soundEnabled, prefs.voiceEnabled, prefs.hapticsEnabled, onMasterTactic, attempts]
  );

  // 黑方自动应手
  useEffect(() => {
    if (!selectedTactic || mode !== 'drill' || turn !== 'black' || solvedNow || failedNow) return;
    let cancelled = false;
    setIsResponding(true);

    const timer = window.setTimeout(async () => {
      try {
        const idx = movesIccs.length;
        const onScript =
          idx < selectedTactic.solutionIccs.length &&
          movesIccs.every((m, i) => m === selectedTactic.solutionIccs[i]);

        let replyIccs: string | null = null;
        if (onScript) {
          replyIccs = selectedTactic.solutionIccs[idx];
        } else {
          const fen = serializeFen(board, 'black', 0, Math.floor(idx / 2) + 1);
          const res = await engineClient.pickBotMove(fen, 'master');
          replyIccs = res.iccs;
        }
        if (cancelled) return;
        setIsResponding(false);
        if (replyIccs) {
          const c = iccsToCoords(replyIccs);
          if (c) executeDrillMove(c.fromRow, c.fromCol, c.toRow, c.toCol, board, 'black', movesIccs);
        }
      } catch {
        if (!cancelled) setIsResponding(false);
      }
    }, 420);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setIsResponding(false);
    };
  }, [selectedTactic, mode, turn, solvedNow, failedNow, movesIccs, board, executeDrillMove]);

  const legalTargets = useMemo(() => {
    if (mode !== 'drill' || !selectedSquare || solvedNow || failedNow || isResponding || turn !== 'red') {
      return [];
    }
    const p = board[selectedSquare.row][selectedSquare.col];
    if (!p || p.camp !== 'red') return [];
    return getLegalMovesForSquare(board, selectedSquare.row, selectedSquare.col);
  }, [mode, selectedSquare, solvedNow, failedNow, isResponding, turn, board]);

  const canDragPiece = useCallback(
    (piece: Piece) =>
      mode === 'drill' && !solvedNow && !failedNow && !isResponding && turn === 'red' && piece.camp === 'red',
    [mode, solvedNow, failedNow, isResponding, turn]
  );

  const getLegalTargetsForDrag = useCallback(
    (row: number, col: number) => getLegalMovesForSquare(board, row, col),
    [board]
  );

  const handleSquareClick = (row: number, col: number) => {
    if (mode !== 'drill' || solvedNow || failedNow || isResponding || turn !== 'red') return;
    const clicked = board[row][col];
    if (selectedSquare) {
      if (selectedSquare.row === row && selectedSquare.col === col) {
        setSelectedSquare(null);
        setPendingTapTarget(null);
        return;
      }
      if (legalTargets.some((t) => t.toRow === row && t.toCol === col)) {
        if (prefs.confirmMove && (!pendingTapTarget || pendingTapTarget.row !== row || pendingTapTarget.col !== col)) {
          setPendingTapTarget({ row, col });
          triggerHapticFeedback('move', prefs.hapticsEnabled);
          return;
        }
        setPendingTapTarget(null);
        executeDrillMove(selectedSquare.row, selectedSquare.col, row, col, board, 'red', movesIccs);
        return;
      }
    }
    if (clicked && clicked.camp === 'red') {
      setSelectedSquare({ row, col });
      setPendingTapTarget(null);
    } else if (selectedSquare) {
      playInvalidTapSound(prefs.soundEnabled);
      triggerHapticFeedback('invalid', prefs.hapticsEnabled);
      setSelectedSquare(null);
      setPendingTapTarget(null);
    }
  };

  const handleDropMove = useCallback(
    (fromRow: number, fromCol: number, toRow: number, toCol: number) => {
      if (mode !== 'drill' || solvedNow || failedNow || isResponding || turn !== 'red') return;
      setPendingTapTarget(null);
      executeDrillMove(fromRow, fromCol, toRow, toCol, board, 'red', movesIccs);
    },
    [mode, solvedNow, failedNow, isResponding, turn, executeDrillMove, board, movesIccs]
  );

  const activeArrows: BoardArrow[] = useMemo(() => {
    if (!selectedTactic) return [];
    if (mode === 'demo' && demoSnapshot?.nextArrowIccs) {
      return [{ iccs: demoSnapshot.nextArrowIccs, color: 'var(--xq-accent-gold)', label: '演示' }];
    }
    if (mode === 'drill' && showHint) {
      const idx = movesIccs.length;
      if (idx < selectedTactic.solutionIccs.length && movesIccs.every((m, i) => m === selectedTactic.solutionIccs[i])) {
        return [{ iccs: selectedTactic.solutionIccs[idx], color: 'var(--xq-accent-jade)', label: '正着' }];
      }
    }
    return [];
  }, [selectedTactic, mode, demoSnapshot, showHint, movesIccs]);

  const sealStamp: SealStampInfo | null = useMemo(() => {
    if (sealDismissed || mode !== 'drill' || !solvedNow || !selectedTactic) return null;
    let defeatedKingPos: { row: number; col: number } | null = null;
    for (let r = 0; r < 10; r++) {
      for (let c = 0; c < 9; c++) {
        const p = board[r][c];
        if (p && p.type === 'general' && p.camp === 'black') {
          defeatedKingPos = { row: r, col: c };
          break;
        }
      }
      if (defeatedKingPos) break;
    }
    return {
      text: '绝杀',
      tone: 'red',
      variant: 'mate',
      subtitle: `${selectedTactic.name} · 杀法掌握`,
      defeatedKingPos,
      lethalMovePos: lastMove ? { row: lastMove.toRow, col: lastMove.toCol } : null,
    };
  }, [sealDismissed, mode, solvedNow, selectedTactic, board, lastMove]);

  // 图鉴列表视图
  if (!selectedTactic) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <div className="text-sm font-bold font-serif-sc xq-text-primary flex items-center gap-2">
              <BookOpen className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
              <span>十八般基本杀法交互式图鉴</span>
            </div>
            <div className="text-xs xq-text-secondary mt-0.5 font-mono-tabular">
              已掌握 {masteredCount} / {TACTIC_ENCYCLOPEDIA.length} 式杀法 · 先看口诀拆解，再亲手破局验收
            </div>
          </div>

          <div className="overflow-x-auto no-scrollbar max-w-full self-start sm:self-auto">
            <SegmentedTabs
              ariaLabel="杀法图鉴分类"
              value={categoryFilter}
              onChange={setCategoryFilter}
              items={[
                { id: 'all', label: `全部 (${TACTIC_ENCYCLOPEDIA.length})` },
                { id: 'rook', label: '车杀' },
                { id: 'horse', label: '马杀' },
                { id: 'cannon', label: '炮杀' },
                { id: 'pawn-king', label: '兵将联合' },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredList.map((item) => {
            const mastered = masteredMap[item.id];
            return (
              <div
                key={item.id}
                className="p-4 rounded-2xl border xq-surface flex flex-col justify-between gap-3"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-serif-sc font-bold text-base xq-text-primary truncate">{item.name}</h3>
                    {mastered ? (
                      <span
                        className="text-[11px] font-semibold flex items-center gap-1 shrink-0 whitespace-nowrap"
                        style={{ color: 'var(--xq-accent-jade)' }}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>已掌握</span>
                      </span>
                    ) : (
                      <span className="text-[11px] xq-text-muted font-mono-tabular shrink-0 whitespace-nowrap">
                        {item.expectedSteps} 步杀
                      </span>
                    )}
                  </div>

                  <div className="text-[11px] xq-text-muted flex items-center gap-1.5">
                    <span>{item.categoryLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{item.keyRoles}</span>
                  </div>

                  <p className="text-xs font-serif-sc xq-text-secondary leading-relaxed mt-0.5">
                    「{item.mnemonic}」
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                  <button
                    type="button"
                    onClick={() => openTactic(item, 'demo')}
                    className="min-h-[44px] px-2.5 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5 shrink-0" />
                    <span>看演示</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openTactic(item, 'drill')}
                    className="min-h-[44px] px-2.5 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Swords className="w-3.5 h-3.5 shrink-0" />
                    <span>我来破局</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // 图鉴单题交互视图
  const activeIdx = TACTIC_ENCYCLOPEDIA.findIndex((t) => t.id === selectedTactic.id);
  const nextTactic = activeIdx >= 0 && activeIdx + 1 < TACTIC_ENCYCLOPEDIA.length ? TACTIC_ENCYCLOPEDIA[activeIdx + 1] : null;
  const displayBoard = mode === 'demo' && demoSnapshot ? demoSnapshot.board : board;
  const displayTurn = mode === 'demo' && demoSnapshot ? demoSnapshot.turn : turn;
  const displayLastMove = mode === 'demo' && demoSnapshot ? demoSnapshot.lastMove : lastMove;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,560px)_1fr] gap-5 items-start">
      <div className="flex flex-col gap-2.5 sm:gap-3">
        <div className="xq-board-stage flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSelectedTactic(null)}
            className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>返回图鉴</span>
          </button>

          <SegmentedTabs
            ariaLabel="演示与破局切换"
            value={mode}
            onChange={(nextMode) => {
              setMode(nextMode);
              if (nextMode === 'drill') resetDrill(false);
              else setDemoStep(0);
            }}
            items={[
              { id: 'demo', label: '演示讲解' },
              { id: 'drill', label: '我来破局' },
            ]}
          />
        </div>

        <XiangqiBoard
          board={displayBoard}
          flipped={false}
          craftStyle={prefs.pieceCraft}
          boardMaterial={prefs.boardMaterial}
          showCoordinates={prefs.showCoordinates}
          selectedSquare={mode === 'drill' ? selectedSquare : null}
          legalTargets={legalTargets}
          lastMove={displayLastMove}
          arrows={activeArrows}
          moveEffect={mode === 'drill' ? moveEffect : null}
          inkEffectsEnabled={prefs.inkEffectsEnabled !== false}
          inCheckCamp={isCampInCheck(displayBoard, displayTurn) ? displayTurn : null}
          pendingConfirmTarget={mode === 'drill' ? pendingTapTarget : null}
          sealStamp={sealStamp}
          onDismissSeal={() => setSealDismissed(true)}
          canDragPiece={mode === 'drill' ? canDragPiece : undefined}
          getLegalTargetsForDrag={mode === 'drill' ? getLegalTargetsForDrag : undefined}
          onDropMove={mode === 'drill' ? handleDropMove : undefined}
          onSquareClick={handleSquareClick}
        />

        {mode === 'demo' && demoSnapshot && (
          <>
            <div
              className="xq-board-stage p-3.5 rounded-xl border xq-elevated text-xs xq-text-primary leading-relaxed"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-serif-sc font-bold" style={{ color: 'var(--xq-accent-gold)' }}>
                  {selectedTactic.name} · 口诀：「{selectedTactic.mnemonic}」
                </span>
                <span className="font-mono-tabular xq-text-muted shrink-0">
                  {demoStep} / {selectedTactic.demoIccs.length} 步
                </span>
              </div>
              <p className="xq-text-secondary">{demoSnapshot.currentNote}</p>
            </div>

            <div className="xq-board-stage grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={demoStep <= 0}
                onClick={() => setDemoStep((s) => Math.max(0, s - 1))}
                className="min-h-[44px] px-2 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>上一步</span>
              </button>
              <button
                type="button"
                disabled={demoStep >= selectedTactic.demoIccs.length}
                onClick={() => setDemoStep((s) => Math.min(selectedTactic.demoIccs.length, s + 1))}
                className="min-h-[44px] px-2 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none"
              >
                <span>下一步</span>
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('drill');
                  resetDrill(false);
                }}
                className="min-h-[44px] px-2 rounded-xl xq-btn-accent text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Swords className="w-3.5 h-3.5" />
                <span>动手破局</span>
              </button>
            </div>
          </>
        )}

        {mode === 'drill' && (
          <>
            {showHint && (
              <div
                className="xq-board-stage p-3 rounded-xl border xq-elevated text-xs xq-text-primary leading-relaxed"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <span className="font-semibold mr-1.5" style={{ color: 'var(--xq-accent-gold)' }}>
                  破杀提示：
                </span>
                <span>{selectedTactic.drillHint}</span>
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
                    onClick={() => resetDrill(true)}
                    className="min-h-[42px] px-3 rounded-lg xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap"
                  >
                    重来
                  </button>
                  {solvedNow && nextTactic && (
                    <button
                      type="button"
                      onClick={() => openTactic(nextTactic, 'demo')}
                      className="min-h-[42px] px-3 rounded-lg xq-btn-primary text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <span>下一式</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="xq-board-stage grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => resetDrill(movesIccs.length > 0 && !solvedNow)}
                className="min-h-[44px] px-2 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>重摆</span>
              </button>
              <button
                type="button"
                disabled={solvedNow}
                onClick={() => setShowHint(true)}
                className="min-h-[44px] px-2 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-40"
              >
                <Lightbulb className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
                <span>杀法提示</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('demo');
                  setDemoStep(0);
                }}
                className="min-h-[44px] px-2 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                <span>看演示</span>
              </button>
            </div>
          </>
        )}
      </div>

      <aside
        className="rounded-2xl border p-4 sm:p-5 xq-surface flex flex-col gap-3"
        style={{ borderColor: 'var(--xq-border-subtle)' }}
      >
        <div>
          <div className="text-xs xq-text-muted">{selectedTactic.categoryLabel}</div>
          <h3 className="text-base font-bold font-serif-sc xq-text-primary mt-0.5">{selectedTactic.name}</h3>
        </div>
        <div className="p-3 rounded-xl xq-elevated text-xs leading-relaxed">
          <div className="font-semibold mb-1" style={{ color: 'var(--xq-accent-gold)' }}>
            口诀心法
          </div>
          <div className="font-serif-sc xq-text-primary">「{selectedTactic.mnemonic}」</div>
        </div>
        <div className="text-xs xq-text-secondary leading-relaxed">
          <strong className="xq-text-primary">子力配合：</strong>
          {selectedTactic.keyRoles}
        </div>
        {demoSnapshot && mode === 'demo' && demoSnapshot.notations.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-2 border-t" style={{ borderColor: 'var(--xq-border-subtle)' }}>
            {demoSnapshot.notations.map((n, idx) => (
              <span
                key={idx}
                className="px-2 py-1 rounded-lg text-xs font-serif-sc xq-elevated"
                style={{ color: idx % 2 === 0 ? 'var(--xq-eval-red)' : 'var(--xq-text-primary)' }}
              >
                {idx + 1}. {n}
              </span>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
};
