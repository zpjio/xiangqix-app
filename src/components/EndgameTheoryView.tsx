import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  Lightbulb,
  RotateCcw,
  ShieldCheck,
  Target,
  Undo2,
} from 'lucide-react';
import { ENDGAME_THEORY_LIST } from '../data/endgameTheory';
import { Camp, EndgameCategory, EndgameTheoryItem, Piece, UserPreferences, UserProgress } from '../types/xiangqi';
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

interface EndgameTheoryViewProps {
  prefs: UserPreferences;
  progress: UserProgress;
  onClearEndgame: (endgameId: string, steps: number) => void;
}

type EndgameFilter = 'all' | EndgameCategory;

export const EndgameTheoryView: React.FC<EndgameTheoryViewProps> = ({
  prefs,
  progress,
  onClearEndgame,
}) => {
  const [filter, setFilter] = useState<EndgameFilter>('all');
  const [selectedItem, setSelectedItem] = useState<EndgameTheoryItem | null>(null);

  const [board, setBoard] = useState<BoardMatrix>(() => parseFen(ENDGAME_THEORY_LIST[0].fen).board);
  const [turn, setTurn] = useState<Camp>('red');
  const [movesIccs, setMovesIccs] = useState<string[]>([]);
  const [movesNotation, setMovesNotation] = useState<string[]>([]);
  const [lastMove, setLastMove] = useState<{ fromRow: number; fromCol: number; toRow: number; toCol: number } | null>(null);
  const [selectedSquare, setSelectedSquare] = useState<{ row: number; col: number } | null>(null);
  const [pendingTapTarget, setPendingTapTarget] = useState<{ row: number; col: number } | null>(null);
  const [moveEffect, setMoveEffect] = useState<BoardMoveEffect | null>(null);
  const [showPrinciple, setShowPrinciple] = useState(false);
  const [solvedNow, setSolvedNow] = useState(false);
  const [failedNow, setFailedNow] = useState(false);
  const [sealDismissed, setSealDismissed] = useState(false);
  const [isResponding, setIsResponding] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const clearedMap = progress.endgameClears || {};
  const clearedCount = Object.keys(clearedMap).length;

  const filteredItems = useMemo(() => {
    if (filter === 'all') return ENDGAME_THEORY_LIST;
    return ENDGAME_THEORY_LIST.filter((e) => e.category === filter);
  }, [filter]);

  useEffect(() => {
    if (!moveEffect) return;
    const t = window.setTimeout(() => setMoveEffect(null), 900);
    return () => window.clearTimeout(t);
  }, [moveEffect]);

  const loadEndgame = useCallback((item: EndgameTheoryItem) => {
    const parsed = parseFen(item.fen);
    setSelectedItem(item);
    setBoard(parsed.board);
    setTurn(parsed.turn);
    setMovesIccs([]);
    setMovesNotation([]);
    setLastMove(null);
    setSelectedSquare(null);
    setPendingTapTarget(null);
    setMoveEffect(null);
    setShowPrinciple(false);
    setSolvedNow(false);
    setFailedNow(false);
    setSealDismissed(false);
    setIsResponding(false);
    setStatusMessage(null);
  }, []);

  const redStepsUsed = Math.ceil(movesIccs.length / 2);

  const executeMove = useCallback(
    (
      fromRow: number,
      fromCol: number,
      toRow: number,
      toCol: number,
      curBoard: BoardMatrix,
      curTurn: Camp,
      historyIccs: string[]
    ) => {
      if (!selectedItem) return;
      const notation = formatChineseMove(curBoard, fromRow, fromCol, toRow, toCol);
      const iccs = coordsToIccs(fromRow, fromCol, toRow, toCol);
      const { nextBoard, captured } = applyMoveOnBoard(curBoard, fromRow, fromCol, toRow, toCol);
      const nextTurn: Camp = curTurn === 'red' ? 'black' : 'red';
      const inChk = isCampInCheck(nextBoard, nextTurn);
      const end = evaluateBoardEndState(nextBoard, nextTurn, 0);
      const isMate = end?.reason === 'checkmate' || end?.reason === 'stalemate';
      const nextHist = [...historyIccs, iccs];
      const nextRedSteps = Math.ceil(nextHist.length / 2);

      setBoard(nextBoard);
      setTurn(nextTurn);
      setMovesIccs(nextHist);
      setMovesNotation((prev) => [...prev, notation]);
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
        if (selectedItem.goal === 'win') {
          if (end.winner === 'red') {
            setSolvedNow(true);
            setSealDismissed(false);
            setStatusMessage(`胜定破局！${nextRedSteps} 步攻克「${selectedItem.title}」`);
            onClearEndgame(selectedItem.id, nextRedSteps);
          } else {
            setFailedNow(true);
            setSealDismissed(false);
            setStatusMessage(end.winner === 'draw' ? '双方成和，未能达成「红先胜」定式目标' : end.detail);
          }
          return;
        }
        // goal === 'draw'
        if (end.winner === 'draw' || end.winner === 'red') {
          setSolvedNow(true);
          setSealDismissed(false);
          setStatusMessage(`守和达成！顺利化解单车攻势`);
          onClearEndgame(selectedItem.id, nextRedSteps);
        } else {
          setFailedNow(true);
          setSealDismissed(false);
          setStatusMessage(`红方失守：${end.detail}`);
        }
        return;
      }

      // 限着回合校验
      if (selectedItem.goal === 'draw' && curTurn === 'black' && nextRedSteps >= selectedItem.maxSteps) {
        setSolvedNow(true);
        setSealDismissed(false);
        setStatusMessage(`稳健守满 ${selectedItem.maxSteps} 回合不失阵形，定式守和成功！`);
        onClearEndgame(selectedItem.id, nextRedSteps);
        return;
      }

      if (selectedItem.goal === 'win' && curTurn === 'black' && nextRedSteps >= selectedItem.maxSteps) {
        setFailedNow(true);
        setStatusMessage(`已达到 ${selectedItem.maxSteps} 步限着仍未取胜，请参考要领重新运子`);
      }
    },
    [selectedItem, prefs.soundEnabled, prefs.voiceEnabled, prefs.hapticsEnabled, onClearEndgame]
  );

  // 本地大师引擎自动防守（黑方）
  useEffect(() => {
    if (!selectedItem || turn !== 'black' || solvedNow || failedNow) return;
    let cancelled = false;
    setIsResponding(true);

    const timer = window.setTimeout(async () => {
      try {
        const fen = serializeFen(board, 'black', 0, Math.floor(movesIccs.length / 2) + 1);
        const res = await engineClient.pickBotMove(fen, 'master');
        if (cancelled) return;
        setIsResponding(false);
        if (res.iccs) {
          const c = iccsToCoords(res.iccs);
          if (c) executeMove(c.fromRow, c.fromCol, c.toRow, c.toCol, board, 'black', movesIccs);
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
  }, [selectedItem, turn, solvedNow, failedNow, board, movesIccs, executeMove]);

  const handleUndo = useCallback(() => {
    if (!selectedItem || movesIccs.length === 0 || isResponding) return;
    const removeCount = turn === 'red' && movesIccs.length >= 2 ? 2 : 1;
    const nextHist = movesIccs.slice(0, Math.max(0, movesIccs.length - removeCount));
    const parsed = parseFen(selectedItem.fen);
    let b = parsed.board;
    let t = parsed.turn;
    const nextNots: string[] = [];
    let last: { fromRow: number; fromCol: number; toRow: number; toCol: number } | null = null;
    for (const iccs of nextHist) {
      const c = iccsToCoords(iccs);
      if (!c) break;
      nextNots.push(formatChineseMove(b, c.fromRow, c.fromCol, c.toRow, c.toCol));
      b = applyMoveOnBoard(b, c.fromRow, c.fromCol, c.toRow, c.toCol).nextBoard;
      t = t === 'red' ? 'black' : 'red';
      last = c;
    }
    setBoard(b);
    setTurn(t);
    setMovesIccs(nextHist);
    setMovesNotation(nextNots);
    setLastMove(last);
    setSelectedSquare(null);
    setPendingTapTarget(null);
    setSolvedNow(false);
    setFailedNow(false);
    setSealDismissed(false);
    setStatusMessage(null);
  }, [selectedItem, movesIccs, isResponding, turn]);

  const legalTargets = useMemo(() => {
    if (!selectedSquare || solvedNow || failedNow || isResponding || turn !== 'red') return [];
    const p = board[selectedSquare.row][selectedSquare.col];
    if (!p || p.camp !== 'red') return [];
    return getLegalMovesForSquare(board, selectedSquare.row, selectedSquare.col);
  }, [selectedSquare, solvedNow, failedNow, isResponding, turn, board]);

  const canDragPiece = useCallback(
    (piece: Piece) => !solvedNow && !failedNow && !isResponding && turn === 'red' && piece.camp === 'red',
    [solvedNow, failedNow, isResponding, turn]
  );

  const getLegalTargetsForDrag = useCallback(
    (row: number, col: number) => getLegalMovesForSquare(board, row, col),
    [board]
  );

  const handleSquareClick = (row: number, col: number) => {
    if (!selectedItem || solvedNow || failedNow || isResponding || turn !== 'red') return;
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
        executeMove(selectedSquare.row, selectedSquare.col, row, col, board, 'red', movesIccs);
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
      if (!selectedItem || solvedNow || failedNow || isResponding || turn !== 'red') return;
      setPendingTapTarget(null);
      executeMove(fromRow, fromCol, toRow, toCol, board, 'red', movesIccs);
    },
    [selectedItem, solvedNow, failedNow, isResponding, turn, executeMove, board, movesIccs]
  );

  const hintArrows: BoardArrow[] = useMemo(() => {
    if (!selectedItem || !showPrinciple || movesIccs.length > 0 || !selectedItem.openingHintIccs) return [];
    return [{ iccs: selectedItem.openingHintIccs, color: 'var(--xq-accent-jade)', label: '起手' }];
  }, [selectedItem, showPrinciple, movesIccs.length]);

  const sealStamp: SealStampInfo | null = useMemo(() => {
    if (sealDismissed || !solvedNow || !selectedItem) return null;
    if (selectedItem.goal === 'draw') {
      return {
        text: '守和',
        tone: 'draw',
        subtitle: selectedItem.title,
      };
    }
    return {
      text: '定式胜',
      tone: 'red',
      variant: 'mate',
      subtitle: `${selectedItem.title} · ${redStepsUsed} 步胜`,
      lethalMovePos: lastMove ? { row: lastMove.toRow, col: lastMove.toCol } : null,
    };
  }, [sealDismissed, solvedNow, selectedItem, redStepsUsed, lastMove]);

  if (!selectedItem) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <div className="text-sm font-bold font-serif-sc xq-text-primary flex items-center gap-2">
              <Target className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
              <span>实用残局定式与攻守法门</span>
            </div>
            <div className="text-xs xq-text-secondary mt-0.5 font-mono-tabular">
              已攻克 {clearedCount} / {ENDGAME_THEORY_LIST.length} 项定式 · 本地大师引擎实时顽强防守
            </div>
          </div>

          <div className="overflow-x-auto no-scrollbar max-w-full self-start sm:self-auto">
            <SegmentedTabs
              ariaLabel="残局定式分类"
              value={filter}
              onChange={setFilter}
              items={[
                { id: 'all', label: `全部 (${ENDGAME_THEORY_LIST.length})` },
                { id: 'pawn', label: '兵卒' },
                { id: 'horse', label: '马类' },
                { id: 'cannon', label: '炮类' },
                { id: 'rook', label: '车类' },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredItems.map((item) => {
            const cleared = clearedMap[item.id];
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => loadEndgame(item)}
                className="text-left p-4 rounded-2xl border xq-surface hover:border-[var(--xq-border-strong)] transition-colors cursor-pointer flex flex-col justify-between gap-3"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-serif-sc font-bold text-base xq-text-primary truncate">{item.title}</h3>
                    {cleared ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-jade)' }} />
                    ) : item.goal === 'draw' ? (
                      <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                    ) : (
                      <Target className="w-4 h-4 shrink-0 xq-text-muted" />
                    )}
                  </div>

                  <div className="text-xs xq-text-muted mt-1 flex items-center gap-1.5">
                    <span>{item.categoryLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span style={{ color: item.goal === 'draw' ? 'var(--xq-accent-gold)' : 'var(--xq-eval-red)' }}>
                      {item.goalLabel}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">限 {item.maxSteps} 步</span>
                  </div>

                  <p className="text-xs xq-text-secondary leading-relaxed mt-2 line-clamp-2">{item.keyPrinciple}</p>
                </div>

                <div
                  className="flex items-center justify-between text-xs pt-2.5 border-t"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <span style={{ color: cleared ? 'var(--xq-accent-jade)' : 'var(--xq-text-secondary)' }}>
                    {cleared ? `已通过 · 最优 ${cleared.bestSteps} 步` : '迎战大师引擎'}
                  </span>
                  <span className="font-medium flex items-center gap-0.5" style={{ color: 'var(--xq-accent-gold)' }}>
                    入局演练 <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const activeIdx = ENDGAME_THEORY_LIST.findIndex((e) => e.id === selectedItem.id);
  const nextEndgame = activeIdx >= 0 && activeIdx + 1 < ENDGAME_THEORY_LIST.length ? ENDGAME_THEORY_LIST[activeIdx + 1] : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,560px)_1fr] gap-5 items-start">
      <div className="flex flex-col gap-2.5 sm:gap-3">
        <div className="xq-board-stage flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSelectedItem(null)}
            className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>返回定式</span>
          </button>

          <div className="text-right min-w-0">
            <div className="font-serif-sc font-bold text-sm xq-text-primary truncate">{selectedItem.title}</div>
            <div className="text-[11px] xq-text-muted font-mono-tabular truncate">
              {selectedItem.goalLabel} · 第 {redStepsUsed} / {selectedItem.maxSteps} 步
              {isResponding ? ' · 引擎应手中…' : ''}
            </div>
          </div>
        </div>

        <XiangqiBoard
          board={board}
          flipped={false}
          craftStyle={prefs.pieceCraft}
          boardMaterial={prefs.boardMaterial}
          showCoordinates={prefs.showCoordinates}
          selectedSquare={selectedSquare}
          legalTargets={legalTargets}
          lastMove={lastMove}
          arrows={hintArrows}
          moveEffect={moveEffect}
          inkEffectsEnabled={prefs.inkEffectsEnabled !== false}
          inCheckCamp={isCampInCheck(board, turn) ? turn : null}
          pendingConfirmTarget={pendingTapTarget}
          sealStamp={sealStamp}
          onDismissSeal={() => setSealDismissed(true)}
          canDragPiece={canDragPiece}
          getLegalTargetsForDrag={getLegalTargetsForDrag}
          onDropMove={handleDropMove}
          onSquareClick={handleSquareClick}
        />

        {showPrinciple && (
          <div
            className="xq-board-stage p-3 rounded-xl border xq-elevated text-xs xq-text-primary leading-relaxed"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            <span className="font-semibold mr-1.5" style={{ color: 'var(--xq-accent-gold)' }}>
              定式心法：
            </span>
            <span>{selectedItem.keyPrinciple}</span>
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
                onClick={() => loadEndgame(selectedItem)}
                className="min-h-[42px] px-3 rounded-lg xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                再练一次
              </button>
              {solvedNow && nextEndgame && (
                <button
                  type="button"
                  onClick={() => loadEndgame(nextEndgame)}
                  className="min-h-[42px] px-3 rounded-lg xq-btn-primary text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <span>下一局</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        <div className="xq-board-stage grid grid-cols-3 gap-2">
          <button
            type="button"
            disabled={movesIccs.length === 0 || isResponding}
            onClick={handleUndo}
            className="min-h-[44px] px-2 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span>悔棋</span>
          </button>
          <button
            type="button"
            onClick={() => loadEndgame(selectedItem)}
            className="min-h-[44px] px-2 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>重摆</span>
          </button>
          <button
            type="button"
            onClick={() => setShowPrinciple((v) => !v)}
            className="min-h-[44px] px-2 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Lightbulb className="w-3.5 h-3.5" />
            <span>{showPrinciple ? '收起心法' : '定式心法'}</span>
          </button>
        </div>
      </div>

      <aside
        className="rounded-2xl border p-4 sm:p-5 xq-surface flex flex-col gap-3"
        style={{ borderColor: 'var(--xq-border-subtle)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold font-serif-sc xq-text-primary">残局推演记录</h3>
          <span className="text-xs font-mono-tabular xq-text-muted">{movesNotation.length} 手</span>
        </div>
        <p className="text-xs xq-text-secondary leading-relaxed">{selectedItem.keyPrinciple}</p>
        {movesNotation.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-2 border-t" style={{ borderColor: 'var(--xq-border-subtle)' }}>
            {movesNotation.map((m, idx) => (
              <span
                key={idx}
                className="px-2 py-1 rounded-lg text-xs font-serif-sc xq-elevated"
                style={{ color: idx % 2 === 0 ? 'var(--xq-eval-red)' : 'var(--xq-text-primary)' }}
              >
                {idx + 1}. {m}
              </span>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
};
