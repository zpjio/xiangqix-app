import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Award,
  BookMarked,
  BookmarkPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Compass,
  Cpu,
  FlipHorizontal,
  GitBranch,
  GraduationCap,
  ListOrdered,
  Maximize2,
  MessageSquarePlus,
  Monitor,
  MoreHorizontal,
  Play,
  QrCode,
  RotateCcw,
  Sparkles,
  Swords,
  Trash2,
} from 'lucide-react';
import { queryOpeningBookContinuations } from '../data/openingBook';
import { ALL_BUILTIN_REPERTOIRE_TREES } from '../data/proRepertoires';
import { getRankForElo } from '../data/rankSystem';
import {
  AccountSessionState,
  Camp,
  EngineEvaluation,
  MistakePuzzleItem,
  MoveRecord,
  Piece,
  SavedGameItem,
  UserPreferences,
  UserProgress,
} from '../types/xiangqi';
import {
  detectOpeningDeviation,
  restoreStudyBranchesFromPgn,
  serializeStudyBranchesToPgn,
} from '../utils/branchPgn';
import { engineClient, extractMistakeCandidates } from '../utils/engineClient';
import { detectGameHighlights } from '../utils/highlights';
import type { ThreeStepKillFrame } from '../utils/shareCardCanvas';
import { buildDesktopShareUrl } from '../utils/shareProtocol';
import {
  playGuidedSuccessSound,
  playInvalidTapSound,
  playWoodClackSound,
  speakXiangqiMove,
  triggerHapticFeedback,
} from '../utils/soundEffects';
import {
  applyMoveOnBoard,
  BoardMatrix,
  computeCapturedAndMaterial,
  coordsToIccs,
  evaluateBoardEndState,
  formatChineseMove,
  getLegalMovesForSquare,
  iccsToCoords,
  isCampInCheck,
  parseFen,
  serializeFen,
  STANDARD_FEN,
} from '../utils/xiangqiRules';
import { AnalysisPanel } from './AnalysisPanel';
import { CapturedPiecesBar } from './CapturedPiecesBar';
import {
  ChessLibraryPanel,
  LibraryLoadToStudyPayload,
  LibraryShareTarget,
  LibrarySourceTab,
} from './ChessLibraryPanel';
import { DesktopHandoffPayload } from './DesktopHandoffModal';
import { EvalBar } from './EvalBar';
import { BottomSheetModal, SegmentedTabs } from './ui';
import { BoardArrow, XiangqiBoard } from './XiangqiBoard';

const ShareChallengeModal = lazy(() =>
  import('./ShareChallengeModal').then((m) => ({ default: m.ShareChallengeModal }))
);

export interface StudyLoadPayload {
  id: number;
  baseFen: string;
  movesIccs: string[];
  pgnText?: string;
  currentPly?: number;
  flipped?: boolean;
  title?: string;
  redName?: string;
  blackName?: string;
  autoRunReview?: boolean;
}

interface OpeningWorkspaceProps {
  isActive?: boolean;
  prefs: UserPreferences;
  progress: UserProgress;
  accountSession?: AccountSessionState;
  isOnline?: boolean;
  studyLoad?: StudyLoadPayload | null;
  onConsumeStudyLoad?: () => void;
  onJumpToRepertoire?: (payload: {
    repertoireId: string;
    branchIndex: number;
    cursorPly: number;
  }) => void;
  onOpenRepertoireLibrary?: () => void;
  onAddMistakes?: (items: MistakePuzzleItem[]) => void;
  onSaveGame?: (payload: {
    title: string;
    source?: SavedGameItem['source'];
    baseFen: string;
    movesIccs: string[];
    redName: string;
    blackName: string;
    pgnText?: string;
    starred?: boolean;
    cloudCatalogId?: string;
    category?: SavedGameItem['category'];
    event?: string;
    result?: SavedGameItem['result'];
    folderId?: string;
  }) => void;
  onToggleStarSavedGame?: (id: string) => void;
  onRenameSavedGame?: (id: string, title: string) => void;
  onDeleteSavedGame?: (id: string) => void;
  onCreateFolder?: (name: string) => void;
  onDeleteFolder?: (folderId: string) => void;
  onAssignGameFolder?: (gameId: string, folderId: string | undefined) => void;
  onTriggerSync?: () => void;
  onOpenLogin?: () => void;
  onSendToPlay: (payload: {
    baseFen: string;
    movesIccs: string[];
    redName: string;
    blackName: string;
    opponentMode?: 'ai' | 'local-pvp';
    enableAnalysis?: boolean;
  }) => void;
  onOpenDesktopHandoff?: (payload: DesktopHandoffPayload) => void;
  onSyncHandoffProvider?: (getter: () => DesktopHandoffPayload) => void;
}

function reconstructMovesFromIccs(
  baseFen: string,
  movesIccs: string[],
  commentsByPly?: (string | undefined)[]
): MoveRecord[] {
  const initial = parseFen(baseFen);
  let curBoard = initial.board;
  let curTurn = initial.turn;
  const records: MoveRecord[] = [];

  for (let i = 0; i < movesIccs.length; i++) {
    const iccs = movesIccs[i];
    const c = iccsToCoords(iccs);
    if (!c) break;
    const movingPiece = curBoard[c.fromRow]?.[c.fromCol];
    if (!movingPiece) break;

    const notation = formatChineseMove(curBoard, c.fromRow, c.fromCol, c.toRow, c.toCol);
    const { nextBoard, captured } = applyMoveOnBoard(curBoard, c.fromRow, c.fromCol, c.toRow, c.toCol);
    const nextTurn: Camp = curTurn === 'red' ? 'black' : 'red';
    const isCheck = isCampInCheck(nextBoard, nextTurn);
    const fenAfter = serializeFen(nextBoard, nextTurn, Math.floor(i / 2) + 1);

    records.push({
      id: `study-mv-${i + 1}-${iccs}`,
      ply: i + 1,
      camp: curTurn,
      fromRow: c.fromRow,
      fromCol: c.fromCol,
      toRow: c.toRow,
      toCol: c.toCol,
      iccs,
      notation,
      captured,
      isCheck,
      fenAfter,
      comment: commentsByPly?.[i],
    });

    curBoard = nextBoard;
    curTurn = nextTurn;
  }

  return records;
}

function mirrorFenHorizontally(fen: string): string {
  const parsed = parseFen(fen);
  const mirrored: BoardMatrix = parsed.board.map((row) => [...row].reverse());
  return serializeFen(mirrored, parsed.turn, 1);
}

function mirrorIccsHorizontally(iccs: string): string {
  const c = iccsToCoords(iccs);
  if (!c) return iccs;
  return coordsToIccs(c.fromRow, 8 - c.fromCol, c.toRow, 8 - c.toCol);
}

interface StudyBranch {
  id: string;
  label: string;
  forkPly: number;
  moves: MoveRecord[];
}

export const OpeningWorkspace: React.FC<OpeningWorkspaceProps> = ({
  isActive = true,
  prefs,
  progress,
  accountSession,
  isOnline = true,
  studyLoad,
  onConsumeStudyLoad,
  onJumpToRepertoire,
  onOpenRepertoireLibrary,
  onAddMistakes,
  onSaveGame,
  onToggleStarSavedGame,
  onRenameSavedGame,
  onDeleteSavedGame,
  onCreateFolder,
  onDeleteFolder,
  onAssignGameFolder,
  onTriggerSync,
  onOpenLogin,
  onSendToPlay,
  onOpenDesktopHandoff,
  onSyncHandoffProvider,
}) => {
  // 拆棋复盘核心状态（支持无损多分支变着树推演）
  const [studyTitle, setStudyTitle] = useState<string>('自由拆棋与定式推演');
  const [redName, setRedName] = useState<string>('红方');
  const [blackName, setBlackName] = useState<string>('黑方');
  const [baseFen, setBaseFen] = useState<string>(STANDARD_FEN);
  const [branches, setBranches] = useState<StudyBranch[]>(() => [
    { id: 'main', label: '主变原谱', forkPly: 0, moves: [] },
  ]);
  const [activeBranchId, setActiveBranchId] = useState<string>('main');
  const [activePly, setActivePly] = useState<number>(0);
  const [flipped, setFlipped] = useState<boolean>(false);
  const [analysisEnabled, setAnalysisEnabled] = useState<boolean>(true);
  const [selectedSquare, setSelectedSquare] = useState<{ row: number; col: number } | null>(null);

  const activeBranch = useMemo(
    () => branches.find((b) => b.id === activeBranchId) || branches[0],
    [branches, activeBranchId]
  );
  const moves = activeBranch.moves;

  // 引擎实时分析与整局复盘状态
  const [evaluation, setEvaluation] = useState<EngineEvaluation | null>(null);
  const [isEvaluating, setIsEvaluating] = useState<boolean>(false);
  const [isReviewing, setIsReviewing] = useState<boolean>(false);
  const [reviewProgress, setReviewProgress] = useState<{ completed: number; total: number } | null>(null);
  const [noticeText, setNoticeText] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState<boolean>(false);
  const [libraryModal, setLibraryModal] = useState<{ open: boolean; tab: LibrarySourceTab }>({
    open: false,
    tab: 'all',
  });
  const [libraryShareTarget, setLibraryShareTarget] = useState<LibraryShareTarget | null>(null);
  const [exportingKillPoster, setExportingKillPoster] = useState<boolean>(false);
  const [mobileSheetMode, setMobileSheetMode] = useState<'none' | 'analysis' | 'more'>('none');
  const [studyDockTab, setStudyDockTab] = useState<'engine' | 'review' | 'book'>('engine');
  const [commentEditorOpen, setCommentEditorOpen] = useState<boolean>(false);
  const [commentDraft, setCommentDraft] = useState<string>('');
  const ribbonRef = useRef<HTMLDivElement | null>(null);
  const activeRibbonChipRef = useRef<HTMLButtonElement | null>(null);

  const activeMove = activePly > 0 && activePly <= moves.length ? moves[activePly - 1] : null;

  useEffect(() => {
    setCommentDraft(activeMove?.comment || '');
  }, [activeBranchId, activePly, activeMove?.comment]);

  const handleSaveMoveComment = useCallback(
    (nextText: string) => {
      if (activePly <= 0) return;
      const trimmed = nextText.replace(/[{}]/g, ' ').trim();
      setBranches((prev) =>
        prev.map((b) => {
          if (b.id !== activeBranchId) return b;
          return {
            ...b,
            moves: b.moves.map((m, idx) =>
              idx === activePly - 1 ? { ...m, comment: trimmed || undefined } : m
            ),
          };
        })
      );
      setCommentEditorOpen(false);
    },
    [activeBranchId, activePly]
  );

  // 「在此手重练」交互状态（对标桌面版 GameReviewPanel 败着当场重练）
  const [retryMistake, setRetryMistake] = useState<{
    ply: number;
    playedIccs: string;
    playedNotation: string;
    bestMoveIccs: string;
    bestMoveNotation: string;
    status: 'prompt' | 'solved' | 'wrong';
    feedback: string;
  } | null>(null);

  const noticeTimerRef = useRef<number | null>(null);
  const showNotice = useCallback((msg: string) => {
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    setNoticeText(msg);
    noticeTimerRef.current = window.setTimeout(() => {
      setNoticeText(null);
      noticeTimerRef.current = null;
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  // 整局复盘执行函数（写入指定分支）
  const runFullReview = useCallback(
    async (targetBaseFen: string, targetMoves: MoveRecord[], targetBranchId = activeBranchId) => {
      if (targetMoves.length === 0) return;
      setIsReviewing(true);
      setReviewProgress({ completed: 0, total: targetMoves.length });
      try {
        const reviewed = await engineClient.reviewGame(targetBaseFen, targetMoves, (completed, total) => {
          setReviewProgress({ completed, total });
        });
        setBranches((prev) =>
          prev.map((b) => {
            if (b.id !== targetBranchId) return b;
            return {
              ...b,
              moves: reviewed.map((rev, idx) => ({
                ...rev,
                comment: b.moves[idx]?.comment ?? rev.comment,
              })),
            };
          })
        );
        const errs = extractMistakeCandidates(targetBaseFen, reviewed, studyTitle);
        if (errs.length > 0 && onAddMistakes) {
          onAddMistakes(errs);
        }
        setStudyDockTab('review');
        showNotice(
          errs.length > 0
            ? `整局深算完成 · 发现 ${errs.length} 处关键失误（已同步至错题本）`
            : '整局扫描完成 · 双方着法稳健，未见明显大漏'
        );
      } catch {
        showNotice('本地复盘引擎繁忙，请稍后重试');
      } finally {
        setIsReviewing(false);
        setReviewProgress(null);
      }
    },
    [activeBranchId, studyTitle, onAddMistakes, showNotice]
  );

  // 统一棋谱载荷还原（用于外部转入、#share= 直链以及顶部棋谱库一键载入）
  const applyStudyPayload = useCallback(
    (payload: {
      baseFen: string;
      movesIccs: string[];
      pgnText?: string;
      currentPly?: number;
      flipped?: boolean;
      title?: string;
      redName?: string;
      blackName?: string;
      autoRunReview?: boolean;
    }) => {
      const restoredTree = payload.pgnText ? restoreStudyBranchesFromPgn(payload.pgnText) : null;
      const cleanFen = restoredTree?.baseFen || payload.baseFen || STANDARD_FEN;

      let nextBranches: StudyBranch[];
      if (restoredTree && restoredTree.branches.length > 0) {
        nextBranches = restoredTree.branches.map((br) => ({
          id: br.id,
          label: br.label,
          forkPly: br.forkPly,
          moves: reconstructMovesFromIccs(
            cleanFen,
            br.moves.map((m) => m.iccs),
            br.moves.map((m) => m.comment)
          ),
        }));
      } else {
        const reconstructed = reconstructMovesFromIccs(cleanFen, payload.movesIccs || []);
        nextBranches = [{ id: 'main', label: '主变原谱', forkPly: 0, moves: reconstructed }];
      }

      const mainMoves = nextBranches[0]?.moves || [];
      const targetPly =
        typeof payload.currentPly === 'number'
          ? Math.max(0, Math.min(mainMoves.length, payload.currentPly))
          : mainMoves.length;

      setBaseFen(cleanFen);
      setBranches(nextBranches);
      setActiveBranchId(nextBranches[0]?.id || 'main');
      setActivePly(targetPly);
      setFlipped(Boolean(payload.flipped));
      setStudyTitle(
        payload.title ||
          restoredTree?.title ||
          (mainMoves.length > 0 ? '实战复盘与深度拆解' : '自摆局面拆解')
      );
      setRedName(payload.redName || restoredTree?.redName || '红方');
      setBlackName(payload.blackName || restoredTree?.blackName || '黑方');
      setSelectedSquare(null);
      setRetryMistake(null);
      setCommentEditorOpen(false);
      setAnalysisEnabled(true);

      if (payload.autoRunReview !== false && mainMoves.length >= 2) {
        void runFullReview(cleanFen, mainMoves, nextBranches[0]?.id || 'main');
      }
    },
    [runFullReview]
  );

  // 接收来自「实战对弈 / 专项特训 / 局面编辑 / #share= 直链」转入的棋局载荷（支持多分支与批注无损还原）
  const lastStudyLoadIdRef = useRef<number | null>(null);
  useEffect(() => {
    if (!studyLoad || studyLoad.id === lastStudyLoadIdRef.current) return;
    lastStudyLoadIdRef.current = studyLoad.id;
    applyStudyPayload(studyLoad);
    onConsumeStudyLoad?.();
  }, [studyLoad, onConsumeStudyLoad, applyStudyPayload]);

  const handleLoadFromLibrary = useCallback(
    (payload: LibraryLoadToStudyPayload) => {
      applyStudyPayload(payload);
      setLibraryModal((prev) => ({ ...prev, open: false }));
      showNotice(`已载入「${payload.title}」`);
    },
    [applyStudyPayload, showNotice]
  );

  // 计算当前游标手数对应的盘面、轮走方、子力差与终局状态
  const currentPosition = useMemo(() => {
    const initial = parseFen(baseFen);
    if (activePly === 0 || moves.length === 0) {
      const material = computeCapturedAndMaterial(initial.board, []);
      const endState = evaluateBoardEndState(initial.board, initial.turn, 0);
      const inCheckCamp = isCampInCheck(initial.board, initial.turn) ? initial.turn : null;
      return {
        board: initial.board,
        turn: initial.turn,
        fen: baseFen,
        lastMove: null,
        material,
        endState,
        inCheckCamp,
      };
    }
    const targetIdx = Math.min(activePly, moves.length) - 1;
    const targetMove = moves[targetIdx];
    const parsed = parseFen(targetMove.fenAfter);
    const material = computeCapturedAndMaterial(parsed.board, moves.slice(0, targetIdx + 1));
    const endState = evaluateBoardEndState(parsed.board, parsed.turn, 0);
    const inCheckCamp = isCampInCheck(parsed.board, parsed.turn) ? parsed.turn : null;
    return {
      board: parsed.board,
      turn: parsed.turn,
      fen: targetMove.fenAfter,
      lastMove: {
        fromRow: targetMove.fromRow,
        fromCol: targetMove.fromCol,
        toRow: targetMove.toRow,
        toCol: targetMove.toCol,
      },
      material,
      endState,
      inCheckCamp,
    };
  }, [baseFen, moves, activePly]);

  // 实时触发本地引擎分析当前盘面（带 75ms 步进防抖与后台 Tab 休眠保护，确保快速滑谱零卡顿）
  useEffect(() => {
    if (!isActive) return;
    if (!analysisEnabled) {
      setEvaluation(null);
      setIsEvaluating(false);
      return;
    }
    let cancelled = false;
    setIsEvaluating(true);
    const timer = window.setTimeout(() => {
      engineClient
        .analyze(currentPosition.fen, { maxDepth: 4, timeLimitMs: 360, multiPv: 3 })
        .then((res) => {
          if (!cancelled) {
            setEvaluation(res);
            setIsEvaluating(false);
          }
        })
        .catch(() => {
          if (!cancelled) setIsEvaluating(false);
        });
    }, 75);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isActive, analysisEnabled, currentPosition.fen]);

  // 当前已走 ICCS 序列（截至 activePly）
  const activeMovesIccs = useMemo(
    () => moves.slice(0, activePly).map((m) => m.iccs),
    [moves, activePly]
  );

  // 实时定式查询（O(1) 匹配当前盘面开局与下一手定式候选）
  const bookLookup = useMemo(() => {
    if (baseFen !== STANDARD_FEN) {
      return { currentOpening: null, continuations: [] };
    }
    return queryOpeningBookContinuations(activeMovesIccs);
  }, [baseFen, activeMovesIccs]);

  // 自动检测整局开局脱谱点（比对内置 12 套 + 用户自建开局库）
  const allRepertoires = useMemo(
    () => [...(progress.customRepertoires || []), ...ALL_BUILTIN_REPERTOIRE_TREES],
    [progress.customRepertoires]
  );

  const openingDeviation = useMemo(() => {
    if (baseFen !== STANDARD_FEN || moves.length < 3) return null;
    return detectOpeningDeviation({
      baseFen,
      moves,
      repertoires: allRepertoires,
    });
  }, [baseFen, moves, allRepertoires]);

  // 高光时刻与已存错题 ID 集合
  const highlights = useMemo(
    () => detectGameHighlights(moves, currentPosition.endState),
    [moves, currentPosition.endState]
  );

  const savedMistakeIds = useMemo(() => {
    const s = new Set<string>();
    for (const item of progress.mistakeBook || []) {
      s.add(`${item.ply}-${item.badMoveIccs}`);
    }
    return s;
  }, [progress.mistakeBook]);

  const legalTargets = useMemo(() => {
    if (!selectedSquare) return [];
    const p = currentPosition.board[selectedSquare.row]?.[selectedSquare.col];
    if (!p || p.camp !== currentPosition.turn) return [];
    return getLegalMovesForSquare(currentPosition.board, selectedSquare.row, selectedSquare.col);
  }, [selectedSquare, currentPosition.board, currentPosition.turn]);

  // 棋盘箭头：失着即练或停在已复盘失着前一步时，自动双画「实着(红虚线)」与「正着(翠玉绿)」对比；常规拆棋画主变最佳与威胁
  const boardArrows = useMemo<BoardArrow[]>(() => {
    if (retryMistake && retryMistake.status !== 'solved') {
      const list: BoardArrow[] = [];
      if (retryMistake.playedIccs) {
        list.push({
          iccs: retryMistake.playedIccs,
          color: '#A62E28',
          dashed: true,
          label: '实着',
        });
      }
      if (retryMistake.status === 'wrong' && retryMistake.bestMoveIccs) {
        list.push({
          iccs: retryMistake.bestMoveIccs,
          color: '#226E50',
          label: '正着',
        });
      }
      return list;
    }
    const upcomingMove = moves[activePly];
    if (
      upcomingMove &&
      (upcomingMove.quality === 'mistake' || upcomingMove.quality === 'blunder') &&
      upcomingMove.bestMoveIccs &&
      upcomingMove.bestMoveIccs !== upcomingMove.iccs
    ) {
      return [
        {
          iccs: upcomingMove.iccs,
          color: '#A62E28',
          dashed: true,
          label: '实着',
        },
        {
          iccs: upcomingMove.bestMoveIccs,
          color: '#226E50',
          label: '正着',
        },
      ];
    }
    if (!analysisEnabled || !evaluation) return [];
    const list: BoardArrow[] = [];
    if (evaluation.bestMoveIccs) {
      list.push({
        iccs: evaluation.bestMoveIccs,
        color: '#226E50',
        label: '荐',
      });
    }
    if (evaluation.threatMoveIccs) {
      list.push({
        iccs: evaluation.threatMoveIccs,
        color: '#A62E28',
        dashed: true,
        label: '胁',
      });
    }
    return list;
  }, [analysisEnabled, evaluation, retryMistake, moves, activePly]);

  // 自动将着法丝带滚动至当前步居中
  useEffect(() => {
    const chip = activeRibbonChipRef.current;
    if (chip && typeof chip.scrollIntoView === 'function') {
      chip.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [activePly, activeBranchId]);

  // 打包「传桌面深拆」无损载荷并同步给顶栏入口
  const buildHandoffPayload = useCallback((): DesktopHandoffPayload => {
    const resolvedTitle =
      studyTitle === '自由拆棋与定式推演' && bookLookup.currentOpening
        ? `拆棋 · ${bookLookup.currentOpening.name}`
        : studyTitle;
    const annotationCount = branches.reduce(
      (sum, br) => sum + br.moves.filter((m) => Boolean(m.comment && m.comment.trim())).length,
      0
    );
    return {
      title: resolvedTitle,
      baseFen,
      currentFen: currentPosition.fen,
      movesIccs: moves.map((m) => m.iccs),
      currentPly: activePly,
      flipped,
      redName,
      blackName,
      branchCount: branches.length,
      annotationCount,
      pgnText: serializeStudyBranchesToPgn({
        title: resolvedTitle,
        redName,
        blackName,
        baseFen,
        branches,
      }),
    };
  }, [studyTitle, bookLookup.currentOpening, branches, baseFen, currentPosition.fen, moves, activePly, flipped, redName, blackName]);

  useEffect(() => {
    onSyncHandoffProvider?.(buildHandoffPayload);
  }, [onSyncHandoffProvider, buildHandoffPayload]);

  // 在当前盘面执行一步着法（若与主线下一手相同则直接前进一步，否则从当前手数分叉推演）
  const executeMoveIccs = useCallback(
    (iccs: string) => {
      const c = iccsToCoords(iccs);
      if (!c) return;
      const piece = currentPosition.board[c.fromRow]?.[c.fromCol];
      if (!piece || piece.camp !== currentPosition.turn) return;

      // 若正处于「在此手重练」状态，先校验是否走中正着
      if (retryMistake && retryMistake.status !== 'solved') {
        if (iccs === retryMistake.bestMoveIccs) {
          playGuidedSuccessSound(prefs.soundEnabled);
          triggerHapticFeedback('mate', prefs.hapticsEnabled);
          setRetryMistake({
            ...retryMistake,
            status: 'solved',
            feedback: `好棋！成功走出正着「${retryMistake.bestMoveNotation}」，化解了实战中的失误。`,
          });
        } else {
          playInvalidTapSound(prefs.soundEnabled);
          triggerHapticFeedback('invalid', prefs.hapticsEnabled);
          setRetryMistake({
            ...retryMistake,
            status: 'wrong',
            feedback: `此手并非最佳解，提示：请寻找「${retryMistake.bestMoveNotation}」`,
          });
          setSelectedSquare(null);
          return;
        }
      }

      // 如果恰好等于原谱下一手，直接前进游标，保留原谱后续复盘数据
      if (activePly < moves.length && moves[activePly].iccs === iccs) {
        const nextMove = moves[activePly];
        setActivePly(activePly + 1);
        setSelectedSquare(null);
        playWoodClackSound(c.toRow, c.toCol, {
          isCapture: !!nextMove.captured,
          isCheck: nextMove.isCheck,
          enabled: prefs.soundEnabled,
        });
        speakXiangqiMove(nextMove.notation, {
          isCapture: !!nextMove.captured,
          isCheck: nextMove.isCheck,
          enabled: prefs.voiceEnabled,
        });
        triggerHapticFeedback(
          nextMove.isCheck ? 'check' : nextMove.captured ? 'capture' : 'move',
          prefs.hapticsEnabled
        );
        return;
      }

      // 如果处于当前路线末尾，直接续写当前路线；若在半途走出异着，自动无损派生/切换分支变着树，绝不覆盖主线复盘！
      const notation = formatChineseMove(currentPosition.board, c.fromRow, c.fromCol, c.toRow, c.toCol);
      const { nextBoard, captured } = applyMoveOnBoard(
        currentPosition.board,
        c.fromRow,
        c.fromCol,
        c.toRow,
        c.toCol
      );
      const nextTurn: Camp = currentPosition.turn === 'red' ? 'black' : 'red';
      const isCheck = isCampInCheck(nextBoard, nextTurn);
      const nextPly = activePly + 1;
      const fenAfter = serializeFen(nextBoard, nextTurn, Math.floor(nextPly / 2) + 1);

      const newRecord: MoveRecord = {
        id: `study-mv-${Date.now()}-${nextPly}`,
        ply: nextPly,
        camp: currentPosition.turn,
        fromRow: c.fromRow,
        fromCol: c.fromCol,
        toRow: c.toRow,
        toCol: c.toCol,
        iccs,
        notation,
        captured,
        isCheck,
        fenAfter,
      };

      if (activePly === moves.length) {
        setBranches((prev) =>
          prev.map((b) => (b.id === activeBranchId ? { ...b, moves: [...b.moves, newRecord] } : b))
        );
      } else {
        const prefixIccs = moves
          .slice(0, activePly)
          .map((m) => m.iccs)
          .join(',');
        const existingMatch = branches.find((b) => {
          if (b.moves.length <= activePly) return false;
          const bPrefix = b.moves
            .slice(0, activePly)
            .map((m) => m.iccs)
            .join(',');
          return bPrefix === prefixIccs && b.moves[activePly]?.iccs === iccs;
        });

        if (existingMatch) {
          setActiveBranchId(existingMatch.id);
        } else {
          const newBranchId = `var-${Date.now()}`;
          const varIndex = branches.filter((b) => b.id !== 'main').length + 1;
          const newBranch: StudyBranch = {
            id: newBranchId,
            label: `变${varIndex} · 第${nextPly}手${notation}`,
            forkPly: activePly,
            moves: [...moves.slice(0, activePly), newRecord],
          };
          setBranches((prev) => [...prev, newBranch].slice(0, 9));
          setActiveBranchId(newBranchId);
          showNotice(`已从第 ${nextPly} 手新建「${newBranch.label}」，主变原谱完整保留`);
        }
      }

      setActivePly(nextPly);
      setSelectedSquare(null);
      playWoodClackSound(c.toRow, c.toCol, {
        isCapture: !!captured,
        isCheck,
        enabled: prefs.soundEnabled,
      });
      speakXiangqiMove(notation, {
        isCapture: !!captured,
        isCheck,
        enabled: prefs.voiceEnabled,
      });
      triggerHapticFeedback(isCheck ? 'check' : captured ? 'capture' : 'move', prefs.hapticsEnabled);
    },
    [
      currentPosition.board,
      currentPosition.turn,
      activePly,
      moves,
      branches,
      activeBranchId,
      retryMistake,
      prefs.soundEnabled,
      prefs.voiceEnabled,
      prefs.hapticsEnabled,
      showNotice,
    ]
  );

  const canDragStudyPiece = useCallback(
    (piece: Piece) => piece.camp === currentPosition.turn && currentPosition.endState === null,
    [currentPosition.turn, currentPosition.endState]
  );

  const getLegalTargetsForStudyDrag = useCallback(
    (row: number, col: number) => getLegalMovesForSquare(currentPosition.board, row, col),
    [currentPosition.board]
  );

  const handleStudyDropMove = useCallback(
    (fromRow: number, fromCol: number, toRow: number, toCol: number) => {
      executeMoveIccs(coordsToIccs(fromRow, fromCol, toRow, toCol));
    },
    [executeMoveIccs]
  );

  const handleBoardSquareClick = useCallback(
    (row: number, col: number) => {
      const clicked = currentPosition.board[row]?.[col];
      if (selectedSquare) {
        if (selectedSquare.row === row && selectedSquare.col === col) {
          setSelectedSquare(null);
          return;
        }
        if (legalTargets.some((t) => t.toRow === row && t.toCol === col)) {
          executeMoveIccs(coordsToIccs(selectedSquare.row, selectedSquare.col, row, col));
          return;
        }
      }
      if (clicked && clicked.camp === currentPosition.turn) {
        setSelectedSquare({ row, col });
      } else {
        setSelectedSquare(null);
      }
    },
    [currentPosition.board, currentPosition.turn, selectedSquare, legalTargets, executeMoveIccs]
  );

  const handleBoardSwipeStep = useCallback(
    (dir: 'prev' | 'next') => {
      setSelectedSquare(null);
      if (dir === 'prev') {
        setActivePly((p) => Math.max(0, p - 1));
      } else {
        setActivePly((p) => Math.min(moves.length, p + 1));
      }
    },
    [moves.length]
  );

  const handlePromoteCurrentBranch = useCallback(() => {
    if (activeBranchId === 'main') return;
    setBranches((prev) => {
      const current = prev.find((b) => b.id === activeBranchId);
      const oldMain = prev.find((b) => b.id === 'main');
      if (!current || !oldMain) return prev;
      const others = prev.filter((b) => b.id !== activeBranchId && b.id !== 'main');
      const archivedOldMain: StudyBranch = {
        id: `var-prev-${Date.now()}`,
        label: `原谱备份 (${oldMain.moves.length}手)`,
        forkPly: current.forkPly,
        moves: oldMain.moves,
      };
      return [{ id: 'main', label: '主变原谱', forkPly: 0, moves: current.moves }, archivedOldMain, ...others].slice(
        0,
        9
      );
    });
    setActiveBranchId('main');
    showNotice('已将当前推演分支升为主变');
  }, [activeBranchId, showNotice]);

  const handleDeleteCurrentBranch = useCallback(() => {
    if (activeBranchId === 'main') return;
    const fork = activeBranch.forkPly;
    setBranches((prev) => prev.filter((b) => b.id !== activeBranchId));
    setActiveBranchId('main');
    setActivePly((cur) => Math.min(cur, fork));
    setSelectedSquare(null);
    showNotice('已移除该分支并回到分叉点');
  }, [activeBranchId, activeBranch.forkPly, showNotice]);

  // 左右镜像整谱（对标桌面版快捷键 X：将起始局面与全部分支着法左右对称翻转）
  const handleMirrorStudy = useCallback(() => {
    const mirroredBase = mirrorFenHorizontally(baseFen);
    setBaseFen(mirroredBase);
    setBranches((prev) =>
      prev.map((b) => ({
        ...b,
        moves: reconstructMovesFromIccs(
          mirroredBase,
          b.moves.map((m) => mirrorIccsHorizontally(m.iccs)),
          b.moves.map((m) => m.comment)
        ),
      }))
    );
    setSelectedSquare(null);
    setRetryMistake(null);
    showNotice('已执行「左右镜像整谱」对称转换');
  }, [baseFen, showNotice]);

  // 开启败着「在此手重练」
  const handleStartRetryMistake = useCallback((m: MoveRecord) => {
    if (!m.bestMoveIccs) return;
    setActivePly(Math.max(0, m.ply - 1));
    setSelectedSquare(null);
    setRetryMistake({
      ply: m.ply,
      playedIccs: m.iccs,
      playedNotation: m.notation,
      bestMoveIccs: m.bestMoveIccs,
      bestMoveNotation: m.bestMoveNotation || m.bestMoveIccs,
      status: 'prompt',
      feedback: `第 ${m.ply} 手实战走出了「${m.notation}」，请在棋盘上直接走出更优正着！`,
    });
  }, []);

  // 一键「试演正着」：无损创建/切入正着变例分支并自动走出一手正着，主变原谱完整保留
  const handleTryBestMoveVariation = useCallback(
    (m: MoveRecord) => {
      if (!m.bestMoveIccs) return;
      const targetPly = Math.max(0, m.ply - 1);
      const c = iccsToCoords(m.bestMoveIccs);
      if (!c) return;
      const prevFen = targetPly === 0 ? baseFen : moves[targetPly - 1]?.fenAfter || baseFen;
      const parsed = parseFen(prevFen);
      const movingPiece = parsed.board[c.fromRow]?.[c.fromCol];
      if (!movingPiece || movingPiece.camp !== parsed.turn) return;

      const notation = formatChineseMove(parsed.board, c.fromRow, c.fromCol, c.toRow, c.toCol);
      const { nextBoard, captured } = applyMoveOnBoard(parsed.board, c.fromRow, c.fromCol, c.toRow, c.toCol);
      const nextTurn: Camp = parsed.turn === 'red' ? 'black' : 'red';
      const isCheck = isCampInCheck(nextBoard, nextTurn);
      const nextPly = targetPly + 1;
      const fenAfter = serializeFen(nextBoard, nextTurn, Math.floor(nextPly / 2) + 1);

      const prefixIccs = moves
        .slice(0, targetPly)
        .map((mv) => mv.iccs)
        .join(',');
      const existingMatch = branches.find((b) => {
        if (b.moves.length <= targetPly) return false;
        const bPrefix = b.moves
          .slice(0, targetPly)
          .map((mv) => mv.iccs)
          .join(',');
        return bPrefix === prefixIccs && b.moves[targetPly]?.iccs === m.bestMoveIccs;
      });

      if (existingMatch) {
        setActiveBranchId(existingMatch.id);
      } else {
        const newRecord: MoveRecord = {
          id: `study-best-${Date.now()}-${nextPly}`,
          ply: nextPly,
          camp: parsed.turn,
          fromRow: c.fromRow,
          fromCol: c.fromCol,
          toRow: c.toRow,
          toCol: c.toCol,
          iccs: m.bestMoveIccs,
          notation,
          captured,
          isCheck,
          fenAfter,
        };
        const newBranchId = `var-best-${Date.now()}`;
        const newBranch: StudyBranch = {
          id: newBranchId,
          label: `正着 · 第${nextPly}手${notation}`,
          forkPly: targetPly,
          moves: [...moves.slice(0, targetPly), newRecord],
        };
        setBranches((prev) => [...prev, newBranch].slice(0, 9));
        setActiveBranchId(newBranchId);
      }

      setRetryMistake(null);
      setSelectedSquare(null);
      setActivePly(nextPly);
      playWoodClackSound(c.toRow, c.toCol, {
        isCapture: !!captured,
        isCheck,
        enabled: prefs.soundEnabled,
      });
      speakXiangqiMove(notation, {
        isCapture: !!captured,
        isCheck,
        enabled: prefs.voiceEnabled,
      });
      triggerHapticFeedback(isCheck ? 'check' : captured ? 'capture' : 'move', prefs.hapticsEnabled);
      showNotice(`已切入正着变例「${notation}」，可继续拆演或一键切回主变原谱`);
    },
    [baseFen, moves, branches, prefs.soundEnabled, prefs.voiceEnabled, prefs.hapticsEnabled, showNotice]
  );

  // 收入单道或全部错题
  const handleCollectAllMistakes = useCallback(() => {
    if (!onAddMistakes) return;
    const items = extractMistakeCandidates(baseFen, moves, studyTitle);
    if (items.length === 0) {
      showNotice('当前棋谱暂无可收录的关键失误');
      return;
    }
    onAddMistakes(items);
    showNotice(`已将 ${items.length} 道失误收入「专项特训 · 实战错题」`);
  }, [baseFen, moves, studyTitle, onAddMistakes, showNotice]);

  const handleCollectSingleMistake = useCallback(
    (m: MoveRecord) => {
      if (!onAddMistakes || !m.bestMoveIccs) return;
      const prevFen = m.ply <= 1 ? baseFen : moves[m.ply - 2]?.fenAfter || baseFen;
      const item: MistakePuzzleItem = {
        id: `err-${prevFen.split(' ')[0].slice(0, 18)}-${m.ply}-${m.iccs}`,
        title: `${studyTitle} · 第${m.ply}手`,
        createdAt: Date.now(),
        fen: prevFen,
        camp: m.camp,
        ply: m.ply,
        badMoveIccs: m.iccs,
        badMoveNotation: m.notation,
        bestMoveIccs: m.bestMoveIccs,
        bestMoveNotation: m.bestMoveNotation || m.bestMoveIccs,
        lossCp: Math.max(150, -(m.deltaCp ?? 0)),
        coachComment: m.coachComment,
        solved: false,
      };
      onAddMistakes([item]);
      showNotice(`已将第 ${m.ply} 手加入错题本`);
    },
    [baseFen, moves, studyTitle, onAddMistakes, showNotice]
  );

  // 导出三步杀招分解长图
  const handleExportKillPoster = useCallback(async () => {
    if (moves.length < 3 || exportingKillPoster) return;
    setExportingKillPoster(true);
    try {
      const startIdx = Math.max(0, moves.length - 3);
      const slice = moves.slice(startIdx);
      const stepRoles = ['造势引离', '照将逼宫', '一锤定音'];
      const frames: ThreeStepKillFrame[] = slice.map((mv, idx) => {
        const prevFen = mv.ply <= 1 ? baseFen : moves[mv.ply - 2]?.fenAfter || baseFen;
        return {
          stepTitle: stepRoles[idx] || `第 ${idx + 1} 步`,
          notation: mv.notation,
          boardBefore: parseFen(prevFen).board,
          boardAfter: parseFen(mv.fenAfter).board,
          fromRow: mv.fromRow,
          fromCol: mv.fromCol,
          toRow: mv.toRow,
          toCol: mv.toCol,
          camp: mv.camp,
        };
      });
      const qrUrl = buildDesktopShareUrl({
        fen: baseFen,
        movesIccs: moves.map((m) => m.iccs),
        currentPly: moves.length,
        title: studyTitle,
        redName,
        blackName,
      });
      const rankName = getRankForElo(progress.rankProfile.elo).current.name;
      const { shareOrDownloadThreeStepKillPoster } = await import('../utils/shareCardCanvas');
      await shareOrDownloadThreeStepKillPoster({
        title: `${studyTitle} · 三步杀招精解`,
        subtitle: `${redName} vs ${blackName} · 共 ${moves.length} 手`,
        frames,
        flipped,
        boardMaterial: prefs.boardMaterial,
        qrUrl,
        rankName,
      });
    } finally {
      setExportingKillPoster(false);
    }
  }, [
    moves,
    exportingKillPoster,
    baseFen,
    studyTitle,
    redName,
    blackName,
    progress.rankProfile.elo,
    flipped,
    prefs.boardMaterial,
  ]);

  const topCamp: Camp = flipped ? 'red' : 'black';
  const bottomCamp: Camp = flipped ? 'black' : 'red';
  const mistakeList = useMemo(
    () => moves.filter((m) => (m.quality === 'mistake' || m.quality === 'blunder') && m.bestMoveIccs),
    [moves]
  );

  return (
    <div className="w-full min-w-0 flex flex-col gap-2.5 sm:gap-3.5 max-w-6xl mx-auto">
      {noticeText && (
        <div
          className="px-3 py-1.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 xq-elevated"
          style={{ borderColor: 'var(--xq-accent-gold)', color: 'var(--xq-text-primary)' }}
        >
          <span className="truncate">{noticeText}</span>
          <button
            type="button"
            onClick={() => setNoticeText(null)}
            className="text-[11px] xq-text-muted hover:text-[var(--xq-text-primary)] cursor-pointer shrink-0"
          >
            收起
          </button>
        </div>
      )}

      {/* 拆棋与复盘报告（移动端棋盘一屏到底，桌面端双栏常驻） */}
      <div className="w-full min-w-0 grid grid-cols-1 lg:grid-cols-12 gap-3.5 lg:gap-4 items-start">
        {/* 左侧棋盘舞台（7 列） */}
        <div className="lg:col-span-7 min-w-0 flex flex-col gap-1.5 sm:gap-2.5">
            {/* 桌面端紧凑顶栏（电脑续拆已由全局顶栏统一承接，消除重复按钮） */}
            <div className="hidden lg:flex xq-board-stage px-3.5 py-2 rounded-2xl xq-card items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-serif-sc font-bold xq-text-primary truncate">
                  {studyTitle}
                  {bookLookup.currentOpening && (
                    <span className="ml-1.5 text-xs font-normal" style={{ color: 'var(--xq-accent-gold)' }}>
                      · {bookLookup.currentOpening.name}
                    </span>
                  )}
                </div>
                <div className="text-[11px] xq-text-muted font-mono-tabular truncate">
                  {redName} vs {blackName} · 第 {activePly}/{moves.length} 手 ·{' '}
                  {currentPosition.turn === 'red' ? '红先' : '黑先'}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setLibraryModal({ open: true, tab: 'all' })}
                  title="打开棋谱档案库（与桌面端同账号自动同步）"
                  className="min-h-[36px] px-2.5 rounded-lg xq-btn-secondary text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <BookMarked className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                  <span>棋谱库</span>
                </button>

                <button
                  type="button"
                  onClick={() => setAnalysisEnabled((v) => !v)}
                  className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                    analysisEnabled ? 'xq-btn-engine-on font-semibold' : 'xq-btn-secondary'
                  }`}
                >
                  <Cpu className="w-3.5 h-3.5 shrink-0" />
                  <span>{analysisEnabled ? '引擎开' : '引擎关'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleMirrorStudy}
                  title="左右镜像整谱"
                  className="min-h-[36px] px-2.5 rounded-lg xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <FlipHorizontal className="w-3.5 h-3.5" />
                  <span>镜像</span>
                </button>

                <button
                  type="button"
                  onClick={() => setFlipped((f) => !f)}
                  title="上下翻转棋盘"
                  className="min-h-[36px] px-2.5 rounded-lg xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <ArrowUpDown className="w-3.5 h-3.5" />
                  <span>翻转</span>
                </button>
              </div>
            </div>

            {/* 移动端紧凑引擎胜率条 + 顶部一键打开棋谱库 */}
            <div className="lg:hidden xq-board-stage flex items-center gap-1.5 min-h-[32px]">
              <button
                type="button"
                onClick={() => setAnalysisEnabled((v) => !v)}
                className={`h-[30px] px-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1 shrink-0 whitespace-nowrap cursor-pointer ${
                  analysisEnabled ? 'xq-btn-engine-on' : 'xq-btn-secondary'
                }`}
              >
                <Cpu className="w-3.5 h-3.5 shrink-0" />
                <span>{analysisEnabled ? '引擎开' : '引擎关'}</span>
              </button>
              {analysisEnabled ? (
                <div className="flex-1 min-w-0 flex items-center gap-1.5">
                  <span
                    className="text-xs font-bold font-mono-tabular shrink-0"
                    style={{
                      color:
                        (evaluation?.scoreCp ?? 0) >= 0 ? 'var(--xq-eval-red)' : 'var(--xq-text-primary)',
                    }}
                  >
                    {evaluation?.mateIn
                      ? `杀${Math.abs(evaluation.mateIn)}`
                      : `${(evaluation?.scoreCp ?? 0) >= 0 ? '+' : ''}${((evaluation?.scoreCp ?? 0) / 100).toFixed(1)}`}
                  </span>
                  <div
                    className="flex-1 h-2 rounded-full overflow-hidden flex"
                    style={{ backgroundColor: 'var(--xq-eval-black)' }}
                  >
                    <div
                      className="h-full transition-all duration-300"
                      style={{
                        width: `${Math.max(4, Math.min(96, evaluation?.winRateRed ?? 50))}%`,
                        backgroundColor: 'var(--xq-eval-red)',
                      }}
                    />
                  </div>
                  <span className="text-[11px] font-mono-tabular xq-text-muted shrink-0">
                    红{Math.round(evaluation?.winRateRed ?? 50)}%
                  </span>
                </div>
              ) : (
                <span className="flex-1 min-w-0 text-xs xq-text-muted truncate">
                  {bookLookup.currentOpening?.name || studyTitle} · {activePly}/{moves.length}手
                </span>
              )}
              <button
                type="button"
                onClick={() => setLibraryModal({ open: true, tab: 'all' })}
                className="h-[30px] px-2 rounded-lg xq-btn-secondary text-xs font-semibold inline-flex items-center gap-1 shrink-0 whitespace-nowrap cursor-pointer"
              >
                <BookMarked className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                <span>棋谱库</span>
              </button>
            </div>

            {/* 单行可横滑着法时间轴（轻高亮当前手，绝不使用实心主色块避免仿按钮误导） */}
            <div
              ref={ribbonRef}
              className="xq-board-stage flex items-center gap-1 overflow-x-auto no-scrollbar h-[34px] px-1 rounded-xl border xq-surface"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
              aria-label="着法进度条"
            >
              <button
                ref={activePly === 0 ? activeRibbonChipRef : undefined}
                type="button"
                onClick={() => {
                  setSelectedSquare(null);
                  setActivePly(0);
                }}
                className={`h-[26px] px-2 rounded-lg text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  activePly === 0
                    ? 'xq-ribbon-active font-semibold'
                    : 'xq-text-muted hover:bg-[var(--xq-bg-hover)] hover:text-[var(--xq-text-primary)]'
                }`}
              >
                开局
              </button>
              {moves.length === 0 ? (
                <span className="text-xs xq-text-muted px-1.5 whitespace-nowrap">
                  在棋盘走子推演，或点下方算路试走
                </span>
              ) : (
                moves.map((m) => {
                  const isCur = m.ply === activePly;
                  const mark =
                    m.quality === 'brilliant'
                      ? { ch: '妙', color: 'var(--xq-badge-best)' }
                      : m.quality === 'good'
                      ? { ch: '好', color: 'var(--xq-badge-good)' }
                      : m.quality === 'inaccuracy'
                      ? { ch: '缓', color: 'var(--xq-badge-inaccuracy)' }
                      : m.quality === 'mistake'
                      ? { ch: '疑', color: 'var(--xq-badge-mistake)' }
                      : m.quality === 'blunder'
                      ? { ch: '漏', color: 'var(--xq-badge-blunder)' }
                      : null;
                  const roundNo = Math.ceil(m.ply / 2);
                  return (
                    <button
                      key={m.id}
                      ref={isCur ? activeRibbonChipRef : undefined}
                      type="button"
                      onClick={() => {
                        setSelectedSquare(null);
                        setActivePly(m.ply);
                      }}
                      className={`h-[26px] px-2 rounded-lg text-xs whitespace-nowrap shrink-0 inline-flex items-center gap-1 cursor-pointer transition-colors ${
                        isCur
                          ? 'xq-ribbon-active font-bold'
                          : 'xq-text-secondary hover:bg-[var(--xq-bg-hover)] hover:text-[var(--xq-text-primary)]'
                      }`}
                    >
                      {m.camp === 'red' && (
                        <span className="text-[11px] font-mono-tabular xq-text-muted">
                          {roundNo}.
                        </span>
                      )}
                      <span className="font-serif-sc">{m.notation}</span>
                      {mark && (
                        <span
                          className="text-[11px] font-bold"
                          style={{ color: mark.color }}
                        >
                          {mark.ch}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {/* 败着「在此手重练」交互提示条 */}
            {retryMistake && (
              <div
                className="xq-board-stage px-3 py-2 rounded-xl border xq-elevated flex items-center justify-between gap-2 flex-wrap"
                style={{
                  borderColor:
                    retryMistake.status === 'solved' ? 'var(--xq-accent-jade)' : 'var(--xq-accent-gold)',
                }}
              >
                <div className="min-w-0 text-xs leading-snug flex-1">
                  <div className="font-semibold xq-text-primary flex items-center gap-1.5">
                    <GraduationCap className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                    <span>失着即练 · 第 {retryMistake.ply} 手</span>
                  </div>
                  <div
                    className="mt-0.5 truncate"
                    style={{
                      color:
                        retryMistake.status === 'solved'
                          ? 'var(--xq-accent-jade)'
                          : 'var(--xq-text-secondary)',
                    }}
                  >
                    {retryMistake.feedback}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {retryMistake.status !== 'solved' && (
                    <button
                      type="button"
                      onClick={() => executeMoveIccs(retryMistake.bestMoveIccs)}
                      className="min-h-[36px] px-2.5 rounded-lg xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap"
                    >
                      看正着
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setRetryMistake(null)}
                    className="min-h-[36px] px-2.5 rounded-lg xq-btn-primary text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    {retryMistake.status === 'solved' ? '完成' : '退出'}
                  </button>
                </div>
              </div>
            )}

            {/* 桌面端胜率条 */}
            {analysisEnabled && (
              <div className="hidden lg:block">
                <EvalBar
                  winRateRed={evaluation?.winRateRed ?? 50}
                  scoreCp={evaluation?.scoreCp ?? 0}
                  mateIn={evaluation?.mateIn}
                  depth={evaluation?.depth}
                  isEvaluating={isEvaluating}
                  flipped={flipped}
                />
              </div>
            )}

            {/* 棋盘主体（支持拖拽放大镜与横向滑动步进） */}
            <XiangqiBoard
              board={currentPosition.board}
              flipped={flipped}
              themeId={prefs.boardThemeId}
              fontScheme={prefs.fontScheme}
              effectsLevel="light"
              soundEnabled={prefs.soundEnabled}
              craftStyle={prefs.pieceCraft}
              boardMaterial={prefs.boardMaterial}
              showCoordinates={prefs.showCoordinates}
              selectedSquare={selectedSquare}
              legalTargets={legalTargets}
              lastMove={currentPosition.lastMove}
              inCheckCamp={currentPosition.inCheckCamp}
              arrows={boardArrows}
              canDragPiece={canDragStudyPiece}
              getLegalTargetsForDrag={getLegalTargetsForStudyDrag}
              onDropMove={handleStudyDropMove}
              onSquareClick={handleBoardSquareClick}
              onSwipeStep={handleBoardSwipeStep}
            />

            {/* 多分支变着树切换栏（仅存在分支时出现，紧贴棋盘下方） */}
            {branches.length > 1 && (
              <div
                className="xq-board-stage px-2.5 py-1.5 rounded-xl xq-card flex items-center justify-between gap-1.5"
                style={{ borderColor: 'var(--xq-accent-gold)' }}
              >
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar flex-1 min-w-0">
                  <GitBranch className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                  {branches.map((b) => {
                    const isActive = b.id === activeBranchId;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          setActiveBranchId(b.id);
                          setActivePly((cur) => Math.min(cur, b.moves.length));
                          setSelectedSquare(null);
                        }}
                        className={`min-h-[34px] px-2.5 rounded-lg text-xs font-serif-sc whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                          isActive ? 'xq-option-selected font-semibold' : 'xq-surface xq-text-secondary'
                        }`}
                      >
                        {b.label} ({b.moves.length})
                      </button>
                    );
                  })}
                </div>
                {activeBranchId !== 'main' && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const mainBr = branches.find((b) => b.id === 'main');
                        setActiveBranchId('main');
                        if (mainBr) setActivePly((cur) => Math.min(cur, mainBr.moves.length));
                        setSelectedSquare(null);
                      }}
                      className="min-h-[34px] px-2.5 rounded-lg xq-btn-secondary text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                    >
                      回主变
                    </button>
                    <button
                      type="button"
                      onClick={handlePromoteCurrentBranch}
                      className="min-h-[34px] px-2 rounded-lg xq-btn-secondary text-[11px] font-medium whitespace-nowrap cursor-pointer"
                    >
                      升主
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteCurrentBranch}
                      aria-label="删除当前分支"
                      className="min-w-[34px] min-h-[34px] rounded-lg xq-btn-secondary flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" style={{ color: 'var(--xq-eval-red)' }} />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* 桌面端按需展示子力差条（仅产生吃子时显现，开局保持零视觉冗余） */}
            {currentPosition.material.capturedByRed.length + currentPosition.material.capturedByBlack.length > 0 && (
              <div className="hidden lg:block">
                <CapturedPiecesBar
                  capturedByTop={
                    topCamp === 'red'
                      ? currentPosition.material.capturedByRed
                      : currentPosition.material.capturedByBlack
                  }
                  capturedByBottom={
                    bottomCamp === 'red'
                      ? currentPosition.material.capturedByRed
                      : currentPosition.material.capturedByBlack
                  }
                  topCamp={topCamp}
                  netRedAdvantage={currentPosition.material.netRedAdvantage}
                  openingName={bookLookup.currentOpening?.name}
                  analysisEnabled={analysisEnabled}
                />
              </div>
            )}

            {/* 当手手写批注条 */}
            {activeMove && (commentEditorOpen || activeMove.comment) && (
              <div
                className="xq-board-stage px-2.5 py-1.5 rounded-xl border xq-surface flex items-center justify-between gap-2 text-xs"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                {commentEditorOpen ? (
                  <>
                    <span className="font-mono-tabular xq-text-muted shrink-0">
                      #{activeMove.ply} {activeMove.notation}
                    </span>
                    <input
                      type="text"
                      value={commentDraft}
                      onChange={(e) => setCommentDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveMoveComment(commentDraft);
                        else if (e.key === 'Escape') setCommentEditorOpen(false);
                      }}
                      placeholder="输入此手心得、飞刀要点或复盘手记…"
                      maxLength={120}
                      autoFocus
                      className="flex-1 min-w-0 px-2.5 py-1 rounded-lg border xq-elevated xq-text-primary text-xs focus:outline-none focus:border-[var(--xq-accent-gold)]"
                      style={{ borderColor: 'var(--xq-border-strong)' }}
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveMoveComment(commentDraft)}
                      className="min-h-[38px] px-2.5 rounded-lg xq-btn-primary text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>保存</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCommentDraft(activeMove.comment || '');
                        setCommentEditorOpen(false);
                      }}
                      className="min-h-[38px] px-2 rounded-lg xq-btn-secondary text-[11px] font-medium cursor-pointer whitespace-nowrap shrink-0"
                    >
                      取消
                    </button>
                  </>
                ) : (
                  <>
                    <div className="min-w-0 flex-1 truncate xq-text-primary">
                      <span className="xq-text-muted font-mono-tabular">#{activeMove.ply} 批注 · </span>
                      <span>{activeMove.comment}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCommentDraft(activeMove.comment || '');
                        setCommentEditorOpen(true);
                      }}
                      className="min-h-[34px] px-2.5 rounded-lg xq-btn-secondary text-[11px] font-medium cursor-pointer whitespace-nowrap shrink-0"
                    >
                      编辑
                    </button>
                  </>
                )}
              </div>
            )}

            {/* 移动端极简单行实时主变/失着摘要条（点击展开统一 3-Tab 分析抽屉，释放棋盘垂直空间） */}
            <div
              className="lg:hidden xq-board-stage min-h-[40px] px-2.5 py-1.5 rounded-xl border xq-elevated flex items-center justify-between gap-2"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            >
              <button
                type="button"
                onClick={() => {
                  const firstPv = evaluation?.pvs?.[0]?.movesIccs?.[0];
                  if (analysisEnabled && firstPv) {
                    executeMoveIccs(firstPv);
                  } else {
                    setMobileSheetMode('analysis');
                  }
                }}
                className="flex-1 min-w-0 text-left flex items-center gap-2 cursor-pointer"
              >
                {!analysisEnabled ? (
                  <span className="text-xs xq-text-muted truncate">引擎已关闭 · 点击查看分析</span>
                ) : evaluation?.pvs?.[0] ? (
                  <>
                    <span
                      className="text-xs font-mono-tabular font-bold shrink-0"
                      style={{
                        color:
                          evaluation.pvs[0].scoreCp >= 0 ? 'var(--xq-eval-red)' : 'var(--xq-text-secondary)',
                      }}
                    >
                      {evaluation.pvs[0].scoreCp >= 0 ? '+' : ''}
                      {(evaluation.pvs[0].scoreCp / 100).toFixed(1)}
                    </span>
                    <span className="text-xs font-serif-sc xq-text-primary truncate">
                      {evaluation.pvs[0].movesNotation.slice(0, 5).join(' ')}
                    </span>
                  </>
                ) : (
                  <span className="text-xs xq-text-muted truncate">
                    {isEvaluating
                      ? '正在计算…'
                      : bookLookup.currentOpening?.name || '点击查看算路与复盘'}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (mistakeList.length > 0) setStudyDockTab('review');
                  setMobileSheetMode('analysis');
                }}
                className="min-h-[32px] px-2.5 rounded-lg xq-btn-secondary text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5 shrink-0" />
                <span>{mistakeList.length > 0 ? `失着 ${mistakeList.length}` : '算路/复盘'}</span>
              </button>
            </div>

            {/* 移动端舒展 4 键拇指栏（≥46px：上步 · 下步 · 失着即练/复盘 · 更多） */}
            <div className="lg:hidden xq-board-stage grid grid-cols-4 gap-1.5">
              <button
                type="button"
                disabled={activePly === 0}
                onClick={() => {
                  setSelectedSquare(null);
                  setActivePly((p) => Math.max(0, p - 1));
                }}
                className="min-h-[46px] rounded-xl xq-btn-secondary flex items-center justify-center gap-1 text-[12.5px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
              >
                <ChevronLeft className="w-4 h-4 shrink-0" />
                <span>上步</span>
              </button>
              <button
                type="button"
                disabled={activePly >= moves.length}
                onClick={() => {
                  setSelectedSquare(null);
                  setActivePly((p) => Math.min(moves.length, p + 1));
                }}
                className="min-h-[46px] rounded-xl xq-btn-secondary flex items-center justify-center gap-1 text-[12.5px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
              >
                <span>下步</span>
                <ChevronRight className="w-4 h-4 shrink-0" />
              </button>
              <button
                type="button"
                disabled={isReviewing || (moves.length === 0 && !evaluation?.bestMoveIccs)}
                onClick={() => {
                  if (mistakeList.length > 0) {
                    handleStartRetryMistake(mistakeList[0]);
                  } else if (moves.length >= 2) {
                    void runFullReview(baseFen, moves);
                  } else if (evaluation?.bestMoveIccs) {
                    executeMoveIccs(evaluation.bestMoveIccs);
                  }
                }}
                className="min-h-[46px] rounded-xl xq-btn-primary flex items-center justify-center gap-1 text-[12.5px] font-bold whitespace-nowrap cursor-pointer disabled:opacity-40"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {isReviewing
                    ? '复盘中'
                    : mistakeList.length > 0
                    ? '失着即练'
                    : moves.length >= 2
                    ? '全盘复盘'
                    : '走主变'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setMobileSheetMode('more')}
                className="min-h-[46px] rounded-xl xq-btn-secondary flex items-center justify-center gap-1 text-[12.5px] font-semibold whitespace-nowrap cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4 shrink-0" />
                <span>更多</span>
              </button>
            </div>

            {/* 桌面端单排 6 键主操作栏（收拢二级低频动作至「更多」面板，消除双排工具栏压迫感） */}
            <div className="hidden lg:grid xq-board-stage grid-cols-6 gap-1.5">
              <button
                type="button"
                disabled={activePly === 0}
                onClick={() => {
                  setSelectedSquare(null);
                  setActivePly(0);
                }}
                className="min-h-[46px] rounded-xl xq-btn-secondary flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
              >
                <ChevronsLeft className="w-4 h-4" />
                <span>开局</span>
              </button>
              <button
                type="button"
                disabled={activePly === 0}
                onClick={() => {
                  setSelectedSquare(null);
                  setActivePly((p) => Math.max(0, p - 1));
                }}
                className="min-h-[46px] rounded-xl xq-btn-secondary flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>上步</span>
              </button>
              <button
                type="button"
                disabled={activePly >= moves.length}
                onClick={() => {
                  setSelectedSquare(null);
                  setActivePly((p) => Math.min(moves.length, p + 1));
                }}
                className="min-h-[46px] rounded-xl xq-btn-secondary flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
              >
                <ChevronRight className="w-4 h-4" />
                <span>下步</span>
              </button>
              <button
                type="button"
                disabled={activePly >= moves.length}
                onClick={() => {
                  setSelectedSquare(null);
                  setActivePly(moves.length);
                }}
                className="min-h-[46px] rounded-xl xq-btn-secondary flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
              >
                <ChevronsRight className="w-4 h-4" />
                <span>末尾</span>
              </button>
              <button
                type="button"
                disabled={moves.length === 0 || isReviewing}
                onClick={() => void runFullReview(baseFen, moves)}
                className="min-h-[46px] rounded-xl xq-btn-primary flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-40"
              >
                <Sparkles className="w-4 h-4" />
                <span>{isReviewing ? '扫描中' : '全盘复盘'}</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileSheetMode('more')}
                className="min-h-[46px] rounded-xl xq-btn-secondary flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium whitespace-nowrap cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4" />
                <span>更多</span>
              </button>
            </div>
          </div>

          {/* 桌面端右侧单一聚合分析舱（统一 算路 / 复盘 / 定式 三段切换，消除多卡纵向堆叠） */}
          <aside className="hidden lg:flex lg:col-span-5 min-w-0 flex-col">
            <div className="rounded-2xl p-4 xq-card flex flex-col gap-3.5">
              <SegmentedTabs
                fullWidth
                ariaLabel="拆棋复盘工作舱切换"
                value={studyDockTab}
                onChange={setStudyDockTab}
                items={[
                  { id: 'engine', label: '算路' },
                  {
                    id: 'review',
                    label: mistakeList.length > 0 ? `复盘 (${mistakeList.length})` : '复盘',
                  },
                  {
                    id: 'book',
                    label:
                      bookLookup.continuations.length > 0
                        ? `定式 (${bookLookup.continuations.length})`
                        : '定式',
                  },
                ]}
              />

              {studyDockTab !== 'book' ? (
                <AnalysisPanel
                  moves={moves}
                  activePly={activePly}
                  evaluation={evaluation}
                  analysisEnabled={analysisEnabled}
                  isEvaluating={isEvaluating}
                  isReviewing={isReviewing}
                  reviewProgress={reviewProgress}
                  savedMistakeIds={savedMistakeIds}
                  highlights={highlights}
                  controlledTab={studyDockTab}
                  hideInternalTabs
                  showMovesInEngine
                  reviewTopSlot={
                    mistakeList.length > 0 ? (
                      <div className="p-3 rounded-xl xq-elevated flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold font-serif-sc xq-text-primary flex items-center gap-1.5">
                            <GraduationCap
                              className="w-4 h-4 shrink-0"
                              style={{ color: 'var(--xq-accent-gold)' }}
                            />
                            <span>败着当场重练 ({mistakeList.length})</span>
                          </span>
                          <button
                            type="button"
                            onClick={handleCollectAllMistakes}
                            className="min-h-[32px] px-2.5 rounded-lg xq-btn-secondary text-[11px] font-medium cursor-pointer whitespace-nowrap"
                          >
                            全收错题本
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {mistakeList.slice(0, 6).map((m) => {
                            const isRetryingThis = retryMistake?.ply === m.ply;
                            return (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => handleStartRetryMistake(m)}
                                className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                                  isRetryingThis
                                    ? 'xq-btn-primary font-semibold'
                                    : 'xq-surface xq-text-primary hover:bg-[var(--xq-bg-hover)]'
                                }`}
                              >
                                <span className="font-mono-tabular">第{m.ply}手</span>
                                <span className="font-serif-sc">{m.notation}</span>
                                <span style={{ color: isRetryingThis ? 'inherit' : 'var(--xq-eval-red)' }}>
                                  · 重练
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : null
                  }
                  onSelectPly={(ply) => {
                    setSelectedSquare(null);
                    setActivePly(ply);
                  }}
                  onPlayPvMove={executeMoveIccs}
                  onRunReview={() => void runFullReview(baseFen, moves)}
                  onToggleAnalysis={() => setAnalysisEnabled((v) => !v)}
                  onCollectAllMistakes={handleCollectAllMistakes}
                  onCollectSingleMistake={handleCollectSingleMistake}
                  onTryBestMove={handleTryBestMoveVariation}
                />
              ) : (
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <div className="flex items-center gap-1.5">
                      <Compass className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                      <span className="text-xs font-semibold xq-text-primary">
                        {bookLookup.currentOpening
                          ? `${bookLookup.currentOpening.category} · ${bookLookup.currentOpening.name}`
                          : activePly <= 14
                          ? '标准开局定式词典'
                          : '已进入中残局推演'}
                      </span>
                    </div>
                  </div>

                  {bookLookup.continuations.length > 0 ? (
                    <div
                      className="divide-y rounded-xl overflow-hidden xq-elevated"
                      style={{ borderColor: 'var(--xq-border-subtle)' }}
                    >
                      {bookLookup.continuations.slice(0, 6).map((cont) => {
                        const c = iccsToCoords(cont.nextIccs);
                        const chineseMove = c
                          ? formatChineseMove(currentPosition.board, c.fromRow, c.fromCol, c.toRow, c.toCol)
                          : cont.nextIccs;
                        return (
                          <button
                            key={cont.nextIccs}
                            type="button"
                            onClick={() => executeMoveIccs(cont.nextIccs)}
                            className="w-full px-3 py-2.5 text-left hover:bg-[var(--xq-bg-hover)] transition-colors flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 text-xs">
                                <span className="font-serif-sc font-bold xq-text-primary">{chineseMove}</span>
                                <span className="xq-text-muted">·</span>
                                <span className="xq-text-secondary truncate">{cont.variationName}</span>
                              </div>
                              <div className="text-[11px] xq-text-muted mt-0.5">
                                {cont.category} · 谱深 {cont.depthPlies} 手
                              </div>
                            </div>
                            <span
                              className="text-xs font-medium flex items-center gap-1 shrink-0"
                              style={{ color: 'var(--xq-accent-gold)' }}
                            >
                              <Play className="w-3 h-3" />
                              <span>走此变</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-4 rounded-xl xq-elevated flex flex-col items-start gap-2.5">
                      <span className="text-xs xq-text-secondary leading-relaxed">
                        {openingDeviation
                          ? `第 ${openingDeviation.divergePly} 手已脱谱，谱库正着推荐「${openingDeviation.expectedNotation}」。`
                          : '当前盘面已脱离基础定式词典，可切回「算路」结合引擎主变拆解，或前往开局背谱系统训练。'}
                      </span>
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setLibraryModal({ open: true, tab: 'cloud' })}
                          className="min-h-[38px] px-3 rounded-lg xq-btn-primary text-xs font-semibold whitespace-nowrap cursor-pointer"
                        >
                          浏览云端谱库
                        </button>
                        {onOpenRepertoireLibrary && (
                          <button
                            type="button"
                            onClick={onOpenRepertoireLibrary}
                            className="min-h-[38px] px-3 rounded-lg xq-btn-secondary text-xs font-semibold whitespace-nowrap cursor-pointer"
                          >
                            去开局背谱
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>

      {/* 移动端底部抽屉 1：与桌面端完全一致的 算路 / 复盘 / 定式 聚合分析舱 */}
      <BottomSheetModal
        open={mobileSheetMode === 'analysis'}
        onClose={() => setMobileSheetMode('none')}
        mobileOnly
        title="拆棋分析舱"
        closeLabel="关闭分析舱"
        headerExtra={
          <SegmentedTabs
            size="sm"
            ariaLabel="移动端拆棋分析舱切换"
            value={studyDockTab}
            onChange={setStudyDockTab}
            items={[
              { id: 'engine', label: '算路' },
              {
                id: 'review',
                label: mistakeList.length > 0 ? `复盘(${mistakeList.length})` : '复盘',
              },
              {
                id: 'book',
                label:
                  bookLookup.continuations.length > 0
                    ? `定式(${bookLookup.continuations.length})`
                    : '定式',
              },
            ]}
          />
        }
      >
        {studyDockTab !== 'book' ? (
          <AnalysisPanel
            moves={moves}
            activePly={activePly}
            evaluation={evaluation}
            analysisEnabled={analysisEnabled}
            isEvaluating={isEvaluating}
            isReviewing={isReviewing}
            reviewProgress={reviewProgress}
            savedMistakeIds={savedMistakeIds}
            highlights={highlights}
            controlledTab={studyDockTab}
            hideInternalTabs
            showMovesInEngine
            reviewTopSlot={
              mistakeList.length > 0 ? (
                <div className="p-3 rounded-xl xq-elevated flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold font-serif-sc xq-text-primary">
                      败着当场重练 ({mistakeList.length} 处)
                    </span>
                    <button
                      type="button"
                      onClick={handleCollectAllMistakes}
                      className="min-h-[34px] px-2.5 rounded-lg xq-btn-secondary text-[11px] font-medium cursor-pointer whitespace-nowrap"
                    >
                      全收错题本
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {mistakeList.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          handleStartRetryMistake(m);
                          setMobileSheetMode('none');
                        }}
                        className="min-h-[36px] px-2.5 rounded-lg xq-surface text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <span className="font-mono-tabular">第{m.ply}手</span>
                        <span className="font-serif-sc">{m.notation}</span>
                        <span style={{ color: 'var(--xq-eval-red)' }}>· 重练</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null
            }
            onSelectPly={(ply) => {
              setSelectedSquare(null);
              setActivePly(ply);
              setMobileSheetMode('none');
            }}
            onPlayPvMove={(iccs) => {
              executeMoveIccs(iccs);
              setMobileSheetMode('none');
            }}
            onRunReview={() => void runFullReview(baseFen, moves)}
            onToggleAnalysis={() => setAnalysisEnabled((v) => !v)}
            onCollectAllMistakes={handleCollectAllMistakes}
            onCollectSingleMistake={handleCollectSingleMistake}
            onTryBestMove={(m) => {
              handleTryBestMoveVariation(m);
              setMobileSheetMode('none');
            }}
          />
        ) : (
          <div className="flex flex-col gap-2.5">
            {bookLookup.continuations.length > 0 ? (
              <div
                className="divide-y rounded-xl overflow-hidden xq-elevated"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                {bookLookup.continuations.map((cont) => {
                  const c = iccsToCoords(cont.nextIccs);
                  const chineseMove = c
                    ? formatChineseMove(currentPosition.board, c.fromRow, c.fromCol, c.toRow, c.toCol)
                    : cont.nextIccs;
                  return (
                    <button
                      key={cont.nextIccs}
                      type="button"
                      onClick={() => {
                        executeMoveIccs(cont.nextIccs);
                        setMobileSheetMode('none');
                      }}
                      className="w-full px-3.5 py-3 text-left hover:bg-[var(--xq-bg-hover)] flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-serif-sc font-bold xq-text-primary">{chineseMove}</span>
                          <span className="xq-text-muted">·</span>
                          <span className="xq-text-secondary truncate">{cont.variationName}</span>
                        </div>
                        <div className="text-[11px] xq-text-muted mt-0.5">
                          {cont.category} · 谱深 {cont.depthPlies} 手
                        </div>
                      </div>
                      <span
                        className="text-xs font-medium flex items-center gap-1 shrink-0"
                        style={{ color: 'var(--xq-accent-gold)' }}
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>走此变</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="p-4 rounded-xl xq-elevated flex flex-col items-center gap-2.5 text-center">
                <span className="text-xs xq-text-secondary">
                  当前盘面已进入中残局自由拆解阶段，可前往「开局背谱」系统训练多分支谱库。
                </span>
                <div className="flex items-center gap-2 flex-wrap justify-center">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileSheetMode('none');
                      setLibraryModal({ open: true, tab: 'cloud' });
                    }}
                    className="min-h-[42px] px-4 rounded-xl xq-btn-primary text-xs font-semibold cursor-pointer"
                  >
                    浏览云端谱库
                  </button>
                  {onOpenRepertoireLibrary && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileSheetMode('none');
                        onOpenRepertoireLibrary();
                      }}
                      className="min-h-[42px] px-4 rounded-xl xq-btn-secondary text-xs font-semibold cursor-pointer"
                    >
                      去开局背谱
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </BottomSheetModal>

      {/* 通用拆棋工具抽屉（移动与桌面统一承载批注、收藏、续战、电脑续拆与导出） */}
      <BottomSheetModal
        open={mobileSheetMode === 'more'}
        onClose={() => setMobileSheetMode('none')}
        title="拆棋复盘工具"
        subtitle="批注、收藏、实战衔接与电脑续拆"
        closeLabel="关闭更多操作"
        maxWidthClass="sm:max-w-md"
      >
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              setMobileSheetMode('none');
              if (onOpenDesktopHandoff) {
                onOpenDesktopHandoff(buildHandoffPayload());
              } else {
                setShareOpen(true);
              }
            }}
            className="min-h-[48px] px-3 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Monitor className="w-4 h-4 shrink-0" />
            <span>电脑续拆</span>
          </button>

          <button
            type="button"
            disabled={moves.length === 0 || isReviewing}
            onClick={() => {
              setMobileSheetMode('none');
              void runFullReview(baseFen, moves);
            }}
            className="min-h-[48px] px-3 rounded-xl xq-btn-secondary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-40"
          >
            <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
            <span>{isReviewing ? '正在复盘…' : '全盘引擎复盘'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileSheetMode('none');
              handleMirrorStudy();
            }}
            className="min-h-[48px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <FlipHorizontal className="w-4 h-4 shrink-0" />
            <span>左右镜像整谱</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileSheetMode('none');
              setFlipped((f) => !f);
            }}
            className="min-h-[48px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <ArrowUpDown className="w-4 h-4 shrink-0" />
            <span>上下翻转棋盘</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileSheetMode('none');
              onSendToPlay({
                baseFen,
                movesIccs: activeMovesIccs,
                redName,
                blackName: '象棋X 引擎',
                opponentMode: 'ai',
                enableAnalysis: false,
              });
            }}
            className="min-h-[48px] px-3 rounded-xl xq-btn-secondary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Swords className="w-4 h-4 shrink-0" />
            <span>从此手续战 AI</span>
          </button>

          {activeMove && (
            <button
              type="button"
              onClick={() => {
                setMobileSheetMode('none');
                setCommentDraft(activeMove.comment || '');
                setCommentEditorOpen(true);
              }}
              className="min-h-[48px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <MessageSquarePlus className="w-4 h-4 shrink-0" />
              <span>{activeMove.comment ? '编辑本手批注' : '添加本手批注'}</span>
            </button>
          )}

          {onSaveGame && (
            <button
              type="button"
              onClick={() => {
                const resolvedTitle =
                  studyTitle === '自由拆棋与定式推演' && bookLookup.currentOpening
                    ? `拆棋 · ${bookLookup.currentOpening.name}`
                    : studyTitle;
                onSaveGame({
                  title: resolvedTitle,
                  source: 'study',
                  baseFen,
                  movesIccs: moves.map((m) => m.iccs),
                  redName,
                  blackName,
                  pgnText: serializeStudyBranchesToPgn({
                    title: resolvedTitle,
                    redName,
                    blackName,
                    baseFen,
                    branches,
                  }),
                });
                setMobileSheetMode('none');
                showNotice(
                  branches.length > 1
                    ? `已连同 ${branches.length} 条分支与批注存入「我的收藏」`
                    : '已连同拆棋批注保存至「局面编辑 · 我的收藏」'
                );
              }}
              className="min-h-[48px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <BookmarkPlus className="w-4 h-4 shrink-0" />
              <span>保存至我的收藏</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setMobileSheetMode('none');
              setBaseFen(STANDARD_FEN);
              setBranches([{ id: 'main', label: '主变原谱', forkPly: 0, moves: [] }]);
              setActiveBranchId('main');
              setActivePly(0);
              setStudyTitle('自由拆棋与定式推演');
              setSelectedSquare(null);
              setRetryMistake(null);
            }}
            className="min-h-[48px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span>重置标准开局</span>
          </button>

          {moves.length >= 3 && (
            <button
              type="button"
              disabled={exportingKillPoster}
              onClick={() => {
                setMobileSheetMode('none');
                void handleExportKillPoster();
              }}
              className="col-span-2 min-h-[48px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-45"
            >
              <Award className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-eval-red)' }} />
              <span>{exportingKillPoster ? '合成三步杀招长图中…' : '导出三步连环杀招长图'}</span>
            </button>
          )}
        </div>
      </BottomSheetModal>

      {/* 统一棋谱档案库抽屉（与桌面端同名同分类，同账号自动同步） */}
      <BottomSheetModal
        open={libraryModal.open}
        onClose={() => setLibraryModal((prev) => ({ ...prev, open: false }))}
        title="棋谱档案库"
        subtitle="跨端同账号实时同步 · 分类检索与一键载入"
        closeLabel="关闭棋谱档案库"
        maxWidthClass="sm:max-w-3xl"
      >
        <ChessLibraryPanel
          variant="drawer"
          initialTab={libraryModal.tab}
          progress={progress}
          accountSession={accountSession}
          isOnline={isOnline}
          onLoadToStudy={handleLoadFromLibrary}
          onSaveGame={(payload) => onSaveGame?.(payload)}
          onToggleStarSavedGame={onToggleStarSavedGame}
          onRenameSavedGame={(id, title) => onRenameSavedGame?.(id, title)}
          onDeleteSavedGame={(id) => onDeleteSavedGame?.(id)}
          onCreateFolder={onCreateFolder}
          onDeleteFolder={onDeleteFolder}
          onAssignGameFolder={onAssignGameFolder}
          onTriggerSync={onTriggerSync}
          onOpenLogin={onOpenLogin}
          onShareGame={(target) => {
            setLibraryModal((prev) => ({ ...prev, open: false }));
            setLibraryShareTarget(target);
          }}
        />
      </BottomSheetModal>

      {shareOpen && (
        <Suspense fallback={null}>
          <ShareChallengeModal
            open
            title={studyTitle}
            subtitle={`${redName} vs ${blackName} · 第 ${activePly}/${moves.length} 手`}
            fen={baseFen}
            movesIccs={moves.map((m) => m.iccs)}
            redName={redName}
            blackName={blackName}
            board={currentPosition.board}
            flipped={flipped}
            boardMaterial={prefs.boardMaterial}
            rankLabel={getRankForElo(progress.rankProfile.elo).current.name}
            onClose={() => setShareOpen(false)}
          />
        </Suspense>
      )}

      {libraryShareTarget && (
        <Suspense fallback={null}>
          <ShareChallengeModal
            open
            title={libraryShareTarget.title}
            subtitle={libraryShareTarget.subtitle}
            fen={libraryShareTarget.fen}
            movesIccs={libraryShareTarget.movesIccs}
            redName={libraryShareTarget.redName}
            blackName={libraryShareTarget.blackName}
            board={libraryShareTarget.board}
            boardMaterial={prefs.boardMaterial}
            rankLabel={getRankForElo(progress.rankProfile.elo).current.name}
            allowMysteryToggle
            onClose={() => setLibraryShareTarget(null)}
          />
        </Suspense>
      )}
    </div>
  );
};
