import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Compass, ImageDown, RefreshCw, Sparkles, Swords, X } from 'lucide-react';
import {
  applyQuizAnswersToProfile,
  getChessMbtiArchetype,
  MBTI_QUIZ_SCENARIOS,
  MbtiQuizOption,
} from '../data/chessMbti';
import { getRankForElo } from '../data/rankSystem';
import { ChessStyleProfile, RankProfile } from '../types/xiangqi';
import { shareOrDownloadMbtiCard } from '../utils/shareCardCanvas';

interface ChessStyleModalProps {
  open: boolean;
  styleProfile: ChessStyleProfile;
  rankProfile: RankProfile;
  onUpdateStyleProfile: (next: ChessStyleProfile) => void;
  onClose: () => void;
}

export const ChessStyleModal: React.FC<ChessStyleModalProps> = ({
  open,
  styleProfile,
  rankProfile,
  onUpdateStyleProfile,
  onClose,
}) => {
  const needsColdStartQuiz = !styleProfile.quizCompleted && styleProfile.gamesSampled < 3;
  const [mode, setMode] = useState<'profile' | 'quiz'>(needsColdStartQuiz ? 'quiz' : 'profile');
  const [quizIndex, setQuizIndex] = useState(0);
  const [selectedOptions, setSelectedOptions] = useState<MbtiQuizOption[]>([]);
  const [exporting, setExporting] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const prevOpenRef = useRef(false);

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setQuizIndex(0);
      setSelectedOptions([]);
      setShareNote(null);
      setMode(!styleProfile.quizCompleted && styleProfile.gamesSampled < 3 ? 'quiz' : 'profile');
    }
    prevOpenRef.current = open;
  }, [open, styleProfile.quizCompleted, styleProfile.gamesSampled]);

  const archetype = useMemo(() => getChessMbtiArchetype(styleProfile), [styleProfile]);
  const rankName = useMemo(() => getRankForElo(rankProfile.elo).current.name, [rankProfile.elo]);

  if (!open) return null;

  const startQuiz = () => {
    setQuizIndex(0);
    setSelectedOptions([]);
    setShareNote(null);
    setMode('quiz');
  };

  const handleAnswer = (opt: MbtiQuizOption) => {
    const nextList = [...selectedOptions, opt];
    if (quizIndex + 1 < MBTI_QUIZ_SCENARIOS.length) {
      setSelectedOptions(nextList);
      setQuizIndex(quizIndex + 1);
    } else {
      const updated = applyQuizAnswersToProfile(styleProfile, nextList);
      onUpdateStyleProfile(updated);
      setMode('profile');
      setShareNote('已为你生成专属棋风人格画像！随着对弈还会持续动态进化。');
    }
  };

  const handleExportCard = async () => {
    if (exporting) return;
    setExporting(true);
    setShareNote(null);
    try {
      const outcome = await shareOrDownloadMbtiCard({
        code: archetype.code,
        title: archetype.title,
        badge: archetype.badge,
        tagline: archetype.tagline,
        description: archetype.description,
        strength: archetype.strength,
        blindspot: archetype.blindspot,
        soulmate: archetype.soulmate,
        nemesis: archetype.nemesis,
        axes: styleProfile.axes,
        rankName,
        elo: rankProfile.elo,
        gamesSampled: styleProfile.gamesSampled,
      });
      setShareNote(outcome === 'shared' ? '已调起系统分享棋风人格卡' : '高清宣纸棋风名片已保存至本地');
    } catch {
      setShareNote('名片生成失败，请稍后重试');
    } finally {
      setExporting(false);
    }
  };

  const dimensionRows = [
    {
      left: 'A 猛攻型',
      right: 'D 稳守型',
      val: styleProfile.axes.aggression,
      color: 'var(--xq-eval-red)',
    },
    {
      left: 'T 杀伐型',
      right: 'S 阵地型',
      val: styleProfile.axes.tactical,
      color: 'var(--xq-accent-gold)',
    },
    {
      left: 'R 奇袭型',
      right: 'C 精密型',
      val: styleProfile.axes.risk,
      color: 'var(--xq-accent-azure)',
    },
    {
      left: 'F 闪电型',
      right: 'M 深思型',
      val: styleProfile.axes.pace,
      color: 'var(--xq-accent-jade)',
    },
  ];

  const currentQ = MBTI_QUIZ_SCENARIOS[quizIndex];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{ backgroundColor: 'var(--xq-bg-backdrop)' }}
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border p-5 shadow-2xl max-h-[88vh] overflow-y-auto xq-elevated"
        style={{ borderColor: 'var(--xq-border-strong)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 rounded-full mx-auto mb-3 sm:hidden" style={{ backgroundColor: 'var(--xq-border-strong)' }} />

        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Compass className="w-5 h-5" style={{ color: 'var(--xq-accent-gold)' }} />
            <h2 className="text-base font-bold font-serif-sc xq-text-primary">棋风 MBTI 人格画像</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭棋风画像"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center xq-btn-secondary cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {mode === 'quiz' ? (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between text-xs xq-text-muted">
              <span>情景快测 · 30 秒解锁你的象棋人格</span>
              <span className="font-mono-tabular font-semibold xq-text-primary">
                {quizIndex + 1} / {MBTI_QUIZ_SCENARIOS.length}
              </span>
            </div>

            <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--xq-bg-hover)' }}>
              <div
                className="h-full rounded-full transition-all duration-200"
                style={{
                  width: `${((quizIndex + 1) / MBTI_QUIZ_SCENARIOS.length) * 100}%`,
                  backgroundColor: 'var(--xq-accent-gold)',
                }}
              />
            </div>

            <div className="p-4 rounded-2xl border xq-surface" style={{ borderColor: 'var(--xq-border-subtle)' }}>
              <div className="text-[11px] xq-text-muted mb-1">{currentQ.sceneHint}</div>
              <h3 className="text-base font-bold font-serif-sc xq-text-primary leading-snug">
                {currentQ.question}
              </h3>
            </div>

            <div className="flex flex-col gap-2.5">
              {currentQ.options.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleAnswer(opt)}
                  className="w-full text-left p-4 rounded-2xl border xq-surface hover:border-[var(--xq-accent-gold)] transition-colors cursor-pointer flex items-center justify-between gap-3"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold xq-text-primary">{opt.label}</div>
                    <div className="text-xs xq-text-secondary mt-1">{opt.subtext}</div>
                  </div>
                  <ArrowRight className="w-4 h-4 shrink-0 xq-text-muted" />
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              {quizIndex > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedOptions((prev) => prev.slice(0, -1));
                    setQuizIndex((i) => Math.max(0, i - 1));
                  }}
                  className="text-xs xq-text-muted hover:text-[var(--xq-text-primary)] py-1 flex items-center gap-1 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>上一题</span>
                </button>
              ) : (
                <span />
              )}

              {(styleProfile.quizCompleted || styleProfile.gamesSampled > 0) && (
                <button
                  type="button"
                  onClick={() => setMode('profile')}
                  className="text-xs xq-text-muted hover:text-[var(--xq-text-primary)] py-1 cursor-pointer"
                >
                  跳过测试，直接查看当前画像
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {/* 人格主卡 */}
            <div
              className="p-4 rounded-2xl border xq-surface flex flex-col gap-2.5"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] xq-text-muted">
                    {archetype.badge}
                    {' · '}
                    {styleProfile.gamesSampled > 0
                      ? `已融合 ${styleProfile.gamesSampled} 局实战`
                      : '情景快测结果'}
                  </div>
                  <h3 className="text-2xl font-bold font-serif-sc xq-text-primary mt-1">
                    {archetype.title}
                  </h3>
                  <div className="text-xs font-semibold mt-0.5" style={{ color: 'var(--xq-accent-crimson)' }}>
                    「{archetype.tagline}」
                  </div>
                </div>
                <div
                  className="px-3 py-2 rounded-xl font-mono-tabular font-bold text-lg tracking-wider shrink-0"
                  style={{ backgroundColor: 'var(--xq-eval-red)', color: '#FAF6EE' }}
                >
                  {archetype.code}
                </div>
              </div>

              <p className="text-xs xq-text-secondary leading-relaxed">{archetype.description}</p>
            </div>

            {/* 四维进度图 */}
            <div
              className="p-4 rounded-2xl border xq-surface flex flex-col gap-3"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            >
              <div className="text-xs font-semibold xq-text-primary">四维棋风分布</div>
              {dimensionRows.map((d) => {
                const isLeft = d.val >= 50;
                const dominantPct = isLeft ? d.val : 100 - d.val;
                return (
                  <div key={d.left} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className={isLeft ? 'font-bold xq-text-primary' : 'xq-text-muted'}>{d.left}</span>
                      <span className="font-mono-tabular text-[11px] font-semibold xq-text-secondary">
                        {isLeft ? d.left.slice(0, 1) : d.right.slice(0, 1)} {dominantPct}%
                      </span>
                      <span className={!isLeft ? 'font-bold xq-text-primary' : 'xq-text-muted'}>{d.right}</span>
                    </div>
                    <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--xq-bg-hover)' }}>
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{ width: `${d.val}%`, backgroundColor: d.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 优势 / 易踩坑 / 搭档与天敌 */}
            <div
              className="p-4 rounded-2xl border xq-surface flex flex-col gap-3 text-xs"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            >
              <div>
                <div className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--xq-accent-jade)' }}>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>杀手锏</span>
                </div>
                <p className="xq-text-secondary mt-1 leading-relaxed">{archetype.strength}</p>
              </div>
              <div className="pt-2 border-t" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                <div className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--xq-accent-amber)' }}>
                  <Swords className="w-3.5 h-3.5" />
                  <span>易踩坑点</span>
                </div>
                <p className="xq-text-secondary mt-1 leading-relaxed">{archetype.blindspot}</p>
              </div>
              <div
                className="pt-2 border-t grid grid-cols-2 gap-3"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div>
                  <div className="text-[11px] xq-text-muted">最佳搭档棋风</div>
                  <div className="font-serif-sc font-bold mt-0.5" style={{ color: 'var(--xq-accent-jade)' }}>
                    {archetype.soulmate}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] xq-text-muted">宿命天敌棋风</div>
                  <div className="font-serif-sc font-bold mt-0.5" style={{ color: 'var(--xq-eval-red)' }}>
                    {archetype.nemesis}
                  </div>
                </div>
              </div>
            </div>

            {shareNote && (
              <div
                className="px-3 py-2 rounded-xl border text-xs xq-text-primary text-center"
                style={{ borderColor: 'var(--xq-accent-gold)', backgroundColor: 'var(--xq-bg-surface)' }}
              >
                {shareNote}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={startQuiz}
                className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>重新快测</span>
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={handleExportCard}
                className="min-h-[44px] px-3 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <ImageDown className="w-4 h-4" />
                <span>{exporting ? '生成中…' : '保存棋风名片'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
