import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  getXiangqiTheme,
  resolveFontScheme,
  resolveXiangqiThemeId,
  XiangqiThemeConfig,
} from '../data/xiangqiThemes';
import {
  BoardEffectsLevel,
  BoardMaterial,
  Camp,
  Piece,
  PieceCraftStyle,
  XiangqiFontScheme,
  XiangqiThemeId,
} from '../types/xiangqi';
import { playPieceLiftSound, unlockAudioContext } from '../utils/soundEffects';
import { BoardMatrix, FoulWarningInfo, iccsToCoords, PIECE_LABELS } from '../utils/xiangqiRules';
import { XiangqiPiece } from './XiangqiPiece';

export interface BoardArrow {
  iccs: string;
  color: string;
  label?: string;
  dashed?: boolean;
}

export interface BoardMoveEffect {
  id: number;
  row: number;
  col: number;
  isCapture: boolean;
  isCheck: boolean;
  capturedPiece?: Piece | null;
  camp?: Camp;
}

export interface SealStampInfo {
  text: string;
  tone: 'red' | 'black' | 'draw';
  variant?: 'standard' | 'mate';
  subtitle?: string;
}

interface XiangqiBoardProps {
  board: BoardMatrix;
  flipped: boolean;
  craftStyle?: PieceCraftStyle;
  boardMaterial?: BoardMaterial;
  themeId?: XiangqiThemeId;
  fontScheme?: XiangqiFontScheme;
  useTraditionalChar?: boolean;
  /** full: 对弈与特训（含尘粒、朱印弹字与微震）；light: 拆棋复盘与摆局（仅轻动效） */
  effectsLevel?: BoardEffectsLevel;
  soundEnabled?: boolean;
  showCoordinates: boolean;
  selectedSquare: { row: number; col: number } | null;
  legalTargets: { toRow: number; toCol: number }[];
  lastMove: { fromRow: number; fromCol: number; toRow: number; toCol: number } | null;
  hintSquare?: { row: number; col: number } | null;
  arrows?: BoardArrow[];
  moveEffect?: BoardMoveEffect | null;
  inkEffectsEnabled?: boolean;
  inCheckCamp?: 'red' | 'black' | null;
  sandboxActive?: boolean;
  foulWarningTargets?: Map<string, FoulWarningInfo>;
  pendingConfirmTarget?: { row: number; col: number } | null;
  sealStamp?: SealStampInfo | null;
  onDismissSeal?: () => void;
  setupMode?: boolean;
  setupAllowedTargets?: Set<string>;
  canDragPiece?: (piece: Piece) => boolean;
  getLegalTargetsForDrag?: (row: number, col: number) => { toRow: number; toCol: number }[];
  onDropMove?: (fromRow: number, fromCol: number, toRow: number, toCol: number) => void;
  onIllegalDrop?: (fromRow: number, fromCol: number, toRow: number, toCol: number) => void;
  onSquareClick: (row: number, col: number) => void;
  radarThreatSquares?: { row: number; col: number; reason: string; severity: 'high' | 'medium' }[];
  radarUnsafeTargets?: Map<string, { reason: string }>;
  radarCaptureTargets?: Map<string, 'free' | 'good' | 'trade' | 'risky'>;
  blockedHintSquare?: { row: number; col: number; blockerPos?: { row: number; col: number }; label: string } | null;
  blindfoldMode?: 'none' | 'hide-pieces';
  onSwipeStep?: (dir: 'prev' | 'next') => void;
}

// 与 xiangqix-craft 严格同步的紧凑九路十线坐标网格
const STEP = 98;
const OFFSET_X = 54;
const VIEW_W = OFFSET_X * 2 + STEP * 8; // 892
const PIECE_DIAMETER = 88;

const FIDUCIAL_POSITIONS: [number, number][] = [
  [2, 1], [2, 7],
  [3, 0], [3, 2], [3, 4], [3, 6], [3, 8],
  [6, 0], [6, 2], [6, 4], [6, 6], [6, 8],
  [7, 1], [7, 7],
];

const RED_ROAD_NUMERALS = ['九', '八', '七', '六', '五', '四', '三', '二', '一'];
const BLACK_ROAD_NUMERALS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const ROWS_10 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
const COLS_9 = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;

function colToX(col: number, flipped: boolean): number {
  return OFFSET_X + (flipped ? 8 - col : col) * STEP;
}

function rowToY(row: number, flipped: boolean, offsetY: number): number {
  return offsetY + (flipped ? 9 - row : row) * STEP;
}

/** 生成四隅 L 形折角框 SVG 路径（与 xiangqix-craft 严格一致） */
function buildCornerBracketsPath(cx: number, cy: number, r: number, arm: number): string {
  return [
    `M ${cx - r} ${cy - r + arm} L ${cx - r} ${cy - r} L ${cx - r + arm} ${cy - r}`,
    `M ${cx + r - arm} ${cy - r} L ${cx + r} ${cy - r} L ${cx + r} ${cy - r + arm}`,
    `M ${cx - r} ${cy + r - arm} L ${cx - r} ${cy + r} L ${cx - r + arm} ${cy + r}`,
    `M ${cx + r - arm} ${cy + r} L ${cx + r} ${cy + r} L ${cx + r} ${cy + r - arm}`,
  ].join(' ');
}

/** 落子尘粒与冲击波纹（严格同步 xiangqix-craft ImpactDustBurst） */
const ImpactDustBurst: React.FC<{
  camp: Camp;
  isCapture: boolean;
  effectId: number;
}> = ({ camp, isCapture, effectId }) => {
  const particleCount = isCapture ? 14 : 10;
  const particles = Array.from({ length: particleCount }, (_, idx) => {
    const baseAngle = (idx / particleCount) * Math.PI * 2;
    const jitter = ((effectId * 17 + idx * 31) % 100) / 100 - 0.5;
    const angle = baseAngle + jitter * 0.42;
    const dist = (isCapture ? 34 : 25) + ((effectId + idx * 13) % 16);
    const tx = `${Math.round(Math.cos(angle) * dist)}px`;
    const ty = `${Math.round(Math.sin(angle) * dist)}px`;
    const rot = `${Math.round((idx * 47 + effectId * 23) % 360)}deg`;
    const dur = `${(isCapture ? 460 : 380) + (idx % 4) * 55}ms`;
    const scale = isCapture ? 1.15 : 0.92;
    const isWoodSplinter = idx % 3 === 0;
    let colorClass = 'bg-[#D9C09A]';
    if (camp === 'red' && idx % 2 === 1) {
      colorClass = 'bg-[#C8372D]';
    } else if (camp === 'black' && idx % 2 === 1) {
      colorClass = 'bg-[#D4AF37]';
    } else if (isCapture && idx % 4 === 1) {
      colorClass = 'bg-[#E85D4A]';
    }
    return {
      key: `dust-${effectId}-${idx}`,
      isWoodSplinter,
      colorClass,
      style: {
        '--tx': tx,
        '--ty': ty,
        '--rot': rot,
        '--dur': dur,
        '--scale': scale,
        animationDelay: `${(idx % 4) * 12}ms`,
      } as React.CSSProperties,
    };
  });

  return (
    <div
      key={`burst-${effectId}`}
      className="absolute inset-0 pointer-events-none flex items-center justify-center z-20"
      aria-hidden="true"
    >
      <span
        className={`absolute w-10 h-10 rounded-full border xq-animate-ring ${
          isCapture
            ? 'border-[#C8372D]/85 shadow-[0_0_10px_rgba(200,55,45,0.45)]'
            : camp === 'red'
            ? 'border-[#A62626]/65'
            : 'border-[#D4AF37]/65'
        }`}
      />
      {particles.map((p) => (
        <span
          key={p.key}
          style={p.style}
          className={`absolute xq-animate-dust ${p.colorClass} ${
            p.isWoodSplinter
              ? 'w-1.5 h-0.5 rounded-[1px] shadow-[0_0_2px_rgba(0,0,0,0.6)]'
              : 'w-1 h-1 rounded-full shadow-[0_0_3px_rgba(200,55,45,0.4)]'
          }`}
        />
      ))}
    </div>
  );
};

/** 吃子 / 将军水墨朱印弹字覆层（pointer-events-none，严格同步 xiangqix-craft） */
const CombatSealOverlay: React.FC<{
  type: 'capture' | 'check';
  effectId: number;
  targetRow: number;
  targetCol: number;
  camp?: Camp;
  flipped: boolean;
  useTraditionalChar: boolean;
  offsetY: number;
  viewH: number;
}> = ({ type, effectId, targetRow, targetCol, camp, flipped, useTraditionalChar, offsetY, viewH }) => {
  if (type === 'capture') {
    const leftPct = Math.min(88, Math.max(12, (colToX(targetCol, flipped) / VIEW_W) * 100));
    const topPct = Math.min(88, Math.max(14, (rowToY(targetRow, flipped, offsetY) / viewH) * 100));
    return (
      <div
        key={`combat-capture-${effectId}`}
        style={{ left: `${leftPct}%`, top: `${topPct}%` }}
        className="absolute z-40 pointer-events-none xq-animate-capture-seal"
        aria-live="polite"
      >
        <div className="relative flex items-center justify-center">
          <span
            aria-hidden="true"
            className="absolute w-12 h-12 sm:w-14 sm:h-14 rounded-full border border-[#A62626]/55 bg-[#1B120E]/20 xq-animate-ink-ripple"
          />
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-[5px] bg-[#9E2424]/95 border border-[#F4EFE6]/85 shadow-[0_8px_18px_rgba(12,5,3,0.72)] flex items-center justify-center p-0.5">
            <div className="w-full h-full rounded-[3px] border border-[#F4EFE6]/60 flex items-center justify-center">
              <span className="xq-font-calligraphy text-xl sm:text-2xl text-[#F7F1E4] leading-none">
                吃
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const mainText = useTraditionalChar ? '將軍' : '将军';
  const subText = camp === 'red' ? '红方叫将' : camp === 'black' ? '黑方叫将' : '叫将施压';

  return (
    <div
      key={`combat-check-${effectId}`}
      className="absolute inset-0 z-40 pointer-events-none flex items-center justify-center px-4"
      aria-live="assertive"
    >
      <span
        aria-hidden="true"
        className="absolute w-24 h-24 sm:w-32 sm:h-32 rounded-full border border-[#B83227]/60 bg-[#120A08]/20 xq-animate-ink-ripple"
      />
      <div className="relative w-full max-w-[300px] sm:max-w-[360px] py-3 sm:py-4 flex flex-col items-center justify-center xq-animate-banner-check">
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-16 sm:h-20 bg-gradient-to-r from-transparent via-[#160D0A]/86 to-transparent border-y border-[#B83227]/40"
        />
        <div className="relative flex items-center gap-2.5 sm:gap-3.5 px-5 sm:px-7 py-2 sm:py-2.5 rounded-md border border-[#F4EFE6]/70 bg-[#9E2424]/92 shadow-[0_12px_28px_rgba(0,0,0,0.78)]">
          <span aria-hidden="true" className="w-0.5 h-7 sm:h-9 rounded-full bg-[#F4EFE6]/55" />
          <span className="xq-font-calligraphy tracking-[0.26em] pl-[0.26em] leading-none text-3xl sm:text-4xl text-[#F8F1E3] drop-shadow-[0_2px_4px_rgba(0,0,0,0.65)]">
            {mainText}
          </span>
          <span aria-hidden="true" className="w-0.5 h-7 sm:h-9 rounded-full bg-[#F4EFE6]/55" />
        </div>
        <span className="relative mt-1.5 text-xs sm:text-sm font-semibold tracking-[0.24em] pl-[0.24em] text-[#F2DEC0]">
          {subText}
        </span>
      </div>
    </div>
  );
};

const BoardStaticSvgLayer: React.FC<{
  boardTheme: XiangqiThemeConfig['board'];
  flipped: boolean;
  showCoordinates: boolean;
  useTraditionalChar: boolean;
  offsetY: number;
  viewH: number;
  uid: string;
}> = React.memo(({ boardTheme, flipped, showCoordinates, useTraditionalChar, offsetY, viewH, uid }) => {
  const surfaceGradId = `xq-surface-${uid}`;
  const paperGrainId = `xq-grain-${uid}`;
  const riverWaveId = `xq-river-${uid}`;

  const topCoords = flipped ? [...RED_ROAD_NUMERALS].reverse() : BLACK_ROAD_NUMERALS;
  const bottomCoords = flipped ? [...BLACK_ROAD_NUMERALS].reverse() : RED_ROAD_NUMERALS;

  const renderFiducialMark = (row: number, col: number) => {
    const cx = OFFSET_X + col * STEP;
    const cy = offsetY + row * STEP;
    const gap = 7;
    const len = 16;
    const paths: string[] = [];
    if (col > 0) {
      paths.push(`M ${cx - gap - len} ${cy - gap} L ${cx - gap} ${cy - gap} L ${cx - gap} ${cy - gap - len}`);
      paths.push(`M ${cx - gap - len} ${cy + gap} L ${cx - gap} ${cy + gap} L ${cx - gap} ${cy + gap + len}`);
    }
    if (col < 8) {
      paths.push(`M ${cx + gap + len} ${cy - gap} L ${cx + gap} ${cy - gap} L ${cx + gap} ${cy - gap - len}`);
      paths.push(`M ${cx + gap + len} ${cy + gap} L ${cx + gap} ${cy + gap} L ${cx + gap} ${cy + gap + len}`);
    }
    return (
      <path
        key={`fiducial-${row}-${col}`}
        d={paths.join(' ')}
        fill="none"
        stroke={boardTheme.inkLine}
        strokeWidth="2"
        strokeOpacity="0.82"
      />
    );
  };

  return (
    <>
      <defs>
        <radialGradient id={surfaceGradId} cx="50%" cy="48%" r="65%">
          <stop offset="0%" stopColor={boardTheme.surfaceStart} />
          <stop offset="65%" stopColor={boardTheme.surfaceMid} />
          <stop offset="100%" stopColor={boardTheme.surfaceEnd} />
        </radialGradient>
        <pattern id={paperGrainId} x="0" y="0" width="48" height="24" patternUnits="userSpaceOnUse">
          <path
            d="M 0 6 H 48 M 0 18 H 48"
            stroke="#5C4028"
            strokeWidth="0.6"
            strokeOpacity="0.035"
          />
        </pattern>
        <pattern id={riverWaveId} x="0" y="0" width="60" height="30" patternUnits="userSpaceOnUse">
          <path
            d="M 0 15 Q 15 5, 30 15 T 60 15"
            fill="none"
            stroke={boardTheme.inkLine}
            strokeWidth="1"
            strokeOpacity="0.1"
          />
        </pattern>
      </defs>

      <rect width={VIEW_W} height={viewH} fill={`url(#${surfaceGradId})`} />
      <rect width={VIEW_W} height={viewH} fill={`url(#${paperGrainId})`} />

      {/* 顶部与底部九路坐标 */}
      {showCoordinates &&
        COLS_9.map((col) => {
          const x = OFFSET_X + col * STEP;
          return (
            <g key={`coord-${col}`}>
              <text
                x={x}
                y={22}
                textAnchor="middle"
                fill={boardTheme.coordText}
                fillOpacity="0.72"
                className="xq-font-serif text-[18px] font-bold"
              >
                {topCoords[col]}
              </text>
              <text
                x={x}
                y={viewH - 8}
                textAnchor="middle"
                fill={boardTheme.coordText}
                fillOpacity="0.78"
                className="xq-font-serif text-[18px] font-bold"
              >
                {bottomCoords[col]}
              </text>
            </g>
          );
        })}

      {/* 外围双层重框 */}
      <rect
        x={OFFSET_X - 10}
        y={offsetY - 10}
        width={STEP * 8 + 20}
        height={STEP * 9 + 20}
        fill="none"
        stroke={boardTheme.inkLine}
        strokeWidth="4.2"
        strokeOpacity="0.9"
      />
      <rect
        x={OFFSET_X}
        y={offsetY}
        width={STEP * 8}
        height={STEP * 9}
        fill="none"
        stroke={boardTheme.inkLine}
        strokeWidth="2.2"
      />

      {/* 楚河汉界水波暗纹 */}
      <rect
        x={OFFSET_X}
        y={offsetY + 4 * STEP}
        width={STEP * 8}
        height={STEP}
        fill={`url(#${riverWaveId})`}
      />

      {/* 十条横线 */}
      {ROWS_10.map((row) => {
        const y = offsetY + row * STEP;
        return (
          <line
            key={`rank-${row}`}
            x1={OFFSET_X}
            y1={y}
            x2={OFFSET_X + 8 * STEP}
            y2={y}
            stroke={boardTheme.inkLine}
            strokeWidth={row === 0 || row === 9 || row === 4 || row === 5 ? '2.5' : '1.8'}
            strokeOpacity="0.88"
          />
        );
      })}

      {/* 九条纵线（中七路在河界断开） */}
      {COLS_9.map((col) => {
        const x = OFFSET_X + col * STEP;
        if (col === 0 || col === 8) {
          return (
            <line
              key={`file-edge-${col}`}
              x1={x}
              y1={offsetY}
              x2={x}
              y2={offsetY + 9 * STEP}
              stroke={boardTheme.inkLine}
              strokeWidth="2.5"
              strokeOpacity="0.9"
            />
          );
        }
        return (
          <g key={`file-inner-${col}`}>
            <line
              x1={x}
              y1={offsetY}
              x2={x}
              y2={offsetY + 4 * STEP}
              stroke={boardTheme.inkLine}
              strokeWidth="1.8"
              strokeOpacity="0.85"
            />
            <line
              x1={x}
              y1={offsetY + 5 * STEP}
              x2={x}
              y2={offsetY + 9 * STEP}
              stroke={boardTheme.inkLine}
              strokeWidth="1.8"
              strokeOpacity="0.85"
            />
          </g>
        );
      })}

      {/* 南北九宫米字斜线 */}
      <g stroke={boardTheme.inkLine} strokeWidth="1.8" strokeDasharray="6 3" strokeOpacity="0.8">
        <line
          x1={OFFSET_X + 3 * STEP}
          y1={offsetY + 0 * STEP}
          x2={OFFSET_X + 5 * STEP}
          y2={offsetY + 2 * STEP}
        />
        <line
          x1={OFFSET_X + 5 * STEP}
          y1={offsetY + 0 * STEP}
          x2={OFFSET_X + 3 * STEP}
          y2={offsetY + 2 * STEP}
        />
        <line
          x1={OFFSET_X + 3 * STEP}
          y1={offsetY + 7 * STEP}
          x2={OFFSET_X + 5 * STEP}
          y2={offsetY + 9 * STEP}
        />
        <line
          x1={OFFSET_X + 5 * STEP}
          y1={offsetY + 7 * STEP}
          x2={OFFSET_X + 3 * STEP}
          y2={offsetY + 9 * STEP}
        />
      </g>

      {/* 九宫中军宝座菱形花饰 */}
      {[1, 8].map((centerRow) => {
        const cx = OFFSET_X + 4 * STEP;
        const cy = offsetY + centerRow * STEP;
        return (
          <polygon
            key={`palace-gem-${centerRow}`}
            points={`${cx},${cy - 8} ${cx + 8},${cy} ${cx},${cy + 8} ${cx - 8},${cy}`}
            fill={boardTheme.inkLine}
            fillOpacity="0.32"
          />
        );
      })}

      {/* 十四星位直角折角标 */}
      {FIDUCIAL_POSITIONS.map(([r, c]) => renderFiducialMark(r, c))}

      {/* 楚河汉界离线书法榜书与朱文印 */}
      <g className="select-none pointer-events-none">
        <text
          x={OFFSET_X + 1.85 * STEP}
          y={offsetY + 4.66 * STEP}
          textAnchor="middle"
          fill={boardTheme.riverText}
          fillOpacity="0.88"
          className="xq-font-calligraphy text-[54px] tracking-[0.26em]"
        >
          {flipped ? (useTraditionalChar ? '漢界' : '汉界') : '楚河'}
        </text>
        <g transform={`translate(${OFFSET_X + 4 * STEP - 18}, ${offsetY + 4.5 * STEP - 18})`}>
          <rect width="36" height="36" rx="3" fill={boardTheme.sealRed} fillOpacity="0.84" />
          <rect
            x="2.5"
            y="2.5"
            width="31"
            height="31"
            fill="none"
            stroke="#F4EFE6"
            strokeWidth="1"
            strokeOpacity="0.72"
          />
          <text
            x="18"
            y="15"
            textAnchor="middle"
            fill="#F4EFE6"
            className="xq-font-serif text-[10px] font-bold"
          >
            {useTraditionalChar ? '觀棋' : '观棋'}
          </text>
          <text
            x="18"
            y="28"
            textAnchor="middle"
            fill="#F4EFE6"
            className="xq-font-serif text-[10px] font-bold"
          >
            {useTraditionalChar ? '不語' : '不语'}
          </text>
        </g>
        <text
          x={OFFSET_X + 6.25 * STEP}
          y={offsetY + 4.66 * STEP}
          textAnchor="middle"
          fill={boardTheme.riverText}
          fillOpacity="0.88"
          className="xq-font-calligraphy text-[54px] tracking-[0.26em]"
        >
          {flipped ? '楚河' : useTraditionalChar ? '漢界' : '汉界'}
        </text>
      </g>
    </>
  );
});

export const XiangqiBoard: React.FC<XiangqiBoardProps> = React.memo(
  ({
    board,
    flipped,
    craftStyle,
    boardMaterial,
    themeId,
    fontScheme,
    useTraditionalChar = true,
    effectsLevel = 'full',
    soundEnabled = true,
    showCoordinates,
    selectedSquare,
    legalTargets,
    lastMove,
    hintSquare,
    arrows = [],
    moveEffect,
    inkEffectsEnabled = true,
    inCheckCamp,
    sandboxActive = false,
    foulWarningTargets,
    pendingConfirmTarget,
    sealStamp,
    onDismissSeal,
    setupMode = false,
    setupAllowedTargets,
    canDragPiece,
    getLegalTargetsForDrag,
    onDropMove,
    onIllegalDrop,
    onSquareClick,
    radarThreatSquares,
    radarUnsafeTargets,
    radarCaptureTargets,
    blockedHintSquare,
    blindfoldMode = 'none',
    onSwipeStep,
  }) => {
    const uid = useId().replace(/:/g, '');
    const resolvedThemeId = resolveXiangqiThemeId(themeId, boardMaterial, craftStyle);
    const theme = getXiangqiTheme(resolvedThemeId);
    const resolvedFontScheme = resolveFontScheme(fontScheme);

    const offsetY = showCoordinates ? 70 : 54;
    const viewH = offsetY * 2 + STEP * 9;
    const pieceWidthPct = (PIECE_DIAMETER / VIEW_W) * 100;
    const pieceHeightPct = (PIECE_DIAMETER / viewH) * 100;
    const isFullEffects = effectsLevel === 'full' && inkEffectsEnabled;

    const boardInnerRef = useRef<HTMLDivElement | null>(null);
    const dragGhostRef = useRef<HTMLDivElement | null>(null);
    const dragPosRef = useRef<{ xPct: number; yPct: number }>({ xPct: 50, yPct: 50 });
    const suppressNextClickRef = useRef(false);
    const swipeTrackRef = useRef<{ startX: number; startY: number; startTime: number } | null>(null);
    const prevSelectedKeyRef = useRef<string>('');
    const [shakeClass, setShakeClass] = useState<string>('');
    const [landEffect, setLandEffect] = useState<{
      id: number;
      row: number;
      col: number;
      camp: Camp;
      isCapture: boolean;
    } | null>(null);
    const landSeqRef = useRef(0);
    const prevLastMoveKeyRef = useRef<string>('');

    // 选中新棋子时触发轻柔提子离案木纹微响
    useEffect(() => {
      if (!selectedSquare) {
        prevSelectedKeyRef.current = '';
        return;
      }
      const key = `${selectedSquare.row},${selectedSquare.col}`;
      if (key !== prevSelectedKeyRef.current) {
        prevSelectedKeyRef.current = key;
        const picked = board[selectedSquare.row]?.[selectedSquare.col];
        if (picked && soundEnabled && !setupMode) {
          const visualCol = flipped ? 8 - selectedSquare.col : selectedSquare.col;
          playPieceLiftSound(selectedSquare.row, visualCol, true);
        }
      }
    }, [selectedSquare, board, soundEnabled, setupMode, flipped]);

    // 自动追踪落子回弹（覆盖全场景：即使未显式传入 moveEffect 也能优雅回弹）
    useEffect(() => {
      if (!lastMove) {
        prevLastMoveKeyRef.current = '';
        return;
      }
      const key = `${lastMove.fromRow},${lastMove.fromCol}->${lastMove.toRow},${lastMove.toCol}`;
      if (key !== prevLastMoveKeyRef.current) {
        prevLastMoveKeyRef.current = key;
        const landedPiece = board[lastMove.toRow]?.[lastMove.toCol];
        const nextId = moveEffect?.id ?? ++landSeqRef.current;
        setLandEffect({
          id: nextId,
          row: lastMove.toRow,
          col: lastMove.toCol,
          camp: moveEffect?.camp ?? landedPiece?.camp ?? 'red',
          isCapture: Boolean(moveEffect?.isCapture),
        });
      }
    }, [lastMove, board, moveEffect?.id, moveEffect?.isCapture, moveEffect?.camp]);

    // 将军 / 绝杀盘面微震（仅在完整战局特效模式触发，自动复位）
    useEffect(() => {
      if (!isFullEffects) {
        setShakeClass('');
        return;
      }
      if (sealStamp?.variant === 'mate') {
        setShakeClass('');
        const rafId = window.requestAnimationFrame(() => setShakeClass('xq-shake-checkmate'));
        const timer = window.setTimeout(() => setShakeClass(''), 360);
        return () => {
          window.cancelAnimationFrame(rafId);
          window.clearTimeout(timer);
        };
      }
      if (moveEffect?.isCheck) {
        setShakeClass('');
        const rafId = window.requestAnimationFrame(() => setShakeClass('xq-shake-check'));
        const timer = window.setTimeout(() => setShakeClass(''), 280);
        return () => {
          window.cancelAnimationFrame(rafId);
          window.clearTimeout(timer);
        };
      }
    }, [isFullEffects, moveEffect?.id, moveEffect?.isCheck, sealStamp?.variant, sealStamp?.text]);

    const [dragState, setDragState] = useState<{
      piece: Piece;
      fromRow: number;
      fromCol: number;
      xPct: number;
      yPct: number;
      pointerType: string;
      hoverTarget: { row: number; col: number } | null;
      dragLegalTargets: { toRow: number; toCol: number }[];
    } | null>(null);

    const dragCandidateRef = useRef<{
      piece: Piece;
      fromRow: number;
      fromCol: number;
      startX: number;
      startY: number;
      active: boolean;
      lastHoverKey: string;
      dragLegalTargets: { toRow: number; toCol: number }[];
    } | null>(null);

    const dragCallbacksRef = useRef({
      flipped,
      offsetY,
      viewH,
      onDropMove,
      onIllegalDrop,
      onSquareClick,
    });
    dragCallbacksRef.current = { flipped, offsetY, viewH, onDropMove, onIllegalDrop, onSquareClick };

    useEffect(() => {
      const computePos = (clientX: number, clientY: number) => {
        const el = boardInnerRef.current;
        if (!el) return null;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        const { flipped: isFlipped, offsetY: curOffsetY, viewH: curViewH } = dragCallbacksRef.current;
        const xPct = ((clientX - rect.left) / rect.width) * 100;
        const yPct = ((clientY - rect.top) / rect.height) * 100;
        const svgX = (xPct / 100) * VIEW_W;
        const svgY = (yPct / 100) * curViewH;
        const vCol = Math.round((svgX - OFFSET_X) / STEP);
        const vRow = Math.round((svgY - curOffsetY) / STEP);
        const inBounds =
          svgX >= 0 && svgX <= VIEW_W && svgY >= 0 && svgY <= curViewH && vCol >= 0 && vCol <= 8 && vRow >= 0 && vRow <= 9;
        const hoverTarget = inBounds
          ? { row: isFlipped ? 9 - vRow : vRow, col: isFlipped ? 8 - vCol : vCol }
          : null;
        return {
          xPct: Math.max(-4, Math.min(104, xPct)),
          yPct: Math.max(-4, Math.min(104, yPct)),
          hoverTarget,
        };
      };

      const handlePointerMove = (ev: PointerEvent) => {
        const cand = dragCandidateRef.current;
        if (!cand) return;
        const dist = Math.hypot(ev.clientX - cand.startX, ev.clientY - cand.startY);
        if (!cand.active && dist < 8) return;

        const pos = computePos(ev.clientX, ev.clientY);
        if (!pos) return;

        const visualYPct = ev.pointerType === 'touch' ? Math.max(-7.5, pos.yPct - 6.4) : pos.yPct;
        dragPosRef.current = { xPct: pos.xPct, yPct: visualYPct };
        if (dragGhostRef.current) {
          dragGhostRef.current.style.left = `${pos.xPct}%`;
          dragGhostRef.current.style.top = `${visualYPct}%`;
        }

        const hoverKey = pos.hoverTarget ? `${pos.hoverTarget.row},${pos.hoverTarget.col}` : 'none';
        if (!cand.active || cand.lastHoverKey !== hoverKey) {
          cand.active = true;
          cand.lastHoverKey = hoverKey;
          setDragState({
            piece: cand.piece,
            fromRow: cand.fromRow,
            fromCol: cand.fromCol,
            xPct: pos.xPct,
            yPct: visualYPct,
            pointerType: ev.pointerType || 'mouse',
            hoverTarget: pos.hoverTarget,
            dragLegalTargets: cand.dragLegalTargets,
          });
        }
      };

      const handlePointerUp = (ev: PointerEvent) => {
        const cand = dragCandidateRef.current;
        if (!cand) return;
        dragCandidateRef.current = null;

        if (!cand.active) {
          setDragState(null);
          return;
        }

        suppressNextClickRef.current = true;
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 90);

        const pos = computePos(ev.clientX, ev.clientY);
        setDragState(null);

        if (pos?.hoverTarget) {
          const { row, col } = pos.hoverTarget;
          const isLegal = cand.dragLegalTargets.some((t) => t.toRow === row && t.toCol === col);
          if (isLegal && dragCallbacksRef.current.onDropMove) {
            dragCallbacksRef.current.onDropMove(cand.fromRow, cand.fromCol, row, col);
            return;
          }
          if (row === cand.fromRow && col === cand.fromCol) {
            dragCallbacksRef.current.onSquareClick(row, col);
            return;
          }
          if (dragCallbacksRef.current.onIllegalDrop) {
            dragCallbacksRef.current.onIllegalDrop(cand.fromRow, cand.fromCol, row, col);
          }
        }
      };

      window.addEventListener('pointermove', handlePointerMove, { passive: true });
      window.addEventListener('pointerup', handlePointerUp);
      window.addEventListener('pointercancel', handlePointerUp);
      return () => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', handlePointerUp);
        window.removeEventListener('pointercancel', handlePointerUp);
      };
    }, []);

    const legalSet = useMemo(() => {
      const s = new Set<string>();
      const activeTargets = dragState ? dragState.dragLegalTargets : legalTargets;
      for (const t of activeTargets) s.add(`${t.toRow},${t.toCol}`);
      return s;
    }, [legalTargets, dragState]);

    const threatSet = useMemo(() => {
      const map = new Map<string, { reason: string; severity: 'high' | 'medium' }>();
      if (radarThreatSquares) {
        for (const t of radarThreatSquares) {
          map.set(`${t.row},${t.col}`, { reason: t.reason, severity: t.severity });
        }
      }
      return map;
    }, [radarThreatSquares]);

    const pieces = useMemo(() => {
      const list: Piece[] = [];
      for (let r = 0; r < 10; r++) {
        for (let c = 0; c < 9; c++) {
          const p = board[r][c];
          if (p) list.push(p);
        }
      }
      return list;
    }, [board]);

    // 上一手起止四隅折角框 + 带箭头方向轨迹线几何（支持视角翻转）
    const lastMoveGeometry = useMemo(() => {
      if (!lastMove) return null;
      const x1 = colToX(lastMove.fromCol, flipped);
      const y1 = rowToY(lastMove.fromRow, flipped, offsetY);
      const x2 = colToX(lastMove.toCol, flipped);
      const y2 = rowToY(lastMove.toRow, flipped, offsetY);
      const dx = x2 - x1;
      const dy = y2 - y1;
      const dist = Math.hypot(dx, dy);

      let trail: {
        sx: number;
        sy: number;
        ex: number;
        ey: number;
        arrowPoints: string;
      } | null = null;

      if (dist > 44) {
        const ux = dx / dist;
        const uy = dy / dist;
        const startTrim = 26;
        const endTrim = 49;
        if (dist > startTrim + endTrim + 8) {
          const sx = x1 + ux * startTrim;
          const sy = y1 + uy * startTrim;
          const tipX = x2 - ux * endTrim;
          const tipY = y2 - uy * endTrim;
          const headLen = 13;
          const headHalfW = 7;
          const baseX = tipX - ux * headLen;
          const baseY = tipY - uy * headLen;
          const px = -uy * headHalfW;
          const py = ux * headHalfW;
          trail = {
            sx,
            sy,
            ex: baseX,
            ey: baseY,
            arrowPoints: `${tipX},${tipY} ${baseX + px},${baseY + py} ${baseX - px},${baseY - py}`,
          };
        }
      }

      return {
        x1,
        y1,
        x2,
        y2,
        fromBrackets: buildCornerBracketsPath(x1, y1, 29, 11),
        toBrackets: buildCornerBracketsPath(x2, y2, 47, 15),
        trail,
      };
    }, [lastMove, flipped, offsetY]);

    // 统一落点尘粒事件源
    const activeImpact = useMemo(() => {
      if (!isFullEffects || !moveEffect) return null;
      const landedPiece = board[moveEffect.row]?.[moveEffect.col];
      return {
        id: moveEffect.id,
        row: moveEffect.row,
        col: moveEffect.col,
        camp: moveEffect.camp ?? landedPiece?.camp ?? 'red',
        isCapture: moveEffect.isCapture,
      };
    }, [isFullEffects, moveEffect, board]);

    // 吃子 / 将军水墨朱印弹字（避免与绝杀大印重叠）
    const activeCombatOverlay = useMemo(() => {
      if (!isFullEffects || !moveEffect) return null;
      if (sealStamp?.variant === 'mate') return null;
      if (moveEffect.isCheck) {
        const landedPiece = board[moveEffect.row]?.[moveEffect.col];
        return {
          type: 'check' as const,
          id: moveEffect.id,
          row: moveEffect.row,
          col: moveEffect.col,
          camp: moveEffect.camp ?? landedPiece?.camp,
        };
      }
      if (moveEffect.isCapture) {
        const landedPiece = board[moveEffect.row]?.[moveEffect.col];
        return {
          type: 'capture' as const,
          id: moveEffect.id,
          row: moveEffect.row,
          col: moveEffect.col,
          camp: moveEffect.camp ?? landedPiece?.camp,
        };
      }
      return null;
    }, [isFullEffects, moveEffect, sealStamp?.variant, board]);

    const handleSafeSquareClick = (r: number, c: number) => {
      if (suppressNextClickRef.current) return;
      unlockAudioContext();
      onSquareClick(r, c);
    };

    const handleDelegatedCellClick = (e: React.MouseEvent<HTMLButtonElement>) => {
      const r = Number(e.currentTarget.dataset.row);
      const c = Number(e.currentTarget.dataset.col);
      if (!Number.isNaN(r) && !Number.isNaN(c)) {
        handleSafeSquareClick(r, c);
      }
    };

    return (
      <div
        data-board-theme={resolvedThemeId}
        onContextMenu={(e) => e.preventDefault()}
        className={`relative xq-board-stage rounded-lg sm:rounded-xl border sm:border-2 p-1.5 sm:p-3 select-none transition-colors duration-200 ${theme.board.frameClass} ${shakeClass}`}
        style={{
          boxShadow: sandboxActive ? '0 0 0 2.5px var(--xq-accent-gold)' : undefined,
          WebkitTouchCallout: 'none',
        }}
      >
        {/* 四角传统回纹饰角（严格同步 xiangqix-craft） */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute top-1 left-1 sm:top-1.5 sm:left-1.5 w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 border-t-2 border-l-2 ${theme.board.cornerClass}`}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute top-1 right-1 sm:top-1.5 sm:right-1.5 w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 border-t-2 border-r-2 ${theme.board.cornerClass}`}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute bottom-1 left-1 sm:bottom-1.5 sm:left-1.5 w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 border-b-2 border-l-2 ${theme.board.cornerClass}`}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute bottom-1 right-1 sm:bottom-1.5 sm:right-1.5 w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 border-b-2 border-r-2 ${theme.board.cornerClass}`}
        />

        {/* 棋盘内视口 */}
        <div
          ref={boardInnerRef}
          onPointerDown={(e) => {
            if (!onSwipeStep || dragCandidateRef.current) return;
            swipeTrackRef.current = { startX: e.clientX, startY: e.clientY, startTime: performance.now() };
          }}
          onPointerUp={(e) => {
            const sw = swipeTrackRef.current;
            swipeTrackRef.current = null;
            if (!sw || !onSwipeStep || dragState) return;
            const dx = e.clientX - sw.startX;
            const dy = e.clientY - sw.startY;
            const dt = performance.now() - sw.startTime;
            if (dt < 550 && Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.85) {
              suppressNextClickRef.current = true;
              window.setTimeout(() => {
                suppressNextClickRef.current = false;
              }, 90);
              onSwipeStep(dx < 0 ? 'next' : 'prev');
            }
          }}
          style={{
            aspectRatio: `${VIEW_W} / ${viewH}`,
            boxShadow:
              inCheckCamp && isFullEffects ? 'inset 0 0 18px rgba(184, 50, 39, 0.34)' : undefined,
          }}
          className={`relative w-full rounded-[4px] sm:rounded-md overflow-hidden shadow-inner ${
            canDragPiece ? 'touch-none' : ''
          }`}
        >
          {/* 第一层：SVG 盘面肌理、九路十线、楚河汉界、上一手起止折角框与轨迹线、引擎推荐箭头 */}
          <svg
            viewBox={`0 0 ${VIEW_W} ${viewH}`}
            className="w-full h-full block pointer-events-none"
            aria-label="中国象棋九路十线棋盘"
          >
            <BoardStaticSvgLayer
              boardTheme={theme.board}
              flipped={flipped}
              showCoordinates={showCoordinates}
              useTraditionalChar={useTraditionalChar}
              offsetY={offsetY}
              viewH={viewH}
              uid={uid}
            />

            {/* 上一手走棋高辨识度提示：起止四隅折角框 + 带箭头方向轨迹线 */}
            {lastMoveGeometry && (
              <g className="pointer-events-none">
                <circle
                  cx={lastMoveGeometry.x1}
                  cy={lastMoveGeometry.y1}
                  r="20"
                  fill={theme.board.lastMoveFromStroke}
                  fillOpacity="0.09"
                />
                <circle
                  cx={lastMoveGeometry.x1}
                  cy={lastMoveGeometry.y1}
                  r="7"
                  fill={theme.board.lastMoveFromStroke}
                  fillOpacity="0.78"
                />
                <circle
                  cx={lastMoveGeometry.x1}
                  cy={lastMoveGeometry.y1}
                  r="12"
                  fill="none"
                  stroke={theme.board.lastMoveFromStroke}
                  strokeWidth="1.6"
                  strokeOpacity="0.45"
                />
                <path
                  d={lastMoveGeometry.fromBrackets}
                  fill="none"
                  stroke={theme.board.lastMoveFromStroke}
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeOpacity="0.86"
                />
                {lastMoveGeometry.trail && (
                  <>
                    <line
                      x1={lastMoveGeometry.trail.sx}
                      y1={lastMoveGeometry.trail.sy}
                      x2={lastMoveGeometry.trail.ex}
                      y2={lastMoveGeometry.trail.ey}
                      stroke={theme.board.lastMoveTrailStroke}
                      strokeWidth="3"
                      strokeDasharray="8 5"
                      strokeLinecap="round"
                      strokeOpacity="0.76"
                    />
                    <polygon
                      points={lastMoveGeometry.trail.arrowPoints}
                      fill={theme.board.lastMoveTrailStroke}
                      fillOpacity="0.88"
                    />
                  </>
                )}
                <path
                  d={lastMoveGeometry.toBrackets}
                  fill="none"
                  stroke={theme.board.lastMoveToStroke}
                  strokeWidth="4.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeOpacity="0.94"
                />
              </g>
            )}

            {/* 引擎推荐着法与威胁矢量箭头 */}
            {arrows.length > 0 && (
              <>
                <defs>
                  {arrows.map((a, idx) => (
                    <marker
                      key={`mk-${uid}-${idx}`}
                      id={`arrow-head-${uid}-${idx}`}
                      markerWidth="6"
                      markerHeight="6"
                      refX="4.2"
                      refY="3"
                      orient="auto"
                    >
                      <path d="M0,0.6 L5.2,3 L0,5.4 Z" fill={a.color} fillOpacity="0.9" />
                    </marker>
                  ))}
                </defs>
                {arrows.map((arrow, idx) => {
                  const coords = iccsToCoords(arrow.iccs);
                  if (!coords) return null;
                  const x1 = colToX(coords.fromCol, flipped);
                  const y1 = rowToY(coords.fromRow, flipped, offsetY);
                  const x2 = colToX(coords.toCol, flipped);
                  const y2 = rowToY(coords.toRow, flipped, offsetY);
                  const dx = x2 - x1;
                  const dy = y2 - y1;
                  const len = Math.hypot(dx, dy) || 1;
                  const ux = dx / len;
                  const uy = dy / len;
                  const sx = x1 + ux * 22;
                  const sy = y1 + uy * 22;
                  const ex = x2 - ux * 26;
                  const ey = y2 - uy * 26;
                  return (
                    <g key={`arr-${arrow.iccs}-${idx}`}>
                      <line
                        x1={sx}
                        y1={sy}
                        x2={ex}
                        y2={ey}
                        stroke={arrow.color}
                        strokeWidth={idx === 0 ? 10 : 7.5}
                        strokeOpacity={idx === 0 ? 0.86 : 0.65}
                        strokeLinecap="round"
                        strokeDasharray={arrow.dashed ? '14 10' : undefined}
                        markerEnd={`url(#arrow-head-${uid}-${idx})`}
                      />
                      {arrow.label && (
                        <g transform={`translate(${(sx + ex) / 2}, ${(sy + ey) / 2})`}>
                          <rect x="-36" y="-13" width="72" height="24" rx="6" fill={arrow.color} fillOpacity="0.92" />
                          <text x="0" y="4" textAnchor="middle" fill="#FAF6EE" fontSize="14" fontWeight="700">
                            {arrow.label}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}
              </>
            )}
          </svg>

          {/* 第二层：90 个经纬交点触控热区、合法落点与辅助提示 */}
          <div className="absolute inset-0">
            {ROWS_10.map((r) =>
              COLS_9.map((c) => {
                const xPct = (colToX(c, flipped) / VIEW_W) * 100;
                const yPct = (rowToY(r, flipped, offsetY) / viewH) * 100;
                const isLegal = legalSet.has(`${r},${c}`);
                const hasPiece = !!board[r][c];
                const isSetupAllowed = setupMode && setupAllowedTargets?.has(`${r},${c}`);
                const foulWarn = foulWarningTargets?.get(`${r},${c}`);
                const radarUnsafe = radarUnsafeTargets?.get(`${r},${c}`);
                const radarCapture = radarCaptureTargets?.get(`${r},${c}`);
                const isBlockedTarget = blockedHintSquare?.row === r && blockedHintSquare?.col === c;
                const isBlockerPiece =
                  blockedHintSquare?.blockerPos?.row === r && blockedHintSquare?.blockerPos?.col === c;
                const isConfirmTarget = pendingConfirmTarget?.row === r && pendingConfirmTarget?.col === c;
                const isDragHover =
                  dragState?.hoverTarget?.row === r && dragState?.hoverTarget?.col === c && isLegal;
                const isImpactHere = activeImpact && activeImpact.row === r && activeImpact.col === c;

                return (
                  <div
                    key={`cell-wrap-${r}-${c}`}
                    style={{
                      left: `${xPct}%`,
                      top: `${yPct}%`,
                      width: `${pieceWidthPct}%`,
                      height: `${pieceHeightPct}%`,
                      zIndex: hasPiece ? 10 : 5,
                    }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center"
                  >
                    {/* 落子木屑/朱砂尘粒与扩散冲击波（仅完整特效模式） */}
                    {isImpactHere && (
                      <ImpactDustBurst
                        camp={activeImpact.camp}
                        isCapture={activeImpact.isCapture}
                        effectId={activeImpact.id}
                      />
                    )}

                    <button
                      type="button"
                      data-row={r}
                      data-col={c}
                      onClick={handleDelegatedCellClick}
                      aria-label={`棋盘交叉点 ${r + 1}行${c + 1}列`}
                      className="relative w-full h-full rounded-full flex items-center justify-center cursor-pointer group focus-visible:outline-2 focus-visible:outline-[#D4AF37] touch-manipulation"
                    >
                      {/* 拖拽悬停合法交点：精密四角准星 + 意图色光环 */}
                      {isDragHover && (() => {
                        const reticleColor = foulWarn
                          ? 'var(--xq-eval-red)'
                          : radarUnsafe
                          ? 'var(--xq-radar-warn)'
                          : hasPiece
                          ? '#C8372D'
                          : '#D4AF37';
                        const reticleBg = foulWarn
                          ? 'rgba(181, 61, 51, 0.16)'
                          : radarUnsafe
                          ? 'rgba(196, 134, 42, 0.15)'
                          : hasPiece
                          ? 'rgba(200, 55, 45, 0.16)'
                          : 'rgba(212, 175, 55, 0.16)';
                        return (
                          <span
                            className="absolute inset-[2%] pointer-events-none z-30 flex items-center justify-center"
                            aria-hidden="true"
                          >
                            <span
                              className="absolute inset-[6%] rounded-full border-[1.5px]"
                              style={{ borderColor: reticleColor, backgroundColor: reticleBg }}
                            />
                            <span
                              className="absolute top-0 left-0 w-2.5 h-2.5 border-t-2 border-l-2 rounded-tl-[2px]"
                              style={{ borderColor: reticleColor }}
                            />
                            <span
                              className="absolute top-0 right-0 w-2.5 h-2.5 border-t-2 border-r-2 rounded-tr-[2px]"
                              style={{ borderColor: reticleColor }}
                            />
                            <span
                              className="absolute bottom-0 left-0 w-2.5 h-2.5 border-b-2 border-l-2 rounded-bl-[2px]"
                              style={{ borderColor: reticleColor }}
                            />
                            <span
                              className="absolute bottom-0 right-0 w-2.5 h-2.5 border-b-2 border-r-2 rounded-br-[2px]"
                              style={{ borderColor: reticleColor }}
                            />
                          </span>
                        );
                      })()}

                      {/* 盲棋模式下选中交点的触控确认环 */}
                      {blindfoldMode === 'hide-pieces' &&
                        selectedSquare?.row === r &&
                        selectedSquare?.col === c && (
                          <span
                            className="absolute inset-[10%] rounded-full border-2 pointer-events-none z-25"
                            style={{
                              borderColor: '#D4AF37',
                              backgroundColor: 'rgba(212, 175, 55, 0.22)',
                              boxShadow: '0 0 0 3px rgba(212, 175, 55, 0.2)',
                            }}
                          />
                        )}

                      {/* 违例事前预警朱砂虚线环（长将 / 长捉风险） */}
                      {foulWarn && isLegal && (
                        <span
                          className="absolute inset-0 rounded-full border-2 border-dashed pointer-events-none z-25 flex items-start justify-end"
                          style={{
                            borderColor: 'var(--xq-eval-red)',
                            backgroundColor:
                              foulWarn.level === 'loss'
                                ? 'rgba(163, 51, 44, 0.22)'
                                : 'rgba(163, 51, 44, 0.12)',
                          }}
                        >
                          <span
                            className="text-[9px] font-bold leading-none px-1 py-0.5 rounded-sm text-white -mt-1 -mr-1"
                            style={{ backgroundColor: 'var(--xq-eval-red)' }}
                          >
                            {foulWarn.level === 'loss' ? '禁' : '警'}
                          </span>
                        </span>
                      )}

                      {/* 危险雷达：送子预警 */}
                      {radarUnsafe && isLegal && !foulWarn && !isConfirmTarget && (
                        <span
                          title={radarUnsafe.reason}
                          className={`absolute rounded-full border-dashed pointer-events-none z-24 flex items-start justify-end ${
                            hasPiece ? '-inset-0.5 border-[3px]' : 'inset-[6%] border-2'
                          }`}
                          style={{
                            borderColor: 'var(--xq-radar-warn)',
                            backgroundColor: 'var(--xq-radar-warn-bg)',
                          }}
                        >
                          <span
                            className="text-[9px] font-bold leading-none px-1 py-0.5 rounded-sm -mt-1 -mr-1"
                            style={{
                              backgroundColor: 'var(--xq-radar-warn)',
                              color: 'var(--xq-text-on-accent)',
                            }}
                          >
                            险
                          </span>
                        </span>
                      )}

                      {/* 落子二次确认锚环 */}
                      {isConfirmTarget && isLegal && (
                        <span
                          className="absolute inset-0 rounded-full border-[3px] pointer-events-none z-30 flex items-center justify-center"
                          style={{
                            borderColor: '#D4AF37',
                            backgroundColor: 'rgba(158, 104, 27, 0.24)',
                            boxShadow: '0 0 0 3px rgba(212, 175, 55, 0.32)',
                          }}
                        >
                          <span
                            className="text-[10px] font-bold px-1.5 py-0.5 rounded-sm text-white"
                            style={{ backgroundColor: '#9A6316' }}
                          >
                            确认
                          </span>
                        </span>
                      )}

                      {/* 合法空位落点：双环翠玉鎏金圆点（明暗棋盘高对比清晰可辨） */}
                      {isLegal && !hasPiece && !foulWarn && !radarUnsafe && !isConfirmTarget && (
                        <span className="relative flex items-center justify-center w-5 h-5">
                          <span className="w-3.5 h-3.5 rounded-full bg-[#2E6B52] border-[1.5px] border-[#F0D58C] shadow-[0_1px_6px_rgba(0,0,0,0.32),0_0_0_2px_rgba(46,107,82,0.22)] transition-transform duration-150 group-hover:scale-125" />
                        </span>
                      )}

                      {/* 合法吃子锁定环：朱砂/翠玉高对比瞄准环 */}
                      {isLegal && hasPiece && !foulWarn && !radarUnsafe && !isConfirmTarget && (
                        <span
                          className={`absolute -inset-0.5 sm:-inset-1 rounded-full border-[2.5px] pointer-events-none z-25 flex items-start justify-start ${
                            radarCapture === 'free' || radarCapture === 'good'
                              ? 'border-[#2E6F51] shadow-[0_0_0_2px_rgba(46,111,81,0.28)]'
                              : 'border-[#C8372D] shadow-[0_0_0_2px_rgba(200,55,45,0.28)]'
                          }`}
                        >
                          {(radarCapture === 'free' || radarCapture === 'good') && (
                            <span
                              className="text-[9px] font-bold leading-none px-1 py-0.5 rounded-sm text-white -mt-1 -ml-1"
                              style={{ backgroundColor: '#2E6F51' }}
                            >
                              {radarCapture === 'free' ? '白吃' : '赚'}
                            </span>
                          )}
                        </span>
                      )}

                      {/* 零基础阻挡解释微标（蹩马腿 / 塞象眼） */}
                      {isBlockedTarget && blockedHintSquare && (
                        <span
                          className="absolute inset-[6%] rounded-full border-2 border-dashed pointer-events-none z-35 flex items-center justify-center"
                          style={{
                            borderColor: 'var(--xq-eval-red)',
                            backgroundColor: 'rgba(163, 51, 44, 0.16)',
                          }}
                        >
                          <span
                            className="text-[9px] font-bold px-1 py-0.5 rounded-sm text-white whitespace-nowrap shadow-xs"
                            style={{ backgroundColor: 'var(--xq-eval-red)' }}
                          >
                            {blockedHintSquare.label}
                          </span>
                        </span>
                      )}
                      {isBlockerPiece && (
                        <span
                          className="absolute -inset-0.5 rounded-full border-[2.5px] pointer-events-none z-30"
                          style={{
                            borderColor: 'var(--xq-blocker-gold)',
                            boxShadow: '0 0 0 3px rgba(217, 146, 59, 0.28)',
                          }}
                        />
                      )}

                      {/* 摆盘合法位置微提示 */}
                      {isSetupAllowed && !hasPiece && (
                        <span
                          className="w-2.5 h-2.5 rounded-full opacity-55"
                          style={{ backgroundColor: '#D4AF37' }}
                        />
                      )}

                      {/* 非合法空位悬停极淡反馈 */}
                      {!hasPiece && !isLegal && !isSetupAllowed && !isBlockedTarget && (
                        <span className="w-2 h-2 rounded-full bg-transparent group-hover:bg-[#9E2A2B]/20 transition-colors" />
                      )}
                    </button>
                  </div>
                );
              })
            )}

            {/* 第三层：立体棋子渲染层（丝滑平移动画 + 落子回弹 + 悬浮选中） */}
            {blindfoldMode !== 'hide-pieces' &&
              pieces.map((p) => {
                const xPct = (colToX(p.col, flipped) / VIEW_W) * 100;
                const yPct = (rowToY(p.row, flipped, offsetY) / viewH) * 100;
                const isSelected = selectedSquare?.row === p.row && selectedSquare?.col === p.col;
                const isLast = lastMove?.toRow === p.row && lastMove?.toCol === p.col;
                const isHinted = hintSquare?.row === p.row && hintSquare?.col === p.col;
                const isKingChecked = p.type === 'general' && inCheckCamp === p.camp;
                const pieceThreat = threatSet.get(`${p.row},${p.col}`);
                const isDraggingThis = dragState?.fromRow === p.row && dragState?.fromCol === p.col;
                const isJustLanded =
                  landEffect !== null && landEffect.row === p.row && landEffect.col === p.col;

                return (
                  <div
                    key={p.id}
                    onPointerDown={(e) => {
                      unlockAudioContext();
                      if (e.button !== 0 || !canDragPiece || !onDropMove) return;
                      if (!canDragPiece(p)) return;
                      const dragTargets = getLegalTargetsForDrag ? getLegalTargetsForDrag(p.row, p.col) : [];
                      dragCandidateRef.current = {
                        piece: p,
                        fromRow: p.row,
                        fromCol: p.col,
                        startX: e.clientX,
                        startY: e.clientY,
                        active: false,
                        lastHoverKey: '',
                        dragLegalTargets: dragTargets,
                      };
                    }}
                    onClick={() => handleSafeSquareClick(p.row, p.col)}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer transition-[left,top,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      isSelected || isLast || isDraggingThis ? 'will-change-[left,top]' : ''
                    } ${isDraggingThis ? 'opacity-20' : ''}`}
                    style={{
                      left: `${xPct}%`,
                      top: `${yPct}%`,
                      width: `${pieceWidthPct}%`,
                      height: `${pieceHeightPct}%`,
                      zIndex: isSelected ? 30 : 15,
                    }}
                  >
                    {/* 落子回弹内层（不干扰外层 left/top 平移） */}
                    <div
                      key={isJustLanded ? `land-${landEffect.id}` : 'idle'}
                      className={`relative w-full h-full flex items-center justify-center ${
                        isJustLanded && !isSelected ? 'xq-animate-land' : ''
                      }`}
                    >
                      {!isKingChecked && pieceThreat && (
                        <span
                          title={pieceThreat.reason}
                          className="absolute -inset-1 rounded-full border-2 border-dashed pointer-events-none z-25 flex items-start justify-end"
                          style={{
                            borderColor:
                              pieceThreat.severity === 'high' ? 'var(--xq-eval-red)' : 'var(--xq-radar-warn)',
                          }}
                        >
                          <span
                            className="text-[9px] font-bold leading-none px-1 py-0.5 rounded-sm -mt-1 -mr-1 shadow-xs"
                            style={{
                              backgroundColor:
                                pieceThreat.severity === 'high'
                                  ? 'var(--xq-eval-red)'
                                  : 'var(--xq-radar-warn)',
                              color: 'var(--xq-text-on-accent)',
                            }}
                          >
                            危
                          </span>
                        </span>
                      )}
                      <XiangqiPiece
                        piece={p}
                        themeId={resolvedThemeId}
                        fontScheme={resolvedFontScheme}
                        useTraditionalChar={useTraditionalChar}
                        isSelected={isSelected}
                        isLastMove={isLast}
                        isChecked={isKingChecked}
                        isHinted={isHinted}
                      />
                    </div>
                  </div>
                );
              })}

            {/* 拖拽中的浮起棋子 */}
            {blindfoldMode !== 'hide-pieces' && dragState && (
              <div
                ref={dragGhostRef}
                className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none z-40 scale-115 drop-shadow-2xl will-change-[left,top]"
                style={{
                  left: `${dragPosRef.current.xPct}%`,
                  top: `${dragPosRef.current.yPct}%`,
                  width: `${pieceWidthPct * 1.06}%`,
                  height: `${pieceHeightPct * 1.06}%`,
                }}
              >
                <XiangqiPiece
                  piece={dragState.piece}
                  themeId={resolvedThemeId}
                  fontScheme={resolvedFontScheme}
                  useTraditionalChar={useTraditionalChar}
                  isSelected
                  isLastMove={false}
                  isHinted={false}
                />
              </div>
            )}

            {/* 触控拖拽放大准星镜（Touch Loupe） */}
            {blindfoldMode !== 'hide-pieces' &&
              dragState &&
              dragState.pointerType === 'touch' &&
              dragState.hoverTarget &&
              (() => {
                const ht = dragState.hoverTarget;
                const isLegalDrop = legalSet.has(`${ht.row},${ht.col}`);
                const targetPiece = board[ht.row]?.[ht.col];
                const foulWarn = foulWarningTargets?.get(`${ht.row},${ht.col}`);
                const radarWarn = radarUnsafeTargets?.get(`${ht.row},${ht.col}`);
                const fileLabel =
                  dragState.piece.camp === 'red'
                    ? `${RED_ROAD_NUMERALS[ht.col]}路`
                    : `${BLACK_ROAD_NUMERALS[ht.col]}路`;
                const statusLabel = foulWarn
                  ? foulWarn.label
                  : radarWarn && isLegalDrop
                  ? '小心受攻'
                  : isLegalDrop && targetPiece
                  ? `可吃「${PIECE_LABELS[targetPiece.camp][targetPiece.type]}」`
                  : isLegalDrop
                  ? '合法落点'
                  : ht.row === dragState.fromRow && ht.col === dragState.fromCol
                  ? '原位放下'
                  : '不可落子';
                const placeRight = dragState.xPct < 45 && dragState.yPct < 42;

                return (
                  <div
                    className={`pointer-events-none absolute top-2 ${
                      placeRight ? 'right-2' : 'left-2'
                    } z-45 flex items-center gap-2 px-2.5 py-1.5 rounded-xl xq-float backdrop-blur-md`}
                    style={{
                      borderColor: foulWarn
                        ? 'var(--xq-eval-red)'
                        : isLegalDrop
                        ? 'var(--xq-accent-jade)'
                        : 'var(--xq-border-strong)',
                    }}
                  >
                    <div className="w-8 h-8 shrink-0">
                      <XiangqiPiece
                        piece={dragState.piece}
                        themeId={resolvedThemeId}
                        fontScheme={resolvedFontScheme}
                        useTraditionalChar={useTraditionalChar}
                        isSelected={false}
                      />
                    </div>
                    <div className="min-w-0 leading-tight">
                      <div className="text-xs xq-font-serif font-bold xq-text-primary whitespace-nowrap font-mono-tabular">
                        {fileLabel} · 第{flipped ? ht.row + 1 : 10 - ht.row}横线
                      </div>
                      <div
                        className="text-[10px] font-semibold mt-0.5 whitespace-nowrap"
                        style={{
                          color: foulWarn
                            ? 'var(--xq-eval-red)'
                            : radarWarn && isLegalDrop
                            ? 'var(--xq-radar-warn)'
                            : isLegalDrop
                            ? 'var(--xq-accent-jade)'
                            : 'var(--xq-text-muted)',
                        }}
                      >
                        {statusLabel}
                      </div>
                    </div>
                  </div>
                );
              })()}

            {/* 第四层：吃子残影 + 吃子/将军水墨朱印弹字（仅完整战局特效模式） */}
            {isFullEffects && moveEffect?.capturedPiece && (
              <div
                key={`ghost-${moveEffect.id}`}
                className="absolute pointer-events-none z-25 animate-captured-ghost"
                style={{
                  left: `${(colToX(moveEffect.col, flipped) / VIEW_W) * 100}%`,
                  top: `${(rowToY(moveEffect.row, flipped, offsetY) / viewH) * 100}%`,
                  width: `${pieceWidthPct}%`,
                  height: `${pieceHeightPct}%`,
                }}
              >
                <XiangqiPiece
                  piece={moveEffect.capturedPiece}
                  themeId={resolvedThemeId}
                  fontScheme={resolvedFontScheme}
                  useTraditionalChar={useTraditionalChar}
                />
              </div>
            )}

            {activeCombatOverlay && (
              <CombatSealOverlay
                type={activeCombatOverlay.type}
                effectId={activeCombatOverlay.id}
                targetRow={activeCombatOverlay.row}
                targetCol={activeCombatOverlay.col}
                camp={activeCombatOverlay.camp}
                flipped={flipped}
                useTraditionalChar={useTraditionalChar}
                offsetY={offsetY}
                viewH={viewH}
              />
            )}

            {/* 第五层：终局朱印主牌匾（对齐 xiangqix-craft 绝杀水墨牌匾，轻触可收起） */}
            {sealStamp && (
              <button
                type="button"
                onClick={onDismissSeal}
                aria-label="收起终局印章"
                className="absolute inset-0 z-45 flex items-center justify-center cursor-pointer px-4"
              >
                <span
                  aria-hidden="true"
                  className={`absolute rounded-full border xq-animate-ink-ripple pointer-events-none ${
                    sealStamp.variant === 'mate'
                      ? 'w-36 h-36 sm:w-44 sm:h-44 border-[#D4AF37]/65 bg-[#120A08]/30'
                      : 'w-28 h-28 sm:w-36 sm:h-36 border-[#B83227]/55 bg-[#120A08]/20'
                  }`}
                />
                <div className="relative w-full max-w-[320px] sm:max-w-[380px] py-4 flex flex-col items-center justify-center animate-seal-stamp pointer-events-none">
                  <div
                    aria-hidden="true"
                    className={`absolute inset-x-0 top-1/2 -translate-y-1/2 ${
                      sealStamp.variant === 'mate'
                        ? 'h-24 sm:h-28 bg-gradient-to-r from-transparent via-[#140B09]/92 to-transparent border-y border-[#D4AF37]/45'
                        : 'h-20 sm:h-24 bg-gradient-to-r from-transparent via-[#160D0A]/86 to-transparent border-y border-[#D4AF37]/30'
                    }`}
                  />
                  <div
                    className={`relative flex items-center gap-2.5 sm:gap-3.5 px-6 sm:px-7 py-2 sm:py-2.5 rounded-md border shadow-[0_12px_28px_rgba(0,0,0,0.78)] ${
                      sealStamp.tone === 'red'
                        ? 'bg-[#8E1E1E]/95 border-[#E2BF59] ring-1 ring-[#F4EFE6]/35'
                        : sealStamp.tone === 'black'
                        ? 'bg-[#1F1A17]/95 border-[#D4AF37] ring-1 ring-[#D4AF37]/35'
                        : 'bg-[#7A5216]/95 border-[#E2BF59] ring-1 ring-[#F4EFE6]/30'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="w-0.5 h-7 sm:h-9 rounded-full bg-[#E2BF59]/80"
                    />
                    <span className="xq-font-calligraphy tracking-[0.26em] pl-[0.26em] leading-none text-4xl sm:text-5xl text-[#FDF6E4] drop-shadow-[0_2px_4px_rgba(0,0,0,0.65)]">
                      {sealStamp.text === '绝杀' && useTraditionalChar ? '絕殺' : sealStamp.text}
                    </span>
                    <span
                      aria-hidden="true"
                      className="w-0.5 h-7 sm:h-9 rounded-full bg-[#E2BF59]/80"
                    />
                  </div>
                  {sealStamp.subtitle && (
                    <span className="relative mt-2 text-xs sm:text-sm font-semibold tracking-[0.2em] pl-[0.2em] text-[#E8C55A]">
                      {sealStamp.subtitle}
                    </span>
                  )}
                  <span className="relative mt-1 text-[10px] tracking-wider text-[#F2DEC0]/75">
                    轻触任意处收起
                  </span>
                </div>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
);
