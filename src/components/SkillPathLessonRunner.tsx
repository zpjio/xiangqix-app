import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Eye,
  EyeOff,
  Flame,
  Heart,
  HelpCircle,
  RotateCcw,
  Shield,
  Sparkles,
  Swords,
  X,
} from 'lucide-react';
import {
  buildHeartRefillQuestions,
  ChapterSealMeta,
  HEART_FULL_REFILL_COST_POINTS,
  MicroDrillQuestion,
  SkillPathChapter,
  SkillPathNode,
} from '../data/skillPath';
import {
  Camp,
  TrainingHabitState,
  UserPreferences,
  UserProgress,
} from '../types/xiangqi';
import { engineClient } from '../utils/engineClient';
import {
  playCheckmateFanfareSound,
  playGuidedSuccessSound,
  playInvalidTapSound,
  playWoodClackSound,
  speakXiangqiMove,
  triggerHapticFeedback,
} from '../utils/soundEffects';
import { analyzeBoardTactics, BlockedSquareFeedback, diagnoseBlockedMove } from '../utils/tacticalRadar';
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
import { BottomSheetModal } from './ui/BottomSheetModal';
import { BoardArrow, BoardMoveEffect, SealStampInfo, XiangqiBoard } from './XiangqiBoard';

export interface LessonSessionSummaryPayload {
  mode: 'node' | 'heart-refill';
  node?: SkillPathNode;
  chapter?: SkillPathChapter;
  xpEarned: number;
  stars: 1 | 2 | 3;
  accuracyPct: number;
  heartsRestored: number;
  unlockedSeal: ChapterSealMeta | null;
}

interface SkillPathLessonRunnerProps {
  mode: 'node' | 'heart-refill';
  chapter?: SkillPathChapter;
  node?: SkillPathNode;
  initialQuestions: MicroDrillQuestion[];
  prefs: UserPreferences;
  progress: UserProgress;
  habit: TrainingHabitState;
  pointsBalance: number;
  onUpdateHabit: (updater: (prev: TrainingHabitState) => TrainingHabitState) => void;
  onBuyFullHeartsWithPoints?: () => boolean;
  onCompleteOnboarding?: (lessonId: string, attempts: number) => void;
  onMasterTactic?: (tacticId: string, attempts: number) => void;
  onClearEndgame?: (itemId: string, stepsUsed: number) => void;
  onMarkPuzzleSolved?: (puzzleId: string, usedSteps: number) => void;
  onClearBlindfold?: (drillId: string, attempts: number) => void;
  onReviewMistakeOutcome?: (id: string, passedFirstTry: boolean) => void;
  onFinishSession: (summary: LessonSessionSummaryPayload) => void;
  onExit: () => void;
}

type QuestionOutcomeState = 'playing' | 'correct' | 'wrong';

export const SkillPathLessonRunner: React.FC<SkillPathLessonRunnerProps> = ({
  mode,
  chapter,
  node,
  initialQuestions,
  prefs,
  progress,
  habit,
  pointsBalance,
  onUpdateHabit,
  onBuyFullHeartsWithPoints,
  onCompleteOnboarding,
  onMasterTactic,
  onClearEndgame,
  onMarkPuzzleSolved,
  onClearBlindfold,
  onReviewMistakeOutcome,
  onFinishSession,
  onExit,
}) => {
  const [queue, setQueue] = useState<MicroDrillQuestion[]>(() =>
    initialQuestions.length > 0 ? initialQuestions : buildHeartRefillQuestions(progress, 3).questions
  );
  const [qIndex, setQIndex] = useState(0);
  const [firstTryMistakeUids, setFirstTryMistakeUids] = useState<Set<string>>(() => new Set());
  const [comboCount, setComboCount] = useState(0);
  const [heartsRestoredCount, setHeartsRestoredCount] = useState(0);

  // 0 红心时的页内急救题单模式
  const [outOfHeartsOpen, setOutOfHeartsOpen] = useState(false);
  const [inlineRescueQuestion, setInlineRescueQuestion] = useState<MicroDrillQuestion | null>(null);

  // 结算大屏状态
  const [summaryData, setSummaryData] = useState<LessonSessionSummaryPayload | null>(null);

  const activeQuestion: MicroDrillQuestion | undefined = inlineRescueQuestion || queue[qIndex];
  const isRescueDrill = Boolean(inlineRescueQuestion);

  // 单题棋盘状态
  const [board, setBoard] = useState<BoardMatrix>(() => parseFen('4k4/9/9/9/9/9/9/9/9/4K4 w - - 0 1').board);
  const [turn, setTurn] = useState<Camp>('red');
  const [playerCamp, setPlayerCamp] = useState<Camp>('red');
  const [flipped, setFlipped] = useState(false);
  const [selectedSq, setSelectedSq] = useState<{ row: number; col: number } | null>(null);
  const [lastMove, setLastMove] = useState<{ fromRow: number; fromCol: number; toRow: number; toCol: number } | null>(
    null
  );
  const [moveEffect, setMoveEffect] = useState<BoardMoveEffect | null>(null);
  const [blockedFeedback, setBlockedFeedback] = useState<BlockedSquareFeedback | null>(null);

  // 多步走子计数与提示等级
  const [plyCursor, setPlyCursor] = useState(0); // 已走出的总半回合数
  const [playerStepCount, setPlayerStepCount] = useState(0);
  const [attemptsOnCurrent, setAttemptsOnCurrent] = useState(0);
  const [hintLevel, setHintLevel] = useState<0 | 1 | 2>(0); // 0:无, 1:文字锦囊, 2:棋盘正着箭头
  const [isAiReplying, setIsAiReplying] = useState(false);
  const [isPeekingBlind, setIsPeekingBlind] = useState(true);
  const [outcome, setOutcome] = useState<QuestionOutcomeState>('playing');
  const [feedbackHeadline, setFeedbackHeadline] = useState('');
  const [feedbackDetail, setFeedbackDetail] = useState('');
  const [sealDismissed, setSealDismissed] = useState(false);

  // 错题 5 回合实战发球机扩展演练
  const [sparActive, setSparActive] = useState(false);
  const [sparRoundsDone, setSparRoundsDone] = useState(0);

  const getQuestionBaseFenAndCamp = useCallback((q: MicroDrillQuestion): { fen: string; camp: Camp } => {
    if (q.kind === 'onboarding' && q.onboardingItem) {
      return { fen: q.onboardingItem.fen, camp: 'red' };
    }
    if (q.kind === 'tactic' && q.tacticItem) {
      return { fen: q.tacticItem.fen, camp: 'red' };
    }
    if (q.kind === 'endgame' && q.endgameItem) {
      return { fen: q.endgameItem.fen, camp: 'red' };
    }
    if (q.kind === 'puzzle' && q.puzzleItem) {
      return { fen: q.puzzleItem.fen, camp: 'red' };
    }
    if (q.kind === 'blindfold' && q.blindfoldItem) {
      return { fen: q.blindfoldItem.baseFen, camp: 'red' };
    }
    if (q.kind === 'mistake' && q.mistakeItem) {
      return { fen: q.mistakeItem.fen, camp: q.mistakeItem.camp };
    }
    return { fen: '4k4/9/9/9/9/9/9/9/9/4K4 w - - 0 1', camp: 'red' };
  }, []);

  const setupQuestionBoard = useCallback(
    (q: MicroDrillQuestion | undefined) => {
      if (!q) return;
      const { fen, camp } = getQuestionBaseFenAndCamp(q);
      const parsed = parseFen(fen);
      setBoard(parsed.board);
      setTurn(parsed.turn);
      setPlayerCamp(camp);
      setFlipped(camp === 'black');
      setSelectedSq(null);
      setLastMove(null);
      setMoveEffect(null);
      setBlockedFeedback(null);
      setPlyCursor(0);
      setPlayerStepCount(0);
      setAttemptsOnCurrent(0);
      setHintLevel(0);
      setIsAiReplying(false);
      setIsPeekingBlind(q.kind === 'blindfold' && q.blindfoldItem?.mode === 'full-blind');
      setOutcome('playing');
      setFeedbackHeadline('');
      setFeedbackDetail('');
      setSealDismissed(false);
      setSparActive(false);
      setSparRoundsDone(0);
    },
    [getQuestionBaseFenAndCamp]
  );

  useEffect(() => {
    setupQuestionBoard(activeQuestion);
  }, [activeQuestion, setupQuestionBoard]);

  useEffect(() => {
    if (!moveEffect) return;
    const t = window.setTimeout(() => setMoveEffect(null), 850);
    return () => window.clearTimeout(t);
  }, [moveEffect]);

  useEffect(() => {
    if (!blockedFeedback) return;
    const t = window.setTimeout(() => setBlockedFeedback(null), 2400);
    return () => window.clearTimeout(t);
  }, [blockedFeedback]);

  // 盲棋读谱心算数据预计算
  const blindReadData = useMemo(() => {
    if (
      !activeQuestion ||
      activeQuestion.kind !== 'blindfold' ||
      activeQuestion.blindfoldItem?.mode !== 'read-target'
    ) {
      return null;
    }
    const drill = activeQuestion.blindfoldItem;
    const parsed = parseFen(drill.baseFen);
    let curBoard = parsed.board;
    const notations: string[] = [];
    let lastC: { fromRow: number; fromCol: number; toRow: number; toCol: number } | null = null;
    for (const iccs of drill.sequenceIccs) {
      const c = iccsToCoords(iccs);
      if (!c) break;
      notations.push(formatChineseMove(curBoard, c.fromRow, c.fromCol, c.toRow, c.toCol));
      curBoard = applyMoveOnBoard(curBoard, c.fromRow, c.fromCol, c.toRow, c.toCol).nextBoard;
      lastC = c;
    }
    return {
      notations,
      finalBoard: curBoard,
      finalLastMove: lastC,
    };
  }, [activeQuestion]);

  const legalTargets = useMemo(() => {
    if (!activeQuestion || outcome === 'wrong' || (outcome === 'correct' && !sparActive) || isAiReplying) {
      return [];
    }
    if (activeQuestion.kind === 'blindfold') {
      return []; // 盲棋模式不提示绿点落点，锤炼纯坐标心算
    }
    if (!selectedSq) return [];
    const p = board[selectedSq.row][selectedSq.col];
    if (!p || p.camp !== playerCamp || turn !== playerCamp) return [];
    return getLegalMovesForSquare(board, selectedSq.row, selectedSq.col);
  }, [activeQuestion, outcome, sparActive, isAiReplying, selectedSq, board, playerCamp, turn]);

  const tacticalOverlay = useMemo(() => {
    if (
      !activeQuestion ||
      activeQuestion.kind !== 'onboarding' ||
      !activeQuestion.onboardingItem?.showRadar ||
      outcome !== 'playing'
    ) {
      return null;
    }
    return analyzeBoardTactics(board, 'red', selectedSq, legalTargets);
  }, [activeQuestion, outcome, board, selectedSq, legalTargets]);

  // 计算当前步的正着 ICCS（用于正着箭头提示）
  const expectedMoveIccs = useMemo((): string | null => {
    if (!activeQuestion) return null;
    if (activeQuestion.kind === 'onboarding' && activeQuestion.onboardingItem) {
      const f = activeQuestion.onboardingItem.suggestedFrom;
      const t = activeQuestion.onboardingItem.suggestedTo;
      if (f && t) return coordsToIccs(f.row, f.col, t.row, t.col);
    }
    if (activeQuestion.kind === 'tactic' && activeQuestion.tacticItem) {
      return activeQuestion.tacticItem.solutionIccs[plyCursor] || null;
    }
    if (activeQuestion.kind === 'puzzle' && activeQuestion.puzzleItem) {
      return activeQuestion.puzzleItem.solutionIccs[plyCursor] || null;
    }
    if (activeQuestion.kind === 'endgame' && activeQuestion.endgameItem && plyCursor === 0) {
      return activeQuestion.endgameItem.openingHintIccs || null;
    }
    if (activeQuestion.kind === 'blindfold' && activeQuestion.blindfoldItem?.solutionIccs) {
      return activeQuestion.blindfoldItem.solutionIccs[plyCursor] || null;
    }
    if (activeQuestion.kind === 'mistake' && activeQuestion.mistakeItem) {
      return activeQuestion.mistakeItem.bestMoveIccs;
    }
    return null;
  }, [activeQuestion, plyCursor]);

  const boardArrows: BoardArrow[] = useMemo(() => {
    if (!activeQuestion) return [];
    const arr: BoardArrow[] = [];
    // 实战错题复练：用红色虚线标出原局恶手，警示不再重蹈覆辙
    if (activeQuestion.kind === 'mistake' && activeQuestion.mistakeItem && plyCursor === 0 && !sparActive) {
      arr.push({
        iccs: activeQuestion.mistakeItem.badMoveIccs,
        color: '#A3332C',
        dashed: true,
        label: '原局失着',
      });
    }
    const forceOnboardingArrow =
      activeQuestion.kind === 'onboarding' && (activeQuestion.onboardingItem?.stepNumber ?? 99) <= 2;
    if ((hintLevel >= 2 || forceOnboardingArrow) && expectedMoveIccs && outcome === 'playing') {
      arr.push({
        iccs: expectedMoveIccs,
        color: '#2A7053',
        label: '正着指引',
      });
    }
    return arr;
  }, [activeQuestion, plyCursor, sparActive, hintLevel, expectedMoveIccs, outcome]);

  // 统一记录底层子题完成度 + 结算回血/连击
  const markCurrentQuestionSolved = useCallback(
    (q: MicroDrillQuestion, stepsUsed: number, attemptsUsed: number) => {
      const passedFirstTry = !firstTryMistakeUids.has(q.uid) && attemptsUsed <= 1;

      if (q.kind === 'onboarding') {
        onCompleteOnboarding?.(q.sourceId, Math.max(1, attemptsUsed));
      } else if (q.kind === 'tactic') {
        onMasterTactic?.(q.sourceId, Math.max(1, attemptsUsed));
      } else if (q.kind === 'endgame') {
        onClearEndgame?.(q.sourceId, Math.max(1, stepsUsed));
      } else if (q.kind === 'puzzle') {
        onMarkPuzzleSolved?.(q.sourceId, Math.max(1, stepsUsed));
      } else if (q.kind === 'blindfold') {
        onClearBlindfold?.(q.sourceId, Math.max(1, attemptsUsed));
      } else if (q.kind === 'mistake') {
        onReviewMistakeOutcome?.(q.sourceId, passedFirstTry);
      }

      playCheckmateFanfareSound(prefs.soundEnabled);
      triggerHapticFeedback('mate', prefs.hapticsEnabled);
      setComboCount((c) => c + 1);

      // 急救题或错题回血专场：每答对 1 题立刻恢复 +1 颗红心
      if (isRescueDrill || mode === 'heart-refill') {
        let added = 0;
        onUpdateHabit((prev) => {
          if (prev.hearts >= prev.maxHearts) return prev;
          added = 1;
          const nextHearts = Math.min(prev.maxHearts, prev.hearts + 1);
          return {
            ...prev,
            hearts: nextHearts,
            lastHeartUpdatedAt: nextHearts >= prev.maxHearts ? Date.now() : prev.lastHeartUpdatedAt,
          };
        });
        if (added > 0) {
          setHeartsRestoredCount((c) => c + 1);
        }
      }

      setOutcome('correct');
      setFeedbackHeadline(
        isRescueDrill
          ? '巩固回血成功 · 已恢复 +1 颗红心'
          : mode === 'heart-refill'
          ? '错题纠偏过关 · 红心体力 +1'
          : passedFirstTry
          ? '一击破阵 · 棋理通透'
          : '订正过关 · 印象加深'
      );
      setFeedbackDetail(q.successExplanation);
    },
    [
      firstTryMistakeUids,
      onCompleteOnboarding,
      onMasterTactic,
      onClearEndgame,
      onMarkPuzzleSolved,
      onClearBlindfold,
      onReviewMistakeOutcome,
      prefs.soundEnabled,
      prefs.hapticsEnabled,
      isRescueDrill,
      mode,
      onUpdateHabit,
    ]
  );

  // 统一处理答错（扣 1 红心 + 错题重排队尾闭环）
  const registerWrongAttempt = useCallback(
    (q: MicroDrillQuestion, reasonText: string) => {
      playInvalidTapSound(prefs.soundEnabled);
      triggerHapticFeedback('invalid', prefs.hapticsEnabled);
      setComboCount(0);

      setFirstTryMistakeUids((prev) => {
        const next = new Set(prev);
        next.add(q.uid);
        return next;
      });

      if (q.kind === 'mistake') {
        onReviewMistakeOutcome?.(q.sourceId, false);
      }

      let nextHeartsVal = habit.hearts;
      if (mode === 'node' && !isRescueDrill) {
        nextHeartsVal = Math.max(0, habit.hearts - 1);
        onUpdateHabit((prev) => {
          const updated = Math.max(0, prev.hearts - 1);
          return {
            ...prev,
            hearts: updated,
            lastHeartUpdatedAt: prev.hearts === prev.maxHearts ? Date.now() : prev.lastHeartUpdatedAt,
          };
        });
      }

      // 多邻国式闭环：答错的微题自动追加至本节队尾重考（上限避免无限膨胀）
      if (!isRescueDrill && queue.length < initialQuestions.length + 5) {
        setQueue((prev) => [...prev, { ...q }]);
      }

      setOutcome('wrong');
      setFeedbackHeadline(
        mode === 'node' && !isRescueDrill ? '差之毫厘 · 扣除 1 颗红心（已排入本节末尾复练）' : '尚未命中正着 · 请细审棋形重试'
      );
      setFeedbackDetail(reasonText);

      if (mode === 'node' && !isRescueDrill && nextHeartsVal <= 0) {
        setOutOfHeartsOpen(true);
      }
    },
    [
      prefs.soundEnabled,
      prefs.hapticsEnabled,
      onReviewMistakeOutcome,
      habit.hearts,
      mode,
      isRescueDrill,
      onUpdateHabit,
      queue.length,
      initialQuestions.length,
    ]
  );

  // 执行单步落子与各类别判定逻辑
  const executeBoardMove = useCallback(
    (fromRow: number, fromCol: number, toRow: number, toCol: number) => {
      if (!activeQuestion || isAiReplying) return;
      if (outcome === 'wrong' || (outcome === 'correct' && !sparActive)) return;

      const movingPiece = board[fromRow][fromCol];
      if (!movingPiece || movingPiece.camp !== playerCamp || turn !== playerCamp) return;

      const legal = getLegalMovesForSquare(board, fromRow, fromCol);
      const isLegal = legal.some((m) => m.toRow === toRow && m.toCol === toCol);
      if (!isLegal) {
        const diag = diagnoseBlockedMove(board, fromRow, fromCol, toRow, toCol);
        playInvalidTapSound(prefs.soundEnabled);
        triggerHapticFeedback('invalid', prefs.hapticsEnabled);
        if (diag) {
          setBlockedFeedback(diag);
        }
        return;
      }

      const notation = formatChineseMove(board, fromRow, fromCol, toRow, toCol);
      const iccs = coordsToIccs(fromRow, fromCol, toRow, toCol).toLowerCase();
      const { nextBoard, captured } = applyMoveOnBoard(board, fromRow, fromCol, toRow, toCol);
      const oppCamp: Camp = playerCamp === 'red' ? 'black' : 'red';
      const inChk = isCampInCheck(nextBoard, oppCamp);
      const endAfterPlayer = evaluateBoardEndState(nextBoard, oppCamp, 0);
      const isImmediateWin =
        (endAfterPlayer?.reason === 'checkmate' || endAfterPlayer?.reason === 'stalemate') &&
        endAfterPlayer.winner === playerCamp;

      const nextAttempts = attemptsOnCurrent + 1;
      setAttemptsOnCurrent(nextAttempts);

      // 扩展模式：错题答对后继续与 AI 对练 5 回合巩固发球机
      if (sparActive) {
        setBoard(nextBoard);
        setTurn(oppCamp);
        setLastMove({ fromRow, fromCol, toRow, toCol });
        setSelectedSq(null);
        playWoodClackSound(toRow, toCol, { isCapture: Boolean(captured), isCheck: inChk, enabled: prefs.soundEnabled });
        speakXiangqiMove(notation, { isCapture: Boolean(captured), isCheck: inChk, isMate: false, enabled: prefs.voiceEnabled });
        const nextRound = sparRoundsDone + 1;
        setSparRoundsDone(nextRound);

        if (endAfterPlayer || nextRound >= 5) {
          setSparActive(false);
          playGuidedSuccessSound(prefs.soundEnabled);
          setFeedbackHeadline('5 回合实战巩固圆满完成');
          setFeedbackDetail('你已在真实对抗中稳住了改过后的优势局面，点击「继续」进入下一题。');
          return;
        }

        setIsAiReplying(true);
        const fenForAi = serializeFen(nextBoard, oppCamp, 0, nextRound + 1);
        window.setTimeout(async () => {
          try {
            const aiPick = await engineClient.pickBotMove(fenForAi, 'advanced');
            const c = aiPick.iccs ? iccsToCoords(aiPick.iccs) : null;
            if (!c) {
              setSparActive(false);
              setIsAiReplying(false);
              return;
            }
            const aiNotation = formatChineseMove(nextBoard, c.fromRow, c.fromCol, c.toRow, c.toCol);
            const aiRes = applyMoveOnBoard(nextBoard, c.fromRow, c.fromCol, c.toRow, c.toCol);
            const aiInChk = isCampInCheck(aiRes.nextBoard, playerCamp);
            setBoard(aiRes.nextBoard);
            setTurn(playerCamp);
            setLastMove(c);
            playWoodClackSound(c.toRow, c.toCol, {
              isCapture: Boolean(aiRes.captured),
              isCheck: aiInChk,
              enabled: prefs.soundEnabled,
            });
            speakXiangqiMove(aiNotation, {
              isCapture: Boolean(aiRes.captured),
              isCheck: aiInChk,
              enabled: prefs.voiceEnabled,
            });
          } finally {
            setIsAiReplying(false);
          }
        }, 320);
        return;
      }

      // 1) 破冰微课判定
      if (activeQuestion.kind === 'onboarding' && activeQuestion.onboardingItem) {
        const lesson = activeQuestion.onboardingItem;
        let ok = false;
        let failReason = '这一步尚未达成当前微课目标，请参照题目口诀再试一次。';

        if (lesson.objective.type === 'capture-target') {
          ok = toRow === lesson.objective.row && toCol === lesson.objective.col;
          if (!ok) {
            failReason = `目标锁定在「${lesson.objective.targetName}」，请找准路径吃掉目标棋子。`;
          }
        } else if (lesson.objective.type === 'checkmate') {
          ok = isImmediateWin;
          if (!ok) {
            failReason = '这一步未能一步绝杀黑将，请观察九宫格要害再试。';
          }
        } else if (lesson.objective.type === 'save-piece') {
          if (fromRow !== lesson.objective.fromRow || fromCol !== lesson.objective.fromCol) {
            failReason = `受攻的「${lesson.objective.pieceName}」仍在险地，请先移动它脱险。`;
          } else {
            const moveTactics = analyzeBoardTactics(board, 'red', { row: fromRow, col: fromCol }, legal);
            const nextTactics = analyzeBoardTactics(nextBoard, 'red', null, []);
            const unsafe =
              moveTactics.unsafeDropTargets.has(`${toRow},${toCol}`) ||
              nextTactics.threatenedSquares.some((t) => t.row === toRow && t.col === toCol);
            if (unsafe) {
              failReason = '该落点仍处于黑方火力口，请移至安全的绿色落点。';
            } else {
              ok = true;
            }
          }
        } else if (lesson.objective.type === 'free-capture') {
          if (!captured) {
            failReason = `这步未吃子，请找出无根受攻的「${lesson.objective.targetName}」直接吃下。`;
          } else {
            const moveTactics = analyzeBoardTactics(board, 'red', { row: fromRow, col: fromCol }, legal);
            if (moveTactics.unsafeDropTargets.has(`${toRow},${toCol}`)) {
              failReason = '那个棋子有黑方根子保护，强吃会亏子，换吃无保护的目标吧！';
            } else {
              ok = true;
            }
          }
        }

        setBoard(nextBoard);
        setLastMove({ fromRow, fromCol, toRow, toCol });
        setSelectedSq(null);
        if (ok) {
          setMoveEffect({
            id: Date.now(),
            row: toRow,
            col: toCol,
            isCapture: Boolean(captured),
            isCheck: inChk,
            capturedPiece: captured,
            calloutText: isImmediateWin ? '绝杀' : captured ? '吃' : inChk ? '將軍' : undefined,
          });
          speakXiangqiMove(notation, {
            isCapture: Boolean(captured),
            isCheck: inChk,
            isMate: isImmediateWin,
            enabled: prefs.voiceEnabled,
          });
          markCurrentQuestionSolved(activeQuestion, 1, nextAttempts);
        } else {
          registerWrongAttempt(activeQuestion, failReason);
        }
        return;
      }

      // 2) 实战错题复练判定
      if (activeQuestion.kind === 'mistake' && activeQuestion.mistakeItem) {
        const item = activeQuestion.mistakeItem;
        const isBest = iccs === item.bestMoveIccs.toLowerCase() || isImmediateWin;
        setBoard(nextBoard);
        setLastMove({ fromRow, fromCol, toRow, toCol });
        setSelectedSq(null);

        if (isBest) {
          setTurn(oppCamp);
          setMoveEffect({
            id: Date.now(),
            row: toRow,
            col: toCol,
            isCapture: Boolean(captured),
            isCheck: inChk,
            capturedPiece: captured,
            calloutText: isImmediateWin ? '绝杀' : '纠偏',
          });
          speakXiangqiMove(notation, {
            isCapture: Boolean(captured),
            isCheck: inChk,
            isMate: isImmediateWin,
            enabled: prefs.voiceEnabled,
          });
          markCurrentQuestionSolved(activeQuestion, 1, nextAttempts);
        } else if (iccs === item.badMoveIccs.toLowerCase()) {
          registerWrongAttempt(
            activeQuestion,
            `你又走出了原局失着「${item.badMoveNotation}」！请避开红色虚线，寻找「${item.bestMoveNotation}」方向的攻守好棋。`
          );
        } else {
          registerWrongAttempt(
            activeQuestion,
            `「${notation}」力度不及正着。锦囊提示：${item.coachComment || `更佳应手为 ${item.bestMoveNotation}`}`
          );
        }
        return;
      }

      // 3) 基本杀法 / 古谱名局 / 全盲杀棋（按正着脚本或多解直接绝杀校验）
      if (
        activeQuestion.kind === 'tactic' ||
        activeQuestion.kind === 'puzzle' ||
        (activeQuestion.kind === 'blindfold' && activeQuestion.blindfoldItem?.mode === 'full-blind')
      ) {
        const script =
          activeQuestion.kind === 'tactic'
            ? activeQuestion.tacticItem?.solutionIccs || []
            : activeQuestion.kind === 'puzzle'
            ? activeQuestion.puzzleItem?.solutionIccs || []
            : activeQuestion.blindfoldItem?.solutionIccs || [];

        const expected = script[plyCursor]?.toLowerCase();
        const matchesScript = expected ? iccs === expected : false;

        setBoard(nextBoard);
        setLastMove({ fromRow, fromCol, toRow, toCol });
        setSelectedSq(null);

        if (!matchesScript && !isImmediateWin) {
          registerWrongAttempt(
            activeQuestion,
            `走出「${notation}」未能形成连贯杀势。${activeQuestion.hintText}`
          );
          return;
        }

        const nextStepsUsed = playerStepCount + 1;
        setPlayerStepCount(nextStepsUsed);
        playWoodClackSound(toRow, toCol, { isCapture: Boolean(captured), isCheck: inChk, enabled: prefs.soundEnabled });
        speakXiangqiMove(notation, {
          isCapture: Boolean(captured),
          isCheck: inChk,
          isMate: isImmediateWin,
          enabled: prefs.voiceEnabled,
        });
        setMoveEffect({
          id: Date.now(),
          row: toRow,
          col: toCol,
          isCapture: Boolean(captured),
          isCheck: inChk,
          capturedPiece: captured,
          calloutText: isImmediateWin ? '绝杀' : inChk ? '將軍' : captured ? '吃' : undefined,
        });

        const nextPlyAfterRed = plyCursor + 1;
        if (isImmediateWin || nextPlyAfterRed >= script.length) {
          markCurrentQuestionSolved(activeQuestion, nextStepsUsed, nextAttempts);
          return;
        }

        // 黑方自动走出正谱顽强应着
        setTurn('black');
        setIsAiReplying(true);
        const blackReplyIccs = script[nextPlyAfterRed];
        window.setTimeout(() => {
          const bc = blackReplyIccs ? iccsToCoords(blackReplyIccs) : null;
          if (!bc) {
            setIsAiReplying(false);
            markCurrentQuestionSolved(activeQuestion, nextStepsUsed, nextAttempts);
            return;
          }
          const blackNotation = formatChineseMove(nextBoard, bc.fromRow, bc.fromCol, bc.toRow, bc.toCol);
          const blackRes = applyMoveOnBoard(nextBoard, bc.fromRow, bc.fromCol, bc.toRow, bc.toCol);
          setBoard(blackRes.nextBoard);
          setTurn('red');
          setLastMove(bc);
          setPlyCursor(nextPlyAfterRed + 1);
          setIsAiReplying(false);
          const blackInChk = isCampInCheck(blackRes.nextBoard, 'red');
          playWoodClackSound(bc.toRow, bc.toCol, {
            isCapture: Boolean(blackRes.captured),
            isCheck: blackInChk,
            enabled: prefs.soundEnabled,
          });
          speakXiangqiMove(blackNotation, {
            isCapture: Boolean(blackRes.captured),
            isCheck: blackInChk,
            isMate: false,
            enabled: prefs.voiceEnabled,
          });
        }, 360);
        return;
      }

      // 4) 实用残局定式（本地高棋力引擎防守陪练）
      if (activeQuestion.kind === 'endgame' && activeQuestion.endgameItem) {
        const eg = activeQuestion.endgameItem;
        const nextSteps = playerStepCount + 1;
        setPlayerStepCount(nextSteps);
        setBoard(nextBoard);
        setTurn('black');
        setLastMove({ fromRow, fromCol, toRow, toCol });
        setSelectedSq(null);
        playWoodClackSound(toRow, toCol, { isCapture: Boolean(captured), isCheck: inChk, enabled: prefs.soundEnabled });
        speakXiangqiMove(notation, {
          isCapture: Boolean(captured),
          isCheck: inChk,
          isMate: isImmediateWin,
          enabled: prefs.voiceEnabled,
        });

        if (isImmediateWin) {
          markCurrentQuestionSolved(activeQuestion, nextSteps, nextAttempts);
          return;
        }
        if (eg.goal === 'draw' && nextSteps >= eg.maxSteps) {
          markCurrentQuestionSolved(activeQuestion, nextSteps, nextAttempts);
          return;
        }
        if (eg.goal === 'win' && nextSteps > eg.maxSteps) {
          registerWrongAttempt(
            activeQuestion,
            `已超过 ${eg.maxSteps} 回合定式步数上限仍未攻破城池。要领：${eg.keyPrinciple}`
          );
          return;
        }

        setIsAiReplying(true);
        const fenAfterRed = serializeFen(nextBoard, 'black', 0, nextSteps);
        window.setTimeout(async () => {
          try {
            const aiPick = await engineClient.pickBotMove(fenAfterRed, 'master');
            const bc = aiPick.iccs ? iccsToCoords(aiPick.iccs) : null;
            if (!bc) {
              markCurrentQuestionSolved(activeQuestion, nextSteps, nextAttempts);
              return;
            }
            const aiNotation = formatChineseMove(nextBoard, bc.fromRow, bc.fromCol, bc.toRow, bc.toCol);
            const aiRes = applyMoveOnBoard(nextBoard, bc.fromRow, bc.fromCol, bc.toRow, bc.toCol);
            const endAfterBlack = evaluateBoardEndState(aiRes.nextBoard, 'red', 0);
            const aiInChk = isCampInCheck(aiRes.nextBoard, 'red');
            const aiIsMate = endAfterBlack?.reason === 'checkmate' || endAfterBlack?.reason === 'stalemate';
            setBoard(aiRes.nextBoard);
            setTurn('red');
            setLastMove(bc);
            setPlyCursor((p) => p + 2);
            playWoodClackSound(bc.toRow, bc.toCol, {
              isCapture: Boolean(aiRes.captured),
              isCheck: aiInChk,
              enabled: prefs.soundEnabled,
            });
            speakXiangqiMove(aiNotation, {
              isCapture: Boolean(aiRes.captured),
              isCheck: aiInChk,
              isMate: aiIsMate,
              enabled: prefs.voiceEnabled,
            });

            if (endAfterBlack?.winner === 'black') {
              registerWrongAttempt(activeQuestion, `阵型失守被黑方反杀。定式心法：${eg.keyPrinciple}`);
            } else if (eg.goal === 'draw' && (endAfterBlack?.winner === 'draw' || nextSteps >= eg.maxSteps)) {
              markCurrentQuestionSolved(activeQuestion, nextSteps, nextAttempts);
            }
          } finally {
            setIsAiReplying(false);
          }
        }, 360);
      }
    },
    [
      activeQuestion,
      isAiReplying,
      outcome,
      sparActive,
      board,
      playerCamp,
      turn,
      attemptsOnCurrent,
      prefs.soundEnabled,
      prefs.hapticsEnabled,
      prefs.voiceEnabled,
      sparRoundsDone,
      markCurrentQuestionSolved,
      registerWrongAttempt,
      plyCursor,
      playerStepCount,
    ]
  );

  // 棋盘交叉点点击事件（兼容常规走子 + 盲棋读谱点选目标格）
  const handleSquareClick = useCallback(
    (row: number, col: number) => {
      if (!activeQuestion || isAiReplying) return;
      if (outcome === 'wrong' || (outcome === 'correct' && !sparActive)) return;

      // 盲棋 · 读谱追落点模式：点击棋盘任意交叉点即为指认目标停靠格
      if (
        activeQuestion.kind === 'blindfold' &&
        activeQuestion.blindfoldItem?.mode === 'read-target' &&
        blindReadData
      ) {
        const target = activeQuestion.blindfoldItem.expectedTargetCoord;
        const nextAttempts = attemptsOnCurrent + 1;
        setAttemptsOnCurrent(nextAttempts);

        if (target && target.row === row && target.col === col) {
          setBoard(blindReadData.finalBoard);
          setLastMove(blindReadData.finalLastMove);
          setMoveEffect({ id: Date.now(), row, col, isCapture: false, isCheck: true, calloutText: '命中' });
          markCurrentQuestionSolved(activeQuestion, 1, nextAttempts);
        } else {
          registerWrongAttempt(
            activeQuestion,
            `心算落点有偏差，「${activeQuestion.blindfoldItem.targetPieceLabel || '目标棋子'}」并未停在该格，请按上方着法重新推演。`
          );
        }
        return;
      }

      // 全盲记忆模式：记忆阶段点击棋盘直接进入隐子盲走
      if (
        activeQuestion.kind === 'blindfold' &&
        activeQuestion.blindfoldItem?.mode === 'full-blind' &&
        isPeekingBlind
      ) {
        setIsPeekingBlind(false);
        return;
      }

      const clickedPiece = board[row][col];
      if (selectedSq) {
        if (selectedSq.row === row && selectedSq.col === col) {
          setSelectedSq(null);
          return;
        }
        if (clickedPiece && clickedPiece.camp === playerCamp) {
          setSelectedSq({ row, col });
          playWoodClackSound(row, col, { enabled: prefs.soundEnabled });
          return;
        }
        executeBoardMove(selectedSq.row, selectedSq.col, row, col);
        return;
      }

      if (clickedPiece && clickedPiece.camp === playerCamp && turn === playerCamp) {
        setSelectedSq({ row, col });
        playWoodClackSound(row, col, { enabled: prefs.soundEnabled });
      }
    },
    [
      activeQuestion,
      isAiReplying,
      outcome,
      sparActive,
      blindReadData,
      attemptsOnCurrent,
      markCurrentQuestionSolved,
      registerWrongAttempt,
      isPeekingBlind,
      board,
      selectedSq,
      playerCamp,
      turn,
      prefs.soundEnabled,
      executeBoardMove,
    ]
  );

  // 点击底部「继续」推进队列或进入通关结算
  const handleAdvanceNext = useCallback(() => {
    if (!activeQuestion) return;

    // 若刚完成的是 0 红心急救题，关闭急救并重摆当前主线卡壳题
    if (isRescueDrill) {
      setInlineRescueQuestion(null);
      setOutOfHeartsOpen(false);
      setupQuestionBoard(queue[qIndex]);
      return;
    }

    if (outcome === 'wrong') {
      if (mode === 'node' && habit.hearts <= 0) {
        setOutOfHeartsOpen(true);
        return;
      }
      // 跳往下一题（刚才答错的题已经排到队尾，稍后会再次见到）
      if (qIndex + 1 < queue.length) {
        setQIndex((idx) => idx + 1);
      } else {
        setupQuestionBoard(activeQuestion);
      }
      return;
    }

    // 答对后进入下一题，或全部清空触发结算
    if (qIndex + 1 < queue.length) {
      setQIndex((idx) => idx + 1);
      return;
    }

    // 全部微题清空！计算本节星级、准确率、修业值与章节印章
    const baseTotal = Math.max(1, initialQuestions.length);
    const cleanCount = Math.max(0, baseTotal - firstTryMistakeUids.size);
    const accuracyPct = Math.round((cleanCount / baseTotal) * 100);
    const stars: 1 | 2 | 3 = accuracyPct >= 90 ? 3 : accuracyPct >= 65 ? 2 : 1;
    const baseXp =
      mode === 'node' && node
        ? node.xpReward + (stars === 3 ? 5 : 0)
        : Math.max(10, initialQuestions.length * 8);

    let unlockedSeal: ChapterSealMeta | null = null;
    if (mode === 'node' && chapter && node) {
      const alreadyHadSeal = habit.collectedSeals.includes(chapter.seal.id);
      const allChapterClearedAfterThis = chapter.nodes.every(
        (n) => n.id === node.id || Boolean(habit.clearedNodes[n.id])
      );
      if (!alreadyHadSeal && allChapterClearedAfterThis) {
        unlockedSeal = chapter.seal;
      }
    }

    const payload: LessonSessionSummaryPayload = {
      mode,
      node,
      chapter,
      xpEarned: baseXp,
      stars,
      accuracyPct,
      heartsRestored: heartsRestoredCount,
      unlockedSeal,
    };
    setSummaryData(payload);
    onFinishSession(payload);
  }, [
    activeQuestion,
    isRescueDrill,
    setupQuestionBoard,
    queue,
    qIndex,
    outcome,
    mode,
    habit.hearts,
    habit.collectedSeals,
    habit.clearedNodes,
    initialQuestions.length,
    firstTryMistakeUids.size,
    node,
    chapter,
    heartsRestoredCount,
    onFinishSession,
  ]);

  const progressPct = useMemo(() => {
    if (summaryData) return 100;
    const total = Math.max(1, queue.length);
    const completed = outcome === 'correct' && !isRescueDrill ? qIndex + 1 : qIndex;
    return Math.min(100, Math.round((completed / total) * 100));
  }, [summaryData, queue.length, outcome, isRescueDrill, qIndex]);

  const sealStamp: SealStampInfo | null = useMemo(() => {
    if (outcome !== 'correct' || sealDismissed || sparActive) return null;
    return { text: '过关', tone: playerCamp };
  }, [outcome, sealDismissed, sparActive, playerCamp]);

  // ========== 通关即时结算画面（朱砂方印盖章礼 + 修业值激励） ==========
  if (summaryData) {
    return (
      <div className="w-full min-w-0 max-w-lg mx-auto py-3 sm:py-6 flex flex-col gap-4">
        <div
          className="rounded-2xl border p-5 sm:p-6 xq-surface flex flex-col items-center text-center gap-4"
          style={{ borderColor: 'var(--xq-accent-gold)' }}
        >
          <div
            className="w-16 h-16 rounded-2xl flex items-center justify-center border-2 font-serif-sc font-black text-2xl select-none"
            style={{
              borderColor: summaryData.unlockedSeal ? 'var(--xq-eval-red)' : 'var(--xq-accent-gold)',
              color: summaryData.unlockedSeal ? 'var(--xq-eval-red)' : 'var(--xq-accent-gold)',
              backgroundColor: 'var(--xq-bg-elevated)',
            }}
          >
            {summaryData.unlockedSeal ? summaryData.unlockedSeal.sealText : mode === 'heart-refill' ? '回血' : '过关'}
          </div>

          <div className="space-y-1">
            <div className="text-xs font-medium xq-text-muted">
              {summaryData.mode === 'heart-refill'
                ? '错题复练回血营 · 圆满收官'
                : `${summaryData.chapter?.volumeLabel || '专项闯关'} · ${summaryData.node?.title || '微单元完成'}`}
            </div>
            <h2 className="text-xl sm:text-2xl font-serif-sc font-bold xq-text-primary">
              {summaryData.unlockedSeal
                ? `荣膺卷末朱砂印 ·「${summaryData.unlockedSeal.name}」`
                : summaryData.mode === 'heart-refill'
                ? `成功恢复 +${Math.max(1, summaryData.heartsRestored)} 颗红心体力`
                : summaryData.stars === 3
                ? '三星满分通关 · 算度精纯'
                : '微单元顺利通关 · 棋力精进'}
            </h2>
            {summaryData.unlockedSeal && (
              <p className="text-xs xq-text-secondary max-w-sm mx-auto">
                {summaryData.unlockedSeal.description}（已收入个人档案印谱藏品）
              </p>
            )}
          </div>

          {/* 核心三项修业指标（等宽数字对齐，无胶囊堆砌） */}
          <div
            className="w-full grid grid-cols-3 divide-x rounded-xl border py-3.5 xq-elevated"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            <div className="px-2 flex flex-col items-center gap-0.5">
              <span className="text-[11px] xq-text-muted">本节修业值</span>
              <span
                className="text-lg font-bold font-mono-tabular"
                style={{ color: 'var(--xq-accent-gold)' }}
              >
                +{summaryData.xpEarned} XP
              </span>
            </div>
            <div className="px-2 flex flex-col items-center gap-0.5">
              <span className="text-[11px] xq-text-muted">首试准确率</span>
              <span
                className="text-lg font-bold font-mono-tabular"
                style={{ color: 'var(--xq-accent-jade)' }}
              >
                {summaryData.accuracyPct}%
              </span>
            </div>
            <div className="px-2 flex flex-col items-center gap-0.5">
              <span className="text-[11px] xq-text-muted">
                {summaryData.mode === 'heart-refill' ? '当前红心' : '连胜薪火'}
              </span>
              <span
                className="text-lg font-bold font-mono-tabular flex items-center gap-1"
                style={{ color: 'var(--xq-eval-red)' }}
              >
                {summaryData.mode === 'heart-refill' ? (
                  <>
                    <Heart className="w-4 h-4 fill-current" />
                    <span>
                      {habit.hearts}/{habit.maxHearts}
                    </span>
                  </>
                ) : (
                  <>
                    <Flame className="w-4 h-4 fill-current" />
                    <span>{habit.streakDays} 天</span>
                  </>
                )}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onExit}
            className="w-full min-h-[48px] rounded-xl xq-btn-primary text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span>返回修业长卷</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  if (!activeQuestion) return null;

  return (
    <div className="w-full min-w-0 max-w-[580px] mx-auto flex flex-col gap-1.5 sm:gap-2.5 xq-stage-compact">
      {/* 顶部专注式闯关进度栏（退出 · 进度条 · 连击 · 红心体力） */}
      <div className="xq-board-stage flex items-center gap-2.5 min-h-[44px]">
        <button
          type="button"
          onClick={onExit}
          aria-label="退出当前微课"
          className="min-w-[44px] min-h-[44px] rounded-xl xq-btn-secondary flex items-center justify-center cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex-1 min-w-0 flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2 text-[11px] xq-text-muted font-mono-tabular">
            <span className="truncate">
              {isRescueDrill
                ? '急救回血题 · 答对即回 +1 心继续'
                : mode === 'heart-refill'
                ? `错题回血专场 · 第 ${qIndex + 1}/${queue.length} 题`
                : `${node?.title || '专项闯关'} · 第 ${qIndex + 1}/${queue.length} 题`}
            </span>
            {comboCount >= 2 && (
              <span className="font-semibold shrink-0" style={{ color: 'var(--xq-accent-gold)' }}>
                {comboCount} 连击
              </span>
            )}
          </div>
          <div
            className="h-2.5 w-full rounded-full overflow-hidden"
            style={{ backgroundColor: 'var(--xq-bg-hover)' }}
          >
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${Math.max(8, progressPct)}%`,
                backgroundColor: isRescueDrill ? 'var(--xq-accent-jade)' : 'var(--xq-accent-gold)',
              }}
            />
          </div>
        </div>

        <div
          className="min-h-[44px] px-2.5 rounded-xl border xq-surface flex items-center gap-1 font-mono-tabular text-xs font-bold shrink-0"
          style={{
            borderColor: habit.hearts <= 1 ? 'var(--xq-eval-red)' : 'var(--xq-border-subtle)',
            color: 'var(--xq-eval-red)',
          }}
          title="红心体力：走错扣 1 心，练错题可随时免费回血"
        >
          <Heart className="w-4 h-4 fill-current shrink-0" />
          <span>{habit.hearts}</span>
        </div>
      </div>

      {/* 题干指导条（克制宣纸留白，内联元信息以 · 分隔） */}
      <div
        className="xq-board-stage px-3.5 py-2.5 rounded-xl border xq-surface flex items-start justify-between gap-2.5"
        style={{ borderColor: 'var(--xq-border-subtle)' }}
      >
        <div className="min-w-0 space-y-0.5">
          <div className="text-[11px] xq-text-muted">
            {activeQuestion.kicker} · {activeQuestion.title}
            {playerCamp === 'black' ? ' · 执黑视角' : ''}
          </div>
          <div className="text-xs sm:text-sm font-serif-sc font-bold xq-text-primary leading-snug">
            {sparActive
              ? `实战巩固发球机 · 第 ${sparRoundsDone}/5 回合（稳住胜势）`
              : activeQuestion.prompt}
          </div>
          {hintLevel >= 1 && outcome === 'playing' && (
            <div className="text-xs pt-1 leading-relaxed" style={{ color: 'var(--xq-accent-gold)' }}>
              锦囊：{activeQuestion.hintText}
            </div>
          )}
        </div>

        {outcome === 'playing' && !sparActive && (
          <button
            type="button"
            onClick={() => setHintLevel((h) => (h === 0 ? 1 : 2))}
            disabled={hintLevel >= 2}
            className="min-h-[40px] px-2.5 rounded-lg xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <HelpCircle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
            <span>{hintLevel === 0 ? '锦囊' : hintLevel === 1 && expectedMoveIccs ? '指路' : '已提示'}</span>
          </button>
        )}
      </div>

      {/* 盲棋读谱心算专属着法文字流 */}
      {activeQuestion.kind === 'blindfold' &&
        activeQuestion.blindfoldItem?.mode === 'read-target' &&
        blindReadData && (
          <div
            className="xq-board-stage px-3 py-2 rounded-xl border xq-elevated text-xs leading-relaxed"
            style={{ borderColor: 'var(--xq-accent-gold)' }}
          >
            <span className="font-semibold mr-2" style={{ color: 'var(--xq-accent-gold)' }}>
              心算着法：
            </span>
            <span className="font-serif-sc xq-text-primary">
              {blindReadData.notations.map((n, idx) => `${idx + 1}.${n}`).join('  ·  ')}
            </span>
          </div>
        )}

      {/* 核心棋盘区 */}
      <XiangqiBoard
        board={board}
        flipped={flipped}
        craftStyle={prefs.pieceCraft}
        boardMaterial={prefs.boardMaterial}
        showCoordinates={prefs.showCoordinates || activeQuestion.kind === 'blindfold'}
        blindfoldMode={
          activeQuestion.kind === 'blindfold' &&
          activeQuestion.blindfoldItem?.mode === 'full-blind' &&
          !isPeekingBlind &&
          outcome === 'playing'
            ? 'hide-pieces'
            : 'none'
        }
        selectedSquare={selectedSq}
        legalTargets={legalTargets}
        lastMove={lastMove}
        arrows={boardArrows}
        moveEffect={moveEffect}
        inkEffectsEnabled={prefs.inkEffectsEnabled !== false}
        inCheckCamp={isCampInCheck(board, turn) ? turn : null}
        radarThreatSquares={tacticalOverlay?.threatenedSquares}
        radarUnsafeTargets={tacticalOverlay?.unsafeDropTargets}
        radarCaptureTargets={tacticalOverlay?.captureTargets}
        blockedHintSquare={
          blockedFeedback
            ? {
                row: blockedFeedback.row,
                col: blockedFeedback.col,
                blockerPos: blockedFeedback.blockerPos,
                label: blockedFeedback.label,
              }
            : null
        }
        sealStamp={sealStamp}
        onDismissSeal={() => setSealDismissed(true)}
        canDragPiece={(piece) =>
          outcome === 'playing' &&
          !isAiReplying &&
          activeQuestion.kind !== 'blindfold' &&
          piece.camp === playerCamp &&
          turn === playerCamp
        }
        getLegalTargetsForDrag={(r, c) => getLegalMovesForSquare(board, r, c)}
        onDropMove={(fr, fc, tr, tc) => executeBoardMove(fr, fc, tr, tc)}
        onSquareClick={handleSquareClick}
      />

      {/* 全盲模式记忆与偷看控制条 */}
      {activeQuestion.kind === 'blindfold' &&
        activeQuestion.blindfoldItem?.mode === 'full-blind' &&
        outcome === 'playing' && (
          <div className="xq-board-stage flex items-center gap-2">
            {isPeekingBlind ? (
              <button
                type="button"
                onClick={() => setIsPeekingBlind(false)}
                className="w-full min-h-[44px] rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <EyeOff className="w-4 h-4" />
                <span>记清方位了 · 隐藏棋子开始盲走</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsPeekingBlind(true)}
                className="w-full min-h-[44px] rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Eye className="w-4 h-4" />
                <span>短暂显形核对盘面</span>
              </button>
            )}
          </div>
        )}

      {/* 底部多邻国式即时反馈坞（答对翠玉态 / 答错朱砂态 / 进行中辅助态） */}
      {outcome !== 'playing' && !sparActive ? (
        <div
          className="xq-board-stage rounded-2xl border p-3.5 sm:p-4 xq-elevated flex flex-col gap-3"
          style={{
            borderColor: outcome === 'correct' ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)',
          }}
        >
          <div className="flex items-start gap-2.5">
            {outcome === 'correct' ? (
              <CheckCircle2
                className="w-5 h-5 shrink-0 mt-0.5"
                style={{ color: 'var(--xq-accent-jade)' }}
              />
            ) : (
              <RotateCcw
                className="w-5 h-5 shrink-0 mt-0.5"
                style={{ color: 'var(--xq-eval-red)' }}
              />
            )}
            <div className="min-w-0 space-y-1">
              <div
                className="text-sm font-serif-sc font-bold"
                style={{
                  color: outcome === 'correct' ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)',
                }}
              >
                {feedbackHeadline}
              </div>
              <p className="text-xs xq-text-secondary leading-relaxed">{feedbackDetail}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {outcome === 'correct' && activeQuestion.kind === 'mistake' && !isRescueDrill && (
              <button
                type="button"
                onClick={() => {
                  setSparActive(true);
                  setSparRoundsDone(0);
                  // 让 AI 先应一手开启 5 回合对抗
                  const oppCamp: Camp = playerCamp === 'red' ? 'black' : 'red';
                  setIsAiReplying(true);
                  const fenForAi = serializeFen(board, oppCamp, 0, 1);
                  window.setTimeout(async () => {
                    try {
                      const aiPick = await engineClient.pickBotMove(fenForAi, 'advanced');
                      const c = aiPick.iccs ? iccsToCoords(aiPick.iccs) : null;
                      if (c) {
                        const res = applyMoveOnBoard(board, c.fromRow, c.fromCol, c.toRow, c.toCol);
                        setBoard(res.nextBoard);
                        setTurn(playerCamp);
                        setLastMove(c);
                      }
                    } finally {
                      setIsAiReplying(false);
                    }
                  }, 260);
                }}
                className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Swords className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                <span>推演 5 回合</span>
              </button>
            )}

            {outcome === 'wrong' && (mode !== 'node' || habit.hearts > 0 || isRescueDrill) && (
              <button
                type="button"
                onClick={() => setupQuestionBoard(activeQuestion)}
                className="min-h-[44px] px-3.5 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>当场重摆</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleAdvanceNext}
              className="flex-1 min-h-[44px] px-4 rounded-xl xq-btn-primary text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <span>
                {isRescueDrill
                  ? '带着红心继续闯关'
                  : outcome === 'wrong'
                  ? '记下了 · 下一题'
                  : qIndex + 1 >= queue.length
                  ? '查看本节修业结算'
                  : '继续下一题'}
              </span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          </div>
        </div>
      ) : (
        <div className="xq-board-stage flex items-center justify-between text-[11px] xq-text-muted px-1 min-h-[36px]">
          <span>
            {isAiReplying
              ? '对方正在应对走子…'
              : activeQuestion.kind === 'blindfold' && activeQuestion.blindfoldItem?.mode === 'read-target'
              ? '请直接在棋盘点击目标棋子最终停靠的交叉点'
              : '轻点选子落子，或直接拖拽行棋'}
          </span>
          <button
            type="button"
            onClick={() => setupQuestionBoard(activeQuestion)}
            className="min-h-[36px] px-2.5 rounded-lg hover:bg-[var(--xq-bg-hover)] flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" />
            <span>重置本盘</span>
          </button>
        </div>
      )}

      {/* 红心耗尽零付费闭环弹窗：免费练 1 题立回 1 心 vs 荣誉积分满心 */}
      <BottomSheetModal
        open={outOfHeartsOpen}
        onClose={() => setOutOfHeartsOpen(false)}
        title="红心体力已耗尽 · 错题回血站"
        titleIcon={<Heart className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-eval-red)' }} />}
        closeLabel="关闭窗口"
        maxWidthClass="sm:max-w-md"
        alignMobileCenter
      >
        <div className="flex flex-col gap-3.5">
          <p className="text-xs xq-text-secondary leading-relaxed">
            胜败乃兵家常事！无需付费，只需完成 <strong className="xq-text-primary">1 道错题/基本功复练</strong> 即可当场恢复{' '}
            <strong style={{ color: 'var(--xq-eval-red)' }}>+1 颗红心</strong> 并留在当前关卡继续推进；或每 30 分钟自然恢复 1 颗。
          </p>

          <button
            type="button"
            onClick={() => {
              const rescue = buildHeartRefillQuestions(progress, 1).questions[0];
              if (rescue) {
                setInlineRescueQuestion(rescue);
                setOutOfHeartsOpen(false);
              }
            }}
            className="w-full min-h-[48px] px-4 rounded-xl xq-btn-primary text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Sparkles className="w-4 h-4 shrink-0" />
            <span>免费练 1 道巩固题 · 立回 +1 红心继续</span>
          </button>

          {onBuyFullHeartsWithPoints && (
            <button
              type="button"
              disabled={pointsBalance < HEART_FULL_REFILL_COST_POINTS}
              onClick={() => {
                const ok = onBuyFullHeartsWithPoints();
                if (ok) {
                  setOutOfHeartsOpen(false);
                  setupQuestionBoard(activeQuestion);
                }
              }}
              className="w-full min-h-[46px] px-4 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
            >
              <Shield className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
              <span>
                消耗 {HEART_FULL_REFILL_COST_POINTS} 荣誉积分 · 立即补满 5 颗红心（余 {pointsBalance} 分）
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setOutOfHeartsOpen(false);
              onExit();
            }}
            className="w-full min-h-[42px] text-xs xq-text-muted hover:text-[var(--xq-text-primary)] cursor-pointer"
          >
            暂存退出，返回专项路径
          </button>
        </div>
      </BottomSheetModal>

      {/* 预留图标防 lint 警告 */}
      <span className="hidden">
        <Award className="w-0 h-0" />
      </span>
    </div>
  );
};
