import React, { useMemo, useState } from 'react';
import { BarChart3, BookMarked, ChevronLeft, ChevronRight, Flame, GitBranch, ImageDown, Play, Sparkles } from 'lucide-react';
import { EngineEvaluation, HighlightMoment, MoveQuality, MoveRecord } from '../types/xiangqi';
import { computePhaseAccuracy } from '../utils/engineClient';
import { synthesizePlainReviewSummary } from '../utils/tacticalRadar';
import { EvalGraph } from './EvalGraph';
import { SegmentedTabs } from './ui';

interface AnalysisPanelProps {
  moves: MoveRecord[];
  activePly: number;
  evaluation: EngineEvaluation | null;
  analysisEnabled: boolean;
  isEvaluating: boolean;
  isReviewing: boolean;
  reviewProgress: { completed: number; total: number } | null;
  savedMistakeIds?: Set<string>;
  highlights?: HighlightMoment[];
  onSelectPly: (ply: number) => void;
  onPlayPvMove: (iccs: string) => void;
  onRunReview: () => void;
  onToggleAnalysis: () => void;
  onCollectAllMistakes?: () => void;
  onCollectSingleMistake?: (move: MoveRecord) => void;
  onTryBestMove?: (move: MoveRecord) => void;
  onExportReport?: () => void;
  isExportingReport?: boolean;
  reviewCostHint?: string;
  controlledTab?: 'moves' | 'engine' | 'review';
  hideInternalTabs?: boolean;
  showMovesInEngine?: boolean;
  reviewTopSlot?: React.ReactNode;
}

const QUALITY_TEXT: Record<MoveQuality, { label: string; color: string }> = {
  brilliant: { label: '妙', color: 'var(--xq-badge-best)' },
  good: { label: '好', color: 'var(--xq-badge-good)' },
  neutral: { label: '', color: 'var(--xq-text-muted)' },
  inaccuracy: { label: '缓', color: 'var(--xq-badge-inaccuracy)' },
  mistake: { label: '疑', color: 'var(--xq-badge-mistake)' },
  blunder: { label: '漏', color: 'var(--xq-badge-blunder)' },
};

export const AnalysisPanel: React.FC<AnalysisPanelProps> = React.memo(({
  moves,
  activePly,
  evaluation,
  analysisEnabled,
  isEvaluating,
  isReviewing,
  reviewProgress,
  savedMistakeIds,
  highlights = [],
  onSelectPly,
  onPlayPvMove,
  onRunReview,
  onToggleAnalysis,
  onCollectAllMistakes,
  onCollectSingleMistake,
  onTryBestMove,
  onExportReport,
  isExportingReport = false,
  reviewCostHint,
  controlledTab,
  hideInternalTabs = false,
  showMovesInEngine = false,
  reviewTopSlot,
}) => {
  const [subTab, setSubTab] = useState<'moves' | 'engine' | 'review'>('moves');

  const pairedMoves = useMemo(() => {
    const pairs: { round: number; red?: MoveRecord; black?: MoveRecord }[] = [];
    for (let i = 0; i < moves.length; i += 2) {
      pairs.push({
        round: Math.floor(i / 2) + 1,
        red: moves[i],
        black: moves[i + 1],
      });
    }
    return pairs;
  }, [moves]);

  const reviewStats = useMemo(() => {
    const reviewed = moves.filter((m) => m.quality !== undefined);
    if (reviewed.length === 0) return null;
    const calcAcc = (camp: 'red' | 'black') => {
      const list = reviewed.filter((m) => m.camp === camp);
      if (list.length === 0) return 100;
      const avgLoss =
        list.reduce((acc, m) => acc + Math.min(350, Math.max(0, -(m.deltaCp ?? 0))), 0) / list.length;
      return Math.max(25, Math.min(99, Math.round(100 - avgLoss * 0.22)));
    };
    const mistakes = reviewed.filter((m) => m.quality === 'mistake' || m.quality === 'blunder');
    const turningPoints = reviewed.filter(
      (m) => m.quality === 'blunder' || m.quality === 'mistake' || m.quality === 'brilliant'
    );
    const phases = computePhaseAccuracy(moves);
    return {
      redAccuracy: calcAcc('red'),
      blackAccuracy: calcAcc('black'),
      phases,
      mistakes,
      turningPoints,
    };
  }, [moves]);

  const formatCp = (cp: number) => {
    const val = (cp / 100).toFixed(2);
    return cp >= 0 ? `+${val}` : val;
  };

  const activeSubTab = controlledTab ?? (analysisEnabled ? subTab : 'moves');

  const renderMovesTable = (maxHeightClass = 'max-h-60') => (
    <div className="rounded-xl overflow-hidden xq-elevated">
      <div
        className="grid grid-cols-[32px_1fr_1fr] sm:grid-cols-[40px_1fr_1fr] text-[11px] font-medium px-2.5 sm:px-3 py-2 border-b xq-text-muted"
        style={{ borderColor: 'var(--xq-border-subtle)' }}
      >
        <span>回</span>
        <span>红方着法</span>
        <span>黑方着法</span>
      </div>
      {pairedMoves.length === 0 ? (
        <div className="py-6 text-center text-xs xq-text-muted">在棋盘执子走棋，着法将按中文纵线实时记录</div>
      ) : (
        <div className={`${maxHeightClass} overflow-y-auto divide-y`} style={{ borderColor: 'var(--xq-border-subtle)' }}>
          {pairedMoves.map((pair) => (
            <div
              key={pair.round}
              className="grid grid-cols-[32px_1fr_1fr] sm:grid-cols-[40px_1fr_1fr] items-center px-2 sm:px-3 py-1 text-sm"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            >
              <span className="font-mono-tabular text-xs xq-text-muted">{pair.round}.</span>
              {pair.red ? (
                <button
                  type="button"
                  onClick={() => onSelectPly(pair.red!.ply)}
                  className={`min-h-[38px] sm:min-h-[34px] px-1.5 sm:px-2 py-1 rounded-md text-left flex items-center justify-between gap-1 min-w-0 cursor-pointer transition-colors ${
                    activePly === pair.red.ply ? 'font-bold' : 'hover:bg-[var(--xq-bg-hover)]'
                  }`}
                  style={
                    activePly === pair.red.ply
                      ? { backgroundColor: 'var(--xq-bg-active)', color: 'var(--xq-eval-red)' }
                      : undefined
                  }
                >
                  <span className="font-serif-sc whitespace-nowrap truncate">{pair.red.notation}</span>
                  {analysisEnabled && (
                    <span className="flex items-center gap-0.5 sm:gap-1 text-[11px] font-mono-tabular shrink-0">
                      {pair.red.quality && QUALITY_TEXT[pair.red.quality].label && (
                        <span
                          style={{
                            color: QUALITY_TEXT[pair.red.quality].color,
                            borderColor: QUALITY_TEXT[pair.red.quality].color,
                          }}
                          className="inline-flex items-center justify-center w-[17px] h-[17px] rounded-[3px] border text-[10px] font-serif-sc font-bold leading-none"
                        >
                          {QUALITY_TEXT[pair.red.quality].label}
                        </span>
                      )}
                      {pair.red.evalAfter !== undefined && (
                        <span className="xq-text-muted">{formatCp(pair.red.evalAfter)}</span>
                      )}
                    </span>
                  )}
                </button>
              ) : (
                <span />
              )}

              {pair.black ? (
                <button
                  type="button"
                  onClick={() => onSelectPly(pair.black!.ply)}
                  className={`min-h-[38px] sm:min-h-[34px] px-1.5 sm:px-2 py-1 rounded-md text-left flex items-center justify-between gap-1 min-w-0 cursor-pointer transition-colors ${
                    activePly === pair.black.ply ? 'font-bold' : 'hover:bg-[var(--xq-bg-hover)]'
                  }`}
                  style={
                    activePly === pair.black.ply
                      ? { backgroundColor: 'var(--xq-bg-active)', color: 'var(--xq-text-primary)' }
                      : undefined
                  }
                >
                  <span className="font-serif-sc whitespace-nowrap truncate">{pair.black.notation}</span>
                  {analysisEnabled && (
                    <span className="flex items-center gap-0.5 sm:gap-1 text-[11px] font-mono-tabular shrink-0">
                      {pair.black.quality && QUALITY_TEXT[pair.black.quality].label && (
                        <span
                          style={{
                            color: QUALITY_TEXT[pair.black.quality].color,
                            borderColor: QUALITY_TEXT[pair.black.quality].color,
                          }}
                          className="inline-flex items-center justify-center w-[17px] h-[17px] rounded-[3px] border text-[10px] font-serif-sc font-bold leading-none"
                        >
                          {QUALITY_TEXT[pair.black.quality].label}
                        </span>
                      )}
                      {pair.black.evalAfter !== undefined && (
                        <span className="xq-text-muted">{formatCp(pair.black.evalAfter)}</span>
                      )}
                    </span>
                  )}
                </button>
              ) : (
                <span className="px-2 text-xs xq-text-muted">待落子</span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      {!hideInternalTabs && analysisEnabled && (
        <SegmentedTabs
          fullWidth
          ariaLabel="棋局分析面板切换"
          value={subTab}
          onChange={setSubTab}
          items={[
            { id: 'moves', label: `着法棋谱 (${moves.length})` },
            { id: 'engine', label: '引擎算路' },
            { id: 'review', label: '整局复盘' },
          ]}
        />
      )}

      {activeSubTab === 'moves' && renderMovesTable('max-h-60')}

      {activeSubTab === 'engine' && (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between px-0.5 gap-2">
            <div className="text-xs xq-text-secondary flex items-center gap-1.5 min-w-0 truncate">
              <span className="shrink-0">象棋X 本地引擎</span>
              {analysisEnabled && evaluation && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular truncate">
                    深度 {evaluation.depth} · {(evaluation.nodes / 1000).toFixed(1)}k 节点 · {evaluation.timeMs}ms
                  </span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={onToggleAnalysis}
              className={`min-h-[40px] sm:min-h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                analysisEnabled ? 'xq-btn-engine-on' : 'xq-btn-secondary'
              }`}
            >
              {analysisEnabled ? '引擎运行中' : '开启引擎'}
            </button>
          </div>

          {!analysisEnabled ? (
            <div className="p-4 rounded-xl text-xs xq-text-muted text-center xq-elevated">
              已暂停实时算路，点击右上“开启引擎”即可查看多主变推荐与威胁提示
            </div>
          ) : isEvaluating && !evaluation ? (
            <div className="p-4 rounded-xl text-xs xq-text-muted text-center xq-elevated">
              本地引擎正在计算最佳变例…
            </div>
          ) : evaluation && evaluation.pvs.length > 0 ? (
            <div className="rounded-xl overflow-hidden xq-elevated divide-y" style={{ borderColor: 'var(--xq-border-subtle)' }}>
              {evaluation.pvs.map((pv) => (
                <button
                  key={pv.rank}
                  type="button"
                  onClick={() => pv.movesIccs[0] && onPlayPvMove(pv.movesIccs[0])}
                  className="w-full text-left p-3 hover:bg-[var(--xq-bg-hover)] transition-colors cursor-pointer flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className="font-mono-tabular font-bold"
                        style={{ color: pv.rank === 1 ? 'var(--xq-accent-jade)' : 'var(--xq-text-secondary)' }}
                      >
                        主变 {pv.rank}
                      </span>
                      <span className="font-mono-tabular font-semibold xq-text-primary">{formatCp(pv.scoreCp)}</span>
                      <span aria-hidden="true" className="xq-text-muted">·</span>
                      <span className="font-mono-tabular xq-text-muted">红胜率 {pv.winRateRed}%</span>
                    </div>
                    <div className="mt-1 font-serif-sc text-sm xq-text-primary truncate">
                      {pv.movesNotation.join('  ')}
                    </div>
                  </div>
                  <span className="text-xs xq-text-muted flex items-center gap-0.5 shrink-0">
                    <Play className="w-3.5 h-3.5" />
                    试演
                  </span>
                </button>
              ))}
              {evaluation.threatMoveNotation && (
                <div className="px-3 py-2.5 text-xs flex items-center justify-between">
                  <span className="xq-text-secondary">对方潜在威胁着法</span>
                  <span className="font-serif-sc font-semibold" style={{ color: 'var(--xq-eval-red)' }}>
                    {evaluation.threatMoveNotation}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="p-4 rounded-xl text-xs xq-text-muted text-center xq-elevated">
              当前局面已无合法着法
            </div>
          )}
          {showMovesInEngine && (
            <div className="pt-1">
              <div className="flex items-center justify-between px-0.5 mb-1.5 text-[11.5px] xq-text-muted">
                <span>着法记录</span>
                <span className="font-mono-tabular">共 {moves.length} 手</span>
              </div>
              {renderMovesTable('max-h-52')}
            </div>
          )}
        </div>
      )}

      {activeSubTab === 'review' && (
        <div className="flex flex-col gap-3">
          {reviewTopSlot}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="text-xs xq-text-secondary">
              {analysisEnabled ? '全盘复盘与失着诊断' : '当前未开启分析'}
              {analysisEnabled && reviewCostHint && (
                <span className="ml-1.5 font-mono-tabular text-[11px]" style={{ color: 'var(--xq-accent-gold)' }}>
                  · {reviewCostHint}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {onExportReport && (
                <button
                  type="button"
                  disabled={moves.length === 0 || isExportingReport}
                  onClick={onExportReport}
                  className="min-h-[40px] sm:min-h-[36px] px-2.5 rounded-lg xq-btn-secondary text-xs font-medium whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer disabled:opacity-40"
                >
                  <ImageDown className="w-3.5 h-3.5" />
                  <span>{isExportingReport ? '生成中…' : '分享战报图'}</span>
                </button>
              )}
              {analysisEnabled && (
                <button
                  type="button"
                  disabled={moves.length === 0 || isReviewing}
                  onClick={onRunReview}
                  className="min-h-[40px] sm:min-h-[36px] px-3 rounded-lg text-xs font-medium xq-btn-primary whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {isReviewing && reviewProgress
                      ? `复盘中 ${reviewProgress.completed}/${reviewProgress.total}`
                      : reviewStats
                      ? '重新复盘'
                      : '全盘复盘'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {!analysisEnabled ? (
            <div className="p-4 rounded-xl text-xs xq-text-muted text-center xq-elevated flex flex-col items-center gap-2.5">
              <span>当前已关闭分析，开启“分析”后即可查看胜率走势、阶段精准度与关键失误诊断</span>
              <button
                type="button"
                onClick={onToggleAnalysis}
                className="min-h-[38px] px-3.5 rounded-lg xq-btn-primary text-xs font-medium cursor-pointer"
              >
                开启分析
              </button>
            </div>
          ) : (
            <>
              <EvalGraph moves={moves} activePly={activePly} onSelectPly={onSelectPly} />

              {/* 关键拐点直达步进条：一键跳转至上一处/下一处关键漏着、疑着或妙手前 */}
              {reviewStats && reviewStats.turningPoints.length > 0 && (() => {
                const tps = reviewStats.turningPoints;
                const currentTpIdx = tps.findIndex(
                  (tp) => activePly === Math.max(0, tp.ply - 1) || activePly === tp.ply
                );
                const prevTp = [...tps].reverse().find((tp) => Math.max(0, tp.ply - 1) < activePly) ?? tps[tps.length - 1];
                const nextTp = tps.find((tp) => Math.max(0, tp.ply - 1) > activePly) ?? tps[0];
                return (
                  <div className="rounded-xl xq-card px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-1.5 text-xs">
                      <span className="font-semibold xq-text-primary whitespace-nowrap">关键拐点</span>
                      <span className="xq-text-muted" aria-hidden="true">·</span>
                      <span className="font-mono-tabular xq-text-secondary whitespace-nowrap">
                        {currentTpIdx >= 0 ? `第 ${currentTpIdx + 1}/${tps.length} 处` : `共 ${tps.length} 处`}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onSelectPly(Math.max(0, prevTp.ply - 1))}
                        className="min-h-[36px] px-2.5 rounded-lg xq-btn-secondary text-xs font-medium inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
                      >
                        <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
                        <span>上一拐点</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectPly(Math.max(0, nextTp.ply - 1))}
                        className="min-h-[36px] px-2.5 rounded-lg xq-btn-secondary text-xs font-medium inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
                      >
                        <span>下一拐点</span>
                        <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    </div>
                  </div>
                );
              })()}

          {highlights.length > 0 && (
            <div className="rounded-xl overflow-hidden divide-y xq-elevated" style={{ borderColor: 'var(--xq-border-subtle)' }}>
              <div className="px-3 py-2 text-xs font-medium xq-text-secondary flex items-center gap-1.5">
                <Flame className="w-3.5 h-3.5" style={{ color: 'var(--xq-eval-red)' }} />
                <span>对局高光时刻抓拍（点选直达关键手）</span>
              </div>
              {highlights.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => onSelectPly(h.ply)}
                  className="w-full px-3 py-2.5 text-left hover:bg-[var(--xq-bg-hover)] transition-colors flex items-center justify-between gap-2 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-serif-sc font-bold xq-text-primary truncate">{h.title}</div>
                    <div className="text-[11px] xq-text-muted mt-0.5 leading-relaxed">{h.subtitle}</div>
                  </div>
                  <ChevronRight className="w-4 h-4 xq-text-muted shrink-0" />
                </button>
              ))}
            </div>
          )}

          {reviewStats ? (
            <div className="flex flex-col gap-2.5">
              {/* 合并精准度数据面板，单层级克制呈现 */}
              <div className="rounded-xl xq-card overflow-hidden">
                <div className="grid grid-cols-2 divide-x" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                  <div className="p-3">
                    <div className="text-[11px] xq-text-muted">红方整局精准度</div>
                    <div className="text-lg font-bold font-mono-tabular mt-0.5" style={{ color: 'var(--xq-eval-red)' }}>
                      {reviewStats.redAccuracy}%
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-[11px] xq-text-muted">黑方整局精准度</div>
                    <div className="text-lg font-bold font-mono-tabular mt-0.5 xq-text-primary">
                      {reviewStats.blackAccuracy}%
                    </div>
                  </div>
                </div>

                <div
                  className="grid grid-cols-3 gap-2 p-2.5 border-t text-center"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <div>
                    <div className="text-[10px] xq-text-muted">开局精准度</div>
                    <div className="text-sm font-bold font-mono-tabular xq-text-primary mt-0.5">
                      {reviewStats.phases.opening !== null ? `${reviewStats.phases.opening}%` : '--'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] xq-text-muted">中局精准度</div>
                    <div className="text-sm font-bold font-mono-tabular xq-text-primary mt-0.5">
                      {reviewStats.phases.middlegame !== null ? `${reviewStats.phases.middlegame}%` : '--'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] xq-text-muted">残局精准度</div>
                    <div className="text-sm font-bold font-mono-tabular xq-text-primary mt-0.5">
                      {reviewStats.phases.endgame !== null ? `${reviewStats.phases.endgame}%` : '--'}
                    </div>
                  </div>
                </div>
              </div>

              {reviewStats.mistakes.length > 0 ? (
                <div className="rounded-xl divide-y xq-card" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                  <div className="px-3 py-2 text-xs font-medium xq-text-secondary flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <BarChart3 className="w-3.5 h-3.5" />
                      <span>白话失误拆解（点选看红绿对比箭头）</span>
                    </span>
                    {onCollectAllMistakes && (
                      <button
                        type="button"
                        onClick={onCollectAllMistakes}
                        className="min-h-[36px] px-2.5 rounded-lg xq-btn-secondary text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <BookMarked className="w-3 h-3" />
                        <span>全收错题本</span>
                      </button>
                    )}
                  </div>
                  {reviewStats.mistakes.slice(0, 6).map((m) => {
                    const diagnosis = synthesizePlainReviewSummary(m);
                    const isFocused = activePly === Math.max(0, m.ply - 1);
                    const diagColor =
                      diagnosis.tone === 'crimson'
                        ? 'var(--xq-badge-blunder)'
                        : diagnosis.tone === 'amber'
                        ? 'var(--xq-badge-mistake)'
                        : 'var(--xq-accent-jade)';
                    return (
                      <div
                        key={m.id}
                        className="px-3 py-2.5 flex flex-col gap-2 transition-colors"
                        style={isFocused ? { backgroundColor: 'var(--xq-bg-active)' } : undefined}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectPly(Math.max(0, m.ply - 1))}
                          className="w-full text-left cursor-pointer"
                        >
                          <div className="text-xs flex items-center flex-wrap gap-1.5">
                            <span className="font-mono-tabular xq-text-muted">第{m.ply}手</span>
                            <span className="font-serif-sc font-semibold xq-text-primary">{m.notation}</span>
                            <span
                              className="inline-flex items-center justify-center w-[17px] h-[17px] rounded-[3px] border text-[10px] font-serif-sc font-bold leading-none"
                              style={{
                                color: QUALITY_TEXT[m.quality!].color,
                                borderColor: QUALITY_TEXT[m.quality!].color,
                              }}
                            >
                              {QUALITY_TEXT[m.quality!].label}
                            </span>
                            <span className="text-[11px] font-semibold" style={{ color: diagColor }}>
                              {diagnosis.category}
                            </span>
                            {diagnosis.pawnLossText && (
                              <span className="text-[11px] font-mono-tabular xq-text-muted">
                                · {diagnosis.pawnLossText}
                              </span>
                            )}
                          </div>
                          {m.bestMoveNotation && (
                            <div className="text-[11.5px] mt-1 flex items-center gap-1.5 flex-wrap">
                              <span className="xq-text-muted">实战</span>
                              <span className="font-serif-sc xq-text-secondary line-through decoration-[var(--xq-eval-red)]/60">
                                {m.notation}
                              </span>
                              <span className="xq-text-muted" aria-hidden="true">→</span>
                              <span className="font-semibold" style={{ color: 'var(--xq-accent-jade)' }}>
                                正着 {m.bestMoveNotation}
                              </span>
                            </div>
                          )}
                          <div className="text-[11.5px] xq-text-secondary mt-1 leading-relaxed">
                            {diagnosis.summary}
                          </div>
                        </button>

                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <div className="flex items-center gap-1.5">
                            {onTryBestMove && m.bestMoveIccs && (
                              <button
                                type="button"
                                onClick={() => onTryBestMove(m)}
                                className="min-h-[36px] px-2.5 rounded-lg xq-btn-secondary text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                style={{ color: 'var(--xq-accent-jade)' }}
                              >
                                <GitBranch className="w-3.5 h-3.5 shrink-0" />
                                <span>试演正着</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onSelectPly(Math.max(0, m.ply - 1))}
                              className="min-h-[36px] px-2.5 rounded-lg xq-btn-secondary text-[11px] font-medium inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
                            >
                              <span>回看盘面</span>
                              <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                            </button>
                          </div>

                          {onCollectSingleMistake && m.bestMoveIccs && (() => {
                            const isSaved = savedMistakeIds?.has(`${m.ply}-${m.iccs}`);
                            return (
                              <button
                                type="button"
                                disabled={isSaved}
                                onClick={() => onCollectSingleMistake(m)}
                                title={isSaved ? '已在错题本中' : '加入我的错题本'}
                                className="min-w-[36px] min-h-[36px] px-2 rounded-lg xq-btn-secondary flex items-center justify-center gap-1 text-[11px] cursor-pointer disabled:opacity-55 shrink-0 whitespace-nowrap"
                              >
                                <BookMarked
                                  className="w-3.5 h-3.5 shrink-0"
                                  style={{ color: isSaved ? 'var(--xq-accent-jade)' : 'var(--xq-accent-gold)' }}
                                />
                                <span>{isSaved ? '已收' : '收错题'}</span>
                              </button>
                            );
                          })()}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-3 rounded-xl text-xs xq-text-secondary xq-elevated text-center">
                  本局双方着法稳健，未发现明显大漏
                </div>
              )}
            </div>
          ) : (
            <div className="p-3 rounded-xl text-xs xq-text-muted text-center xq-elevated">
              点击上方“全盘复盘”，本地引擎将逐手评测精准度、阶段表现与 AI 教练评语
            </div>
          )}
            </>
          )}
        </div>
      )}
    </div>
  );
});
