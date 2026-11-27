import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowUpDown,
  BookmarkPlus,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  Eraser,
  FileUp,
  FolderOpen,
  GitBranch,
  GraduationCap,
  Loader2,
  Monitor,
  Pencil,
  Play,
  QrCode,
  RotateCcw,
  Swords,
  Trash2,
} from 'lucide-react';
import { getRankForElo } from '../data/rankSystem';
import { recognizeBoardImageToFen } from '../services/backendApi';
import {
  Camp,
  MistakePuzzleItem,
  ParsedBranchPgnResult,
  Piece,
  PieceType,
  ProRepertoireTree,
  SavedGameItem,
  UserPreferences,
  UserProgress,
} from '../types/xiangqi';
import { parseBranchedPgn, SAMPLE_BRANCH_PGN } from '../utils/branchPgn';
import { extractDuelFromTextOrUrl } from '../utils/shareProtocol';
import { playInvalidTapSound, playWoodClackSound, speakXiangqiMove, triggerHapticFeedback } from '../utils/soundEffects';
import {
  applyMoveOnBoard,
  BoardMatrix,
  cloneBoard,
  createEmptyBoard,
  exportPgnText,
  formatChineseMove,
  getLegalMovesForSquare,
  iccsToCoords,
  isCampInCheck,
  isSetupPiecePlacementAllowed,
  parseFen,
  parseImportText,
  PIECE_LABELS,
  PIECE_LIMITS,
  serializeFen,
  STANDARD_FEN,
  validateSetupPosition,
} from '../utils/xiangqiRules';
import { DesktopHandoffPayload } from './DesktopHandoffModal';
import { BoardActionDock, BoardStageHeader } from './ui/BoardStagePrimitives';
import { SegmentedTabs } from './ui/SegmentedTabs';
import { XiangqiBoard } from './XiangqiBoard';

const loadShareChallengeModal = () =>
  import('./ShareChallengeModal').then((m) => ({ default: m.ShareChallengeModal }));

const ShareChallengeModal = lazy(loadShareChallengeModal);

interface StudioWorkspaceProps {
  prefs: UserPreferences;
  progress: UserProgress;
  quickShortcut?: { id: number; target: 'archive' } | null;
  onConsumeQuickShortcut?: () => void;
  onAddMistakes?: (items: MistakePuzzleItem[]) => void;
  onSendToPlay: (payload: {
    baseFen: string;
    movesIccs: string[];
    redName?: string;
    blackName?: string;
    enableAnalysis?: boolean;
    opponentMode?: 'ai' | 'local-pvp';
  }) => void;
  onTransferToStudy?: (payload: {
    baseFen: string;
    movesIccs: string[];
    currentPly?: number;
    flipped?: boolean;
    title?: string;
    redName?: string;
    blackName?: string;
    autoRunReview?: boolean;
    pgnText?: string;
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
  onSaveToRepertoire?: (tree: ProRepertoireTree) => void;
  onRenameSavedGame: (id: string, title: string) => void;
  onDeleteSavedGame: (id: string) => void;
  onOpenDesktopHandoff?: (payload: DesktopHandoffPayload) => void;
  onSyncHandoffProvider?: (getter: () => DesktopHandoffPayload) => void;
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

async function compressBoardImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('无法读取图片文件'));
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      if (!src) {
        reject(new Error('图片内容为空'));
        return;
      }
      const img = new Image();
      img.onerror = () => resolve(src);
      img.onload = () => {
        const maxDim = 1152;
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (w <= 0 || h <= 0) {
          resolve(src);
          return;
        }
        if (w > maxDim || h > maxDim) {
          const scale = maxDim / Math.max(w, h);
          w = Math.round(w * scale);
          h = Math.round(h * scale);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

export const StudioWorkspace: React.FC<StudioWorkspaceProps> = ({
  prefs,
  progress,
  quickShortcut,
  onConsumeQuickShortcut,
  onSendToPlay,
  onTransferToStudy,
  onSaveToArchive,
  onSaveToRepertoire,
  onRenameSavedGame,
  onDeleteSavedGame,
  onOpenDesktopHandoff,
  onSyncHandoffProvider,
}) => {
  const [subTab, setSubTab] = useState<StudioSubTab>('setup');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [visibleArchiveCount, setVisibleArchiveCount] = useState(12);

  useEffect(() => {
    if (subTab === 'archive') {
      setVisibleArchiveCount(12);
    }
  }, [subTab]);

  useEffect(() => {
    if (!quickShortcut) return;
    if (quickShortcut.target === 'archive') {
      setSubTab('archive');
    }
    onConsumeQuickShortcut?.();
  }, [quickShortcut, onConsumeQuickShortcut]);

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

  // 导入导出、含分支谱阅览与约战弹窗状态
  const [importInput, setImportInput] = useState('');
  const [importTitle, setImportTitle] = useState('');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [branchViewerOpen, setBranchViewerOpen] = useState(false);
  const [activeLineIds, setActiveLineIds] = useState<string[]>([]);
  const [studyCursor, setStudyCursor] = useState(0);
  const [studyFlipped, setStudyFlipped] = useState(false);
  const [trialState, setTrialState] = useState<{
    board: BoardMatrix;
    turn: Camp;
    lastMove: { fromRow: number; fromCol: number; toRow: number; toCol: number } | null;
    notations: string[];
  } | null>(null);
  const [trialSelected, setTrialSelected] = useState<{ row: number; col: number } | null>(null);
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
  const visionInputRef = useRef<HTMLInputElement | null>(null);
  const [isRecognizingImage, setIsRecognizingImage] = useState(false);
  const [visionStatus, setVisionStatus] = useState<{
    tone: 'ok' | 'err';
    title: string;
    detail: string;
    fen?: string;
  } | null>(null);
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

  const buildStudioHandoffPayload = useCallback((): DesktopHandoffPayload => {
    const title = importTitle.trim() || `自摆局面 · ${setupTurn === 'red' ? '红先' : '黑先'}`;
    const pgnText = exportPgnText({
      title,
      redName: '红方',
      blackName: '黑方',
      baseFen: setupFen,
      moves: [],
    });
    return {
      title,
      baseFen: setupFen,
      currentFen: setupFen,
      movesIccs: [],
      currentPly: 0,
      flipped,
      redName: '红方',
      blackName: '黑方',
      branchCount: 1,
      annotationCount: 0,
      pgnText,
    };
  }, [importTitle, setupTurn, setupFen, flipped]);

  useEffect(() => {
    onSyncHandoffProvider?.(buildStudioHandoffPayload);
  }, [onSyncHandoffProvider, buildStudioHandoffPayload]);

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

  // 导入解析预览（支持含分支与批注 PGN + 【象棋X·约战令】口令/链接 + FEN）
  const importPreview = useMemo(() => {
    if (!importInput.trim()) return null;
    const duel = extractDuelFromTextOrUrl(importInput);
    let branchStudy: ParsedBranchPgnResult | null = null;
    let parsed: {
      baseFen: string;
      movesIccs: string[];
      title?: string;
      redName?: string;
      blackName?: string;
      error?: string;
    };

    if (duel) {
      parsed = {
        baseFen: duel.fen,
        movesIccs: duel.movesIccs,
        title: duel.title,
        redName: duel.redName,
        blackName: duel.blackName,
      };
    } else {
      const branched = parseBranchedPgn(importInput);
      if (!branched.error) {
        branchStudy = branched;
        parsed = {
          baseFen: branched.baseFen,
          movesIccs: branched.mainLineIds.map((id) => branched.nodes[id]?.iccs).filter(Boolean),
          title: branched.title,
          redName: branched.redName,
          blackName: branched.blackName,
        };
      } else {
        parsed = parseImportText(importInput);
      }
    }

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
      branchStudy,
      chineseMoves,
      pgnOut,
    };
  }, [importInput, importTitle]);

  // 同步当前含分支浏览路径与游标
  useEffect(() => {
    if (importPreview?.ok && importPreview.branchStudy) {
      setActiveLineIds(importPreview.branchStudy.mainLineIds);
      setStudyCursor(0);
      setTrialState(null);
      setTrialSelected(null);
      if (importPreview.branchStudy.totalBranches > 0) {
        setBranchViewerOpen(true);
      }
    } else {
      setActiveLineIds([]);
      setStudyCursor(0);
      setTrialState(null);
      setTrialSelected(null);
    }
  }, [importPreview]);

  const currentStudyView = useMemo(() => {
    if (!importPreview?.ok || !importPreview.branchStudy) return null;
    const study = importPreview.branchStudy;
    const currentNodeId = studyCursor === 0 ? study.rootId : activeLineIds[studyCursor - 1] || study.rootId;
    const currentNode = study.nodes[currentNodeId] || study.nodes[study.rootId];
    if (!currentNode) return null;

    const parsedPos = parseFen(currentNode.fenAfter);
    const parentNode = currentNode.parentId ? study.nodes[currentNode.parentId] : null;
    const lastCoords = currentNode.iccs ? iccsToCoords(currentNode.iccs) : null;

    // 单行变着切换候选：优先展示当前节点之后的可选分支（超过1条时）；否则展示当前步的同级兄弟变着
    let forkParent = currentNode;
    let forkMode: 'next' | 'sibling' = 'next';
    if (currentNode.childrenIds.length <= 1 && parentNode && parentNode.childrenIds.length > 1) {
      forkParent = parentNode;
      forkMode = 'sibling';
    }
    const variationOptions =
      forkParent.childrenIds.length > 1
        ? forkParent.childrenIds
            .map((cid, idx) => {
              const node = study.nodes[cid];
              if (!node) return null;
              const isSelected =
                forkMode === 'sibling' ? cid === currentNode.id : activeLineIds[studyCursor] === cid;
              return {
                id: cid,
                label: idx === 0 ? `主变 · ${node.notation}` : `变${idx} · ${node.notation}`,
                isSelected,
                forkMode,
              };
            })
            .filter((x): x is NonNullable<typeof x> => Boolean(x))
        : [];

    return {
      study,
      currentNode,
      board: parsedPos.board,
      turn: parsedPos.turn,
      lastMove: lastCoords,
      variationOptions,
    };
  }, [importPreview, activeLineIds, studyCursor]);

  const handleSelectStudyVariation = useCallback(
    (nodeId: string, forkMode: 'next' | 'sibling') => {
      if (!importPreview?.ok || !importPreview.branchStudy) return;
      const study = importPreview.branchStudy;
      const prefixCount = forkMode === 'sibling' ? Math.max(0, studyCursor - 1) : studyCursor;
      const nextLine = activeLineIds.slice(0, prefixCount);
      let cursorId: string | undefined = nodeId;
      while (cursorId && study.nodes[cursorId]) {
        nextLine.push(cursorId);
        cursorId = study.nodes[cursorId].childrenIds[0];
      }
      setActiveLineIds(nextLine);
      setStudyCursor(prefixCount + 1);
      setTrialState(null);
      setTrialSelected(null);
    },
    [importPreview, activeLineIds, studyCursor]
  );

  const studyDisplayBoard = trialState ? trialState.board : currentStudyView?.board || setupBoard;
  const studyDisplayTurn = trialState ? trialState.turn : currentStudyView?.turn || 'red';
  const studyDisplayLastMove = trialState ? trialState.lastMove : currentStudyView?.lastMove || null;

  const studyTrialLegalTargets = useMemo(() => {
    if (!branchViewerOpen || !trialSelected) return [];
    const p = studyDisplayBoard[trialSelected.row][trialSelected.col];
    if (!p || p.camp !== studyDisplayTurn) return [];
    return getLegalMovesForSquare(studyDisplayBoard, trialSelected.row, trialSelected.col);
  }, [branchViewerOpen, trialSelected, studyDisplayBoard, studyDisplayTurn]);

  const handleStudySquareClick = useCallback(
    (row: number, col: number) => {
      if (!currentStudyView) return;
      const curBoard = studyDisplayBoard;
      const curTurn = studyDisplayTurn;
      const clicked = curBoard[row][col];

      if (trialSelected) {
        if (trialSelected.row === row && trialSelected.col === col) {
          setTrialSelected(null);
          return;
        }
        if (studyTrialLegalTargets.some((t) => t.toRow === row && t.toCol === col)) {
          const notation = formatChineseMove(curBoard, trialSelected.row, trialSelected.col, row, col);
          const { nextBoard, captured } = applyMoveOnBoard(curBoard, trialSelected.row, trialSelected.col, row, col);
          const nextTurn: Camp = curTurn === 'red' ? 'black' : 'red';
          const inChk = isCampInCheck(nextBoard, nextTurn);
          setTrialState((prev) => ({
            board: nextBoard,
            turn: nextTurn,
            lastMove: { fromRow: trialSelected.row, fromCol: trialSelected.col, toRow: row, toCol: col },
            notations: [...(prev?.notations || []), notation],
          }));
          setTrialSelected(null);
          playWoodClackSound(row, col, { isCapture: !!captured, isCheck: inChk, enabled: prefs.soundEnabled });
          speakXiangqiMove(notation, {
            isCapture: !!captured,
            isCheck: inChk,
            enabled: prefs.voiceEnabled,
          });
          triggerHapticFeedback(inChk ? 'check' : captured ? 'capture' : 'move', prefs.hapticsEnabled);
          return;
        }
      }

      if (clicked && clicked.camp === curTurn) {
        setTrialSelected({ row, col });
      } else {
        setTrialSelected(null);
      }
    },
    [
      currentStudyView,
      studyDisplayBoard,
      studyDisplayTurn,
      trialSelected,
      studyTrialLegalTargets,
      prefs.soundEnabled,
      prefs.voiceEnabled,
      prefs.hapticsEnabled,
    ]
  );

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

  const runVisionRecognition = useCallback(
    async (file: File) => {
      if (isRecognizingImage) return;
      setIsRecognizingImage(true);
      setVisionStatus(null);
      try {
        const compressedDataUrl = await compressBoardImageFile(file);
        const res = await recognizeBoardImageToFen(compressedDataUrl);
        if (!res.ok || !res.fen) {
          playInvalidTapSound(prefs.soundEnabled);
          setVisionStatus({
            tone: 'err',
            title: '识谱未能完成',
            detail: res.message || '请上传清晰完整的十横九纵象棋截图',
          });
          return;
        }

        const parsed = parseFen(res.fen);
        setSetupBoard(parsed.board);
        setSetupTurn(res.activeTurn || parsed.turn);
        setFlipped(Boolean(res.wasFlipped));
        setImportInput(res.fen);
        if (res.title) {
          setImportTitle(res.title);
        }
        setSetupHint(`已自动摆入「${res.title || '识谱残局'}」· 可直接在棋盘微调棋子`);
        setVisionStatus({
          tone: 'ok',
          title: `识谱成功 · ${res.title || '棋盘自动摆局'}`,
          detail: `${res.summary || '已完成 10×9 盘面校验'} · ${
            (res.activeTurn || parsed.turn) === 'red' ? '红先' : '黑先'
          }`,
          fen: res.fen,
        });
        playWoodClackSound(4, 4, { isCapture: false, isCheck: false, enabled: prefs.soundEnabled });
        triggerHapticFeedback('move', prefs.hapticsEnabled);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '读取图片异常';
        setVisionStatus({
          tone: 'err',
          title: '读取截图失败',
          detail: msg,
        });
      } finally {
        setIsRecognizingImage(false);
      }
    },
    [isRecognizingImage, prefs.soundEnabled, prefs.hapticsEnabled]
  );

  const handleVisionFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void runVisionRecognition(file);
    }
    e.target.value = '';
  };

  // 支持直接 Ctrl+V / Cmd+V 粘贴剪贴板中的棋盘截图自动摆局
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void runVisionRecognition(file);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [runVisionRecognition]);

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

  const renderCompactMobileTray = (camp: Camp, extraAction: 'eraser' | 'turn') => (
    <div className="lg:hidden xq-board-stage grid grid-cols-8 gap-1">
      {PIECE_ORDER.map((type) => {
        const count = pieceCounts[camp][type];
        const limit = PIECE_LIMITS[type];
        const remaining = Math.max(0, limit - count);
        const active = selectedTool !== 'eraser' && selectedTool.camp === camp && selectedTool.type === type;
        const isRed = camp === 'red';
        const exhausted = remaining === 0 && type !== 'general';
        return (
          <button
            key={`m-${camp}-${type}`}
            type="button"
            onClick={() => setSelectedTool({ camp, type })}
            className={`min-h-[44px] px-0.5 rounded-lg border flex flex-col items-center justify-center cursor-pointer transition-colors ${
              active ? 'xq-btn-primary' : 'xq-elevated'
            } ${exhausted && !active ? 'opacity-40' : ''}`}
            style={!active ? { borderColor: 'var(--xq-border-subtle)' } : undefined}
          >
            <span
              className="font-serif-sc font-bold text-[15px] leading-none"
              style={{
                color: active
                  ? 'var(--xq-text-on-accent)'
                  : isRed
                  ? 'var(--xq-eval-red)'
                  : 'var(--xq-text-primary)',
              }}
            >
              {PIECE_LABELS[camp][type]}
            </span>
            <span className={`text-[9.5px] font-mono-tabular mt-0.5 leading-none ${active ? 'opacity-90' : 'xq-text-muted'}`}>
              {remaining}
            </span>
          </button>
        );
      })}
      {extraAction === 'eraser' ? (
        <button
          type="button"
          onClick={() => setSelectedTool('eraser')}
          aria-label="移除棋子"
          title="移除棋子"
          className={`min-h-[44px] rounded-lg border flex flex-col items-center justify-center cursor-pointer ${
            selectedTool === 'eraser' ? 'xq-btn-primary' : 'xq-btn-secondary'
          }`}
          style={selectedTool !== 'eraser' ? { borderColor: 'var(--xq-border-subtle)' } : undefined}
        >
          <Eraser className="w-3.5 h-3.5" />
          <span className="text-[9.5px] mt-0.5 leading-none">删</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setSetupTurn((t) => (t === 'red' ? 'black' : 'red'))}
          aria-label="切换先走方"
          title="切换红先/黑先"
          className="min-h-[44px] rounded-lg border xq-btn-secondary flex flex-col items-center justify-center cursor-pointer"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          <span
            className="text-[11px] font-bold leading-none"
            style={{ color: setupTurn === 'red' ? 'var(--xq-eval-red)' : 'var(--xq-text-primary)' }}
          >
            {setupTurn === 'red' ? '红先' : '黑先'}
          </span>
          <span className="text-[9.5px] xq-text-muted mt-0.5 leading-none">⇄</span>
        </button>
      )}
    </div>
  );

  return (
    <div className="w-full min-w-0 flex flex-col gap-2.5 sm:gap-3.5 max-w-6xl mx-auto">
      <input
        ref={visionInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleVisionFileChange}
        className="hidden"
      />

      {/* 顶部单行子导航 + 外显「拍照识谱」入口 */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="min-w-0 flex-1 overflow-x-auto no-scrollbar">
          <SegmentedTabs
            ariaLabel="局面编辑标签切换"
            size="sm"
            value={subTab}
            onChange={setSubTab}
            items={[
              { id: 'setup', label: '摆局' },
              { id: 'import', label: '导入' },
              { id: 'archive', label: `收藏(${progress.savedGames.length})` },
            ]}
          />
        </div>

        <button
          type="button"
          disabled={isRecognizingImage}
          onClick={() => {
            setSubTab('setup');
            visionInputRef.current?.click();
          }}
          className="min-h-[38px] px-2.5 rounded-xl xq-btn-secondary text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-55"
        >
          {isRecognizingImage ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          ) : (
            <Camera className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
          )}
          <span>{isRecognizingImage ? '识谱中…' : '拍照识谱'}</span>
        </button>
      </div>

      {/* 子标签 1：自由摆盘（移动端零滚动上下贴盘棋子托盘，桌面端双栏专业工作台） */}
      {subTab === 'setup' && (
        <div className="w-full min-w-0 flex flex-col lg:grid lg:grid-cols-12 gap-2 lg:gap-4 items-start">
          <div className="w-full min-w-0 lg:col-span-7 flex flex-col gap-1.5">
            {/* 拍照识谱结果提示条 */}
            {visionStatus && (
              <div
                className="xq-board-stage px-3 py-1.5 rounded-xl border xq-elevated text-xs flex items-center justify-between gap-2"
                style={{
                  borderColor: visionStatus.tone === 'ok' ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)',
                  color: visionStatus.tone === 'ok' ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)',
                }}
              >
                <span className="truncate font-medium">
                  {visionStatus.title} · {visionStatus.detail}
                </span>
                <button
                  type="button"
                  onClick={() => setVisionStatus(null)}
                  className="text-[11px] xq-text-muted shrink-0 cursor-pointer"
                >
                  收起
                </button>
              </div>
            )}

            {/* 移动端上盘托盘（黑方 7 子 + 橡皮擦） */}
            {renderCompactMobileTray(flipped ? 'red' : 'black', 'eraser')}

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

            {/* 移动端下盘托盘（红方 7 子 + 红/黑先走切换） */}
            {renderCompactMobileTray(flipped ? 'black' : 'red', 'turn')}

            {/* 移动端单行合法性状态 + 快捷副操作（续战AI / 收藏 / FEN） */}
            <div className="lg:hidden xq-board-stage flex items-center justify-between gap-2 px-1 text-[11.5px]">
              <span
                className="truncate font-medium"
                style={{
                  color: setupValidation.valid ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)',
                }}
              >
                {setupHint
                  ? setupHint
                  : setupValidation.valid
                  ? `局面合法（${setupTurn === 'red' ? '红先' : '黑先'}）`
                  : setupValidation.errors[0]}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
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
                  className="h-[30px] px-2 rounded-lg xq-btn-secondary text-[11px] font-semibold disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  续战AI
                </button>
                <button
                  type="button"
                  disabled={!setupValidation.valid}
                  onClick={() => {
                    onSaveToArchive({
                      title: `自摆局面 · ${setupTurn === 'red' ? '红先' : '黑先'}`,
                      source: 'studio',
                      baseFen: setupFen,
                      movesIccs: [],
                      redName: '自摆·红',
                      blackName: '自摆·黑',
                    });
                    setSetupHint('已存入收藏谱库');
                  }}
                  className="h-[30px] px-2 rounded-lg xq-btn-secondary text-[11px] font-medium disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  收藏
                </button>
                <button
                  type="button"
                  onClick={() => copyText('setup-fen', setupFen)}
                  className="h-[30px] px-2 rounded-lg xq-btn-secondary text-[11px] font-medium cursor-pointer whitespace-nowrap"
                >
                  {copiedKey === 'setup-fen' ? '已复制' : 'FEN'}
                </button>
              </div>
            </div>

            {/* 移动端底部 4 键主操作栏（仅留将帅 · 还原初始 · 左右镜像 · 去拆棋复盘） */}
            <div className="lg:hidden xq-board-stage grid grid-cols-4 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setSetupBoard(createKingsOnlyBoard());
                  setSetupHint('已仅留将帅');
                }}
                className="min-h-[44px] px-1 rounded-xl text-[12px] font-medium xq-btn-secondary whitespace-nowrap cursor-pointer"
              >
                仅留将帅
              </button>
              <button
                type="button"
                onClick={() => {
                  setSetupBoard(parseFen(STANDARD_FEN).board);
                  setSetupTurn('red');
                  setSetupHint('已还原初始开局');
                }}
                className="min-h-[44px] px-1 rounded-xl text-[12px] font-medium xq-btn-secondary whitespace-nowrap cursor-pointer"
              >
                还原初始
              </button>
              <button
                type="button"
                onClick={() => {
                  setSetupBoard((prev) =>
                    prev.map((row, rIdx) =>
                      [...row].reverse().map((cell, cIdx) =>
                        cell ? { ...cell, row: rIdx, col: cIdx } : null
                      )
                    )
                  );
                  setSetupHint('已左右镜像');
                }}
                className="min-h-[44px] px-1 rounded-xl text-[12px] font-medium xq-btn-secondary whitespace-nowrap cursor-pointer"
              >
                左右镜像
              </button>
              <button
                type="button"
                disabled={!setupValidation.valid}
                onClick={() => {
                  if (onTransferToStudy) {
                    onTransferToStudy({
                      baseFen: setupFen,
                      movesIccs: [],
                      flipped,
                      title: '自摆局面拆解',
                      redName: '自摆局面·红',
                      blackName: '自摆局面·黑',
                      autoRunReview: false,
                    });
                  } else {
                    onSendToPlay({
                      baseFen: setupFen,
                      movesIccs: [],
                      redName: '自摆局面·红',
                      blackName: '自摆局面·黑',
                      enableAnalysis: true,
                      opponentMode: 'local-pvp',
                    });
                  }
                }}
                className="min-h-[44px] px-1.5 rounded-xl text-[12px] font-bold xq-btn-primary whitespace-nowrap disabled:opacity-40 cursor-pointer"
              >
                去拆棋 ▶
              </button>
            </div>

            <div className="hidden lg:block text-[11px] xq-text-muted text-center">
              提示：选择右侧棋子后点击棋盘高亮位置放置；点击棋盘上已有棋子可直接移除；按 Ctrl+V 可直接粘贴截图识谱。
            </div>
          </div>

          {/* 桌面端右侧完整子力盘与导出面板 */}
          <aside className="hidden lg:flex w-full min-w-0 lg:col-span-5 flex-col gap-3">
            <div className="rounded-2xl border p-4 xq-surface flex flex-col gap-3" style={{ borderColor: 'var(--xq-border-subtle)' }}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold xq-text-secondary">子力拾取盘</span>
                <button
                  type="button"
                  onClick={() => setSelectedTool('eraser')}
                  className={`min-h-[38px] px-3 rounded-xl text-xs font-medium flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                    selectedTool === 'eraser' ? 'xq-option-selected font-semibold' : 'xq-btn-secondary'
                  }`}
                >
                  <Eraser className="w-3.5 h-3.5 shrink-0" />
                  <span>移除棋子</span>
                </button>
              </div>

              <div>
                <div className="text-[11px] font-medium mb-1" style={{ color: 'var(--xq-eval-red)' }}>
                  红方棋子
                </div>
                {renderPaletteRow('red')}
              </div>

              <div>
                <div className="text-[11px] font-medium xq-text-secondary mb-1">黑方棋子</div>
                {renderPaletteRow('black')}
              </div>

              {setupHint && (
                <div className="text-xs px-3 py-1.5 rounded-xl xq-elevated xq-text-secondary">
                  {setupHint}
                </div>
              )}

              <div className="grid grid-cols-5 gap-1.5 pt-2 border-t" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                <button
                  type="button"
                  onClick={() => {
                    setSetupBoard(createKingsOnlyBoard());
                    setSetupHint('已清空为仅留将帅');
                  }}
                  className="min-h-[42px] px-2 rounded-xl text-xs font-medium xq-btn-secondary whitespace-nowrap cursor-pointer"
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
                  className="min-h-[42px] px-2 rounded-xl text-xs font-medium xq-btn-secondary flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span>还原</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSetupBoard((prev) =>
                      prev.map((row, rIdx) =>
                        [...row].reverse().map((cell, cIdx) =>
                          cell ? { ...cell, row: rIdx, col: cIdx } : null
                        )
                      )
                    );
                    setSetupHint('已执行「左右镜像」对称转换');
                  }}
                  className="min-h-[42px] px-2 rounded-xl text-xs font-medium xq-btn-secondary whitespace-nowrap cursor-pointer"
                >
                  镜像
                </button>
                <button
                  type="button"
                  onClick={() => setFlipped((f) => !f)}
                  className="min-h-[42px] px-2 rounded-xl text-xs font-medium xq-btn-secondary flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <ArrowUpDown className="w-3.5 h-3.5 shrink-0" />
                  <span>翻转</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSetupTurn((t) => (t === 'red' ? 'black' : 'red'))}
                  className="min-h-[42px] px-2 rounded-xl text-xs font-semibold xq-btn-secondary whitespace-nowrap cursor-pointer"
                >
                  {setupTurn === 'red' ? '红先走' : '黑先走'}
                </button>
              </div>
            </div>

            <div className="rounded-2xl border p-4 xq-surface flex flex-col gap-3" style={{ borderColor: 'var(--xq-border-subtle)' }}>
              {setupValidation.valid ? (
                <div className="text-xs font-medium" style={{ color: 'var(--xq-accent-jade)' }}>
                  局面合法 · 可直接推演、续战或电脑续拆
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
                  onClick={() => {
                    if (onTransferToStudy) {
                      onTransferToStudy({
                        baseFen: setupFen,
                        movesIccs: [],
                        flipped,
                        title: '自摆局面拆解',
                        redName: '自摆局面·红',
                        blackName: '自摆局面·黑',
                        autoRunReview: false,
                      });
                    } else {
                      onSendToPlay({
                        baseFen: setupFen,
                        movesIccs: [],
                        redName: '自摆局面·红',
                        blackName: '自摆局面·黑',
                        enableAnalysis: true,
                        opponentMode: 'local-pvp',
                      });
                    }
                  }}
                  className="min-h-[44px] px-3 rounded-xl text-xs font-semibold xq-btn-primary flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-40 cursor-pointer"
                >
                  <Activity className="w-4 h-4 shrink-0" />
                  <span>转入拆棋复盘</span>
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
                  className="min-h-[44px] px-3 rounded-xl text-xs font-semibold xq-btn-secondary flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-40 cursor-pointer"
                >
                  <Swords className="w-4 h-4 shrink-0" />
                  <span>转入实战对弈</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!setupValidation.valid}
                  onClick={() => {
                    if (onOpenDesktopHandoff) {
                      onOpenDesktopHandoff(buildStudioHandoffPayload());
                    } else {
                      setShareTarget({
                        title: '自摆局面',
                        subtitle: `${setupTurn === 'red' ? '红方先走' : '黑方先走'} · 扫码直达拆招`,
                        fen: setupFen,
                        movesIccs: [],
                        redName: '红方',
                        blackName: '黑方',
                        board: setupBoard,
                      });
                    }
                  }}
                  className="min-h-[44px] px-3 rounded-xl text-xs font-semibold xq-btn-secondary flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-40 cursor-pointer"
                >
                  <Monitor className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                  <span>电脑续拆</span>
                </button>
                <button
                  type="button"
                  disabled={!setupValidation.valid}
                  onClick={() => {
                    onSaveToArchive({
                      title: `自摆局面 · ${setupTurn === 'red' ? '红先' : '黑先'}`,
                      source: 'studio',
                      baseFen: setupFen,
                      movesIccs: [],
                      redName: '自摆·红',
                      blackName: '自摆·黑',
                    });
                    setSetupHint('已存入「收藏谱库」');
                  }}
                  className="min-h-[44px] px-3 rounded-xl text-xs font-semibold xq-btn-secondary flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-40 cursor-pointer"
                >
                  <BookmarkPlus className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-jade)' }} />
                  <span>存入收藏</span>
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* 子标签 2：FEN / PGN 导入导出与含分支棋谱浏览 */}
      {subTab === 'import' && (
        <div className="flex flex-col gap-4">
          {/* 含分支棋谱轻量移动端阅览区（单行变着切换 + 棋盘局部试走，无画笔） */}
          {importPreview?.ok && currentStudyView && branchViewerOpen && (
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,540px)_1fr] gap-4 items-start">
              <div className="flex flex-col gap-2.5">
                <BoardStageHeader
                  backLabel="收起棋盘"
                  onBack={() => setBranchViewerOpen(false)}
                  leftExtra={
                    <button
                      type="button"
                      onClick={() => setStudyFlipped((f) => !f)}
                      title="上下翻转棋盘（红黑视角互换）"
                      className="min-h-[44px] px-2.5 rounded-xl xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <ArrowUpDown className="w-3.5 h-3.5 shrink-0" />
                      <span>翻转</span>
                    </button>
                  }
                  title={currentStudyView.study.title || '含分支棋谱阅览'}
                  subtitle={trialState ? '临时试走中' : `第 ${studyCursor} / ${activeLineIds.length} 手`}
                />

                <XiangqiBoard
                  board={studyDisplayBoard}
                  flipped={studyFlipped}
                  craftStyle={prefs.pieceCraft}
                  boardMaterial={prefs.boardMaterial}
                  showCoordinates={prefs.showCoordinates}
                  selectedSquare={trialSelected}
                  legalTargets={studyTrialLegalTargets}
                  lastMove={studyDisplayLastMove}
                  inCheckCamp={isCampInCheck(studyDisplayBoard, studyDisplayTurn) ? studyDisplayTurn : null}
                  onSquareClick={handleStudySquareClick}
                />

                {/* 统一位序拇指步进坞 */}
                <BoardActionDock
                  columns={4}
                  items={[
                    {
                      key: 'start',
                      label: '开局',
                      ariaLabel: '回到开局',
                      icon: <ChevronsLeft className="w-4 h-4 shrink-0" />,
                      disabled: studyCursor === 0 && !trialState,
                      onClick: () => {
                        setTrialState(null);
                        setTrialSelected(null);
                        setStudyCursor(0);
                      },
                    },
                    {
                      key: 'prev',
                      label: '上步',
                      ariaLabel: '上一步',
                      icon: <ChevronLeft className="w-4 h-4 shrink-0" />,
                      disabled: studyCursor === 0 && !trialState,
                      onClick: () => {
                        setTrialState(null);
                        setTrialSelected(null);
                        setStudyCursor((c) => Math.max(0, c - 1));
                      },
                    },
                    {
                      key: 'next',
                      label: '下步',
                      ariaLabel: '下一步',
                      icon: <ChevronRight className="w-4 h-4 shrink-0" />,
                      disabled: studyCursor >= activeLineIds.length,
                      onClick: () => {
                        setTrialState(null);
                        setTrialSelected(null);
                        setStudyCursor((c) => Math.min(activeLineIds.length, c + 1));
                      },
                    },
                    {
                      key: 'end',
                      label: '末尾',
                      ariaLabel: '跳到末尾',
                      icon: <ChevronsRight className="w-4 h-4 shrink-0" />,
                      disabled: studyCursor >= activeLineIds.length,
                      onClick: () => {
                        setTrialState(null);
                        setTrialSelected(null);
                        setStudyCursor(activeLineIds.length);
                      },
                    },
                  ]}
                />

                {/* 单行变着分支切换栏（仅在存在多分支节点出现） */}
                {currentStudyView.variationOptions.length > 1 && (
                  <div className="xq-board-stage flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                    <span className="text-[11px] font-semibold xq-text-muted shrink-0 whitespace-nowrap">
                      变着切换：
                    </span>
                    {currentStudyView.variationOptions.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSelectStudyVariation(opt.id, opt.forkMode)}
                        className={`min-h-[42px] px-3 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                          opt.isSelected ? 'xq-btn-primary font-semibold' : 'xq-btn-secondary'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div
                className="rounded-2xl border p-4 xq-surface flex flex-col gap-3"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold xq-text-secondary">
                    当前路线 · 第 {studyCursor} / {activeLineIds.length} 手
                  </span>
                  {trialState && (
                    <button
                      type="button"
                      onClick={() => {
                        setTrialState(null);
                        setTrialSelected(null);
                      }}
                      className="min-h-[40px] px-2.5 rounded-lg xq-btn-primary text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>回到原谱</span>
                    </button>
                  )}
                </div>

                {trialState ? (
                  <div className="p-3 rounded-xl xq-elevated text-xs xq-text-primary leading-relaxed">
                    <span className="font-semibold mr-1.5" style={{ color: 'var(--xq-accent-gold)' }}>
                      本地临时试走：
                    </span>
                    <span>{trialState.notations.join(' → ')}（不会改动原 PGN 文本）</span>
                  </div>
                ) : currentStudyView.currentNode.comment ? (
                  <div className="p-3 rounded-xl xq-elevated text-xs xq-text-primary leading-relaxed">
                    <span className="font-semibold mr-1.5" style={{ color: 'var(--xq-accent-gold)' }}>
                      着法讲评：
                    </span>
                    <span>{currentStudyView.currentNode.comment}</span>
                  </div>
                ) : (
                  <div className="text-xs xq-text-muted">
                    轻点棋盘棋子可临时局部试走；下方点击任意一步着法即可快速跳转。
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto pt-1">
                  {activeLineIds.map((nid, idx) => {
                    const nd = currentStudyView.study.nodes[nid];
                    if (!nd) return null;
                    const active = studyCursor === idx + 1 && !trialState;
                    const hasAlt = (nd.parentId && (currentStudyView.study.nodes[nd.parentId]?.childrenIds.length || 0) > 1);
                    return (
                      <button
                        key={nid}
                        type="button"
                        onClick={() => {
                          setTrialState(null);
                          setTrialSelected(null);
                          setStudyCursor(idx + 1);
                        }}
                        className={`min-h-[40px] px-2.5 rounded-lg text-xs font-serif-sc cursor-pointer whitespace-nowrap ${
                          active ? 'xq-btn-primary font-semibold' : 'xq-elevated xq-text-primary hover:opacity-85'
                        }`}
                      >
                        {idx + 1}. {nd.notation}
                        {hasAlt ? ' ⎇' : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-7 rounded-2xl border p-4 sm:p-5 xq-surface flex flex-col gap-3" style={{ borderColor: 'var(--xq-border-subtle)' }}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-semibold xq-text-secondary">粘贴 FEN 局面串或含分支中文 PGN</span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setImportInput(SAMPLE_FEN)}
                    className="min-h-[42px] px-3 rounded-xl text-xs font-medium xq-btn-secondary whitespace-nowrap cursor-pointer"
                  >
                    示例 FEN
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportInput(SAMPLE_PGN)}
                    className="min-h-[42px] px-3 rounded-xl text-xs font-medium xq-btn-secondary whitespace-nowrap cursor-pointer"
                  >
                    示例 PGN
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportInput(SAMPLE_BRANCH_PGN)}
                    className="min-h-[42px] px-3 rounded-xl text-xs font-medium xq-btn-secondary flex items-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    <GitBranch className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                    <span>含分支示例</span>
                  </button>
                  <button
                    type="button"
                    disabled={isRecognizingImage}
                    onClick={() => visionInputRef.current?.click()}
                    className="min-h-[42px] px-3 rounded-xl text-xs font-semibold xq-btn-primary flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-55"
                  >
                    {isRecognizingImage ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <Camera className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{isRecognizingImage ? '识谱中…' : '截图识谱'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[42px] px-3 rounded-xl text-xs font-medium xq-btn-secondary flex items-center gap-1 whitespace-nowrap cursor-pointer"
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
                  <input
                    ref={visionInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleVisionFileChange}
                    className="hidden"
                  />
                </div>
              </div>

              <input
                type="text"
                value={importTitle}
                onChange={(e) => setImportTitle(e.target.value)}
                placeholder="棋谱标题（可选，保存至收藏时使用）"
                className="w-full min-h-[42px] px-3 py-2.5 rounded-xl border text-xs xq-elevated xq-text-primary focus:outline-none focus:border-[var(--xq-accent-gold)]"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              />

              <textarea
                value={importInput}
                onChange={(e) => setImportInput(e.target.value)}
                rows={8}
                placeholder="支持桌面端 #share= 直链、含 (变着) 与 {讲评} 的中文纵线 PGN、【象棋X】口令或标准中国象棋 FEN"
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
                  <div className="text-xs font-medium flex items-center justify-between gap-2 flex-wrap" style={{ color: 'var(--xq-accent-jade)' }}>
                    <span>
                      解析成功 · 主变 {importPreview.parsed.movesIccs.length} 手
                      {importPreview.branchStudy && importPreview.branchStudy.totalBranches > 0
                        ? ` · 含 ${importPreview.branchStudy.totalBranches} 条变着`
                        : ''}
                      {importPreview.parsed.redName || importPreview.parsed.blackName
                        ? ` · ${importPreview.parsed.redName || '红方'} vs ${importPreview.parsed.blackName || '黑方'}`
                        : ''}
                    </span>
                    {importPreview.branchStudy && importPreview.branchStudy.mainLineIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setBranchViewerOpen((v) => !v)}
                        className="min-h-[40px] px-2.5 rounded-lg xq-btn-secondary text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <GitBranch className="w-3.5 h-3.5" />
                        <span>{branchViewerOpen ? '隐藏阅览棋盘' : '展开分支棋盘'}</span>
                      </button>
                    )}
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
                    if (onTransferToStudy) {
                      onTransferToStudy({
                        baseFen: importPreview.parsed.baseFen,
                        movesIccs: importPreview.parsed.movesIccs,
                        pgnText: importInput.includes('[') || importInput.includes('(') || importInput.includes('{') ? importInput.trim() : undefined,
                        title: importTitle.trim() || importPreview.parsed.title || '导入棋谱拆解',
                        redName: importPreview.parsed.redName || '红方',
                        blackName: importPreview.parsed.blackName || '黑方',
                        autoRunReview: importPreview.parsed.movesIccs.length >= 2,
                      });
                    } else {
                      onSendToPlay({
                        baseFen: importPreview.parsed.baseFen,
                        movesIccs: importPreview.parsed.movesIccs,
                        redName: importPreview.parsed.redName || '红方',
                        blackName: importPreview.parsed.blackName || '黑方',
                        enableAnalysis: false,
                        opponentMode: 'local-pvp',
                      });
                    }
                  }}
                  className="flex-1 min-h-[44px] px-4 rounded-xl text-xs font-semibold xq-btn-primary flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
                >
                  <Play className="w-4 h-4 shrink-0" />
                  <span>载入拆棋复盘</span>
                </button>
                <button
                  type="button"
                  disabled={!importPreview?.ok}
                  onClick={() => {
                    if (!importPreview?.ok) return;
                    const hasRichPgn =
                      (importPreview.branchStudy?.totalBranches || 0) > 0 || importInput.includes('{');
                    onSaveToArchive({
                      title: importTitle.trim() || importPreview.parsed.title || '导入棋谱',
                      source: 'import',
                      baseFen: importPreview.parsed.baseFen,
                      movesIccs: importPreview.parsed.movesIccs,
                      redName: importPreview.parsed.redName || '红方',
                      blackName: importPreview.parsed.blackName || '黑方',
                      pgnText: hasRichPgn ? importInput.trim() : importPreview.pgnOut,
                    });
                    setSavedNotice('已保存至「我的收藏」');
                    window.setTimeout(() => setSavedNotice(null), 2200);
                  }}
                  className="min-h-[44px] px-4 rounded-xl text-xs font-semibold xq-btn-secondary flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
                >
                  <BookmarkPlus className="w-4 h-4 shrink-0" />
                  <span>保存至收藏</span>
                </button>
                {onSaveToRepertoire && importPreview?.ok && importPreview.branchStudy && importPreview.branchStudy.mainLineIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const title = importTitle.trim() || importPreview.parsed.title || '自建多分支背谱';
                      const branchCount = importPreview.branchStudy?.totalBranches || 0;
                      onSaveToRepertoire({
                        id: `custom-rep-${Date.now()}`,
                        title,
                        subtitle: `${importPreview.parsed.redName || '红方'} vs ${importPreview.parsed.blackName || '黑方'} · 主变 ${importPreview.parsed.movesIccs.length} 手${branchCount > 0 ? ` · ${branchCount + 1} 条路线` : ''}`,
                        category: '自建谱库',
                        recommendedCamp: 'red',
                        difficulty: '进阶',
                        pgnText: importInput.trim(),
                        tags: ['研社导入', branchCount > 0 ? `${branchCount + 1}条分支` : '单线定式'],
                        isCustom: true,
                        createdAt: Date.now(),
                      });
                      setSavedNotice('已存入「开局 · 专业背谱树」，可随时多分支盲练');
                      window.setTimeout(() => setSavedNotice(null), 2600);
                    }}
                    className="min-h-[44px] px-4 rounded-xl text-xs font-semibold xq-btn-secondary flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <GitBranch className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                    <span>存为背谱树</span>
                  </button>
                )}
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
                    className="min-h-[40px] px-3 rounded-xl text-xs xq-btn-secondary flex items-center gap-1 whitespace-nowrap cursor-pointer"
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
        </div>
      )}

      {/* 子标签 3：我的收藏 */}
      {subTab === 'archive' && (
        <div className="flex flex-col gap-3">
          {progress.savedGames.length === 0 ? (
            <div
              className="rounded-2xl border p-8 text-center xq-surface flex flex-col items-center gap-2"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            >
              <FolderOpen className="w-8 h-8 xq-text-muted" />
              <div className="text-sm font-semibold xq-text-primary">暂无收藏棋谱</div>
              <p className="text-xs xq-text-secondary max-w-sm">
                您可以在「对弈」中点击存谱，或在「导入 / 导出」解析棋谱后保存至此，随时离线复盘。
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {progress.savedGames.slice(0, visibleArchiveCount).map((item: SavedGameItem) => {
                const isEditing = editingId === item.id;
                const handleCopyItemPgn = () => {
                  if (item.pgnText && item.pgnText.trim().length > 0) {
                    copyText(`pgn-${item.id}`, item.pgnText.trim());
                    return;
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
                  const pgn = exportPgnText({
                    title: item.title,
                    redName: item.redName,
                    blackName: item.blackName,
                    baseFen: item.baseFen,
                    moves: moveList,
                  });
                  copyText(`pgn-${item.id}`, pgn);
                };

                const hasSubBranches = Boolean(item.pgnText?.includes('('));
                const hasMoveComments = Boolean(item.pgnText?.includes('{'));

                return (
                  <div
                    key={item.id}
                    className="xq-card-virtual rounded-2xl border p-4 xq-surface flex flex-col justify-between gap-3"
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
                            className="min-h-[42px] px-3 rounded-lg xq-btn-primary text-xs font-medium whitespace-nowrap cursor-pointer"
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
                            className="min-w-[42px] min-h-[42px] rounded-lg xq-text-muted hover:text-[var(--xq-text-primary)] flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                      <div className="text-[11px] xq-text-muted mt-1">
                        {item.redName} vs {item.blackName} · {item.movesIccs.length} 步
                        {hasSubBranches ? ' · 含变招分支' : ''}
                        {hasMoveComments ? ' · 含手记批注' : ''}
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
                        onClick={() => {
                          if (onTransferToStudy) {
                            onTransferToStudy({
                              baseFen: item.baseFen,
                              movesIccs: item.movesIccs,
                              pgnText: item.pgnText,
                              title: item.title,
                              redName: item.redName,
                              blackName: item.blackName,
                              autoRunReview: item.movesIccs.length >= 2,
                            });
                          } else {
                            onSendToPlay({
                              baseFen: item.baseFen,
                              movesIccs: item.movesIccs,
                              redName: item.redName,
                              blackName: item.blackName,
                              enableAnalysis: false,
                              opponentMode: 'local-pvp',
                            });
                          }
                        }}
                        className="flex-1 min-h-[44px] px-3 rounded-xl text-xs font-semibold xq-btn-primary flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 shrink-0" />
                        <span>载入拆棋复盘</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyItemPgn}
                        aria-label={`导出 ${item.title} PGN`}
                        className="min-h-[44px] px-2.5 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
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
                        aria-label={`生成 ${item.title} 局面二维码`}
                        className="min-w-[44px] min-h-[44px] rounded-xl xq-btn-secondary flex items-center justify-center cursor-pointer"
                      >
                        <QrCode className="w-4 h-4" style={{ color: 'var(--xq-accent-gold)' }} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSavedGame(item.id)}
                        aria-label={`删除 ${item.title}`}
                        className="min-w-[44px] min-h-[44px] rounded-xl xq-btn-secondary flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" style={{ color: 'var(--xq-eval-red)' }} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {progress.savedGames.length > visibleArchiveCount && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => setVisibleArchiveCount((prev) => prev + 18)}
                className="min-h-[42px] px-5 rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer"
              >
                展开更多收藏棋谱（剩余 {progress.savedGames.length - visibleArchiveCount} 局）
              </button>
            </div>
          )}
        </div>
      )}

      {shareTarget && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}
    </div>
  );
};
