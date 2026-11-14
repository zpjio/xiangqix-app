import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  BookmarkPlus,
  ChevronLeft,
  ChevronRight,
  Compass,
  Film,
  Flag,
  GitBranch,
  GraduationCap,
  Handshake,
  ImageDown,
  Lightbulb,
  ListOrdered,
  MessageSquareQuote,
  MoreHorizontal,
  Pause,
  Play,
  QrCode,
  Radar,
  RefreshCw,
  RotateCcw,
  Sliders,
  Trophy,
  X,
} from 'lucide-react';
import { getChessMbtiArchetype, updateStyleProfileFromGame } from '../data/chessMbti';
import { identifyOpeningName } from '../data/openingBook';
import { AI_DIFFICULTY_PROFILES, AI_PROFILE_MAP, getRankForElo } from '../data/rankSystem';
import {
  Camp,
  ChessStyleProfile,
  ClockPresetId,
  CoachPersona,
  DifficultyLevel,
  EngineEvaluation,
  GameEndState,
  HandicapMode,
  MistakePuzzleItem,
  MoveRecord,
  MoveRepetitionTag,
  Piece,
  PlayOpponentMode,
  RankProfile,
  RankTier,
  SandboxBranch,
  UserPreferences,
} from '../types/xiangqi';
import { engineClient, extractMistakeCandidates } from '../utils/engineClient';
import { exportAnimatedGifReplay } from '../utils/gifExport';
import { detectGameHighlights } from '../utils/highlights';
import { shareOrDownloadReport } from '../utils/shareCardCanvas';
import {
  playCheckmateFanfareSound,
  playClockWarningTickSound,
  playInvalidTapSound,
  playWoodClackSound,
  speakCustomPhrase,
  speakXiangqiMove,
  triggerHapticFeedback,
} from '../utils/soundEffects';
import {
  applyMoveOnBoard,
  BoardMatrix,
  classifyMoveRepetitionAction,
  cloneBoard,
  computeCapturedAndMaterial,
  coordsToIccs,
  createInitialBoardForHandicap,
  evaluateBoardEndState,
  formatChineseMove,
  getLegalMovesForSquare,
  getPreMoveFoulWarnings,
  hasTurnFoulRisk,
  iccsToCoords,
  isCampInCheck,
  parseFen,
  serializeFen,
  STANDARD_FEN,
} from '../utils/xiangqiRules';
import {
  analyzeBoardTactics,
  BlockedSquareFeedback,
  CoachCommentary,
  diagnoseBlockedMove,
  generateCoachComment,
} from '../utils/tacticalRadar';
import { AnalysisPanel } from './AnalysisPanel';
import { CapturedPiecesBar } from './CapturedPiecesBar';
import { ChessStyleModal } from './ChessStyleModal';
import { EvalBar } from './EvalBar';
import { ShareChallengeModal } from './ShareChallengeModal';
import { BoardArrow, BoardMoveEffect, SealStampInfo, XiangqiBoard } from './XiangqiBoard';

export interface ExternalLoadPayload {
  id: number;
  baseFen: string;
  movesIccs: string[];
  redName?: string;
  blackName?: string;
  enableAnalysis?: boolean;
  opponentMode?: PlayOpponentMode;
}

interface PlayWorkspaceProps {
  isActive?: boolean;
  prefs: UserPreferences;
  rankProfile: RankProfile;
  styleProfile: ChessStyleProfile;
  onboardingCompletedCount?: number;
  firstRunBannerDismissed?: boolean;
  externalLoad: ExternalLoadPayload | null;
  savedMistakeBook?: MistakePuzzleItem[];
  onAddMistakes?: (items: MistakePuzzleItem[]) => void;
  onRecordRankedResult: (
    outcome: 1 | 0.5 | 0,
    difficulty: DifficultyLevel,
    isPromotionTrial: boolean
  ) => { delta: number; promotedTo: RankTier | null };
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onUpdateStyleProfile?: (next: ChessStyleProfile) => void;
  onDismissFirstRunBanner?: () => void;
  onOpenOnboarding?: () => void;
  onSaveGame: (payload: {
    title: string;
    baseFen: string;
    movesIccs: string[];
    redName: string;
    blackName: string;
  }) => void;
}

const CLOCK_PRESETS: Record<ClockPresetId, { label: string; initialMs: number; incrementMs: number }> = {
  none: { label: '不限时', initialMs: 0, incrementMs: 0 },
  'blitz-5-3': { label: '快棋 5+3', initialMs: 5 * 60 * 1000, incrementMs: 3000 },
  'rapid-10-5': { label: '常规 10+5', initialMs: 10 * 60 * 1000, incrementMs: 5000 },
  'classical-20-10': { label: '慢棋 20+10', initialMs: 20 * 60 * 1000, incrementMs: 10000 },
};

function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const PlayWorkspace: React.FC<PlayWorkspaceProps> = ({
  isActive = true,
  prefs,
  rankProfile,
  styleProfile,
  onboardingCompletedCount = 0,
  firstRunBannerDismissed = false,
  externalLoad,
  savedMistakeBook = [],
  onAddMistakes,
  onRecordRankedResult,
  onUpdatePrefs,
  onUpdateStyleProfile,
  onDismissFirstRunBanner,
  onOpenOnboarding,
  onSaveGame,
}) => {
  const currentRankInfo = useMemo(() => getRankForElo(rankProfile.elo), [rankProfile.elo]);
  const mbtiArchetype = useMemo(() => getChessMbtiArchetype(styleProfile), [styleProfile]);
  const [opponentMode, setOpponentMode] = useState<PlayOpponentMode>('ai');
  const [humanCamp, setHumanCamp] = useState<Camp>('red');
  const [handicap, setHandicap] = useState<HandicapMode>('none');
  const [flipped, setFlipped] = useState(false);

  const [baseFen, setBaseFen] = useState(STANDARD_FEN);
  const [moves, setMoves] = useState<MoveRecord[]>([]);
  const [activePly, setActivePly] = useState(0);
  const [sandboxBranch, setSandboxBranch] = useState<SandboxBranch | null>(null);
  const [redName, setRedName] = useState('我方（红）');
  const [blackName, setBlackName] = useState(`象棋X · ${AI_PROFILE_MAP[prefs.difficulty]?.name ?? '市井棋友'}`);

  const [selectedSquare, setSelectedSquare] = useState<{ row: number; col: number } | null>(null);
  const [pendingTapTarget, setPendingTapTarget] = useState<{ row: number; col: number } | null>(null);
  const [moveEffect, setMoveEffect] = useState<BoardMoveEffect | null>(null);
  const [endState, setEndState] = useState<GameEndState | null>(null);
  const [sealDismissed, setSealDismissed] = useState(false);
  const [isBotThinking, setIsBotThinking] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // 危险雷达、白话教练与棋风 MBTI 状态
  const [coachComment, setCoachComment] = useState<CoachCommentary | null>(null);
  const [blockedHint, setBlockedHint] = useState<BlockedSquareFeedback | null>(null);
  const [styleModalOpen, setStyleModalOpen] = useState(false);
  const turnStartTimeRef = useRef<number>(Date.now());
  const humanThinkMsRef = useRef<number[]>([]);
  const styleRecordedRef = useRef<boolean>(false);
  const evalScoreByPlyRef = useRef<Map<number, number>>(new Map());
  const lastHumanMoveForEvalRef = useRef<{
    ply: number;
    fen: string;
    boardBefore: BoardMatrix;
    boardAfter: BoardMatrix;
    move: MoveRecord;
    immediateTag?: string;
    isMate: boolean;
  } | null>(null);

  useEffect(() => {
    if (isActive) {
      turnStartTimeRef.current = Date.now();
    }
  }, [isActive]);

  // 段位晋级与战绩反馈
  const [isPromotionTrial, setIsPromotionTrial] = useState(false);
  const [lastMatchDelta, setLastMatchDelta] = useState<number | null>(null);
  const [promotedBanner, setPromotedBanner] = useState<{ rankName: string; delta: number } | null>(null);
  const rankedRecordedRef = useRef(false);

  // 棋钟状态
  const [redClockMs, setRedClockMs] = useState(CLOCK_PRESETS[prefs.clockPreset].initialMs);
  const [blackClockMs, setBlackClockMs] = useState(CLOCK_PRESETS[prefs.clockPreset].initialMs);
  const [clockRunning, setClockRunning] = useState(false);
  const [clockPaused, setClockPaused] = useState(false);

  // 分析、复盘、GIF 与约战弹窗状态
  const [evaluation, setEvaluation] = useState<EngineEvaluation | null>(null);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [isReviewing, setIsReviewing] = useState(false);
  const [reviewProgress, setReviewProgress] = useState<{ completed: number; total: number } | null>(null);
  const [isExportingReport, setIsExportingReport] = useState(false);
  const [isExportingGif, setIsExportingGif] = useState(false);
  const [gifProgress, setGifProgress] = useState(0);
  const [shareModalOpen, setShareModalOpen] = useState(false);

  // 移动端抽屉与防误触确认弹窗
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [setupSheetOpen, setSetupSheetOpen] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    detail: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 2600);
    return () => clearTimeout(t);
  }, [toastMsg]);

  // 计算当前局面（主线或沙盒分支）对应的棋盘、亚象联循环裁决标签、吃子与子力差
  const currentPosition = useMemo(() => {
    const parsed = parseFen(baseFen);
    let board: BoardMatrix = parsed.board;
    let turn: Camp = parsed.turn;
    let halfmove = parsed.halfmove;
    const repetitionTags: MoveRepetitionTag[] = [];
    const playedMoves: MoveRecord[] = [];

    const mainLimit = sandboxBranch ? Math.min(sandboxBranch.branchStartPly, moves.length) : Math.min(activePly, moves.length);
    for (let i = 0; i < mainLimit; i++) {
      const m = moves[i];
      const res = applyMoveOnBoard(board, m.fromRow, m.fromCol, m.toRow, m.toCol);
      const act = classifyMoveRepetitionAction(board, m.fromRow, m.fromCol, m.toRow, m.toCol, res.nextBoard);
      board = res.nextBoard;
      halfmove = m.captured ? 0 : halfmove + 1;
      const opp: Camp = m.camp === 'red' ? 'black' : 'red';
      const posKey = serializeFen(board, opp, 0, 1).split(' ').slice(0, 2).join(' ');
      repetitionTags.push({ camp: m.camp, posKey, action: act.action, chasedKeys: act.chasedKeys });
      playedMoves.push(m);
      turn = opp;
    }

    if (sandboxBranch) {
      const branchLimit = Math.min(sandboxBranch.activePly, sandboxBranch.moves.length);
      for (let i = 0; i < branchLimit; i++) {
        const m = sandboxBranch.moves[i];
        const res = applyMoveOnBoard(board, m.fromRow, m.fromCol, m.toRow, m.toCol);
        const act = classifyMoveRepetitionAction(board, m.fromRow, m.fromCol, m.toRow, m.toCol, res.nextBoard);
        board = res.nextBoard;
        halfmove = m.captured ? 0 : halfmove + 1;
        const opp: Camp = m.camp === 'red' ? 'black' : 'red';
        const posKey = serializeFen(board, opp, 0, 1).split(' ').slice(0, 2).join(' ');
        repetitionTags.push({ camp: m.camp, posKey, action: act.action, chasedKeys: act.chasedKeys });
        playedMoves.push(m);
        turn = opp;
      }
    }

    const lastPlayed = playedMoves.length > 0 ? playedMoves[playedMoves.length - 1] : null;
    const lastMove = lastPlayed
      ? {
          fromRow: lastPlayed.fromRow,
          fromCol: lastPlayed.fromCol,
          toRow: lastPlayed.toRow,
          toCol: lastPlayed.toCol,
        }
      : null;

    const fen = serializeFen(board, turn, halfmove, Math.floor(playedMoves.length / 2) + 1);
    const inCheckCamp: Camp | null = isCampInCheck(board, turn) ? turn : null;
    const material = computeCapturedAndMaterial(board, playedMoves);

    return {
      board,
      turn,
      halfmove,
      repetitionTags,
      playedMoves,
      lastMove,
      fen,
      inCheckCamp,
      material,
    };
  }, [baseFen, moves, activePly, sandboxBranch]);

  const openingMatch = useMemo(() => {
    const iccsList = currentPosition.playedMoves.map((m) => m.iccs);
    return identifyOpeningName(iccsList);
  }, [currentPosition.playedMoves]);

  // 接收外部摆盘/导入/开局/残局载入
  const lastExternalIdRef = useRef<number>(0);
  useEffect(() => {
    if (!externalLoad || externalLoad.id === lastExternalIdRef.current) return;
    lastExternalIdRef.current = externalLoad.id;

    const parsedBase = parseFen(externalLoad.baseFen);
    let b = parsedBase.board;
    let t = parsedBase.turn;
    let hm = parsedBase.halfmove;
    const builtMoves: MoveRecord[] = [];

    for (let i = 0; i < externalLoad.movesIccs.length; i++) {
      const iccs = externalLoad.movesIccs[i];
      const coords = iccsToCoords(iccs);
      if (!coords) break;
      const piece = b[coords.fromRow][coords.fromCol];
      if (!piece || piece.camp !== t) break;
      const notation = formatChineseMove(b, coords.fromRow, coords.fromCol, coords.toRow, coords.toCol);
      const { nextBoard, captured } = applyMoveOnBoard(b, coords.fromRow, coords.fromCol, coords.toRow, coords.toCol);
      hm = captured ? 0 : hm + 1;
      const nextTurn: Camp = t === 'red' ? 'black' : 'red';
      const chk = isCampInCheck(nextBoard, nextTurn);
      const fenAfter = serializeFen(nextBoard, nextTurn, hm, Math.floor((i + 1) / 2) + 1);
      builtMoves.push({
        id: `ext-${externalLoad.id}-${i}`,
        ply: i + 1,
        camp: t,
        fromRow: coords.fromRow,
        fromCol: coords.fromCol,
        toRow: coords.toRow,
        toCol: coords.toCol,
        iccs,
        notation,
        captured,
        isCheck: chk,
        fenAfter,
      });
      b = nextBoard;
      t = nextTurn;
    }

    const extEnd = evaluateBoardEndState(b, t, hm);
    rankedRecordedRef.current = !!extEnd;
    styleRecordedRef.current = !!extEnd;
    humanThinkMsRef.current = [];
    evalScoreByPlyRef.current.clear();
    lastHumanMoveForEvalRef.current = null;
    turnStartTimeRef.current = Date.now();
    setCoachComment(null);
    setBlockedHint(null);
    setBaseFen(externalLoad.baseFen);
    setMoves(builtMoves);
    setActivePly(builtMoves.length);
    setSandboxBranch(null);
    setSelectedSquare(null);
    setPendingTapTarget(null);
    setMoveEffect(null);
    setEndState(extEnd);
    setSealDismissed(false);
    setLastMatchDelta(null);
    setPromotedBanner(null);
    setIsPromotionTrial(false);
    setClockRunning(false);
    setClockPaused(false);
    setIsBotThinking(false);

    if (externalLoad.opponentMode) {
      setOpponentMode(externalLoad.opponentMode);
    }
    if (externalLoad.redName) setRedName(externalLoad.redName);
    if (externalLoad.blackName) setBlackName(externalLoad.blackName);
    if (externalLoad.enableAnalysis) {
      onUpdatePrefs({ analysisEnabled: true });
    }
  }, [externalLoad, onUpdatePrefs]);

  // 开新局重置
  const startNewGame = useCallback(
    (
      nextMode = opponentMode,
      nextHumanCamp = humanCamp,
      nextHandicap = handicap,
      nextClock = prefs.clockPreset,
      nextDifficulty = prefs.difficulty,
      nextPromotion = isPromotionTrial
    ) => {
      const concededBy: Camp = nextMode === 'ai' && nextHumanCamp === 'black' ? 'red' : 'black';
      const { board, turn } = createInitialBoardForHandicap(nextHandicap, concededBy);
      const nextFen = serializeFen(board, turn, 0, 1);
      rankedRecordedRef.current = false;
      styleRecordedRef.current = false;
      humanThinkMsRef.current = [];
      evalScoreByPlyRef.current.clear();
      lastHumanMoveForEvalRef.current = null;
      turnStartTimeRef.current = Date.now();
      setCoachComment(null);
      setBlockedHint(null);
      setBaseFen(nextFen);
      setMoves([]);
      setActivePly(0);
      setSandboxBranch(null);
      setSelectedSquare(null);
      setPendingTapTarget(null);
      setMoveEffect(null);
      setEndState(null);
      setSealDismissed(false);
      setLastMatchDelta(null);
      setPromotedBanner(null);
      setEvaluation(null);
      setIsBotThinking(false);
      setFlipped(nextMode === 'ai' && nextHumanCamp === 'black');

      const preset = CLOCK_PRESETS[nextClock];
      setRedClockMs(preset.initialMs);
      setBlackClockMs(preset.initialMs);
      setClockRunning(false);
      setClockPaused(false);

      const aiLabel = AI_PROFILE_MAP[nextDifficulty]?.name ?? '市井棋友';
      if (nextMode === 'ai') {
        const aiTitle = nextPromotion ? `晋级守关 · ${aiLabel}` : `象棋X · ${aiLabel}`;
        setRedName(nextHumanCamp === 'red' ? '我方（红）' : aiTitle);
        setBlackName(nextHumanCamp === 'black' ? '我方（黑）' : aiTitle);
      } else {
        setIsPromotionTrial(false);
        setRedName('红方棋手');
        setBlackName('黑方棋手');
      }
    },
    [opponentMode, humanCamp, handicap, prefs.clockPreset, prefs.difficulty, isPromotionTrial]
  );

  // 是否处于可自由试演的分支模式（已开沙盒或正回看历史棋步）
  const isExploringVariation = sandboxBranch !== null || activePly < moves.length;

  // 合法落点计算
  const legalTargets = useMemo(() => {
    if (!selectedSquare || (endState && !isExploringVariation) || isBotThinking) return [];
    const p = currentPosition.board[selectedSquare.row][selectedSquare.col];
    if (!p || p.camp !== currentPosition.turn) return [];
    return getLegalMovesForSquare(currentPosition.board, selectedSquare.row, selectedSquare.col);
  }, [selectedSquare, currentPosition, endState, isExploringVariation, isBotThinking]);

  // 危险雷达计算（受攻子力、送子陷阱、白吃/赚子高亮）
  const tacticalOverlay = useMemo(() => {
    if (prefs.radarEnabled === false || (endState && !isExploringVariation) || isBotThinking) return null;
    if (opponentMode === 'ai' && currentPosition.turn !== humanCamp && !isExploringVariation) return null;
    return analyzeBoardTactics(currentPosition.board, currentPosition.turn, selectedSquare, legalTargets);
  }, [
    prefs.radarEnabled,
    endState,
    isExploringVariation,
    isBotThinking,
    opponentMode,
    currentPosition.board,
    currentPosition.turn,
    humanCamp,
    selectedSquare,
    legalTargets,
  ]);

  // 违例事前预警（选中棋子各合法落点若触犯长将/长捉，标红框警示）
  const foulWarningTargets = useMemo(() => {
    if (!selectedSquare || endState || isBotThinking || sandboxBranch || legalTargets.length === 0) return undefined;
    return getPreMoveFoulWarnings(
      currentPosition.board,
      currentPosition.turn,
      currentPosition.repetitionTags,
      selectedSquare.row,
      selectedSquare.col,
      legalTargets
    );
  }, [selectedSquare, endState, isBotThinking, sandboxBranch, legalTargets, currentPosition]);

  // 当前回合整体违例预警条
  const turnFoulRisk = useMemo(() => {
    if (endState || isBotThinking || sandboxBranch) return null;
    if (opponentMode === 'ai' && currentPosition.turn !== humanCamp && activePly === moves.length) return null;
    return hasTurnFoulRisk(currentPosition.board, currentPosition.turn, currentPosition.repetitionTags);
  }, [endState, isBotThinking, sandboxBranch, opponentMode, currentPosition, humanCamp, activePly, moves.length]);

  const canDragPiece = useCallback(
    (piece: Piece) => {
      if ((endState && !isExploringVariation) || isBotThinking) return false;
      if (!isExploringVariation && opponentMode === 'ai' && currentPosition.turn !== humanCamp) return false;
      return piece.camp === currentPosition.turn;
    },
    [endState, isExploringVariation, isBotThinking, opponentMode, currentPosition.turn, humanCamp]
  );

  const getLegalTargetsForDrag = useCallback(
    (row: number, col: number) => getLegalMovesForSquare(currentPosition.board, row, col),
    [currentPosition.board]
  );

  // 键盘左右方向键快捷回看（支持沙盒内步进）
  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (setupSheetOpen || mobileSheetOpen || moreSheetOpen || pendingConfirm) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setPendingTapTarget(null);
        if (sandboxBranch) {
          setSandboxBranch((sb) => (sb ? { ...sb, activePly: Math.max(0, sb.activePly - 1) } : null));
        } else {
          setActivePly((p) => Math.max(0, p - 1));
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setPendingTapTarget(null);
        if (sandboxBranch) {
          setSandboxBranch((sb) =>
            sb ? { ...sb, activePly: Math.min(sb.moves.length, sb.activePly + 1) } : null
          );
        } else {
          setActivePly((p) => Math.min(moves.length, p + 1));
        }
      } else if (e.key === 'Home') {
        e.preventDefault();
        setPendingTapTarget(null);
        if (sandboxBranch) {
          setSandboxBranch((sb) => (sb ? { ...sb, activePly: 0 } : null));
        } else {
          setActivePly(0);
        }
      } else if (e.key === 'End') {
        e.preventDefault();
        setPendingTapTarget(null);
        if (sandboxBranch) {
          setSandboxBranch((sb) => (sb ? { ...sb, activePly: sb.moves.length } : null));
        } else {
          setActivePly(moves.length);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, moves.length, sandboxBranch, setupSheetOpen, mobileSheetOpen, moreSheetOpen, pendingConfirm]);

  // 执行落子（回看历史时自动开启非破坏性试下分支沙盒，不覆盖原主线）
  const commitMove = useCallback(
    (fromRow: number, fromCol: number, toRow: number, toCol: number) => {
      const board = cloneBoard(currentPosition.board);
      const moving = board[fromRow][fromCol];
      if (!moving || moving.camp !== currentPosition.turn) return false;

      const notation = formatChineseMove(board, fromRow, fromCol, toRow, toCol);
      const iccs = coordsToIccs(fromRow, fromCol, toRow, toCol);
      const { nextBoard, captured } = applyMoveOnBoard(board, fromRow, fromCol, toRow, toCol);
      const nextTurn: Camp = currentPosition.turn === 'red' ? 'black' : 'red';
      const nextHalfmove = captured ? 0 : currentPosition.halfmove + 1;
      const inChk = isCampInCheck(nextBoard, nextTurn);

      const enteringSandbox = sandboxBranch !== null || activePly < moves.length;
      const plyNumber = sandboxBranch
        ? sandboxBranch.branchStartPly + sandboxBranch.activePly + 1
        : activePly + 1;

      const nextFen = serializeFen(nextBoard, nextTurn, nextHalfmove, Math.floor(plyNumber / 2) + 1);
      const actionInfo = classifyMoveRepetitionAction(board, fromRow, fromCol, toRow, toCol, nextBoard);
      const nextPosKey = nextFen.split(' ').slice(0, 2).join(' ');

      const newRecord: MoveRecord = {
        id: `m-${Date.now()}-${plyNumber}`,
        ply: plyNumber,
        camp: moving.camp,
        fromRow,
        fromCol,
        toRow,
        toCol,
        iccs,
        notation,
        captured,
        isCheck: inChk,
        fenAfter: nextFen,
      };

      const nextRepTags: MoveRepetitionTag[] = enteringSandbox
        ? []
        : [
            ...currentPosition.repetitionTags,
            { camp: moving.camp, posKey: nextPosKey, action: actionInfo.action, chasedKeys: actionInfo.chasedKeys },
          ];
      const nextEnd = enteringSandbox ? null : evaluateBoardEndState(nextBoard, nextTurn, nextHalfmove, nextRepTags);
      const isMate = nextEnd?.reason === 'checkmate';
      const calloutText = isMate ? '绝杀' : inChk ? '將軍' : captured ? '吃' : undefined;

      setSelectedSquare(null);
      setPendingTapTarget(null);
      setBlockedHint(null);
      setMoveEffect({
        id: Date.now(),
        row: toRow,
        col: toCol,
        isCapture: !!captured,
        isCheck: inChk,
        capturedPiece: captured,
        calloutText,
      });
      playWoodClackSound(toRow, toCol, {
        isCapture: !!captured,
        isCheck: inChk,
        enabled: prefs.soundEnabled,
      });
      if (isMate) {
        playCheckmateFanfareSound(prefs.soundEnabled);
      }
      speakXiangqiMove(notation, {
        isCapture: !!captured,
        isCheck: inChk,
        isMate,
        enabled: prefs.voiceEnabled,
      });
      triggerHapticFeedback(
        isMate ? 'mate' : inChk ? 'check' : captured ? 'capture' : 'move',
        prefs.hapticsEnabled
      );

      // 记录人类思考耗时与触发本地双语态教练点评
      if (!enteringSandbox) {
        const isHumanTurnMove = opponentMode !== 'ai' || moving.camp === humanCamp;
        if (isHumanTurnMove) {
          const thinkMs = Math.min(60000, Math.max(500, Date.now() - turnStartTimeRef.current));
          humanThinkMsRef.current.push(thinkMs);
        }
        turnStartTimeRef.current = Date.now();

        const commentary = generateCoachComment({
          boardBefore: board,
          boardAfter: nextBoard,
          move: newRecord,
          humanCamp,
          isAiMode: opponentMode === 'ai',
          persona: prefs.coachPersona || 'sharp',
          isMate,
        });
        if (commentary) {
          setCoachComment(commentary);
        }
        if (isHumanTurnMove) {
          lastHumanMoveForEvalRef.current = {
            ply: plyNumber,
            fen: nextFen,
            boardBefore: board,
            boardAfter: nextBoard,
            move: newRecord,
            immediateTag: commentary?.tag,
            isMate,
          };
        } else {
          lastHumanMoveForEvalRef.current = null;
        }
      }

      if (enteringSandbox) {
        const baseStartPly = sandboxBranch ? sandboxBranch.branchStartPly : activePly;
        const prevBranchMoves = sandboxBranch ? sandboxBranch.moves.slice(0, sandboxBranch.activePly) : [];
        const nextBranchMoves = [...prevBranchMoves, newRecord];
        setSandboxBranch({
          branchStartPly: baseStartPly,
          baseFen: sandboxBranch ? sandboxBranch.baseFen : currentPosition.fen,
          moves: nextBranchMoves,
          activePly: nextBranchMoves.length,
        });
        return true;
      }

      setMoves([...moves, newRecord]);
      setActivePly(moves.length + 1);

      // 棋钟处理
      if (prefs.clockPreset !== 'none') {
        if (!nextEnd) {
          setClockRunning(true);
          const inc = CLOCK_PRESETS[prefs.clockPreset].incrementMs;
          if (moving.camp === 'red') setRedClockMs((ms) => ms + inc);
          else setBlackClockMs((ms) => ms + inc);
        } else {
          setClockRunning(false);
        }
      }

      if (nextEnd) {
        setEndState(nextEnd);
        setSealDismissed(false);
        setClockRunning(false);
      }

      return true;
    },
    [
      currentPosition,
      sandboxBranch,
      activePly,
      moves,
      opponentMode,
      humanCamp,
      prefs.coachPersona,
      prefs.soundEnabled,
      prefs.voiceEnabled,
      prefs.hapticsEnabled,
      prefs.clockPreset,
    ]
  );

  // 自动清理水墨瞬时特效与阻挡解释气泡
  useEffect(() => {
    if (!moveEffect) return;
    const t = window.setTimeout(() => setMoveEffect(null), 920);
    return () => window.clearTimeout(t);
  }, [moveEffect]);

  useEffect(() => {
    if (!blockedHint) return;
    const t = window.setTimeout(() => setBlockedHint(null), 2200);
    return () => window.clearTimeout(t);
  }, [blockedHint]);

  // 终局后结算段位 ELO 与晋级赛
  useEffect(() => {
    if (!endState || rankedRecordedRef.current) return;
    if (opponentMode !== 'ai' || handicap !== 'none') return;
    const minPlies = endState.reason === 'resign' ? 2 : 4;
    if (moves.length < minPlies) return;
    rankedRecordedRef.current = true;
    const outcome: 1 | 0.5 | 0 = endState.winner === 'draw' ? 0.5 : endState.winner === humanCamp ? 1 : 0;
    const res = onRecordRankedResult(outcome, prefs.difficulty, isPromotionTrial);
    setLastMatchDelta(res.delta);
    if (res.promotedTo) {
      setPromotedBanner({ rankName: res.promotedTo.name, delta: res.delta });
      setIsPromotionTrial(false);
      speakCustomPhrase(`恭喜荣升${res.promotedTo.name}`, prefs.voiceEnabled);
    } else if (res.delta !== 0) {
      showToast(`段位积分 ${res.delta > 0 ? '+' : ''}${res.delta} ELO`);
    }
  }, [
    endState,
    opponentMode,
    handicap,
    moves.length,
    humanCamp,
    prefs.difficulty,
    isPromotionTrial,
    onRecordRankedResult,
    prefs.voiceEnabled,
    showToast,
  ]);

  // 终局后同步更新棋风 MBTI 画像（仅人机对局，避免双人同屏混杂统计）
  useEffect(() => {
    if (!endState || styleRecordedRef.current || !onUpdateStyleProfile) return;
    if (opponentMode !== 'ai' || moves.length < 4) return;
    styleRecordedRef.current = true;
    const samples = humanThinkMsRef.current;
    const avgMs = samples.length > 0 ? samples.reduce((a, b) => a + b, 0) / samples.length : 5500;
    const nextProfile = updateStyleProfileFromGame(styleProfile, {
      moves,
      humanCamp,
      avgMoveMs: avgMs,
    });
    onUpdateStyleProfile(nextProfile);
  }, [endState, moves, opponentMode, humanCamp, styleProfile, onUpdateStyleProfile]);

  // 点击棋盘交点（支持可选落子二次确认 + 新手阻挡原因提示）
  const handleSquareClick = useCallback(
    (row: number, col: number) => {
      if (endState && !isExploringVariation) {
        showToast('本局已终局，可回看某一步开启分支试演，或点「再来一局」');
        return;
      }
      if (!isExploringVariation && opponentMode === 'ai' && currentPosition.turn !== humanCamp) {
        return;
      }

      const clickedPiece = currentPosition.board[row][col];

      if (selectedSquare) {
        if (selectedSquare.row === row && selectedSquare.col === col) {
          setSelectedSquare(null);
          setPendingTapTarget(null);
          return;
        }
        const isTarget = legalTargets.some((t) => t.toRow === row && t.toCol === col);
        if (isTarget) {
          if (prefs.confirmMove) {
            if (!pendingTapTarget || pendingTapTarget.row !== row || pendingTapTarget.col !== col) {
              setPendingTapTarget({ row, col });
              triggerHapticFeedback('move', prefs.hapticsEnabled);
              return;
            }
          }
          setPendingTapTarget(null);
          commitMove(selectedSquare.row, selectedSquare.col, row, col);
          return;
        }
      }

      if (clickedPiece && clickedPiece.camp === currentPosition.turn) {
        setSelectedSquare({ row, col });
        setPendingTapTarget(null);
        setBlockedHint(null);
      } else if (selectedSquare) {
        if (prefs.radarEnabled !== false) {
          const diag = diagnoseBlockedMove(
            currentPosition.board,
            selectedSquare.row,
            selectedSquare.col,
            row,
            col
          );
          if (diag) {
            setBlockedHint(diag);
            showToast(`${diag.label}：${diag.detail}`);
          }
        }
        playInvalidTapSound(prefs.soundEnabled);
        triggerHapticFeedback('invalid', prefs.hapticsEnabled);
        setSelectedSquare(null);
        setPendingTapTarget(null);
      }
    },
    [
      endState,
      isExploringVariation,
      opponentMode,
      currentPosition,
      humanCamp,
      selectedSquare,
      legalTargets,
      prefs.confirmMove,
      prefs.radarEnabled,
      prefs.soundEnabled,
      prefs.hapticsEnabled,
      pendingTapTarget,
      commitMove,
      showToast,
    ]
  );

  const handleDropMove = useCallback(
    (fromRow: number, fromCol: number, toRow: number, toCol: number) => {
      if ((endState && !isExploringVariation) || isBotThinking) return;
      if (!isExploringVariation && opponentMode === 'ai' && currentPosition.turn !== humanCamp) return;
      setPendingTapTarget(null);
      commitMove(fromRow, fromCol, toRow, toCol);
    },
    [endState, isExploringVariation, isBotThinking, opponentMode, currentPosition.turn, humanCamp, commitMove]
  );

  const handleIllegalDrop = useCallback(
    (fromRow: number, fromCol: number, toRow: number, toCol: number) => {
      if ((endState && !isExploringVariation) || isBotThinking) return;
      if (!isExploringVariation && opponentMode === 'ai' && currentPosition.turn !== humanCamp) return;
      if (prefs.radarEnabled !== false) {
        const diag = diagnoseBlockedMove(currentPosition.board, fromRow, fromCol, toRow, toCol);
        if (diag) {
          setBlockedHint(diag);
          showToast(`${diag.label}：${diag.detail}`);
        }
      }
      playInvalidTapSound(prefs.soundEnabled);
      triggerHapticFeedback('invalid', prefs.hapticsEnabled);
    },
    [
      endState,
      isExploringVariation,
      isBotThinking,
      opponentMode,
      currentPosition.board,
      currentPosition.turn,
      humanCamp,
      prefs.radarEnabled,
      prefs.soundEnabled,
      prefs.hapticsEnabled,
      showToast,
    ]
  );

  // 人机对弈 AI 自动应手（沙盒与历史回看期间锁定）
  useEffect(() => {
    if (opponentMode !== 'ai') return;
    if (endState) return;
    if (sandboxBranch !== null || activePly !== moves.length) return;
    if (currentPosition.turn === humanCamp) return;

    let cancelled = false;
    setIsBotThinking(true);

    const recentFens = [baseFen, ...moves.slice(-12).map((m) => m.fenAfter)];

    const timer = setTimeout(async () => {
      try {
        const res = await engineClient.pickBotMove(currentPosition.fen, prefs.difficulty, recentFens);
        if (cancelled) return;
        setIsBotThinking(false);
        if (res.iccs) {
          const coords = iccsToCoords(res.iccs);
          if (coords) {
            commitMove(coords.fromRow, coords.fromCol, coords.toRow, coords.toCol);
          }
        }
      } catch {
        if (!cancelled) setIsBotThinking(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      setIsBotThinking(false);
    };
  }, [
    opponentMode,
    endState,
    sandboxBranch,
    activePly,
    moves,
    baseFen,
    currentPosition.turn,
    currentPosition.fen,
    humanCamp,
    prefs.difficulty,
    commitMove,
  ]);

  // 棋钟倒计时（沙盒与设置弹窗期间自动挂起）
  const lastWarnSecRef = useRef<{ red: number; black: number }>({ red: -1, black: -1 });
  useEffect(() => {
    if (prefs.clockPreset === 'none' || !clockRunning || clockPaused || endState || setupSheetOpen || sandboxBranch) return;
    const interval = setInterval(() => {
      if (currentPosition.turn === 'red') {
        setRedClockMs((prev) => {
          const next = Math.max(0, prev - 250);
          const sec = Math.ceil(next / 1000);
          if (sec <= 10 && sec > 0 && sec !== lastWarnSecRef.current.red) {
            lastWarnSecRef.current.red = sec;
            playClockWarningTickSound(prefs.soundEnabled);
          }
          if (next === 0) {
            setClockRunning(false);
            setEndState({
              winner: 'black',
              reason: 'timeout',
              label: '黑方胜',
              detail: '红方超时判负',
            });
          }
          return next;
        });
      } else {
        setBlackClockMs((prev) => {
          const next = Math.max(0, prev - 250);
          const sec = Math.ceil(next / 1000);
          if (sec <= 10 && sec > 0 && sec !== lastWarnSecRef.current.black) {
            lastWarnSecRef.current.black = sec;
            playClockWarningTickSound(prefs.soundEnabled);
          }
          if (next === 0) {
            setClockRunning(false);
            setEndState({
              winner: 'red',
              reason: 'timeout',
              label: '红方胜',
              detail: '黑方超时判负',
            });
          }
          return next;
        });
      }
    }, 250);
    return () => clearInterval(interval);
  }, [prefs.clockPreset, prefs.soundEnabled, clockRunning, clockPaused, endState, setupSheetOpen, sandboxBranch, currentPosition.turn]);

  // 实时本地引擎分析（顺便为白话教练提供局面胜率波动 deltaCp）
  const coachPersonaRef = useRef(prefs.coachPersona);
  coachPersonaRef.current = prefs.coachPersona;
  const humanCampRef = useRef(humanCamp);
  humanCampRef.current = humanCamp;
  const isAiModeRef = useRef(opponentMode === 'ai');
  isAiModeRef.current = opponentMode === 'ai';

  useEffect(() => {
    if (!prefs.analysisEnabled) {
      return;
    }
    let cancelled = false;
    const snapFen = currentPosition.fen;
    const snapPly = activePly;
    const inVariation = isExploringVariation;
    const isEnded = !!endState;

    setIsEvaluating(true);
    const timer = setTimeout(async () => {
      try {
        const res = await engineClient.analyze(snapFen, { maxDepth: 4, timeLimitMs: 380, multiPv: 3 });
        if (cancelled) return;
        setEvaluation(res);
        setIsEvaluating(false);

        if (!inVariation && !isEnded) {
          evalScoreByPlyRef.current.set(snapPly, res.scoreCp);
          const pending = lastHumanMoveForEvalRef.current;
          if (pending && pending.ply === snapPly && pending.fen === snapFen) {
            const prevCp = evalScoreByPlyRef.current.get(snapPly - 1);
            if (prevCp !== undefined) {
              const campSign = pending.move.camp === 'red' ? 1 : -1;
              const deltaCp = (res.scoreCp - prevCp) * campSign;
              if (deltaCp < -220 && (!pending.immediateTag || pending.immediateTag === '开局布阵')) {
                const evalCoach = generateCoachComment({
                  boardBefore: pending.boardBefore,
                  boardAfter: pending.boardAfter,
                  move: pending.move,
                  humanCamp: humanCampRef.current,
                  isAiMode: isAiModeRef.current,
                  persona: coachPersonaRef.current || 'sharp',
                  deltaCp,
                  isMate: pending.isMate,
                });
                if (evalCoach) {
                  setCoachComment(evalCoach);
                }
              }
            }
            lastHumanMoveForEvalRef.current = null;
          }
        }
      } catch {
        if (!cancelled) setIsEvaluating(false);
      }
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [prefs.analysisEnabled, currentPosition.fen, activePly, isExploringVariation, endState]);

  // 一键全盘复盘
  const handleRunReview = async () => {
    if (moves.length === 0 || isReviewing) return;
    setIsReviewing(true);
    setReviewProgress({ completed: 0, total: moves.length + 1 });
    try {
      const reviewed = await engineClient.reviewGame(baseFen, moves, (completed, total) => {
        setReviewProgress({ completed, total });
      });
      setMoves(reviewed);
      showToast('全盘复盘已完成，可查看曲线与着法诊断');
    } finally {
      setIsReviewing(false);
      setReviewProgress(null);
    }
  };

  // 悔棋（沙盒内先退沙盒步，主线退至己方上一步）
  const handleUndo = () => {
    if (isBotThinking) return;
    setPendingTapTarget(null);
    if (sandboxBranch) {
      if (sandboxBranch.activePly > 1) {
        const nextMoves = sandboxBranch.moves.slice(0, sandboxBranch.activePly - 1);
        setSandboxBranch({ ...sandboxBranch, moves: nextMoves, activePly: nextMoves.length });
      } else {
        setSandboxBranch(null);
      }
      setSelectedSquare(null);
      return;
    }
    if (activePly === 0) return;
    const step = opponentMode === 'ai' && currentPosition.turn === humanCamp && activePly >= 2 ? 2 : 1;
    const targetPly = Math.max(0, activePly - step);
    lastHumanMoveForEvalRef.current = null;
    setCoachComment(null);
    setBlockedHint(null);
    setMoves((prev) => prev.slice(0, targetPly));
    setActivePly(targetPly);
    setEndState(null);
    setSealDismissed(false);
    setSelectedSquare(null);
  };

  // 退出沙盒 / 沙盒覆盖为主线
  const handleExitSandbox = () => {
    setSandboxBranch(null);
    setSelectedSquare(null);
    setPendingTapTarget(null);
  };

  const handleCommitSandboxToMainline = () => {
    if (!sandboxBranch) return;
    const keptMain = moves.slice(0, sandboxBranch.branchStartPly);
    const mergedRaw = [...keptMain, ...sandboxBranch.moves.slice(0, sandboxBranch.activePly)];
    const merged = mergedRaw.map((m, idx) => ({ ...m, ply: idx + 1 }));

    const nextEnd = evaluateBoardEndState(
      currentPosition.board,
      currentPosition.turn,
      currentPosition.halfmove,
      currentPosition.repetitionTags
    );
    setMoves(merged);
    setActivePly(merged.length);
    setSandboxBranch(null);
    setSelectedSquare(null);
    setPendingTapTarget(null);
    setEndState(nextEnd);
    setSealDismissed(false);
    if (nextEnd) setClockRunning(false);
    showToast('已将沙盒演练分支为主线棋谱');
  };

  // 支招
  const handleHint = async () => {
    if (endState && !isExploringVariation) return;
    if (!prefs.analysisEnabled) {
      onUpdatePrefs({ analysisEnabled: true });
    }
    setIsEvaluating(true);
    const res = await engineClient.analyze(currentPosition.fen, { maxDepth: 4, timeLimitMs: 480, multiPv: 3 });
    setEvaluation(res);
    setIsEvaluating(false);
    if (res.bestMoveNotation) {
      showToast(`引擎推荐：${res.bestMoveNotation}`);
    }
  };

  // 棋盘箭头计算
  const boardArrows: BoardArrow[] = useMemo(() => {
    if (!prefs.analysisEnabled || !evaluation || (endState && !isExploringVariation)) return [];
    const arr: BoardArrow[] = [];
    if (evaluation.bestMoveIccs) {
      arr.push({
        iccs: evaluation.bestMoveIccs,
        color: '#2A7053',
        label: evaluation.bestMoveNotation || undefined,
      });
    }
    if (evaluation.pvs[1]?.movesIccs[0]) {
      arr.push({
        iccs: evaluation.pvs[1].movesIccs[0],
        color: '#3B6896',
      });
    }
    if (prefs.showThreatArrow && evaluation.threatMoveIccs) {
      arr.push({
        iccs: evaluation.threatMoveIccs,
        color: '#A3332C',
        dashed: true,
      });
    }
    return arr;
  }, [prefs.analysisEnabled, prefs.showThreatArrow, evaluation, endState, isExploringVariation]);

  const handlePlayPvMove = (iccs: string) => {
    if ((endState && !isExploringVariation) || isBotThinking) return;
    const c = iccsToCoords(iccs);
    if (!c) return;
    commitMove(c.fromRow, c.fromCol, c.toRow, c.toCol);
    setMobileSheetOpen(false);
  };

  const requestSafeReset = useCallback(
    (title: string, detail: string, confirmLabel: string, onConfirm: () => void) => {
      if (moves.length >= 2 && !endState) {
        setPendingConfirm({ title, detail, confirmLabel, onConfirm });
      } else {
        onConfirm();
      }
    },
    [moves.length, endState]
  );

  const handleOfferDraw = () => {
    if (endState) return;
    if (opponentMode === 'local-pvp') {
      setEndState({ winner: 'draw', reason: 'draw-agreement', label: '和棋', detail: '双方协议和棋' });
      setSealDismissed(false);
      setClockRunning(false);
      return;
    }
    if (moves.length < 6) {
      showToast('开局未满 3 回合，电脑暂不受理提和');
      return;
    }
    const aiScore = evaluation ? (humanCamp === 'red' ? -evaluation.scoreCp : evaluation.scoreCp) : 0;
    if (aiScore > 120) {
      showToast('电脑评估局面占优，婉拒了您的提和');
    } else {
      setEndState({ winner: 'draw', reason: 'draw-agreement', label: '和棋', detail: '局势平稳，电脑接受提和' });
      setSealDismissed(false);
      setClockRunning(false);
    }
  };

  const handleResign = () => {
    if (endState) return;
    const loser: Camp = opponentMode === 'ai' ? humanCamp : currentPosition.turn;
    const winner: Camp = loser === 'red' ? 'black' : 'red';
    setEndState({
      winner,
      reason: 'resign',
      label: winner === 'red' ? '红方胜' : '黑方胜',
      detail: `${loser === 'red' ? '红方' : '黑方'}主动认输`,
    });
    setSealDismissed(false);
    setClockRunning(false);
  };

  const handleSaveToArchive = () => {
    onSaveGame({
      title: `${redName} 对 ${blackName}（${moves.length}手）`,
      baseFen,
      movesIccs: moves.map((m) => m.iccs),
      redName,
      blackName,
    });
    showToast('已保存至「研盘 · 我的珍藏」');
  };

  // 错题本收集
  const savedMistakeIds = useMemo(
    () => new Set(savedMistakeBook.map((x) => `${x.ply}-${x.badMoveIccs}`)),
    [savedMistakeBook]
  );

  const handleCollectAllMistakes = useCallback(() => {
    if (!onAddMistakes) return;
    const title = `${redName}对${blackName}`;
    let candidates = extractMistakeCandidates(baseFen, moves, title, opponentMode === 'ai' ? humanCamp : undefined);
    if (candidates.length === 0) {
      candidates = extractMistakeCandidates(baseFen, moves, title);
    }
    if (candidates.length === 0) {
      showToast('本局暂未发现疑着/漏着（请先完成全盘复盘）');
      return;
    }
    onAddMistakes(candidates);
    showToast(`已将 ${candidates.length} 道实战错题收入「残局 · 我的错题本」`);
  }, [onAddMistakes, redName, blackName, baseFen, moves, opponentMode, humanCamp, showToast]);

  const handleCollectSingleMistake = useCallback(
    (move: MoveRecord) => {
      if (!onAddMistakes) return;
      const items = extractMistakeCandidates(baseFen, moves, `${redName}对${blackName}`);
      const target = items.find((item) => item.ply === move.ply && item.badMoveIccs === move.iccs);
      if (!target) {
        showToast('该步暂无明确替选正着，无法收入错题本');
        return;
      }
      onAddMistakes([target]);
      showToast(`已将第 ${move.ply} 手「${move.notation}」收入我的错题本`);
    },
    [onAddMistakes, baseFen, moves, redName, blackName, showToast]
  );

  // 战报长图导出
  const handleExportReport = useCallback(async () => {
    if (moves.length === 0 || isExportingReport) return;
    setIsExportingReport(true);
    try {
      const outcome = await shareOrDownloadReport({
        redName,
        blackName,
        openingName: openingMatch?.name,
        board: currentPosition.board,
        flipped,
        boardMaterial: prefs.boardMaterial,
        moves,
        endState,
      });
      showToast(outcome === 'shared' ? '已调起系统分享战报长图' : '战报长图已保存至本地');
    } catch {
      showToast('战报长图生成失败，请稍后重试');
    } finally {
      setIsExportingReport(false);
    }
  }, [moves, isExportingReport, redName, blackName, openingMatch, currentPosition.board, flipped, prefs.boardMaterial, endState, showToast]);

  // 多帧动态 GIF 复盘导出
  const handleExportGif = useCallback(async () => {
    if (moves.length === 0 || isExportingGif) return;
    setIsExportingGif(true);
    setGifProgress(0);
    try {
      const outcome = await exportAnimatedGifReplay({
        redName,
        blackName,
        openingName: openingMatch?.name,
        baseFen,
        moves,
        flipped,
        boardMaterial: prefs.boardMaterial,
        endState,
        onProgress: setGifProgress,
      });
      showToast(outcome === 'shared' ? '已调起系统分享动态复盘 GIF' : '动态复盘 GIF 已保存至本地');
    } catch {
      showToast('动态 GIF 生成失败，请稍后重试');
    } finally {
      setIsExportingGif(false);
    }
  }, [moves, isExportingGif, redName, blackName, openingMatch, baseFen, flipped, prefs.boardMaterial, endState, showToast]);

  const highlights = useMemo(() => detectGameHighlights(moves, endState), [moves, endState]);

  // 终局印章
  const sealStamp: SealStampInfo | null = useMemo(() => {
    if (!endState || sealDismissed || sandboxBranch || activePly < moves.length) return null;
    if (endState.reason === 'perpetual-check' || endState.reason === 'perpetual-chase' || endState.reason === 'perpetual-combined') {
      return { text: '违例判负', tone: endState.winner === 'draw' ? 'draw' : endState.winner };
    }
    if (
      endState.reason === 'draw-repetition' ||
      endState.reason === 'draw-agreement' ||
      endState.reason === 'draw-insufficient' ||
      endState.reason === 'draw-60-moves'
    ) {
      return { text: '和棋', tone: 'draw' };
    }
    if (endState.reason === 'resign') {
      return { text: '认输', tone: endState.winner === 'draw' ? 'draw' : endState.winner };
    }
    if (endState.reason === 'timeout') {
      return { text: '超时', tone: endState.winner === 'draw' ? 'draw' : endState.winner };
    }
    if (endState.reason === 'checkmate') {
      const loserCamp: Camp | null = endState.winner === 'red' ? 'black' : endState.winner === 'black' ? 'red' : null;
      let defeatedKingPos: { row: number; col: number } | null = null;
      if (loserCamp) {
        for (let r = 0; r < 10; r++) {
          for (let c = 0; c < 9; c++) {
            const piece = currentPosition.board[r][c];
            if (piece && piece.type === 'general' && piece.camp === loserCamp) {
              defeatedKingPos = { row: r, col: c };
              break;
            }
          }
          if (defeatedKingPos) break;
        }
      }
      return {
        text: '绝杀',
        tone: endState.winner === 'draw' ? 'draw' : endState.winner,
        variant: 'mate',
        subtitle: endState.detail,
        defeatedKingPos,
        lethalMovePos: currentPosition.lastMove
          ? { row: currentPosition.lastMove.toRow, col: currentPosition.lastMove.toCol }
          : null,
      };
    }
    return {
      text: '困毙',
      tone: endState.winner === 'draw' ? 'draw' : endState.winner,
    };
  }, [endState, sealDismissed, sandboxBranch, activePly, moves.length, currentPosition.board, currentPosition.lastMove]);

  const topCamp: Camp = flipped ? 'red' : 'black';
  const bottomCamp: Camp = flipped ? 'black' : 'red';

  const renderSeatBar = (camp: Camp) => {
    const isRed = camp === 'red';
    const isActiveTurn = !endState && currentPosition.turn === camp;
    const isChecked = !endState && currentPosition.inCheckCamp === camp;
    const name = isRed ? redName : blackName;
    const clockMs = isRed ? redClockMs : blackClockMs;
    const showClock = prefs.clockPreset !== 'none';
    const lowTime = showClock && clockMs <= 30000;
    const isHumanSeat = opponentMode === 'ai' && camp === humanCamp;

    return (
      <div
        className="w-full max-w-[540px] mx-auto px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl border flex items-center justify-between gap-2 xq-elevated"
        style={{
          borderColor: isChecked
            ? 'var(--xq-eval-red)'
            : isActiveTurn
            ? 'var(--xq-accent-gold)'
            : 'var(--xq-border-subtle)',
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full shrink-0"
            style={{ backgroundColor: isRed ? 'var(--xq-eval-red)' : 'var(--xq-eval-black)' }}
            aria-hidden="true"
          />
          <span className="text-xs sm:text-sm font-semibold truncate xq-text-primary">{name}</span>
          {isHumanSeat && (
            <span className="text-[11px] font-mono-tabular whitespace-nowrap xq-text-muted">
              {currentRankInfo.current.shortName} · {rankProfile.elo}
            </span>
          )}
          {isChecked ? (
            <span className="text-[11px] sm:text-xs font-bold whitespace-nowrap" style={{ color: 'var(--xq-eval-red)' }}>
              被将军
            </span>
          ) : (
            isActiveTurn && (
              <span className="text-[11px] sm:text-xs font-medium whitespace-nowrap" style={{ color: 'var(--xq-accent-gold)' }}>
                {opponentMode === 'ai' && camp !== humanCamp && isBotThinking ? '思考中…' : '行棋'}
              </span>
            )
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isHumanSeat && isPromotionTrial && (
            <span className="text-[11px] font-semibold whitespace-nowrap" style={{ color: 'var(--xq-accent-crimson)' }}>
              晋级赛
            </span>
          )}
          {showClock && (
            <span
              className="font-mono-tabular text-xs sm:text-sm font-bold"
              style={{ color: lowTime ? 'var(--xq-eval-red)' : 'var(--xq-text-primary)' }}
            >
              {formatClock(clockMs)}
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,560px)_1fr] gap-5 items-start">
      {/* 左侧主舞台：紧凑一屏排版 */}
      <div className="flex flex-col gap-1.5 sm:gap-2.5">
        {/* 模式快速条 */}
        <div className="w-full max-w-[540px] mx-auto flex items-center justify-between gap-1.5">
          <div
            className="inline-flex p-0.5 sm:p-1 rounded-xl border"
            style={{ backgroundColor: 'var(--xq-bg-surface)', borderColor: 'var(--xq-border-subtle)' }}
          >
            <button
              type="button"
              onClick={() => {
                if (opponentMode === 'ai') return;
                requestSafeReset('切换为人机对弈', '当前双人对局尚未结束，切换模式将开启新局。', '确认切换', () => {
                  setOpponentMode('ai');
                  startNewGame('ai', humanCamp, handicap, prefs.clockPreset);
                });
              }}
              className={`px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                opponentMode === 'ai' ? 'xq-elevated font-semibold shadow-xs xq-text-primary' : 'xq-text-secondary'
              }`}
            >
              人机<span className="hidden sm:inline">对弈</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (opponentMode === 'local-pvp') return;
                requestSafeReset('切换为双人同屏', '当前人机对局尚未结束，切换模式将开启新局。', '确认切换', () => {
                  setOpponentMode('local-pvp');
                  startNewGame('local-pvp', 'red', handicap, prefs.clockPreset);
                });
              }}
              className={`px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                opponentMode === 'local-pvp' ? 'xq-elevated font-semibold shadow-xs xq-text-primary' : 'xq-text-secondary'
              }`}
            >
              双人<span className="hidden sm:inline">同屏</span>
            </button>
            <button
              type="button"
              onClick={() => showToast('联网对战大厅正在接入中，敬请期待')}
              className="px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer xq-text-muted hover:text-[var(--xq-text-secondary)]"
            >
              联机
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {prefs.clockPreset !== 'none' && clockRunning && !endState && (
              <button
                type="button"
                onClick={() => setClockPaused((p) => !p)}
                className="hidden sm:flex min-h-[34px] px-2.5 rounded-lg xq-btn-secondary text-xs items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                {clockPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                <span>{clockPaused ? '继续' : '暂停'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSetupSheetOpen(true)}
              className="min-h-[34px] sm:min-h-[36px] px-2.5 sm:px-3 rounded-lg xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>设置</span>
            </button>
            <button
              type="button"
              onClick={() => onUpdatePrefs({ analysisEnabled: !prefs.analysisEnabled })}
              className={`min-h-[34px] sm:min-h-[36px] px-2.5 sm:px-3 rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                prefs.analysisEnabled ? 'xq-btn-engine-on' : 'xq-btn-secondary'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>{prefs.analysisEnabled ? '分析开' : '分析关'}</span>
            </button>
          </div>
        </div>

        {/* 零基础破冰引导条（仅新手首次进入且未关闭时展示） */}
        {rankProfile.rankedGames === 0 &&
          onboardingCompletedCount < 3 &&
          !firstRunBannerDismissed &&
          moves.length === 0 &&
          onOpenOnboarding && (
            <div
              className="w-full max-w-[540px] mx-auto px-3 py-2 rounded-xl border flex items-center justify-between gap-2 xq-elevated"
              style={{ borderColor: 'var(--xq-accent-gold)' }}
            >
              <button
                type="button"
                onClick={onOpenOnboarding}
                className="flex items-center gap-2 min-w-0 text-left cursor-pointer flex-1"
              >
                <GraduationCap className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                <span className="text-xs font-medium xq-text-primary truncate">
                  完全不会下棋？点这里 3 分钟闯关「棋道破冰」
                </span>
              </button>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={onOpenOnboarding}
                  className="px-2.5 py-1 rounded-lg xq-btn-primary text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                >
                  去学棋
                </button>
                {onDismissFirstRunBanner && (
                  <button
                    type="button"
                    onClick={onDismissFirstRunBanner}
                    aria-label="隐藏入门提示"
                    className="min-w-[28px] min-h-[28px] rounded-lg xq-text-muted hover:text-[var(--xq-text-primary)] flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

        {/* 危险雷达 · 教练语态 · 棋风 MBTI 快捷伴读条 */}
        <div className="w-full max-w-[540px] mx-auto flex items-center justify-between gap-1.5 text-xs">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => onUpdatePrefs({ radarEnabled: prefs.radarEnabled === false })}
              className={`min-h-[32px] px-2.5 rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                prefs.radarEnabled !== false ? 'xq-btn-engine-on' : 'xq-btn-secondary'
              }`}
              title="高亮白送威胁、可白吃目标与高危落点"
            >
              <Radar className="w-3.5 h-3.5" />
              <span>{prefs.radarEnabled !== false ? '雷达开' : '雷达关'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const cycle: CoachPersona[] = ['sharp', 'classic', 'off'];
                const cur = prefs.coachPersona || 'sharp';
                const next = cycle[(cycle.indexOf(cur) + 1) % cycle.length];
                onUpdatePrefs({ coachPersona: next });
                showToast(
                  next === 'sharp' ? '已切换：毒舌锐评教练' : next === 'classic' ? '已切换：国风温雅教练' : '白话教练已静音'
                );
              }}
              className="min-h-[32px] px-2.5 rounded-lg xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <MessageSquareQuote className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
              <span>
                {prefs.coachPersona === 'classic' ? '国风教练' : prefs.coachPersona === 'off' ? '教练关' : '毒舌教练'}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setStyleModalOpen(true)}
            className="min-h-[32px] px-2.5 rounded-lg xq-btn-secondary text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Compass className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-crimson)' }} />
            <span>棋风 · </span>
            <span className="font-mono-tabular font-bold" style={{ color: 'var(--xq-accent-gold)' }}>
              {mbtiArchetype.code}
            </span>
          </button>
        </div>

        {/* 实时胜率条 */}
        {prefs.analysisEnabled && (
          <EvalBar
            winRateRed={evaluation?.winRateRed ?? 50}
            scoreCp={evaluation?.scoreCp ?? 0}
            mateIn={evaluation?.mateIn}
            depth={evaluation?.depth}
            isEvaluating={isEvaluating}
            flipped={flipped}
          />
        )}

        {/* 实时开局定式与吃子净胜子力槽 */}
        <CapturedPiecesBar
          capturedByTop={topCamp === 'red' ? currentPosition.material.capturedByRed : currentPosition.material.capturedByBlack}
          capturedByBottom={bottomCamp === 'red' ? currentPosition.material.capturedByRed : currentPosition.material.capturedByBlack}
          topCamp={topCamp}
          netRedAdvantage={currentPosition.material.netRedAdvantage}
          openingName={openingMatch?.name}
        />

        {renderSeatBar(topCamp)}

        <div className="relative">
          <XiangqiBoard
            board={currentPosition.board}
            flipped={flipped}
            craftStyle={prefs.pieceCraft}
            boardMaterial={prefs.boardMaterial}
            showCoordinates={prefs.showCoordinates}
            selectedSquare={selectedSquare}
            legalTargets={legalTargets}
            lastMove={currentPosition.lastMove}
            arrows={boardArrows}
            moveEffect={moveEffect}
            inkEffectsEnabled={prefs.inkEffectsEnabled !== false}
            inCheckCamp={currentPosition.inCheckCamp}
            sandboxActive={sandboxBranch !== null}
            foulWarningTargets={foulWarningTargets}
            radarThreatSquares={tacticalOverlay?.threatenedSquares}
            radarUnsafeTargets={tacticalOverlay?.unsafeDropTargets}
            radarCaptureTargets={tacticalOverlay?.captureTargets}
            blockedHintSquare={
              blockedHint
                ? {
                    row: blockedHint.row,
                    col: blockedHint.col,
                    blockerPos: blockedHint.blockerPos,
                    label: blockedHint.label,
                  }
                : null
            }
            pendingConfirmTarget={pendingTapTarget}
            sealStamp={sealStamp}
            onDismissSeal={() => setSealDismissed(true)}
            canDragPiece={canDragPiece}
            getLegalTargetsForDrag={getLegalTargetsForDrag}
            onDropMove={handleDropMove}
            onIllegalDrop={handleIllegalDrop}
            onSquareClick={handleSquareClick}
          />

          {/* 轻量 Toast 反馈 */}
          {toastMsg && (
            <div
              className="absolute top-3 left-1/2 -translate-x-1/2 z-30 px-3.5 py-1.5 rounded-xl text-xs font-medium shadow-lg whitespace-nowrap"
              style={{ backgroundColor: 'var(--xq-text-primary)', color: 'var(--xq-text-inverse)' }}
            >
              {toastMsg}
            </div>
          )}
        </div>

        {renderSeatBar(bottomCamp)}

        {/* 白话教练点评 & 危险雷达实时警报条 */}
        {(() => {
          const threats = prefs.radarEnabled !== false && tacticalOverlay ? tacticalOverlay.threatenedSquares : [];
          const hasThreatAlert = threats.length > 0;
          const visibleCoach = prefs.coachPersona !== 'off' ? coachComment : null;
          if (!hasThreatAlert && !visibleCoach) return null;

          return (
            <div
              className="w-full max-w-[540px] mx-auto px-3 py-2 rounded-xl border xq-elevated flex items-start gap-2.5 text-xs"
              style={{
                borderColor: hasThreatAlert
                  ? '#B85A24'
                  : visibleCoach?.tone === 'blunder'
                  ? 'var(--xq-eval-red)'
                  : visibleCoach?.tone === 'praise'
                  ? 'var(--xq-accent-jade)'
                  : 'var(--xq-border-subtle)',
              }}
            >
              {hasThreatAlert ? (
                <Radar className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--xq-eval-red)' }} />
              ) : (
                <MessageSquareQuote
                  className="w-4 h-4 shrink-0 mt-0.5"
                  style={{
                    color:
                      visibleCoach?.tone === 'blunder'
                        ? 'var(--xq-eval-red)'
                        : visibleCoach?.tone === 'praise'
                        ? 'var(--xq-accent-jade)'
                        : 'var(--xq-accent-gold)',
                  }}
                />
              )}
              <div className="min-w-0 flex-1 leading-relaxed">
                {hasThreatAlert ? (
                  <>
                    <span className="font-semibold" style={{ color: 'var(--xq-eval-red)' }}>
                      雷达警报
                    </span>
                    <span className="mx-1.5 xq-text-muted">·</span>
                    <span className="font-medium xq-text-primary">{threats[0].reason}</span>
                    {threats.length > 1 && (
                      <span className="ml-1.5 text-[11px] font-mono-tabular xq-text-muted">
                        （另有 {threats.length - 1} 处子力受攻）
                      </span>
                    )}
                    {visibleCoach && (
                      <div className="text-[11px] xq-text-secondary mt-0.5">{visibleCoach.headline}</div>
                    )}
                  </>
                ) : visibleCoach ? (
                  <>
                    <span
                      className="font-semibold"
                      style={{
                        color:
                          visibleCoach.tone === 'blunder'
                            ? 'var(--xq-eval-red)'
                            : visibleCoach.tone === 'praise'
                            ? 'var(--xq-accent-jade)'
                            : 'var(--xq-accent-gold)',
                      }}
                    >
                      {visibleCoach.tag}
                    </span>
                    <span className="mx-1.5 xq-text-muted">·</span>
                    <span className="font-medium xq-text-primary">{visibleCoach.headline}</span>
                    <div className="text-[11px] xq-text-secondary mt-0.5">{visibleCoach.detail}</div>
                  </>
                ) : null}
              </div>
            </div>
          );
        })()}

        {/* 棋规违例事前预警 */}
        {turnFoulRisk && (
          <div
            className="w-full max-w-[540px] mx-auto px-3 py-1.5 rounded-xl border flex items-center gap-2 xq-elevated text-xs"
            style={{ borderColor: 'var(--xq-eval-red)' }}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-eval-red)' }} />
            <span className="font-medium truncate" style={{ color: 'var(--xq-eval-red)' }}>
              棋规预警：{turnFoulRisk.label}（选子后棋盘将标注「禁/警」警示环）
            </span>
          </div>
        )}

        {/* 二次确认落子提醒 */}
        {pendingTapTarget && (
          <div
            className="w-full max-w-[540px] mx-auto px-3 py-1.5 rounded-xl border flex items-center justify-between gap-2 xq-elevated text-xs"
            style={{ borderColor: 'var(--xq-accent-gold)' }}
          >
            <span className="xq-text-primary">再次点击琥珀圈目标交点即可确认落子</span>
            <button
              type="button"
              onClick={() => setPendingTapTarget(null)}
              className="px-2 py-0.5 rounded-md xq-btn-secondary text-[11px] cursor-pointer whitespace-nowrap"
            >
              取消选择
            </button>
          </div>
        )}

        {/* 试下分支沙盒状态条 */}
        {sandboxBranch ? (
          <div
            className="w-full max-w-[540px] mx-auto px-3 py-1.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 xq-elevated text-xs"
            style={{ borderColor: 'var(--xq-accent-gold)' }}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <GitBranch className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
              <span className="font-semibold xq-text-primary truncate">
                试下沙盒 · 自第 {sandboxBranch.branchStartPly} 手演练第 {sandboxBranch.activePly}/{sandboxBranch.moves.length} 步
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleCommitSandboxToMainline}
                className="px-2.5 py-1 rounded-lg xq-btn-secondary text-[11px] font-medium cursor-pointer whitespace-nowrap"
              >
                覆盖为主线
              </button>
              <button
                type="button"
                onClick={handleExitSandbox}
                className="px-2.5 py-1 rounded-lg xq-btn-primary text-[11px] font-semibold cursor-pointer whitespace-nowrap"
              >
                退出沙盒回主线
              </button>
            </div>
          </div>
        ) : (
          activePly < moves.length && (
            <div
              className="w-full max-w-[540px] mx-auto px-3 py-1.5 rounded-xl border flex items-center justify-between gap-2 xq-elevated text-xs"
              style={{ borderColor: 'var(--xq-accent-gold)' }}
            >
              <span className="xq-text-primary truncate">
                正在回看第 <strong className="font-mono-tabular">{activePly}/{moves.length}</strong> 手 · 走子将开启非破坏性试下沙盒
              </span>
              <button
                type="button"
                onClick={() => {
                  setActivePly(moves.length);
                  setPendingTapTarget(null);
                }}
                className="px-2.5 py-1 rounded-lg xq-btn-primary text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                回到最新
              </button>
            </div>
          )
        )}

        {/* 晋级大吉贺卡 */}
        {promotedBanner && (
          <div
            className="w-full max-w-[540px] mx-auto p-3 rounded-xl border xq-elevated flex items-center justify-between gap-2"
            style={{ borderColor: 'var(--xq-accent-gold)' }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Award className="w-5 h-5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-serif-sc font-bold xq-text-primary">
                  晋级大吉 · 荣升「{promotedBanner.rankName}」
                </div>
                <div className="text-[11px] xq-text-muted font-mono-tabular">
                  本局积分 +{promotedBanner.delta} · 当前 {rankProfile.elo} ELO
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPromotedBanner(null)}
              className="px-2.5 py-1 rounded-lg xq-btn-secondary text-[11px] cursor-pointer shrink-0"
            >
              收起
            </button>
          </div>
        )}

        {/* 终局状态条 */}
        {endState && !sandboxBranch && (
          <div
            className="w-full max-w-[540px] mx-auto p-2.5 sm:p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 xq-elevated"
            style={{ borderColor: 'var(--xq-eval-red)' }}
          >
            <div className="min-w-0">
              <span className="font-serif-sc font-bold text-sm" style={{ color: 'var(--xq-eval-red)' }}>
                {endState.label}
              </span>
              <span className="mx-2 xq-text-muted">·</span>
              <span className="text-xs xq-text-secondary">{endState.detail}</span>
              {lastMatchDelta !== null && (
                <span
                  className="ml-2 font-mono-tabular text-xs font-semibold"
                  style={{ color: lastMatchDelta >= 0 ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)' }}
                >
                  {lastMatchDelta >= 0 ? `+${lastMatchDelta}` : lastMatchDelta} ELO
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {moves.length >= 4 && (
                <button
                  type="button"
                  onClick={() => setStyleModalOpen(true)}
                  className="px-2.5 py-1.5 rounded-lg xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Compass className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
                  <span>棋风名片</span>
                </button>
              )}
              {moves.length > 0 && (
                <>
                  <button
                    type="button"
                    disabled={isExportingGif}
                    onClick={handleExportGif}
                    className="px-2.5 py-1.5 rounded-lg xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    <Film className="w-3.5 h-3.5" />
                    <span className="tabular-nums">{isExportingGif ? `${gifProgress}%` : 'GIF'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isExportingReport}
                    onClick={handleExportReport}
                    className="px-2.5 py-1.5 rounded-lg xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    <ImageDown className="w-3.5 h-3.5" />
                    <span>战报</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => startNewGame()}
                className="px-3 py-1.5 rounded-lg xq-btn-primary text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                再来一局
              </button>
            </div>
          </div>
        )}

        {/* 拇指热区操作带 */}
        <div className="w-full max-w-[540px] mx-auto grid grid-cols-6 gap-1.5">
          <button
            type="button"
            disabled={(sandboxBranch ? sandboxBranch.activePly === 0 : activePly === 0) || isBotThinking}
            onClick={handleUndo}
            className="min-h-[44px] rounded-xl xq-btn-secondary flex flex-col items-center justify-center gap-0.5 text-[11px] cursor-pointer disabled:opacity-40"
          >
            <RotateCcw className="w-4 h-4" />
            <span>{sandboxBranch ? '退步' : '悔棋'}</span>
          </button>
          <button
            type="button"
            disabled={!!endState && !isExploringVariation}
            onClick={handleHint}
            className="min-h-[44px] rounded-xl xq-btn-secondary flex flex-col items-center justify-center gap-0.5 text-[11px] cursor-pointer disabled:opacity-40"
          >
            <Lightbulb className="w-4 h-4" style={{ color: 'var(--xq-accent-gold)' }} />
            <span>支招</span>
          </button>
          <button
            type="button"
            disabled={sandboxBranch ? sandboxBranch.activePly === 0 : activePly === 0}
            onClick={() => {
              setPendingTapTarget(null);
              if (sandboxBranch) {
                setSandboxBranch((sb) => (sb ? { ...sb, activePly: Math.max(0, sb.activePly - 1) } : null));
              } else {
                setActivePly((p) => Math.max(0, p - 1));
              }
            }}
            className="min-h-[44px] rounded-xl xq-btn-secondary flex flex-col items-center justify-center gap-0.5 text-[11px] cursor-pointer disabled:opacity-40"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>上步</span>
          </button>
          <button
            type="button"
            disabled={
              sandboxBranch
                ? sandboxBranch.activePly >= sandboxBranch.moves.length
                : activePly >= moves.length
            }
            onClick={() => {
              setPendingTapTarget(null);
              if (sandboxBranch) {
                setSandboxBranch((sb) =>
                  sb ? { ...sb, activePly: Math.min(sb.moves.length, sb.activePly + 1) } : null
                );
              } else {
                setActivePly((p) => Math.min(moves.length, p + 1));
              }
            }}
            className="min-h-[44px] rounded-xl xq-btn-secondary flex flex-col items-center justify-center gap-0.5 text-[11px] cursor-pointer disabled:opacity-40"
          >
            <ChevronRight className="w-4 h-4" />
            <span>下步</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileSheetOpen(true)}
            className="lg:hidden min-h-[44px] rounded-xl xq-btn-primary flex flex-col items-center justify-center gap-0.5 text-[11px] cursor-pointer"
          >
            <ListOrdered className="w-4 h-4" />
            <span>复盘</span>
          </button>
          <button
            type="button"
            onClick={() => setMoreSheetOpen(true)}
            className="lg:hidden min-h-[44px] rounded-xl xq-btn-secondary flex flex-col items-center justify-center gap-0.5 text-[11px] cursor-pointer"
          >
            <MoreHorizontal className="w-4 h-4" />
            <span>更多</span>
          </button>

          {/* 桌面端直接展开翻转与珍藏 */}
          <button
            type="button"
            onClick={() => setFlipped((f) => !f)}
            className="hidden lg:flex min-h-[44px] rounded-xl xq-btn-secondary flex-col items-center justify-center gap-0.5 text-[11px] cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>翻转</span>
          </button>
          <button
            type="button"
            onClick={handleSaveToArchive}
            className="hidden lg:flex min-h-[44px] rounded-xl xq-btn-secondary flex-col items-center justify-center gap-0.5 text-[11px] cursor-pointer"
          >
            <BookmarkPlus className="w-4 h-4" />
            <span>珍藏</span>
          </button>
        </div>

        {/* 桌面端对局辅助控制 */}
        <div className="hidden lg:flex w-full max-w-[540px] mx-auto items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!!endState}
              onClick={handleOfferDraw}
              className="min-h-[38px] px-2.5 rounded-lg xq-btn-secondary flex items-center gap-1 cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              <Handshake className="w-3.5 h-3.5" />
              <span>{opponentMode === 'ai' ? '提和' : '议和'}</span>
            </button>
            <button
              type="button"
              disabled={!!endState}
              onClick={handleResign}
              className="min-h-[38px] px-2.5 rounded-lg xq-btn-secondary flex items-center gap-1 cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              <Flag className="w-3.5 h-3.5" />
              <span>认输</span>
            </button>
            <button
              type="button"
              onClick={() => setShareModalOpen(true)}
              className="min-h-[38px] px-2.5 rounded-lg xq-btn-secondary flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <QrCode className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
              <span>约战码</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() =>
              requestSafeReset('重开新局', '当前对局正在进行中，确定清空当前棋盘重新开局吗？', '确认重开', () => {
                startNewGame();
              })
            }
            className="min-h-[38px] px-3 rounded-lg xq-btn-secondary font-medium cursor-pointer whitespace-nowrap"
          >
            重开新局
          </button>
        </div>
      </div>

      {/* 桌面端右侧常驻分析工作区 (>=1024px) */}
      <aside className="hidden lg:block rounded-2xl border p-4 xq-surface" style={{ borderColor: 'var(--xq-border-subtle)' }}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold font-serif-sc xq-text-primary">棋局记录与本地引擎分析</h2>
          <span className="text-xs font-mono-tabular xq-text-muted">第 {activePly}/{moves.length} 手</span>
        </div>
        <AnalysisPanel
          moves={moves}
          activePly={activePly}
          evaluation={evaluation}
          analysisEnabled={prefs.analysisEnabled}
          isEvaluating={isEvaluating}
          isReviewing={isReviewing}
          reviewProgress={reviewProgress}
          savedMistakeIds={savedMistakeIds}
          highlights={highlights}
          onSelectPly={(ply) => {
            setSandboxBranch(null);
            setPendingTapTarget(null);
            setActivePly(ply);
          }}
          onPlayPvMove={handlePlayPvMove}
          onRunReview={handleRunReview}
          onToggleAnalysis={() => onUpdatePrefs({ analysisEnabled: !prefs.analysisEnabled })}
          onCollectAllMistakes={handleCollectAllMistakes}
          onCollectSingleMistake={handleCollectSingleMistake}
          onExportReport={handleExportReport}
          isExportingReport={isExportingReport}
          onExportGif={handleExportGif}
          isExportingGif={isExportingGif}
          gifProgress={gifProgress}
        />
      </aside>

      {/* 移动端上拉抽屉：棋谱、引擎与复盘 */}
      {mobileSheetOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex items-end"
          style={{ backgroundColor: 'var(--xq-bg-backdrop)' }}
          onClick={() => setMobileSheetOpen(false)}
        >
          <div
            className="w-full rounded-t-3xl border-t p-4 max-h-[82vh] overflow-y-auto xq-surface"
            style={{ borderColor: 'var(--xq-border-strong)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full mx-auto mb-3" style={{ backgroundColor: 'var(--xq-border-strong)' }} />
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold font-serif-sc xq-text-primary">棋谱与复盘分析</h2>
                <button
                  type="button"
                  onClick={handleSaveToArchive}
                  className="px-2.5 py-1 rounded-lg xq-btn-secondary text-xs flex items-center gap-1 cursor-pointer"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  <span>珍藏</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setMobileSheetOpen(false)}
                aria-label="关闭抽屉"
                className="min-w-[40px] min-h-[40px] rounded-xl xq-btn-secondary flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <AnalysisPanel
              moves={moves}
              activePly={activePly}
              evaluation={evaluation}
              analysisEnabled={prefs.analysisEnabled}
              isEvaluating={isEvaluating}
              isReviewing={isReviewing}
              reviewProgress={reviewProgress}
              savedMistakeIds={savedMistakeIds}
              highlights={highlights}
              onSelectPly={(ply) => {
                setSandboxBranch(null);
                setPendingTapTarget(null);
                setActivePly(ply);
              }}
              onPlayPvMove={handlePlayPvMove}
              onRunReview={handleRunReview}
              onToggleAnalysis={() => onUpdatePrefs({ analysisEnabled: !prefs.analysisEnabled })}
              onCollectAllMistakes={handleCollectAllMistakes}
              onCollectSingleMistake={handleCollectSingleMistake}
              onExportReport={handleExportReport}
              isExportingReport={isExportingReport}
              onExportGif={handleExportGif}
              isExportingGif={isExportingGif}
              gifProgress={gifProgress}
            />
          </div>
        </div>
      )}

      {/* 对局设置与段位匹配抽屉 */}
      {setupSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          style={{ backgroundColor: 'var(--xq-bg-backdrop)' }}
          onClick={() => setSetupSheetOpen(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border p-5 max-h-[88vh] overflow-y-auto xq-elevated"
            style={{ borderColor: 'var(--xq-border-strong)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full mx-auto mb-3 sm:hidden" style={{ backgroundColor: 'var(--xq-border-strong)' }} />
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold font-serif-sc xq-text-primary">棋手段位与对局设定</h3>
              <button
                type="button"
                onClick={() => setSetupSheetOpen(false)}
                className="min-w-[40px] min-h-[40px] rounded-xl xq-btn-secondary flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col gap-4">
              {/* 棋手段位战绩卡 */}
              <div
                className="p-3.5 rounded-2xl border xq-surface flex flex-col gap-2"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Trophy className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                    <span className="font-serif-sc font-bold text-sm xq-text-primary">
                      {currentRankInfo.current.name}
                    </span>
                    <span className="font-mono-tabular text-xs font-semibold" style={{ color: 'var(--xq-accent-gold)' }}>
                      {rankProfile.elo} ELO
                    </span>
                  </div>
                  <span className="text-[11px] font-mono-tabular xq-text-muted">
                    {rankProfile.wins}胜 {rankProfile.losses}负 {rankProfile.draws}和
                  </span>
                </div>

                {currentRankInfo.next && (
                  <div>
                    <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--xq-bg-hover)' }}>
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${currentRankInfo.progressPct}%`, backgroundColor: 'var(--xq-accent-gold)' }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] xq-text-muted mt-1">
                      <span>下一段位：{currentRankInfo.next.name}</span>
                      <span className="font-mono-tabular">
                        {rankProfile.promotionReadyTierId ? '晋级赛资格已解锁' : `差 ${currentRankInfo.pointsToNext} 分`}
                      </span>
                    </div>
                  </div>
                )}

                {rankProfile.promotionReadyTierId && currentRankInfo.next && (
                  <button
                    type="button"
                    onClick={() => {
                      const recDiff = currentRankInfo.next!.recommendedDifficulty;
                      setSetupSheetOpen(false);
                      setOpponentMode('ai');
                      setHumanCamp('red');
                      setHandicap('none');
                      setIsPromotionTrial(true);
                      onUpdatePrefs({ difficulty: recDiff });
                      requestSafeReset(
                        `开启「${currentRankInfo.next!.name}」晋级挑战赛`,
                        `本局须分先战胜「${AI_PROFILE_MAP[recDiff].name}」方可成功晋升段位。`,
                        '迎战晋级',
                        () => {
                          startNewGame('ai', 'red', 'none', prefs.clockPreset, recDiff, true);
                        }
                      );
                    }}
                    className="w-full py-2.5 rounded-xl xq-btn-accent text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer mt-1"
                  >
                    <Award className="w-4 h-4" />
                    <span>开启「{currentRankInfo.next.name}」晋级挑战赛</span>
                  </button>
                )}
              </div>

              {opponentMode === 'ai' && (
                <>
                  <div>
                    <div className="text-xs font-semibold xq-text-secondary mb-2">我方执子</div>
                    <div className="grid grid-cols-2 gap-2">
                      {(['red', 'black'] as Camp[]).map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setHumanCamp(c)}
                          className={`py-2.5 rounded-xl text-xs font-semibold cursor-pointer ${
                            humanCamp === c ? 'xq-btn-primary' : 'xq-btn-secondary'
                          }`}
                        >
                          {c === 'red' ? '执红（先手）' : '执黑（后手）'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-semibold xq-text-secondary mb-2">电脑棋力档位（6 阶匹配）</div>
                    <div className="grid grid-cols-3 gap-2">
                      {AI_DIFFICULTY_PROFILES.map((profile) => {
                        const active = prefs.difficulty === profile.id;
                        return (
                          <button
                            key={profile.id}
                            type="button"
                            onClick={() => {
                              setIsPromotionTrial(false);
                              onUpdatePrefs({ difficulty: profile.id });
                            }}
                            className={`py-2 px-1.5 rounded-xl text-center cursor-pointer ${
                              active ? 'xq-btn-primary font-semibold' : 'xq-btn-secondary'
                            }`}
                          >
                            <div className="text-xs leading-tight">{profile.name}</div>
                            <div className={`text-[10px] mt-0.5 tabular-nums ${active ? 'opacity-90' : 'xq-text-muted'}`}>
                              {profile.rankHint}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              <div>
                <div className="text-xs font-semibold xq-text-secondary mb-2">让子与先手规制</div>
                <div className="grid grid-cols-4 gap-2">
                  {(
                    [
                      ['none', '分先'],
                      ['yield-first', '让先'],
                      ['left-horse', '让左马'],
                      ['double-horse', '让双马'],
                    ] as [HandicapMode, string][]
                  ).map(([id, lbl]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        if (id !== 'none') setIsPromotionTrial(false);
                        setHandicap(id);
                      }}
                      className={`py-2.5 rounded-xl text-xs font-medium cursor-pointer ${
                        handicap === id ? 'xq-btn-primary font-semibold' : 'xq-btn-secondary'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold xq-text-secondary mb-2">包干加秒棋钟</div>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(CLOCK_PRESETS) as ClockPresetId[]).map((cid) => (
                    <button
                      key={cid}
                      type="button"
                      onClick={() => onUpdatePrefs({ clockPreset: cid })}
                      className={`py-2.5 rounded-xl text-xs font-medium cursor-pointer ${
                        prefs.clockPreset === cid ? 'xq-btn-primary font-semibold' : 'xq-btn-secondary'
                      }`}
                    >
                      {CLOCK_PRESETS[cid].label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setSetupSheetOpen(false);
                  requestSafeReset('应用新参数并重开', '修改规制与棋钟将重新开局，确定放弃当前进度吗？', '应用并重开', () => {
                    startNewGame(opponentMode, humanCamp, handicap, prefs.clockPreset, prefs.difficulty, isPromotionTrial);
                  });
                }}
                className="w-full py-3 rounded-xl xq-btn-primary text-sm font-semibold cursor-pointer mt-1"
              >
                应用配置并开始新局
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 移动端「更多操作」抽屉 */}
      {moreSheetOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex items-end"
          style={{ backgroundColor: 'var(--xq-bg-backdrop)' }}
          onClick={() => setMoreSheetOpen(false)}
        >
          <div
            className="w-full rounded-t-3xl border-t p-5 xq-elevated"
            style={{ borderColor: 'var(--xq-border-strong)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full mx-auto mb-3" style={{ backgroundColor: 'var(--xq-border-strong)' }} />
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold font-serif-sc xq-text-primary">更多对局操作</h3>
              <button
                type="button"
                onClick={() => setMoreSheetOpen(false)}
                aria-label="关闭操作菜单"
                className="min-w-[40px] min-h-[40px] rounded-xl xq-btn-secondary flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setFlipped((f) => !f);
                  setMoreSheetOpen(false);
                }}
                className="min-h-[46px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>翻转棋盘</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  handleSaveToArchive();
                  setMoreSheetOpen(false);
                }}
                className="min-h-[46px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-2 cursor-pointer"
              >
                <BookmarkPlus className="w-4 h-4" />
                <span>珍藏本局</span>
              </button>

              <button
                type="button"
                disabled={moves.length === 0 || isExportingReport}
                onClick={() => {
                  setMoreSheetOpen(false);
                  void handleExportReport();
                }}
                className="min-h-[46px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <ImageDown className="w-4 h-4" />
                <span>{isExportingReport ? '生成中…' : '战报长图'}</span>
              </button>

              <button
                type="button"
                disabled={moves.length === 0 || isExportingGif}
                onClick={() => {
                  setMoreSheetOpen(false);
                  void handleExportGif();
                }}
                className="min-h-[46px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <Film className="w-4 h-4" />
                <span className="tabular-nums">{isExportingGif ? `GIF ${gifProgress}%` : '动态 GIF'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMoreSheetOpen(false);
                  setShareModalOpen(true);
                }}
                className="col-span-2 min-h-[46px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-2 cursor-pointer"
              >
                <QrCode className="w-4 h-4" style={{ color: 'var(--xq-accent-gold)' }} />
                <span>生成残局口令与扫码约战图</span>
              </button>

              {prefs.clockPreset !== 'none' && clockRunning && !endState && (
                <button
                  type="button"
                  onClick={() => {
                    setClockPaused((p) => !p);
                    setMoreSheetOpen(false);
                  }}
                  className="col-span-2 min-h-[46px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-2 cursor-pointer"
                >
                  {clockPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                  <span>{clockPaused ? '恢复棋钟计时' : '暂停棋钟计时'}</span>
                </button>
              )}

              <button
                type="button"
                disabled={!!endState}
                onClick={() => {
                  setMoreSheetOpen(false);
                  handleOfferDraw();
                }}
                className="min-h-[46px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
              >
                <Handshake className="w-4 h-4" />
                <span>{opponentMode === 'ai' ? '向电脑提和' : '双方议和'}</span>
              </button>
              <button
                type="button"
                disabled={!!endState}
                onClick={() => {
                  setMoreSheetOpen(false);
                  handleResign();
                }}
                className="min-h-[46px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
              >
                <Flag className="w-4 h-4" />
                <span>认输</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMoreSheetOpen(false);
                  requestSafeReset('重开新局', '当前对局正在进行中，确定清空当前棋盘重新开局吗？', '确认重开', () => {
                    startNewGame();
                  });
                }}
                className="col-span-2 min-h-[46px] px-3 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>重开新局</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 防误触确认弹窗 */}
      {pendingConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'var(--xq-bg-backdrop)' }}
          onClick={() => setPendingConfirm(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border p-5 shadow-2xl xq-elevated flex flex-col gap-4"
            style={{ borderColor: 'var(--xq-border-strong)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3 className="text-base font-bold font-serif-sc xq-text-primary">{pendingConfirm.title}</h3>
              <p className="text-xs xq-text-secondary mt-1.5 leading-relaxed">{pendingConfirm.detail}</p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="min-h-[44px] rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer"
              >
                保留当前对局
              </button>
              <button
                type="button"
                onClick={() => {
                  const fn = pendingConfirm.onConfirm;
                  setPendingConfirm(null);
                  fn();
                }}
                className="min-h-[44px] rounded-xl xq-btn-primary text-xs font-semibold cursor-pointer"
              >
                {pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      <ShareChallengeModal
        open={shareModalOpen}
        title={openingMatch ? `${openingMatch.name} · 对弈残局` : `${redName} vs ${blackName}`}
        subtitle={
          currentPosition.playedMoves.length > 0
            ? `已行棋 ${currentPosition.playedMoves.length} 手 · 扫码继续拆招演练`
            : '扫码直接入局试演'
        }
        fen={currentPosition.playedMoves.length <= 24 ? baseFen : currentPosition.fen}
        movesIccs={
          currentPosition.playedMoves.length <= 24 ? currentPosition.playedMoves.map((m) => m.iccs) : []
        }
        redName={redName}
        blackName={blackName}
        board={currentPosition.board}
        flipped={flipped}
        boardMaterial={prefs.boardMaterial}
        rankLabel={`${currentRankInfo.current.name} · ${rankProfile.elo} ELO`}
        onClose={() => setShareModalOpen(false)}
      />

      <ChessStyleModal
        open={styleModalOpen}
        styleProfile={styleProfile}
        rankProfile={rankProfile}
        onUpdateStyleProfile={(next) => onUpdateStyleProfile?.(next)}
        onClose={() => setStyleModalOpen(false)}
      />
    </div>
  );
};
