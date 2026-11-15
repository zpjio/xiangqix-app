import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookmarkPlus,
  Check,
  Copy,
  Eraser,
  FileUp,
  FlipVertical,
  FolderOpen,
  Pencil,
  Play,
  QrCode,
  RotateCcw,
  Swords,
  Trash2,
} from 'lucide-react';
import { getRankForElo } from '../data/rankSystem';
import { Camp, Piece, PieceType, SavedGameItem, UserPreferences, UserProgress } from '../types/xiangqi';
import { extractDuelFromTextOrUrl } from '../utils/shareProtocol';
import { playInvalidTapSound, playWoodClackSound, triggerHapticFeedback } from '../utils/soundEffects';
import {
  applyMoveOnBoard,
  BoardMatrix,
  cloneBoard,
  createEmptyBoard,
  exportPgnText,
  formatChineseMove,
  iccsToCoords,
  isSetupPiecePlacementAllowed,
  parseFen,
  parseImportText,
  PIECE_LABELS,
  PIECE_LIMITS,
  serializeFen,
  STANDARD_FEN,
  validateSetupPosition,
} from '../utils/xiangqiRules';
import { ShareChallengeModal } from './ShareChallengeModal';
import { SegmentedTabs } from './ui/SegmentedTabs';
import { XiangqiBoard } from './XiangqiBoard';

interface StudioWorkspaceProps {
  prefs: UserPreferences;
  progress: UserProgress;
  onSendToPlay: (payload: {
    baseFen: string;
    movesIccs: string[];
    redName?: string;
    blackName?: string;
    enableAnalysis?: boolean;
    opponentMode?: 'ai' | 'local-pvp';
  }) => void;
  onSaveToArchive: (item: {
    title: string;
    source: 'studio' | 'import';
    baseFen: string;
    movesIccs: string[];
    redName: string;
    blackName: string;
    pgnText?: string;
  }) => void;
  onRenameSavedGame: (id: string, title: string) => void;
  onDeleteSavedGame: (id: string) => void;
}

type StudioSubTab = 'setup' | 'import' | 'archive';

const PIECE_ORDER: PieceType[] = ['rook', 'horse', 'cannon', 'elephant', 'advisor', 'pawn', 'general'];

const SAMPLE_FEN = '3k5/4a4/4ba3/9/9/9/9/4B4/3R5/4K4 w - - 0 1';
const SAMPLE_PGN = `[Event "古谱精选 · 顺炮直车对横车"]
[Red "红方"]
[Black "黑方"]
[Result "*"]

1. 炮二平五 炮8平5
2. 马二进三 马2进3
3. 车一平二 车1进1
4. 马八进七 车1平6`;

function createKingsOnlyBoard(): BoardMatrix {
  const b = createEmptyBoard();
  b[0][4] = { id: 'setup-black-general', camp: 'black', type: 'general', row: 0, col: 4 };
  b[9][4] = { id: 'setup-red-general', camp: 'red', type: 'general', row: 9, col: 4 };
  return b;
}

export const StudioWorkspace: React.FC<StudioWorkspaceProps> = ({
  prefs,
  progress,
  onSendToPlay,
  onSaveToArchive,
  onRenameSavedGame,
  onDeleteSavedGame,
}) => {
  const [subTab, setSubTab] = useState<StudioSubTab>('setup');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  // 自由摆盘状态
  const [setupBoard, setSetupBoard] = useState<BoardMatrix>(() => parseFen(STANDARD_FEN).board);
  const [setupTurn, setSetupTurn] = useState<Camp>('red');
  const [flipped, setFlipped] = useState(false);
  const [selectedTool, setSelectedTool] = useState<{ camp: Camp; type: PieceType } | 'eraser'>({
    camp: 'red',
    type: 'rook',
  });
  const [setupHint, setSetupHint] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // 导入导出与约战弹窗状态
  const [importInput, setImportInput] = useState('');
  const [importTitle, setImportTitle] = useState('');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [shareTarget, setShareTarget] = useState<{
    title: string;
    subtitle: string;
    fen: string;
    movesIccs: string[];
    redName?: string;
    blackName?: string;
    board: BoardMatrix;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const currentRankName = useMemo(() => getRankForElo(progress.rankProfile.elo).current.name, [progress.rankProfile.elo]);

  const pieceCounts = useMemo(() => {
    const counts: Record<Camp, Record<PieceType, number>> = {
      red: { general: 0, advisor: 0, elephant: 0, horse: 0, rook: 0, cannon: 0, pawn: 0 },
      black: { general: 0, advisor: 0, elephant: 0, horse: 0, rook: 0, cannon: 0, pawn: 0 },
    };
    for (let r = 0; r < 10; r++) {
      for (let c = 0; c < 9; c++) {
        const p = setupBoard[r][c];
        if (p) counts[p.camp][p.type] += 1;
      }
    }
    return counts;
  }, [setupBoard]);

  const setupValidation = useMemo(() => validateSetupPosition(setupBoard, setupTurn), [setupBoard, setupTurn]);
  const setupFen = useMemo(() => serializeFen(setupBoard, setupTurn, 0, 1), [setupBoard, setupTurn]);

  const setupAllowedTargets = useMemo(() => {
    const set = new Set<string>();
    if (selectedTool === 'eraser') return set;
    for (let r = 0; r < 10; r++) {
      for (let c = 0; c < 9; c++) {
        if (isSetupPiecePlacementAllowed(selectedTool.camp, selectedTool.type, r, c).allowed) {
          set.add(`${r},${c}`);
        }
      }
    }
    return set;
  }, [selectedTool]);

  const handleSetupSquareClick = useCallback(
    (row: number, col: number) => {
      const existing = setupBoard[row][col];

      // 点击已有棋子一律移除（如选中橡皮擦或直接点击棋子），简洁直觉
      if (existing) {
        const next = cloneBoard(setupBoard);
        next[row][col] = null;
        setSetupBoard(next);
        setSetupHint(`已移除 ${PIECE_LABELS[existing.camp][existing.type]}`);
        playWoodClackSound(row, col, { isCapture: false, isCheck: false, enabled: prefs.soundEnabled });
        return;
      }

      if (selectedTool === 'eraser') {
        setSetupHint('请点击棋盘上需要移除的棋子');
        return;
      }

      const check = isSetupPiecePlacementAllowed(selectedTool.camp, selectedTool.type, row, col);
      if (!check.allowed) {
        playInvalidTapSound(prefs.soundEnabled);
        triggerHapticFeedback('invalid', prefs.hapticsEnabled);
        setSetupHint(check.reason || '该位置不允许放置此棋子');
        return;
      }

      const next = cloneBoard(setupBoard);
      if (selectedTool.type === 'general') {
        // 如场上已有同方将/帅，自动迁移至新位置
        for (let r = 0; r < 10; r++) {
          for (let c = 0; c < 9; c++) {
            const p = next[r][c];
            if (p && p.camp === selectedTool.camp && p.type === 'general') {
              next[r][c] = null;
            }
          }
        }
      } else {
        const currentCount = pieceCounts[selectedTool.camp][selectedTool.type];
        if (currentCount >= PIECE_LIMITS[selectedTool.type]) {
          playInvalidTapSound(prefs.soundEnabled);
          triggerHapticFeedback('invalid', prefs.hapticsEnabled);
          setSetupHint(
            `${selectedTool.camp === 'red' ? '红方' : '黑方'}${PIECE_LABELS[selectedTool.camp][selectedTool.type]}已达上限 (${PIECE_LIMITS[selectedTool.type]})`
          );
          return;
        }
      }

      const newPiece: Piece = {
        id: `setup-${selectedTool.camp}-${selectedTool.type}-${Date.now()}-${row}-${col}`,
        camp: selectedTool.camp,
        type: selectedTool.type,
        row,
        col,
      };
      next[row][col] = newPiece;
      setSetupBoard(next);
      setSetupHint(null);
      playWoodClackSound(row, col, { isCapture: false, isCheck: false, enabled: prefs.soundEnabled });
      triggerHapticFeedback('move', prefs.hapticsEnabled);
    },
    [setupBoard, selectedTool, pieceCounts, prefs.soundEnabled, prefs.hapticsEnabled]
  );

  const copyText = useCallback(async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // ignore clipboard error
    }
  }, []);

  // 导入解析预览（支持【象棋X·约战令】口令/链接 + FEN + 中文 PGN）
  const importPreview = useMemo(() => {
    if (!importInput.trim()) return null;
    const duel = extractDuelFromTextOrUrl(importInput);
    const parsed = duel
      ? {
          baseFen: duel.fen,
          movesIccs: duel.movesIccs,
          title: duel.title,
          redName: duel.redName,
          blackName: duel.blackName,
        }
      : parseImportText(importInput);
    if ('error' in parsed && parsed.error) return { ok: false as const, error: parsed.error };

    // 生成中文着法序列用于 PGN 导出/预览
    let curBoard = parseFen(parsed.baseFen).board;
    const chineseMoves: { notation: string; iccs: string }[] = [];
    for (const iccs of parsed.movesIccs) {
      const coords = iccsToCoords(iccs);
      if (!coords) break;
      const notation = formatChineseMove(curBoard, coords.fromRow, coords.fromCol, coords.toRow, coords.toCol);
      chineseMoves.push({ notation, iccs });
      curBoard = applyMoveOnBoard(curBoard, coords.fromRow, coords.fromCol, coords.toRow, coords.toCol).nextBoard;
    }

    const pgnOut = exportPgnText({
      title: importTitle.trim() || parsed.title || '导入棋谱',
      redName: parsed.redName || '红方',
      blackName: parsed.blackName || '黑方',
      baseFen: parsed.baseFen,
      moves: chineseMoves,
    });

    return {
      ok: true as const,
      parsed,
      chineseMoves,
      pgnOut,
    };
  }, [importInput, importTitle]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImportInput(reader.result);
        if (!importTitle) {
          setImportTitle(file.name.replace(/\.(fen|pgn|txt)$/i, ''));
        }
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const renderPaletteRow = (camp: Camp) => (
    <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
      {PIECE_ORDER.map((type) => {
        const count = pieceCounts[camp][type];
        const limit = PIECE_LIMITS[type];
        const remaining = Math.max(0, limit - count);
        const active = selectedTool !== 'eraser' && selectedTool.camp === camp && selectedTool.type === type;
        const isRed = camp === 'red';
        const exhausted = remaining === 0 && type !== 'general';
        return (
          <button
            key={`${camp}-${type}`}
            type="button"
            onClick={() => setSelectedTool({ camp, type })}
            className={`min-h-[46px] px-1.5 py-1.5 rounded-xl border flex flex-col items-center justify-center cursor-pointer transition-colors ${
              active ? 'xq-btn-primary' : 'xq-elevated hover:border-[var(--xq-border-strong)]'
            } ${exhausted && !active ? 'opacity-45' : ''}`}
            style={!active ? { borderColor: 'var(--xq-border-subtle)' } : undefined}
          >
            <span
              className="font-serif-sc font-bold text-base leading-none"
              style={{
                color: active ? 'var(--xq-text-on-accent)' : isRed ? 'var(--xq-eval-red)' : 'var(--xq-text-primary)',
              }}
            >
              {PIECE_LABELS[camp][type]}
            </span>
            <span className={`text-[10px] font-mono-tech tabular-nums mt-0.5 ${active ? 'opacity-90' : 'xq-text-muted'}`}>
              余 {remaining}
            </span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="flex flex-col gap-4 max-w-6xl mx-auto">
      {/* 顶部子导航 */}
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-lg sm:text-xl font-bold font-serif-sc xq-text-primary">研盘工坊</h1>
          <p className="text-xs xq-text-secondary mt-0.5">自由摆盘推演 · FEN / PGN 棋谱导入导出 · 本地珍藏库</p>
        </div>

        <div className="overflow-x-auto max-w-full">
          <SegmentedTabs
            ariaLabel="研盘工坊标签切换"
            value={subTab}
            onChange={setSubTab}
            items={[
              { id: 'setup', label: '自由摆盘' },
              { id: 'import', label: '导入 / 导出' },
              { id: 'archive', label: `我的珍藏 (${progress.savedGames.length})` },
            ]}
          />
        </div>
      </div>

      {/* 子标签 1：自由摆盘 */}
      {subTab === 'setup' && (
        <div className="flex flex-col lg:grid lg:grid-cols-12 gap-4 items-start">
          <div className="w-full lg:col-span-7 flex flex-col gap-2">
            <XiangqiBoard
              board={setupBoard}
              flipped={flipped}
              craftStyle={prefs.pieceCraft}
              boardMaterial={prefs.boardMaterial}
              showCoordinates={prefs.showCoordinates}
              selectedSquare={null}
              legalTargets={[]}
              lastMove={null}
              setupMode
              setupAllowedTargets={setupAllowedTargets}
              onSquareClick={handleSetupSquareClick}
            />
            <div className="text-[11px] xq-text-muted text-center">
              提示：选择下方棋子后点击棋盘高亮位置放置；点击棋盘上已有棋子可直接移除。
            </div>
          </div>

          <aside className="w-full lg:col-span-5 flex flex-col gap-3">
            <div className="rounded-2xl border p-4 xq-surface flex flex-col gap-3" style={{ borderColor: 'var(--xq-border-subtle)' }}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold xq-text-secondary">子力拾取盘</span>
                <button
                  type="button"
                  onClick={() => setSelectedTool('eraser')}
                  className={`min-h-[38px] px-3 rounded-xl text-xs font-medium flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                    selectedTool === 'eraser' ? 'xq-btn-primary' : 'xq-btn-secondary'
                  }`}
                >
                  <Eraser className="w-3.5 h-3.5 shrink-0" />
                  <span>移除棋子</span>
                </button>
              </div>

              <div>
                <div className="text-[11px] font-medium mb-1.5" style={{ color: 'var(--xq-eval-red)' }}>
                  红方棋子
                </div>
                {renderPaletteRow('red')}
              </div>

              <div>
                <div className="text-[11px] font-medium xq-text-secondary mb-1.5">黑方棋子</div>
                {renderPaletteRow('black')}
              </div>

              {setupHint && (
                <div className="text-xs px-3 py-2 rounded-xl xq-elevated xq-text-secondary">
                  {setupHint}
                </div>
              )}

              {/* 快捷操作与先手切换 */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-2 border-t" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                <button
                  type="button"
                  onClick={() => {
                    setSetupBoard(createKingsOnlyBoard());
                    setSetupHint('已清空为仅留将帅');
                  }}
                  className="min-h-[40px] px-2 rounded-xl text-xs font-medium xq-btn-secondary whitespace-nowrap cursor-pointer"
                >
                  仅留将帅
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSetupBoard(parseFen(STANDARD_FEN).board);
                    setSetupTurn('red');
                    setSetupHint('已恢复标准开局');
                  }}
                  className="min-h-[40px] px-2 rounded-xl text-xs font-medium xq-btn-secondary flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span>恢复初始</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFlipped((f) => !f)}
                  className="min-h-[40px] px-2 rounded-xl text-xs font-medium xq-btn-secondary flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <FlipVertical className="w-3.5 h-3.5 shrink-0" />
                  <span>翻转</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSetupTurn((t) => (t === 'red' ? 'black' : 'red'))}
                  className="min-h-[40px] px-2 rounded-xl text-xs font-semibold xq-btn-secondary whitespace-nowrap cursor-pointer"
                >
                  {setupTurn === 'red' ? '红方先走' : '黑方先走'}
                </button>
              </div>
            </div>

            {/* 合法性校验 & FEN & 启动入口 */}
            <div className="rounded-2xl border p-4 xq-surface flex flex-col gap-3" style={{ borderColor: 'var(--xq-border-subtle)' }}>
              {setupValidation.valid ? (
                <div className="text-xs font-medium" style={{ color: 'var(--xq-accent-jade)' }}>
                  局面合法 · 可直接送入引擎推演或挑战 AI
                </div>
              ) : (
                <div className="text-xs flex flex-col gap-1" style={{ color: 'var(--xq-eval-red)' }}>
                  {setupValidation.errors.map((err, i) => (
                    <div key={i}>• {err}</div>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2 p-2.5 rounded-xl xq-elevated">
                <code className="flex-1 text-[11px] font-mono-tech xq-text-secondary break-all select-all">{setupFen}</code>
                <button
                  type="button"
                  onClick={() => copyText('setup-fen', setupFen)}
                  aria-label="复制 FEN"
                  className="min-w-[40px] min-h-[40px] rounded-xl xq-btn-secondary flex items-center justify-center shrink-0 cursor-pointer"
                >
                  {copiedKey === 'setup-fen' ? <Check className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-jade)' }} /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!setupValidation.valid}
                  onClick={() =>
                    onSendToPlay({
                      baseFen: setupFen,
                      movesIccs: [],
                      redName: '自摆局面·红',
                      blackName: '自摆局面·黑',
                      enableAnalysis: true,
                      opponentMode: 'local-pvp',
                    })
                  }
                  className="min-h-[44px] px-3 rounded-xl text-xs font-semibold xq-btn-primary flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
                >
                  <Activity className="w-4 h-4 shrink-0" />
                  <span>送入引擎分析</span>
                </button>
                <button
                  type="button"
                  disabled={!setupValidation.valid}
                  onClick={() =>
                    onSendToPlay({
                      baseFen: setupFen,
                      movesIccs: [],
                      redName: '我方',
                      blackName: '象棋X 引擎',
                      enableAnalysis: false,
                      opponentMode: 'ai',
                    })
                  }
                  className="min-h-[44px] px-3 rounded-xl text-xs font-semibold xq-btn-accent flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
                >
                  <Swords className="w-4 h-4 shrink-0" />
                  <span>以此局挑战 AI</span>
                </button>
              </div>
              <button
                type="button"
                disabled={!setupValidation.valid}
                onClick={() =>
                  setShareTarget({
                    title: '研盘自摆约战局',
                    subtitle: `${setupTurn === 'red' ? '红方先走' : '黑方先走'} · 扫码直达拆招`,
                    fen: setupFen,
                    movesIccs: [],
                    redName: '攻擂红方',
                    blackName: '守擂黑方',
                    board: setupBoard,
                  })
                }
                className="w-full min-h-[42px] px-3 rounded-xl text-xs font-semibold xq-btn-secondary flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
              >
                <QrCode className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                <span>生成约战二维码与口令</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* 子标签 2：FEN / PGN 导入导出 */}
      {subTab === 'import' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-7 rounded-2xl border p-4 sm:p-5 xq-surface flex flex-col gap-3" style={{ borderColor: 'var(--xq-border-subtle)' }}>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-semibold xq-text-secondary">粘贴 FEN 局面串或中文 PGN 棋谱</span>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setImportInput(SAMPLE_FEN)}
                  className="min-h-[38px] px-3 rounded-xl text-xs font-medium xq-btn-secondary whitespace-nowrap cursor-pointer"
                >
                  示例 FEN
                </button>
                <button
                  type="button"
                  onClick={() => setImportInput(SAMPLE_PGN)}
                  className="min-h-[38px] px-3 rounded-xl text-xs font-medium xq-btn-secondary whitespace-nowrap cursor-pointer"
                >
                  示例 PGN
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[38px] px-3 rounded-xl text-xs font-medium xq-btn-secondary flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <FileUp className="w-3.5 h-3.5 shrink-0" />
                  <span>上传文件</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".fen,.pgn,.txt"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </div>
            </div>

            <input
              type="text"
              value={importTitle}
              onChange={(e) => setImportTitle(e.target.value)}
              placeholder="棋谱标题（可选，保存至珍藏时使用）"
              className="w-full min-h-[42px] px-3 py-2.5 rounded-xl border text-xs xq-elevated xq-text-primary focus:outline-none focus:border-[var(--xq-accent-gold)]"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            />

            <textarea
              value={importInput}
              onChange={(e) => setImportInput(e.target.value)}
              rows={9}
              placeholder="支持【象棋X·约战令】口令/链接、标准中国象棋 FEN（如 3k5/... w - - 0 1）或中文纵线记谱 PGN（如 1. 炮二平五 炮8平5 ...）"
              className="w-full p-3 rounded-xl border text-xs font-mono-tech xq-elevated xq-text-primary leading-relaxed focus:outline-none focus:border-[var(--xq-accent-gold)]"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            />

            {importPreview && !importPreview.ok && (
              <div className="p-3 rounded-xl text-xs font-medium" style={{ backgroundColor: 'var(--xq-radar-warn-bg)', color: 'var(--xq-eval-red)' }}>
                {importPreview.error}
              </div>
            )}

            {importPreview?.ok && (
              <div className="p-3 rounded-xl xq-elevated flex flex-col gap-2">
                <div className="text-xs font-medium" style={{ color: 'var(--xq-accent-jade)' }}>
                  解析成功 · 共 {importPreview.parsed.movesIccs.length} 步着法
                  {importPreview.parsed.redName || importPreview.parsed.blackName
                    ? ` · ${importPreview.parsed.redName || '红方'} vs ${importPreview.parsed.blackName || '黑方'}`
                    : ''}
                </div>
                {importPreview.chineseMoves.length > 0 && (
                  <div className="text-xs xq-text-secondary leading-relaxed max-h-24 overflow-y-auto">
                    {importPreview.chineseMoves.map((m, i) => `${i % 2 === 0 ? `${Math.floor(i / 2) + 1}. ` : ''}${m.notation}`).join(' ')}
                  </div>
                )}
              </div>
            )}

            {savedNotice && (
              <div className="text-xs font-medium" style={{ color: 'var(--xq-accent-jade)' }}>
                {savedNotice}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button
                type="button"
                disabled={!importPreview?.ok}
                onClick={() => {
                  if (!importPreview?.ok) return;
                  onSendToPlay({
                    baseFen: importPreview.parsed.baseFen,
                    movesIccs: importPreview.parsed.movesIccs,
                    redName: importPreview.parsed.redName || '红方',
                    blackName: importPreview.parsed.blackName || '黑方',
                    enableAnalysis: true,
                    opponentMode: 'local-pvp',
                  });
                }}
                className="flex-1 min-h-[44px] px-4 rounded-xl text-xs font-semibold xq-btn-primary flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
              >
                <Play className="w-4 h-4 shrink-0" />
                <span>载入至对弈/分析</span>
              </button>
              <button
                type="button"
                disabled={!importPreview?.ok}
                onClick={() => {
                  if (!importPreview?.ok) return;
                  onSaveToArchive({
                    title: importTitle.trim() || importPreview.parsed.title || '导入棋谱',
                    source: 'import',
                    baseFen: importPreview.parsed.baseFen,
                    movesIccs: importPreview.parsed.movesIccs,
                    redName: importPreview.parsed.redName || '红方',
                    blackName: importPreview.parsed.blackName || '黑方',
                    pgnText: importPreview.pgnOut,
                  });
                  setSavedNotice('已保存至「我的珍藏」');
                  window.setTimeout(() => setSavedNotice(null), 2200);
                }}
                className="min-h-[44px] px-4 rounded-xl text-xs font-semibold xq-btn-secondary flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
              >
                <BookmarkPlus className="w-4 h-4 shrink-0" />
                <span>保存至珍藏</span>
              </button>
            </div>
          </div>

          <aside className="lg:col-span-5 rounded-2xl border p-4 sm:p-5 xq-surface flex flex-col gap-3" style={{ borderColor: 'var(--xq-border-subtle)' }}>
            <h2 className="text-sm font-bold font-serif-sc xq-text-primary">标准 PGN / FEN 导出预览</h2>
            <p className="text-xs xq-text-secondary leading-relaxed">
              当您在左侧解析棋谱或使用「自由摆盘」生成局面后，可随时一键复制标准 FEN 或中文 PGN 文本。
            </p>
            <div className="p-3 rounded-xl xq-elevated flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold xq-text-secondary">
                  {importPreview?.ok ? '当前导入棋谱 PGN' : '当前摆盘局面 FEN'}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    copyText('export-preview', importPreview?.ok ? importPreview.pgnOut : setupFen)
                  }
                  className="min-h-[36px] px-3 rounded-xl text-xs xq-btn-secondary flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  {copiedKey === 'export-preview' ? <Check className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-jade)' }} /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'export-preview' ? '已复制' : '复制文本'}</span>
                </button>
              </div>
              <pre className="text-[11px] font-mono-tech xq-text-primary whitespace-pre-wrap break-all max-h-60 overflow-y-auto">
                {importPreview?.ok ? importPreview.pgnOut : setupFen}
              </pre>
            </div>
          </aside>
        </div>
      )}

      {/* 子标签 3：我的珍藏 */}
      {subTab === 'archive' && (
        <div className="flex flex-col gap-3">
          {progress.savedGames.length === 0 ? (
            <div
              className="rounded-2xl border p-8 text-center xq-surface flex flex-col items-center gap-2"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            >
              <FolderOpen className="w-8 h-8 xq-text-muted" />
              <div className="text-sm font-semibold xq-text-primary">暂无珍藏棋谱</div>
              <p className="text-xs xq-text-secondary max-w-sm">
                您可以在「对弈」中点击存谱，或在「导入 / 导出」解析棋谱后保存至此，随时离线复盘。
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {progress.savedGames.map((item: SavedGameItem) => {
                const isEditing = editingId === item.id;
                const handleCopyItemPgn = () => {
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
                  const pgn = exportPgnText({
                    title: item.title,
                    redName: item.redName,
                    blackName: item.blackName,
                    baseFen: item.baseFen,
                    moves: moveList,
                  });
                  copyText(`pgn-${item.id}`, pgn);
                };

                return (
                  <div
                    key={item.id}
                    className="rounded-2xl border p-4 xq-surface flex flex-col justify-between gap-3"
                    style={{ borderColor: 'var(--xq-border-subtle)' }}
                  >
                    <div>
                      {isEditing ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={editingTitle}
                            onChange={(e) => setEditingTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && editingTitle.trim()) {
                                onRenameSavedGame(item.id, editingTitle.trim());
                                setEditingId(null);
                              } else if (e.key === 'Escape') {
                                setEditingId(null);
                              }
                            }}
                            autoFocus
                            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border text-xs xq-elevated xq-text-primary focus:outline-none focus:border-[var(--xq-accent-gold)]"
                            style={{ borderColor: 'var(--xq-border-strong)' }}
                          />
                            <button
                            type="button"
                            onClick={() => {
                              if (editingTitle.trim()) {
                                onRenameSavedGame(item.id, editingTitle.trim());
                              }
                              setEditingId(null);
                            }}
                            className="min-h-[36px] px-3 rounded-lg xq-btn-primary text-xs font-medium whitespace-nowrap cursor-pointer"
                          >
                            保存
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-bold font-serif-sc xq-text-primary leading-snug">{item.title}</h3>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(item.id);
                              setEditingTitle(item.title);
                            }}
                            aria-label={`重命名 ${item.title}`}
                            className="min-w-[36px] min-h-[36px] rounded-lg xq-text-muted hover:text-[var(--xq-text-primary)] flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                      <div className="text-[11px] xq-text-muted mt-1">
                        {item.redName} vs {item.blackName} · {item.movesIccs.length} 步
                      </div>
                      <div className="text-[11px] xq-text-muted mt-0.5 tabular-nums">
                        {new Date(item.createdAt).toLocaleString('zh-CN', {
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onSendToPlay({
                            baseFen: item.baseFen,
                            movesIccs: item.movesIccs,
                            redName: item.redName,
                            blackName: item.blackName,
                            enableAnalysis: true,
                            opponentMode: 'local-pvp',
                          })
                        }
                        className="flex-1 min-h-[40px] px-3 rounded-xl text-xs font-semibold xq-btn-primary flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 shrink-0" />
                        <span>载入复盘</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyItemPgn}
                        aria-label={`导出 ${item.title} PGN`}
                        className="min-h-[40px] px-2.5 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                      >
                        {copiedKey === `pgn-${item.id}` ? (
                          <>
                            <Check className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-jade)' }} />
                            <span>已复制</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>PGN</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setShareTarget({
                            title: item.title,
                            subtitle: `${item.redName} vs ${item.blackName} · ${item.movesIccs.length} 手`,
                            fen: item.baseFen,
                            movesIccs: item.movesIccs.slice(0, 24),
                            redName: item.redName,
                            blackName: item.blackName,
                            board: parseFen(item.baseFen).board,
                          })
                        }
                        aria-label={`生成 ${item.title} 约战二维码`}
                        className="min-w-[40px] min-h-[40px] rounded-xl xq-btn-secondary flex items-center justify-center cursor-pointer"
                      >
                        <QrCode className="w-4 h-4" style={{ color: 'var(--xq-accent-gold)' }} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSavedGame(item.id)}
                        aria-label={`删除 ${item.title}`}
                        className="min-w-[40px] min-h-[40px] rounded-xl xq-btn-secondary flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" style={{ color: 'var(--xq-eval-red)' }} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {shareTarget && (
        <ShareChallengeModal
          open
          title={shareTarget.title}
          subtitle={shareTarget.subtitle}
          fen={shareTarget.fen}
          movesIccs={shareTarget.movesIccs}
          redName={shareTarget.redName}
          blackName={shareTarget.blackName}
          board={shareTarget.board}
          boardMaterial={prefs.boardMaterial}
          rankLabel={currentRankName}
          allowMysteryToggle
          onClose={() => setShareTarget(null)}
        />
      )}
    </div>
  );
};
