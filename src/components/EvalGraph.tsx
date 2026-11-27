import React, { useCallback, useMemo, useRef } from 'react';
import { MoveRecord } from '../types/xiangqi';

interface EvalGraphProps {
  moves: MoveRecord[];
  activePly: number;
  onSelectPly: (ply: number) => void;
}

const W = 360;
const H = 96;
const padX = 8;
const padY = 10;
const innerW = W - padX * 2;
const innerH = H - padY * 2;
const midY = padY + innerH * 0.5;

export const EvalGraph: React.FC<EvalGraphProps> = React.memo(({ moves, activePly, onSelectPly }) => {
  const draggingRef = useRef(false);

  const points = useMemo(
    () => [
      { ply: 0, winRateRed: 50 },
      ...moves.map((m) => ({
        ply: m.ply,
        winRateRed:
          m.winRateRed ??
          (m.evalAfter !== undefined
            ? Math.max(2, Math.min(98, Math.round(100 / (1 + Math.exp(-m.evalAfter / 330)))))
            : 50),
      })),
    ],
    [moves]
  );

  const getX = useCallback(
    (idx: number) => padX + (points.length <= 1 ? innerW / 2 : (idx / (points.length - 1)) * innerW),
    [points.length]
  );
  const getY = useCallback((wr: number) => padY + ((100 - wr) / 100) * innerH, []);

  const { linePath, areaPath } = useMemo(() => {
    const lp = points
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(pt.winRateRed).toFixed(1)}`)
      .join(' ');
    const ap = `${lp} L ${getX(points.length - 1).toFixed(1)} ${midY.toFixed(1)} L ${getX(0).toFixed(1)} ${midY.toFixed(1)} Z`;
    return { linePath: lp, areaPath: ap };
  }, [points, getX, getY]);

  const scrubFromEvent = useCallback(
    (svgEl: SVGSVGElement, clientX: number) => {
      if (points.length === 0) return;
      const rect = svgEl.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const targetIdx = Math.round(ratio * (points.length - 1));
      const targetPly = points[targetIdx]?.ply ?? 0;
      if (targetPly !== activePly) {
        onSelectPly(targetPly);
      }
    },
    [points, activePly, onSelectPly]
  );

  if (moves.length === 0) {
    return (
      <div className="h-24 flex items-center justify-center text-xs xq-text-muted rounded-xl xq-elevated">
        尚无着法记录，落子或载入棋谱后即可查看胜率走势
      </div>
    );
  }

  const activeIdx = Math.min(Math.max(0, activePly), points.length - 1);
  const activePt = points[activeIdx];
  const activeX = getX(activeIdx);

  return (
    <div className="w-full rounded-xl p-2.5 xq-elevated select-none">
      <div className="flex items-center justify-between text-[11px] xq-text-muted mb-1 px-0.5">
        <span>局势胜率曲线（按住左右拖动快进）</span>
        <span className="font-mono-tabular">第 {activePt.ply} 手 · 红 {activePt.winRateRed}%</span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-24 cursor-ew-resize touch-none"
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          scrubFromEvent(e.currentTarget, e.clientX);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          scrubFromEvent(e.currentTarget, e.clientX);
        }}
        onPointerUp={(e) => {
          if (!draggingRef.current) return;
          draggingRef.current = false;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
        role="img"
        aria-label="对局胜率走势折线图"
      >
        <line x1={padX} y1={midY} x2={W - padX} y2={midY} stroke="var(--xq-border-strong)" strokeDasharray="4 4" strokeWidth="1" />
        <path d={areaPath} fill="var(--xq-eval-red)" fillOpacity="0.15" />
        <path d={linePath} fill="none" stroke="var(--xq-eval-red)" strokeWidth="2.1" strokeLinejoin="round" strokeLinecap="round" />

        {/* 当前手数游标竖丝线 */}
        <line
          x1={activeX}
          y1={padY - 2}
          x2={activeX}
          y2={H - padY + 2}
          stroke="var(--xq-accent-gold)"
          strokeOpacity="0.45"
          strokeWidth="1.2"
        />

        {points.map((pt, idx) => {
          const move = idx > 0 ? moves[idx - 1] : null;
          const isBlunderOrMistake = move?.quality === 'blunder' || move?.quality === 'mistake';
          const isBrilliant = move?.quality === 'brilliant';
          if (!isBlunderOrMistake && !isBrilliant && idx !== activeIdx) return null;
          const fill =
            idx === activeIdx
              ? 'var(--xq-accent-gold)'
              : isBrilliant
              ? 'var(--xq-badge-best)'
              : 'var(--xq-badge-blunder)';
          return (
            <circle
              key={pt.ply}
              cx={getX(idx)}
              cy={getY(pt.winRateRed)}
              r={idx === activeIdx ? 4.5 : 3}
              fill={fill}
              stroke="var(--xq-bg-elevated)"
              strokeWidth="1.5"
            />
          );
        })}
      </svg>
    </div>
  );
});
