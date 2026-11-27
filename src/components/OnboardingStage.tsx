import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, ChevronLeft, ChevronRight, HelpCircle, RotateCcw, Sparkles } from 'lucide-react';
import { ONBOARDING_LESSONS, OnboardingLesson } from '../data/onboardingLessons';
import { Camp, Piece, UserPreferences, UserProgress } from '../types/xiangqi';
import {
  playCheckmateFanfareSound,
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
  isCampInCheck,
  parseFen,
} from '../utils/xiangqiRules';
import { BoardStageHeader } from './ui';
import { BoardArrow, BoardMoveEffect, SealStampInfo, XiangqiBoard } from './XiangqiBoard';

interface OnboardingStageProps {
  prefs: UserPreferences;
  progress: UserProgress;
  onCompleteLesson: (lessonId: string, attempts: number) => void;
  onExitToLibrary: () => void;
  onGoToPlay: () => void;
  onStartGraduationMatch?: () => void;
}

export const OnboardingStage: React.FC<OnboardingStageProps> = ({
  prefs,
  progress,
  onCompleteLesson,
  onExitToLibrary,
  onGoToPlay,
  onStartGraduationMatch,
}) => {
  const firstPendingIndex = useMemo(() => {
    const idx = ONBOARDING_LESSONS.findIndex((l) => !progress.onboardingCompleted[l.id]);
    return idx >= 0 ? idx : 0;
  }, [progress.onboardingCompleted]);

  const [lessonIndex, setLessonIndex] = useState(firstPendingIndex);
  const lesson: OnboardingLesson = ONBOARDING_LESSONS[lessonIndex] || ONBOARDING_LESSONS[0];

  const [board, setBoard] = useState<BoardMatrix>(() => parseFen(lesson.fen).board);
  const [selectedSq, setSelectedSq] = useState<{ row: number; col: number } | null>(null);
  const [lastMove, setLastMove] = useState<{ fromRow: number; fromCol: number; toRow: number; toCol: number } | null>(
    null
  );
  const [attempts, setAttempts] = useState(0);
  const [showHintArrow, setShowHintArrow] = useState(false);
  const [completedNow, setCompletedNow] = useState(false);
  const [sealDismissed, setSealDismissed] = useState(false);
  const [blockedFeedback, setBlockedFeedback] = useState<BlockedSquareFeedback | null>(null);
  const [coachMessage, setCoachMessage] = useState<{ type: 'guide' | 'error' | 'success'; text: string }>({
    type: 'guide',
    text: lesson.tipText,
  });
  const [moveEffect, setMoveEffect] = useState<BoardMoveEffect | null>(null);

  const loadLesson = useCallback((target: OnboardingLesson) => {
    const parsed = parseFen(target.fen);
    setBoard(parsed.board);
    setSelectedSq(null);
    setLastMove(null);
    setAttempts(0);
    setShowHintArrow(false);
    setCompletedNow(false);
    setSealDismissed(false);
    setBlockedFeedback(null);
    setMoveEffect(null);
    setCoachMessage({ type: 'guide', text: target.tipText });
  }, []);

  useEffect(() => {
    loadLesson(lesson);
  }, [lesson, loadLesson]);

  useEffect(() => {
    if (!blockedFeedback) return;
    const t = window.setTimeout(() => setBlockedFeedback(null), 2600);
    return () => window.clearTimeout(t);
  }, [blockedFeedback]);

  useEffect(() => {
    if (!moveEffect) return;
    const t = window.setTimeout(() => setMoveEffect(null), 920);
    return () => window.clearTimeout(t);
  }, [moveEffect]);

  const legalTargets = useMemo(() => {
    if (completedNow || !selectedSq) return [];
    const p = board[selectedSq.row][selectedSq.col];
    if (!p || p.camp !== 'red') return [];
    return getLegalMovesForSquare(board, selectedSq.row, selectedSq.col);
  }, [board, selectedSq, completedNow]);

  const tacticalOverlay = useMemo(() => {
    if (!lesson.showRadar || completedNow) return null;
    return analyzeBoardTactics(board, 'red', selectedSq, legalTargets);
  }, [lesson.showRadar, completedNow, board, selectedSq, legalTargets]);

  const attemptMove = useCallback(
    (fromRow: number, fromCol: number, toRow: number, toCol: number) => {
      if (completedNow) return;
      const legal = getLegalMovesForSquare(board, fromRow, fromCol);
      const isLegal = legal.some((t) => t.toRow === toRow && t.toCol === toCol);

      if (!isLegal) {
        const diag = diagnoseBlockedMove(board, fromRow, fromCol, toRow, toCol);
        playInvalidTapSound(prefs.soundEnabled);
        triggerHapticFeedback('invalid', prefs.hapticsEnabled);
        setAttempts((a) => a + 1);
        if (diag) {
          setBlockedFeedback(diag);
          setCoachMessage({ type: 'error', text: `${diag.label}：${diag.detail}` });
        } else {
          setCoachMessage({ type: 'error', text: '这个位置不符合该棋子的走法规则，跟着绿色圆点走吧！' });
        }
        return;
      }

      const { nextBoard, captured } = applyMoveOnBoard(board, fromRow, fromCol, toRow, toCol);
      const chk = isCampInCheck(nextBoard, 'black');
      const end = evaluateBoardEndState(nextBoard, 'black', 0);

      const nextAttempts = attempts + 1;
      setAttempts(nextAttempts);

      let isGoalAchieved = false;
      let customFailureMsg: string | null = null;

      if (lesson.objective.type === 'capture-target') {
        isGoalAchieved = toRow === lesson.objective.row && toCol === lesson.objective.col;
        if (!isGoalAchieved && isCampInCheck(board, 'red')) {
          customFailureMsg = `这步虽能挡一下，但黑「${lesson.objective.targetName.replace(/^黑/, '')}」还在将军！试试直接吃掉它解围！`;
        }
      } else if (lesson.objective.type === 'checkmate') {
        isGoalAchieved = end?.reason === 'checkmate' && end.winner === 'red';
      } else if (lesson.objective.type === 'save-piece') {
        if (fromRow !== lesson.objective.fromRow || fromCol !== lesson.objective.fromCol) {
          customFailureMsg = `你的「${lesson.objective.pieceName}」还亮着「危」字警报呢，先点选它逃离险境！`;
        } else {
          const moveTactics = analyzeBoardTactics(board, 'red', { row: fromRow, col: fromCol }, legal);
          const nextTactics = analyzeBoardTactics(nextBoard, 'red', null, []);
          const landedUnsafe = moveTactics.unsafeDropTargets.has(`${toRow},${toCol}`);
          const stillThreatened = nextTactics.threatenedSquares.some((t) => t.row === toRow && t.col === toCol);
          if (landedUnsafe || stillThreatened) {
            customFailureMsg = '这个落点标着「险」，过去依然会被白吃！换一处没有险标的绿点安全格。';
          } else {
            isGoalAchieved = true;
          }
        }
      } else if (lesson.objective.type === 'free-capture') {
        if (!captured) {
          customFailureMsg = `这步只是平移走子，找找盘面上标着「白吃」的落单「${lesson.objective.targetName}」！`;
        } else {
          const moveTactics = analyzeBoardTactics(board, 'red', { row: fromRow, col: fromCol }, legal);
          const capQuality = moveTactics.captureTargets.get(`${toRow},${toCol}`);
          const isTrap = moveTactics.unsafeDropTargets.has(`${toRow},${toCol}`) || capQuality !== 'free';
          if (isTrap) {
            customFailureMsg = '小心「险」标陷阱！这颗黑子背后有保镖护着，吃掉它会被反杀，去找真正标「白吃」的黑馬！';
          } else {
            isGoalAchieved = true;
          }
        }
      }

      if (isGoalAchieved) {
        const notation = formatChineseMove(board, fromRow, fromCol, toRow, toCol);
        const isMate = end?.reason === 'checkmate' || end?.reason === 'stalemate';
        setBoard(nextBoard);
        setLastMove({ fromRow, fromCol, toRow, toCol });
        setSelectedSq(null);
        setBlockedFeedback(null);
        setCompletedNow(true);
        setSealDismissed(false);
        setMoveEffect({
          id: Date.now(),
          row: toRow,
          col: toCol,
          isCapture: !!captured,
          isCheck: chk,
          capturedPiece: captured,
          calloutText:
            lesson.objective.type === 'checkmate'
              ? '绝杀'
              : lesson.objective.type === 'save-piece'
              ? '脱险'
              : '漂亮',
        });
        playWoodClackSound(toRow, toCol, {
          isCapture: !!captured,
          isCheck: chk,
          enabled: prefs.soundEnabled,
        });
        playCheckmateFanfareSound(prefs.soundEnabled);
        speakXiangqiMove(notation, {
          isCapture: !!captured,
          isCheck: chk,
          isMate,
          enabled: prefs.voiceEnabled,
        });
        triggerHapticFeedback('mate', prefs.hapticsEnabled);
        setCoachMessage({ type: 'success', text: lesson.successNote });
        onCompleteLesson(lesson.id, nextAttempts);
      } else {
        playInvalidTapSound(prefs.soundEnabled);
        triggerHapticFeedback('invalid', prefs.hapticsEnabled);
        setCoachMessage({
          type: 'error',
          text:
            customFailureMsg ??
            (lesson.objective.type === 'capture-target'
              ? `这步虽然合法，但没吃掉目标「${lesson.objective.targetName}」，再瞄准一次！`
              : '这步还没把黑将逼进绝路，再试试能否一击绝杀！'),
        });
      }
    },
    [board, completedNow, attempts, lesson, prefs.soundEnabled, prefs.voiceEnabled, prefs.hapticsEnabled, onCompleteLesson]
  );

  const handleSquareClick = useCallback(
    (row: number, col: number) => {
      if (completedNow) return;
      const clicked = board[row][col];

      if (selectedSq) {
        if (selectedSq.row === row && selectedSq.col === col) {
          setSelectedSq(null);
          return;
        }
        if (clicked && clicked.camp === 'red') {
          setSelectedSq({ row, col });
          setBlockedFeedback(null);
          return;
        }
        attemptMove(selectedSq.row, selectedSq.col, row, col);
        return;
      }

      if (clicked && clicked.camp === 'red') {
        setSelectedSq({ row, col });
        setBlockedFeedback(null);
      } else if (clicked && clicked.camp === 'black') {
        setCoachMessage({ type: 'guide', text: '这是对方的黑色棋子，请先点选你的红色棋子！' });
      }
    },
    [board, completedNow, selectedSq, attemptMove]
  );

  const canDragPiece = useCallback(
    (piece: Piece) => !completedNow && piece.camp === 'red',
    [completedNow]
  );

  const getLegalTargetsForDrag = useCallback(
    (row: number, col: number) => getLegalMovesForSquare(board, row, col),
    [board]
  );

  const arrows: BoardArrow[] = useMemo(() => {
    if (!showHintArrow || completedNow) return [];
    const iccs = coordsToIccs(
      lesson.suggestedFrom.row,
      lesson.suggestedFrom.col,
      lesson.suggestedTo.row,
      lesson.suggestedTo.col
    );
    return [{ iccs, color: 'var(--xq-accent-gold)', label: '试试这步' }];
  }, [showHintArrow, completedNow, lesson]);

  const sealStamp: SealStampInfo | null = useMemo(() => {
    if (!completedNow || sealDismissed) return null;
    return {
      text: '通关',
      tone: 'red',
      variant: lesson.objective.type === 'checkmate' ? 'mate' : 'standard',
      subtitle: lesson.title,
    };
  }, [completedNow, sealDismissed, lesson]);

  const completedTotal = Object.keys(progress.onboardingCompleted).length;
  const isLastLesson = lessonIndex === ONBOARDING_LESSONS.length - 1;
  const allCompleted = completedTotal >= ONBOARDING_LESSONS.length;
  const inCheckCamp: Camp | null = isCampInCheck(board, 'red')
    ? 'red'
    : isCampInCheck(board, 'black')
    ? 'black'
    : null;

  return (
    <div className="flex flex-col lg:grid lg:grid-cols-12 gap-4 items-start">
      <div className="w-full lg:col-span-7 flex flex-col gap-2.5 sm:gap-3">
        <BoardStageHeader
          backLabel="返回特训中心"
          onBack={onExitToLibrary}
          title={`第 ${lesson.stepNumber}/${ONBOARDING_LESSONS.length} 关 · ${lesson.title}`}
          subtitle={`破冰进度 ${completedTotal}/${ONBOARDING_LESSONS.length}`}
        />

        {/* 12 关 6×2 紧凑点选网格（兼顾 360px 窄屏触控热区） */}
        <div className="grid grid-cols-6 gap-1.5 xq-board-stage">
          {ONBOARDING_LESSONS.map((item, idx) => {
            const done = !!progress.onboardingCompleted[item.id];
            const active = idx === lessonIndex;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setLessonIndex(idx)}
                title={item.title}
                aria-label={`${item.title}${done ? '（已通关）' : ''}`}
                className={`relative min-h-[42px] rounded-xl text-xs font-serif-sc font-bold border flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                  active
                    ? 'xq-btn-primary'
                    : done
                    ? 'xq-surface xq-text-primary'
                    : 'xq-elevated xq-text-muted'
                }`}
                style={
                  !active && done
                    ? { borderColor: 'var(--xq-accent-jade)', color: 'var(--xq-accent-jade)' }
                    : !active
                    ? { borderColor: 'var(--xq-border-subtle)' }
                    : undefined
                }
              >
                <span className="font-mono-tabular text-[10px] opacity-75">{item.stepNumber}</span>
                <span>{item.pieceBadge}</span>
                {done && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: active ? 'var(--xq-text-on-accent)' : 'var(--xq-accent-jade)' }}
                  />
                )}
              </button>
            );
          })}
        </div>

        <XiangqiBoard
          board={board}
          flipped={false}
          themeId={prefs.boardThemeId}
          fontScheme={prefs.fontScheme}
          effectsLevel="full"
          soundEnabled={prefs.soundEnabled}
          craftStyle={prefs.pieceCraft}
          boardMaterial={prefs.boardMaterial}
          showCoordinates={prefs.showCoordinates}
          selectedSquare={selectedSq}
          legalTargets={legalTargets}
          lastMove={lastMove}
          arrows={arrows}
          moveEffect={moveEffect}
          inkEffectsEnabled={prefs.inkEffectsEnabled !== false}
          inCheckCamp={inCheckCamp}
          radarThreatSquares={tacticalOverlay?.threatenedSquares}
          radarUnsafeTargets={tacticalOverlay?.unsafeDropTargets}
          radarCaptureTargets={tacticalOverlay?.captureTargets}
          sealStamp={sealStamp}
          onDismissSeal={() => setSealDismissed(true)}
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
          canDragPiece={canDragPiece}
          getLegalTargetsForDrag={getLegalTargetsForDrag}
          onDropMove={attemptMove}
          onIllegalDrop={attemptMove}
          onSquareClick={handleSquareClick}
        />
      </div>

      <aside className="w-full lg:col-span-5 flex flex-col gap-3">
        <div className="rounded-2xl border p-4 sm:p-5 xq-surface flex flex-col gap-3.5" style={{ borderColor: 'var(--xq-border-subtle)' }}>
          <div>
            <div className="text-xs xq-text-muted font-mono-tabular">
              第 {lesson.stepNumber} / {ONBOARDING_LESSONS.length} 关 · {lesson.durationHint}
            </div>
            <h1 className="text-lg font-bold font-serif-sc xq-text-primary leading-snug mt-0.5">{lesson.title}</h1>
          </div>

          <div className="p-3 rounded-xl xq-elevated">
            <div className="text-[11px] font-semibold" style={{ color: 'var(--xq-accent-gold)' }}>
              走法口诀
            </div>
            <div className="text-sm font-serif-sc font-bold xq-text-primary mt-0.5">{lesson.mantra}</div>
          </div>

          <div className="text-xs xq-text-primary leading-relaxed font-medium">
            本关任务：{lesson.goalText}
          </div>

          <div
            className="p-3.5 rounded-xl text-xs leading-relaxed"
            style={{
              backgroundColor:
                coachMessage.type === 'error'
                  ? 'var(--xq-radar-warn-bg)'
                  : 'var(--xq-bg-elevated)',
              color: 'var(--xq-text-primary)',
            }}
          >
            <div className="font-semibold mb-1 flex items-center gap-1.5">
              {coachMessage.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-jade)' }} />
              ) : coachMessage.type === 'error' ? (
                <HelpCircle className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-eval-red)' }} />
              ) : (
                <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
              )}
              <span
                style={{
                  color:
                    coachMessage.type === 'success'
                      ? 'var(--xq-accent-jade)'
                      : coachMessage.type === 'error'
                      ? 'var(--xq-eval-red)'
                      : 'var(--xq-text-primary)',
                }}
              >
                {coachMessage.type === 'success'
                  ? '通关点评'
                  : coachMessage.type === 'error'
                  ? '规则小贴士'
                  : '教练提示'}
              </span>
            </div>
            <div>{coachMessage.text}</div>
          </div>

          {!completedNow ? (
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setShowHintArrow(true)}
                className="flex-1 min-h-[44px] px-3 rounded-xl text-xs font-medium xq-btn-secondary flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <HelpCircle className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                <span>指一下怎么走</span>
              </button>
              <button
                type="button"
                onClick={() => loadLesson(lesson)}
                className="min-h-[44px] px-3.5 rounded-xl text-xs font-medium xq-btn-secondary flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4 shrink-0" />
                <span>重置</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2 pt-0.5">
              {!isLastLesson ? (
                <button
                  type="button"
                  onClick={() => setLessonIndex(lessonIndex + 1)}
                  className="w-full min-h-[44px] px-4 rounded-xl text-xs font-semibold xq-btn-primary flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <span className="truncate">进入下一关：{ONBOARDING_LESSONS[lessonIndex + 1].title}</span>
                  <ChevronRight className="w-4 h-4 shrink-0" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => (onStartGraduationMatch ? onStartGraduationMatch() : onGoToPlay())}
                  className="w-full min-h-[44px] px-4 rounded-xl text-xs font-semibold xq-btn-accent flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <span>
                    {allCompleted ? '开启毕业护航首战（让双马+防白送）' : '开启护航实战首战'}
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              )}
            </div>
          )}

          <div
            className="pt-3 border-t flex items-center justify-between gap-2"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            <button
              type="button"
              disabled={lessonIndex === 0}
              onClick={() => setLessonIndex((i) => Math.max(0, i - 1))}
              className="min-h-[44px] px-3 rounded-xl text-xs font-medium xq-btn-secondary flex items-center gap-1 whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>上一关</span>
            </button>
            <button
              type="button"
              disabled={isLastLesson}
              onClick={() => setLessonIndex((i) => Math.min(ONBOARDING_LESSONS.length - 1, i + 1))}
              className="min-h-[44px] px-3 rounded-xl text-xs font-medium xq-btn-secondary flex items-center gap-1 whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
            >
              <span>下一关</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
};
