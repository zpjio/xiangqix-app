import React from 'react';

interface EvalBarProps {
  winRateRed: number; // 0..100
  scoreCp: number;
  mateIn?: number | null;
  depth?: number;
  isEvaluating?: boolean;
  flipped?: boolean;
}

export const EvalBar: React.FC<EvalBarProps> = ({
  winRateRed,
  scoreCp,
  mateIn,
  depth,
  isEvaluating = false,
  flipped = false,
}) => {
  const clampedRed = Math.max(2, Math.min(98, winRateRed));

  const formatScore = () => {
    if (mateIn !== null && mateIn !== undefined) {
      if (mateIn === 0) return scoreCp >= 0 ? '红胜' : '黑胜';
      return scoreCp >= 0 ? `红${mateIn}步杀` : `黑${mateIn}步杀`;
    }
    const pawns = (scoreCp / 100).toFixed(2);
    if (scoreCp > 15) return `红优 +${pawns}`;
    if (scoreCp < -15) return `黑优 ${pawns}`;
    return `均势 ${Number(pawns) >= 0 ? '+' : ''}${pawns}`;
  };

  return (
    <div className="w-full max-w-[540px] mx-auto flex flex-col gap-0.5 sm:gap-1">
      <div className="flex items-center justify-between text-[11px] sm:text-xs px-0.5 leading-tight">
        <div className="flex items-center gap-1.5 sm:gap-2 font-medium">
          <span style={{ color: 'var(--xq-eval-red)' }} className="font-mono-tabular font-semibold">
            红 {clampedRed}%
          </span>
          <span className="xq-text-muted" aria-hidden="true">·</span>
          <span className="font-mono-tabular font-semibold xq-text-primary">{formatScore()}</span>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2 xq-text-muted text-[11px] font-mono-tabular">
          {isEvaluating ? (
            <span>算路中…</span>
          ) : depth ? (
            <span>深度 {depth} 层</span>
          ) : (
            <span>本地引擎就绪</span>
          )}
          <span aria-hidden="true">·</span>
          <span>黑 {100 - clampedRed}%</span>
        </div>
      </div>

      <div
        className="relative h-2 sm:h-2.5 w-full rounded-full overflow-hidden flex border"
        style={{ borderColor: 'var(--xq-border-strong)', backgroundColor: 'var(--xq-eval-black)' }}
        role="progressbar"
        aria-valuenow={clampedRed}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`红方胜率 ${clampedRed}%`}
      >
        {!flipped ? (
          <div
            className="h-full transition-[width] duration-300 ease-out"
            style={{ width: `${clampedRed}%`, backgroundColor: 'var(--xq-eval-red)' }}
          />
        ) : (
          <div
            className="h-full ml-auto transition-[width] duration-300 ease-out"
            style={{ width: `${clampedRed}%`, backgroundColor: 'var(--xq-eval-red)' }}
          />
        )}
        <span
          className="absolute top-0 bottom-0 left-1/2 w-[1.5px] -translate-x-1/2 bg-white/55 pointer-events-none"
          aria-hidden="true"
        />
      </div>
    </div>
  );
};
