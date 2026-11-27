import React, { useCallback, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, ShieldCheck, XCircle } from 'lucide-react';
import {
  calibrateQuickAssessmentResult,
  QUICK_ASSESSMENT_QUESTIONS,
  QuickAssessmentOutcome,
} from '../data/assessmentPack';
import { getRankForElo } from '../data/rankSystem';
import { MistakePuzzleItem, UserPreferences } from '../types/xiangqi';
import {
  applyMoveOnBoard,
  coordsToIccs,
  formatChineseMove,
  getAllLegalMoves,
  iccsToCoords,
  isCampInCheck,
  parseFen,
} from '../utils/xiangqiRules';
import { playInvalidTapSound, playWoodClackSound } from '../utils/soundEffects';
import { BoardArrow, XiangqiBoard } from './XiangqiBoard';

interface QuickAssessmentRunnerProps {
  prefs: UserPreferences;
  currentElo?: number;
  hasRankedGames?: boolean;
  hasCompletedQuickTest?: boolean;
  onExit: () => void;
  onApplyResult: (outcome: QuickAssessmentOutcome, missedMistakes: MistakePuzzleItem[]) => void;
  onStartRatedExam: () => void;
}

interface AnswerRecord {
  questionId: string;
  correct: boolean;
  playedIccs: string;
  playedNotation: string;
}

export const QuickAssessmentRunner: React.FC<QuickAssessmentRunnerProps> = ({
  prefs,
  currentElo = 1000,
  hasRankedGames = false,
  hasCompletedQuickTest = false,
  onExit,
  onApplyResult,
  onStartRatedExam,
}) => {
  // 冻结进入快测前的定级快照，避免 onApplyResult 写回状态后回执页文案跳变
  const initialSnapshotRef = useRef({
    currentElo,
    hasRankedGames,
    hasCompletedQuickTest,
  });
  const isRetestMode =
    initialSnapshotRef.current.hasCompletedQuickTest ||
    initialSnapshotRef.current.hasRankedGames;

  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedSquare, setSelectedSquare] = useState<{ row: number; col: number } | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [answers, setAnswers] = useState<AnswerRecord[]>([]);
  const [currentFeedback, setCurrentFeedback] = useState<{
    correct: boolean;
    playedIccs: string;
    playedNotation: string;
    bestNotation: string;
  } | null>(null);
  const [outcome, setOutcome] = useState<QuickAssessmentOutcome | null>(null);

  const question = QUICK_ASSESSMENT_QUESTIONS[currentIdx];
  const baseParsed = useMemo(() => parseFen(question.fen), [question.fen]);

  const displayBoard = useMemo(() => {
    if (!currentFeedback) return baseParsed.board;
    const coords = iccsToCoords(currentFeedback.playedIccs);
    if (!coords) return baseParsed.board;
    return applyMoveOnBoard(
      baseParsed.board,
      coords.fromRow,
      coords.fromCol,
      coords.toRow,
      coords.toCol
    ).nextBoard;
  }, [baseParsed.board, currentFeedback]);

  const legalMoves = useMemo(() => {
    if (currentFeedback || outcome) return [];
    return getAllLegalMoves(baseParsed.board, question.camp);
  }, [baseParsed.board, currentFeedback, outcome, question.camp]);

  const selectedTargets = useMemo(() => {
    if (!selectedSquare) return [];
    return legalMoves
      .filter((m) => m.fromRow === selectedSquare.row && m.fromCol === selectedSquare.col)
      .map((m) => ({ toRow: m.toRow, toCol: m.toCol }));
  }, [legalMoves, selectedSquare]);

  const inCheckCamp = useMemo(() => {
    if (isCampInCheck(displayBoard, 'red')) return 'red';
    if (isCampInCheck(displayBoard, 'black')) return 'black';
    return null;
  }, [displayBoard]);

  const submitMove = useCallback(
    (fromRow: number, fromCol: number, toRow: number, toCol: number) => {
      if (currentFeedback || outcome) return;
      const legal = legalMoves.some(
        (m) => m.fromRow === fromRow && m.fromCol === fromCol && m.toRow === toRow && m.toCol === toCol
      );
      if (!legal) return;

      const playedIccs = coordsToIccs(fromRow, fromCol, toRow, toCol);
      const playedNotation = formatChineseMove(baseParsed.board, fromRow, fromCol, toRow, toCol);
      const bestCoords = iccsToCoords(question.bestMoveIccs);
      const bestNotation = bestCoords
        ? formatChineseMove(
            baseParsed.board,
            bestCoords.fromRow,
            bestCoords.fromCol,
            bestCoords.toRow,
            bestCoords.toCol
          )
        : question.bestMoveIccs;

      const accepted = new Set([question.bestMoveIccs, ...(question.acceptedIccs || [])]);
      const isCorrect = accepted.has(playedIccs);

      setSelectedSquare(null);
      setCurrentFeedback({
        correct: isCorrect,
        playedIccs,
        playedNotation,
        bestNotation,
      });
      setAnswers((prev) => [
        ...prev.filter((a) => a.questionId !== question.id),
        { questionId: question.id, correct: isCorrect, playedIccs, playedNotation },
      ]);

      if (prefs.soundEnabled) {
        if (isCorrect) {
          playWoodClackSound(toRow, toCol, { enabled: true });
        } else {
          playInvalidTapSound(true);
        }
      }
    },
    [baseParsed.board, currentFeedback, legalMoves, outcome, prefs.soundEnabled, question]
  );

  const handleSquareClick = useCallback(
    (row: number, col: number) => {
      if (currentFeedback || outcome) return;
      const piece = baseParsed.board[row][col];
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
          submitMove(matched.fromRow, matched.fromCol, matched.toRow, matched.toCol);
          return;
        }
      }
      if (piece && piece.camp === question.camp) {
        setSelectedSquare({ row, col });
      } else {
        setSelectedSquare(null);
      }
    },
    [baseParsed.board, currentFeedback, legalMoves, outcome, question.camp, selectedSquare, submitMove]
  );

  const handleAdvance = () => {
    if (currentIdx + 1 < QUICK_ASSESSMENT_QUESTIONS.length) {
      setCurrentIdx((i) => i + 1);
      setSelectedSquare(null);
      setShowHint(false);
      setCurrentFeedback(null);
      return;
    }

    const res = calibrateQuickAssessmentResult(answers);
    const now = Date.now();
    const missedMistakes: MistakePuzzleItem[] = [];
    for (const q of QUICK_ASSESSMENT_QUESTIONS) {
      const ans = answers.find((a) => a.questionId === q.id);
      if (ans && !ans.correct) {
        const parsed = parseFen(q.fen);
        const bc = iccsToCoords(q.bestMoveIccs);
        const bestNotation = bc
          ? formatChineseMove(parsed.board, bc.fromRow, bc.fromCol, bc.toRow, bc.toCol)
          : q.bestMoveIccs;
        missedMistakes.push({
          id: `qa-miss-${q.id}`,
          title: `快测错题 · ${q.title}`,
          createdAt: now,
          fen: q.fen,
          camp: q.camp,
          ply: q.phase === 'opening' ? 8 : q.phase === 'middlegame' ? 28 : 54,
          badMoveIccs: ans.playedIccs,
          badMoveNotation: ans.playedNotation,
          bestMoveIccs: q.bestMoveIccs,
          bestMoveNotation: bestNotation,
          lossCp: 260,
          coachComment: q.explanation,
          solved: false,
          reviewBox: 0,
          nextReviewAt: 0,
        });
      }
    }

    setOutcome(res);
    onApplyResult(res, missedMistakes);
  };

  const arrows = useMemo<BoardArrow[]>(() => {
    const list: BoardArrow[] = [];
    if (currentFeedback) {
      if (!currentFeedback.correct) {
        list.push({ iccs: currentFeedback.playedIccs, color: '#C73E3A', dashed: true, label: '实着' });
      }
      list.push({ iccs: question.bestMoveIccs, color: '#1F9E6B', label: '正着' });
    } else if (showHint) {
      list.push({ iccs: question.bestMoveIccs, color: '#1F9E6B', dashed: true, label: '提示' });
    }
    return list;
  }, [currentFeedback, question.bestMoveIccs, showHint]);

  if (outcome) {
    const snap = initialSnapshotRef.current;
    const isFirstCalibration = !snap.hasCompletedQuickTest && !snap.hasRankedGames;
    const isUpwardCalibration =
      !snap.hasCompletedQuickTest && snap.hasRankedGames && outcome.calibratedElo > snap.currentElo;
    const preservedHigherRank = !isFirstCalibration && !isUpwardCalibration;
    const preservedRankName = getRankForElo(snap.currentElo).current.name;

    return (
      <div className="w-full max-w-xl mx-auto py-4">
        <div
          className="rounded-2xl border xq-elevated p-5 space-y-4"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[11.5px] font-semibold" style={{ color: 'var(--xq-accent-gold)' }}>
                {isFirstCalibration
                  ? '3 分钟快测 · 初始定级回执'
                  : isUpwardCalibration
                  ? '3 分钟快测 · 段位向上校准'
                  : '3 分钟快测 · 棋力复测回执'}
              </div>
              <h2 className="text-[22px] font-bold xq-text-primary mt-1 font-serif-sc">
                {preservedHigherRank ? preservedRankName : outcome.rankName}
              </h2>
            </div>
            <div className="text-right font-mono-tabular">
              <div className="text-[11px] xq-text-muted">
                {preservedHigherRank ? '本次复测评估' : '校准等级分'}
              </div>
              <div
                className="text-[24px] font-extrabold"
                style={{
                  color: preservedHigherRank ? 'var(--xq-accent-gold)' : 'var(--xq-accent-crimson)',
                }}
              >
                {outcome.calibratedElo}
              </div>
            </div>
          </div>

          {preservedHigherRank && (
            <div
              className="border-t pt-3 flex items-start gap-2 text-[12.5px] leading-relaxed xq-text-secondary"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            >
              <ShieldCheck
                className="w-4 h-4 shrink-0 mt-0.5"
                style={{ color: 'var(--xq-accent-jade)' }}
              />
              <span>
                已保留您当前段位分{' '}
                <strong className="font-mono-tabular xq-text-primary">{snap.currentElo}</strong>
                （{preservedRankName}），复测不会拉低或覆盖现有实战段位，仅更新薄弱项与错题档案。
              </span>
            </div>
          )}

          <div
            className="border-y py-3 flex items-center justify-between text-[13px] xq-text-secondary font-mono-tabular"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            <span>答对题数</span>
            <span className="font-bold xq-text-primary">
              {outcome.correctCount} / {outcome.totalCount} 题
            </span>
          </div>

          <p className="text-[13px] leading-relaxed xq-text-secondary">{outcome.weakSummary}</p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={onStartRatedExam}
              className="min-h-[46px] rounded-xl xq-btn-primary text-[13.5px] font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              开始棋力评测
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onExit}
              className="min-h-[46px] rounded-xl xq-btn-secondary text-[13.5px] font-semibold whitespace-nowrap cursor-pointer"
            >
              返回棋力评测中心
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-5xl mx-auto flex flex-col lg:grid lg:grid-cols-[minmax(0,520px)_minmax(300px,1fr)] lg:items-start gap-3 lg:gap-5 py-1">
      <div className="flex flex-col gap-2 w-full">
        {/* 顶部进度栏 */}
        <div className="flex items-center justify-between gap-2 min-h-[40px]">
          <button
            type="button"
            onClick={onExit}
            className="min-h-[40px] px-2.5 -ml-1 rounded-xl text-[13px] font-semibold xq-text-secondary hover:text-[var(--xq-text-primary)] hover:bg-[var(--xq-bg-hover)] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            {isRetestMode ? '退出复测' : '退出快测'}
          </button>
          <div className="min-w-0 text-center flex-1">
            <div className="text-[13.5px] font-bold xq-text-primary truncate">{question.title}</div>
            <div className="text-[11px] xq-text-muted font-mono-tabular">
              {question.tag} · {question.difficultyLabel}
            </div>
          </div>
          <span
            className="text-[12px] font-bold font-mono-tabular shrink-0"
            style={{ color: 'var(--xq-accent-gold)' }}
          >
            {currentIdx + 1}/{QUICK_ASSESSMENT_QUESTIONS.length}
          </span>
        </div>

        {/* 5 格细进度条 */}
        <div className="grid grid-cols-5 gap-1.5">
          {QUICK_ASSESSMENT_QUESTIONS.map((q, i) => {
            const ans = answers.find((a) => a.questionId === q.id);
            const bg = ans
              ? ans.correct
                ? 'var(--xq-accent-jade)'
                : 'var(--xq-accent-crimson)'
              : i === currentIdx
              ? 'var(--xq-accent-gold)'
              : 'var(--xq-border-strong)';
            return <div key={q.id} className="h-1 rounded-full" style={{ backgroundColor: bg }} />;
          })}
        </div>

        {/* 棋盘 */}
        <div className="xq-board-stage mx-auto w-full max-w-[min(100%,calc(100dvh-280px))] lg:max-w-[520px]">
          <XiangqiBoard
            board={displayBoard}
            flipped={question.camp === 'black'}
            themeId={prefs.boardThemeId}
            fontScheme={prefs.fontScheme}
            effectsLevel="full"
            soundEnabled={prefs.soundEnabled}
            craftStyle={prefs.pieceCraft}
            boardMaterial={prefs.boardMaterial}
            showCoordinates={prefs.showCoordinates}
            selectedSquare={selectedSquare}
            legalTargets={selectedTargets}
            lastMove={currentFeedback ? iccsToCoords(currentFeedback.playedIccs) : null}
            arrows={arrows}
            inkEffectsEnabled={prefs.inkEffectsEnabled}
            inCheckCamp={inCheckCamp}
            canDragPiece={(p) => !currentFeedback && p.camp === question.camp}
            getLegalTargetsForDrag={(r, c) =>
              legalMoves.filter((m) => m.fromRow === r && m.fromCol === c).map((m) => ({ toRow: m.toRow, toCol: m.toCol }))
            }
            onDropMove={submitMove}
            onSquareClick={handleSquareClick}
          />
        </div>

        {/* 题目说明 / 判题解析 */}
        <div
          className="rounded-xl border xq-elevated px-3.5 py-2.5 text-[12.5px] leading-relaxed"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          {!currentFeedback ? (
            <div className="xq-text-primary font-medium">{question.prompt}</div>
          ) : (
            <div className="space-y-1">
              <div
                className="font-bold inline-flex items-center gap-1.5"
                style={{
                  color: currentFeedback.correct ? 'var(--xq-accent-jade)' : 'var(--xq-accent-crimson)',
                }}
              >
                {currentFeedback.correct ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 shrink-0" />
                )}
                {currentFeedback.correct
                  ? `判断准确：${currentFeedback.playedNotation}`
                  : `实着 ${currentFeedback.playedNotation} · 正着应走 ${currentFeedback.bestNotation}`}
              </div>
              <p className="xq-text-secondary">{question.explanation}</p>
            </div>
          )}
        </div>

        {/* 底部动作栏 */}
        {!currentFeedback ? (
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setShowHint((v) => !v)}
              className="min-h-[44px] rounded-xl xq-btn-secondary text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Eye className="w-4 h-4" style={{ color: 'var(--xq-accent-jade)' }} />
              {showHint ? '隐藏思路提示' : '查看思路'}
            </button>
            <button
              type="button"
              onClick={() => {
                const bestCoords = iccsToCoords(question.bestMoveIccs);
                const bestNotation = bestCoords
                  ? formatChineseMove(
                      baseParsed.board,
                      bestCoords.fromRow,
                      bestCoords.fromCol,
                      bestCoords.toRow,
                      bestCoords.toCol
                    )
                  : question.bestMoveIccs;
                setCurrentFeedback({
                  correct: false,
                  playedIccs: question.trapMoveIccs || question.bestMoveIccs,
                  playedNotation: '暂跳过',
                  bestNotation,
                });
                setAnswers((prev) => [
                  ...prev.filter((a) => a.questionId !== question.id),
                  {
                    questionId: question.id,
                    correct: false,
                    playedIccs: question.trapMoveIccs || question.bestMoveIccs,
                    playedNotation: '暂跳过',
                  },
                ]);
              }}
              className="min-h-[44px] rounded-xl xq-btn-secondary text-[13px] font-medium xq-text-secondary whitespace-nowrap cursor-pointer"
            >
              跳过看正解
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={handleAdvance}
            className="w-full min-h-[46px] rounded-xl xq-btn-primary text-[13.5px] font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            {currentIdx + 1 < QUICK_ASSESSMENT_QUESTIONS.length ? '进入下一题' : '生成棋力定级回执'}
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* 桌面端侧栏说明 */}
      <aside
        className="hidden lg:flex flex-col gap-3 rounded-2xl border xq-elevated p-4"
        style={{ borderColor: 'var(--xq-border-subtle)' }}
      >
        <div className="text-[11px] font-semibold" style={{ color: 'var(--xq-accent-gold)' }}>
          {isRetestMode ? '3 分钟 5 题棋力复测' : '3 分钟 5 题快测'}
        </div>
        <h3 className="text-[16px] font-bold xq-text-primary">
          {isRetestMode ? '复测诊断（保护现有段位）' : '快速定级'}
        </h3>
        <p className="text-[12.5px] leading-relaxed xq-text-secondary">
          {isRetestMode
            ? '涵盖杀法、配合、防飞刀、中局反击与残局 5 题，复测不会覆盖更高的实战分，答错题将自动归入错题档案。'
            : '涵盖杀法、配合、防飞刀、中局反击与残局 5 题，完成后校准棋力分并自动归类错题。'}
        </p>
        {showHint && !currentFeedback && (
          <div
            className="border-t pt-3 text-[12.5px]"
            style={{ borderColor: 'var(--xq-border-subtle)', color: 'var(--xq-accent-jade)' }}
          >
            思路提示：{question.hint}
          </div>
        )}
      </aside>
    </div>
  );
};
