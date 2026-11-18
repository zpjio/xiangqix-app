import React from 'react';
import { Piece, PieceCraftStyle } from '../types/xiangqi';
import { PIECE_LABELS } from '../utils/xiangqiRules';

interface XiangqiPieceProps {
  piece: Piece;
  craftStyle: PieceCraftStyle;
  isSelected?: boolean;
  isLastMove?: boolean;
  isHinted?: boolean;
  sizeClass?: string;
  useSharedSymbol?: boolean;
}

const OCTAGON_PTS = '50,15 75,25 85,50 75,75 50,85 25,75 15,50 25,25';

/**
 * 棋盘共享棋子弦纹 SVG Symbol 定义（挂载于 XiangqiBoard 一次，32 枚棋子通过 <use> 复用，减少 ~70% SVG 节点）
 */
export const XiangqiPieceSharedDefs: React.FC = React.memo(() => (
  <svg width="0" height="0" className="absolute pointer-events-none overflow-hidden" aria-hidden="true">
    <defs>
      <symbol id="xq-piece-ring-red" viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="47.5" fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="1" />
        <circle cx="50" cy="50" r="44" fill="none" stroke="currentColor" strokeWidth="2.4" strokeOpacity="0.88" />
        <circle cx="50" cy="50" r="38" fill="none" stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.6" />
        <polygon points="50,6 53,10 50,14 47,10" fill="currentColor" fillOpacity="0.72" />
        <polygon points="50,86 53,90 50,94 47,90" fill="currentColor" fillOpacity="0.72" />
        <polygon points="6,50 10,47 14,50 10,53" fill="currentColor" fillOpacity="0.72" />
        <polygon points="86,50 90,47 94,50 90,53" fill="currentColor" fillOpacity="0.72" />
      </symbol>
      <symbol id="xq-piece-ring-red-gen" viewBox="0 0 100 100">
        <use href="#xq-piece-ring-red" />
        <g stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.65" fill="none">
          <path d="M27,27 L33,27 M27,27 L27,33" />
          <path d="M73,27 L67,27 M73,27 L73,33" />
          <path d="M27,73 L33,73 M27,73 L27,67" />
          <path d="M73,73 L67,73 M73,73 L73,67" />
        </g>
      </symbol>
      <symbol id="xq-piece-ring-black" viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="47.5" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
        <circle cx="50" cy="50" r="44" fill="none" stroke="currentColor" strokeWidth="2.4" strokeOpacity="0.88" />
        <polygon points={OCTAGON_PTS} fill="none" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.75" />
        <rect x="47.5" y="7.5" width="5" height="5" fill="currentColor" fillOpacity="0.75" />
        <rect x="47.5" y="87.5" width="5" height="5" fill="currentColor" fillOpacity="0.75" />
        <rect x="7.5" y="47.5" width="5" height="5" fill="currentColor" fillOpacity="0.75" />
        <rect x="87.5" y="47.5" width="5" height="5" fill="currentColor" fillOpacity="0.75" />
      </symbol>
      <symbol id="xq-piece-ring-black-gen" viewBox="0 0 100 100">
        <use href="#xq-piece-ring-black" />
        <g stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.7" fill="none">
          <path d="M30,28 L35,28 M30,28 L30,33" />
          <path d="M70,28 L65,28 M70,28 L70,33" />
          <path d="M30,72 L35,72 M30,72 L30,67" />
          <path d="M70,72 L65,72 M70,72 L70,67" />
        </g>
      </symbol>
    </defs>
  </svg>
));

export const XiangqiPiece: React.FC<XiangqiPieceProps> = React.memo(
  ({
    piece,
    craftStyle,
    isSelected = false,
    isLastMove = false,
    isHinted = false,
    sizeClass = 'w-full h-full',
    useSharedSymbol = false,
  }) => {
    const isRed = piece.camp === 'red';
    const label = PIECE_LABELS[piece.camp][piece.type];

    const surfaceClass =
      craftStyle === 'boxwood-ebony'
        ? isRed
          ? 'piece-boxwood-red'
          : 'piece-ebony-black'
        : craftStyle === 'ebony-gilt'
        ? isRed
          ? 'piece-ebony-red'
          : 'piece-ebony-black'
        : 'piece-jade-token';

    const ringColor =
      craftStyle === 'boxwood-ebony'
        ? isRed
          ? 'var(--xq-piece-ring-red)'
          : 'var(--xq-piece-ring-gold)'
        : craftStyle === 'ebony-gilt'
        ? isRed
          ? 'var(--xq-piece-ring-crimson)'
          : 'var(--xq-piece-ring-gold)'
        : isRed
        ? 'var(--xq-piece-ring-red)'
        : 'var(--xq-piece-ring-ink)';

    const textColor =
      craftStyle === 'boxwood-ebony'
        ? isRed
          ? 'var(--xq-engraved-red)'
          : 'var(--xq-engraved-gold)'
        : craftStyle === 'ebony-gilt'
        ? isRed
          ? 'var(--xq-engraved-crimson-gold)'
          : 'var(--xq-engraved-gold)'
        : isRed
        ? 'var(--xq-engraved-red)'
        : 'var(--xq-engraved-ink)';

    const sharedHref = isRed
      ? piece.type === 'general'
        ? '#xq-piece-ring-red-gen'
        : '#xq-piece-ring-red'
      : piece.type === 'general'
      ? '#xq-piece-ring-black-gen'
      : '#xq-piece-ring-black';

    return (
      <div
        className={`relative aspect-square rounded-full select-none flex items-center justify-center transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] xq-piece-shell ${surfaceClass} ${sizeClass} ${
          isSelected ? '-translate-y-1 scale-[1.09]' : ''
        }`}
        style={{
          boxShadow: isSelected
            ? '0 0 0 2.5px var(--xq-accent-gold), 0 11px 20px -3px rgba(24, 16, 8, 0.52)'
            : isHinted
            ? '0 0 0 2.5px var(--xq-accent-jade), 0 6px 14px -2px rgba(42,112,83,0.45)'
            : isLastMove
            ? '0 0 0 1.5px var(--xq-accent-gold), var(--xq-piece-shadow-main)'
            : undefined,
        }}
      >
        <svg
          viewBox="0 0 100 100"
          className="absolute inset-0 w-full h-full pointer-events-none"
          style={{ color: ringColor }}
          aria-hidden="true"
        >
          {useSharedSymbol ? (
            <use href={sharedHref} width="100" height="100" />
          ) : (
            <>
              <circle cx="50" cy="50" r="47.5" fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="1" />
              <circle cx="50" cy="50" r="44" fill="none" stroke={ringColor} strokeWidth="2.4" strokeOpacity="0.88" />
              {isRed ? (
                <>
                  <circle cx="50" cy="50" r="38" fill="none" stroke={ringColor} strokeWidth="1.2" strokeOpacity="0.6" />
                  <polygon points="50,6 53,10 50,14 47,10" fill={ringColor} fillOpacity="0.72" />
                  <polygon points="50,86 53,90 50,94 47,90" fill={ringColor} fillOpacity="0.72" />
                  <polygon points="6,50 10,47 14,50 10,53" fill={ringColor} fillOpacity="0.72" />
                  <polygon points="86,50 90,47 94,50 90,53" fill={ringColor} fillOpacity="0.72" />
                  {piece.type === 'general' && (
                    <g stroke={ringColor} strokeWidth="1.2" strokeOpacity="0.65" fill="none">
                      <path d="M27,27 L33,27 M27,27 L27,33" />
                      <path d="M73,27 L67,27 M73,27 L73,33" />
                      <path d="M27,73 L33,73 M27,73 L27,67" />
                      <path d="M73,73 L67,73 M73,73 L73,67" />
                    </g>
                  )}
                </>
              ) : (
                <>
                  <polygon
                    points={OCTAGON_PTS}
                    fill="none"
                    stroke={ringColor}
                    strokeWidth="1.5"
                    strokeOpacity="0.75"
                  />
                  <rect x="47.5" y="7.5" width="5" height="5" fill={ringColor} fillOpacity="0.75" />
                  <rect x="47.5" y="87.5" width="5" height="5" fill={ringColor} fillOpacity="0.75" />
                  <rect x="7.5" y="47.5" width="5" height="5" fill={ringColor} fillOpacity="0.75" />
                  <rect x="87.5" y="47.5" width="5" height="5" fill={ringColor} fillOpacity="0.75" />
                  {piece.type === 'general' && (
                    <g stroke={ringColor} strokeWidth="1.2" strokeOpacity="0.7" fill="none">
                      <path d="M30,28 L35,28 M30,28 L30,33" />
                      <path d="M70,28 L65,28 M70,28 L70,33" />
                      <path d="M30,72 L35,72 M30,72 L30,67" />
                      <path d="M70,72 L65,72 M70,72 L70,67" />
                    </g>
                  )}
                </>
              )}
            </>
          )}
        </svg>

        <span
          className="relative font-serif-sc font-black leading-none tracking-normal xq-piece-glyph"
          style={{
            color: textColor,
            textShadow:
              craftStyle === 'ebony-gilt' || (!isRed && craftStyle === 'boxwood-ebony')
                ? '0 1.2px 1.2px rgba(0,0,0,0.72), 0 -0.5px 0 rgba(255,235,180,0.22)'
                : '0 1px 0 rgba(255,250,240,0.62), 0 -0.6px 0.8px rgba(80,32,20,0.26)',
          }}
        >
          {label}
        </span>
      </div>
    );
  }
);
