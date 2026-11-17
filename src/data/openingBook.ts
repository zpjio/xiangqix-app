export interface OpeningBookEntry {
  name: string;
  category: string;
  iccsPrefix: string[];
}

// 经典中国象棋开局识别词典（按着法前缀长度倒序优先匹配，支持左右对称基本盘识别）
export const OPENING_BOOK_PATTERNS: OpeningBookEntry[] = [
  // 中炮对屏风马深度体系
  {
    name: '中炮过河车对屏风马平炮兑车',
    category: '中炮体系',
    iccsPrefix: ['h2e2', 'h9g7', 'h0g2', 'i9h9', 'i0h0', 'c6c5', 'h0h6', 'b9c7', 'c3c4', 'h7i7'],
  },
  {
    name: '中炮过河车对屏风马左马盘河',
    category: '中炮体系',
    iccsPrefix: ['h2e2', 'h9g7', 'h0g2', 'i9h9', 'i0h0', 'c6c5', 'h0h6', 'b9c7', 'c3c4', 'c7d5'],
  },
  {
    name: '中炮七兵过河车对屏风马',
    category: '中炮体系',
    iccsPrefix: ['h2e2', 'h9g7', 'h0g2', 'i9h9', 'i0h0', 'c6c5', 'h0h6', 'b9c7'],
  },
  {
    name: '中炮进七兵对屏风马',
    category: '中炮体系',
    iccsPrefix: ['h2e2', 'h9g7', 'h0g2', 'c6c5', 'c3c4', 'b9c7'],
  },
  {
    name: '五七炮对屏风马进7卒',
    category: '中炮体系',
    iccsPrefix: ['h2e2', 'h9g7', 'h0g2', 'c6c5', 'i0h0', 'b9c7', 'b2c2'],
  },
  {
    name: '五六炮对屏风马',
    category: '中炮体系',
    iccsPrefix: ['h2e2', 'h9g7', 'h0g2', 'c6c5', 'i0h0', 'b9c7', 'b2d2'],
  },
  {
    name: '中炮横车对屏风马',
    category: '中炮体系',
    iccsPrefix: ['h2e2', 'h9g7', 'h0g2', 'i9h9', 'i0i1', 'b9c7'],
  },
  {
    name: '中炮对屏风马',
    category: '中炮体系',
    iccsPrefix: ['h2e2', 'h9g7', 'h0g2', 'b9c7'],
  },
  {
    name: '中炮对屏风马（黑8路马起）',
    category: '中炮体系',
    iccsPrefix: ['h2e2', 'h9g7', 'h0g2', 'c6c5'],
  },

  // 中炮对反宫马 / 单提马
  {
    name: '反宫马对中炮进七兵',
    category: '中炮体系',
    iccsPrefix: ['h2e2', 'b9c7', 'h0g2', 'h7f7', 'i0h0', 'h9i7', 'c3c4'],
  },
  {
    name: '中炮对反宫马',
    category: '中炮体系',
    iccsPrefix: ['h2e2', 'b9c7', 'h0g2', 'h7f7', 'i0h0', 'h9i7'],
  },
  {
    name: '中炮对反宫马（左路起手）',
    category: '中炮体系',
    iccsPrefix: ['b2e2', 'h9g7', 'b0c2', 'b7d7', 'a0b0', 'b9a7'],
  },
  {
    name: '中炮对单提马',
    category: '中炮体系',
    iccsPrefix: ['h2e2', 'b9c7', 'h0g2', 'h9i7'],
  },
  {
    name: '中炮对单提马（右炮边马）',
    category: '中炮体系',
    iccsPrefix: ['h2e2', 'h9g7', 'h0g2', 'b9a7'],
  },

  // 顺手炮 / 列手炮
  {
    name: '顺手炮直车对横车',
    category: '顺逆列炮',
    iccsPrefix: ['h2e2', 'h7e7', 'h0g2', 'b9c7', 'i0h0', 'a9a8'],
  },
  {
    name: '顺手炮横车对直车',
    category: '顺逆列炮',
    iccsPrefix: ['h2e2', 'h7e7', 'h0g2', 'b9c7', 'i0i1', 'a9b9'],
  },
  {
    name: '顺手炮缓开车',
    category: '顺逆列炮',
    iccsPrefix: ['h2e2', 'h7e7', 'h0g2', 'b9c7', 'b0c2'],
  },
  {
    name: '顺手炮对攻局',
    category: '顺逆列炮',
    iccsPrefix: ['h2e2', 'h7e7'],
  },
  {
    name: '顺手炮（左中炮对攻）',
    category: '顺逆列炮',
    iccsPrefix: ['b2e2', 'b7e7'],
  },
  {
    name: '大列手炮对攻',
    category: '顺逆列炮',
    iccsPrefix: ['h2e2', 'b7e7', 'h0g2', 'h9g7', 'i0h0', 'i9h9'],
  },
  {
    name: '列手炮对垒',
    category: '顺逆列炮',
    iccsPrefix: ['h2e2', 'b7e7'],
  },
  {
    name: '列手炮（左炮架中）',
    category: '顺逆列炮',
    iccsPrefix: ['b2e2', 'h7e7'],
  },

  // 仙人指路 / 飞相局 / 过宫炮 / 起马局
  {
    name: '仙人指路对卒底炮',
    category: '柔缓布局',
    iccsPrefix: ['c3c4', 'h7g7'],
  },
  {
    name: '仙人指路对卒底炮（右翼对称）',
    category: '柔缓布局',
    iccsPrefix: ['g3g4', 'b7c7'],
  },
  {
    name: '仙人指路对飞象',
    category: '柔缓布局',
    iccsPrefix: ['c3c4', 'g9e7'],
  },
  {
    name: '兵局（挺兵互进）',
    category: '柔缓布局',
    iccsPrefix: ['c3c4', 'c6c5'],
  },
  {
    name: '仙人指路开局',
    category: '柔缓布局',
    iccsPrefix: ['c3c4'],
  },
  {
    name: '仙人指路（三路兵）',
    category: '柔缓布局',
    iccsPrefix: ['g3g4'],
  },
  {
    name: '飞相局对左中炮',
    category: '柔缓布局',
    iccsPrefix: ['g0e2', 'h7e7'],
  },
  {
    name: '飞相局对右中炮',
    category: '柔缓布局',
    iccsPrefix: ['c0e2', 'b7e7'],
  },
  {
    name: '飞相局对过宫炮',
    category: '柔缓布局',
    iccsPrefix: ['g0e2', 'b7f7'],
  },
  {
    name: '飞相局',
    category: '柔缓布局',
    iccsPrefix: ['g0e2'],
  },
  {
    name: '飞相局（左相起手）',
    category: '柔缓布局',
    iccsPrefix: ['c0e2'],
  },
  {
    name: '过宫炮对中炮',
    category: '柔缓布局',
    iccsPrefix: ['h2d2', 'h7e7'],
  },
  {
    name: '过宫炮（左炮过宫）',
    category: '柔缓布局',
    iccsPrefix: ['b2f2'],
  },
  {
    name: '过宫炮',
    category: '柔缓布局',
    iccsPrefix: ['h2d2'],
  },
  {
    name: '起马局',
    category: '柔缓布局',
    iccsPrefix: ['h0g2'],
  },
  {
    name: '起马局（左正马）',
    category: '柔缓布局',
    iccsPrefix: ['b0c2'],
  },
  {
    name: '仕角炮开局',
    category: '柔缓布局',
    iccsPrefix: ['h2f2'],
  },
  {
    name: '金钩炮开局',
    category: '柔缓布局',
    iccsPrefix: ['h2c2'],
  },
  {
    name: '中炮开局（当头炮）',
    category: '中炮体系',
    iccsPrefix: ['h2e2'],
  },
  {
    name: '中炮开局（八路炮）',
    category: '中炮体系',
    iccsPrefix: ['b2e2'],
  },
];

// Sort deepest prefix first so specific variations take precedence over broad stems
const SORTED_PATTERNS = [...OPENING_BOOK_PATTERNS].sort(
  (a, b) => b.iccsPrefix.length - a.iccsPrefix.length
);

export function identifyOpeningName(movesIccs: string[]): { name: string; category: string } | null {
  if (movesIccs.length === 0) return null;
  for (const entry of SORTED_PATTERNS) {
    if (movesIccs.length < entry.iccsPrefix.length) continue;
    let matched = true;
    for (let i = 0; i < entry.iccsPrefix.length; i++) {
      if (movesIccs[i] !== entry.iccsPrefix[i]) {
        matched = false;
        break;
      }
    }
    if (matched) {
      return { name: entry.name, category: entry.category };
    }
  }
  return null;
}

export interface OpeningBookContinuation {
  nextIccs: string;
  variationName: string;
  category: string;
  depthPlies: number;
  popularityWeight: number;
}

/**
 * 实时定式查询（对标桌面版 OpeningBookPanel）：
 * 根据当前已走 ICCS 序列，检索定式辞典中所有匹配的下一手候选定式变例
 */
export function queryOpeningBookContinuations(movesIccs: string[]): {
  currentOpening: { name: string; category: string } | null;
  continuations: OpeningBookContinuation[];
} {
  const currentOpening = identifyOpeningName(movesIccs);
  const ply = movesIccs.length;
  const map = new Map<string, OpeningBookContinuation>();

  for (const entry of OPENING_BOOK_PATTERNS) {
    if (entry.iccsPrefix.length <= ply) continue;
    let prefixMatch = true;
    for (let i = 0; i < ply; i++) {
      if (entry.iccsPrefix[i] !== movesIccs[i]) {
        prefixMatch = false;
        break;
      }
    }
    if (!prefixMatch) continue;

    const nextIccs = entry.iccsPrefix[ply];
    const existing = map.get(nextIccs);
    if (!existing) {
      map.set(nextIccs, {
        nextIccs,
        variationName: entry.name,
        category: entry.category,
        depthPlies: entry.iccsPrefix.length,
        popularityWeight: 10 + entry.iccsPrefix.length * 3,
      });
    } else {
      existing.popularityWeight += 8 + entry.iccsPrefix.length * 2;
      if (entry.iccsPrefix.length > existing.depthPlies) {
        existing.variationName = entry.name;
        existing.depthPlies = entry.iccsPrefix.length;
      }
    }
  }

  const continuations = Array.from(map.values()).sort(
    (a, b) => b.popularityWeight - a.popularityWeight
  );

  return {
    currentOpening,
    continuations,
  };
}

