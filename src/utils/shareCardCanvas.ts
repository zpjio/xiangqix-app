import { BoardMaterial, ClubAssignmentReceipt, GameEndState, MoveRecord } from '../types/xiangqi';
import { computePhaseAccuracy } from './engineClient';
import {
  blobToDataUrl,
  detectPlatformEnvironment,
  openPosterPreviewModal,
} from './platformBridge';
import { BoardMatrix, PIECE_LABELS } from './xiangqiRules';

export interface ShareCardPayload {
  redName: string;
  blackName: string;
  openingName?: string | null;
  board: BoardMatrix;
  flipped: boolean;
  boardMaterial: BoardMaterial;
  moves: MoveRecord[];
  endState: GameEndState | null;
}

const BOARD_PALETTES: Record<BoardMaterial, { paper1: string; paper2: string; line: string }> = {
  xuanpaper: { paper1: '#E6D2AB', paper2: '#D5B988', line: '#3C2D20' },
  nanmu: { paper1: '#DFB06E', paper2: '#C28A48', line: '#2F1D0E' },
  qinghua: { paper1: '#E3EBE8', paper2: '#CBD9D6', line: '#1E3442' },
};

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export async function generateBattleReportPng(payload: ShareCardPayload): Promise<{ blob: Blob; filename: string }> {
  const W = 900;
  const H = 1320;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器不支持 Canvas 2D 导出');

  // 1. 宣纸底色
  ctx.fillStyle = '#EFE8D5';
  ctx.fillRect(0, 0, W, H);

  // 典雅双细线框
  ctx.strokeStyle = 'rgba(45, 40, 33, 0.16)';
  ctx.lineWidth = 2;
  roundRectPath(ctx, 24, 24, W - 48, H - 48, 24);
  ctx.stroke();

  // 2. 顶部印章 + 标题
  ctx.fillStyle = '#9E2623';
  roundRectPath(ctx, 52, 52, 56, 56, 12);
  ctx.fill();
  ctx.fillStyle = '#FAF6EE';
  ctx.font = 'bold 34px "Noto Serif SC", "Songti SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('象', 80, 81);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#2D2821';
  ctx.font = 'bold 32px "Noto Serif SC", "Songti SC", serif';
  ctx.fillText('象棋X · 对局战报', 124, 78, W - 176);

  const dateText = new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
  ctx.fillStyle = '#6C6254';
  ctx.font = '500 20px "Plus Jakarta Sans", "PingFang SC", sans-serif';
  const subLine = `${payload.redName}（红） vs ${payload.blackName}（黑）  ·  ${payload.moves.length}手  ·  ${dateText}`;
  ctx.fillText(subLine, 124, 108, W - 176);

  if (payload.openingName) {
    ctx.fillStyle = '#9E681B';
    ctx.font = '600 21px "Noto Serif SC", "PingFang SC", sans-serif';
    ctx.fillText(`布局阵型：${payload.openingName}`, 52, 146, W - 104);
  }

  // 3. 棋盘终局快照 (centered 580 x 644)
  const palette = BOARD_PALETTES[payload.boardMaterial] || BOARD_PALETTES.xuanpaper;
  const frameX = 152;
  const frameY = 172;
  const frameW = 596;
  const frameH = 656;

  // 紫檀框
  const frameGrad = ctx.createLinearGradient(frameX, frameY, frameX + frameW, frameY + frameH);
  frameGrad.addColorStop(0, '#4B3224');
  frameGrad.addColorStop(1, '#261710');
  ctx.fillStyle = frameGrad;
  roundRectPath(ctx, frameX, frameY, frameW, frameH, 18);
  ctx.fill();

  const innerX = frameX + 18;
  const innerY = frameY + 18;
  const innerW = frameW - 36;
  const innerH = frameH - 36;

  const boardGrad = ctx.createRadialGradient(
    innerX + innerW * 0.42,
    innerY + innerH * 0.35,
    30,
    innerX + innerW * 0.5,
    innerY + innerH * 0.5,
    innerW * 0.8
  );
  boardGrad.addColorStop(0, palette.paper1);
  boardGrad.addColorStop(1, palette.paper2);
  ctx.fillStyle = boardGrad;
  roundRectPath(ctx, innerX, innerY, innerW, innerH, 10);
  ctx.fill();

  const cellW = innerW / 9;
  const cellH = innerH / 10;
  const ox = innerX + cellW / 2;
  const oy = innerY + cellH / 2;

  ctx.strokeStyle = palette.line;
  ctx.lineWidth = 1.6;

  // 10 横线
  for (let r = 0; r < 10; r++) {
    ctx.beginPath();
    ctx.moveTo(ox, oy + r * cellH);
    ctx.lineTo(ox + 8 * cellW, oy + r * cellH);
    ctx.stroke();
  }
  // 外框纵线 + 内纵线分段
  for (let c = 0; c < 9; c++) {
    const x = ox + c * cellW;
    if (c === 0 || c === 8) {
      ctx.beginPath();
      ctx.moveTo(x, oy);
      ctx.lineTo(x, oy + 9 * cellH);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(x, oy);
      ctx.lineTo(x, oy + 4 * cellH);
      ctx.moveTo(x, oy + 5 * cellH);
      ctx.lineTo(x, oy + 9 * cellH);
      ctx.stroke();
    }
  }
  // 九宫斜线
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
  ctx.font = 'bold 26px "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(payload.flipped ? '漢  界' : '楚  河', ox + 2 * cellW, oy + 4.5 * cellH);
  ctx.fillText(payload.flipped ? '楚  河' : '漢  界', ox + 6 * cellW, oy + 4.5 * cellH);

  // 绘制棋子
  const pieceR = Math.min(cellW, cellH) * 0.42;
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 9; c++) {
      const p = payload.board[r][c];
      if (!p) continue;
      const drawCol = payload.flipped ? 8 - c : c;
      const drawRow = payload.flipped ? 9 - r : r;
      const px = ox + drawCol * cellW;
      const py = oy + drawRow * cellH;

      ctx.save();
      ctx.shadowColor = 'rgba(20, 14, 8, 0.35)';
      ctx.shadowBlur = 5;
      ctx.shadowOffsetY = 2;
      ctx.beginPath();
      ctx.arc(px, py, pieceR, 0, Math.PI * 2);
      ctx.fillStyle = p.camp === 'red' ? '#EFE0C3' : '#2C2622';
      ctx.fill();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(px, py, pieceR * 0.85, 0, Math.PI * 2);
      ctx.strokeStyle = p.camp === 'red' ? '#9E2623' : '#CFA952';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.fillStyle = p.camp === 'red' ? '#9E2623' : '#D4AE54';
      ctx.font = `bold ${Math.round(pieceR * 1.05)}px "Noto Serif SC", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(PIECE_LABELS[p.camp][p.type], px, py + 1);
    }
  }

  // 4. 胜率走势曲线 & 终局裁决
  const panelY = 852;
  ctx.fillStyle = '#F6F1E4';
  roundRectPath(ctx, 52, panelY, W - 104, 175, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(45, 40, 33, 0.1)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#2D2821';
  ctx.font = 'bold 22px "Noto Serif SC", serif';
  const verdictStr = payload.endState ? `${payload.endState.label} · ${payload.endState.detail}` : '对局推演局面战报';
  ctx.fillText(verdictStr, 76, panelY + 38, W - 152);

  // 胜率线
  const gx = 76;
  const gy = panelY + 56;
  const gw = W - 152;
  const gh = 92;
  ctx.fillStyle = 'rgba(45, 40, 33, 0.04)';
  roundRectPath(ctx, gx, gy, gw, gh, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(45, 40, 33, 0.15)';
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(gx, gy + gh / 2);
  ctx.lineTo(gx + gw, gy + gh / 2);
  ctx.stroke();
  ctx.setLineDash([]);

  const ratedMoves = payload.moves.filter((m) => typeof m.winRateRed === 'number');
  if (ratedMoves.length > 0) {
    const pts = [50, ...ratedMoves.map((m) => m.winRateRed as number)];
    ctx.strokeStyle = '#9E2623';
    ctx.lineWidth = 3;
    ctx.beginPath();
    pts.forEach((wr, idx) => {
      const px = gx + (idx / Math.max(1, pts.length - 1)) * gw;
      const py = gy + gh - (wr / 100) * gh;
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  } else {
    ctx.fillStyle = '#756A5A';
    ctx.font = '500 18px "PingFang SC", sans-serif';
    ctx.fillText('提示：运行「一键全盘复盘」后，战报长图将自动绘入完整胜率折线与三阶段精准度', gx + 18, gy + 54);
  }

  // 5. 精准度三阶段统计卡片
  const accY = 1048;
  const reviewed = payload.moves.filter((m) => m.quality !== undefined);
  const calcOverall = (camp: 'red' | 'black') => {
    const list = reviewed.filter((m) => m.camp === camp);
    if (list.length === 0) return null;
    const avgLoss = list.reduce((acc, m) => acc + Math.min(350, Math.max(0, -(m.deltaCp ?? 0))), 0) / list.length;
    return Math.max(25, Math.min(99, Math.round(100 - avgLoss * 0.22)));
  };
  const redAcc = calcOverall('red');
  const blackAcc = calcOverall('black');
  const phases = computePhaseAccuracy(payload.moves);

  const boxW = (W - 104 - 24) / 2;
  ctx.fillStyle = '#F6F1E4';
  roundRectPath(ctx, 52, accY, boxW, 130, 16);
  ctx.fill();
  roundRectPath(ctx, 52 + boxW + 24, accY, boxW, 130, 16);
  ctx.fill();

  ctx.fillStyle = '#756A5A';
  ctx.font = '500 19px "PingFang SC", sans-serif';
  ctx.fillText('红方 / 黑方整局精准度', 76, accY + 38);
  ctx.fillStyle = '#9E2623';
  ctx.font = 'bold 34px "JetBrains Mono", monospace';
  ctx.fillText(redAcc !== null ? `${redAcc}%` : '--', 76, accY + 86);
  ctx.fillStyle = '#2D2821';
  ctx.fillText(blackAcc !== null ? `/  ${blackAcc}%` : '/  --', 172, accY + 86);

  const rightX = 52 + boxW + 24 + 24;
  ctx.fillStyle = '#756A5A';
  ctx.font = '500 19px "PingFang SC", sans-serif';
  ctx.fillText('开局 · 中局 · 残局精准度', rightX, accY + 38);
  ctx.fillStyle = '#2D2821';
  ctx.font = 'bold 26px "JetBrains Mono", monospace';
  const pStr = `${phases.opening ?? '--'}%  ·  ${phases.middlegame ?? '--'}%  ·  ${phases.endgame ?? '--'}%`;
  ctx.fillText(pStr, rightX, accY + 86);

  // 底部落款
  ctx.fillStyle = '#756A5A';
  ctx.font = '500 18px "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.fillText('象棋X · 亚象联专业棋规与本地引擎研盘战报', W / 2, H - 54);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('战报图片生成失败'));
    }, 'image/png');
  });

  const stamp = new Date().toISOString().slice(0, 10);
  return { blob, filename: `xiangqix-report-${stamp}.png` };
}

async function triggerShareOrDownloadBlob(blob: Blob, filename: string, title: string): Promise<'shared' | 'downloaded'> {
  const env = detectPlatformEnvironment();
  const file = new File([blob], filename, { type: 'image/png' });

  // 1. 在微信内置浏览器 / 微信小程序 / 原生 App WebView 中，<a download="blob:..."> 常被拦截，
  //    优先弹出高清 Base64 海报预览层，支持微信原生长按转发好友/保存相册及 Native 相册桥接
  if (env.isWeChat || env.isNativeApp) {
    try {
      const dataUrl = await blobToDataUrl(blob);
      openPosterPreviewModal({ dataUrl, filename, title });
      return 'shared';
    } catch {
      // ignore and continue fallback
    }
  }

  // 2. 支持系统级 Web Share API Level 2 文件分享的现代移动端浏览器
  if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ title, files: [file] });
      return 'shared';
    } catch (err) {
      // 用户主动取消分享时不额外报错，但在移动端依然提供长按预览兜底
      if ((err as Error)?.name === 'AbortError') {
        return 'shared';
      }
    }
  }

  // 3. 移动端触屏浏览器同时弹出长按保存预览窗，避免手机浏览器下载目录深藏找不到图
  if (env.isMobileTouch) {
    try {
      const dataUrl = await blobToDataUrl(blob);
      openPosterPreviewModal({ dataUrl, filename, title });
      return 'downloaded';
    } catch {
      // fallback to anchor download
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

export async function shareOrDownloadReport(payload: ShareCardPayload): Promise<'shared' | 'downloaded'> {
  const { blob, filename } = await generateBattleReportPng(payload);
  return triggerShareOrDownloadBlob(blob, filename, `${payload.redName} vs ${payload.blackName} · 象棋X战报`);
}

function drawMiniBoardForPoster(
  ctx: CanvasRenderingContext2D,
  board: BoardMatrix,
  flipped: boolean,
  boardMaterial: BoardMaterial,
  frameX: number,
  frameY: number,
  frameW: number,
  frameH: number
) {
  const palette = BOARD_PALETTES[boardMaterial] || BOARD_PALETTES.xuanpaper;
  const frameGrad = ctx.createLinearGradient(frameX, frameY, frameX + frameW, frameY + frameH);
  frameGrad.addColorStop(0, '#4B3224');
  frameGrad.addColorStop(1, '#261710');
  ctx.fillStyle = frameGrad;
  roundRectPath(ctx, frameX, frameY, frameW, frameH, 18);
  ctx.fill();

  const innerX = frameX + 16;
  const innerY = frameY + 16;
  const innerW = frameW - 32;
  const innerH = frameH - 32;

  ctx.fillStyle = palette.paper1;
  roundRectPath(ctx, innerX, innerY, innerW, innerH, 10);
  ctx.fill();

  const cellW = innerW / 9;
  const cellH = innerH / 10;
  const ox = innerX + cellW / 2;
  const oy = innerY + cellH / 2;

  ctx.strokeStyle = palette.line;
  ctx.lineWidth = 1.5;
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

  ctx.fillStyle = palette.line;
  ctx.font = 'bold 24px "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(flipped ? '漢  界' : '楚  河', ox + 2 * cellW, oy + 4.5 * cellH);
  ctx.fillText(flipped ? '楚  河' : '漢  界', ox + 6 * cellW, oy + 4.5 * cellH);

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
      ctx.arc(px, py, pieceR * 0.85, 0, Math.PI * 2);
      ctx.strokeStyle = p.camp === 'red' ? '#9E2623' : '#CFA952';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = p.camp === 'red' ? '#9E2623' : '#D4AE54';
      ctx.font = `bold ${Math.round(pieceR * 1.05)}px "Noto Serif SC", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(PIECE_LABELS[p.camp][p.type], px, py + 1);
    }
  }
}

export async function shareOrDownloadDuelPoster(params: {
  title: string;
  subtitle: string;
  board: BoardMatrix;
  flipped: boolean;
  boardMaterial: BoardMaterial;
  qrUrl: string;
  rankLabel?: string;
  mystery?: boolean;
  hintIdea?: string;
}): Promise<'shared' | 'downloaded'> {
  const QRCode = (await import('qrcode')).default;
  const W = 820;
  const H = 1160;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('不支持海报导出');

  ctx.fillStyle = '#EFE8D5';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = params.mystery ? 'rgba(158, 38, 35, 0.28)' : 'rgba(45, 40, 33, 0.16)';
  ctx.lineWidth = 2;
  roundRectPath(ctx, 22, 22, W - 44, H - 44, 24);
  ctx.stroke();

  // 朱砂章
  ctx.fillStyle = '#9E2623';
  roundRectPath(ctx, 50, 50, 52, 52, 12);
  ctx.fill();
  ctx.fillStyle = '#FAF6EE';
  ctx.font = 'bold 30px "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(params.mystery ? '解' : '象', 76, 77);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#2D2821';
  ctx.font = 'bold 30px "Noto Serif SC", serif';
  const mainTitle = params.mystery ? `${params.title || '悬念残局'} · 红先几步绝杀？` : params.title || '象棋X · 局面拆招卡';
  ctx.fillText(mainTitle, 118, 76, W - 168);

  ctx.fillStyle = params.mystery ? '#9E2623' : '#6C6254';
  ctx.font = '600 18px "PingFang SC", sans-serif';
  ctx.fillText(params.mystery ? '答案已隐藏 · 扫码独立推演破局' : params.subtitle, 118, 104, W - 168);

  drawMiniBoardForPoster(ctx, params.board, params.flipped, params.boardMaterial, 112, 138, 596, 656);

  // 二维码区域
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, params.qrUrl, {
    width: 210,
    margin: 1,
    color: { dark: '#2D2821', light: '#FAF6EE' },
  });

  const footY = 830;
  ctx.fillStyle = '#F6F1E4';
  roundRectPath(ctx, 50, footY, W - 100, 260, 20);
  ctx.fill();
  ctx.strokeStyle = params.mystery ? 'rgba(158, 38, 35, 0.24)' : 'rgba(45, 40, 33, 0.12)';
  ctx.stroke();

  ctx.drawImage(qrCanvas, 78, footY + 25, 210, 210);

  ctx.fillStyle = '#2D2821';
  ctx.font = 'bold 26px "Noto Serif SC", serif';
  ctx.fillText(params.mystery ? '扫码进入悬念残局自测' : '微信 / 相机扫码直达摆盘拆招', 320, footY + 78, W - 360);

  ctx.fillStyle = '#584F42';
  ctx.font = '500 18px "PingFang SC", sans-serif';
  if (params.mystery) {
    const teaser = params.hintIdea ? `锦囊：${params.hintIdea.slice(0, 34)}${params.hintIdea.length > 34 ? '…' : ''}` : '不露招法提示 · 全凭真实杀力独立破阵';
    ctx.fillText(teaser, 320, footY + 122, W - 360);
  } else {
    ctx.fillText('支持免登录直接入局演练、本地引擎算杀复盘', 320, footY + 122, W - 360);
  }

  if (params.rankLabel) {
    ctx.fillStyle = '#9E681B';
    ctx.font = '600 20px "Noto Serif SC", serif';
    ctx.fillText(`${params.mystery ? '出题棋手自测' : '分享棋手自测'}：${params.rankLabel}`, 320, footY + 174);
  }

  ctx.fillStyle = '#756A5A';
  ctx.font = '500 16px "PingFang SC", sans-serif';
  ctx.fillText('象棋X · 新中式专业移动对弈研盘', 320, footY + 220);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('海报生成失败'))), 'image/png');
  });
  return triggerShareOrDownloadBlob(
    blob,
    `${params.mystery ? 'xiangqix-mystery' : 'xiangqix-duel'}-${new Date().toISOString().slice(0, 10)}.png`,
    mainTitle
  );
}

export async function shareOrDownloadDailyStreakCard(params: {
  dateKey: string;
  dailyNumber: number;
  puzzleTitle: string;
  stepsUsed: number;
  parSteps: number;
  percentile: number;
  streakDays: number;
  rankName: string;
  board: BoardMatrix;
  boardMaterial: BoardMaterial;
  qrUrl: string;
}): Promise<'shared' | 'downloaded'> {
  const QRCode = (await import('qrcode')).default;
  const W = 820;
  const H = 1180;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('不支持战绩卡导出');

  ctx.fillStyle = '#EFE8D5';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(45, 40, 33, 0.16)';
  ctx.lineWidth = 2;
  roundRectPath(ctx, 22, 22, W - 44, H - 44, 24);
  ctx.stroke();

  ctx.fillStyle = '#9E2623';
  roundRectPath(ctx, 50, 48, 54, 54, 12);
  ctx.fill();
  ctx.fillStyle = '#FAF6EE';
  ctx.font = 'bold 30px "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('象', 77, 76);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#2D2821';
  ctx.font = 'bold 28px "Noto Serif SC", serif';
  ctx.fillText(`象棋X · 每日一局 #${params.dailyNumber}`, 120, 74);
  ctx.fillStyle = '#6C6254';
  ctx.font = '500 18px "JetBrains Mono", monospace';
  ctx.fillText(`${params.dateKey}  ·  ${params.puzzleTitle}`, 120, 104);

  // 关键战绩横幅
  ctx.fillStyle = '#F6F1E4';
  roundRectPath(ctx, 50, 132, W - 100, 120, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(158, 104, 27, 0.32)';
  ctx.stroke();

  const colW = (W - 100) / 3;
  const metrics = [
    { label: '破局步数', val: `${params.stepsUsed} 步`, sub: `标准 ${params.parSteps} 步` },
    { label: '同日超越', val: `${params.percentile}%`, sub: '棋友破局效率' },
    { label: '连续打卡', val: `${params.streakDays} 天`, sub: params.rankName },
  ];
  metrics.forEach((m, i) => {
    const cx = 50 + colW * i + colW / 2;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#756A5A';
    ctx.font = '500 17px "PingFang SC", sans-serif';
    ctx.fillText(m.label, cx, 166);
    ctx.fillStyle = i === 1 ? '#9E2623' : '#2D2821';
    ctx.font = 'bold 32px "JetBrains Mono", monospace';
    ctx.fillText(m.val, cx, 206);
    ctx.fillStyle = '#8E5D16';
    ctx.font = '500 15px "PingFang SC", sans-serif';
    ctx.fillText(m.sub, cx, 234);
  });

  drawMiniBoardForPoster(ctx, params.board, false, params.boardMaterial, 148, 276, 524, 578);

  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, params.qrUrl, {
    width: 180,
    margin: 1,
    color: { dark: '#2D2821', light: '#FAF6EE' },
  });

  const footY = 884;
  ctx.fillStyle = '#F6F1E4';
  roundRectPath(ctx, 50, footY, W - 100, 232, 18);
  ctx.fill();
  ctx.drawImage(qrCanvas, 78, footY + 26, 180, 180);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#2D2821';
  ctx.font = 'bold 26px "Noto Serif SC", serif';
  ctx.fillText('扫码载入今日杀局自测', 290, footY + 90);
  ctx.fillStyle = '#584F42';
  ctx.font = '500 19px "PingFang SC", sans-serif';
  ctx.fillText('每日同题残局训练，看看你能几步破局', 290, footY + 132);
  ctx.fillStyle = '#756A5A';
  ctx.font = '500 16px "PingFang SC", sans-serif';
  ctx.fillText('象棋X · 每天三分钟保持敏锐杀气', 290, footY + 182);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('战绩卡生成失败'))), 'image/png');
  });
  return triggerShareOrDownloadBlob(blob, `xiangqix-daily-${params.dateKey}.png`, `象棋X 每日一局 #${params.dailyNumber}`);
}

function drawWrappedCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number
): number {
  let line = '';
  let curY = y;
  for (const ch of text) {
    const testLine = line + ch;
    if (ctx.measureText(testLine).width > maxWidth && line.length > 0) {
      ctx.fillText(line, x, curY);
      line = ch;
      curY += lineHeight;
    } else {
      line = testLine;
    }
  }
  if (line) {
    ctx.fillText(line, x, curY);
    curY += lineHeight;
  }
  return curY;
}

export async function shareOrDownloadMbtiCard(params: {
  code: string;
  title: string;
  badge: string;
  tagline: string;
  description: string;
  strength: string;
  blindspot: string;
  soulmate: string;
  nemesis: string;
  axes: { aggression: number; tactical: number; risk: number; pace: number };
  rankName: string;
  elo: number;
  gamesSampled: number;
}): Promise<'shared' | 'downloaded'> {
  const W = 900;
  const H = 1280;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器不支持名片导出');

  // 1. 宣纸底色与双框
  ctx.fillStyle = '#EFE8D5';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(45, 40, 33, 0.16)';
  ctx.lineWidth = 2;
  roundRectPath(ctx, 24, 24, W - 48, H - 48, 24);
  ctx.stroke();

  // 2. 顶部印章 + 标题
  ctx.fillStyle = '#9E2623';
  roundRectPath(ctx, 56, 56, 56, 56, 12);
  ctx.fill();
  ctx.fillStyle = '#FAF6EE';
  ctx.font = 'bold 34px "Noto Serif SC", "Songti SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('象', 84, 85);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#2D2821';
  ctx.font = 'bold 30px "Noto Serif SC", "Songti SC", serif';
  ctx.fillText('象棋X · 我的棋风 MBTI 人格卡', 128, 82);

  ctx.fillStyle = '#6C6254';
  ctx.font = '500 18px "JetBrains Mono", monospace';
  ctx.fillText(
    `${params.rankName} · ${params.elo} ELO · ${params.gamesSampled > 0 ? `基于 ${params.gamesSampled} 局真实对弈` : '情景快测画像'}`,
    128,
    110
  );

  // 3. 主体人格大印章横幅
  ctx.fillStyle = '#F6F1E4';
  roundRectPath(ctx, 56, 148, W - 112, 240, 22);
  ctx.fill();
  ctx.strokeStyle = 'rgba(158, 104, 27, 0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // 右上角朱砂四字母方印
  ctx.fillStyle = '#9E2623';
  roundRectPath(ctx, W - 216, 180, 128, 72, 12);
  ctx.fill();
  ctx.fillStyle = '#FAF6EE';
  ctx.textAlign = 'center';
  ctx.font = 'bold 34px "JetBrains Mono", monospace';
  ctx.fillText(params.code, W - 152, 228);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#8E5D16';
  ctx.font = '600 18px "PingFang SC", sans-serif';
  ctx.fillText(params.badge, 92, 200);

  ctx.fillStyle = '#2D2821';
  ctx.font = 'bold 58px "Noto Serif SC", "Songti SC", serif';
  ctx.fillText(params.title, 92, 268);

  ctx.fillStyle = '#9E2623';
  ctx.font = '600 24px "Noto Serif SC", "PingFang SC", serif';
  ctx.fillText(`「${params.tagline}」`, 92, 314);

  ctx.fillStyle = '#584F42';
  ctx.font = '500 19px "PingFang SC", sans-serif';
  drawWrappedCanvasText(ctx, params.description, 92, 354, W - 184, 28);

  // 4. 四维棋风分布条
  const barBoxY = 416;
  ctx.fillStyle = '#F6F1E4';
  roundRectPath(ctx, 56, barBoxY, W - 112, 370, 22);
  ctx.fill();
  ctx.strokeStyle = 'rgba(45, 40, 33, 0.12)';
  ctx.stroke();

  ctx.fillStyle = '#2D2821';
  ctx.font = 'bold 24px "Noto Serif SC", serif';
  ctx.fillText('四维棋风雷达分布', 92, barBoxY + 46);

  const dims = [
    { left: 'A 猛攻', right: 'D 稳守', val: params.axes.aggression, color: '#A3332C' },
    { left: 'T 杀伐', right: 'S 阵地', val: params.axes.tactical, color: '#9E681B' },
    { left: 'R 奇袭', right: 'C 精密', val: params.axes.risk, color: '#3B6896' },
    { left: 'F 闪电', right: 'M 深思', val: params.axes.pace, color: '#2A7053' },
  ];

  dims.forEach((d, idx) => {
    const rowY = barBoxY + 100 + idx * 66;
    const isLeft = d.val >= 50;
    const pct = isLeft ? d.val : 100 - d.val;

    ctx.textAlign = 'left';
    ctx.fillStyle = isLeft ? '#2D2821' : '#8B8070';
    ctx.font = `${isLeft ? 'bold' : '500'} 19px "PingFang SC", sans-serif`;
    ctx.fillText(d.left, 92, rowY);

    ctx.textAlign = 'right';
    ctx.fillStyle = !isLeft ? '#2D2821' : '#8B8070';
    ctx.font = `${!isLeft ? 'bold' : '500'} 19px "PingFang SC", sans-serif`;
    ctx.fillText(d.right, W - 92, rowY);

    // 进度轨道
    const barX = 196;
    const barW = W - 392;
    const barY = rowY - 14;
    ctx.fillStyle = '#E4DAC4';
    roundRectPath(ctx, barX, barY, barW, 14, 7);
    ctx.fill();

    ctx.fillStyle = d.color;
    const fillW = Math.max(24, (d.val / 100) * barW);
    roundRectPath(ctx, barX, barY, fillW, 14, 7);
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#584F42';
    ctx.font = '600 15px "JetBrains Mono", monospace';
    ctx.fillText(`${isLeft ? d.left.slice(0, 1) : d.right.slice(0, 1)} ${pct}%`, W / 2, rowY + 22);
  });

  // 5. 棋风优劣势 & 天敌搭档卡
  const detailY = 814;
  ctx.fillStyle = '#F6F1E4';
  roundRectPath(ctx, 56, detailY, W - 112, 330, 22);
  ctx.fill();
  ctx.strokeStyle = 'rgba(45, 40, 33, 0.12)';
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#2A7053';
  ctx.font = 'bold 20px "PingFang SC", sans-serif';
  ctx.fillText('核心杀手锏', 92, detailY + 48);
  ctx.fillStyle = '#2D2821';
  ctx.font = '500 19px "PingFang SC", sans-serif';
  drawWrappedCanvasText(ctx, params.strength, 92, detailY + 80, W - 184, 28);

  ctx.fillStyle = '#A6651A';
  ctx.font = 'bold 20px "PingFang SC", sans-serif';
  ctx.fillText('易踩坑点', 92, detailY + 150);
  ctx.fillStyle = '#2D2821';
  ctx.font = '500 19px "PingFang SC", sans-serif';
  drawWrappedCanvasText(ctx, params.blindspot, 92, detailY + 182, W - 184, 28);

  // 底部搭档与天敌分隔区
  ctx.strokeStyle = 'rgba(45, 40, 33, 0.12)';
  ctx.beginPath();
  ctx.moveTo(92, detailY + 236);
  ctx.lineTo(W - 92, detailY + 236);
  ctx.stroke();

  ctx.fillStyle = '#6C6254';
  ctx.font = '500 17px "PingFang SC", sans-serif';
  ctx.fillText('最佳拍档', 92, detailY + 272);
  ctx.fillStyle = '#2A7053';
  ctx.font = 'bold 22px "Noto Serif SC", serif';
  ctx.fillText(params.soulmate, 92, detailY + 304);

  ctx.fillStyle = '#6C6254';
  ctx.font = '500 17px "PingFang SC", sans-serif';
  ctx.fillText('宿命天敌', W / 2 + 20, detailY + 272);
  ctx.fillStyle = '#9E2623';
  ctx.font = 'bold 22px "Noto Serif SC", serif';
  ctx.fillText(params.nemesis, W / 2 + 20, detailY + 304);

  // 6. 页脚落款
  ctx.textAlign = 'center';
  ctx.fillStyle = '#756A5A';
  ctx.font = '500 18px "PingFang SC", sans-serif';
  ctx.fillText('象棋X · 零基础破冰 × 丢子预警 × 棋风 MBTI', W / 2, H - 62);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('名片生成失败'))), 'image/png');
  });
  return triggerShareOrDownloadBlob(blob, `xiangqix-mbti-${params.code}.png`, `我的象棋X棋风：${params.title} (${params.code})`);
}

function formatDurationLabel(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}分${rem.toString().padStart(2, '0')}秒` : `${rem}秒`;
}

export async function shareOrDownloadReceiptCard(receipt: ClubAssignmentReceipt): Promise<'shared' | 'downloaded'> {
  const QRCode = (await import('qrcode')).default;
  const W = 820;
  const H = 1120;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器不支持成绩单生成');

  ctx.fillStyle = '#EFE8D5';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(45, 40, 33, 0.16)';
  ctx.lineWidth = 2;
  roundRectPath(ctx, 22, 22, W - 44, H - 44, 24);
  ctx.stroke();

  // 朱砂印章 + 标题
  ctx.fillStyle = '#9E2623';
  roundRectPath(ctx, 50, 48, 54, 54, 12);
  ctx.fill();
  ctx.fillStyle = '#FAF6EE';
  ctx.font = 'bold 30px "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('功', 77, 76);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#2D2821';
  ctx.font = 'bold 29px "Noto Serif SC", serif';
  ctx.fillText('象棋X · 棋社作业打卡回执', 120, 74);

  const dateText = new Date(receipt.completedAt).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  ctx.fillStyle = '#6C6254';
  ctx.font = '500 18px "PingFang SC", sans-serif';
  ctx.fillText(`${receipt.packTitle}  ·  ${receipt.coachName}`, 120, 104, W - 160);

  // 三项核心指标
  ctx.fillStyle = '#F6F1E4';
  roundRectPath(ctx, 50, 132, W - 100, 122, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(158, 104, 27, 0.34)';
  ctx.stroke();

  const colW = (W - 100) / 3;
  const passPct = receipt.totalCount > 0 ? Math.round((receipt.passedCount / receipt.totalCount) * 100) : 0;
  const summaryMetrics = [
    { label: '学员姓名', val: receipt.studentName || '棋社学员', sub: dateText.slice(0, 10), accent: false },
    { label: '破关成绩', val: `${receipt.passedCount} / ${receipt.totalCount}`, sub: `通过率 ${passPct}%`, accent: true },
    { label: '练习用时', val: formatDurationLabel(receipt.totalTimeSec), sub: '独立离线完成', accent: false },
  ];
  summaryMetrics.forEach((m, i) => {
    const cx = 50 + colW * i + colW / 2;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#756A5A';
    ctx.font = '500 16px "PingFang SC", sans-serif';
    ctx.fillText(m.label, cx, 166);
    ctx.fillStyle = m.accent ? '#9E2623' : '#2D2821';
    ctx.font = 'bold 28px "JetBrains Mono", "Noto Serif SC", monospace';
    ctx.fillText(m.val, cx, 206, colW - 24);
    ctx.fillStyle = '#8E5D16';
    ctx.font = '500 14px "PingFang SC", sans-serif';
    ctx.fillText(m.sub, cx, 234);
  });

  // 逐题详情卡
  const listY = 278;
  const listH = 540;
  ctx.fillStyle = '#F6F1E4';
  roundRectPath(ctx, 50, listY, W - 100, listH, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(45, 40, 33, 0.12)';
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#2D2821';
  ctx.font = 'bold 21px "Noto Serif SC", serif';
  ctx.fillText('逐题答题明细', 78, listY + 42);

  const visibleItems = receipt.results.slice(0, 8);
  const rowStartY = listY + 72;
  const rowH = 56;
  visibleItems.forEach((item, idx) => {
    const ry = rowStartY + idx * rowH;
    ctx.fillStyle = idx % 2 === 0 ? 'rgba(45, 40, 33, 0.035)' : 'transparent';
    roundRectPath(ctx, 74, ry, W - 148, 48, 10);
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#2D2821';
    ctx.font = '600 18px "Noto Serif SC", "PingFang SC", sans-serif';
    ctx.fillText(`${idx + 1}. ${item.title}`, 92, ry + 30, 360);

    ctx.textAlign = 'right';
    ctx.fillStyle = item.passed ? '#2A7053' : '#9E2623';
    ctx.font = 'bold 17px "PingFang SC", sans-serif';
    const statusTxt = item.passed
      ? item.attempts <= 1
        ? '一次过关'
        : `${item.attempts} 次过关`
      : '未完成';
    ctx.fillText(
      `${statusTxt}  ·  ${item.timeSec}s${item.wrongMoveNotation ? `  ·  曾误走 ${item.wrongMoveNotation}` : ''}`,
      W - 92,
      ry + 30,
      290
    );
  });

  if (receipt.results.length > visibleItems.length) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#756A5A';
    ctx.font = '500 15px "PingFang SC", sans-serif';
    ctx.fillText(`其余 ${receipt.results.length - visibleItems.length} 题已完整记录于回执口令`, W / 2, listY + listH - 18);
  }

  // 底部回执二维码区
  const qrPayload =
    receipt.receiptToken ||
    `XQR1_SUMMARY:${receipt.packId}|${receipt.studentName}|${receipt.passedCount}/${receipt.totalCount}|${receipt.totalTimeSec}s`;
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, qrPayload.slice(0, 600), {
    width: 176,
    margin: 1,
    color: { dark: '#2D2821', light: '#FAF6EE' },
  });

  const footY = 842;
  ctx.fillStyle = '#F6F1E4';
  roundRectPath(ctx, 50, footY, W - 100, 224, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(45, 40, 33, 0.12)';
  ctx.stroke();

  ctx.drawImage(qrCanvas, 78, footY + 24, 176, 176);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#2D2821';
  ctx.font = 'bold 24px "Noto Serif SC", serif';
  ctx.fillText('学员作业回执凭证', 284, footY + 76);

  ctx.fillStyle = '#584F42';
  ctx.font = '500 18px "PingFang SC", sans-serif';
  ctx.fillText('请将本图或 XQR1_ 回执口令发送至教练/棋社存档', 284, footY + 118, W - 340);

  ctx.fillStyle = '#756A5A';
  ctx.font = '500 15px "JetBrains Mono", monospace';
  ctx.fillText(`完成时间：${dateText}`, 284, footY + 158);
  ctx.fillText('象棋X · 移动端离线棋社训练打卡', 284, footY + 188);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('成绩单图片生成失败'))), 'image/png');
  });
  return triggerShareOrDownloadBlob(
    blob,
    `xiangqix-receipt-${receipt.packId}-${new Date().toISOString().slice(0, 10)}.png`,
    `${receipt.studentName} · ${receipt.packTitle}`
  );
}

export interface ThreeStepKillFrame {
  boardBefore: BoardMatrix;
  boardAfter: BoardMatrix;
  fromRow: number;
  fromCol: number;
  toRow: number;
  toCol: number;
  notation: string;
  camp: 'red' | 'black';
  stepTitle: string;
}

export interface ThreeStepKillPosterPayload {
  title: string;
  subtitle: string;
  frames: ThreeStepKillFrame[];
  boardMaterial: BoardMaterial;
  flipped?: boolean;
  rankName?: string;
  sealChar?: string;
  qrUrl: string;
}

function drawMiniXiangqiBoardWithArrow(
  ctx: CanvasRenderingContext2D,
  frame: ThreeStepKillFrame,
  x: number,
  y: number,
  w: number,
  h: number,
  boardMaterial: BoardMaterial,
  flipped: boolean
) {
  const palette = BOARD_PALETTES[boardMaterial] || BOARD_PALETTES.xuanpaper;
  ctx.fillStyle = '#3B261B';
  roundRectPath(ctx, x, y, w, h, 14);
  ctx.fill();

  const pad = 12;
  const innerX = x + pad;
  const innerY = y + pad;
  const innerW = w - pad * 2;
  const innerH = h - pad * 2;

  ctx.fillStyle = palette.paper1;
  roundRectPath(ctx, innerX, innerY, innerW, innerH, 8);
  ctx.fill();

  const cellW = innerW / 9;
  const cellH = innerH / 10;
  const ox = innerX + cellW / 2;
  const oy = innerY + cellH / 2;

  ctx.strokeStyle = palette.line;
  ctx.lineWidth = 1.25;
  for (let r = 0; r < 10; r++) {
    ctx.beginPath();
    ctx.moveTo(ox, oy + r * cellH);
    ctx.lineTo(ox + 8 * cellW, oy + r * cellH);
    ctx.stroke();
  }
  for (let c = 0; c < 9; c++) {
    const cx = ox + c * cellW;
    if (c === 0 || c === 8) {
      ctx.beginPath();
      ctx.moveTo(cx, oy);
      ctx.lineTo(cx, oy + 9 * cellH);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(cx, oy);
      ctx.lineTo(cx, oy + 4 * cellH);
      ctx.moveTo(cx, oy + 5 * cellH);
      ctx.lineTo(cx, oy + 9 * cellH);
      ctx.stroke();
    }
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

  // 绘制棋子（落子后快照）
  const pieceR = Math.min(cellW, cellH) * 0.42;
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 9; c++) {
      const p = frame.boardAfter[r][c];
      if (!p) continue;
      const drawCol = flipped ? 8 - c : c;
      const drawRow = flipped ? 9 - r : r;
      const px = ox + drawCol * cellW;
      const py = oy + drawRow * cellH;

      ctx.beginPath();
      ctx.arc(px, py, pieceR, 0, Math.PI * 2);
      ctx.fillStyle = p.camp === 'red' ? '#EFE0C3' : '#2C2622';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(px, py, pieceR * 0.84, 0, Math.PI * 2);
      ctx.strokeStyle = p.camp === 'red' ? '#9E2623' : '#CFA952';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      ctx.fillStyle = p.camp === 'red' ? '#9E2623' : '#D4AE54';
      ctx.font = `bold ${Math.round(pieceR * 1.05)}px "Noto Serif SC", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(PIECE_LABELS[p.camp][p.type], px, py + 1);
    }
  }

  // 绘制行棋箭头（从 from 到 to）
  const fCol = flipped ? 8 - frame.fromCol : frame.fromCol;
  const fRow = flipped ? 9 - frame.fromRow : frame.fromRow;
  const tCol = flipped ? 8 - frame.toCol : frame.toCol;
  const tRow = flipped ? 9 - frame.toRow : frame.toRow;
  const sx = ox + fCol * cellW;
  const sy = oy + fRow * cellH;
  const ex = ox + tCol * cellW;
  const ey = oy + tRow * cellH;

  const angle = Math.atan2(ey - sy, ex - sx);
  const headLen = 11;
  ctx.save();
  ctx.strokeStyle = frame.camp === 'red' ? '#A62E28' : '#226E50';
  ctx.fillStyle = frame.camp === 'red' ? '#A62E28' : '#226E50';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex - Math.cos(angle) * 6, ey - Math.sin(angle) * 6);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(ex, ey);
  ctx.lineTo(ex - headLen * Math.cos(angle - Math.PI / 6), ey - headLen * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(ex - headLen * Math.cos(angle + Math.PI / 6), ey - headLen * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export async function shareOrDownloadThreeStepKillPoster(
  payload: ThreeStepKillPosterPayload
): Promise<'shared' | 'downloaded'> {
  const QRCode = (await import('qrcode')).default;
  const frames = payload.frames.slice(-3);
  const W = 900;
  const H = 1660;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器不支持 Canvas 2D 海报合成');

  // 1. 宣纸底纹
  ctx.fillStyle = '#EFE8D5';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(45, 40, 33, 0.16)';
  ctx.lineWidth = 2;
  roundRectPath(ctx, 24, 24, W - 48, H - 48, 24);
  ctx.stroke();

  // 2. 顶部印章 + 标题
  ctx.fillStyle = '#9E2623';
  roundRectPath(ctx, 54, 52, 58, 58, 12);
  ctx.fill();
  ctx.fillStyle = '#FAF6EE';
  ctx.font = 'bold 32px "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(payload.sealChar || '殺', 83, 82);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#2D2821';
  ctx.font = 'bold 32px "Noto Serif SC", serif';
  ctx.fillText(payload.title || '象棋X · 三步连环绝杀图谱', 128, 78, W - 180);

  ctx.fillStyle = '#6C6254';
  ctx.font = '500 20px "Plus Jakarta Sans", "PingFang SC", sans-serif';
  ctx.fillText(payload.subtitle, 128, 108, W - 180);

  // 3. 三步连环分解图卡
  const startY = 142;
  const cardH = 382;
  const gapY = 20;

  frames.forEach((f, idx) => {
    const cy = startY + idx * (cardH + gapY);
    ctx.fillStyle = '#F8F4EA';
    roundRectPath(ctx, 52, cy, W - 104, cardH, 18);
    ctx.fill();
    ctx.strokeStyle = idx === frames.length - 1 ? 'rgba(166, 46, 40, 0.38)' : 'rgba(45, 40, 33, 0.12)';
    ctx.lineWidth = idx === frames.length - 1 ? 2 : 1.5;
    ctx.stroke();

    // 左侧微缩棋盘 (312 x 344)
    drawMiniXiangqiBoardWithArrow(
      ctx,
      f,
      72,
      cy + 19,
      312,
      344,
      payload.boardMaterial,
      Boolean(payload.flipped)
    );

    // 右侧分步讲解与着法大字
    const rx = 414;
    ctx.textAlign = 'left';
    ctx.fillStyle = idx === frames.length - 1 ? '#9E2623' : '#9A6316';
    ctx.font = 'bold 20px "JetBrains Mono", "PingFang SC", sans-serif';
    ctx.fillText(`0${idx + 1} · ${f.stepTitle}`, rx, cy + 72);

    ctx.fillStyle = '#2D2821';
    ctx.font = 'bold 46px "Noto Serif SC", serif';
    ctx.fillText(f.notation, rx, cy + 142);

    ctx.fillStyle = '#584F42';
    ctx.font = '500 20px "PingFang SC", sans-serif';
    const desc =
      idx === frames.length - 1
        ? '一锤定音锁死将门，完成绝杀擒王！'
        : idx === 0
        ? '洞察防守薄弱环节，抢占关键攻击肋道。'
        : '连环催杀步步紧逼，迫使对方防线瓦解。';
    ctx.fillText(desc, rx, cy + 198, W - rx - 76);

    ctx.fillStyle = '#746959';
    ctx.font = '500 17px "JetBrains Mono", monospace';
    ctx.fillText(
      `${f.camp === 'red' ? '红方行棋' : '黑方行棋'} · 箭头标示落子轨迹`,
      rx,
      cy + 252
    );

    if (idx === frames.length - 1) {
      // 朱砂绝杀小印
      ctx.save();
      ctx.strokeStyle = '#9E2623';
      ctx.lineWidth = 2.5;
      roundRectPath(ctx, rx, cy + 280, 128, 44, 8);
      ctx.stroke();
      ctx.fillStyle = '#9E2623';
      ctx.font = 'bold 22px "Noto Serif SC", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('绝杀破局', rx + 64, cy + 303);
      ctx.restore();
    }
  });

  // 4. 底部扫码挑战卡
  const footY = 1360;
  ctx.fillStyle = '#F6F1E4';
  roundRectPath(ctx, 52, footY, W - 104, 240, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(45, 40, 33, 0.12)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, payload.qrUrl, {
    width: 184,
    margin: 1,
    color: { dark: '#2D2821', light: '#FAF6EE' },
  });
  ctx.drawImage(qrCanvas, 78, footY + 28, 184, 184);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#2D2821';
  ctx.font = 'bold 26px "Noto Serif SC", serif';
  ctx.fillText('扫码复刻此杀局 · 亲自拆招挑战', 292, footY + 82);

  ctx.fillStyle = '#584F42';
  ctx.font = '500 19px "PingFang SC", sans-serif';
  ctx.fillText(
    `棋手雅印：${payload.rankName || '象棋X 棋友'}  ·  长按识别二维码即刻入局`,
    292,
    footY + 126,
    W - 350
  );

  ctx.fillStyle = '#9A6316';
  ctx.font = '600 17px "Noto Serif SC", serif';
  ctx.fillText('象棋X · 东方器物美学与个人智能提分工作台', 292, footY + 174);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('三步杀招海报生成失败'))), 'image/png');
  });
  return triggerShareOrDownloadBlob(
    blob,
    `xiangqix-3step-kill-${new Date().toISOString().slice(0, 10)}.png`,
    payload.title
  );
}




