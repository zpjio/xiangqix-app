import { Camp, ParsedBranchPgnResult, ParsedStudyNode } from '../types/xiangqi';
import {
  applyMoveOnBoard,
  BoardMatrix,
  cloneBoard,
  coordsToIccs,
  formatChineseMove,
  parseChineseMove,
  parseFen,
  serializeFen,
  STANDARD_FEN,
} from './xiangqiRules';

export const SAMPLE_BRANCH_PGN = `[Event "中炮过河车对屏风马 · 含变着教学谱"]
[Red "示范讲评"]
[Black "经典应对"]
[Result "*"]

1. 炮二平五 {中炮占中，直指黑方中卒} 马8进7
2. 马二进三 车9平8
3. 车一平二 马2进3
4. 兵七进一 {挺七兵活马路，布局常见正着} (4. 兵三进一 {变着一：改挺三兵求稳} 卒3进1 5. 马八进七 象3进5) 卒7进1
5. 车二进六 {过河车压马，展开积极攻势} (5. 车二进四 {变着二：巡河车稳健控制河口} 马7进6 6. 炮八平七) 炮2退1
6. 车二平三 {压马逼炮，抢占先手} 象3进5`;

type Token =
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comment'; text: string }
  | { type: 'word'; text: string };

function tokenizePgnBody(body: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    if (ch === '{') {
      const end = body.indexOf('}', i + 1);
      if (end === -1) {
        tokens.push({ type: 'comment', text: body.slice(i + 1).trim() });
        break;
      }
      tokens.push({ type: 'comment', text: body.slice(i + 1, end).trim() });
      i = end + 1;
      continue;
    }
    if (ch === ';') {
      const nl = body.indexOf('\n', i + 1);
      if (nl === -1) break;
      i = nl + 1;
      continue;
    }
    let j = i;
    while (j < body.length && !/[\s(){};]/.test(body[j])) {
      j++;
    }
    const word = body.slice(i, j).trim();
    if (word) {
      tokens.push({ type: 'word', text: word });
    }
    i = j;
  }
  return tokens;
}

const PGN_PARSE_CACHE = new Map<string, ParsedBranchPgnResult>();
const MAX_PGN_CACHE_SIZE = 160;
const BRANCH_EXTRACT_CACHE = new WeakMap<ParsedBranchPgnResult, RepertoireBranchLine[]>();

export function parseBranchedPgn(input: string): ParsedBranchPgnResult {
  const text = input.trim();
  const emptyFail = (error: string): ParsedBranchPgnResult => ({
    baseFen: STANDARD_FEN,
    rootId: 'root',
    nodes: {},
    mainLineIds: [],
    totalBranches: 0,
    error,
  });

  if (!text) return emptyFail('请输入 FEN 串或含分支 PGN 棋谱文本');

  const cached = PGN_PARSE_CACHE.get(text);
  if (cached) {
    return cached;
  }

  const cacheAndReturn = (res: ParsedBranchPgnResult): ParsedBranchPgnResult => {
    if (!res.error) {
      if (PGN_PARSE_CACHE.size >= MAX_PGN_CACHE_SIZE) {
        const oldestKey = PGN_PARSE_CACHE.keys().next().value;
        if (oldestKey !== undefined) {
          PGN_PARSE_CACHE.delete(oldestKey);
        }
      }
      PGN_PARSE_CACHE.set(text, res);
    }
    return res;
  };

  // 如果输入为纯 FEN
  const firstLine = text.split(/\r?\n/)[0].trim();
  if (!text.includes('[') && firstLine.includes('/') && firstLine.split('/').length === 10) {
    const parsed = parseFen(firstLine);
    if (parsed.error) return emptyFail(parsed.error);
    const fen = serializeFen(parsed.board, parsed.turn, parsed.halfmove, parsed.fullmove);
    const rootNode: ParsedStudyNode = {
      id: 'root',
      parentId: null,
      childrenIds: [],
      ply: 0,
      camp: parsed.turn === 'red' ? 'black' : 'red',
      iccs: '',
      notation: '初始局面',
      fenAfter: fen,
    };
    return cacheAndReturn({
      baseFen: fen,
      rootId: 'root',
      nodes: { root: rootNode },
      mainLineIds: [],
      totalBranches: 0,
    });
  }

  // 解析 PGN 标签头
  const headers: Record<string, string> = {};
  const headerRegex = /^\s*\[([A-Za-z0-9_]+)\s+"([^"]*)"\]\s*$/gm;
  let match: RegExpExecArray | null;
  while ((match = headerRegex.exec(text)) !== null) {
    headers[match[1].toLowerCase()] = match[2];
  }

  let baseFen = STANDARD_FEN;
  if (headers.fen) {
    const parsedFen = parseFen(headers.fen);
    if (parsedFen.error) {
      return emptyFail(`PGN 内置 FEN 无效：${parsedFen.error}`);
    }
    baseFen = serializeFen(parsedFen.board, parsedFen.turn, parsedFen.halfmove, parsedFen.fullmove);
  }

  const body = text.replace(/^\s*\[[^\]]*\]\s*$/gm, ' ');
  const tokens = tokenizePgnBody(body);

  const initState = parseFen(baseFen);
  const rootNode: ParsedStudyNode = {
    id: 'root',
    parentId: null,
    childrenIds: [],
    ply: 0,
    camp: initState.turn === 'red' ? 'black' : 'red',
    iccs: '',
    notation: '开局',
    fenAfter: baseFen,
  };

  const nodes: Record<string, ParsedStudyNode> = { root: rootNode };
  let nodeSeq = 1;
  let branchCount = 0;

  interface FrameState {
    parentNodeId: string;
    lastMovedNodeId: string | null;
    prevParentNodeId: string;
    board: BoardMatrix;
    turn: Camp;
    prevBoard: BoardMatrix;
    prevTurn: Camp;
    ply: number;
    isVariation: boolean;
    variationLabel?: string;
  }

  const initialFrame: FrameState = {
    parentNodeId: 'root',
    lastMovedNodeId: null,
    prevParentNodeId: 'root',
    board: cloneBoard(initState.board),
    turn: initState.turn,
    prevBoard: cloneBoard(initState.board),
    prevTurn: initState.turn,
    ply: 0,
    isVariation: false,
  };

  const stack: FrameState[] = [initialFrame];

  for (const tok of tokens) {
    const cur = stack[stack.length - 1];

    if (tok.type === 'lparen') {
      branchCount += 1;
      // 括号变着接在上一手走之前的父节点上（即代替刚刚落下的那一步）
      const anchorParentId = cur.lastMovedNodeId ? cur.prevParentNodeId : cur.parentNodeId;
      const anchorBoard = cur.lastMovedNodeId ? cur.prevBoard : cur.board;
      const anchorTurn = cur.lastMovedNodeId ? cur.prevTurn : cur.turn;
      const anchorPly = Math.max(0, (nodes[anchorParentId]?.ply ?? 0));

      stack.push({
        parentNodeId: anchorParentId,
        lastMovedNodeId: null,
        prevParentNodeId: anchorParentId,
        board: cloneBoard(anchorBoard),
        turn: anchorTurn,
        prevBoard: cloneBoard(anchorBoard),
        prevTurn: anchorTurn,
        ply: anchorPly,
        isVariation: true,
        variationLabel: `变着 ${branchCount}`,
      });
      continue;
    }

    if (tok.type === 'rparen') {
      if (stack.length > 1) {
        stack.pop();
      }
      continue;
    }

    if (tok.type === 'comment') {
      const targetId = cur.lastMovedNodeId || cur.parentNodeId;
      if (nodes[targetId]) {
        nodes[targetId].comment = nodes[targetId].comment
          ? `${nodes[targetId].comment}\n${tok.text}`
          : tok.text;
      }
      continue;
    }

    // 跳过步号与终局符
    if (/^\d+\.+$/.test(tok.text) || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(tok.text) || /^\$\d+$/.test(tok.text)) {
      continue;
    }

    const cleanMove = tok.text.replace(/^\d+\.+/, '').trim();
    if (!cleanMove) continue;

    const coords = parseChineseMove(cur.board, cur.turn, cleanMove);
    if (!coords) {
      return emptyFail(`第 ${cur.ply + 1} 手「${cleanMove}」在当前路线下不合法或无法识别`);
    }

    const notation = formatChineseMove(cur.board, coords.fromRow, coords.fromCol, coords.toRow, coords.toCol);
    const iccs = coordsToIccs(coords.fromRow, coords.fromCol, coords.toRow, coords.toCol);
    const nextBoard = applyMoveOnBoard(cur.board, coords.fromRow, coords.fromCol, coords.toRow, coords.toCol).nextBoard;
    const nextTurn: Camp = cur.turn === 'red' ? 'black' : 'red';
    const nextPly = cur.ply + 1;
    const fenAfter = serializeFen(nextBoard, nextTurn, 0, Math.floor(nextPly / 2) + 1);

    const id = `n-${nodeSeq++}`;
    const siblingCount = nodes[cur.parentNodeId]?.childrenIds.length ?? 0;
    const newNode: ParsedStudyNode = {
      id,
      parentId: cur.parentNodeId,
      childrenIds: [],
      ply: nextPly,
      camp: cur.turn,
      iccs,
      notation,
      fenAfter,
      variationLabel: siblingCount === 0 ? '主变' : cur.variationLabel || `变着 ${siblingCount}`,
    };

    nodes[id] = newNode;
    if (nodes[cur.parentNodeId]) {
      nodes[cur.parentNodeId].childrenIds.push(id);
    }

    cur.prevParentNodeId = cur.parentNodeId;
    cur.prevBoard = cloneBoard(cur.board);
    cur.prevTurn = cur.turn;
    cur.parentNodeId = id;
    cur.lastMovedNodeId = id;
    cur.board = nextBoard;
    cur.turn = nextTurn;
    cur.ply = nextPly;
  }

  // 提取主变路径 ID 序列（沿每个节点 childrenIds[0]）
  const mainLineIds: string[] = [];
  let cursor = nodes.root?.childrenIds[0];
  while (cursor && nodes[cursor]) {
    mainLineIds.push(cursor);
    cursor = nodes[cursor].childrenIds[0];
  }

  return cacheAndReturn({
    baseFen,
    rootId: 'root',
    nodes,
    mainLineIds,
    totalBranches: branchCount,
    redName: headers.red || headers.white,
    blackName: headers.black,
    title: headers.event || headers.title,
  });
}

export interface RepertoireBranchLine {
  branchKey: string;
  branchIndex: number;
  label: string;
  nodeIds: string[];
  forkPly: number; // 0-based index into nodeIds where this branch diverges from mainLine/previous line
  forkMoveNotation: string;
  forkComment?: string;
}

export function extractRepertoireBranches(study: ParsedBranchPgnResult): RepertoireBranchLine[] {
  if (study.error || !study.nodes[study.rootId]) return [];

  const cachedBranches = BRANCH_EXTRACT_CACHE.get(study);
  if (cachedBranches) {
    return cachedBranches;
  }

  const paths: string[][] = [];
  const dfs = (nodeId: string, currentPath: string[]) => {
    const node = study.nodes[nodeId];
    if (!node) return;
    const nextPath = nodeId === study.rootId ? currentPath : [...currentPath, nodeId];
    if (node.childrenIds.length === 0) {
      if (nextPath.length > 0) {
        paths.push(nextPath);
      }
      return;
    }
    for (const childId of node.childrenIds) {
      dfs(childId, nextPath);
    }
  };

  dfs(study.rootId, []);

  const result = paths.map((nodeIds, idx) => {
    const leafId = nodeIds[nodeIds.length - 1];
    if (idx === 0) {
      const firstNode = study.nodes[nodeIds[0]];
      const leafNode = study.nodes[leafId];
      return {
        branchKey: leafId,
        branchIndex: 0,
        label: `主变路线（共 ${nodeIds.length} 手）`,
        nodeIds,
        forkPly: 0,
        forkMoveNotation: firstNode?.notation || '开局',
        forkComment: leafNode?.comment || firstNode?.comment,
      };
    }

    // Find divergence point against previous path (or main line)
    const prevIds = paths[idx - 1];
    let divergeIdx = 0;
    while (
      divergeIdx < nodeIds.length &&
      divergeIdx < prevIds.length &&
      nodeIds[divergeIdx] === prevIds[divergeIdx]
    ) {
      divergeIdx++;
    }
    const forkIdx = Math.min(divergeIdx, nodeIds.length - 1);
    const forkNode = study.nodes[nodeIds[forkIdx]];
    const moveNum = Math.floor((forkNode.ply - 1) / 2) + 1;
    const sideLabel = forkNode.camp === 'red' ? '红' : '黑';
    const forkMoveNotation = `第${moveNum}回合${sideLabel}改走「${forkNode.notation}」`;

    return {
      branchKey: leafId,
      branchIndex: idx,
      label: `分支 ${idx} · ${forkMoveNotation}`,
      nodeIds,
      forkPly: forkIdx,
      forkMoveNotation,
      forkComment: forkNode.comment,
    };
  });

  BRANCH_EXTRACT_CACHE.set(study, result);
  return result;
}

export interface OpeningDeviationReport {
  repertoireId: string;
  repertoireTitle: string;
  category: string;
  branchIndex: number;
  branchLabel: string;
  divergePly: number; // 1-based ply where player deviated
  camp: Camp;
  playedIccs: string;
  playedNotation: string;
  expectedIccs: string;
  expectedNotation: string;
  expectedComment?: string;
}

export function detectOpeningDeviation(params: {
  baseFen: string;
  moves: { ply: number; camp: Camp; iccs: string; notation: string }[];
  playerCamp?: Camp;
  repertoires: {
    id: string;
    title: string;
    category: string;
    recommendedCamp: Camp;
    pgnText: string;
  }[];
}): OpeningDeviationReport | null {
  const { baseFen, moves, playerCamp, repertoires } = params;
  if (moves.length < 3) return null;
  const normBase = baseFen.trim().split(/\s+/).slice(0, 2).join(' ');
  const normStd = STANDARD_FEN.trim().split(/\s+/).slice(0, 2).join(' ');
  if (normBase !== normStd) return null;

  const maxCheckPlies = Math.min(moves.length, 18);
  let bestMatch: (OpeningDeviationReport & { matchedDepth: number; campPriority: number }) | null = null;

  for (const rep of repertoires) {
    const study = parseBranchedPgn(rep.pgnText);
    if (study.error || !study.nodes[study.rootId]) continue;
    const branches = extractRepertoireBranches(study);
    if (branches.length === 0) continue;

    let cursorId = study.rootId;
    let matchedDepth = 0;

    for (let i = 0; i < maxCheckPlies; i++) {
      const gameMove = moves[i];
      const curNode = study.nodes[cursorId];
      if (!curNode || curNode.childrenIds.length === 0) break;

      const matchingChildId = curNode.childrenIds.find(
        (cid) => study.nodes[cid]?.iccs === gameMove.iccs
      );

      if (matchingChildId) {
        cursorId = matchingChildId;
        matchedDepth = i + 1;
        continue;
      }

      // Divergence at ply i + 1 (0-based index i)
      // Require at least 2 plies of shared opening setup before flagging a deviation
      const isPlayerTurn = !playerCamp || gameMove.camp === playerCamp;
      if (matchedDepth >= 2 && isPlayerTurn) {
        const expectedNodeId = curNode.childrenIds[0];
        const expectedNode = study.nodes[expectedNodeId];
        if (!expectedNode) break;

        // Find the branch that contains expectedNodeId
        const bIdx = Math.max(
          0,
          branches.findIndex((b) => b.nodeIds.includes(expectedNodeId))
        );
        const targetBranch = branches[bIdx] || branches[0];
        const campPriority = rep.recommendedCamp === gameMove.camp ? 1 : 0;

        if (
          !bestMatch ||
          matchedDepth > bestMatch.matchedDepth ||
          (matchedDepth === bestMatch.matchedDepth && campPriority > bestMatch.campPriority)
        ) {
          bestMatch = {
            repertoireId: rep.id,
            repertoireTitle: rep.title,
            category: rep.category,
            branchIndex: bIdx,
            branchLabel: targetBranch.label,
            divergePly: i + 1,
            camp: gameMove.camp,
            playedIccs: gameMove.iccs,
            playedNotation: gameMove.notation,
            expectedIccs: expectedNode.iccs,
            expectedNotation: expectedNode.notation,
            expectedComment: expectedNode.comment || curNode.comment,
            matchedDepth,
            campPriority,
          };
        }
      }
      break;
    }
  }

  if (!bestMatch) return null;
  const { matchedDepth: _m, campPriority: _c, ...report } = bestMatch;
  return report;
}

export interface SerializableStudyMove {
  ply: number;
  camp: Camp;
  iccs: string;
  notation: string;
  comment?: string;
}

export interface SerializableStudyBranch {
  id: string;
  label: string;
  forkPly: number;
  moves: SerializableStudyMove[];
}

interface InternalOutNode {
  ply: number;
  camp: Camp;
  iccs: string;
  notation: string;
  comment?: string;
  children: InternalOutNode[];
}

function sanitizePgnComment(text?: string): string {
  if (!text) return '';
  return text.replace(/[{}]/g, ' ').trim();
}

export function serializeStudyBranchesToPgn(params: {
  title: string;
  redName: string;
  blackName: string;
  baseFen: string;
  branches: SerializableStudyBranch[];
}): string {
  const { title, redName, blackName, baseFen, branches } = params;
  const rootChildren: InternalOutNode[] = [];

  const sortedBranches = [
    ...branches.filter((b) => b.id === 'main'),
    ...branches.filter((b) => b.id !== 'main'),
  ];

  for (const br of sortedBranches) {
    let curChildren = rootChildren;
    for (const mv of br.moves) {
      let existing = curChildren.find((n) => n.iccs === mv.iccs);
      if (!existing) {
        existing = {
          ply: mv.ply,
          camp: mv.camp,
          iccs: mv.iccs,
          notation: mv.notation,
          comment: sanitizePgnComment(mv.comment) || undefined,
          children: [],
        };
        curChildren.push(existing);
      } else if (!existing.comment && mv.comment) {
        existing.comment = sanitizePgnComment(mv.comment) || undefined;
      }
      curChildren = existing.children;
    }
  }

  const outTokens: string[] = [];

  const emitLine = (children: InternalOutNode[], forceNumberPrefix: boolean) => {
    if (children.length === 0) return;
    const primary = children[0];
    const alternatives = children.slice(1);
    const moveNum = Math.floor((primary.ply - 1) / 2) + 1;

    if (primary.camp === 'red') {
      outTokens.push(`${moveNum}. ${primary.notation}`);
    } else if (forceNumberPrefix) {
      outTokens.push(`${moveNum}... ${primary.notation}`);
    } else {
      outTokens.push(primary.notation);
    }

    if (primary.comment) {
      outTokens.push(`{${primary.comment}}`);
    }

    for (const alt of alternatives) {
      const altMoveNum = Math.floor((alt.ply - 1) / 2) + 1;
      const altPrefix = alt.camp === 'red' ? `${altMoveNum}.` : `${altMoveNum}...`;
      outTokens.push(`(${altPrefix} ${alt.notation}`);
      if (alt.comment) {
        outTokens.push(`{${alt.comment}}`);
      }
      emitLine(alt.children, false);
      outTokens.push(')');
    }

    emitLine(primary.children, alternatives.length > 0 && primary.children[0]?.camp === 'black');
  };

  emitLine(rootChildren, rootChildren[0]?.camp === 'black');

  const safeTitle = (title || '拆棋研究谱').replace(/"/g, "'");
  const safeRed = (redName || '红方').replace(/"/g, "'");
  const safeBlack = (blackName || '黑方').replace(/"/g, "'");

  const headerLines = [
    `[Event "${safeTitle}"]`,
    `[Red "${safeRed}"]`,
    `[Black "${safeBlack}"]`,
  ];
  if (baseFen.trim() !== STANDARD_FEN.trim()) {
    headerLines.push(`[FEN "${baseFen.trim()}"]`);
  }
  headerLines.push('[Result "*"]');

  const bodyStr = outTokens.join(' ').replace(/\s+\)/g, ')');
  return `${headerLines.join('\n')}\n\n${bodyStr ? `${bodyStr} *` : '*'}`;
}

export function restoreStudyBranchesFromPgn(pgnText: string): {
  baseFen: string;
  title?: string;
  redName?: string;
  blackName?: string;
  branches: {
    id: string;
    label: string;
    forkPly: number;
    moves: {
      iccs: string;
      comment?: string;
    }[];
  }[];
} | null {
  const parsed = parseBranchedPgn(pgnText);
  if (parsed.error || !parsed.nodes[parsed.rootId]) return null;
  const lines = extractRepertoireBranches(parsed);
  if (lines.length === 0) {
    return {
      baseFen: parsed.baseFen,
      title: parsed.title,
      redName: parsed.redName,
      blackName: parsed.blackName,
      branches: [{ id: 'main', label: '主变原谱', forkPly: 0, moves: [] }],
    };
  }

  const branches = lines.slice(0, 9).map((line, idx) => {
    const moves = line.nodeIds.map((nid) => {
      const node = parsed.nodes[nid];
      return {
        iccs: node.iccs,
        comment: node.comment,
      };
    });
    if (idx === 0) {
      return {
        id: 'main',
        label: '主变原谱',
        forkPly: 0,
        moves,
      };
    }
    const forkNode = parsed.nodes[line.nodeIds[line.forkPly]];
    return {
      id: `var-saved-${idx}-${line.branchKey}`,
      label: `变${idx} · 第${forkNode?.ply || line.forkPly + 1}手${forkNode?.notation || ''}`,
      forkPly: line.forkPly,
      moves,
    };
  });

  return {
    baseFen: parsed.baseFen,
    title: parsed.title,
    redName: parsed.redName,
    blackName: parsed.blackName,
    branches,
  };
}



