import React, { useMemo, useState } from 'react';
import { BarChart3, BookMarked, ChevronRight, Film, Flame, ImageDown, Play, Sparkles } from 'lucide-react';
import { EngineEvaluation, HighlightMoment, MoveQuality, MoveRecord } from '../types/xiangqi';
import { computePhaseAccuracy } from '../utils/engineClient';
import { EvalGraph } from './EvalGraph';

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
  onExportReport?: () => void;
  isExportingReport?: boolean;
  onExportGif?: () => void;
  isExportingGif?: boolean;
  gifProgress?: number;
}

const QUALITY_TEXT: Record<MoveQuality, { label: string; color: string }> = {
  brilliant: { label: '妙', color: 'var(--xq-badge-best)' },
  good: { label: '好', color: 'var(--xq-badge-good)' },
  neutral: { label: '', color: 'var(--xq-text-muted)' },
  inaccuracy: { label: '缓', color: 'var(--xq-badge-inaccuracy)' },
  mistake: { label: '疑', color: 'var(--xq-badge-mistake)' },
  blunder: { label: '漏', color: 'var(--xq-badge-blunder)' },
};

export const AnalysisPanel: React.FC<AnalysisPanelProps> = ({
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
  onExportReport,
  isExportingReport = false,
  onExportGif,
  isExportingGif = false,
  gifProgress = 0,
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
    const phases = computePhaseAccuracy(moves);
    return {
      redAccuracy: calcAcc('red'),
      blackAccuracy: calcAcc('black'),
      phases,
      mistakes,
    };
  }, [moves]);

  const formatCp = (cp: number) => {
    const val = (cp / 100).toFixed(2);
    return cp >= 0 ? `+${val}` : val;
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Segmented sub-tabs */}
      <div className="flex items-center justify-between gap-2">
        <div
          className="grid grid-cols-3 gap-1 p-1 rounded-xl w-full border"
          style={{ backgroundColor: 'var(--xq-bg-canvas)', borderColor: 'var(--xq-border-subtle)' }}
        >
          <button
            type="button"
            onClick={() => setSubTab('moves')}
            className={`py-2 px-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              subTab === 'moves' ? 'xq-elevated font-semibold shadow-xs xq-text-primary' : 'xq-text-secondary'
            }`}
          >
            着法棋谱 ({moves.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('engine')}
            className={`py-2 px-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              subTab === 'engine' ? 'xq-elevated font-semibold shadow-xs xq-text-primary' : 'xq-text-secondary'
            }`}
          >
            引擎算路
          </button>
          <button
            type="button"
            onClick={() => setSubTab('review')}
            className={`py-2 px-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              subTab === 'review' ? 'xq-elevated font-semibold shadow-xs xq-text-primary' : 'xq-text-secondary'
            }`}
          >
            整局复盘
          </button>
        </div>
      </div>

      {subTab === 'moves' && (
        <div className="rounded-xl border overflow-hidden xq-elevated" style={{ borderColor: 'var(--xq-border-subtle)' }}>
          <div
            className="grid grid-cols-[44px_1fr_1fr] text-[11px] font-medium px-3 py-2 border-b xq-text-muted"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            <span>回合</span>
            <span>红方着法</span>
            <span>黑方着法</span>
          </div>
          {pairedMoves.length === 0 ? (
            <div className="py-8 text-center text-xs xq-text-muted">请点击棋盘执子走棋，着法将按中文纵线实时记录</div>
          ) : (
            <div className="max-h-60 overflow-y-auto divide-y" style={{ borderColor: 'var(--xq-border-subtle)' }}>
              {pairedMoves.map((pair) => (
                <div
                  key={pair.round}
                  className="grid grid-cols-[44px_1fr_1fr] items-center px-3 py-1 text-sm"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <span className="font-mono-tabular text-xs xq-text-muted">{pair.round}.</span>
                  {pair.red ? (
                    <button
                      type="button"
                      onClick={() => onSelectPly(pair.red!.ply)}
                      className={`min-h-[36px] px-2 py-1 rounded-md text-left flex items-center justify-between gap-1 cursor-pointer transition-colors ${
                        activePly === pair.red.ply ? 'font-bold' : 'hover:bg-[var(--xq-bg-hover)]'
                      }`}
                      style={
                        activePly === pair.red.ply
                          ? { backgroundColor: 'var(--xq-bg-active)', color: 'var(--xq-eval-red)' }
                          : undefined
                      }
                    >
                      <span className="font-serif-sc whitespace-nowrap">{pair.red.notation}</span>
                      <span className="flex items-center gap-1 text-[11px] font-mono-tabular">
                        {pair.red.quality && QUALITY_TEXT[pair.red.quality].label && (
                          <span style={{ color: QUALITY_TEXT[pair.red.quality].color }} className="font-semibold">
                            {QUALITY_TEXT[pair.red.quality].label}
                          </span>
                        )}
                        {pair.red.evalAfter !== undefined && (
                          <span className="xq-text-muted">{formatCp(pair.red.evalAfter)}</span>
                        )}
                      </span>
                    </button>
                  ) : (
                    <span />
                  )}

                  {pair.black ? (
                    <button
                      type="button"
                      onClick={() => onSelectPly(pair.black!.ply)}
                      className={`min-h-[36px] px-2 py-1 rounded-md text-left flex items-center justify-between gap-1 cursor-pointer transition-colors ${
                        activePly === pair.black.ply ? 'font-bold' : 'hover:bg-[var(--xq-bg-hover)]'
                      }`}
                      style={
                        activePly === pair.black.ply
                          ? { backgroundColor: 'var(--xq-bg-active)', color: 'var(--xq-text-primary)' }
                          : undefined
                      }
                    >
                      <span className="font-serif-sc whitespace-nowrap">{pair.black.notation}</span>
                      <span className="flex items-center gap-1 text-[11px] font-mono-tabular">
                        {pair.black.quality && QUALITY_TEXT[pair.black.quality].label && (
                          <span style={{ color: QUALITY_TEXT[pair.black.quality].color }} className="font-semibold">
                            {QUALITY_TEXT[pair.black.quality].label}
                          </span>
                        )}
                        {pair.black.evalAfter !== undefined && (
                          <span className="xq-text-muted">{formatCp(pair.black.evalAfter)}</span>
                        )}
                      </span>
                    </button>
                  ) : (
                    <span className="px-2 text-xs xq-text-muted">待落子</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'engine' && (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between px-1">
            <div className="text-xs xq-text-secondary flex items-center gap-2">
              <span>象棋X 本地引擎</span>
              {evaluation && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    深度 {evaluation.depth} · {(evaluation.nodes / 1000).toFixed(1)}k 节点 · {evaluation.timeMs}ms
                  </span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={onToggleAnalysis}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                analysisEnabled ? 'xq-btn-engine-on' : 'xq-btn-secondary'
              }`}
            >
              {analysisEnabled ? '引擎运行中' : '开启引擎'}
            </button>
          </div>

          {!analysisEnabled ? (
            <div className="p-4 rounded-xl border text-xs xq-text-muted text-center xq-elevated">
              已暂停实时算路，点击右上“开启引擎”即可查看多主变推荐与威胁提示
            </div>
          ) : isEvaluating && !evaluation ? (
            <div className="p-4 rounded-xl border text-xs xq-text-muted text-center xq-elevated">
              本地引擎正在计算最佳变例…
            </div>
          ) : evaluation && evaluation.pvs.length > 0 ? (
            <div className="flex flex-col gap-2">
              {evaluation.pvs.map((pv) => (
                <button
                  key={pv.rank}
                  type="button"
                  onClick={() => pv.movesIccs[0] && onPlayPvMove(pv.movesIccs[0])}
                  className="w-full text-left p-2.5 rounded-xl border xq-elevated hover:bg-[var(--xq-bg-hover)] transition-colors cursor-pointer flex items-center justify-between gap-2"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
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
                <div className="px-3 py-2 rounded-xl border text-xs flex items-center justify-between xq-elevated">
                  <span className="xq-text-secondary">对方潜在威胁着法</span>
                  <span className="font-serif-sc font-semibold" style={{ color: 'var(--xq-eval-red)' }}>
                    {evaluation.threatMoveNotation}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="p-4 rounded-xl border text-xs xq-text-muted text-center xq-elevated">
              当前局面已无合法着法
            </div>
          )}
        </div>
      )}

      {subTab === 'review' && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="text-xs xq-text-secondary">逐手诊断阶段精准度、高光抓拍与复盘导出</div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {onExportGif && (
                <button
                  type="button"
                  disabled={moves.length === 0 || isExportingGif}
                  onClick={onExportGif}
                  className="px-2.5 py-2 rounded-lg text-xs font-medium xq-btn-secondary whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Film className="w-3.5 h-3.5" />
                  <span className="tabular-nums">{isExportingGif ? `GIF ${gifProgress}%` : '动态 GIF'}</span>
                </button>
              )}
              {onExportReport && (
                <button
                  type="button"
                  disabled={moves.length === 0 || isExportingReport}
                  onClick={onExportReport}
                  className="px-2.5 py-2 rounded-lg text-xs font-medium xq-btn-secondary whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <ImageDown className="w-3.5 h-3.5" />
                  <span>{isExportingReport ? '生成中…' : '战报长图'}</span>
                </button>
              )}
              <button
                type="button"
                disabled={moves.length === 0 || isReviewing}
                onClick={onRunReview}
                className="px-3 py-2 rounded-lg text-xs font-medium xq-btn-primary whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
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
            </div>
          </div>

          <EvalGraph moves={moves} activePly={activePly} onSelectPly={onSelectPly} />

          {highlights.length > 0 && (
            <div className="rounded-xl border divide-y xq-elevated" style={{ borderColor: 'var(--xq-border-subtle)' }}>
              <div className="px-3 py-2 text-xs font-medium xq-text-secondary flex items-center gap-1.5">
                <Flame className="w-3.5 h-3.5" style={{ color: 'var(--xq-eval-red)' }} />
                <span>对局高光时刻抓拍（点选直达关键手）</span>
              </div>
              {highlights.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => onSelectPly(h.ply)}
                  className="w-full px-3 py-2 text-left hover:bg-[var(--xq-bg-hover)] transition-colors flex items-center justify-between gap-2 cursor-pointer"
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
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-xl border xq-elevated">
                  <div className="text-[11px] xq-text-muted">红方整局精准度</div>
                  <div className="text-lg font-bold font-mono-tabular mt-0.5" style={{ color: 'var(--xq-eval-red)' }}>
                    {reviewStats.redAccuracy}%
                  </div>
                </div>
                <div className="p-2.5 rounded-xl border xq-elevated">
                  <div className="text-[11px] xq-text-muted">黑方整局精准度</div>
                  <div className="text-lg font-bold font-mono-tabular mt-0.5 xq-text-primary">
                    {reviewStats.blackAccuracy}%
                  </div>
                </div>
              </div>

              {/* 开局 · 中局 · 残局 三阶段精准度 */}
              <div
                className="grid grid-cols-3 gap-2 p-2.5 rounded-xl border xq-elevated text-center"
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

              {reviewStats.mistakes.length > 0 ? (
                <div className="rounded-xl border divide-y xq-elevated" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                  <div className="px-3 py-2 text-xs font-medium xq-text-secondary flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <BarChart3 className="w-3.5 h-3.5" />
                      <span>关键失误诊断（点选回看）</span>
                    </span>
                    {onCollectAllMistakes && (
                      <button
                        type="button"
                        onClick={onCollectAllMistakes}
                        className="px-2 py-1 rounded-md xq-btn-secondary text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <BookMarked className="w-3 h-3" />
                        <span>收入错题本</span>
                      </button>
                    )}
                  </div>
                  {reviewStats.mistakes.slice(0, 6).map((m) => (
                    <div key={m.id} className="px-3 py-2 flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectPly(Math.max(0, m.ply - 1))}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div className="text-xs flex items-center flex-wrap gap-1.5">
                          <span className="font-mono-tabular xq-text-muted">第{m.ply}手</span>
                          <span className="font-serif-sc font-semibold xq-text-primary">{m.notation}</span>
                          <span className="font-semibold" style={{ color: QUALITY_TEXT[m.quality!].color }}>
                            {QUALITY_TEXT[m.quality!].label}
                          </span>
                          {m.bestMoveNotation && (
                            <span className="xq-text-secondary">· 正着 {m.bestMoveNotation}</span>
                          )}
                        </div>
                        {m.coachComment && (
                          <div className="text-[11px] xq-text-muted mt-1 leading-relaxed">{m.coachComment}</div>
                        )}
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        {onCollectSingleMistake && m.bestMoveIccs && (() => {
                          const isSaved = savedMistakeIds?.has(`${m.ply}-${m.iccs}`);
                          return (
                            <button
                              type="button"
                              disabled={isSaved}
                              onClick={() => onCollectSingleMistake(m)}
                              title={isSaved ? '已在错题本中' : '加入我的错题本'}
                              className="p-1.5 rounded-lg xq-btn-secondary cursor-pointer disabled:opacity-60"
                            >
                              <BookMarked
                                className="w-3.5 h-3.5"
                                style={{ color: isSaved ? 'var(--xq-accent-jade)' : 'var(--xq-accent-gold)' }}
                              />
                            </button>
                          );
                        })()}
                        <button
                          type="button"
                          onClick={() => onSelectPly(Math.max(0, m.ply - 1))}
                          aria-label={`跳至第 ${m.ply} 手`}
                          className="p-1 xq-text-muted cursor-pointer"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-3 rounded-xl border text-xs xq-text-secondary xq-elevated text-center">
                  本局双方着法稳健，未发现明显大漏
                </div>
              )}
            </div>
          ) : (
            <div className="p-3 rounded-xl border text-xs xq-text-muted text-center xq-elevated">
              点击上方“全盘复盘”，本地引擎将逐手评测精准度、阶段表现与 AI 教练评语
            </div>
          )}
        </div>
      )}
    </div>
  );
};
