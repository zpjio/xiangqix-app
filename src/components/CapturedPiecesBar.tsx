import React from 'react';
import { Camp, Piece } from '../types/xiangqi';
import { PIECE_LABELS } from '../utils/xiangqiRules';

interface CapturedPiecesBarProps {
  capturedByTop: Piece[];
  capturedByBottom: Piece[];
  topCamp: Camp;
  netRedAdvantage: number; // positive = Red ahead
  openingName?: string | null;
  analysisEnabled?: boolean;
}

export const CapturedPiecesBar: React.FC<CapturedPiecesBarProps> = React.memo(({
  capturedByTop,
  capturedByBottom,
  topCamp,
  netRedAdvantage,
  openingName,
  analysisEnabled = false,
}) => {
  const totalCaptured = capturedByTop.length + capturedByBottom.length;
  if (!analysisEnabled && totalCaptured === 0) {
    return null;
  }

  const formatAdv = () => {
    if (Math.abs(netRedAdvantage) < 0.1) return '子力均势';
    const absVal = Math.abs(netRedAdvantage);
    return netRedAdvantage > 0 ? `红优 +${absVal}` : `黑优 +${absVal}`;
  };

  const renderCapturedGlyphs = (pieces: Piece[], viewerCamp: Camp) => {
    if (pieces.length === 0) {
      return <span className="text-[11px] xq-text-muted">无吃子</span>;
    }
    const maxVisible = 7;
    const shown = pieces.slice(0, maxVisible);
    const overflow = pieces.length - maxVisible;
    return (
      <span className="inline-flex items-center gap-1 font-serif-sc text-xs leading-none">
        {shown.map((p, i) => (
          <span
            key={`${p.id}-${i}`}
            className="font-bold"
            style={{
              color: p.camp === 'red' ? 'var(--xq-eval-red)' : 'var(--xq-text-primary)',
            }}
            title={`${viewerCamp === 'red' ? '红方' : '黑方'}吃掉${PIECE_LABELS[p.camp][p.type]}`}
          >
            {PIECE_LABELS[p.camp][p.type]}
          </span>
        ))}
        {overflow > 0 && <span className="text-[10px] font-mono-tabular xq-text-muted">+{overflow}</span>}
      </span>
    );
  };

  const advColor =
    netRedAdvantage > 0.5
      ? 'var(--xq-eval-red)'
      : netRedAdvantage < -0.5
      ? 'var(--xq-text-primary)'
      : 'var(--xq-text-muted)';

  const visibleOpening = analysisEnabled ? openingName : null;

  return (
    <div
      className="xq-board-stage px-1 py-0.5 flex items-center justify-between gap-2 text-[11px]"
    >
      <div className="flex items-center gap-2 min-w-0 truncate">
        {visibleOpening ? (
          <span className="font-serif-sc font-medium xq-text-primary truncate" title={visibleOpening}>
            定式 · {visibleOpening}
          </span>
        ) : (
          <div className="flex items-center gap-1.5 min-w-0 truncate">
            <span className="xq-text-muted shrink-0">吃子</span>
            {renderCapturedGlyphs(capturedByBottom, topCamp === 'red' ? 'black' : 'red')}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {visibleOpening && capturedByBottom.length + capturedByTop.length > 0 && (
          <>
            <span className="hidden sm:inline-flex items-center gap-1">
              {renderCapturedGlyphs(capturedByBottom, topCamp === 'red' ? 'black' : 'red')}
            </span>
            {analysisEnabled && <span aria-hidden="true" className="hidden sm:inline xq-text-muted">·</span>}
          </>
        )}
        {analysisEnabled ? (
          <span className="font-mono-tabular font-semibold whitespace-nowrap" style={{ color: advColor }}>
            {formatAdv()}
          </span>
        ) : (
          capturedByTop.length > 0 && (
            <div className="flex items-center gap-1.5 min-w-0 truncate">
              <span className="xq-text-muted shrink-0">对方吃子</span>
              {renderCapturedGlyphs(capturedByTop, topCamp)}
            </div>
          )
        )}
      </div>
    </div>
  );
});
