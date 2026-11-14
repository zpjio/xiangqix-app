import React from 'react';
import { MoveRecord } from '../types/xiangqi';

interface EvalGraphProps {
  moves: MoveRecord[];
  activePly: number;
  onSelectPly: (ply: number) => void;
}

export const EvalGraph: React.FC<EvalGraphProps> = ({ moves, activePly, onSelectPly }) => {
  if (moves.length === 0) {
    return (
      <div className="h-24 flex items-center justify-center text-xs xq-text-muted border rounded-xl" style={{ borderColor: 'var(--xq-border-subtle)' }}>
        尚无着法记录，落子或载入棋谱后即可查看胜率走势
      </div>
    );
  }

  const W = 360;
  const H = 96;
  const padX = 8;
  const padY = 10;
  const innerW = W - padX * 2;
  const innerH = H - padY * 2;

  const points = [
    { ply: 0, winRateRed: 50 },
    ...moves.map((m) => ({
      ply: m.ply,
      winRateRed: m.winRateRed ?? (m.evalAfter !== undefined ? Math.max(2, Math.min(98, Math.round(100 / (1 + Math.exp(-m.evalAfter / 330))))) : 50),
    })),
  ];

  const getX = (idx: number) => padX + (points.length === 1 ? innerW / 2 : (idx / (points.length - 1)) * innerW);
  const getY = (wr: number) => padY + ((100 - wr) / 100) * innerH;

  const linePath = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(pt.winRateRed).toFixed(1)}`)
    .join(' ');

  const midY = padY + innerH * 0.5;
  const areaPath = `${linePath} L ${getX(points.length - 1).toFixed(1)} ${midY.toFixed(1)} L ${getX(0).toFixed(1)} ${midY.toFixed(1)} Z`;

  const activeIdx = Math.min(Math.max(0, activePly), points.length - 1);
  const activePt = points[activeIdx];

  return (
    <div className="w-full rounded-xl border p-2 xq-elevated">
      <div className="flex items-center justify-between text-[11px] xq-text-muted mb-1 px-1">
        <span>局势胜率走势（点击节点跳转）</span>
        <span className="font-mono-tabular">第 {activePt.ply} 手 · 红 {activePt.winRateRed}%</span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-24 cursor-pointer touch-manipulation"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          const targetIdx = Math.round(ratio * (points.length - 1));
          onSelectPly(points[targetIdx].ply);
        }}
        role="img"
        aria-label="对局胜率走势折线图"
      >
        <line x1={padX} y1={midY} x2={W - padX} y2={midY} stroke="var(--xq-border-strong)" strokeDasharray="4 4" strokeWidth="1" />
        <path d={areaPath} fill="var(--xq-eval-red)" fillOpacity="0.16" />
        <path d={linePath} fill="none" stroke="var(--xq-eval-red)" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />

        {points.map((pt, idx) => {
          const move = idx > 0 ? moves[idx - 1] : null;
          const isBlunderOrMistake = move?.quality === 'blunder' || move?.quality === 'mistake';
          if (!isBlunderOrMistake && idx !== activeIdx) return null;
          return (
            <circle
              key={pt.ply}
              cx={getX(idx)}
              cy={getY(pt.winRateRed)}
              r={idx === activeIdx ? 4.2 : 3}
              fill={idx === activeIdx ? 'var(--xq-accent-gold)' : 'var(--xq-badge-blunder)'}
              stroke="var(--xq-bg-elevated)"
              strokeWidth="1.5"
            />
          );
        })}
      </svg>
    </div>
  );
};
