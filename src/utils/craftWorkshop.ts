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
  { id: 'xuanpaper', label: '温润宣纸', swatch: '#DEC79E', requiredPoints: 0, desc: '熟宣肌理 · 默认解锁' },
  { id: 'nanmu', label: '金丝楠木', swatch: '#D09B59', requiredPoints: 100, desc: '水波木纹 · 荣誉 100 分' },
  { id: 'qinghua', label: '青花素笺', swatch: '#D2DFDC', requiredPoints: 150, desc: '青白瓷韵 · 荣誉 150 分' },
] as const;

export const CRAFT_PIECE_OPTIONS: readonly CraftPieceOption[] = [
  { id: 'boxwood-ebony', label: '黄杨木雕', requiredPoints: 0, desc: '温润双木 · 默认解锁' },
  { id: 'ebony-gilt', label: '紫檀阴刻', requiredPoints: 120, desc: '乌木泥金 · 荣誉 120 分' },
  { id: 'jade-white', label: '羊脂白玉', requiredPoints: 180, desc: '凝脂玉胎 · 荣誉 180 分' },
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
