import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Folder,
  FolderPlus,
  Link2,
  MoreHorizontal,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Star,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { CLASSIC_ARCHIVE_GAMES } from '../data/classicArchiveGames';
import { ENDGAME_THEORY_LIST } from '../data/endgameTheory';
import { ALL_BUILTIN_REPERTOIRE_TREES } from '../data/proRepertoires';
import { fetchCloudLibraryCatalog } from '../services/backendApi';
import {
  AccountSessionState,
  CustomArchiveFolder,
  ProRepertoireTree,
  SavedGameCategory,
  SavedGameItem,
  UserProgress,
} from '../types/xiangqi';
import { parseBranchedPgn } from '../utils/branchPgn';
import { extractDuelFromTextOrUrl } from '../utils/shareProtocol';
import {
  applyMoveOnBoard,
  BoardMatrix,
  exportPgnText,
  formatChineseMove,
  iccsToCoords,
  parseFen,
  parseImportText,
  STANDARD_FEN,
} from '../utils/xiangqiRules';

export type ArchiveCategoryId =
  | 'all'
  | 'starred'
  | 'mistakes'
  | 'modern'
  | 'ancient'
  | 'endgame'
  | 'opening'
  | 'saved'
  | 'cloud'
  | `folder:${string}`;

export type LibrarySourceTab = ArchiveCategoryId;

export interface LibraryLoadToStudyPayload {
  baseFen: string;
  movesIccs: string[];
  pgnText?: string;
  currentPly?: number;
  flipped?: boolean;
  title: string;
  redName: string;
  blackName: string;
  autoRunReview?: boolean;
}

export interface LibraryShareTarget {
  title: string;
  subtitle: string;
  fen: string;
  movesIccs: string[];
  redName: string;
  blackName: string;
  board: BoardMatrix;
}

interface ChessLibraryPanelProps {
  variant?: 'embedded' | 'drawer';
  initialTab?: LibrarySourceTab;
  progress: UserProgress;
  accountSession?: AccountSessionState;
  isOnline?: boolean;
  onLoadToStudy: (payload: LibraryLoadToStudyPayload) => void;
  onSaveGame: (payload: {
    title: string;
    source?: SavedGameItem['source'];
    baseFen: string;
    movesIccs: string[];
    redName: string;
    blackName: string;
    pgnText?: string;
    starred?: boolean;
    cloudCatalogId?: string;
    category?: SavedGameCategory;
    event?: string;
    result?: SavedGameItem['result'];
    folderId?: string;
  }) => void;
  onToggleStarSavedGame?: (id: string) => void;
  onRenameSavedGame: (id: string, title: string) => void;
  onDeleteSavedGame: (id: string) => void;
  onCreateFolder?: (name: string) => void;
  onDeleteFolder?: (folderId: string) => void;
  onAssignGameFolder?: (gameId: string, folderId: string | undefined) => void;
  onTriggerSync?: () => void;
  onOpenLogin?: () => void;
  onShareGame?: (target: LibraryShareTarget) => void;
}

interface UnifiedArchiveRow {
  rowKey: string;
  catalogId?: string;
  savedItem?: SavedGameItem;
  category: SavedGameCategory;
  title: string;
  redName: string;
  blackName: string;
  showVersusHeader: boolean;
  result?: 'red' | 'black' | 'draw' | 'ongoing';
  resultLabel?: string;
  movesCount: number;
  subtitle: string;
  baseFen: string;
  movesIccs: string[];
  pgnText?: string;
  createdAt: number;
  starred: boolean;
  folderId?: string;
  searchBlob: string;
}

const SOURCE_LABELS: Record<SavedGameItem['source'], string> = {
  play: '实战对弈',
  study: '拆棋复盘',
  studio: '自摆局面',
  import: '导入棋谱',
  desktop: '跨端同步',
  cloud: '云端谱包',
};

const RESULT_LABELS: Record<string, string> = {
  red: '红胜',
  black: '黑胜',
  draw: '和棋',
  ongoing: '进行中',
};

function formatShortTime(ts?: number | null): string {
  if (!ts) return '';
  return new Date(ts).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function buildPgnFromSaved(item: SavedGameItem): string {
  if (item.pgnText && item.pgnText.trim().length > 0) {
    return item.pgnText.trim();
  }
  let curBoard = parseFen(item.baseFen).board;
  const moveList: { notation: string; iccs: string }[] = [];
  for (const iccs of item.movesIccs) {
    const c = iccsToCoords(iccs);
    if (!c) break;
    moveList.push({
      notation: formatChineseMove(curBoard, c.fromRow, c.fromCol, c.toRow, c.toCol),
      iccs,
    });
    curBoard = applyMoveOnBoard(curBoard, c.fromRow, c.fromCol, c.toRow, c.toCol).nextBoard;
  }
  return exportPgnText({
    title: item.title,
    redName: item.redName,
    blackName: item.blackName,
    baseFen: item.baseFen,
    moves: moveList,
  });
}

function inferSavedCategory(item: SavedGameItem): SavedGameCategory {
  if (item.category) return item.category;
  if (item.source === 'cloud') return 'cloud';
  return 'saved';
}

export const ChessLibraryPanel: React.FC<ChessLibraryPanelProps> = ({
  variant = 'embedded',
  initialTab = 'all',
  progress,
  accountSession,
  isOnline = true,
  onLoadToStudy,
  onSaveGame,
  onToggleStarSavedGame,
  onRenameSavedGame,
  onDeleteSavedGame,
  onCreateFolder,
  onDeleteFolder,
  onAssignGameFolder,
  onTriggerSync,
  onOpenLogin,
  onShareGame,
}) => {
  const [activeCategory, setActiveCategory] = useState<ArchiveCategoryId>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [resultFilter, setResultFilter] = useState<'all' | 'red' | 'black' | 'draw'>('all');
  const [sortMode, setSortMode] = useState<'default' | 'newest' | 'moves'>('default');
  const [visibleLimit, setVisibleLimit] = useState(20);

  // 轻量导入条（粘贴 #share= 链接、XQX1_ 口令或 PGN）
  const [importPanelOpen, setImportPanelOpen] = useState(false);
  const [importDraft, setImportDraft] = useState('');
  const [importStatus, setImportStatus] = useState<string | null>(null);

  // 自定义专题创建
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  // 行内展开操作与重命名
  const [expandedRowKey, setExpandedRowKey] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // 云端精选谱包（接口拉取 + 本地静默兜底）
  const [cloudTrees, setCloudTrees] = useState<ProRepertoireTree[]>(ALL_BUILTIN_REPERTOIRE_TREES);
  const [cloudLoading, setCloudLoading] = useState(false);

  useEffect(() => {
    setActiveCategory(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setVisibleLimit(20);
    setExpandedRowKey(null);
  }, [activeCategory, searchQuery, resultFilter, sortMode]);

  useEffect(() => {
    let active = true;
    setCloudLoading(true);
    void fetchCloudLibraryCatalog().then((res) => {
      if (!active) return;
      if (res.items.length > 0) setCloudTrees(res.items);
      setCloudLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const flashToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? null : cur));
    }, 2400);
  };

  const copyText = (key: string, text: string) => {
    try {
      void navigator.clipboard?.writeText(text);
    } catch {
      // ignore clipboard errors
    }
    setCopiedId(key);
    window.setTimeout(() => {
      setCopiedId((cur) => (cur === key ? null : cur));
    }, 1800);
  };

  // 通过 cloudCatalogId 反查已收藏/已存副本，避免重复并打通星标状态
  const savedByCatalogId = useMemo(() => {
    const map = new Map<string, SavedGameItem>();
    for (const g of progress.savedGames) {
      if (g.cloudCatalogId) map.set(g.cloudCatalogId, g);
    }
    return map;
  }, [progress.savedGames]);

  // 构造统一档案行集合（自存对局 + 现代名局 + 古谱名局 + 残局排局 + 开局定式/云端谱包）
  const {
    allGameRows,
    counts,
    customFolders,
  } = useMemo(() => {
    const rows: UnifiedArchiveRow[] = [];

    // 1. 用户自存对局（自动跨端同账号同步）
    for (const g of progress.savedGames) {
      // 如果只是内置名局/开局定式/残局的星标镜像，不在「全部对局」中重复展示，仅提供星标与专题关联
      if (g.cloudCatalogId) continue;
      const cat = inferSavedCategory(g);
      const hasBranches = Boolean(g.pgnText?.includes('('));
      const hasComments = Boolean(g.pgnText?.includes('{'));
      const metaParts = [
        g.event || SOURCE_LABELS[g.source] || '自存对局',
        formatShortTime(g.createdAt),
        hasBranches ? '含变招' : '',
        hasComments ? '含批注' : '',
      ].filter(Boolean);

      rows.push({
        rowKey: `saved:${g.id}`,
        savedItem: g,
        category: cat,
        title: g.title,
        redName: g.redName || '红方',
        blackName: g.blackName || '黑方',
        showVersusHeader: true,
        result: g.result,
        resultLabel: g.result ? RESULT_LABELS[g.result] : undefined,
        movesCount: g.movesIccs.length,
        subtitle: `${g.title} · ${metaParts.join(' · ')}`,
        baseFen: g.baseFen,
        movesIccs: g.movesIccs,
        pgnText: g.pgnText,
        createdAt: g.createdAt,
        starred: Boolean(g.starred),
        folderId: g.folderId,
        searchBlob: `${g.title} ${g.redName} ${g.blackName} ${g.event || ''} ${SOURCE_LABELS[g.source]}`.toLowerCase(),
      });
    }

    // 2. 现代名局 & 古谱名局（内置档案）
    for (const g of CLASSIC_ARCHIVE_GAMES) {
      const parsed = parseBranchedPgn(g.pgnText);
      const movesIccs = parsed.mainLineIds
        .map((id) => parsed.nodes[id]?.iccs)
        .filter((iccs): iccs is string => Boolean(iccs));
      const linked = savedByCatalogId.get(g.id);
      rows.push({
        rowKey: `builtin:${g.id}`,
        catalogId: g.id,
        savedItem: linked,
        category: g.category,
        title: g.title,
        redName: g.redName,
        blackName: g.blackName,
        showVersusHeader: true,
        result: g.result,
        resultLabel: g.resultLabel,
        movesCount: movesIccs.length,
        subtitle: `${g.openingName} · ${g.event}`,
        baseFen: parsed.baseFen || STANDARD_FEN,
        movesIccs,
        pgnText: g.pgnText,
        createdAt: linked?.createdAt || 1000,
        starred: Boolean(linked?.starred),
        folderId: linked?.folderId,
        searchBlob: `${g.title} ${g.redName} ${g.blackName} ${g.openingName} ${g.event}`.toLowerCase(),
      });
    }

    // 3. 残局排局
    for (const end of ENDGAME_THEORY_LIST) {
      const catId = `endgame:${end.id}`;
      const linked = savedByCatalogId.get(catId);
      const result: 'red' | 'draw' = end.goal === 'draw' ? 'draw' : 'red';
      rows.push({
        rowKey: `endgame:${end.id}`,
        catalogId: catId,
        savedItem: linked,
        category: 'endgame',
        title: end.title,
        redName: '红先',
        blackName: end.categoryLabel,
        showVersusHeader: false,
        result,
        resultLabel: end.goalLabel,
        movesCount: end.maxSteps,
        subtitle: `${end.categoryLabel} · ${end.keyPrinciple}`,
        baseFen: end.fen,
        movesIccs: end.openingHintIccs ? [end.openingHintIccs] : [],
        createdAt: linked?.createdAt || 900,
        starred: Boolean(linked?.starred),
        folderId: linked?.folderId,
        searchBlob: `${end.title} ${end.categoryLabel} ${end.goalLabel} ${end.keyPrinciple}`.toLowerCase(),
      });
    }

    // 4. 开局定式 & 云端精选谱包（合并自定义谱库与云端目录）
    const seenTreeIds = new Set<string>();
    const combinedTrees: ProRepertoireTree[] = [];
    for (const tree of [...(progress.customRepertoires || []), ...cloudTrees]) {
      if (seenTreeIds.has(tree.id)) continue;
      seenTreeIds.add(tree.id);
      combinedTrees.push(tree);
    }

    for (const tree of combinedTrees) {
      const parsed = parseBranchedPgn(tree.pgnText);
      const movesIccs = parsed.mainLineIds
        .map((id) => parsed.nodes[id]?.iccs)
        .filter((iccs): iccs is string => Boolean(iccs));
      const linked = savedByCatalogId.get(tree.id);
      const branchCount = parsed.totalBranches || 1;
      rows.push({
        rowKey: `opening:${tree.id}`,
        catalogId: tree.id,
        savedItem: linked,
        category: 'opening',
        title: tree.title,
        redName: tree.recommendedCamp === 'black' ? '执黑专修' : '执红定式',
        blackName: tree.category,
        showVersusHeader: false,
        resultLabel: branchCount > 1 ? `${branchCount}条分支` : tree.difficulty,
        movesCount: movesIccs.length,
        subtitle: `${tree.category} · ${tree.subtitle}`,
        baseFen: parsed.baseFen || STANDARD_FEN,
        movesIccs,
        pgnText: tree.pgnText,
        createdAt: linked?.createdAt || 800,
        starred: Boolean(linked?.starred),
        folderId: linked?.folderId,
        searchBlob: `${tree.title} ${tree.subtitle} ${tree.category} ${tree.tags.join(' ')}`.toLowerCase(),
      });
    }

    const customFoldersList: CustomArchiveFolder[] = progress.customArchiveFolders || [];

    const computedCounts = {
      all: rows.length,
      starred: rows.filter((r) => r.starred).length,
      mistakesTotal: progress.mistakeBook.length,
      mistakesSolved: progress.mistakeBook.filter((m) => m.solved).length,
      modern: rows.filter((r) => r.category === 'modern').length,
      ancient: rows.filter((r) => r.category === 'ancient').length,
      endgame: rows.filter((r) => r.category === 'endgame').length,
      opening: rows.filter((r) => r.category === 'opening').length,
      saved: rows.filter((r) => r.category === 'saved' || (r.savedItem && !r.catalogId)).length,
      cloud: combinedTrees.length,
    };

    return {
      allGameRows: rows,
      counts: computedCounts,
      customFolders: customFoldersList,
    };
  }, [progress.savedGames, progress.customRepertoires, progress.mistakeBook, progress.customArchiveFolders, cloudTrees, savedByCatalogId]);

  // 过滤与排序后的当前列表
  const filteredRows = useMemo(() => {
    if (activeCategory === 'mistakes') return [];
    const q = searchQuery.trim().toLowerCase();

    const list = allGameRows.filter((row) => {
      if (activeCategory === 'starred' && !row.starred) return false;
      if (activeCategory === 'modern' && row.category !== 'modern') return false;
      if (activeCategory === 'ancient' && row.category !== 'ancient') return false;
      if (activeCategory === 'endgame' && row.category !== 'endgame') return false;
      if (activeCategory === 'opening' && row.category !== 'opening') return false;
      if (activeCategory === 'cloud' && row.category !== 'opening') return false;
      if (activeCategory === 'saved' && !(row.savedItem && !row.catalogId)) return false;
      if (activeCategory.startsWith('folder:')) {
        const fid = activeCategory.slice(7);
        if (row.folderId !== fid) return false;
      }

      if (resultFilter !== 'all' && row.result !== resultFilter) return false;
      if (q && !row.searchBlob.includes(q)) return false;
      return true;
    });

    const sorted = [...list];
    if (sortMode === 'newest') {
      sorted.sort((a, b) => b.createdAt - a.createdAt);
    } else if (sortMode === 'moves') {
      sorted.sort((a, b) => b.movesCount - a.movesCount);
    } else {
      // 默认排序：星标置顶，随后自存/名局按时间与内置顺序展示
      sorted.sort((a, b) => {
        if (a.starred !== b.starred) return a.starred ? -1 : 1;
        return b.createdAt - a.createdAt;
      });
    }
    return sorted;
  }, [allGameRows, activeCategory, searchQuery, resultFilter, sortMode]);

  const filteredMistakes = useMemo(() => {
    if (activeCategory !== 'mistakes') return [];
    const q = searchQuery.trim().toLowerCase();
    return progress.mistakeBook.filter((m) => {
      if (!q) return true;
      return `${m.title} ${m.badMoveNotation} ${m.bestMoveNotation}`.toLowerCase().includes(q);
    });
  }, [activeCategory, progress.mistakeBook, searchQuery]);

  // 统计红胜/黑胜/和棋（对齐桌面版顶部统计行）
  const resultStats = useMemo(() => {
    let red = 0;
    let black = 0;
    let draw = 0;
    for (const r of filteredRows) {
      if (r.result === 'red') red += 1;
      else if (r.result === 'black') black += 1;
      else if (r.result === 'draw') draw += 1;
    }
    return { red, black, draw };
  }, [filteredRows]);

  const handleToggleStar = (row: UnifiedArchiveRow) => {
    if (row.savedItem && onToggleStarSavedGame) {
      onToggleStarSavedGame(row.savedItem.id);
      return;
    }
    // 内置/云端谱首次点星标时，直接记入我的收藏并随账号同步
    onSaveGame({
      title: row.title,
      source: row.category === 'opening' ? 'cloud' : 'study',
      baseFen: row.baseFen,
      movesIccs: row.movesIccs,
      redName: row.redName,
      blackName: row.blackName,
      pgnText: row.pgnText,
      starred: true,
      cloudCatalogId: row.catalogId,
      category: row.category,
      result: row.result,
    });
    flashToast(`已收藏「${row.title}」`);
  };

  const handleLoadRow = (row: UnifiedArchiveRow) => {
    onLoadToStudy({
      baseFen: row.baseFen,
      movesIccs: row.movesIccs,
      pgnText: row.pgnText,
      currentPly: row.category === 'opening' || row.category === 'endgame' ? 0 : row.movesIccs.length,
      title: row.title,
      redName: row.redName,
      blackName: row.blackName,
      autoRunReview: row.category === 'saved' && row.movesIccs.length >= 2,
    });
  };

  // 轻量导入处理（支持桌面端 #share= 链接、XQX1_ 口令、FEN 与 PGN）
  const handleQuickImport = (mode: 'save' | 'open') => {
    const raw = importDraft.trim();
    if (!raw) {
      setImportStatus('请先粘贴分享链接、XQX1 口令、FEN 或 PGN 棋谱');
      return;
    }

    const duel = extractDuelFromTextOrUrl(raw);
    if (duel) {
      const resolvedTitle = duel.title || '导入棋谱';
      if (mode === 'open') {
        onLoadToStudy({
          baseFen: duel.fen,
          movesIccs: duel.movesIccs,
          currentPly: duel.currentPly,
          flipped: duel.flipped,
          title: resolvedTitle,
          redName: duel.redName || '红方',
          blackName: duel.blackName || '黑方',
          autoRunReview: duel.movesIccs.length >= 2,
        });
        setImportDraft('');
        setImportStatus(null);
        setImportPanelOpen(false);
        return;
      }
      onSaveGame({
        title: resolvedTitle,
        source: duel.fromDesktopShare ? 'desktop' : 'import',
        baseFen: duel.fen,
        movesIccs: duel.movesIccs,
        redName: duel.redName || '红方',
        blackName: duel.blackName || '黑方',
        category: 'saved',
      });
      setImportDraft('');
      setImportStatus(null);
      setImportPanelOpen(false);
      setActiveCategory('saved');
      flashToast(`已存入自存对局「${resolvedTitle}」`);
      return;
    }

    const parsed = parseImportText(raw);
    if (!parsed.error) {
      const resolvedTitle = parsed.title || '导入棋谱';
      if (mode === 'open') {
        onLoadToStudy({
          baseFen: parsed.baseFen,
          movesIccs: parsed.movesIccs,
          pgnText: raw.includes('.') ? raw : undefined,
          currentPly: parsed.movesIccs.length,
          title: resolvedTitle,
          redName: parsed.redName || '红方',
          blackName: parsed.blackName || '黑方',
          autoRunReview: parsed.movesIccs.length >= 2,
        });
        setImportDraft('');
        setImportStatus(null);
        setImportPanelOpen(false);
        return;
      }
      onSaveGame({
        title: resolvedTitle,
        source: 'import',
        baseFen: parsed.baseFen,
        movesIccs: parsed.movesIccs,
        redName: parsed.redName || '红方',
        blackName: parsed.blackName || '黑方',
        pgnText: raw.includes('.') ? raw : undefined,
        category: 'saved',
      });
      setImportDraft('');
      setImportStatus(null);
      setImportPanelOpen(false);
      setActiveCategory('saved');
      flashToast(`已存入自存对局「${resolvedTitle}」`);
      return;
    }

    setImportStatus(parsed.error || '未能识别棋谱内容，请检查链接、FEN 或 PGN 格式');
  };

  const handleCreateFolderSubmit = () => {
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    onCreateFolder?.(trimmed);
    setNewFolderName('');
    setNewFolderOpen(false);
    flashToast(`已新建专题「${trimmed}」`);
  };

  const syncStatus = accountSession?.sync.status || 'idle';
  const isLoggedIn = Boolean(accountSession?.isLoggedIn);
  const syncLabel = !isLoggedIn
    ? '登录同步'
    : !isOnline
    ? '离线'
    : syncStatus === 'syncing'
    ? '同步中'
    : '同步';

  const systemCategories: {
    id: ArchiveCategoryId;
    label: string;
    countLabel?: string;
    icon: 'folder' | 'star' | 'target' | 'cloud';
  }[] = [
    { id: 'all', label: '全部对局', countLabel: String(counts.all), icon: 'folder' },
    { id: 'starred', label: '我的收藏', countLabel: String(counts.starred), icon: 'star' },
    {
      id: 'mistakes',
      label: '错题局面库',
      countLabel: `${counts.mistakesSolved}/${counts.mistakesTotal}`,
      icon: 'target',
    },
    { id: 'modern', label: '现代名局', countLabel: String(counts.modern), icon: 'folder' },
    { id: 'ancient', label: '古谱名局', countLabel: String(counts.ancient), icon: 'folder' },
    { id: 'endgame', label: '残局排局', countLabel: String(counts.endgame), icon: 'folder' },
    { id: 'opening', label: '开局定式', countLabel: String(counts.opening), icon: 'folder' },
    { id: 'saved', label: '自存对局', countLabel: String(counts.saved), icon: 'folder' },
    { id: 'cloud', label: '云端精选谱包', countLabel: cloudLoading ? '…' : String(counts.cloud), icon: 'cloud' },
  ];

  const renderCategoryIcon = (icon: 'folder' | 'star' | 'target' | 'cloud', active: boolean) => {
    const cls = 'w-3.5 h-3.5 shrink-0';
    if (icon === 'star') {
      return (
        <Star
          className={cls}
          style={{ color: active ? 'var(--xq-accent-gold)' : 'var(--xq-text-muted)' }}
        />
      );
    }
    if (icon === 'target') {
      return (
        <Target
          className={cls}
          style={{ color: active ? 'var(--xq-eval-red)' : 'var(--xq-text-muted)' }}
        />
      );
    }
    if (icon === 'cloud') {
      return (
        <Cloud
          className={cls}
          style={{ color: active ? 'var(--xq-accent-gold)' : 'var(--xq-text-muted)' }}
        />
      );
    }
    return (
      <Folder
        className={cls}
        style={{ color: active ? 'var(--xq-accent-gold)' : 'var(--xq-text-muted)' }}
      />
    );
  };

  return (
    <div className="flex flex-col gap-3 min-w-0">
      {/* 顶栏：标题（嵌入式）+ 档案统计 + 静音同步/导入工具 */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="min-w-0 flex items-baseline gap-2.5 flex-wrap">
          {variant === 'embedded' && (
            <h2 className="text-base font-serif-sc font-bold xq-text-primary whitespace-nowrap">
              棋谱档案库
            </h2>
          )}
          <span className="text-xs font-mono-tabular xq-text-muted whitespace-nowrap">
            {counts.all} 局 · 错题 {counts.mistakesTotal}
          </span>
          {toastMsg && (
            <span className="text-xs font-medium" style={{ color: 'var(--xq-accent-jade)' }}>
              {toastMsg}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isLoggedIn ? (
            <button
              type="button"
              disabled={!isOnline || syncStatus === 'syncing'}
              onClick={() => onTriggerSync?.()}
              title={
                accountSession?.sync.lastSyncedAt
                  ? `上次云同步：${formatShortTime(accountSession.sync.lastSyncedAt)}`
                  : '与云端和桌面端同步棋谱档案库'
              }
              className="min-h-[36px] px-2.5 rounded-xl xq-btn-secondary text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`}
                style={{ color: 'var(--xq-accent-gold)' }}
              />
              <span>{syncLabel}</span>
            </button>
          ) : (
            onOpenLogin && (
              <button
                type="button"
                onClick={onOpenLogin}
                className="min-h-[36px] px-2.5 rounded-xl xq-btn-secondary text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Cloud className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                <span>登录同步</span>
              </button>
            )
          )}

          <button
            type="button"
            onClick={() => {
              setImportPanelOpen((v) => !v);
              setImportStatus(null);
            }}
            className={`min-h-[36px] px-2.5 rounded-xl text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
              importPanelOpen ? 'xq-option-selected font-semibold' : 'xq-btn-secondary'
            }`}
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            <span>导入</span>
          </button>
        </div>
      </div>

      {/* 可折叠轻量导入区（粘贴分享链接 / XQX1 口令 / FEN / PGN 直接入库或载入） */}
      {importPanelOpen && (
        <div
          className="rounded-2xl border p-3 xq-surface flex flex-col gap-2"
          style={{ borderColor: 'var(--xq-border-strong)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold xq-text-primary">
              导入棋谱（支持分享链接、XQX1 口令、FEN 或 PGN）
            </span>
            <button
              type="button"
              onClick={() => setImportPanelOpen(false)}
              aria-label="收起导入框"
              className="w-7 h-7 rounded-lg xq-text-muted hover:text-[var(--xq-text-primary)] flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <textarea
            rows={2}
            value={importDraft}
            onChange={(e) => {
              setImportDraft(e.target.value);
              if (importStatus) setImportStatus(null);
            }}
            placeholder="粘贴桌面端 #share= 链接、XQX1_ 口令或 PGN 文本…"
            className="w-full px-3 py-2 rounded-xl border text-xs font-mono-tech xq-elevated xq-text-primary placeholder:text-[var(--xq-text-muted)] focus:outline-none focus:border-[var(--xq-accent-gold)] resize-none"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          />
          {importStatus && (
            <div className="text-[11px]" style={{ color: 'var(--xq-eval-red)' }}>
              {importStatus}
            </div>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleQuickImport('save')}
              className="flex-1 min-h-[40px] px-3 rounded-xl xq-btn-primary text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              存入自存对局
            </button>
            <button
              type="button"
              onClick={() => handleQuickImport('open')}
              className="flex-1 min-h-[40px] px-3 rounded-xl xq-btn-secondary text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              直接载入拆棋
            </button>
          </div>
        </div>
      )}

      {/* 主体：桌面嵌入式采用左侧分类栏 + 右侧紧凑列表；移动端与抽屉采用顶部横向分类条 + 列表 */}
      <div
        className={
          variant === 'embedded'
            ? 'grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start'
            : 'flex flex-col gap-2.5'
        }
      >
        {/* 桌面嵌入式左侧系统分类 & 自定义专题栏（还原桌面端棋谱档案库布局） */}
        {variant === 'embedded' && (
          <aside
            className="hidden lg:flex lg:col-span-3 flex-col gap-3 rounded-2xl border p-3 xq-surface"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            <div>
              <div className="px-2 pb-1.5 text-[11px] font-medium xq-text-muted">系统分类</div>
              <div className="flex flex-col gap-0.5">
                {systemCategories.map((cat) => {
                  const active = activeCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setActiveCategory(cat.id)}
                      className={`w-full min-h-[38px] px-2.5 rounded-xl text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        active
                          ? 'xq-option-selected font-semibold'
                          : 'xq-text-secondary hover:bg-[var(--xq-bg-hover)] hover:text-[var(--xq-text-primary)]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 min-w-0 truncate">
                        {renderCategoryIcon(cat.icon, active)}
                        <span className="truncate">{cat.label}</span>
                      </span>
                      {cat.countLabel && (
                        <span className="text-[11px] font-mono-tabular xq-text-muted shrink-0">
                          {cat.countLabel}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border-t pt-2.5" style={{ borderColor: 'var(--xq-border-subtle)' }}>
              <div className="px-2 pb-1.5 flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium xq-text-muted">自定义专题</span>
                {onCreateFolder && (
                  <button
                    type="button"
                    onClick={() => setNewFolderOpen((v) => !v)}
                    className="text-[11px] font-semibold inline-flex items-center gap-0.5 cursor-pointer"
                    style={{ color: 'var(--xq-accent-gold)' }}
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    <span>新建</span>
                  </button>
                )}
              </div>

              {newFolderOpen && (
                <div className="flex items-center gap-1 px-1 mb-2">
                  <input
                    type="text"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleCreateFolderSubmit();
                      if (e.key === 'Escape') setNewFolderOpen(false);
                    }}
                    placeholder="专题名称…"
                    autoFocus
                    className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border text-xs xq-elevated xq-text-primary focus:outline-none focus:border-[var(--xq-accent-gold)]"
                    style={{ borderColor: 'var(--xq-border-strong)' }}
                  />
                  <button
                    type="button"
                    onClick={handleCreateFolderSubmit}
                    className="min-h-[32px] px-2.5 rounded-lg xq-btn-primary text-[11px] font-semibold cursor-pointer"
                  >
                    确定
                  </button>
                </div>
              )}

              {customFolders.length === 0 ? (
                <p className="px-2 text-[11px] xq-text-muted leading-relaxed">
                  暂无自定义专题，点击「新建」整理飞刀与研习谱。
                </p>
              ) : (
                <div className="flex flex-col gap-0.5">
                  {customFolders.map((folder) => {
                    const fid: ArchiveCategoryId = `folder:${folder.id}`;
                    const active = activeCategory === fid;
                    const count = allGameRows.filter((r) => r.folderId === folder.id).length;
                    return (
                      <div key={folder.id} className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setActiveCategory(fid)}
                          className={`flex-1 min-w-0 min-h-[36px] px-2.5 rounded-xl text-xs flex items-center justify-between gap-1.5 transition-colors cursor-pointer ${
                            active
                              ? 'xq-option-selected font-semibold'
                              : 'xq-text-secondary hover:bg-[var(--xq-bg-hover)]'
                          }`}
                        >
                          <span className="truncate">{folder.name}</span>
                          <span className="text-[11px] font-mono-tabular xq-text-muted shrink-0">
                            {count}
                          </span>
                        </button>
                        {onDeleteFolder && (
                          <button
                            type="button"
                            onClick={() => {
                              if (active) setActiveCategory('all');
                              onDeleteFolder(folder.id);
                            }}
                            aria-label={`删除专题 ${folder.name}`}
                            className="w-7 h-7 rounded-lg xq-text-muted hover:text-[var(--xq-eval-red)] flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>
        )}

        {/* 右侧主区域（移动端 / 抽屉为全宽） */}
        <div
          className={
            variant === 'embedded'
              ? 'lg:col-span-9 min-w-0 flex flex-col gap-2.5'
              : 'min-w-0 flex flex-col gap-2.5'
          }
        >
          {/* 移动端 & 抽屉模式：单行横滑系统分类与自定义专题条 */}
          <div className={variant === 'embedded' ? 'lg:hidden flex flex-col gap-2' : 'flex flex-col gap-2'}>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {systemCategories.map((cat) => {
                const active = activeCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveCategory(cat.id)}
                    className={`min-h-[36px] px-2.5 rounded-xl text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      active ? 'xq-option-selected font-semibold' : 'xq-btn-secondary font-medium'
                    }`}
                  >
                    {renderCategoryIcon(cat.icon, active)}
                    <span>{cat.label}</span>
                    {cat.countLabel && (
                      <span className="text-[11px] font-mono-tabular opacity-75">
                        {cat.countLabel}
                      </span>
                    )}
                  </button>
                );
              })}

              {customFolders.map((folder) => {
                const fid: ArchiveCategoryId = `folder:${folder.id}`;
                const active = activeCategory === fid;
                const count = allGameRows.filter((r) => r.folderId === folder.id).length;
                return (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() => setActiveCategory(fid)}
                    className={`min-h-[36px] px-2.5 rounded-xl text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                      active ? 'xq-option-selected font-semibold' : 'xq-btn-secondary font-medium'
                    }`}
                  >
                    <span>{folder.name}</span>
                    <span className="text-[11px] font-mono-tabular opacity-75">{count}</span>
                  </button>
                );
              })}

              {onCreateFolder && (
                <button
                  type="button"
                  onClick={() => setNewFolderOpen((v) => !v)}
                  className="min-h-[36px] px-2.5 rounded-xl xq-btn-secondary text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  style={{ color: 'var(--xq-accent-gold)' }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>新建专题</span>
                </button>
              )}
            </div>

            {newFolderOpen && (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleCreateFolderSubmit();
                    if (e.key === 'Escape') setNewFolderOpen(false);
                  }}
                  placeholder="输入自定义专题名称（如：顺炮飞刀）…"
                  autoFocus
                  className="flex-1 min-w-0 min-h-[38px] px-3 rounded-xl border text-xs xq-elevated xq-text-primary focus:outline-none focus:border-[var(--xq-accent-gold)]"
                  style={{ borderColor: 'var(--xq-border-strong)' }}
                />
                <button
                  type="button"
                  onClick={handleCreateFolderSubmit}
                  className="min-h-[38px] px-3 rounded-xl xq-btn-primary text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  创建
                </button>
              </div>
            )}
          </div>

          {/* 搜索 + 赛果筛选 + 排序行（对齐桌面端顶栏筛选） */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <div className="relative flex-1 min-w-[170px]">
              <Search className="w-3.5 h-3.5 xq-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜棋手、赛事、开局或标签…"
                className="w-full min-h-[40px] pl-8 pr-7 rounded-xl border text-xs xq-elevated xq-text-primary placeholder:text-[var(--xq-text-muted)] focus:outline-none focus:border-[var(--xq-accent-gold)]"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="清空搜索"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 xq-text-muted hover:text-[var(--xq-text-primary)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {activeCategory !== 'mistakes' && (
              <>
                <select
                  aria-label="按赛果筛选"
                  value={resultFilter}
                  onChange={(e) =>
                    setResultFilter(e.target.value as 'all' | 'red' | 'black' | 'draw')
                  }
                  className="min-h-[40px] px-2.5 rounded-xl border text-xs xq-elevated xq-text-primary cursor-pointer focus:outline-none focus:border-[var(--xq-accent-gold)]"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <option value="all">全赛果</option>
                  <option value="red">红胜</option>
                  <option value="black">黑胜</option>
                  <option value="draw">和棋</option>
                </select>

                <select
                  aria-label="排序方式"
                  value={sortMode}
                  onChange={(e) =>
                    setSortMode(e.target.value as 'default' | 'newest' | 'moves')
                  }
                  className="min-h-[40px] px-2.5 rounded-xl border text-xs xq-elevated xq-text-primary cursor-pointer focus:outline-none focus:border-[var(--xq-accent-gold)]"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <option value="default">默认</option>
                  <option value="newest">最新</option>
                  <option value="moves">步数</option>
                </select>
              </>
            )}
          </div>

          {/* 统计摘要行（零胶囊，纯数字中性排版） */}
          <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] font-mono-tabular xq-text-muted">
            {activeCategory === 'mistakes' ? (
              <span>
                {filteredMistakes.length} 题 · 已巩固 {counts.mistakesSolved} / 待巩固{' '}
                {Math.max(0, counts.mistakesTotal - counts.mistakesSolved)}
              </span>
            ) : (
              <span>
                {filteredRows.length} 局
                {resultStats.red + resultStats.black + resultStats.draw > 0
                  ? ` · 红 ${resultStats.red} / 黑 ${resultStats.black} / 和 ${resultStats.draw}`
                  : ''}
              </span>
            )}
            {activeCategory === 'cloud' && (
              <span className="truncate">跨端精选谱包 · 离线可用</span>
            )}
          </div>

          {/* 错题局面库列表 */}
          {activeCategory === 'mistakes' ? (
            filteredMistakes.length === 0 ? (
              <div
                className="rounded-2xl border p-7 text-center xq-surface flex flex-col items-center gap-1.5"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div className="text-sm font-semibold xq-text-primary">暂无错题局面</div>
                <p className="text-xs xq-text-secondary max-w-sm">
                  在「实战对弈」或「拆棋复盘」进行引擎复盘后，关键失误局面会自动沉淀到错题局面库。
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                {filteredMistakes.slice(0, visibleLimit).map((m) => (
                  <div
                    key={m.id}
                    className="rounded-xl border px-3 py-2.5 xq-surface flex items-center justify-between gap-2.5"
                    style={{ borderColor: 'var(--xq-border-subtle)' }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold xq-text-primary truncate flex items-center gap-1.5">
                        <span className="font-serif-sc truncate">{m.title}</span>
                        <span className="xq-text-muted font-mono-tabular shrink-0">
                          · 第 {m.ply} 手 · {m.solved ? '已巩固' : '待巩固'}
                        </span>
                      </div>
                      <div className="text-[11px] xq-text-muted truncate mt-0.5">
                        原走 {m.badMoveNotation} · 正着 {m.bestMoveNotation} · 失分{' '}
                        {(m.lossCp / 100).toFixed(1)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onLoadToStudy({
                          baseFen: m.fen,
                          movesIccs: [],
                          currentPly: 0,
                          flipped: m.camp === 'black',
                          title: `错题拆解 · ${m.title}`,
                          redName: '错题红方',
                          blackName: '错题黑方',
                          autoRunReview: false,
                        })
                      }
                      className="min-h-[36px] px-3 rounded-lg xq-btn-primary text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      载入
                    </button>
                  </div>
                ))}
              </div>
            )
          ) : filteredRows.length === 0 ? (
            <div
              className="rounded-2xl border p-7 text-center xq-surface flex flex-col items-center gap-1.5"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            >
              <div className="text-sm font-semibold xq-text-primary">
                {searchQuery
                  ? '未找到匹配的棋谱'
                  : activeCategory === 'starred'
                  ? '暂无星标收藏棋谱'
                  : activeCategory === 'saved'
                  ? '暂无自存对局'
                  : '当前分类暂无棋谱'}
              </div>
              <p className="text-xs xq-text-secondary max-w-sm">
                {activeCategory === 'starred'
                  ? '点击任意棋谱右侧星标即可加入「我的收藏」，同账号自动同步至桌面端。'
                  : '可在对弈或拆棋时保存对局，或点击右上角「导入」粘贴棋谱链接与 PGN。'}
              </p>
            </div>
          ) : (
            /* 紧凑单行棋谱档案流（对齐桌面版每行：红方 vs 黑方 · 赛果 · 步数 + 副标题 + 星标 + 载入） */
            <div className="flex flex-col gap-1.5">
              {filteredRows.slice(0, visibleLimit).map((row) => {
                const isUserOwned = Boolean(row.savedItem && !row.catalogId);
                const isExpanded = expandedRowKey === row.rowKey;
                const isEditing = Boolean(row.savedItem && editingId === row.savedItem.id);

                return (
                  <div
                    key={row.rowKey}
                    className="rounded-xl border px-3 py-2.5 xq-surface flex flex-col gap-2 transition-colors"
                    style={{
                      borderColor: row.starred
                        ? 'var(--xq-border-strong)'
                        : 'var(--xq-border-subtle)',
                    }}
                  >
                    {isEditing && row.savedItem ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && editingTitle.trim()) {
                              onRenameSavedGame(row.savedItem!.id, editingTitle.trim());
                              setEditingId(null);
                            } else if (e.key === 'Escape') {
                              setEditingId(null);
                            }
                          }}
                          autoFocus
                          className="flex-1 min-w-0 min-h-[38px] px-2.5 rounded-lg border text-xs xq-elevated xq-text-primary focus:outline-none focus:border-[var(--xq-accent-gold)]"
                          style={{ borderColor: 'var(--xq-border-strong)' }}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (editingTitle.trim()) {
                              onRenameSavedGame(row.savedItem!.id, editingTitle.trim());
                            }
                            setEditingId(null);
                          }}
                          className="min-h-[38px] px-3 rounded-lg xq-btn-primary text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          保存
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] leading-snug truncate flex items-center gap-1">
                            {row.showVersusHeader ? (
                              <>
                                <span
                                  className="font-semibold truncate max-w-[38%]"
                                  style={{ color: 'var(--xq-eval-red)' }}
                                >
                                  {row.redName}
                                </span>
                                <span className="text-[11px] xq-text-muted shrink-0">vs</span>
                                <span className="font-semibold xq-text-primary truncate max-w-[38%]">
                                  {row.blackName}
                                </span>
                              </>
                            ) : (
                              <span className="font-serif-sc font-bold xq-text-primary truncate">
                                {row.title}
                              </span>
                            )}
                            {row.resultLabel && (
                              <span className="text-[11px] xq-text-muted shrink-0">
                                · {row.resultLabel}
                              </span>
                            )}
                            {row.movesCount > 0 && (
                              <span className="text-[11px] font-mono-tabular xq-text-muted shrink-0">
                                · {row.movesCount}手
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] xq-text-muted truncate mt-0.5">
                            {row.subtitle}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleStar(row)}
                            aria-label={row.starred ? `取消收藏 ${row.title}` : `收藏 ${row.title}`}
                            className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center xq-text-muted hover:bg-[var(--xq-bg-hover)] cursor-pointer"
                          >
                            <Star
                              className="w-4 h-4"
                              style={{
                                color: row.starred
                                  ? 'var(--xq-accent-gold)'
                                  : 'var(--xq-text-muted)',
                                fill: row.starred ? 'var(--xq-accent-gold)' : 'none',
                              }}
                            />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleLoadRow(row)}
                            className="min-h-[36px] px-3 rounded-lg xq-btn-primary text-xs font-semibold whitespace-nowrap cursor-pointer"
                          >
                            载入
                          </button>

                          {(isUserOwned || (row.savedItem && customFolders.length > 0)) && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedRowKey((cur) => (cur === row.rowKey ? null : row.rowKey))
                              }
                              aria-label={`更多操作 ${row.title}`}
                              className="min-w-[32px] min-h-[36px] rounded-lg flex items-center justify-center xq-text-muted hover:text-[var(--xq-text-primary)] hover:bg-[var(--xq-bg-hover)] cursor-pointer"
                            >
                              <MoreHorizontal className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* 展开的单行管理操作条（仅点击 ⋯ 时出现，保持默认列表清爽紧凑） */}
                    {isExpanded && row.savedItem && (
                      <div
                        className="pt-2 border-t flex items-center justify-between gap-2 flex-wrap"
                        style={{ borderColor: 'var(--xq-border-subtle)' }}
                      >
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {isUserOwned && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(row.savedItem!.id);
                                setEditingTitle(row.savedItem!.title);
                                setExpandedRowKey(null);
                              }}
                              className="min-h-[34px] px-2.5 rounded-lg xq-btn-secondary text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>改名</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              copyText(`pgn-${row.savedItem!.id}`, buildPgnFromSaved(row.savedItem!))
                            }
                            className="min-h-[34px] px-2.5 rounded-lg xq-btn-secondary text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            {copiedId === `pgn-${row.savedItem.id}` ? (
                              <>
                                <Check
                                  className="w-3 h-3"
                                  style={{ color: 'var(--xq-accent-jade)' }}
                                />
                                <span>已复制</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>复制PGN</span>
                              </>
                            )}
                          </button>

                          {onShareGame && (
                            <button
                              type="button"
                              onClick={() =>
                                onShareGame({
                                  title: row.savedItem!.title,
                                  subtitle: `${row.savedItem!.redName} vs ${row.savedItem!.blackName} · ${row.savedItem!.movesIccs.length} 手`,
                                  fen: row.savedItem!.baseFen,
                                  movesIccs: row.savedItem!.movesIccs.slice(0, 24),
                                  redName: row.savedItem!.redName,
                                  blackName: row.savedItem!.blackName,
                                  board: parseFen(row.savedItem!.baseFen).board,
                                })
                              }
                              className="min-h-[34px] px-2.5 rounded-lg xq-btn-secondary text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <QrCode
                                className="w-3 h-3"
                                style={{ color: 'var(--xq-accent-gold)' }}
                              />
                              <span>分享码</span>
                            </button>
                          )}

                          {customFolders.length > 0 && onAssignGameFolder && (
                            <select
                              aria-label="归入自定义专题"
                              value={row.savedItem.folderId || ''}
                              onChange={(e) => {
                                const val = e.target.value || undefined;
                                onAssignGameFolder(row.savedItem!.id, val);
                                flashToast(val ? '已更新所属专题' : '已移出专题');
                              }}
                              className="min-h-[34px] px-2 rounded-lg border text-[11px] xq-elevated xq-text-primary cursor-pointer"
                              style={{ borderColor: 'var(--xq-border-subtle)' }}
                            >
                              <option value="">归入专题…</option>
                              {customFolders.map((f) => (
                                <option key={f.id} value={f.id}>
                                  {f.name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>

                        {isUserOwned && (
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteSavedGame(row.savedItem!.id);
                              setExpandedRowKey(null);
                            }}
                            className="min-h-[34px] px-2.5 rounded-lg xq-btn-secondary text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                            style={{ color: 'var(--xq-eval-red)' }}
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>删除</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {filteredRows.length > visibleLimit && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((n) => n + 20)}
                    className="min-h-[40px] px-5 rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer"
                  >
                    展开更多（剩余 {filteredRows.length - visibleLimit} 局）
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
