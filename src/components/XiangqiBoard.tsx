import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BoardMaterial, Piece, PieceCraftStyle } from '../types/xiangqi';
import { unlockAudioContext } from '../utils/soundEffects';
import { BoardMatrix, FoulWarningInfo, iccsToCoords, PIECE_LABELS } from '../utils/xiangqiRules';
import { XiangqiPiece, XiangqiPieceSharedDefs } from './XiangqiPiece';

export interface BoardArrow {
  iccs: string;
  color: string;
  label?: string;
  dashed?: boolean;
}

interface DustBurst {
  id: number;
  row: number;
  col: number;
  isCapture: boolean;
}

export interface BoardMoveEffect {
  id: number;
  row: number;
  col: number;
  isCapture: boolean;
  isCheck: boolean;
  capturedPiece?: Piece | null;
  calloutText?: string;
}

export interface SealStampInfo {
  text: string;
  tone: 'red' | 'black' | 'draw';
  variant?: 'standard' | 'mate';
  subtitle?: string;
  defeatedKingPos?: { row: number; col: number } | null;
  lethalMovePos?: { row: number; col: number } | null;
}

interface XiangqiBoardProps {
  board: BoardMatrix;
  flipped: boolean;
  craftStyle: PieceCraftStyle;
  boardMaterial?: BoardMaterial;
  showCoordinates: boolean;
  selectedSquare: { row: number; col: number } | null;
  legalTargets: { toRow: number; toCol: number }[];
  lastMove: { fromRow: number; fromCol: number; toRow: number; toCol: number } | null;
  hintSquare?: { row: number; col: number } | null;
  arrows?: BoardArrow[];
  dustBurst?: DustBurst | null;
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

// 900x1000 SVG 坐标体系：左右留白 50，每格 100x100，共 8 列宽(800)、9 行高(900)
const COL_X = (col: number, flipped: boolean) => 50 + (flipped ? 8 - col : col) * 100;
const ROW_Y = (row: number, flipped: boolean) => 50 + (flipped ? 9 - row : row) * 100;

const CANNON_PAWN_STARS: [number, number][] = [
  [2, 1], [2, 7],
  [3, 0], [3, 2], [3, 4], [3, 6], [3, 8],
  [6, 0], [6, 2], [6, 4], [6, 6], [6, 8],
  [7, 1], [7, 7],
];

const RED_FILES_LABEL = ['九', '八', '七', '六', '五', '四', '三', '二', '一'];
const BLACK_FILES_LABEL = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

const BoardStaticGrid: React.FC<{
  boardMaterial: BoardMaterial;
  flipped: boolean;
  showCoordinates: boolean;
}> = React.memo(({ boardMaterial, flipped, showCoordinates }) => {
  const topCoords = flipped ? [...RED_FILES_LABEL].reverse() : BLACK_FILES_LABEL;
  const bottomCoords = flipped ? [...BLACK_FILES_LABEL].reverse() : RED_FILES_LABEL;

  return (
    <>
      <defs>
        <pattern id="xuanFiber" width="140" height="140" patternUnits="userSpaceOnUse">
          <path
            d="M6 20 Q 38 15, 70 23 M50 66 Q 88 60, 124 69 M14 102 Q 52 108, 86 98 M92 18 Q 116 24, 134 16 M24 128 Q 62 122, 108 131"
            stroke="#5C4428"
            strokeWidth="0.65"
            strokeOpacity="0.068"
            fill="none"
          />
          <path
            d="M18 42 Q 44 46, 62 39 M82 86 Q 106 82, 128 89"
            stroke="#8B6B43"
            strokeWidth="0.5"
            strokeOpacity="0.048"
            fill="none"
          />
          <circle cx="28" cy="44" r="0.85" fill="#5C4428" fillOpacity="0.055" />
          <circle cx="94" cy="30" r="0.7" fill="#5C4428" fillOpacity="0.048" />
          <circle cx="64" cy="94" r="0.95" fill="#5C4428" fillOpacity="0.052" />
          <circle cx="118" cy="116" r="0.75" fill="#5C4428" fillOpacity="0.045" />
        </pattern>
        <pattern id="nanmuGrain" width="900" height="52" patternUnits="userSpaceOnUse">
          <path
            d="M0 11 Q 225 4, 450 12 T 900 10 M0 27 Q 300 35, 600 25 T 900 29 M0 43 Q 240 48, 520 40 T 900 44"
            stroke="#6D4316"
            strokeWidth="1.15"
            strokeOpacity="0.11"
            fill="none"
          />
          <path
            d="M0 19 Q 360 14, 720 21 T 900 18"
            stroke="#DFB878"
            strokeWidth="0.8"
            strokeOpacity="0.08"
            fill="none"
          />
        </pattern>
        <pattern id="qinghuaGrid" width="40" height="40" patternUnits="userSpaceOnUse">
          <circle cx="20" cy="20" r="0.9" fill="#2A4C60" fillOpacity="0.1" />
        </pattern>
      </defs>

      {boardMaterial === 'nanmu' ? (
        <rect x="0" y="0" width="900" height="1000" fill="url(#nanmuGrain)" />
      ) : boardMaterial === 'qinghua' ? (
        <rect x="0" y="0" width="900" height="1000" fill="url(#qinghuaGrid)" />
      ) : (
        <rect x="0" y="0" width="900" height="1000" fill="url(#xuanFiber)" />
      )}

      {/* 外粗框 */}
      <rect
        x="41"
        y="41"
        width="818"
        height="918"
        fill="none"
        stroke="var(--xq-board-line)"
        strokeWidth="4.2"
        strokeOpacity="0.88"
      />
      {/* 内细框 */}
      <rect
        x="50"
        y="50"
        width="800"
        height="900"
        fill="none"
        stroke="var(--xq-board-line)"
        strokeWidth="2.2"
        strokeOpacity="0.86"
      />

      {/* 10 条横线 */}
      {Array.from({ length: 10 }, (_, r) => (
        <line
          key={`h-${r}`}
          x1="50"
          y1={50 + r * 100}
          x2="850"
          y2={50 + r * 100}
          stroke="var(--xq-board-line)"
          strokeWidth="1.9"
          strokeOpacity="0.84"
        />
      ))}

      {/* 7 条内纵线（楚河汉界断开） */}
      {Array.from({ length: 7 }, (_, i) => {
        const c = i + 1;
        const x = 50 + c * 100;
        return (
          <g key={`v-${c}`}>
            <line x1={x} y1="50" x2={x} y2="450" stroke="var(--xq-board-line)" strokeWidth="1.9" strokeOpacity="0.84" />
            <line x1={x} y1="550" x2={x} y2="950" stroke="var(--xq-board-line)" strokeWidth="1.9" strokeOpacity="0.84" />
          </g>
        );
      })}

      {/* 南北九宫米字斜线 */}
      <g stroke="var(--xq-board-line)" strokeWidth="1.8" strokeOpacity="0.82">
        <line x1="350" y1="50" x2="550" y2="250" />
        <line x1="550" y1="50" x2="350" y2="250" />
        <line x1="350" y1="750" x2="550" y2="950" />
        <line x1="550" y1="750" x2="350" y2="950" />
      </g>

      {/* 14 处炮/兵卒直角星位折角花标 */}
      {CANNON_PAWN_STARS.map(([r, c]) => {
        const cx = 50 + c * 100;
        const cy = 50 + r * 100;
        const g = 10;
        const len = 18;
        const showLeft = c > 0;
        const showRight = c < 8;
        return (
          <g key={`star-${r}-${c}`} stroke="var(--xq-board-line)" strokeWidth="2" strokeOpacity="0.78" fill="none">
            {showLeft && (
              <>
                <polyline points={`${cx - g - len},${cy - g} ${cx - g},${cy - g} ${cx - g},${cy - g - len}`} />
                <polyline points={`${cx - g - len},${cy + g} ${cx - g},${cy + g} ${cx - g},${cy + g + len}`} />
              </>
            )}
            {showRight && (
              <>
                <polyline points={`${cx + g + len},${cy - g} ${cx + g},${cy - g} ${cx + g},${cy - g - len}`} />
                <polyline points={`${cx + g + len},${cy + g} ${cx + g},${cy + g} ${cx + g},${cy + g + len}`} />
              </>
            )}
          </g>
        );
      })}

      {/* 楚河 · 汉界碑刻铭文与河界方印 */}
      <g fill="var(--xq-board-line)" fillOpacity="0.78" className="font-serif-sc" fontWeight="700" fontSize="42">
        <text x="240" y="514" textAnchor="middle" letterSpacing="10">
          {flipped ? '漢 界' : '楚 河'}
        </text>
        <text x="660" y="514" textAnchor="middle" letterSpacing="10">
          {flipped ? '楚 河' : '漢 界'}
        </text>
      </g>
      <g opacity="0.34" transform="translate(450, 500)">
        <rect x="-15" y="-15" width="30" height="30" rx="4" fill="none" stroke="var(--xq-eval-red)" strokeWidth="2.2" />
        <text
          x="0"
          y="6"
          textAnchor="middle"
          fill="var(--xq-eval-red)"
          fontSize="18"
          fontWeight="700"
          className="font-serif-sc"
        >
          象
        </text>
      </g>

      {/* 纵线坐标标尺 */}
      {showCoordinates && (
        <g fill="var(--xq-board-line)" fillOpacity="0.62" fontSize="22" fontWeight="600" className="font-mono-tabular">
          {topCoords.map((lbl, idx) => (
            <text key={`tc-${idx}`} x={50 + idx * 100} y="27" textAnchor="middle">
              {lbl}
            </text>
          ))}
          {bottomCoords.map((lbl, idx) => (
            <text key={`bc-${idx}`} x={50 + idx * 100} y="986" textAnchor="middle">
              {lbl}
            </text>
          ))}
        </g>
      )}
    </>
  );
});

export const XiangqiBoard: React.FC<XiangqiBoardProps> = React.memo(({
  board,
  flipped,
  craftStyle,
  boardMaterial = 'xuanpaper',
  showCoordinates,
  selectedSquare,
  legalTargets,
  lastMove,
  hintSquare,
  arrows = [],
  dustBurst,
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
  const boardInnerRef = useRef<HTMLDivElement | null>(null);
  const dragGhostRef = useRef<HTMLDivElement | null>(null);
  const dragPosRef = useRef<{ xPct: number; yPct: number }>({ xPct: 50, yPct: 50 });
  const suppressNextClickRef = useRef(false);
  const swipeTrackRef = useRef<{ startX: number; startY: number; startTime: number } | null>(null);
  const [checkShakeActive, setCheckShakeActive] = useState(false);
  const [mateShakeActive, setMateShakeActive] = useState(false);

  useEffect(() => {
    if (!inkEffectsEnabled || !moveEffect?.isCheck) return;
    setCheckShakeActive(true);
    const t = window.setTimeout(() => setCheckShakeActive(false), 260);
    return () => window.clearTimeout(t);
  }, [inkEffectsEnabled, moveEffect?.id, moveEffect?.isCheck]);

  useEffect(() => {
    if (!inkEffectsEnabled || sealStamp?.variant !== 'mate') {
      setMateShakeActive(false);
      return;
    }
    setMateShakeActive(true);
    const t = window.setTimeout(() => setMateShakeActive(false), 520);
    return () => window.clearTimeout(t);
  }, [inkEffectsEnabled, sealStamp?.variant, sealStamp?.text, sealStamp?.subtitle]);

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

  const dragCallbacksRef = useRef({ flipped, onDropMove, onIllegalDrop, onSquareClick });
  dragCallbacksRef.current = { flipped, onDropMove, onIllegalDrop, onSquareClick };

  useEffect(() => {
    const computePos = (clientX: number, clientY: number, isFlipped: boolean) => {
      const el = boardInnerRef.current;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const xPct = ((clientX - rect.left) / rect.width) * 100;
      const yPct = ((clientY - rect.top) / rect.height) * 100;
      const svgX = (xPct / 100) * 900;
      const svgY = (yPct / 100) * 1000;
      const vCol = Math.round((svgX - 50) / 100);
      const vRow = Math.round((svgY - 50) / 100);
      const inBounds =
        svgX >= 0 && svgX <= 900 && svgY >= 0 && svgY <= 1000 && vCol >= 0 && vCol <= 8 && vRow >= 0 && vRow <= 9;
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

      const pos = computePos(ev.clientX, ev.clientY, dragCallbacksRef.current.flipped);
      if (!pos) return;

      // 移动端/小程序手指触控时将浮起棋子向上微提 5.2%，避免拇指遮挡落点准星
      const visualYPct = ev.pointerType === 'touch' ? Math.max(-6, pos.yPct - 5.2) : pos.yPct;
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

      const pos = computePos(ev.clientX, ev.clientY, dragCallbacksRef.current.flipped);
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
      data-board-material={boardMaterial}
      onContextMenu={(e) => e.preventDefault()}
      className="relative xq-board-stage rounded-2xl p-1.5 sm:p-2.5 select-none"
      style={{
        background: 'var(--xq-frame-zitan-bg)',
        boxShadow: sandboxActive
          ? '0 0 0 2.5px var(--xq-accent-gold), var(--xq-frame-shadow)'
          : 'var(--xq-frame-shadow)',
        WebkitTouchCallout: 'none',
      }}
    >
      {/* 紫檀外框四角鎏金榫卯包角饰件 */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 w-full h-full rounded-2xl"
        aria-hidden="true"
      >
        <g stroke="rgba(218, 178, 92, 0.52)" strokeWidth="0.6" fill="none">
          <path d="M 1.4,4.2 L 1.4,1.4 L 4.2,1.4" />
          <path d="M 95.8,1.4 L 98.6,1.4 L 98.6,4.2" />
          <path d="M 1.4,95.8 L 1.4,98.6 L 4.2,98.6" />
          <path d="M 95.8,98.6 L 98.6,98.6 L 98.6,95.8" />
        </g>
      </svg>

      {/* 共享棋子弦纹 Symbol 池（零尺寸挂载一次） */}
      <XiangqiPieceSharedDefs />

      {/* 外框内嵌鎏金细边 / 将军红框震颤 */}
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
        className={`relative w-full aspect-[9/10] rounded-xl overflow-hidden ${canDragPiece ? 'touch-none' : ''} ${
          mateShakeActive ? 'animate-mate-board-impact' : checkShakeActive ? 'animate-board-check-shake' : ''
        }`}
        style={{
          border:
            inCheckCamp && inkEffectsEnabled
              ? '1.5px solid var(--xq-eval-red)'
              : sandboxActive
              ? '1.5px solid var(--xq-accent-gold)'
              : '1px solid var(--xq-frame-inset-gold)',
          boxShadow:
            inCheckCamp && inkEffectsEnabled
              ? 'inset 0 0 18px rgba(163, 51, 44, 0.34)'
              : undefined,
          background: 'radial-gradient(circle at 42% 35%, var(--xq-board-paper-1) 0%, var(--xq-board-paper-2) 100%)',
        }}
      >
        {/* Layer 1: 盘面材质纹理与九路十线矢量底盘 */}
        <svg viewBox="0 0 900 1000" className="w-full h-full block pointer-events-none" aria-hidden="true">
          <BoardStaticGrid
            boardMaterial={boardMaterial}
            flipped={flipped}
            showCoordinates={showCoordinates}
          />

          {/* 引擎推荐着法与威胁矢量箭头 */}
          <defs>
            {arrows.map((a, idx) => (
              <marker
                key={`mk-${idx}`}
                id={`arrow-head-${idx}`}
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
            const x1 = COL_X(coords.fromCol, flipped);
            const y1 = ROW_Y(coords.fromRow, flipped);
            const x2 = COL_X(coords.toCol, flipped);
            const y2 = ROW_Y(coords.toRow, flipped);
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
                  strokeWidth={idx === 0 ? 11 : 8}
                  strokeOpacity={idx === 0 ? 0.86 : 0.65}
                  strokeLinecap="round"
                  strokeDasharray={arrow.dashed ? '14 10' : undefined}
                  markerEnd={`url(#arrow-head-${idx})`}
                />
                {arrow.label && (
                  <g transform={`translate(${(sx + ex) / 2}, ${(sy + ey) / 2})`}>
                    <rect x="-36" y="-13" width="72" height="24" rx="6" fill={arrow.color} fillOpacity="0.92" />
                    <text
                      x="0"
                      y="4"
                      textAnchor="middle"
                      fill="#FAF6EE"
                      fontSize="14"
                      fontWeight="700"
                    >
                      {arrow.label}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>

        {/* Layer 2: 90 个经纬交点触控热区与状态提示 */}
        <div className="absolute inset-0">
          {Array.from({ length: 10 }, (_, r) =>
            Array.from({ length: 9 }, (_, c) => {
              const xPct = (COL_X(c, flipped) / 900) * 100;
              const yPct = (ROW_Y(r, flipped) / 1000) * 100;
              const isLegal = legalSet.has(`${r},${c}`);
              const hasPiece = !!board[r][c];
              const isLastFrom = lastMove?.fromRow === r && lastMove?.fromCol === c;
              const isLastTo = lastMove?.toRow === r && lastMove?.toCol === c;
              const isSetupAllowed = setupMode && setupAllowedTargets?.has(`${r},${c}`);
              const foulWarn = foulWarningTargets?.get(`${r},${c}`);
              const radarUnsafe = radarUnsafeTargets?.get(`${r},${c}`);
              const radarCapture = radarCaptureTargets?.get(`${r},${c}`);
              const isBlockedTarget = blockedHintSquare?.row === r && blockedHintSquare?.col === c;
              const isBlockerPiece =
                blockedHintSquare?.blockerPos?.row === r && blockedHintSquare?.blockerPos?.col === c;
              const isConfirmTarget = pendingConfirmTarget?.row === r && pendingConfirmTarget?.col === c;

              const isDragHover =
                dragState?.hoverTarget?.row === r &&
                dragState?.hoverTarget?.col === c &&
                isLegal;

              return (
                <button
                  key={`cell-${r}-${c}`}
                  type="button"
                  data-row={r}
                  data-col={c}
                  onClick={handleDelegatedCellClick}
                  aria-label={`棋盘交叉点 ${r + 1}行${c + 1}列`}
                  className="absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--xq-accent-gold)]"
                  style={{
                    left: `${xPct}%`,
                    top: `${yPct}%`,
                    width: '11.11%',
                    height: '10%',
                    zIndex: hasPiece ? 10 : 5,
                  }}
                >
                  {/* 拖拽悬停合法交点吸附环 */}
                  {isDragHover && (
                    <span
                      className="absolute inset-[10%] rounded-full border-2 pointer-events-none"
                      style={{
                        borderColor: 'var(--xq-accent-gold)',
                        backgroundColor: 'rgba(184, 134, 45, 0.16)',
                      }}
                    />
                  )}

                  {/* 上一步起点微框 */}
                  {(isLastFrom || isLastTo) && (!hasPiece || blindfoldMode === 'hide-pieces') && (
                    <span
                      className="w-3.5 h-3.5 rounded-sm border-2 opacity-70"
                      style={{ borderColor: 'var(--xq-accent-gold)' }}
                    />
                  )}

                  {/* 盲棋模式下选中交点的触控确认环 */}
                  {blindfoldMode === 'hide-pieces' &&
                    selectedSquare?.row === r &&
                    selectedSquare?.col === c && (
                      <span
                        className="absolute inset-[14%] rounded-full border-2 pointer-events-none z-25"
                        style={{
                          borderColor: 'var(--xq-accent-gold)',
                          backgroundColor: 'rgba(184, 134, 45, 0.22)',
                          boxShadow: '0 0 0 3px rgba(184, 134, 45, 0.2)',
                        }}
                      />
                    )}

                  {/* 违例事前预警朱砂虚线环（长将 / 长捉风险） */}
                  {foulWarn && isLegal && (
                    <span
                      className="absolute inset-[4%] rounded-full border-2 border-dashed pointer-events-none z-25 flex items-start justify-end"
                      style={{
                        borderColor: 'var(--xq-eval-red)',
                        backgroundColor: foulWarn.level === 'loss' ? 'rgba(163, 51, 44, 0.22)' : 'rgba(163, 51, 44, 0.12)',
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

                  {/* 危险雷达：送子预警（落下去会白吃/亏子） */}
                  {radarUnsafe && isLegal && !foulWarn && !isConfirmTarget && (
                    <span
                      title={radarUnsafe.reason}
                      className={`absolute rounded-full border-dashed pointer-events-none z-24 flex items-start justify-end ${
                        hasPiece ? 'inset-[4%] border-[3px]' : 'inset-[8%] border-2'
                      }`}
                      style={{
                        borderColor: 'var(--xq-radar-warn)',
                        backgroundColor: 'var(--xq-radar-warn-bg)',
                      }}
                    >
                      <span
                        className="text-[9px] font-bold leading-none px-1 py-0.5 rounded-sm -mt-1 -mr-1"
                        style={{ backgroundColor: 'var(--xq-radar-warn)', color: 'var(--xq-text-on-accent)' }}
                      >
                        险
                      </span>
                    </span>
                  )}

                  {/* 落子二次确认锚环 */}
                  {isConfirmTarget && isLegal && (
                    <span
                      className="absolute inset-[6%] rounded-full border-[3px] pointer-events-none z-30 flex items-center justify-center"
                      style={{
                        borderColor: 'var(--xq-accent-gold)',
                        backgroundColor: 'rgba(158, 104, 27, 0.22)',
                        boxShadow: '0 0 0 3px rgba(158, 104, 27, 0.28)',
                      }}
                    >
                      <span
                        className="text-[10px] font-bold px-1.5 py-0.5 rounded-sm text-white"
                        style={{ backgroundColor: 'var(--xq-accent-gold)' }}
                      >
                        确认
                      </span>
                    </span>
                  )}

                  {/* 合法落点：青白玉珠点 / 朱砂吃子锁定环 */}
                  {isLegal && !hasPiece && !foulWarn && !radarUnsafe && !isConfirmTarget && (
                    <span
                      className="w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full shadow-xs transition-transform"
                      style={{
                        backgroundColor: 'var(--xq-accent-jade)',
                        boxShadow: '0 0 0 3px rgba(42, 112, 83, 0.22)',
                      }}
                    />
                  )}
                  {isLegal && hasPiece && !foulWarn && !radarUnsafe && !isConfirmTarget && (
                    <span
                      className="absolute inset-[4%] rounded-full border-[3px] pointer-events-none z-20 flex items-start justify-start"
                      style={{
                        borderColor: radarCapture === 'free' || radarCapture === 'good' ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)',
                        boxShadow: '0 0 0 2px rgba(255,255,255,0.45)',
                      }}
                    >
                      {(radarCapture === 'free' || radarCapture === 'good') && (
                        <span
                          className="text-[9px] font-bold leading-none px-1 py-0.5 rounded-sm text-white -mt-1 -ml-1"
                          style={{ backgroundColor: 'var(--xq-accent-jade)' }}
                        >
                          {radarCapture === 'free' ? '白吃' : '赚'}
                        </span>
                      )}
                    </span>
                  )}

                  {/* 零基础阻挡解释微标（如蹩马腿 / 塞象眼） */}
                  {isBlockedTarget && blockedHintSquare && (
                    <span
                      className="absolute inset-[8%] rounded-full border-2 border-dashed pointer-events-none z-35 flex items-center justify-center"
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
                      className="absolute inset-[2%] rounded-full border-[2.5px] pointer-events-none z-30"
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
                      style={{ backgroundColor: 'var(--xq-accent-gold)' }}
                    />
                  )}
                </button>
              );
            })
          )}

          {/* Layer 3: 立体木雕棋子渲染层（全盲模式下隐藏棋子） */}
          {blindfoldMode !== 'hide-pieces' && pieces.map((p) => {
            const xPct = (COL_X(p.col, flipped) / 900) * 100;
            const yPct = (ROW_Y(p.row, flipped) / 1000) * 100;
            const isSelected = selectedSquare?.row === p.row && selectedSquare?.col === p.col;
            const isLast = lastMove?.toRow === p.row && lastMove?.toCol === p.col;
            const isHinted = hintSquare?.row === p.row && hintSquare?.col === p.col;
            const isKingChecked = p.type === 'general' && inCheckCamp === p.camp;
            const pieceThreat = threatSet.get(`${p.row},${p.col}`);
            const isDraggingThis = dragState?.fromRow === p.row && dragState?.fromCol === p.col;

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
                className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer transition-[left,top,transform,opacity] duration-180 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                  isSelected || isLast || isDraggingThis ? 'will-change-[left,top,transform]' : ''
                } ${isDraggingThis ? 'opacity-20' : isSelected ? 'scale-[1.07]' : 'hover:scale-[1.04]'}`}
                style={{
                  left: `${xPct}%`,
                  top: `${yPct}%`,
                  width: '9.8%',
                  aspectRatio: '1 / 1',
                  zIndex: isSelected ? 25 : 15,
                }}
              >
                {isKingChecked && (
                  <span
                    className="absolute -inset-1 rounded-full border-2 pointer-events-none"
                    style={{
                      borderColor: 'var(--xq-eval-red)',
                      boxShadow: '0 0 12px rgba(163, 51, 44, 0.78)',
                    }}
                  />
                )}
                {!isKingChecked && pieceThreat && (
                  <span
                    title={pieceThreat.reason}
                    className="absolute -inset-1 rounded-full border-2 border-dashed pointer-events-none flex items-start justify-end"
                    style={{
                      borderColor: pieceThreat.severity === 'high' ? 'var(--xq-eval-red)' : 'var(--xq-radar-warn)',
                    }}
                  >
                    <span
                      className="text-[9px] font-bold leading-none px-1 py-0.5 rounded-sm -mt-1 -mr-1 shadow-xs"
                      style={{
                        backgroundColor: pieceThreat.severity === 'high' ? 'var(--xq-eval-red)' : 'var(--xq-radar-warn)',
                        color: 'var(--xq-text-on-accent)',
                      }}
                    >
                      危
                    </span>
                  </span>
                )}
                <XiangqiPiece
                  piece={p}
                  craftStyle={craftStyle}
                  isSelected={isSelected}
                  isLastMove={isLast}
                  isHinted={isHinted}
                  useSharedSymbol
                />
              </div>
            );
          })}

          {/* 拖拽中的浮起棋子（通过 dragGhostRef 120fps 直接更新坐标，零 React 重渲染） */}
          {blindfoldMode !== 'hide-pieces' && dragState && (
            <div
              ref={dragGhostRef}
              className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none z-40 scale-115 drop-shadow-2xl will-change-[left,top]"
              style={{
                left: `${dragPosRef.current.xPct}%`,
                top: `${dragPosRef.current.yPct}%`,
                width: '10.4%',
                aspectRatio: '1 / 1',
              }}
            >
              <XiangqiPiece
                piece={dragState.piece}
                craftStyle={craftStyle}
                isSelected
                isLastMove={false}
                isHinted={false}
                useSharedSymbol
              />
            </div>
          )}

          {/* 触控拖拽放大准星镜（Touch Loupe）：手指靠近底线或边线时清晰呈现落点坐标与吃子/违例状态 */}
          {blindfoldMode !== 'hide-pieces' &&
            dragState &&
            dragState.pointerType === 'touch' &&
            dragState.hoverTarget && (() => {
              const ht = dragState.hoverTarget;
              const isLegalDrop = legalSet.has(`${ht.row},${ht.col}`);
              const targetPiece = board[ht.row]?.[ht.col];
              const foulWarn = foulWarningTargets?.get(`${ht.row},${ht.col}`);
              const radarWarn = radarUnsafeTargets?.get(`${ht.row},${ht.col}`);
              const fileLabel =
                dragState.piece.camp === 'red'
                  ? `${RED_FILES_LABEL[ht.col]}路`
                  : `${BLACK_FILES_LABEL[ht.col]}路`;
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
                  } z-45 flex items-center gap-2 px-2.5 py-1.5 rounded-xl border shadow-lg xq-elevated`}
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
                      craftStyle={craftStyle}
                      isSelected={false}
                      useSharedSymbol
                    />
                  </div>
                  <div className="min-w-0 leading-tight">
                    <div className="text-xs font-serif-sc font-bold xq-text-primary whitespace-nowrap">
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

          {/* 新中式水墨飞白 + 吃子残影 + 书法呼号特效层 */}
          {moveEffect && inkEffectsEnabled && (
            <div key={`fx-${moveEffect.id}`} className="absolute inset-0 pointer-events-none z-32 overflow-hidden">
              {moveEffect.capturedPiece && (
                <div
                  className="absolute animate-captured-ghost"
                  style={{
                    left: `${(COL_X(moveEffect.col, flipped) / 900) * 100}%`,
                    top: `${(ROW_Y(moveEffect.row, flipped) / 1000) * 100}%`,
                    width: '9.8%',
                    aspectRatio: '1 / 1',
                  }}
                >
                  <XiangqiPiece
                    piece={moveEffect.capturedPiece}
                    craftStyle={craftStyle}
                    isSelected={false}
                    isLastMove={false}
                    isHinted={false}
                    useSharedSymbol
                  />
                </div>
              )}

              <div
                className="absolute w-10 h-10 rounded-full border-2 animate-ink-ripple"
                style={{
                  left: `${(COL_X(moveEffect.col, flipped) / 900) * 100}%`,
                  top: `${(ROW_Y(moveEffect.row, flipped) / 1000) * 100}%`,
                  borderColor:
                    moveEffect.isCheck || moveEffect.isCapture
                      ? 'var(--xq-eval-red)'
                      : 'rgba(60, 45, 32, 0.58)',
                }}
              />

              <div
                className="absolute"
                style={{
                  left: `${(COL_X(moveEffect.col, flipped) / 900) * 100}%`,
                  top: `${(ROW_Y(moveEffect.row, flipped) / 1000) * 100}%`,
                }}
              >
                {[
                  [-22, -16, -24, 5],
                  [24, -14, 20, 6],
                  [-18, 20, 35, 5],
                  [21, 18, -18, 6],
                  [0, -26, 8, 4],
                  [26, 2, 42, 4],
                  [-26, 3, -36, 4],
                  [10, -22, 16, 3],
                  [-11, 22, -12, 3],
                  [6, 24, 28, 3],
                ].map(([dx, dy, rot, size], i) => (
                  <span
                    key={i}
                    className="absolute rounded-full animate-ink-splash"
                    style={
                      {
                        width: `${size}px`,
                        height: `${size}px`,
                        backgroundColor:
                          moveEffect.isCheck || moveEffect.isCapture
                            ? i % 2 === 0
                              ? 'var(--xq-eval-red)'
                              : '#2D2821'
                            : i % 2 === 0
                            ? 'rgba(45, 40, 33, 0.72)'
                            : 'var(--xq-accent-gold)',
                        '--dx': `${dx}px`,
                        '--dy': `${dy}px`,
                        '--rot': `${rot}deg`,
                      } as React.CSSProperties
                    }
                  />
                ))}
              </div>

              {moveEffect.calloutText && !(sealStamp?.variant === 'mate' && moveEffect.calloutText === '绝杀') && (
                <div
                  className="absolute animate-calligraphy-callout font-calligraphy text-2xl sm:text-3xl tracking-widest drop-shadow-md whitespace-nowrap"
                  style={{
                    left: `${Math.min(86, Math.max(14, (COL_X(moveEffect.col, flipped) / 900) * 100))}%`,
                    top: `${Math.max(14, (ROW_Y(moveEffect.row, flipped) / 1000) * 100)}%`,
                    color: moveEffect.isCheck ? '#9E2623' : '#2D2821',
                    textShadow: '0 2px 6px rgba(244, 239, 226, 0.92)',
                  }}
                >
                  {moveEffect.calloutText}
                </div>
              )}
            </div>
          )}

          {/* 落子朱砂微尘扩散特效（兼容未接入 moveEffect 的模块） */}
          {!moveEffect && dustBurst && (
            <div
              key={dustBurst.id}
              className="absolute pointer-events-none z-30"
              style={{
                left: `${(COL_X(dustBurst.col, flipped) / 900) * 100}%`,
                top: `${(ROW_Y(dustBurst.row, flipped) / 1000) * 100}%`,
              }}
            >
              {[
                [-16, -12],
                [18, -10],
                [-14, 15],
                [15, 16],
                [0, -20],
                [20, 2],
              ].map(([dx, dy], i) => (
                <span
                  key={i}
                  className="absolute w-1.5 h-1.5 rounded-full animate-dust-particle"
                  style={
                    {
                      backgroundColor: dustBurst.isCapture ? 'var(--xq-eval-red)' : 'var(--xq-accent-gold)',
                      '--dx': `${dx}px`,
                      '--dy': `${dy}px`,
                    } as React.CSSProperties
                  }
                />
              ))}
            </div>
          )}
          {/* 终局大剧场 / 印章落款仪式 */}
          {sealStamp && sealStamp.variant === 'mate' && inkEffectsEnabled ? (() => {
            const focalPos = sealStamp.defeatedKingPos ?? sealStamp.lethalMovePos ?? { row: 4.5, col: 4 };
            const focalX = (COL_X(focalPos.col, flipped) / 900) * 100;
            const focalY = (ROW_Y(focalPos.row, flipped) / 1000) * 100;
            const lethalPos = sealStamp.lethalMovePos;
            const lethalX = lethalPos ? (COL_X(lethalPos.col, flipped) / 900) * 100 : null;
            const lethalY = lethalPos ? (ROW_Y(lethalPos.row, flipped) / 1000) * 100 : null;
            const isRedWin = sealStamp.tone === 'red';
            const bannerLabel = isRedWin ? '红 方 胜' : sealStamp.tone === 'black' ? '黑 方 胜' : '平 局';

            return (
              <button
                type="button"
                onClick={onDismissSeal}
                aria-label="收起绝杀终局画面"
                className="absolute inset-0 z-35 flex items-center justify-center cursor-pointer overflow-hidden text-left"
              >
                {/* 1. 全盘水墨聚光幕布：聚焦被绝杀将帅宫城 */}
                <span
                  aria-hidden="true"
                  className="absolute inset-0 animate-mate-vignette pointer-events-none"
                  style={{
                    background: `radial-gradient(circle at ${focalX}% ${focalY}%, rgba(168, 40, 34, 0.24) 0%, rgba(28, 17, 14, 0.56) 36%, rgba(14, 10, 9, 0.8) 100%)`,
                  }}
                />

                {/* 2. 致命落点星芒余波（若与将帅位置不同） */}
                {lethalX !== null && lethalY !== null && (
                  <span
                    aria-hidden="true"
                    className="absolute w-14 h-14 rounded-full border-2 animate-mate-shockwave-inner pointer-events-none"
                    style={{
                      left: `${lethalX}%`,
                      top: `${lethalY}%`,
                      borderColor: 'rgba(222, 182, 92, 0.9)',
                    }}
                  />
                )}

                {/* 3. 被擒将帅点位：双重震波 + 飞白剑气十字斩 + 16道水墨金箔星芒 */}
                <span
                  aria-hidden="true"
                  className="absolute w-16 h-16 rounded-full border-[3px] animate-mate-shockwave-outer pointer-events-none"
                  style={{
                    left: `${focalX}%`,
                    top: `${focalY}%`,
                    borderColor: isRedWin ? '#D94336' : '#CFA952',
                  }}
                />
                <span
                  aria-hidden="true"
                  className="absolute w-14 h-14 rounded-full border-2 animate-mate-shockwave-inner pointer-events-none"
                  style={{
                    left: `${focalX}%`,
                    top: `${focalY}%`,
                    borderColor: '#E8C56E',
                  }}
                />

                {/* 主飞白横扫剑气 */}
                <span
                  aria-hidden="true"
                  className="absolute w-[115%] h-3.5 sm:h-4 rounded-full animate-mate-slash pointer-events-none"
                  style={
                    {
                      left: `${focalX}%`,
                      top: `${focalY}%`,
                      background:
                        'linear-gradient(90deg, transparent 0%, rgba(182,42,36,0.85) 20%, rgba(255,232,174,0.98) 50%, rgba(182,42,36,0.85) 80%, transparent 100%)',
                      '--slash-angle': '-26deg',
                      '--slash-delay': '0ms',
                    } as React.CSSProperties
                  }
                />
                {/* 次交叉剑气 */}
                <span
                  aria-hidden="true"
                  className="absolute w-[95%] h-2.5 rounded-full animate-mate-slash pointer-events-none"
                  style={
                    {
                      left: `${focalX}%`,
                      top: `${focalY}%`,
                      background:
                        'linear-gradient(90deg, transparent 0%, rgba(212,174,84,0.8) 25%, rgba(255,248,224,0.98) 50%, rgba(212,174,84,0.8) 75%, transparent 100%)',
                      '--slash-angle': '34deg',
                      '--slash-delay': '90ms',
                    } as React.CSSProperties
                  }
                />

                {/* 16 道水墨与金箔破散粒子 */}
                <span
                  aria-hidden="true"
                  className="absolute pointer-events-none"
                  style={{ left: `${focalX}%`, top: `${focalY}%` }}
                >
                  {[
                    [-92, -56, -42, 7, 20],
                    [96, -50, 38, 8, 30],
                    [-78, 68, 52, 7, 40],
                    [86, 62, -30, 8, 25],
                    [0, -102, 12, 6, 35],
                    [104, 4, 65, 6, 45],
                    [-104, -6, -65, 6, 30],
                    [42, -88, 22, 5, 60],
                    [-48, -84, -22, 5, 50],
                    [50, 86, 18, 5, 70],
                    [-44, 90, -18, 5, 55],
                    [72, -18, 40, 4, 90],
                    [-74, 22, -38, 4, 85],
                    [22, -62, 15, 6, 100],
                    [-24, 64, -15, 6, 95],
                    [14, 104, 28, 5, 80],
                  ].map(([dx, dy, rot, size, delay], i) => (
                    <span
                      key={i}
                      className="absolute rounded-full animate-mate-ember"
                      style={
                        {
                          width: `${size}px`,
                          height: `${size}px`,
                          backgroundColor: i % 3 === 0 ? '#E8C56E' : i % 3 === 1 ? '#C83B32' : '#241E1A',
                          '--dx': `${dx}px`,
                          '--dy': `${dy}px`,
                          '--rot': `${rot}deg`,
                          '--ember-delay': `${delay}ms`,
                        } as React.CSSProperties
                      }
                    />
                  ))}
                </span>

                {/* 4. 中央雕印「绝杀」金边宣纸大印砸落 */}
                <div className="relative flex flex-col items-center justify-center pointer-events-none px-4">
                  {/* 印章落地金环扩散 */}
                  <span
                    aria-hidden="true"
                    className="absolute w-44 h-44 sm:w-52 sm:h-52 rounded-2xl border-2 animate-mate-seal-halo"
                    style={{ borderColor: 'rgba(232, 197, 110, 0.78)' }}
                  />

                  <div
                    className="relative animate-mate-seal-slam px-7 py-5 sm:px-9 sm:py-6 rounded-2xl border-[3px] shadow-2xl flex flex-col items-center"
                    style={{
                      background:
                        'radial-gradient(circle at 38% 30%, rgba(250, 245, 232, 0.97) 0%, rgba(235, 223, 198, 0.96) 100%)',
                      borderColor: isRedWin ? '#9E2623' : '#26211C',
                      boxShadow:
                        '0 20px 50px rgba(0, 0, 0, 0.55), inset 0 0 0 4px rgba(212, 174, 84, 0.42)',
                    }}
                  >
                    {/* 印章四角回纹装饰框 */}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-1.5 rounded-xl border"
                      style={{ borderColor: isRedWin ? 'rgba(158, 38, 35, 0.38)' : 'rgba(38, 33, 28, 0.36)' }}
                    />

                    <span
                      className="text-[11px] sm:text-xs font-serif-sc font-bold tracking-[0.35em] px-2.5 py-0.5 rounded-sm mb-1.5"
                      style={{
                        backgroundColor: isRedWin ? '#9E2623' : '#26211C',
                        color: '#F5EFE0',
                      }}
                    >
                      {bannerLabel}
                    </span>

                    <span
                      className="font-calligraphy text-5xl sm:text-6xl tracking-[0.18em] leading-none pl-[0.18em]"
                      style={{
                        color: isRedWin ? '#9E2623' : '#221D18',
                        textShadow: '0 2px 0 rgba(212, 174, 84, 0.35)',
                      }}
                    >
                      {sealStamp.text}
                    </span>

                    {sealStamp.subtitle && (
                      <span
                        className="animate-mate-subtitle text-xs sm:text-sm font-serif-sc font-semibold mt-2 text-center"
                        style={{ color: '#5A4732' }}
                      >
                        {sealStamp.subtitle}
                      </span>
                    )}

                    <span
                      className="animate-mate-subtitle text-[10px] font-medium mt-1.5 tracking-wider"
                      style={{ color: 'rgba(90, 71, 50, 0.72)' }}
                    >
                      轻触任意处收起印章
                    </span>
                  </div>
                </div>
              </button>
            );
          })() : sealStamp ? (
            <button
              type="button"
              onClick={onDismissSeal}
              aria-label="收起终局印章"
              className="absolute inset-0 z-35 flex items-center justify-center bg-black/10 cursor-pointer"
            >
              <div
                className="animate-seal-stamp px-6 py-4 rounded-xl border-[3px] shadow-2xl flex flex-col items-center gap-1"
                style={{
                  backgroundColor: 'rgba(244, 239, 226, 0.92)',
                  borderColor:
                    sealStamp.tone === 'red'
                      ? '#9E2623'
                      : sealStamp.tone === 'black'
                      ? '#24201C'
                      : '#8E5D16',
                  color:
                    sealStamp.tone === 'red'
                      ? '#9E2623'
                      : sealStamp.tone === 'black'
                      ? '#24201C'
                      : '#8E5D16',
                }}
              >
                <span className="font-calligraphy text-4xl sm:text-5xl tracking-widest leading-none">
                  {sealStamp.text}
                </span>
                {sealStamp.subtitle && (
                  <span className="text-xs font-serif-sc font-semibold opacity-85 mt-1">
                    {sealStamp.subtitle}
                  </span>
                )}
                <span className="text-[10px] font-medium opacity-75 mt-0.5">轻触收起印章</span>
              </div>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
});
