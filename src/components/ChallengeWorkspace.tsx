import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookMarked,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  Flame,
  ImageDown,
  Lightbulb,
  QrCode,
  RotateCcw,
  Search,
  Trash2,
  Trophy,
  Undo2,
} from 'lucide-react';
import { getDailyPuzzleForDate, getLocalDateKey } from '../data/dailyPuzzles';
import { PUZZLE_CHALLENGES } from '../data/puzzles';
import { getRankForElo } from '../data/rankSystem';
import { Camp, MistakePuzzleItem, Piece, PuzzleChallenge, UserPreferences, UserProgress } from '../types/xiangqi';
import { engineClient } from '../utils/engineClient';
import { shareOrDownloadDailyStreakCard } from '../utils/shareCardCanvas';
import { buildDuelShareUrl, encodeDuelToken } from '../utils/shareProtocol';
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
import { ShareChallengeModal } from './ShareChallengeModal';
import { BoardArrow, BoardMoveEffect, SealStampInfo, XiangqiBoard } from './XiangqiBoard';

interface ChallengeWorkspaceProps {
  prefs: UserPreferences;
  progress: UserProgress;
  onMarkSolved: (puzzleId: string, steps: number) => void;
  onRecordDailySolve: (dateKey: string, steps: number, parSteps: number) => number;
  onMarkMistakeSolved: (id: string) => void;
  onDeleteMistake: (id: string) => void;
  onSendToAnalysis: (payload: { baseFen: string; movesIccs: string[]; redName: string; blackName: string }) => void;
}

export const ChallengeWorkspace: React.FC<ChallengeWorkspaceProps> = ({
  prefs,
  progress,
  onMarkSolved,
  onRecordDailySolve,
  onMarkMistakeSolved,
  onDeleteMistake,
  onSendToAnalysis,
}) => {
  const [libraryMode, setLibraryMode] = useState<'puzzles' | 'mistakes'>('puzzles');
  const [selectedPuzzle, setSelectedPuzzle] = useState<PuzzleChallenge | null>(null);
  const [selectedMistake, setSelectedMistake] = useState<MistakePuzzleItem | null>(null);
  const [isDailyMode, setIsDailyMode] = useState(false);
  const [dailySolvePercentile, setDailySolvePercentile] = useState<number | null>(null);
  const [exportingStreakCard, setExportingStreakCard] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);

  const [categoryFilter, setCategoryFilter] = useState<'all' | 'ancient' | 'tactics'>('all');
  const [onlyUnsolved, setOnlyUnsolved] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // 古谱关卡内对局状态
  const [board, setBoard] = useState<BoardMatrix>(() => parseFen(PUZZLE_CHALLENGES[0].fen).board);
  const [turn, setTurn] = useState<Camp>('red');
  const [movesIccs, setMovesIccs] = useState<string[]>([]);
  const [movesNotation, setMovesNotation] = useState<string[]>([]);
  const [lastMove, setLastMove] = useState<{ fromRow: number; fromCol: number; toRow: number; toCol: number } | null>(null);
  const [selectedSquare, setSelectedSquare] = useState<{ row: number; col: number } | null>(null);
  const [pendingTapTarget, setPendingTapTarget] = useState<{ row: number; col: number } | null>(null);
  const [hintTier, setHintTier] = useState<0 | 1 | 2 | 3>(0);
  const [fallbackHint, setFallbackHint] = useState<{ iccs: string; notation: string } | null>(null);
  const [isComputingHint, setIsComputingHint] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [solvedNow, setSolvedNow] = useState(false);
  const [failedNow, setFailedNow] = useState(false);
  const [sealDismissed, setSealDismissed] = useState(false);
  const [isResponding, setIsResponding] = useState(false);
  const [moveEffect, setMoveEffect] = useState<BoardMoveEffect | null>(null);

  // 错题复练状态
  const [mistakeShowHint, setMistakeShowHint] = useState(false);
  const [mistakeChecking, setMistakeChecking] = useState(false);

  const todayInfo = useMemo(() => getDailyPuzzleForDate(getLocalDateKey()), []);
  const todayDailyRecord = progress.dailyChallenge.solvedDates[todayInfo.dateKey];
  const currentRank = useMemo(() => getRankForElo(progress.rankProfile.elo).current, [progress.rankProfile.elo]);

  const solvedCount = Object.keys(progress.solvedPuzzles).length;
  const totalCount = PUZZLE_CHALLENGES.length;
  const solvedPct = Math.round((solvedCount / totalCount) * 100);

  const mistakeSolvedCount = useMemo(
    () => progress.mistakeBook.filter((m) => m.solved).length,
    [progress.mistakeBook]
  );

  const filteredPuzzles = useMemo(() => {
    return PUZZLE_CHALLENGES.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (onlyUnsolved && progress.solvedPuzzles[p.id]) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        if (!p.title.toLowerCase().includes(q) && !p.source.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [categoryFilter, onlyUnsolved, searchQuery, progress.solvedPuzzles]);

  const loadPuzzle = useCallback((p: PuzzleChallenge, daily = false) => {
    const parsed = parseFen(p.fen);
    setSelectedMistake(null);
    setSelectedPuzzle(p);
    setIsDailyMode(daily);
    setDailySolvePercentile(null);
    setBoard(parsed.board);
    setTurn(parsed.turn);
    setMovesIccs([]);
    setMovesNotation([]);
    setLastMove(null);
    setSelectedSquare(null);
    setPendingTapTarget(null);
    setMoveEffect(null);
    setHintTier(0);
    setFallbackHint(null);
    setIsComputingHint(false);
    setStatusMessage(null);
    setSolvedNow(false);
    setFailedNow(false);
    setSealDismissed(false);
    setIsResponding(false);
  }, []);

  const loadMistake = useCallback((item: MistakePuzzleItem) => {
    const parsed = parseFen(item.fen);
    setSelectedPuzzle(null);
    setIsDailyMode(false);
    setSelectedMistake(item);
    setBoard(parsed.board);
    setTurn(item.camp);
    setMovesIccs([]);
    setMovesNotation([]);
    setLastMove(null);
    setSelectedSquare(null);
    setPendingTapTarget(null);
    setMoveEffect(null);
    setHintTier(0);
    setFallbackHint(null);
    setIsComputingHint(false);
    setStatusMessage(null);
    setSolvedNow(false);
    setFailedNow(false);
    setSealDismissed(false);
    setIsResponding(false);
    setMistakeShowHint(false);
    setMistakeChecking(false);
  }, []);

  useEffect(() => {
    if (!moveEffect) return;
    const t = window.setTimeout(() => setMoveEffect(null), 920);
    return () => window.clearTimeout(t);
  }, [moveEffect]);

  const activeCamp: Camp = selectedMistake ? selectedMistake.camp : 'red';

  const legalTargets = useMemo(() => {
    if (!selectedSquare || solvedNow || failedNow || isResponding || mistakeChecking || turn !== activeCamp) return [];
    const p = board[selectedSquare.row][selectedSquare.col];
    if (!p || p.camp !== activeCamp) return [];
    return getLegalMovesForSquare(board, selectedSquare.row, selectedSquare.col);
  }, [selectedSquare, board, turn, activeCamp, solvedNow, failedNow, isResponding, mistakeChecking]);

  const canDragPiece = useCallback(
    (piece: Piece) => {
      if ((!selectedPuzzle && !selectedMistake) || solvedNow || failedNow || isResponding || mistakeChecking || turn !== activeCamp) {
        return false;
      }
      return piece.camp === activeCamp;
    },
    [selectedPuzzle, selectedMistake, solvedNow, failedNow, isResponding, mistakeChecking, turn, activeCamp]
  );

  const getLegalTargetsForDrag = useCallback(
    (row: number, col: number) => getLegalMovesForSquare(board, row, col),
    [board]
  );

  // 古谱残局走子
  const executeMove = useCallback(
    (fromRow: number, fromCol: number, toRow: number, toCol: number, curBoard: BoardMatrix, curTurn: Camp, historyIccs: string[]) => {
      const notation = formatChineseMove(curBoard, fromRow, fromCol, toRow, toCol);
      const iccs = coordsToIccs(fromRow, fromCol, toRow, toCol);
      const { nextBoard, captured } = applyMoveOnBoard(curBoard, fromRow, fromCol, toRow, toCol);
      const nextTurn: Camp = curTurn === 'red' ? 'black' : 'red';
      const inChk = isCampInCheck(nextBoard, nextTurn);
      const end = evaluateBoardEndState(nextBoard, nextTurn, 0);
      const isMate = end?.reason === 'checkmate';

      setBoard(nextBoard);
      setTurn(nextTurn);
      const nextHist = [...historyIccs, iccs];
      setMovesIccs(nextHist);
      setMovesNotation((prev) => [...prev, notation]);
      setLastMove({ fromRow, fromCol, toRow, toCol });
      setSelectedSquare(null);
      setPendingTapTarget(null);
      setHintTier(0);
      setFallbackHint(null);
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
      if (isMate) {
        playCheckmateFanfareSound(prefs.soundEnabled);
      }
      speakXiangqiMove(notation, { isCapture: !!captured, isCheck: inChk, isMate, enabled: prefs.voiceEnabled });
      triggerHapticFeedback(isMate ? 'mate' : inChk ? 'check' : captured ? 'capture' : 'move', prefs.hapticsEnabled);

      if (end) {
        if (end.winner === 'red') {
          const steps = Math.ceil(nextHist.length / 2);
          setSolvedNow(true);
          setSealDismissed(false);
          if (selectedPuzzle) {
            onMarkSolved(selectedPuzzle.id, steps);
            if (isDailyMode) {
              const pct = onRecordDailySolve(todayInfo.dateKey, steps, selectedPuzzle.expectedSteps);
              setDailySolvePercentile(pct);
              setStatusMessage(`每日一局破关！共走 ${steps} 步，超越今日 ${pct}% 棋友`);
            } else {
              setStatusMessage(`绝杀破关！共走 ${steps} 步完成挑战`);
            }
          }
        } else {
          setFailedNow(true);
          setSealDismissed(false);
          setStatusMessage(end.detail);
        }
      }
      return { nextBoard, nextTurn, nextHist, ended: !!end };
    },
    [
      prefs.soundEnabled,
      prefs.voiceEnabled,
      prefs.hapticsEnabled,
      selectedPuzzle,
      onMarkSolved,
      isDailyMode,
      onRecordDailySolve,
      todayInfo.dateKey,
    ]
  );

  // 错题本复练走子判定
  const executeMistakeMove = useCallback(
    async (fromRow: number, fromCol: number, toRow: number, toCol: number) => {
      if (!selectedMistake) return;
      const iccs = coordsToIccs(fromRow, fromCol, toRow, toCol);
      const notation = formatChineseMove(board, fromRow, fromCol, toRow, toCol);
      const { nextBoard, captured } = applyMoveOnBoard(board, fromRow, fromCol, toRow, toCol);
      const nextTurn: Camp = selectedMistake.camp === 'red' ? 'black' : 'red';
      const inChk = isCampInCheck(nextBoard, nextTurn);

      setBoard(nextBoard);
      setTurn(nextTurn);
      setMovesIccs([iccs]);
      setMovesNotation([notation]);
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
        calloutText: inChk ? '將軍' : captured ? '吃' : undefined,
      });
      playWoodClackSound(toRow, toCol, { isCapture: !!captured, isCheck: inChk, enabled: prefs.soundEnabled });
      speakXiangqiMove(notation, { isCapture: !!captured, isCheck: inChk, enabled: prefs.voiceEnabled });
      triggerHapticFeedback(inChk ? 'check' : captured ? 'capture' : 'move', prefs.hapticsEnabled);

      if (iccs === selectedMistake.bestMoveIccs) {
        setSolvedNow(true);
        setSealDismissed(false);
        setStatusMessage(`精准命中正着「${selectedMistake.bestMoveNotation}」！成功修复此战失误`);
        onMarkMistakeSolved(selectedMistake.id);
        return;
      }

      if (iccs === selectedMistake.badMoveIccs) {
        setFailedNow(true);
        setStatusMessage(`「${notation}」正是当年实战错着，可点击「重练」或「提示」找出正着「${selectedMistake.bestMoveNotation}」`);
        return;
      }

      // 容错检验：若玩家走出另一路同等高分正着（差距 <= 35cp），同样算答对
      setMistakeChecking(true);
      try {
        const res = await engineClient.analyze(selectedMistake.fen, { maxDepth: 4, timeLimitMs: 300, multiPv: 3 });
        const bestScore = res.pvs[0]?.scoreCp ?? res.scoreCp;
        const matchedPv = res.pvs.find((pv) => pv.movesIccs[0] === iccs);
        const sideSign = selectedMistake.camp === 'red' ? 1 : -1;
        const diff = matchedPv ? (bestScore - matchedPv.scoreCp) * sideSign : 999;

        if (matchedPv && diff <= 35) {
          setSolvedNow(true);
          setSealDismissed(false);
          setStatusMessage(`走出高水平替代正着「${notation}」（引擎推荐首着为「${selectedMistake.bestMoveNotation}」）`);
          onMarkMistakeSolved(selectedMistake.id);
        } else {
          setFailedNow(true);
          setStatusMessage(`「${notation}」略显缓手，本局更佳应手为「${selectedMistake.bestMoveNotation}」`);
        }
      } catch {
        setFailedNow(true);
        setStatusMessage(`本局正着为「${selectedMistake.bestMoveNotation}」，可点击重练再试`);
      } finally {
        setMistakeChecking(false);
      }
    },
    [selectedMistake, board, prefs.soundEnabled, prefs.hapticsEnabled, onMarkMistakeSolved]
  );

  const handleUndoStep = useCallback(() => {
    if (selectedMistake) {
      loadMistake(selectedMistake);
      return;
    }
    if (!selectedPuzzle || movesIccs.length === 0) return;
    const removeCount = turn === 'red' && movesIccs.length >= 2 ? 2 : 1;
    const nextHist = movesIccs.slice(0, Math.max(0, movesIccs.length - removeCount));
    const parsed = parseFen(selectedPuzzle.fen);
    let b = parsed.board;
    let t = parsed.turn;
    const nextNotations: string[] = [];
    let last: { fromRow: number; fromCol: number; toRow: number; toCol: number } | null = null;

    for (const iccs of nextHist) {
      const c = iccsToCoords(iccs);
      if (!c) break;
      nextNotations.push(formatChineseMove(b, c.fromRow, c.fromCol, c.toRow, c.toCol));
      b = applyMoveOnBoard(b, c.fromRow, c.fromCol, c.toRow, c.toCol).nextBoard;
      t = t === 'red' ? 'black' : 'red';
      last = c;
    }

    setBoard(b);
    setTurn(t);
    setMovesIccs(nextHist);
    setMovesNotation(nextNotations);
    setLastMove(last);
    setSelectedSquare(null);
    setPendingTapTarget(null);
    setHintTier(0);
    setFallbackHint(null);
    setStatusMessage(null);
    setSolvedNow(false);
    setFailedNow(false);
    setSealDismissed(false);
    setIsResponding(false);
  }, [selectedMistake, loadMistake, selectedPuzzle, movesIccs, turn]);

  // 古谱黑方自动应手
  useEffect(() => {
    if (!selectedPuzzle || selectedMistake || turn !== 'black' || solvedNow || failedNow) return;
    let cancelled = false;
    setIsResponding(true);

    const timer = setTimeout(async () => {
      try {
        const stepIdx = movesIccs.length;
        const scriptedMatches =
          stepIdx < selectedPuzzle.solutionIccs.length &&
          movesIccs.every((m, idx) => m === selectedPuzzle.solutionIccs[idx]);

        let replyIccs: string | null = null;
        if (scriptedMatches) {
          replyIccs = selectedPuzzle.solutionIccs[stepIdx];
        } else {
          const fen = serializeFen(board, 'black', 0, Math.floor(stepIdx / 2) + 1);
          const res = await engineClient.pickBotMove(fen, 'master');
          replyIccs = res.iccs;
        }

        if (cancelled) return;
        setIsResponding(false);
        if (replyIccs) {
          const c = iccsToCoords(replyIccs);
          if (c) {
            executeMove(c.fromRow, c.fromCol, c.toRow, c.toCol, board, 'black', movesIccs);
          }
        }
      } catch {
        if (!cancelled) setIsResponding(false);
      }
    }, 450);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      setIsResponding(false);
    };
  }, [selectedPuzzle, selectedMistake, turn, solvedNow, failedNow, movesIccs, board, executeMove]);

  const handleSquareClick = (row: number, col: number) => {
    if ((!selectedPuzzle && !selectedMistake) || solvedNow || failedNow || isResponding || mistakeChecking || turn !== activeCamp) {
      return;
    }
    const clicked = board[row][col];

    if (selectedSquare) {
      if (selectedSquare.row === row && selectedSquare.col === col) {
        setSelectedSquare(null);
        setPendingTapTarget(null);
        return;
      }
      if (legalTargets.some((t) => t.toRow === row && t.toCol === col)) {
        if (prefs.confirmMove) {
          if (!pendingTapTarget || pendingTapTarget.row !== row || pendingTapTarget.col !== col) {
            setPendingTapTarget({ row, col });
            triggerHapticFeedback('move', prefs.hapticsEnabled);
            return;
          }
        }
        setPendingTapTarget(null);
        if (selectedMistake) {
          void executeMistakeMove(selectedSquare.row, selectedSquare.col, row, col);
        } else {
          executeMove(selectedSquare.row, selectedSquare.col, row, col, board, 'red', movesIccs);
        }
        return;
      }
    }

    if (clicked && clicked.camp === activeCamp) {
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
      if ((!selectedPuzzle && !selectedMistake) || solvedNow || failedNow || isResponding || mistakeChecking || turn !== activeCamp) {
        return;
      }
      setPendingTapTarget(null);
      if (selectedMistake) {
        void executeMistakeMove(fromRow, fromCol, toRow, toCol);
      } else {
        executeMove(fromRow, fromCol, toRow, toCol, board, 'red', movesIccs);
      }
    },
    [selectedPuzzle, selectedMistake, solvedNow, failedNow, isResponding, mistakeChecking, turn, activeCamp, executeMistakeMove, executeMove, board, movesIccs]
  );

  // 古谱三阶渐进提示计算
  const isOnScript = useMemo(() => {
    if (!selectedPuzzle) return false;
    const stepIdx = movesIccs.length;
    return (
      stepIdx < selectedPuzzle.solutionIccs.length &&
      movesIccs.every((m, idx) => m === selectedPuzzle.solutionIccs[idx])
    );
  }, [selectedPuzzle, movesIccs]);

  useEffect(() => {
    if (!selectedPuzzle || hintTier < 2 || isOnScript || turn !== 'red' || solvedNow || failedNow) {
      return;
    }
    let cancelled = false;
    setIsComputingHint(true);
    const fen = serializeFen(board, 'red', 0, Math.floor(movesIccs.length / 2) + 1);
    engineClient
      .analyze(fen, { maxDepth: 4, timeLimitMs: 360, multiPv: 1 })
      .then((res) => {
        if (cancelled) return;
        setIsComputingHint(false);
        if (res.bestMoveIccs) {
          setFallbackHint({
            iccs: res.bestMoveIccs,
            notation: res.bestMoveNotation || res.bestMoveIccs,
          });
        }
      })
      .catch(() => {
        if (!cancelled) setIsComputingHint(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPuzzle, hintTier, isOnScript, turn, solvedNow, failedNow, board, movesIccs.length]);

  const hintDetails = useMemo(() => {
    if (!selectedPuzzle || hintTier === 0) return null;
    const stepIdx = movesIccs.length;
    const nextIccs = isOnScript ? selectedPuzzle.solutionIccs[stepIdx] : fallbackHint?.iccs || null;
    const coords = nextIccs ? iccsToCoords(nextIccs) : null;
    const moveText = coords
      ? formatChineseMove(board, coords.fromRow, coords.fromCol, coords.toRow, coords.toCol)
      : fallbackHint?.notation || null;
    return { nextIccs, coords, moveText, offScript: !isOnScript };
  }, [selectedPuzzle, hintTier, movesIccs.length, isOnScript, fallbackHint, board]);

  const hintSquare = useMemo(() => {
    if (selectedMistake && mistakeShowHint) {
      const c = iccsToCoords(selectedMistake.bestMoveIccs);
      return c ? { row: c.fromRow, col: c.fromCol } : null;
    }
    return hintTier >= 2 && hintDetails?.coords ? { row: hintDetails.coords.fromRow, col: hintDetails.coords.fromCol } : null;
  }, [selectedMistake, mistakeShowHint, hintTier, hintDetails]);

  const arrows: BoardArrow[] = useMemo(() => {
    if (selectedMistake && (mistakeShowHint || solvedNow)) {
      return [
        {
          iccs: selectedMistake.bestMoveIccs,
          color: '#2A7053',
          label: selectedMistake.bestMoveNotation,
        },
      ];
    }
    if (hintTier >= 3 && hintDetails?.nextIccs) {
      return [{ iccs: hintDetails.nextIccs, color: '#2A7053', label: hintDetails.moveText || '正着' }];
    }
    return [];
  }, [selectedMistake, mistakeShowHint, solvedNow, hintTier, hintDetails]);

  const sealStamp: SealStampInfo | null = useMemo(() => {
    if (sealDismissed) return null;
    if (selectedPuzzle && solvedNow) {
      let defeatedKingPos: { row: number; col: number } | null = null;
      for (let r = 0; r < 10; r++) {
        for (let c = 0; c < 9; c++) {
          const piece = board[r][c];
          if (piece && piece.type === 'general' && piece.camp === 'black') {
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
        subtitle: isDailyMode ? '每日一局破关擒王' : '古谱破关擒王',
        defeatedKingPos,
        lethalMovePos: lastMove ? { row: lastMove.toRow, col: lastMove.toCol } : null,
      };
    }
    if (selectedMistake && solvedNow) return { text: '纠偏', tone: selectedMistake.camp };
    return null;
  }, [sealDismissed, selectedPuzzle, selectedMistake, solvedNow, board, isDailyMode, lastMove]);

  const handleExportDailyCard = useCallback(async () => {
    if (exportingStreakCard) return;
    setExportingStreakCard(true);
    try {
      const token = encodeDuelToken({
        fen: todayInfo.puzzle.fen,
        movesIccs: [],
        title: `每日一局 #${todayInfo.dailyNumber} · ${todayInfo.puzzle.title}`,
        redName: '挑战者（红）',
        blackName: todayInfo.puzzle.source,
      });
      await shareOrDownloadDailyStreakCard({
        dateKey: todayInfo.dateKey,
        dailyNumber: todayInfo.dailyNumber,
        puzzleTitle: todayInfo.puzzle.title,
        stepsUsed: todayDailyRecord?.steps ?? todayInfo.puzzle.expectedSteps,
        parSteps: todayInfo.puzzle.expectedSteps,
        percentile: todayDailyRecord?.percentile ?? dailySolvePercentile ?? 92,
        streakDays: Math.max(1, progress.dailyChallenge.currentStreak),
        rankName: currentRank.name,
        board: parseFen(todayInfo.puzzle.fen).board,
        boardMaterial: prefs.boardMaterial,
        qrUrl: buildDuelShareUrl(token),
      });
    } finally {
      setExportingStreakCard(false);
    }
  }, [
    exportingStreakCard,
    todayInfo,
    todayDailyRecord,
    dailySolvePercentile,
    progress.dailyChallenge.currentStreak,
    currentRank.name,
    prefs.boardMaterial,
  ]);

  // 题库主列表视图
  if (!selectedPuzzle && !selectedMistake) {
    return (
      <div className="flex flex-col gap-4 max-w-4xl mx-auto">
        {/* 每日一局 · 全球同题残局挑战 */}
        <div
          className="p-4 rounded-2xl border xq-elevated flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          style={{ borderColor: 'var(--xq-accent-gold)' }}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--xq-accent-gold)' }}>
              <CalendarDays className="w-4 h-4 shrink-0" />
              <span className="font-mono-tabular">每日一局 #{todayInfo.dailyNumber} · {todayInfo.dateKey}</span>
              {progress.dailyChallenge.currentStreak > 0 && (
                <span className="flex items-center gap-0.5 font-mono-tabular" style={{ color: 'var(--xq-eval-red)' }}>
                  <Flame className="w-3.5 h-3.5" />
                  <span>连胜 {progress.dailyChallenge.currentStreak} 天</span>
                </span>
              )}
            </div>
            <h2 className="text-base sm:text-lg font-bold font-serif-sc xq-text-primary mt-1 truncate">
              {todayInfo.puzzle.title}
            </h2>
            <p className="text-xs xq-text-secondary mt-0.5">
              {todayDailyRecord
                ? `今日已破关（${todayDailyRecord.steps} 步 · 超越 ${todayDailyRecord.percentile}% 棋友）`
                : `源自 ${todayInfo.puzzle.source} · 标准 ${todayInfo.puzzle.expectedSteps} 步杀 · 每日同题打卡冲连胜`}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {todayDailyRecord && (
              <button
                type="button"
                disabled={exportingStreakCard}
                onClick={handleExportDailyCard}
                className="min-h-[42px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <ImageDown className="w-4 h-4" />
                <span>{exportingStreakCard ? '合成中…' : '战绩分享卡'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => loadPuzzle(todayInfo.puzzle, true)}
              className="min-h-[42px] px-4 rounded-xl xq-btn-primary text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <span>{todayDailyRecord ? '重刷今日局' : '迎战今日杀局'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 rounded-2xl border xq-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold font-serif-sc xq-text-primary">残局闯关与错题特训</h1>
            <p className="text-xs xq-text-secondary mt-0.5">
              古谱已破 {solvedCount} / {totalCount} 关（{solvedPct}%）· 错题本已收录{' '}
              <span className="font-mono-tabular">{progress.mistakeBook.length}</span> 题（已纠偏{' '}
              <span className="font-mono-tabular">{mistakeSolvedCount}</span> 题）
            </p>
          </div>
          <div
            className="inline-flex p-1 rounded-xl border shrink-0 self-start sm:self-center"
            style={{ backgroundColor: 'var(--xq-bg-canvas)', borderColor: 'var(--xq-border-subtle)' }}
          >
            <button
              type="button"
              onClick={() => setLibraryMode('puzzles')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                libraryMode === 'puzzles' ? 'xq-elevated font-semibold shadow-xs xq-text-primary' : 'xq-text-secondary'
              }`}
            >
              古谱残局 ({totalCount})
            </button>
            <button
              type="button"
              onClick={() => setLibraryMode('mistakes')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer flex items-center gap-1 ${
                libraryMode === 'mistakes' ? 'xq-elevated font-semibold shadow-xs xq-text-primary' : 'xq-text-secondary'
              }`}
            >
              <BookMarked className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
              <span>我的错题本 ({progress.mistakeBook.length})</span>
            </button>
          </div>
        </div>

        {libraryMode === 'puzzles' ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 p-1 rounded-xl border xq-surface">
                {(
                  [
                    ['all', '全部'],
                    ['tactics', '经典杀法'],
                    ['ancient', '古谱名局'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setCategoryFilter(id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                      categoryFilter === id ? 'xq-elevated font-semibold shadow-xs xq-text-primary' : 'xq-text-secondary'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
                <div className="relative flex-1 sm:w-48">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 xq-text-muted" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="搜索残局名称或典籍"
                    className="w-full pl-8 pr-3 py-2 rounded-xl border text-xs xq-elevated xq-text-primary focus:outline-none"
                    style={{ borderColor: 'var(--xq-border-subtle)' }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setOnlyUnsolved((v) => !v)}
                  className={`px-3 py-2 rounded-xl text-xs font-medium whitespace-nowrap cursor-pointer ${
                    onlyUnsolved ? 'xq-btn-primary' : 'xq-btn-secondary'
                  }`}
                >
                  仅看未破
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredPuzzles.map((p) => {
                const solved = progress.solvedPuzzles[p.id];
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => loadPuzzle(p)}
                    className="text-left p-4 rounded-2xl border xq-elevated hover:bg-[var(--xq-bg-hover)] transition-colors cursor-pointer flex flex-col justify-between gap-3"
                    style={{ borderColor: 'var(--xq-border-subtle)' }}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-serif-sc font-bold text-base xq-text-primary truncate">{p.title}</h3>
                        {solved ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-jade)' }} />
                        ) : (
                          <Trophy className="w-4 h-4 shrink-0 xq-text-muted" />
                        )}
                      </div>
                      <div className="text-xs xq-text-muted mt-1 flex items-center gap-1.5">
                        <span>{p.source}</span>
                        <span aria-hidden="true">·</span>
                        <span>{p.difficulty}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular">{p.expectedSteps} 步杀</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-xs pt-2 border-t" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                      <span style={{ color: solved ? 'var(--xq-accent-jade)' : 'var(--xq-text-secondary)' }}>
                        {solved ? `已破关 · 最优 ${solved.bestMoves} 步` : '待挑战'}
                      </span>
                      <span className="font-medium flex items-center gap-0.5" style={{ color: 'var(--xq-accent-gold)' }}>
                        入局 <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        ) : progress.mistakeBook.length === 0 ? (
          <div className="p-8 rounded-2xl border xq-elevated text-center flex flex-col items-center gap-2.5">
            <BookMarked className="w-8 h-8" style={{ color: 'var(--xq-accent-gold)' }} />
            <div className="text-sm font-bold font-serif-sc xq-text-primary">错题本暂无收录</div>
            <p className="text-xs xq-text-secondary max-w-md leading-relaxed">
              在「对弈」结束或复盘阶段，点击右侧或抽屉中的「整局复盘 → 全盘复盘」，即可一键将实战疑着与大漏收入此处进行针对性单步特训。
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {progress.mistakeBook.map((m) => (
              <div
                key={m.id}
                className="p-4 rounded-2xl border xq-elevated flex flex-col justify-between gap-3"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-serif-sc font-bold text-sm xq-text-primary truncate">{m.title}</h3>
                    {m.solved ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-jade)' }} />
                    ) : (
                      <BookMarked className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                    )}
                  </div>
                  <div className="text-xs xq-text-muted mt-1 flex items-center flex-wrap gap-1.5">
                    <span>{m.camp === 'red' ? '红方执子' : '黑方执子'}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      实战误走 <strong className="font-serif-sc">{m.badMoveNotation}</strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular" style={{ color: 'var(--xq-eval-red)' }}>
                      亏 {(m.lossCp / 100).toFixed(1)} 兵
                    </span>
                  </div>
                  {m.coachComment && (
                    <p className="text-[11px] xq-text-secondary mt-2 line-clamp-2 leading-relaxed">{m.coachComment}</p>
                  )}
                </div>

                <div className="flex items-center justify-between pt-2 border-t gap-2" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                  <button
                    type="button"
                    onClick={() => onDeleteMistake(m.id)}
                    title="移除该错题"
                    className="p-1.5 rounded-lg xq-btn-secondary xq-text-muted cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => loadMistake(m)}
                    className="px-3 py-1.5 rounded-lg xq-btn-primary text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <span>{m.solved ? '再次巩固' : '立即纠偏'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // 错题本复练视图
  if (selectedMistake) {
    const idx = progress.mistakeBook.findIndex((m) => m.id === selectedMistake.id);
    const nextMistake = idx >= 0 && idx + 1 < progress.mistakeBook.length ? progress.mistakeBook[idx + 1] : null;

    return (
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,560px)_1fr] gap-5 items-start">
        <div className="flex flex-col gap-3">
          <div className="w-full max-w-[540px] mx-auto flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedMistake(null);
                setLibraryMode('mistakes');
              }}
              className="min-h-[40px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>返回错题本</span>
            </button>
            <div className="text-right min-w-0">
              <div className="font-serif-sc font-bold text-sm xq-text-primary truncate">{selectedMistake.title}</div>
              <div className="text-[11px] xq-text-muted">
                {selectedMistake.camp === 'red' ? '请红方寻正着' : '请黑方寻正着'} · 原漏着 {selectedMistake.badMoveNotation}
              </div>
            </div>
          </div>

          <XiangqiBoard
            board={board}
            flipped={selectedMistake.camp === 'black'}
            craftStyle={prefs.pieceCraft}
            boardMaterial={prefs.boardMaterial}
            showCoordinates={prefs.showCoordinates}
            selectedSquare={selectedSquare}
            legalTargets={legalTargets}
            lastMove={lastMove}
            hintSquare={hintSquare}
            arrows={arrows}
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

          {(mistakeShowHint || solvedNow) && (
            <div className="w-full max-w-[540px] mx-auto p-3 rounded-xl border xq-elevated text-xs xq-text-primary leading-relaxed">
              <span className="font-semibold mr-1.5" style={{ color: 'var(--xq-accent-gold)' }}>
                教练提示：
              </span>
              <span>
                本局面建议走出 <strong className="font-serif-sc">{selectedMistake.bestMoveNotation}</strong>
                {selectedMistake.coachComment ? `。${selectedMistake.coachComment}` : ''}
              </span>
            </div>
          )}

          {statusMessage && (
            <div
              className="w-full max-w-[540px] mx-auto p-3 rounded-xl border xq-elevated flex flex-wrap items-center justify-between gap-2"
              style={{ borderColor: solvedNow ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)' }}
            >
              <span className="text-xs font-semibold" style={{ color: solvedNow ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)' }}>
                {statusMessage}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => loadMistake(selectedMistake)}
                  className="px-3 py-1.5 rounded-lg xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  再试一次
                </button>
                {solvedNow && nextMistake && (
                  <button
                    type="button"
                    onClick={() => loadMistake(nextMistake)}
                    className="px-3 py-1.5 rounded-lg xq-btn-primary text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <span>下一题</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="w-full max-w-[540px] mx-auto grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => loadMistake(selectedMistake)}
              className="min-h-[44px] px-2 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>重练此题</span>
            </button>
            <button
              type="button"
              onClick={() => setMistakeShowHint(true)}
              className="min-h-[44px] px-2 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Lightbulb className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
              <span>查看正着</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onSendToAnalysis({
                  baseFen: selectedMistake.fen,
                  movesIccs: [selectedMistake.bestMoveIccs],
                  redName: selectedMistake.camp === 'red' ? '纠偏方（红）' : '对手',
                  blackName: selectedMistake.camp === 'black' ? '纠偏方（黑）' : '对手',
                })
              }
              className="min-h-[44px] px-2 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <span>导入研盘</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <aside className="rounded-2xl border p-4 xq-surface flex flex-col gap-3" style={{ borderColor: 'var(--xq-border-subtle)' }}>
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold font-serif-sc xq-text-primary">错题纠偏诊断</h3>
            <span className="text-xs font-mono-tabular" style={{ color: 'var(--xq-eval-red)' }}>
              原亏 {(selectedMistake.lossCp / 100).toFixed(1)} 兵
            </span>
          </div>
          <div className="p-3 rounded-xl border xq-elevated text-xs flex flex-col gap-1.5" style={{ borderColor: 'var(--xq-border-subtle)' }}>
            <div>
              <span className="xq-text-muted">实战错着：</span>
              <span className="font-serif-sc font-bold" style={{ color: 'var(--xq-eval-red)' }}>
                {selectedMistake.badMoveNotation}
              </span>
            </div>
            {selectedMistake.coachComment && (
              <p className="xq-text-secondary leading-relaxed">{selectedMistake.coachComment}</p>
            )}
          </div>
          {mistakeChecking && (
            <div className="text-xs xq-text-muted">本地引擎正在评估您的替代应手…</div>
          )}
        </aside>
      </div>
    );
  }

  // 古谱残局实战视图
  const activePuzzle = selectedPuzzle!;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,560px)_1fr] gap-5 items-start">
      <div className="flex flex-col gap-3">
        <div className="w-full max-w-[540px] mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setSelectedPuzzle(null);
                setIsDailyMode(false);
              }}
              className="min-h-[40px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>返回</span>
            </button>
            <button
              type="button"
              onClick={() => setShareModalOpen(true)}
              className="min-h-[40px] px-2.5 rounded-xl xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <QrCode className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
              <span>约战码</span>
            </button>
          </div>
          <div className="text-right min-w-0">
            <div className="font-serif-sc font-bold text-sm xq-text-primary truncate">
              {isDailyMode ? `每日一局 #${todayInfo.dailyNumber} · ` : ''}
              {activePuzzle.title}
            </div>
            <div className="text-[11px] xq-text-muted">
              {activePuzzle.source} · {activePuzzle.difficulty} · 红先 {activePuzzle.expectedSteps} 步杀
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
          hintSquare={hintSquare}
          arrows={arrows}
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

        {/* 提示与破关状态栏 */}
        {hintTier >= 1 && (
          <div className="w-full max-w-[540px] mx-auto p-3 rounded-xl border xq-elevated text-xs xq-text-primary leading-relaxed">
            <span className="font-semibold mr-1.5" style={{ color: 'var(--xq-accent-gold)' }}>
              {hintDetails?.offScript
                ? hintTier === 1
                  ? '已偏离古谱原着：'
                  : isComputingHint
                  ? '本地引擎算杀中…'
                  : '引擎实时引导：'
                : hintTier === 1
                ? '思路口诀：'
                : hintTier === 2
                ? '关键棋子已高亮：'
                : '推荐正着：'}
            </span>
            <span>
              {hintDetails?.offScript
                ? hintTier >= 2 && hintDetails.moveText
                  ? `建议走 ${hintDetails.moveText}（可继续算杀破关，或点「悔棋一步」回归古谱正解）`
                  : `当前已走出预置主线，再次点击「提示棋子」可唤醒本地引擎实时算杀引导（${activePuzzle.hintIdea}）`
                : hintTier === 3 && hintDetails?.moveText
                ? `请走 ${hintDetails.moveText}（${activePuzzle.hintIdea}）`
                : activePuzzle.hintIdea}
            </span>
          </div>
        )}

        {statusMessage && (
          <div
            className="w-full max-w-[540px] mx-auto p-3 rounded-xl border xq-elevated flex flex-wrap items-center justify-between gap-2"
            style={{ borderColor: solvedNow ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)' }}
          >
            <span className="text-xs font-semibold" style={{ color: solvedNow ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)' }}>
              {statusMessage}
            </span>
            <div className="flex items-center gap-2">
              {solvedNow && isDailyMode && (
                <button
                  type="button"
                  disabled={exportingStreakCard}
                  onClick={handleExportDailyCard}
                  className="px-3 py-1.5 rounded-lg xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  <ImageDown className="w-3.5 h-3.5" />
                  <span>{exportingStreakCard ? '生成中…' : '战绩分享卡'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => loadPuzzle(activePuzzle, isDailyMode)}
                className="px-3 py-1.5 rounded-lg xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                再试一次
              </button>
              {solvedNow &&
                !isDailyMode &&
                (() => {
                  const idx = PUZZLE_CHALLENGES.findIndex((p) => p.id === activePuzzle.id);
                  const nextPuzzle = idx >= 0 && idx + 1 < PUZZLE_CHALLENGES.length ? PUZZLE_CHALLENGES[idx + 1] : null;
                  if (!nextPuzzle) return null;
                  return (
                    <button
                      type="button"
                      onClick={() => loadPuzzle(nextPuzzle)}
                      className="px-3 py-1.5 rounded-lg xq-btn-primary text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <span>下一关</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  );
                })()}
            </div>
          </div>
        )}

        <div className="w-full max-w-[540px] mx-auto grid grid-cols-4 gap-1.5 sm:gap-2">
          <button
            type="button"
            disabled={movesIccs.length === 0}
            onClick={handleUndoStep}
            className="min-h-[44px] px-1.5 rounded-xl xq-btn-secondary text-[11px] sm:text-xs font-medium flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40 whitespace-nowrap"
          >
            <Undo2 className="w-3.5 h-3.5 shrink-0" />
            <span>悔棋</span>
          </button>
          <button
            type="button"
            onClick={() => loadPuzzle(activePuzzle, isDailyMode)}
            className="min-h-[44px] px-1.5 rounded-xl xq-btn-secondary text-[11px] sm:text-xs font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>重摆</span>
          </button>
          <button
            type="button"
            disabled={solvedNow}
            onClick={() => setHintTier((t) => (t < 3 ? ((t + 1) as 1 | 2 | 3) : 3))}
            className="min-h-[44px] px-1.5 rounded-xl xq-btn-secondary text-[11px] sm:text-xs font-medium flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40 whitespace-nowrap"
          >
            <Lightbulb className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
            <span>{hintTier === 0 ? '提示' : hintTier === 1 ? '点子' : '正着'}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              onSendToAnalysis({
                baseFen: activePuzzle.fen,
                movesIccs,
                redName: '挑战者（红）',
                blackName: activePuzzle.source,
              })
            }
            className="min-h-[44px] px-1.5 rounded-xl xq-btn-primary text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <span>分析</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>
      </div>

      {/* 右侧解题与着法栏 */}
      <aside className="rounded-2xl border p-4 xq-surface flex flex-col gap-3" style={{ borderColor: 'var(--xq-border-subtle)' }}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold font-serif-sc xq-text-primary">闯关记录</h3>
          <span className="text-xs font-mono-tabular xq-text-muted">{movesNotation.length} 手</span>
        </div>
        {movesNotation.length === 0 ? (
          <div className="p-4 rounded-xl border text-xs xq-text-muted text-center xq-elevated">
            由红方先手破局，黑方将自动应手
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {movesNotation.map((m, idx) => (
              <span
                key={idx}
                className="px-2.5 py-1 rounded-lg border text-xs font-serif-sc xq-elevated"
                style={{ color: idx % 2 === 0 ? 'var(--xq-eval-red)' : 'var(--xq-text-primary)' }}
              >
                {idx + 1}. {m}
              </span>
            ))}
          </div>
        )}
      </aside>

      <ShareChallengeModal
        open={shareModalOpen}
        title={isDailyMode ? `每日一局 #${todayInfo.dailyNumber} · ${activePuzzle.title}` : activePuzzle.title}
        subtitle={`${activePuzzle.source} · 红先 ${activePuzzle.expectedSteps} 步杀 · 扫码直达破关`}
        fen={activePuzzle.fen}
        movesIccs={[]}
        redName="挑战者（红）"
        blackName={activePuzzle.source}
        board={parseFen(activePuzzle.fen).board}
        boardMaterial={prefs.boardMaterial}
        rankLabel={currentRank.name}
        onClose={() => setShareModalOpen(false)}
      />
    </div>
  );
};
