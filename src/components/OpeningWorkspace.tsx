import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Lightbulb,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import { ONBOARDING_LESSONS } from '../data/onboardingLessons';
import { OPENING_REPERTOIRES } from '../data/openings';
import { Camp, OpeningRepertoire, Piece, UserPreferences, UserProgress } from '../types/xiangqi';
import { playInvalidTapSound, playWoodClackSound, triggerHapticFeedback } from '../utils/soundEffects';
import {
  applyMoveOnBoard,
  BoardMatrix,
  coordsToIccs,
  getLegalMovesForSquare,
  iccsToCoords,
  isCampInCheck,
  parseFen,
  STANDARD_FEN,
} from '../utils/xiangqiRules';
import { OnboardingStage } from './OnboardingStage';
import { BoardArrow, XiangqiBoard } from './XiangqiBoard';

interface OpeningWorkspaceProps {
  prefs: UserPreferences;
  progress: UserProgress;
  autoOpenOnboardingToken?: number;
  onCompleteOnboarding: (lessonId: string, attempts: number) => void;
  onCompleteDrill: (openingId: string, accuracy: number) => void;
  onSendToPlay: (payload: {
    baseFen: string;
    movesIccs: string[];
    redName: string;
    blackName: string;
    opponentMode?: 'ai' | 'local-pvp';
    enableAnalysis?: boolean;
  }) => void;
  onGoToPlay?: () => void;
}

type CategoryFilter = 'all' | '中炮体系' | '顺逆列炮' | '柔缓布局';
type StudyMode = 'demo' | 'drill';

export const OpeningWorkspace: React.FC<OpeningWorkspaceProps> = ({
  prefs,
  progress,
  autoOpenOnboardingToken = 0,
  onCompleteOnboarding,
  onCompleteDrill,
  onSendToPlay,
  onGoToPlay,
}) => {
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [selectedOpening, setSelectedOpening] = useState<OpeningRepertoire | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [studyMode, setStudyMode] = useState<StudyMode>('demo');
  const [drillSide, setDrillSide] = useState<Camp>('red');

  useEffect(() => {
    if (autoOpenOnboardingToken > 0) {
      setSelectedOpening(null);
      setOnboardingOpen(true);
    }
  }, [autoOpenOnboardingToken]);

  // Demo mode state
  const [demoStep, setDemoStep] = useState(0);
  const [autoPlaying, setAutoPlaying] = useState(false);

  // Drill mode state
  const [drillStep, setDrillStep] = useState(0);
  const [drillSelectedSq, setDrillSelectedSq] = useState<{ row: number; col: number } | null>(null);
  const [mistakes, setMistakes] = useState(0);
  const [playerAttempts, setPlayerAttempts] = useState(0);
  const [showHintArrow, setShowHintArrow] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err' | 'done'; text: string } | null>(null);
  const [dustBurst, setDustBurst] = useState<{ id: number; row: number; col: number; isCapture: boolean } | null>(null);

  const filteredOpenings = useMemo(() => {
    if (categoryFilter === 'all') return OPENING_REPERTOIRES;
    return OPENING_REPERTOIRES.filter((o) => o.category === categoryFilter);
  }, [categoryFilter]);

  const completedCount = Object.keys(progress.openingDrills).length;

  const openRepertoire = useCallback((op: OpeningRepertoire, mode: StudyMode = 'demo') => {
    setSelectedOpening(op);
    setStudyMode(mode);
    setDemoStep(0);
    setAutoPlaying(false);
    setDrillStep(0);
    setDrillSelectedSq(null);
    setMistakes(0);
    setPlayerAttempts(0);
    setShowHintArrow(false);
    setFeedback(null);
  }, []);

  // Reconstruct board for current step
  const activeStep = studyMode === 'demo' ? demoStep : drillStep;

  const { board, turn, lastMove } = useMemo(() => {
    const initial = parseFen(STANDARD_FEN);
    let curBoard: BoardMatrix = initial.board;
    let curTurn: Camp = initial.turn;
    let last: { fromRow: number; fromCol: number; toRow: number; toCol: number } | null = null;

    if (selectedOpening) {
      const limit = Math.min(activeStep, selectedOpening.moves.length);
      for (let i = 0; i < limit; i++) {
        const coords = iccsToCoords(selectedOpening.moves[i].iccs);
        if (!coords) break;
        curBoard = applyMoveOnBoard(curBoard, coords.fromRow, coords.fromCol, coords.toRow, coords.toCol).nextBoard;
        curTurn = curTurn === 'red' ? 'black' : 'red';
        last = coords;
      }
    }
    return { board: curBoard, turn: curTurn, lastMove: last };
  }, [selectedOpening, activeStep]);

  // Auto-play demo timer
  useEffect(() => {
    if (!selectedOpening || studyMode !== 'demo' || !autoPlaying) return;
    if (demoStep >= selectedOpening.moves.length) {
      setAutoPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      const nextMove = selectedOpening.moves[demoStep];
      const coords = nextMove ? iccsToCoords(nextMove.iccs) : null;
      if (coords) {
        const targetOccupied = !!board[coords.toRow][coords.toCol];
        const { nextBoard } = applyMoveOnBoard(board, coords.fromRow, coords.fromCol, coords.toRow, coords.toCol);
        const nextTurn: Camp = turn === 'red' ? 'black' : 'red';
        playWoodClackSound(coords.toRow, coords.toCol, {
          isCapture: targetOccupied,
          isCheck: isCampInCheck(nextBoard, nextTurn),
          enabled: prefs.soundEnabled,
        });
        setDustBurst({ id: Date.now(), row: coords.toRow, col: coords.toCol, isCapture: targetOccupied });
      }
      setDemoStep((s) => s + 1);
    }, 1150);
    return () => window.clearTimeout(timer);
  }, [selectedOpening, studyMode, autoPlaying, demoStep, board, turn, prefs.soundEnabled]);

  // Drill mode: auto-play opponent move when it's not drillSide's turn
  useEffect(() => {
    if (!selectedOpening || studyMode !== 'drill') return;
    if (drillStep >= selectedOpening.moves.length) return;
    if (turn === drillSide) return;

    const timer = window.setTimeout(() => {
      const bookNode = selectedOpening.moves[drillStep];
      const coords = bookNode ? iccsToCoords(bookNode.iccs) : null;
      if (coords) {
        const targetOccupied = !!board[coords.toRow][coords.toCol];
        const { nextBoard } = applyMoveOnBoard(board, coords.fromRow, coords.fromCol, coords.toRow, coords.toCol);
        const nextTurn: Camp = turn === 'red' ? 'black' : 'red';
        playWoodClackSound(coords.toRow, coords.toCol, {
          isCapture: targetOccupied,
          isCheck: isCampInCheck(nextBoard, nextTurn),
          enabled: prefs.soundEnabled,
        });
        setDustBurst({ id: Date.now(), row: coords.toRow, col: coords.toCol, isCapture: targetOccupied });
      }
      const nextStep = drillStep + 1;
      setDrillStep(nextStep);
      setShowHintArrow(false);

      if (nextStep >= selectedOpening.moves.length) {
        const acc = playerAttempts === 0 ? 100 : Math.max(0, Math.round(((playerAttempts - mistakes) / playerAttempts) * 100));
        setFeedback({ type: 'done', text: `定式背诵通关！本轮准确率 ${acc}%` });
        onCompleteDrill(selectedOpening.id, acc);
      }
    }, 420);

    return () => window.clearTimeout(timer);
  }, [
    selectedOpening,
    studyMode,
    drillStep,
    turn,
    drillSide,
    board,
    prefs.soundEnabled,
    playerAttempts,
    mistakes,
    onCompleteDrill,
  ]);

  const resetDrill = useCallback((side: Camp = drillSide) => {
    setDrillSide(side);
    setDrillStep(0);
    setDrillSelectedSq(null);
    setMistakes(0);
    setPlayerAttempts(0);
    setShowHintArrow(false);
    setFeedback(null);
  }, [drillSide]);

  const stepDemo = useCallback(
    (next: number) => {
      if (!selectedOpening) return;
      const clamped = Math.max(0, Math.min(selectedOpening.moves.length, next));
      if (clamped > demoStep) {
        const node = selectedOpening.moves[clamped - 1];
        const coords = node ? iccsToCoords(node.iccs) : null;
        if (coords) {
          playWoodClackSound(coords.toRow, coords.toCol, {
            isCapture: false,
            isCheck: false,
            enabled: prefs.soundEnabled,
          });
        }
      }
      setAutoPlaying(false);
      setDemoStep(clamped);
    },
    [selectedOpening, demoStep, prefs.soundEnabled]
  );

  const legalTargets = useMemo(() => {
    if (studyMode !== 'drill' || !drillSelectedSq || !selectedOpening) return [];
    if (drillStep >= selectedOpening.moves.length || turn !== drillSide) return [];
    const p = board[drillSelectedSq.row][drillSelectedSq.col];
    if (!p || p.camp !== drillSide) return [];
    return getLegalMovesForSquare(board, drillSelectedSq.row, drillSelectedSq.col);
  }, [studyMode, drillSelectedSq, selectedOpening, drillStep, turn, drillSide, board]);

  const canDragPiece = useCallback(
    (piece: Piece) => {
      if (!selectedOpening || studyMode !== 'drill') return false;
      if (drillStep >= selectedOpening.moves.length || turn !== drillSide) return false;
      return piece.camp === drillSide;
    },
    [selectedOpening, studyMode, drillStep, turn, drillSide]
  );

  const getLegalTargetsForDrag = useCallback(
    (row: number, col: number) => getLegalMovesForSquare(board, row, col),
    [board]
  );

  const attemptDrillMove = useCallback(
    (fromRow: number, fromCol: number, toRow: number, toCol: number) => {
      if (!selectedOpening || studyMode !== 'drill') return;
      if (drillStep >= selectedOpening.moves.length || turn !== drillSide) return;

      const playedIccs = coordsToIccs(fromRow, fromCol, toRow, toCol);
      const expectedNode = selectedOpening.moves[drillStep];
      setPlayerAttempts((a) => a + 1);

      if (playedIccs === expectedNode.iccs) {
        const targetOccupied = !!board[toRow][toCol];
        const { nextBoard } = applyMoveOnBoard(board, fromRow, fromCol, toRow, toCol);
        const nextTurn: Camp = turn === 'red' ? 'black' : 'red';
        const chk = isCampInCheck(nextBoard, nextTurn);
        playWoodClackSound(toRow, toCol, {
          isCapture: targetOccupied,
          isCheck: chk,
          enabled: prefs.soundEnabled,
        });
        triggerHapticFeedback(chk ? 'check' : targetOccupied ? 'capture' : 'move', prefs.hapticsEnabled);
        setDustBurst({ id: Date.now(), row: toRow, col: toCol, isCapture: targetOccupied });
        setDrillSelectedSq(null);
        setShowHintArrow(false);

        const nextStep = drillStep + 1;
        setDrillStep(nextStep);
        if (nextStep >= selectedOpening.moves.length) {
          const totalAttempts = playerAttempts + 1;
          const acc = Math.max(0, Math.round(((totalAttempts - mistakes) / totalAttempts) * 100));
          setFeedback({ type: 'done', text: `定式背诵通关！本轮准确率 ${acc}%` });
          onCompleteDrill(selectedOpening.id, acc);
        } else {
          setFeedback({ type: 'ok', text: `着法正确：${expectedNode.notation}` });
        }
      } else {
        playInvalidTapSound(prefs.soundEnabled);
        triggerHapticFeedback('invalid', prefs.hapticsEnabled);
        setMistakes((m) => m + 1);
        setDrillSelectedSq(null);
        setFeedback({
          type: 'err',
          text: `偏离定式！请再试一着，或点击下方「提示正着」`,
        });
      }
    },
    [
      selectedOpening,
      studyMode,
      drillStep,
      turn,
      drillSide,
      board,
      prefs.soundEnabled,
      prefs.hapticsEnabled,
      playerAttempts,
      mistakes,
      onCompleteDrill,
    ]
  );

  const handleSquareClick = useCallback(
    (row: number, col: number) => {
      if (!selectedOpening || studyMode !== 'drill') return;
      if (drillStep >= selectedOpening.moves.length || turn !== drillSide) return;

      const clicked = board[row][col];
      if (drillSelectedSq) {
        if (drillSelectedSq.row === row && drillSelectedSq.col === col) {
          setDrillSelectedSq(null);
          return;
        }
        const isLegal = legalTargets.some((t) => t.toRow === row && t.toCol === col);
        if (isLegal) {
          attemptDrillMove(drillSelectedSq.row, drillSelectedSq.col, row, col);
          return;
        }
      }

      if (clicked && clicked.camp === drillSide) {
        setDrillSelectedSq({ row, col });
      } else {
        setDrillSelectedSq(null);
      }
    },
    [selectedOpening, studyMode, drillStep, turn, drillSide, board, drillSelectedSq, legalTargets, attemptDrillMove]
  );

  const arrows: BoardArrow[] = useMemo(() => {
    if (!selectedOpening) return [];
    if (studyMode === 'demo' && demoStep < selectedOpening.moves.length) {
      return [{ iccs: selectedOpening.moves[demoStep].iccs, color: 'var(--xq-accent-jade)', dashed: true }];
    }
    if (studyMode === 'drill' && showHintArrow && drillStep < selectedOpening.moves.length && turn === drillSide) {
      return [{ iccs: selectedOpening.moves[drillStep].iccs, color: 'var(--xq-accent-gold)' }];
    }
    return [];
  }, [selectedOpening, studyMode, demoStep, showHintArrow, drillStep, turn, drillSide]);

  const currentComment = useMemo(() => {
    if (!selectedOpening) return '';
    if (activeStep === 0) return selectedOpening.summary;
    const node = selectedOpening.moves[activeStep - 1];
    return node ? `${node.notation}：${node.comment}` : selectedOpening.summary;
  }, [selectedOpening, activeStep]);

  const inCheckCamp: Camp | null = isCampInCheck(board, turn) ? turn : null;

  const onboardingDoneCount = Object.keys(progress.onboardingCompleted || {}).length;

  if (onboardingOpen) {
    return (
      <OnboardingStage
        prefs={prefs}
        progress={progress}
        onCompleteLesson={onCompleteOnboarding}
        onExitToLibrary={() => setOnboardingOpen(false)}
        onGoToPlay={() => {
          setOnboardingOpen(false);
          if (onGoToPlay) {
            onGoToPlay();
          } else {
            onSendToPlay({
              baseFen: STANDARD_FEN,
              movesIccs: [],
              redName: '我方（红）',
              blackName: '象棋X 陪练',
              opponentMode: 'ai',
              enableAnalysis: true,
            });
          }
        }}
      />
    );
  }

  // 目录视图
  if (!selectedOpening) {
    const categories: { id: CategoryFilter; label: string }[] = [
      { id: 'all', label: '全部定式' },
      { id: '中炮体系', label: '中炮体系' },
      { id: '顺逆列炮', label: '顺逆列炮' },
      { id: '柔缓布局', label: '柔缓布局' },
    ];

    return (
      <div className="flex flex-col gap-4">
        {/* 零基础「棋道破冰」互动入口卡 */}
        <section
          className="rounded-2xl border p-4 sm:p-5 xq-elevated flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          style={{ borderColor: 'var(--xq-accent-gold)' }}
        >
          <div className="min-w-0">
            <div className="text-xs xq-text-muted">
              零基础破冰 · 3 分钟上手 · 已通关 {onboardingDoneCount}/{ONBOARDING_LESSONS.length} 关
            </div>
            <h2 className="text-base sm:text-lg font-bold font-serif-sc xq-text-primary mt-0.5">
              棋道破冰：从零看懂走法与三大绝杀
            </h2>
            <p className="text-xs xq-text-secondary mt-1 leading-relaxed">
              无需背规则，在简化棋盘上通过“蹩马腿 / 隔山打牛 / 重炮绝杀”9 个互动微关卡秒速入门。
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOnboardingOpen(true)}
            className="min-h-[44px] px-4 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <GraduationCap className="w-4 h-4" />
            <span>{onboardingDoneCount > 0 && onboardingDoneCount < ONBOARDING_LESSONS.length ? '继续破冰闯关' : onboardingDoneCount >= ONBOARDING_LESSONS.length ? '重温破冰微课' : '开始零基础破冰'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </section>

        <section
          className="rounded-2xl border p-4 sm:p-5 xq-surface flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          <div>
            <h1 className="text-lg sm:text-xl font-bold font-serif-sc xq-text-primary">开局定式谱库</h1>
            <p className="text-xs xq-text-secondary mt-1">
              覆盖中炮、顺逆列炮、仙人指路与飞相局等主流变例 · 支持逐步演示与盲走背谱
            </p>
          </div>
          <div className="flex items-center gap-4 shrink-0">
            <div className="text-right">
              <div className="text-[11px] xq-text-muted">已掌握定式</div>
              <div className="text-lg font-bold tabular-nums font-mono-tech xq-text-primary">
                {completedCount} / {OPENING_REPERTOIRES.length}
              </div>
            </div>
            <div className="w-11 h-11 rounded-xl xq-elevated flex items-center justify-center border" style={{ borderColor: 'var(--xq-border-subtle)' }}>
              <BookOpen className="w-5 h-5" style={{ color: 'var(--xq-accent-gold)' }} />
            </div>
          </div>
        </section>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategoryFilter(c.id)}
              className={`min-h-[40px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border ${
                categoryFilter === c.id ? 'xq-btn-primary' : 'xq-btn-secondary'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredOpenings.map((op) => {
            const record = progress.openingDrills[op.id];
            return (
              <div
                key={op.id}
                className="rounded-2xl border p-4 xq-surface flex flex-col justify-between gap-3 transition-colors hover:border-[var(--xq-border-strong)]"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-sm font-bold font-serif-sc xq-text-primary leading-snug">{op.name}</h2>
                    {record && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--xq-accent-jade)' }} />}
                  </div>
                  <div className="text-[11px] xq-text-muted mt-1">
                    {op.category} · {op.difficulty} · {op.moves.length} 步主线
                    {record ? ` · 最佳 ${record.bestAccuracy}%` : ''}
                  </div>
                  <p className="text-xs xq-text-secondary mt-2 line-clamp-2 leading-relaxed">{op.summary}</p>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openRepertoire(op, 'demo')}
                    className="flex-1 min-h-[40px] px-3 rounded-xl text-xs font-medium xq-btn-secondary flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>演示研习</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openRepertoire(op, 'drill')}
                    className="flex-1 min-h-[40px] px-3 rounded-xl text-xs font-medium xq-btn-primary flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <GraduationCap className="w-3.5 h-3.5" />
                    <span>背谱闯关</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // 定式研习 / 背谱闯关视图
  const drillFinished = drillStep >= selectedOpening.moves.length;

  return (
    <div className="flex flex-col lg:grid lg:grid-cols-12 gap-4 items-start">
      <div className="w-full lg:col-span-7 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setAutoPlaying(false);
              setSelectedOpening(null);
            }}
            className="min-h-[40px] px-3 rounded-xl text-xs font-medium xq-btn-secondary flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>返回定式库</span>
          </button>

          <div className="inline-flex rounded-xl p-0.5 border xq-surface" style={{ borderColor: 'var(--xq-border-subtle)' }}>
            <button
              type="button"
              onClick={() => {
                setAutoPlaying(false);
                setStudyMode('demo');
              }}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                studyMode === 'demo' ? 'xq-btn-primary' : 'xq-text-secondary'
              }`}
            >
              演示研习
            </button>
            <button
              type="button"
              onClick={() => {
                setAutoPlaying(false);
                setStudyMode('drill');
                resetDrill(drillSide);
              }}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                studyMode === 'drill' ? 'xq-btn-primary' : 'xq-text-secondary'
              }`}
            >
              背谱闯关
            </button>
          </div>
        </div>

        <XiangqiBoard
          board={board}
          flipped={studyMode === 'drill' && drillSide === 'black'}
          craftStyle={prefs.pieceCraft}
          boardMaterial={prefs.boardMaterial}
          showCoordinates={prefs.showCoordinates}
          selectedSquare={drillSelectedSq}
          legalTargets={legalTargets}
          lastMove={lastMove}
          arrows={arrows}
          dustBurst={dustBurst}
          inCheckCamp={inCheckCamp}
          canDragPiece={canDragPiece}
          getLegalTargetsForDrag={getLegalTargetsForDrag}
          onDropMove={attemptDrillMove}
          onSquareClick={handleSquareClick}
        />
      </div>

      <aside className="w-full lg:col-span-5 flex flex-col gap-3">
        <div className="rounded-2xl border p-4 xq-surface" style={{ borderColor: 'var(--xq-border-subtle)' }}>
          <h2 className="text-base font-bold font-serif-sc xq-text-primary">{selectedOpening.name}</h2>
          <div className="text-xs xq-text-muted mt-0.5">
            {selectedOpening.category} · {selectedOpening.difficulty} · 进度 {activeStep}/{selectedOpening.moves.length}
          </div>

          <div
            className="mt-3 p-3 rounded-xl border text-xs leading-relaxed xq-elevated xq-text-primary"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            {currentComment}
          </div>

          {studyMode === 'demo' ? (
            <div className="mt-3 flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => stepDemo(0)}
                  disabled={demoStep === 0}
                  className="min-h-[42px] px-3 rounded-xl text-xs font-medium xq-btn-secondary disabled:opacity-40 cursor-pointer"
                >
                  首着
                </button>
                <button
                  type="button"
                  onClick={() => stepDemo(demoStep - 1)}
                  disabled={demoStep === 0}
                  aria-label="上一步"
                  className="min-w-[44px] min-h-[42px] rounded-xl xq-btn-secondary flex items-center justify-center disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (demoStep >= selectedOpening.moves.length) setDemoStep(0);
                    setAutoPlaying((v) => !v);
                  }}
                  className="flex-1 min-h-[42px] px-3 rounded-xl text-xs font-semibold xq-btn-primary flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {autoPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  <span>{autoPlaying ? '暂停演播' : demoStep >= selectedOpening.moves.length ? '重头播放' : '自动演播'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => stepDemo(demoStep + 1)}
                  disabled={demoStep >= selectedOpening.moves.length}
                  aria-label="下一步"
                  className="min-w-[44px] min-h-[42px] rounded-xl xq-btn-secondary flex items-center justify-center disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-1">
                {selectedOpening.moves.map((m, idx) => {
                  const isCur = demoStep === idx + 1;
                  const isRed = idx % 2 === 0;
                  return (
                    <button
                      key={`${m.iccs}-${idx}`}
                      type="button"
                      onClick={() => stepDemo(idx + 1)}
                      className={`px-2.5 py-2 rounded-lg text-left text-xs flex items-center gap-1.5 cursor-pointer border ${
                        isCur ? 'xq-btn-primary' : 'xq-elevated xq-text-primary'
                      }`}
                      style={!isCur ? { borderColor: 'var(--xq-border-subtle)' } : undefined}
                    >
                      <span className="font-mono-tech text-[11px] opacity-70 tabular-nums">
                        {Math.floor(idx / 2) + 1}.{isRed ? '红' : '黑'}
                      </span>
                      <span className="font-semibold">{m.notation}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="mt-3 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs xq-text-secondary">执棋方位</span>
                <div className="inline-flex rounded-xl p-0.5 border xq-elevated" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                  <button
                    type="button"
                    onClick={() => resetDrill('red')}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-medium cursor-pointer ${
                      drillSide === 'red' ? 'xq-btn-primary' : 'xq-text-secondary'
                    }`}
                  >
                    执红先手
                  </button>
                  <button
                    type="button"
                    onClick={() => resetDrill('black')}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-medium cursor-pointer ${
                      drillSide === 'black' ? 'xq-btn-primary' : 'xq-text-secondary'
                    }`}
                  >
                    执黑后手
                  </button>
                </div>
              </div>

              {feedback && (
                <div
                  className="p-3 rounded-xl border text-xs font-medium"
                  style={{
                    borderColor:
                      feedback.type === 'err'
                        ? 'var(--xq-eval-red)'
                        : feedback.type === 'done'
                        ? 'var(--xq-accent-jade)'
                        : 'var(--xq-border-strong)',
                    backgroundColor: 'var(--xq-bg-elevated)',
                    color: 'var(--xq-text-primary)',
                  }}
                >
                  {feedback.text}
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowHintArrow(true)}
                  disabled={drillFinished || turn !== drillSide}
                  className="flex-1 min-h-[42px] px-3 rounded-xl text-xs font-medium xq-btn-secondary flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-40 cursor-pointer"
                >
                  <Lightbulb className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
                  <span>提示正着</span>
                </button>
                <button
                  type="button"
                  onClick={() => resetDrill(drillSide)}
                  className="flex-1 min-h-[42px] px-3 rounded-xl text-xs font-medium xq-btn-secondary flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>重练本谱</span>
                </button>
              </div>
            </div>
          )}

          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                onSendToPlay({
                  baseFen: STANDARD_FEN,
                  movesIccs: selectedOpening.moves.slice(0, activeStep > 0 ? activeStep : selectedOpening.moves.length).map((m) => m.iccs),
                  redName: `${selectedOpening.name}·红`,
                  blackName: `${selectedOpening.name}·黑`,
                  opponentMode: 'local-pvp',
                  enableAnalysis: true,
                })
              }
              className="min-h-[44px] px-3 rounded-xl text-xs font-semibold xq-btn-accent flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <span>携带定式分析</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                onSendToPlay({
                  baseFen: STANDARD_FEN,
                  movesIccs: selectedOpening.moves.slice(0, activeStep > 0 ? activeStep : selectedOpening.moves.length).map((m) => m.iccs),
                  redName: '我方（红）',
                  blackName: '象棋X 引擎',
                  opponentMode: 'ai',
                  enableAnalysis: false,
                })
              }
              className="min-h-[44px] px-3 rounded-xl text-xs font-semibold xq-btn-primary flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <span>接续此局战 AI</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {(() => {
            const idx = OPENING_REPERTOIRES.findIndex((o) => o.id === selectedOpening.id);
            const nextOp = idx >= 0 && idx + 1 < OPENING_REPERTOIRES.length ? OPENING_REPERTOIRES[idx + 1] : null;
            if (!nextOp) return null;
            return (
              <button
                type="button"
                onClick={() => openRepertoire(nextOp, studyMode)}
                className="mt-2 w-full min-h-[40px] px-3 rounded-xl text-xs font-medium xq-btn-secondary flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>下一课：{nextOp.name}</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            );
          })()}
        </div>
      </aside>
    </div>
  );
};
