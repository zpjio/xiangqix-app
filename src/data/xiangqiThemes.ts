import {
  BoardMaterial,
  Camp,
  PieceCraftStyle,
  PieceType,
  XiangqiFontScheme,
  XiangqiThemeId,
} from '../types/xiangqi';

export interface XiangqiThemeConfig {
  id: XiangqiThemeId;
  name: string;
  boardLabel: string;
  pieceLabel: string;
  description: string;
  legacyBoardMaterial: BoardMaterial;
  legacyPieceCraft: PieceCraftStyle;
  board: {
    surfaceStart: string;
    surfaceMid: string;
    surfaceEnd: string;
    inkLine: string;
    riverText: string;
    sealRed: string;
    coordText: string;
    frameClass: string;
    cornerClass: string;
    lastMoveFromStroke: string;
    lastMoveToStroke: string;
    lastMoveTrailStroke: string;
  };
  piece: {
    redSurfaceClass: string;
    blackSurfaceClass: string;
    redCharClass: string;
    blackCharClass: string;
    redRingColor: string;
    blackRingColor: string;
    redRimHighlight: string;
    blackRimHighlight: string;
  };
  preview: {
    boardSwatch: string;
    frameSwatch: string;
    redPieceSwatch: string;
    blackPieceSwatch: string;
  };
}

export const DEFAULT_XIANGQI_THEME_ID: XiangqiThemeId = 'xuan-rosewood';
export const DEFAULT_FONT_SCHEME: XiangqiFontScheme = 'kaiti-serif';

/**
 * 三套固定搭配的东方雅集套系（与 xiangqix-craft 仓库严格对齐）
 */
export const XIANGQI_THEMES: Record<XiangqiThemeId, XiangqiThemeConfig> = {
  'xuan-rosewood': {
    id: 'xuan-rosewood',
    name: '熟宣紫檀',
    boardLabel: '陈年熟宣 · 小叶紫檀框',
    pieceLabel: '黄杨朱砂 · 乌木泥金',
    description: '陈年熟宣护眼盘面配小叶紫檀重框，搭黄杨朱砂与乌木填金棋子，温润耐看。',
    legacyBoardMaterial: 'xuanpaper',
    legacyPieceCraft: 'boxwood-ebony',
    board: {
      surfaceStart: '#E6D2B0',
      surfaceMid: '#DBC299',
      surfaceEnd: '#C8AA7A',
      inkLine: '#2B221C',
      riverText: '#3A2B21',
      sealRed: '#9E2A2B',
      coordText: '#2B221C',
      frameClass: 'xq-frame-rosewood border-[#543828]',
      cornerClass: 'border-[#D4AF37]/50',
      lastMoveFromStroke: '#9E2A2B',
      lastMoveToStroke: '#B82929',
      lastMoveTrailStroke: '#9E2A2B',
    },
    piece: {
      redSurfaceClass: 'xq-piece-boxwood-red',
      blackSurfaceClass: 'xq-piece-ebony-black',
      redCharClass: 'xq-char-red',
      blackCharClass: 'xq-char-gold',
      redRingColor: '#9E2A2B',
      blackRingColor: '#D4AF37',
      redRimHighlight: 'rgba(255,250,240,0.52)',
      blackRimHighlight: 'rgba(255,255,255,0.16)',
    },
    preview: {
      boardSwatch: '#DBC299',
      frameSwatch: '#2C1E18',
      redPieceSwatch: '#DFC196',
      blackPieceSwatch: '#1F1B18',
    },
  },
  'imperial-lacquer': {
    id: 'imperial-lacquer',
    name: '宫廷大漆',
    boardLabel: '黑漆推光 · 赤金描线',
    pieceLabel: '双乌木胎 · 银朱泥金',
    description: '暗夜黑漆推光盘面配赤金格线，搭红黑双乌木阴刻填金棋子，沉稳高贵。',
    legacyBoardMaterial: 'nanmu',
    legacyPieceCraft: 'ebony-gilt',
    board: {
      surfaceStart: '#251715',
      surfaceMid: '#1A100E',
      surfaceEnd: '#110908',
      inkLine: '#C8A252',
      riverText: '#D4AF37',
      sealRed: '#B83227',
      coordText: '#D4AF37',
      frameClass: 'xq-frame-lacquer border-[#6E5225]',
      cornerClass: 'border-[#D4AF37]/65',
      lastMoveFromStroke: '#D4AF37',
      lastMoveToStroke: '#F2CA52',
      lastMoveTrailStroke: '#E5B84B',
    },
    piece: {
      redSurfaceClass: 'xq-piece-ebony-red',
      blackSurfaceClass: 'xq-piece-ebony-black',
      redCharClass: 'xq-char-crimson',
      blackCharClass: 'xq-char-gold',
      redRingColor: '#E05342',
      blackRingColor: '#D4AF37',
      redRimHighlight: 'rgba(255,200,180,0.2)',
      blackRimHighlight: 'rgba(255,255,255,0.16)',
    },
    preview: {
      boardSwatch: '#1A100E',
      frameSwatch: '#6E5225',
      redPieceSwatch: '#441815',
      blackPieceSwatch: '#181412',
    },
  },
  'song-celadon': {
    id: 'song-celadon',
    name: '宋韵汝窑',
    boardLabel: '天青冰裂 · 雅致松烟',
    pieceLabel: '羊脂白玉 · 朱墨入骨',
    description: '天青汝窑青瓷盘面配松烟墨线，搭温润羊脂白玉籽料棋子，清雅朗润。',
    legacyBoardMaterial: 'qinghua',
    legacyPieceCraft: 'jade-white',
    board: {
      surfaceStart: '#DCE3DC',
      surfaceMid: '#CBD5CC',
      surfaceEnd: '#B5C3B7',
      inkLine: '#243028',
      riverText: '#2C3B31',
      sealRed: '#9E2A2B',
      coordText: '#243028',
      frameClass: 'xq-frame-celadon border-[#425247]',
      cornerClass: 'border-[#A7B8AC]/55',
      lastMoveFromStroke: '#9E2A2B',
      lastMoveToStroke: '#B52B2B',
      lastMoveTrailStroke: '#9E2A2B',
    },
    piece: {
      redSurfaceClass: 'xq-piece-jade-red',
      blackSurfaceClass: 'xq-piece-jade-black',
      redCharClass: 'xq-char-red',
      blackCharClass: 'xq-char-ink',
      redRingColor: '#A62626',
      blackRingColor: '#292524',
      redRimHighlight: 'rgba(255,255,255,0.72)',
      blackRimHighlight: 'rgba(255,255,255,0.72)',
    },
    preview: {
      boardSwatch: '#CBD5CC',
      frameSwatch: '#27332B',
      redPieceSwatch: '#F2ECE1',
      blackPieceSwatch: '#DDD4C5',
    },
  },
};

export const XIANGQI_THEME_LIST: XiangqiThemeConfig[] = [
  XIANGQI_THEMES['xuan-rosewood'],
  XIANGQI_THEMES['imperial-lacquer'],
  XIANGQI_THEMES['song-celadon'],
];

export const FONT_SCHEMES: { id: XiangqiFontScheme; name: string; desc: string }[] = [
  { id: 'kaiti-serif', name: '颜楷宋骨', desc: '端庄雄浑 · 极佳易读' },
  { id: 'calligraphy-brush', name: '行楷飞白', desc: '毛笔顿挫 · 气韵生动' },
  { id: 'seal-script', name: '古印草意', desc: '金石写意 · 狂草风骨' },
];

export const CRAFT_PIECE_LABELS: Record<
  Camp,
  Record<PieceType, { traditional: string; simplified: string }>
> = {
  red: {
    general: { traditional: '帥', simplified: '帅' },
    advisor: { traditional: '仕', simplified: '仕' },
    elephant: { traditional: '相', simplified: '相' },
    horse: { traditional: '傌', simplified: '马' },
    rook: { traditional: '俥', simplified: '车' },
    cannon: { traditional: '炮', simplified: '炮' },
    pawn: { traditional: '兵', simplified: '兵' },
  },
  black: {
    general: { traditional: '將', simplified: '将' },
    advisor: { traditional: '士', simplified: '士' },
    elephant: { traditional: '象', simplified: '象' },
    horse: { traditional: '馬', simplified: '马' },
    rook: { traditional: '車', simplified: '车' },
    cannon: { traditional: '砲', simplified: '炮' },
    pawn: { traditional: '卒', simplified: '卒' },
  },
};

export function getXiangqiTheme(themeId?: XiangqiThemeId | null): XiangqiThemeConfig {
  if (themeId && XIANGQI_THEMES[themeId]) {
    return XIANGQI_THEMES[themeId];
  }
  return XIANGQI_THEMES[DEFAULT_XIANGQI_THEME_ID];
}

export function resolveXiangqiThemeId(
  themeId?: XiangqiThemeId | string | null,
  boardMaterial?: BoardMaterial | string | null,
  pieceCraft?: PieceCraftStyle | string | null
): XiangqiThemeId {
  if (themeId === 'xuan-rosewood' || themeId === 'imperial-lacquer' || themeId === 'song-celadon') {
    return themeId;
  }
  if (boardMaterial === 'nanmu' || pieceCraft === 'ebony-gilt') {
    return 'imperial-lacquer';
  }
  if (boardMaterial === 'qinghua' || pieceCraft === 'jade-white') {
    return 'song-celadon';
  }
  return DEFAULT_XIANGQI_THEME_ID;
}

export function resolveFontScheme(fontScheme?: XiangqiFontScheme | string | null): XiangqiFontScheme {
  if (
    fontScheme === 'kaiti-serif' ||
    fontScheme === 'calligraphy-brush' ||
    fontScheme === 'seal-script'
  ) {
    return fontScheme;
  }
  return DEFAULT_FONT_SCHEME;
}

export function themeIdToLegacyCraft(themeId: XiangqiThemeId): {
  boardMaterial: BoardMaterial;
  pieceCraft: PieceCraftStyle;
} {
  const theme = getXiangqiTheme(themeId);
  return {
    boardMaterial: theme.legacyBoardMaterial,
    pieceCraft: theme.legacyPieceCraft,
  };
}
