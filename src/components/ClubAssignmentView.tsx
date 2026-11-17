import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ClipboardPaste,
  Copy,
  GraduationCap,
  ImageDown,
  Lightbulb,
  RotateCcw,
  SkipForward,
} from 'lucide-react';
import { DEMO_ASSIGNMENT_TOKENS, DEMO_CLUB_ASSIGNMENTS } from '../data/clubAssignments';
import {
  Camp,
  ClubAssignmentItemResult,
  ClubAssignmentPack,
  ClubAssignmentReceipt,
  MistakePuzzleItem,
  Piece,
  UserPreferences,
  UserProgress,
} from '../types/xiangqi';
import { decodeAssignmentPack, encodeAssignmentReceipt } from '../utils/assignmentProtocol';
import { engineClient } from '../utils/engineClient';
import { shareOrDownloadReceiptCard } from '../utils/shareCardCanvas';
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
import { ClubCoachWorkbench } from './ClubCoachWorkbench';
import { BoardActionDock, BoardStageHeader } from './ui/BoardStagePrimitives';
import { SegmentedTabs } from './ui/SegmentedTabs';
import { BoardArrow, BoardMoveEffect, SealStampInfo, XiangqiBoard } from './XiangqiBoard';

interface ClubAssignmentViewProps {
  prefs: UserPreferences;
  progress: UserProgress;
  incomingPack?: ClubAssignmentPack | null;
  initialRoleTab?: 'student' | 'coach';
  controlledRoleTab?: 'student' | 'coach';
  onRoleTabChange?: (tab: 'student' | 'coach') => void;
  hideRoleTabs?: boolean;
  prefillQuestion?: { fen: string; nonce: number } | null;
  onClearIncomingPack?: () => void;
  onSaveReceipt: (receipt: ClubAssignmentReceipt) => void;
  onSaveCustomPack: (pack: ClubAssignmentPack) => void;
  onDeleteCustomPack: (packId: string) => void;
  onAddGradedReceipts: (receipts: ClubAssignmentReceipt[]) => void;
  onClearGradedReceipts: () => void;
  onAddMistakes?: (items: MistakePuzzleItem[]) => void;
}

export const ClubAssignmentView: React.FC<ClubAssignmentViewProps> = ({
  prefs,
  progress,
  incomingPack,
  initialRoleTab = 'student',
  controlledRoleTab,
  onRoleTabChange,
  hideRoleTabs = false,
  prefillQuestion,
  onClearIncomingPack,
  onSaveReceipt,
  onSaveCustomPack,
  onDeleteCustomPack,
  onAddGradedReceipts,
  onClearGradedReceipts,
  onAddMistakes,
}) => {
  const [roleTab, setRoleTab] = useState<'student' | 'coach'>(controlledRoleTab ?? initialRoleTab);
  const effectiveRoleTab = controlledRoleTab ?? roleTab;
  const setEffectiveRoleTab = useCallback(
    (next: 'student' | 'coach') => {
      setRoleTab(next);
      onRoleTabChange?.(next);
    },
    [onRoleTabChange]
  );
  const [tokenInput, setTokenInput] = useState('');
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [studentName, setStudentName] = useState('棋社学员');
  const [activePack, setActivePack] = useState<ClubAssignmentPack | null>(null);
  const [questionIndex, setQuestionIndex] = useState(0);

  // 单题实时交互状态
  const [board, setBoard] = useState<BoardMatrix>(() => parseFen(DEMO_CLUB_ASSIGNMENTS[0].items[0].fen).board);
  const [turn, setTurn] = useState<Camp>('red');
  const [movesIccs, setMovesIccs] = useState<string[]>([]);
  const [lastMove, setLastMove] = useState<{ fromRow: number; fromCol: number; toRow: number; toCol: number } | null>(null);
  const [selectedSquare, setSelectedSquare] = useState<{ row: number; col: number } | null>(null);
  const [pendingTapTarget, setPendingTapTarget] = useState<{ row: number; col: number } | null>(null);
  const [moveEffect, setMoveEffect] = useState<BoardMoveEffect | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [solvedCurrent, setSolvedCurrent] = useState(false);
  const [failedCurrent, setFailedCurrent] = useState(false);
  const [sealDismissed, setSealDismissed] = useState(false);
  const [isResponding, setIsResponding] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // 统计与回执状态
  const [attemptsCurrent, setAttemptsCurrent] = useState(1);
  const [firstWrongNotation, setFirstWrongNotation] = useState<string | undefined>(undefined);
  const [firstWrongIccs, setFirstWrongIccs] = useState<string | undefined>(undefined);
  const [elapsedSec, setElapsedSec] = useState(0);
  const questionStartRef = useRef<number>(Date.now());
  const [collectedResults, setCollectedResults] = useState<ClubAssignmentItemResult[]>([]);
  const [completedReceipt, setCompletedReceipt] = useState<ClubAssignmentReceipt | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [exportingCard, setExportingCard] = useState(false);

  const savedReceipts = useMemo(() => {
    const map = progress.clubReceipts || {};
    return Object.values(map).sort((a, b) => b.completedAt - a.completedAt);
  }, [progress.clubReceipts]);

  useEffect(() => {
    if (!moveEffect) return;
    const t = window.setTimeout(() => setMoveEffect(null), 900);
    return () => window.clearTimeout(t);
  }, [moveEffect]);

  // 当前题目每秒计时
  useEffect(() => {
    if (!activePack || completedReceipt || solvedCurrent) return;
    const interval = window.setInterval(() => {
      setElapsedSec(Math.max(1, Math.round((Date.now() - questionStartRef.current) / 1000)));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [activePack, completedReceipt, solvedCurrent, questionIndex]);

  const loadQuestionAt = useCallback((pack: ClubAssignmentPack, idx: number) => {
    const q = pack.items[idx];
    if (!q) return;
    const parsed = parseFen(q.fen);
    setQuestionIndex(idx);
    setBoard(parsed.board);
    setTurn(parsed.turn);
    setMovesIccs([]);
    setLastMove(null);
    setSelectedSquare(null);
    setPendingTapTarget(null);
    setMoveEffect(null);
    setShowHint(false);
    setSolvedCurrent(false);
    setFailedCurrent(false);
    setSealDismissed(false);
    setIsResponding(false);
    setStatusMessage(null);
    setAttemptsCurrent(1);
    setFirstWrongNotation(undefined);
    setFirstWrongIccs(undefined);
    questionStartRef.current = Date.now();
    setElapsedSec(0);
  }, []);

  const startAssignmentPack = useCallback(
    (pack: ClubAssignmentPack) => {
      setActivePack(pack);
      setCollectedResults([]);
      setCompletedReceipt(null);
      setTokenError(null);
      loadQuestionAt(pack, 0);
    },
    [loadQuestionAt]
  );

  // 若通过 ?xqa=XQA1_... URL 直达，自动载入
  useEffect(() => {
    if (!incomingPack) return;
    setEffectiveRoleTab('student');
    startAssignmentPack(incomingPack);
    onClearIncomingPack?.();
  }, [incomingPack, startAssignmentPack, onClearIncomingPack, setEffectiveRoleTab]);

  useEffect(() => {
    setRoleTab(initialRoleTab);
  }, [initialRoleTab]);

  const handleParseToken = () => {
    const pack = decodeAssignmentPack(tokenInput);
    if (!pack) {
      setTokenError('未识别到有效作业口令（需包含 XQA1_ 开头代码或 ?xqa= 链接）');
      return;
    }
    setTokenError(null);
    startAssignmentPack(pack);
  };

  const resetCurrentQuestion = useCallback(
    (countAttempt: boolean) => {
      if (!activePack) return;
      const q = activePack.items[questionIndex];
      if (!q) return;
      const parsed = parseFen(q.fen);
      setBoard(parsed.board);
      setTurn(parsed.turn);
      setMovesIccs([]);
      setLastMove(null);
      setSelectedSquare(null);
      setPendingTapTarget(null);
      setMoveEffect(null);
      setShowHint(false);
      setSolvedCurrent(false);
      setFailedCurrent(false);
      setSealDismissed(false);
      setIsResponding(false);
      setStatusMessage(null);
      if (countAttempt) setAttemptsCurrent((a) => a + 1);
    },
    [activePack, questionIndex]
  );

  const finalizePack = useCallback(
    (finalResults: ClubAssignmentItemResult[]) => {
      if (!activePack) return;
      const totalTimeSec = finalResults.reduce((acc, r) => acc + r.timeSec, 0);
      const passedCount = finalResults.filter((r) => r.passed).length;
      const baseReceipt: Omit<ClubAssignmentReceipt, 'receiptToken'> = {
        packId: activePack.packId,
        packTitle: activePack.title,
        coachName: activePack.coachName,
        studentName: studentName.trim() || '棋社学员',
        completedAt: Date.now(),
        totalTimeSec,
        passedCount,
        totalCount: activePack.items.length,
        results: finalResults,
      };
      const receiptToken = encodeAssignmentReceipt(baseReceipt);
      const fullReceipt: ClubAssignmentReceipt = { ...baseReceipt, receiptToken };
      setCompletedReceipt(fullReceipt);
      onSaveReceipt(fullReceipt);
    },
    [activePack, studentName, onSaveReceipt]
  );

  const advanceQuestion = useCallback(
    (passed: boolean) => {
      if (!activePack) return;
      const q = activePack.items[questionIndex];
      if (!q) return;
      const timeSec = Math.max(1, Math.round((Date.now() - questionStartRef.current) / 1000));
      const itemResult: ClubAssignmentItemResult = {
        questionId: q.id,
        title: q.title,
        passed,
        attempts: attemptsCurrent,
        timeSec,
        wrongMoveNotation: firstWrongNotation,
      };
      const nextList = [...collectedResults, itemResult];
      setCollectedResults(nextList);

      // 若本次出现过错着，顺手沉淀至错题本方便考后复盘
      if (firstWrongNotation && onAddMistakes && q.solutionIccs[0]) {
        const bestCoords = iccsToCoords(q.solutionIccs[0]);
        const bInit = parseFen(q.fen).board;
        const bestNotation = bestCoords
          ? formatChineseMove(bInit, bestCoords.fromRow, bestCoords.fromCol, bestCoords.toRow, bestCoords.toCol)
          : q.solutionIccs[0];
        onAddMistakes([
          {
            id: `club-${activePack.packId}-${q.id}`,
            title: `${activePack.title} · ${q.title}`,
            fen: q.fen,
            ply: 1,
            camp: 'red',
            badMoveIccs: firstWrongIccs || q.solutionIccs[0],
            badMoveNotation: firstWrongNotation,
            bestMoveIccs: q.solutionIccs[0],
            bestMoveNotation: bestNotation,
            lossCp: 320,
            coachComment: q.hintIdea,
            createdAt: Date.now(),
            solved: false,
          },
        ]);
      }

      if (questionIndex + 1 < activePack.items.length) {
        loadQuestionAt(activePack, questionIndex + 1);
      } else {
        finalizePack(nextList);
      }
    },
    [
      activePack,
      questionIndex,
      attemptsCurrent,
      firstWrongNotation,
      firstWrongIccs,
      collectedResults,
      onAddMistakes,
      loadQuestionAt,
      finalizePack,
    ]
  );

  const currentQuestion = activePack ? activePack.items[questionIndex] : null;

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
      if (!currentQuestion) return;
      const notation = formatChineseMove(curBoard, fromRow, fromCol, toRow, toCol);
      const iccs = coordsToIccs(fromRow, fromCol, toRow, toCol);
      const { nextBoard, captured } = applyMoveOnBoard(curBoard, fromRow, fromCol, toRow, toCol);
      const nextTurn: Camp = curTurn === 'red' ? 'black' : 'red';
      const inChk = isCampInCheck(nextBoard, nextTurn);
      const end = evaluateBoardEndState(nextBoard, nextTurn, 0);
      const isMate = end?.reason === 'checkmate' || end?.reason === 'stalemate';
      const nextHist = [...historyIccs, iccs];

      if (curTurn === 'red' && historyIccs.length === 0 && currentQuestion.solutionIccs[0] && iccs !== currentQuestion.solutionIccs[0]) {
        setFirstWrongNotation((prev) => prev || notation);
        setFirstWrongIccs((prev) => prev || iccs);
      }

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
          setSolvedCurrent(true);
          setSealDismissed(false);
          setStatusMessage(`答题过关！用时 ${Math.max(1, Math.round((Date.now() - questionStartRef.current) / 1000))} 秒`);
        } else {
          setFailedCurrent(true);
          setStatusMessage('走法有误未能成杀，请点击「重练本题」');
        }
        return;
      }

      if (curTurn === 'red' && Math.ceil(nextHist.length / 2) > currentQuestion.expectedSteps + 1) {
        setFailedCurrent(true);
        setStatusMessage(`已超出本题设定步数（${currentQuestion.expectedSteps} 步），请重练或查看思路提示`);
      }
    },
    [currentQuestion, prefs.soundEnabled, prefs.voiceEnabled, prefs.hapticsEnabled]
  );

  // 黑方应手
  useEffect(() => {
    if (!currentQuestion || completedReceipt || turn !== 'black' || solvedCurrent || failedCurrent) return;
    let cancelled = false;
    setIsResponding(true);

    const timer = window.setTimeout(async () => {
      try {
        const idx = movesIccs.length;
        const onScript =
          idx < currentQuestion.solutionIccs.length &&
          movesIccs.every((m, i) => m === currentQuestion.solutionIccs[i]);
        let replyIccs: string | null = null;
        if (onScript) {
          replyIccs = currentQuestion.solutionIccs[idx];
        } else {
          const fen = serializeFen(board, 'black', 0, Math.floor(idx / 2) + 1);
          const res = await engineClient.pickBotMove(fen, 'master');
          replyIccs = res.iccs;
        }
        if (cancelled) return;
        setIsResponding(false);
        if (replyIccs) {
          const c = iccsToCoords(replyIccs);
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
  }, [currentQuestion, completedReceipt, turn, solvedCurrent, failedCurrent, movesIccs, board, executeMove]);

  const legalTargets = useMemo(() => {
    if (!selectedSquare || solvedCurrent || failedCurrent || isResponding || turn !== 'red') return [];
    const p = board[selectedSquare.row][selectedSquare.col];
    if (!p || p.camp !== 'red') return [];
    return getLegalMovesForSquare(board, selectedSquare.row, selectedSquare.col);
  }, [selectedSquare, solvedCurrent, failedCurrent, isResponding, turn, board]);

  const canDragPiece = useCallback(
    (piece: Piece) => !solvedCurrent && !failedCurrent && !isResponding && turn === 'red' && piece.camp === 'red',
    [solvedCurrent, failedCurrent, isResponding, turn]
  );

  const getLegalTargetsForDrag = useCallback(
    (row: number, col: number) => getLegalMovesForSquare(board, row, col),
    [board]
  );

  const handleSquareClick = (row: number, col: number) => {
    if (!currentQuestion || solvedCurrent || failedCurrent || isResponding || turn !== 'red') return;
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
      if (!currentQuestion || solvedCurrent || failedCurrent || isResponding || turn !== 'red') return;
      setPendingTapTarget(null);
      executeMove(fromRow, fromCol, toRow, toCol, board, 'red', movesIccs);
    },
    [currentQuestion, solvedCurrent, failedCurrent, isResponding, turn, executeMove, board, movesIccs]
  );

  const hintArrows: BoardArrow[] = useMemo(() => {
    if (!currentQuestion || !showHint || solvedCurrent) return [];
    const idx = movesIccs.length;
    if (idx < currentQuestion.solutionIccs.length && movesIccs.every((m, i) => m === currentQuestion.solutionIccs[i])) {
      return [{ iccs: currentQuestion.solutionIccs[idx], color: 'var(--xq-accent-jade)', label: '提示' }];
    }
    return [];
  }, [currentQuestion, showHint, solvedCurrent, movesIccs]);

  const sealStamp: SealStampInfo | null = useMemo(() => {
    if (sealDismissed || !solvedCurrent || !currentQuestion) return null;
    return {
      text: '通过',
      tone: 'red',
      variant: 'mate',
      subtitle: currentQuestion.title,
      lethalMovePos: lastMove ? { row: lastMove.toRow, col: lastMove.toCol } : null,
    };
  }, [sealDismissed, solvedCurrent, currentQuestion, lastMove]);

  const copyReceiptToken = async (key: string, token: string) => {
    try {
      await navigator.clipboard.writeText(token);
      setCopiedToken(key);
      window.setTimeout(() => setCopiedToken(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleExportReceiptImage = async (receipt: ClubAssignmentReceipt) => {
    if (exportingCard) return;
    setExportingCard(true);
    try {
      await shareOrDownloadReceiptCard(receipt);
    } finally {
      setExportingCard(false);
    }
  };

  // 1. 回执结算卡视图
  if (completedReceipt) {
    const passPct =
      completedReceipt.totalCount > 0
        ? Math.round((completedReceipt.passedCount / completedReceipt.totalCount) * 100)
        : 0;

    return (
      <div className="flex flex-col gap-4 max-w-2xl mx-auto">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setActivePack(null);
              setCompletedReceipt(null);
            }}
            className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>返回作业入口</span>
          </button>
          <span className="text-xs font-mono-tabular xq-text-muted">回执已存档至本地</span>
        </div>

        <div
          className="p-5 rounded-2xl border xq-surface flex flex-col gap-4"
          style={{ borderColor: 'var(--xq-accent-gold)' }}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-semibold" style={{ color: 'var(--xq-accent-gold)' }}>
                棋社作业打卡回执 · {completedReceipt.coachName}
              </div>
              <h2 className="text-lg font-bold font-serif-sc xq-text-primary mt-0.5">{completedReceipt.packTitle}</h2>
            </div>
            <CheckCircle2 className="w-6 h-6 shrink-0" style={{ color: 'var(--xq-accent-jade)' }} />
          </div>

          <div className="grid grid-cols-3 gap-2 p-3 rounded-xl xq-elevated text-center">
            <div>
              <div className="text-[11px] xq-text-muted">学员</div>
              <div className="text-sm font-bold font-serif-sc xq-text-primary mt-0.5 truncate">
                {completedReceipt.studentName}
              </div>
            </div>
            <div>
              <div className="text-[11px] xq-text-muted">通过率</div>
              <div className="text-sm font-bold font-mono-tabular mt-0.5" style={{ color: 'var(--xq-accent-jade)' }}>
                {completedReceipt.passedCount}/{completedReceipt.totalCount} ({passPct}%)
              </div>
            </div>
            <div>
              <div className="text-[11px] xq-text-muted">总用时</div>
              <div className="text-sm font-bold font-mono-tabular xq-text-primary mt-0.5">
                {completedReceipt.totalTimeSec}s
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            {completedReceipt.results.map((r, i) => (
              <div
                key={r.questionId}
                className="px-3 py-2 rounded-xl xq-elevated flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-semibold xq-text-primary">
                    {i + 1}. {r.title}
                  </span>
                  {r.wrongMoveNotation && (
                    <span className="ml-2 xq-text-muted">曾误走 {r.wrongMoveNotation}</span>
                  )}
                </div>
                <div
                  className="font-mono-tabular shrink-0 font-semibold whitespace-nowrap"
                  style={{ color: r.passed ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)' }}
                >
                  {r.passed ? `${r.attempts}次过 · ${r.timeSec}s` : `跳过 · ${r.timeSec}s`}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              disabled={exportingCard}
              onClick={() => handleExportReceiptImage(completedReceipt)}
              className="min-h-[46px] px-4 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <ImageDown className="w-4 h-4 shrink-0" />
              <span>{exportingCard ? '生成成绩单中…' : '生成成绩单图片'}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                completedReceipt.receiptToken && copyReceiptToken('active', completedReceipt.receiptToken)
              }
              className="min-h-[46px] px-4 rounded-xl xq-btn-secondary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              {copiedToken === 'active' ? (
                <>
                  <Check className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-jade)' }} />
                  <span>已复制 XQR1_ 回执码</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 shrink-0" />
                  <span>复制回执口令</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 2. 逐题顺序答题视图
  if (activePack && currentQuestion) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,560px)_1fr] gap-5 items-start">
        <div className="flex flex-col gap-2.5 sm:gap-3">
          <BoardStageHeader
            backLabel="退出作业"
            onBack={() => setActivePack(null)}
            title={`第 ${questionIndex + 1}/${activePack.items.length} 题 · ${currentQuestion.title}`}
            subtitle={`${elapsedSec}s · 第 ${attemptsCurrent} 次尝试`}
          />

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

          {showHint && (
            <div
              className="xq-board-stage p-3 rounded-xl border xq-elevated text-xs xq-text-primary leading-relaxed"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            >
              <span className="font-semibold mr-1.5" style={{ color: 'var(--xq-accent-gold)' }}>
                教练锦囊：
              </span>
              <span>{currentQuestion.hintIdea}</span>
            </div>
          )}

          {statusMessage && (
            <div
              className="xq-board-stage p-3 rounded-xl border xq-elevated flex flex-wrap items-center justify-between gap-2"
              style={{ borderColor: solvedCurrent ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)' }}
            >
              <span
                className="text-xs font-semibold"
                style={{ color: solvedCurrent ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)' }}
              >
                {statusMessage}
              </span>
              <div className="flex items-center gap-2">
                {!solvedCurrent && (
                  <button
                    type="button"
                    onClick={() => resetCurrentQuestion(true)}
                    className="min-h-[42px] px-3 rounded-lg xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap"
                  >
                    重练本题
                  </button>
                )}
                {solvedCurrent && (
                  <button
                    type="button"
                    onClick={() => advanceQuestion(true)}
                    className="min-h-[42px] px-4 rounded-lg xq-btn-primary text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <span>{questionIndex + 1 < activePack.items.length ? '进入下一题' : '完成并生成回执'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          <BoardActionDock
            columns={3}
            items={[
              {
                key: 'reset',
                label: '重摆',
                icon: <RotateCcw className="w-3.5 h-3.5 shrink-0" />,
                disabled: solvedCurrent,
                onClick: () => resetCurrentQuestion(movesIccs.length > 0),
              },
              {
                key: 'hint',
                label: '提示思路',
                icon: <Lightbulb className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />,
                disabled: solvedCurrent,
                onClick: () => setShowHint(true),
              },
              {
                key: 'skip',
                label: '跳过此题',
                icon: <SkipForward className="w-3.5 h-3.5 shrink-0" />,
                disabled: solvedCurrent,
                onClick: () => advanceQuestion(false),
              },
            ]}
          />
        </div>

        <aside
          className="rounded-2xl border p-4 sm:p-5 xq-surface flex flex-col gap-3"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          <div>
            <div className="text-xs xq-text-muted">
              {activePack.coachName} · {activePack.classLabel || '课后专项'}
            </div>
            <h3 className="text-base font-bold font-serif-sc xq-text-primary mt-0.5">{activePack.title}</h3>
          </div>
          <div className="flex flex-col gap-1.5 pt-2 border-t" style={{ borderColor: 'var(--xq-border-subtle)' }}>
            {activePack.items.map((item, idx) => {
              const done = collectedResults[idx];
              const isCur = idx === questionIndex;
              return (
                <div
                  key={item.id}
                  className="px-3 py-2 rounded-xl xq-elevated text-xs flex items-center justify-between gap-2"
                  style={{
                    border: isCur ? '1px solid var(--xq-accent-gold)' : '1px solid transparent',
                  }}
                >
                  <span className="font-medium xq-text-primary truncate">
                    {idx + 1}. {item.title}
                  </span>
                  <span
                    className="font-mono-tabular shrink-0"
                    style={{
                      color: done
                        ? done.passed
                          ? 'var(--xq-accent-jade)'
                          : 'var(--xq-eval-red)'
                        : isCur
                        ? 'var(--xq-accent-gold)'
                        : 'var(--xq-text-muted)',
                    }}
                  >
                    {done ? (done.passed ? '已过关' : '已跳过') : isCur ? '进行中' : '待答'}
                  </span>
                </div>
              );
            })}
          </div>
        </aside>
      </div>
    );
  }

  // 3. 棋社作业默认入口视图（含学员打卡与教练组卷/批量阅卷双视角）
  return (
    <div className="flex flex-col gap-4">
      {!hideRoleTabs && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="text-xs xq-text-secondary">
            {effectiveRoleTab === 'student'
              ? '学员端：粘贴教练作业口令或选择作业包离线打卡，完赛生成成绩单与 XQR1_ 回执码'
              : '教练端：自主选题或输入 FEN 组卷，一键汇总微信群学员 XQR1_ 回执并生成错题热力榜'}
          </div>
          <div className="shrink-0">
            <SegmentedTabs
              ariaLabel="棋社端角色视角切换"
              value={effectiveRoleTab}
              onChange={setEffectiveRoleTab}
              items={[
                { id: 'student', label: '学员作业打卡' },
                { id: 'coach', label: '教练组卷与阅卷台' },
              ]}
            />
          </div>
        </div>
      )}

      {effectiveRoleTab === 'coach' ? (
        <ClubCoachWorkbench
          customPacks={progress.customClubPacks || []}
          gradedReceipts={progress.gradedClubReceipts || []}
          prefillQuestion={prefillQuestion}
          onSaveCustomPack={onSaveCustomPack}
          onDeleteCustomPack={onDeleteCustomPack}
          onAddGradedReceipts={onAddGradedReceipts}
          onClearGradedReceipts={onClearGradedReceipts}
          onStartPackAsStudent={(pack) => {
            setEffectiveRoleTab('student');
            startAssignmentPack(pack);
          }}
        />
      ) : (
        <>
      {/* 口令/链接导入打卡区 */}
      <div
        className="p-4 sm:p-5 rounded-2xl border xq-surface flex flex-col gap-3"
        style={{ borderColor: 'var(--xq-border-subtle)' }}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <GraduationCap className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
            <h2 className="text-sm font-bold font-serif-sc xq-text-primary">学员扫码 / 粘贴作业口令打卡</h2>
          </div>
          <span className="text-[11px] xq-text-muted">纯离线答题 · 完赛生成成绩单回执</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <input
            type="text"
            value={studentName}
            onChange={(e) => setStudentName(e.target.value)}
            placeholder="填写学员姓名 / 昵称"
            className="min-h-[44px] px-3 py-2 rounded-xl border text-xs xq-elevated xq-text-primary focus:outline-none focus:border-[var(--xq-accent-gold)]"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          />
          <input
            type="text"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="粘贴教练发来的 XQA1_ 作业口令或 ?xqa= 链接"
            className="sm:col-span-2 min-h-[44px] px-3 py-2 rounded-xl border text-xs font-mono-tech xq-elevated xq-text-primary focus:outline-none focus:border-[var(--xq-accent-gold)]"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          />
        </div>

        {tokenError && (
          <div className="text-xs font-medium" style={{ color: 'var(--xq-eval-red)' }}>
            {tokenError}
          </div>
        )}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setTokenInput(DEMO_ASSIGNMENT_TOKENS[0].token)}
            className="min-h-[44px] px-3.5 rounded-xl xq-btn-secondary text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <ClipboardPaste className="w-3.5 h-3.5 shrink-0" />
            <span>填入示例口令</span>
          </button>
          <button
            type="button"
            onClick={handleParseToken}
            className="min-h-[44px] px-4 rounded-xl xq-btn-primary text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <span>载入作业开始答题</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </div>
      </div>

      {/* 内置棋社示范作业单 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {DEMO_CLUB_ASSIGNMENTS.map((pack, idx) => (
          <div
            key={pack.packId}
            className="p-4 rounded-2xl border xq-surface flex flex-col justify-between gap-3"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            <div>
              <div className="text-xs font-semibold" style={{ color: 'var(--xq-accent-gold)' }}>
                {pack.coachName} · {pack.classLabel}
              </div>
              <h3 className="font-serif-sc font-bold text-base xq-text-primary mt-1">{pack.title}</h3>
              <div className="text-xs xq-text-muted mt-1 font-mono-tabular">
                共 {pack.items.length} 道必杀练习题 · 完成后生成回执卡
              </div>
            </div>

            <div
              className="flex items-center justify-between gap-2 pt-2.5 border-t"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            >
              <button
                type="button"
                onClick={() => copyReceiptToken(`demo-${pack.packId}`, DEMO_ASSIGNMENT_TOKENS[idx].token)}
                className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                {copiedToken === `demo-${pack.packId}` ? (
                  <>
                    <Check className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-jade)' }} />
                    <span>已复制题单码</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>复制 XQA1_ 码</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => startAssignmentPack(pack)}
                className="min-h-[44px] px-4 rounded-xl xq-btn-primary text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <span>开始作业打卡</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* 历史打卡回执记录 */}
      {savedReceipts.length > 0 && (
        <div
          className="p-4 rounded-2xl border xq-surface flex flex-col gap-3"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          <h3 className="text-sm font-bold font-serif-sc xq-text-primary">我的作业打卡回执存档</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {savedReceipts.map((r) => (
              <div
                key={`${r.packId}-${r.completedAt}`}
                className="p-3 rounded-xl xq-elevated flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold font-serif-sc xq-text-primary truncate">{r.packTitle}</div>
                  <div className="text-[11px] xq-text-muted font-mono-tabular mt-0.5">
                    {r.studentName} · 通过 {r.passedCount}/{r.totalCount} · {r.totalTimeSec}s
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleExportReceiptImage(r)}
                    className="min-h-[44px] px-2.5 rounded-lg xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <ImageDown className="w-3.5 h-3.5" />
                    <span>图片</span>
                  </button>
                  {r.receiptToken && (
                    <button
                      type="button"
                      onClick={() => copyReceiptToken(`rec-${r.packId}`, r.receiptToken!)}
                      className="min-h-[44px] px-2.5 rounded-lg xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      {copiedToken === `rec-${r.packId}` ? (
                        <Check className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-jade)' }} />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>回执码</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
};
