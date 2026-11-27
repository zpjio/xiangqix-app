import { BoardMaterial, PieceCraftStyle, PointsWalletState, UserPreferences } from '../types/xiangqi';
import { normalizePointsWallet } from './pointsLedger';

export interface CraftBoardOption {
  id: BoardMaterial;
  label: string;
  swatch: string;
  requiredPoints: number;
  desc: string;
}

export interface CraftPieceOption {
  id: PieceCraftStyle;
  label: string;
  requiredPoints: number;
  desc: string;
}

export const CRAFT_BOARD_OPTIONS: readonly CraftBoardOption[] = [
  { id: 'xuanpaper', label: '熟宣紫檀', swatch: '#DBC299', requiredPoints: 0, desc: '陈年熟宣 · 小叶紫檀框' },
  { id: 'nanmu', label: '宫廷大漆', swatch: '#1A100E', requiredPoints: 0, desc: '黑漆推光 · 赤金描线' },
  { id: 'qinghua', label: '宋韵汝窑', swatch: '#CBD5CC', requiredPoints: 0, desc: '天青冰裂 · 雅致松烟' },
] as const;

export const CRAFT_PIECE_OPTIONS: readonly CraftPieceOption[] = [
  { id: 'boxwood-ebony', label: '黄杨朱砂 · 乌木泥金', requiredPoints: 0, desc: '熟宣紫檀套系' },
  { id: 'ebony-gilt', label: '双乌木胎 · 银朱泥金', requiredPoints: 0, desc: '宫廷大漆套系' },
  { id: 'jade-white', label: '羊脂白玉 · 朱墨入骨', requiredPoints: 0, desc: '宋韵汝窑套系' },
] as const;

function getEffectiveHonorPoints(wallet?: PointsWalletState | null): number {
  if (!wallet) return 0;
  if (typeof wallet.totalEarned === 'number' && typeof wallet.balance === 'number') {
    return Math.max(wallet.totalEarned, wallet.balance);
  }
  const normalized = normalizePointsWallet(wallet);
  return Math.max(normalized.totalEarned, normalized.balance);
}

export function isBoardMaterialUnlocked(
  material: BoardMaterial,
  wallet?: PointsWalletState | null
): boolean {
  const opt = CRAFT_BOARD_OPTIONS.find((item) => item.id === material);
  if (!opt || opt.requiredPoints <= 0) return true;
  return getEffectiveHonorPoints(wallet) >= opt.requiredPoints;
}

export function isPieceCraftUnlocked(
  craft: PieceCraftStyle,
  wallet?: PointsWalletState | null
): boolean {
  const opt = CRAFT_PIECE_OPTIONS.find((item) => item.id === craft);
  if (!opt || opt.requiredPoints <= 0) return true;
  return getEffectiveHonorPoints(wallet) >= opt.requiredPoints;
}

export function sanitizeUnlockedPreferences(
  prefs: UserPreferences,
  wallet?: PointsWalletState | null
): UserPreferences {
  const nextBoard: BoardMaterial = isBoardMaterialUnlocked(prefs.boardMaterial, wallet)
    ? prefs.boardMaterial
    : 'xuanpaper';
  const nextPiece: PieceCraftStyle = isPieceCraftUnlocked(prefs.pieceCraft, wallet)
    ? prefs.pieceCraft
    : 'boxwood-ebony';
  if (nextBoard === prefs.boardMaterial && nextPiece === prefs.pieceCraft) {
    return prefs;
  }
  return {
    ...prefs,
    boardMaterial: nextBoard,
    pieceCraft: nextPiece,
  };
}
