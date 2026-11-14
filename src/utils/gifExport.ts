import { applyPalette, GIFEncoder, quantize } from 'gifenc';
import { BoardMaterial, GameEndState, MoveRecord } from '../types/xiangqi';
import { applyMoveOnBoard, BoardMatrix, parseFen, PIECE_LABELS } from './xiangqiRules';

export interface GifReplayPayload {
  redName: string;
  blackName: string;
  openingName?: string | null;
  baseFen: string;
  moves: MoveRecord[];
  flipped: boolean;
  boardMaterial: BoardMaterial;
  endState: GameEndState | null;
  onProgress?: (pct: number) => void;
}

const BOARD_PALETTES: Record<BoardMaterial, { paper1: string; paper2: string; line: string }> = {
  xuanpaper: { paper1: '#E6D2AB', paper2: '#D5B988', line: '#3C2D20' },
  nanmu: { paper1: '#DFB06E', paper2: '#C28A48', line: '#2F1D0E' },
  qinghua: { paper1: '#E3EBE8', paper2: '#CBD9D6', line: '#1E3442' },
};

function drawBoardFrame(
  ctx: CanvasRenderingContext2D,
  opts: {
    W: number;
    H: number;
    board: BoardMatrix;
    flipped: boolean;
    boardMaterial: BoardMaterial;
    redName: string;
    blackName: string;
    ply: number;
    totalPlies: number;
    notation: string;
    winRateRed: number;
    lastMove: { fromRow: number; fromCol: number; toRow: number; toCol: number } | null;
    endBanner?: string | null;
  }
) {
  const { W, H, board, flipped, boardMaterial, redName, blackName, ply, totalPlies, notation, winRateRed, lastMove, endBanner } = opts;

  ctx.fillStyle = '#EFE8D5';
  ctx.fillRect(0, 0, W, H);

  // 顶部标题栏
  ctx.fillStyle = '#9E2623';
  ctx.fillRect(18, 16, 26, 26);
  ctx.fillStyle = '#FAF6EE';
  ctx.font = 'bold 17px "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('象', 31, 30);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#2D2821';
  ctx.font = 'bold 16px "Noto Serif SC", serif';
  ctx.fillText(`${redName} vs ${blackName}`, 52, 34);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#6C6254';
  ctx.font = 'bold 13px "JetBrains Mono", monospace';
  ctx.fillText(`第 ${ply}/${totalPlies} 手`, W - 18, 34);

  // 实时胜率条
  const barX = 18;
  const barY = 50;
  const barW = W - 36;
  const barH = 10;
  const redW = Math.max(4, Math.min(barW - 4, Math.round((winRateRed / 100) * barW)));
  ctx.fillStyle = '#2A2623';
  ctx.fillRect(barX, barY, barW, barH);
  ctx.fillStyle = '#A3332C';
  ctx.fillRect(barX, barY, redW, barH);

  // 紫檀边框与棋盘
  const palette = BOARD_PALETTES[boardMaterial] || BOARD_PALETTES.xuanpaper;
  const frameX = 18;
  const frameY = 70;
  const frameW = W - 36;
  const frameH = 450;
  ctx.fillStyle = '#332016';
  ctx.fillRect(frameX, frameY, frameW, frameH);

  const innerX = frameX + 12;
  const innerY = frameY + 12;
  const innerW = frameW - 24;
  const innerH = frameH - 24;
  ctx.fillStyle = palette.paper1;
  ctx.fillRect(innerX, innerY, innerW, innerH);

  const cellW = innerW / 9;
  const cellH = innerH / 10;
  const ox = innerX + cellW / 2;
  const oy = innerY + cellH / 2;

  ctx.strokeStyle = palette.line;
  ctx.lineWidth = 1.2;
  for (let r = 0; r < 10; r++) {
    ctx.beginPath();
    ctx.moveTo(ox, oy + r * cellH);
    ctx.lineTo(ox + 8 * cellW, oy + r * cellH);
    ctx.stroke();
  }
  for (let c = 0; c < 9; c++) {
    const x = ox + c * cellW;
    ctx.beginPath();
    if (c === 0 || c === 8) {
      ctx.moveTo(x, oy);
      ctx.lineTo(x, oy + 9 * cellH);
    } else {
      ctx.moveTo(x, oy);
      ctx.lineTo(x, oy + 4 * cellH);
      ctx.moveTo(x, oy + 5 * cellH);
      ctx.lineTo(x, oy + 9 * cellH);
    }
    ctx.stroke();
  }

  // 九宫
  ctx.beginPath();
  ctx.moveTo(ox + 3 * cellW, oy);
  ctx.lineTo(ox + 5 * cellW, oy + 2 * cellH);
  ctx.moveTo(ox + 5 * cellW, oy);
  ctx.lineTo(ox + 3 * cellW, oy + 2 * cellH);
  ctx.moveTo(ox + 3 * cellW, oy + 7 * cellH);
  ctx.lineTo(ox + 5 * cellW, oy + 9 * cellH);
  ctx.moveTo(ox + 5 * cellW, oy + 7 * cellH);
  ctx.lineTo(ox + 3 * cellW, oy + 9 * cellH);
  ctx.stroke();

  // 楚河汉界
  ctx.fillStyle = palette.line;
  ctx.font = 'bold 16px "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(flipped ? '漢 界' : '楚 河', ox + 2 * cellW, oy + 4.5 * cellH);
  ctx.fillText(flipped ? '楚 河' : '漢 界', ox + 6 * cellW, oy + 4.5 * cellH);

  // 上手起点/终点标识
  if (lastMove) {
    const pts = [
      { r: lastMove.fromRow, c: lastMove.fromCol, alpha: 0.45 },
      { r: lastMove.toRow, c: lastMove.toCol, alpha: 0.9 },
    ];
    for (const pt of pts) {
      const dc = flipped ? 8 - pt.c : pt.c;
      const dr = flipped ? 9 - pt.r : pt.r;
      const x = ox + dc * cellW;
      const y = oy + dr * cellH;
      ctx.strokeStyle = `rgba(194, 134, 42, ${pt.alpha})`;
      ctx.lineWidth = 2;
      ctx.strokeRect(x - cellW * 0.44, y - cellH * 0.44, cellW * 0.88, cellH * 0.88);
    }
  }

  // 棋子
  const pieceR = Math.min(cellW, cellH) * 0.42;
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 9; c++) {
      const p = board[r][c];
      if (!p) continue;
      const dc = flipped ? 8 - c : c;
      const dr = flipped ? 9 - r : r;
      const px = ox + dc * cellW;
      const py = oy + dr * cellH;

      ctx.beginPath();
      ctx.arc(px, py, pieceR, 0, Math.PI * 2);
      ctx.fillStyle = p.camp === 'red' ? '#EFE0C3' : '#2C2622';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(px, py, pieceR * 0.84, 0, Math.PI * 2);
      ctx.strokeStyle = p.camp === 'red' ? '#9E2623' : '#CFA952';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = p.camp === 'red' ? '#9E2623' : '#D4AE54';
      ctx.font = `bold ${Math.round(pieceR * 1.05)}px "Noto Serif SC", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(PIECE_LABELS[p.camp][p.type], px, py + 1);
    }
  }

  // 终局印章浮印
  if (endBanner) {
    ctx.save();
    ctx.translate(W / 2, frameY + frameH / 2);
    ctx.rotate(-0.08);
    ctx.fillStyle = 'rgba(244, 239, 226, 0.92)';
    ctx.fillRect(-74, -30, 148, 60);
    ctx.strokeStyle = '#9E2623';
    ctx.lineWidth = 3;
    ctx.strokeRect(-74, -30, 148, 60);
    ctx.fillStyle = '#9E2623';
    ctx.font = 'bold 28px "Noto Serif SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(endBanner, 0, 1);
    ctx.restore();
  }

  // 底部字幕条
  ctx.fillStyle = '#2D2821';
  ctx.font = 'bold 17px "Noto Serif SC", serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(notation, 18, H - 24);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#756A5A';
  ctx.font = '500 12px "PingFang SC", sans-serif';
  ctx.fillText('象棋X · 动态复盘', W - 18, H - 24);
}

export async function exportAnimatedGifReplay(payload: GifReplayPayload): Promise<'shared' | 'downloaded'> {
  const W = 440;
  const H = 580;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('不支持 Canvas GIF 导出');

  const gif = GIFEncoder();
  const parsed = parseFen(payload.baseFen);
  let board = parsed.board;
  const totalPlies = payload.moves.length;

  const pushFrame = (
    curBoard: BoardMatrix,
    ply: number,
    notation: string,
    winRateRed: number,
    lastMove: { fromRow: number; fromCol: number; toRow: number; toCol: number } | null,
    delay: number,
    endBanner?: string | null
  ) => {
    drawBoardFrame(ctx, {
      W,
      H,
      board: curBoard,
      flipped: payload.flipped,
      boardMaterial: payload.boardMaterial,
      redName: payload.redName,
      blackName: payload.blackName,
      ply,
      totalPlies,
      notation,
      winRateRed,
      lastMove,
      endBanner,
    });
    const imgData = ctx.getImageData(0, 0, W, H);
    const palette = quantize(imgData.data, 64);
    const index = applyPalette(imgData.data, palette);
    gif.writeFrame(index, W, H, { palette, delay, repeat: 0 });
  };

  // 起手帧
  pushFrame(board, 0, payload.openingName ? `布局 · ${payload.openingName}` : '开局列阵', 50, null, 700, null);
  payload.onProgress?.(5);

  const stepStride = totalPlies > 85 ? 2 : 1;
  for (let i = 0; i < totalPlies; i++) {
    const m = payload.moves[i];
    board = applyMoveOnBoard(board, m.fromRow, m.fromCol, m.toRow, m.toCol).nextBoard;
    const isLast = i === totalPlies - 1;
    if (stepStride === 1 || i % stepStride === 0 || isLast) {
      const endSeal = isLast && payload.endState ? payload.endState.label : null;
      const delay = isLast ? 1800 : 520;
      const moveLabel = `${m.camp === 'red' ? '红' : '黑'}：${m.notation}`;
      pushFrame(
        board,
        m.ply,
        isLast && payload.endState ? `${moveLabel} · ${payload.endState.label}` : moveLabel,
        m.winRateRed ?? 50,
        { fromRow: m.fromRow, fromCol: m.fromCol, toRow: m.toRow, toCol: m.toCol },
        delay,
        endSeal
      );
    }
    if (i % 4 === 0) {
      payload.onProgress?.(Math.min(95, Math.round(((i + 1) / totalPlies) * 90) + 5));
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  gif.finish();
  payload.onProgress?.(100);

  const rawBytes = gif.bytes();
  const safeBuffer = new Uint8Array(rawBytes.length);
  safeBuffer.set(rawBytes);
  const blob = new Blob([safeBuffer.buffer], { type: 'image/gif' });
  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `xiangqix-replay-${stamp}.gif`;
  const file = new File([blob], filename, { type: 'image/gif' });

  if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({
        title: `${payload.redName} vs ${payload.blackName} · 象棋X动态复盘`,
        files: [file],
      });
      return 'shared';
    } catch {
      // fallback to download
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}
