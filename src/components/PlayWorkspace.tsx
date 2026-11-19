import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpDown,
  Award,
  BookmarkPlus,
  BookOpen,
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
  Maximize2,
  MessageSquareQuote,
  Minimize2,
  MoreHorizontal,
  Pause,
  Play,
  QrCode,
  Radar,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Undo2,
  X,
} from 'lucide-react';
import { getChessMbtiArchetype, updateStyleProfileFromGame } from '../data/chessMbti';
import { identifyOpeningName } from '../data/openingBook';
import { ALL_BUILTIN_REPERTOIRE_TREES } from '../data/proRepertoires';
import { AI_PROFILE_MAP, getRankForElo } from '../data/rankSystem';
import { detectOpeningDeviation } from '../utils/branchPgn';
import {
  ActiveMatchDraft,
  clearActiveMatchDraft,
  loadActiveMatchDraft,
  saveActiveMatchDraft,
} from '../utils/liveMatchDraft';
import { buildDuelShareUrl, encodeDuelToken } from '../utils/shareProtocol';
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
  PointsWalletState,
  ProRepertoireTree,
  RankProfile,
  RankTier,
  SandboxBranch,
  UserPreferences,
} from '../types/xiangqi';
import { engineClient, extractMistakeCandidates } from '../utils/engineClient';
import { detectGameHighlights } from '../utils/highlights';
import {
  formatGameFingerprint,
  QuotaFeatureId,
} from '../utils/pointsLedger';
import {
  playCheckmateFanfareSound,
  playClockWarningTickSound,
  playGuidedSuccessSound,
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
  PIECE_LABELS,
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
import { CapturedPiecesBar } from './CapturedPiecesBar';
import { ChessStyleModal } from './ChessStyleModal';
import { PlaySetupSheetModal } from './play/PlaySetupSheetModal';
import { ShareChallengeModal } from './ShareChallengeModal';
import { BottomSheetModal } from './ui/BottomSheetModal';
import { SegmentedTabs } from './ui/SegmentedTabs';
import { BoardArrow, BoardMoveEffect, SealStampInfo, XiangqiBoard } from './XiangqiBoard';

export interface ExternalLoadPayload {
  id: number;
  baseFen: string;
  movesIccs: string[];
  redName?: string;
  blackName?: string;
  enableAnalysis?: boolean;
  opponentMode?: PlayOpponentMode;
  handicap?: HandicapMode;
  difficulty?: DifficultyLevel;
  humanCamp?: Camp;
  escortMode?: boolean;
  enableRadar?: boolean;
  enableBlunderGuard?: boolean;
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
  customRepertoires?: ProRepertoireTree[];
  pointsWallet?: PointsWalletState;
  onConsumeFeature?: (params: {
    feature: QuotaFeatureId;
    gameFingerprint?: string;
    isExemptFree?: boolean;
    exemptReason?: string;
    customTitle?: string;
  }) => boolean;
  onCompletePlayMatch?: (plyCount: number) => void;
  onAddMistakes?: (items: MistakePuzzleItem[]) => void;
  onJumpToRepertoire?: (payload: {
    repertoireId: string;
    branchIndex: number;
    cursorPly: number;
  }) => void;
  onSaveCustomRepertoire?: (tree: ProRepertoireTree) => void;
  onRecordRankedResult: (
    outcome: 1 | 0.5 | 0,
    difficulty: DifficultyLevel,
    isPromotionTrial: boolean
  ) => { delta: number; promotedTo: RankTier | null };
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onUpdateStyleProfile?: (next: ChessStyleProfile) => void;
  onDismissFirstRunBanner?: () => void;
  onOpenOnboarding?: () => void;
  onStartEscortMatch?: () => void;
  onSaveGame: (payload: {
    title: string;
    baseFen: string;
    movesIccs: string[];
    redName: string;
    blackName: string;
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
  customRepertoires = [],
  pointsWallet,
  onConsumeFeature,
  onCompletePlayMatch,
  onAddMistakes,
  onJumpToRepertoire,
  onSaveCustomRepertoire,
  onRecordRankedResult,
  onUpdatePrefs,
  onUpdateStyleProfile,
  onDismissFirstRunBanner,
  onOpenOnboarding,
  onStartEscortMatch,
  onSaveGame,
  onTransferToStudy,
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
  const [resumeDraft, setResumeDraft] = useState<ActiveMatchDraft | null>(() => loadActiveMatchDraft());

  // 危险雷达、白话教练、护航防白送拦截与棋风 MBTI 状态
  const [coachComment, setCoachComment] = useState<CoachCommentary | null>(null);
  const [blockedHint, setBlockedHint] = useState<BlockedSquareFeedback | null>(null);
  const [escortMode, setEscortMode] = useState(false);
  const [guardSavesCount, setGuardSavesCount] = useState(0);
  const [guardMutedForGame, setGuardMutedForGame] = useState(false);
  const [pendingBlunderGuard, setPendingBlunderGuard] = useState<{
    fromRow: number;
    fromCol: number;
    toRow: number;
    toCol: number;
    pieceName: string;
    reason: string;
    coachHeadline: string;
    safeSuggestions: string[];
  } | null>(null);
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
  const playMatchRewardedRef = useRef(false);

  // 棋钟状态
  const [redClockMs, setRedClockMs] = useState(CLOCK_PRESETS[prefs.clockPreset].initialMs);
  const [blackClockMs, setBlackClockMs] = useState(CLOCK_PRESETS[prefs.clockPreset].initialMs);
  const [clockRunning, setClockRunning] = useState(false);
  const [clockPaused, setClockPaused] = useState(false);

  // 分析、雷达（仅当前页面独立控制，默认关闭）、复盘、GIF 与约战弹窗状态
  const [analysisEnabled, setAnalysisEnabled] = useState(false);
  const [radarEnabled, setRadarEnabled] = useState(false);
  const [evaluation, setEvaluation] = useState<EngineEvaluation | null>(null);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [isReviewing, setIsReviewing] = useState(false);
  const [reviewProgress, setReviewProgress] = useState<{ completed: number; total: number } | null>(null);
  const [isExportingReport, setIsExportingReport] = useState(false);
  const [isExportingGif, setIsExportingGif] = useState(false);
  const [gifProgress, setGifProgress] = useState(0);
  const [shareModalOpen, setShareModalOpen] = useState(false);

  // P0-A 带教复盘（错招原局重走）与 P1-B AI 拟人短语气泡
  const [guidedReplay, setGuidedReplay] = useState<{
    active: boolean;
    nodes: {
      ply: number;
      camp: Camp;
      fenBefore: string;
      playedNotation: string;
      playedIccs: string;
      bestMoveIccs: string;
      bestMoveNotation: string;
      lossCp: number;
      coachComment?: string;
      isTurningPoint?: boolean;
    }[];
    currentIndex: number;
    attempts: number;
    status: 'prompt' | 'hinted' | 'revealed' | 'resolved';
    feedback: string;
    checking: boolean;
    resolvedMove?: { fromRow: number; fromCol: number; toRow: number; toCol: number };
  } | null>(null);
  const [aiBanterText, setAiBanterText] = useState<string | null>(null);
  const lastBanterPlyRef = useRef<number>(-10);
  const banterTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (banterTimerRef.current !== null) {
        window.clearTimeout(banterTimerRef.current);
      }
    };
  }, []);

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

  // 增量缓存主线各手棋盘快照与循环裁决标签，将步进回看与落子重算从 O(N) 降至 O(1)
  const mainlineCacheRef = useRef<{
    baseFen: string;
    parsedBase: ReturnType<typeof parseFen> | null;
    entries: {
      moveId: string;
      board: BoardMatrix;
      turn: Camp;
      halfmove: number;
      repTag: MoveRepetitionTag;
    }[];
  }>({ baseFen: '', parsedBase: null, entries: [] });

  // 计算当前局面（主线或沙盒分支）对应的棋盘、亚象联循环裁决标签、吃子与子力差
  const currentPosition = useMemo(() => {
    const cache = mainlineCacheRef.current;
    if (cache.baseFen !== baseFen || !cache.parsedBase) {
      cache.baseFen = baseFen;
      cache.parsedBase = parseFen(baseFen);
      cache.entries = [];
    }

    const parsed = cache.parsedBase;
    const mainLimit = sandboxBranch ? Math.min(sandboxBranch.branchStartPly, moves.length) : Math.min(activePly, moves.length);

    // 校验可复用的缓存前缀长度
    let validLen = 0;
    const maxCheck = Math.min(cache.entries.length, moves.length);
    while (validLen < maxCheck && cache.entries[validLen].moveId === moves[validLen].id) {
      validLen++;
    }
    if (validLen < cache.entries.length) {
      cache.entries.length = validLen;
    }

    // 仅对新增未缓存的主线步做增量推演
    for (let i = validLen; i < mainLimit; i++) {
      const prevBoard = i === 0 ? parsed.board : cache.entries[i - 1].board;
      const prevHalfmove = i === 0 ? parsed.halfmove : cache.entries[i - 1].halfmove;
      const m = moves[i];
      const res = applyMoveOnBoard(prevBoard, m.fromRow, m.fromCol, m.toRow, m.toCol);
      const act = classifyMoveRepetitionAction(prevBoard, m.fromRow, m.fromCol, m.toRow, m.toCol, res.nextBoard);
      const nextHalfmove = m.captured ? 0 : prevHalfmove + 1;
      const opp: Camp = m.camp === 'red' ? 'black' : 'red';
      const posKey = m.fenAfter
        ? m.fenAfter.split(' ').slice(0, 2).join(' ')
        : serializeFen(res.nextBoard, opp, 0, 1).split(' ').slice(0, 2).join(' ');
      cache.entries.push({
        moveId: m.id,
        board: res.nextBoard,
        turn: opp,
        halfmove: nextHalfmove,
        repTag: { camp: m.camp, posKey, action: act.action, chasedKeys: act.chasedKeys },
      });
    }

    let board: BoardMatrix = mainLimit === 0 ? parsed.board : cache.entries[mainLimit - 1].board;
    let turn: Camp = mainLimit === 0 ? parsed.turn : cache.entries[mainLimit - 1].turn;
    let halfmove: number = mainLimit === 0 ? parsed.halfmove : cache.entries[mainLimit - 1].halfmove;
    const repetitionTags: MoveRepetitionTag[] = [];
    const playedMoves: MoveRecord[] = [];

    for (let i = 0; i < mainLimit; i++) {
      repetitionTags.push(cache.entries[i].repTag);
      playedMoves.push(moves[i]);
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
        const posKey = m.fenAfter
          ? m.fenAfter.split(' ').slice(0, 2).join(' ')
          : serializeFen(board, opp, 0, 1).split(' ').slice(0, 2).join(' ');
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

    const fen =
      lastPlayed?.fenAfter ??
      serializeFen(board, turn, halfmove, Math.floor(playedMoves.length / 2) + 1);
    const inCheckCamp: Camp | null = lastPlayed
      ? lastPlayed.isCheck
        ? turn
        : null
      : isCampInCheck(board, turn)
      ? turn
      : null;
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

    const nextHumanCamp: Camp = externalLoad.humanCamp || 'red';
    const nextHandicap: HandicapMode = externalLoad.handicap ?? (externalLoad.escortMode ? 'double-horse' : 'none');
    let effectiveBaseFen = externalLoad.baseFen;
    if (externalLoad.movesIccs.length === 0 && externalLoad.handicap && externalLoad.handicap !== 'none') {
      const concededBy: Camp = nextHumanCamp === 'black' ? 'red' : 'black';
      const initH = createInitialBoardForHandicap(nextHandicap, concededBy);
      effectiveBaseFen = serializeFen(initH.board, initH.turn, 0, 1);
    }

    const parsedBase = parseFen(effectiveBaseFen);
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
    playMatchRewardedRef.current = !!extEnd;
    humanThinkMsRef.current = [];
    evalScoreByPlyRef.current.clear();
    lastHumanMoveForEvalRef.current = null;
    turnStartTimeRef.current = Date.now();
    setBlockedHint(null);
    setPendingBlunderGuard(null);
    setGuardSavesCount(0);
    setGuardMutedForGame(false);
    setEscortMode(!!externalLoad.escortMode);
    setHandicap(nextHandicap);
    setHumanCamp(nextHumanCamp);
    setFlipped(nextHumanCamp === 'black');
    setBaseFen(effectiveBaseFen);
    setMoves(builtMoves);
    setActivePly(builtMoves.length);
    setSandboxBranch(null);
    setGuidedReplay(null);
    if (banterTimerRef.current !== null) {
      window.clearTimeout(banterTimerRef.current);
      banterTimerRef.current = null;
    }
    setAiBanterText(null);
    lastBanterPlyRef.current = -10;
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

    if (externalLoad.escortMode) {
      const isSharp = (prefs.coachPersona || 'sharp') === 'sharp';
      setCoachComment({
        id: Date.now(),
        tag: '护航开局',
        tone: 'info',
        headline: isSharp
          ? '护航首战开启！电脑先让双马，还配了大子防白送拦截，放手出车炮吧！'
          : '护航首战已启，敌让双马在先，更有防白送提醒护驾，请稳健行棋。',
        detail: '先出中炮与大车抢占要道，若不小心送大子我会弹窗拉住你。',
      });
    } else {
      setCoachComment(null);
    }

    if (externalLoad.opponentMode) {
      setOpponentMode(externalLoad.opponentMode);
    }
    if (externalLoad.redName) setRedName(externalLoad.redName);
    if (externalLoad.blackName) setBlackName(externalLoad.blackName);

    const prefsPatch: Partial<UserPreferences> = {};
    if (externalLoad.difficulty) prefsPatch.difficulty = externalLoad.difficulty;
    if (externalLoad.enableBlunderGuard !== undefined) prefsPatch.blunderGuardEnabled = externalLoad.enableBlunderGuard;
    if (Object.keys(prefsPatch).length > 0) {
      onUpdatePrefs(prefsPatch);
    }
    setResumeDraft(null);
  }, [externalLoad, onUpdatePrefs, prefs.coachPersona]);

  // 自动断点续盘：未完结实战按落子与设定变更落盘，计时变化仅在切后台/关闭前刷新，避免每秒写 localStorage
  const draftStateRef = useRef<{
    active: boolean;
    payload: Omit<ActiveMatchDraft, 'updatedAt'>;
  }>({
    active: false,
    payload: {
      opponentMode,
      humanCamp,
      handicap,
      difficulty: prefs.difficulty,
      clockPreset: prefs.clockPreset,
      escortMode,
      isPromotionTrial,
      baseFen,
      movesIccs: [],
      redName,
      blackName,
      redClockMs,
      blackClockMs,
    },
  });

  draftStateRef.current = {
    active: !endState && moves.length > 0,
    payload: {
      opponentMode,
      humanCamp,
      handicap,
      difficulty: prefs.difficulty,
      clockPreset: prefs.clockPreset,
      escortMode,
      isPromotionTrial,
      baseFen,
      movesIccs: moves.map((m) => m.iccs),
      redName,
      blackName,
      redClockMs,
      blackClockMs,
    },
  };

  useEffect(() => {
    if (endState) {
      clearActiveMatchDraft();
      setResumeDraft(null);
      return;
    }
    if (moves.length === 0) return;
    setResumeDraft(null);
    const timer = window.setTimeout(() => {
      if (draftStateRef.current.active) {
        saveActiveMatchDraft({
          ...draftStateRef.current.payload,
          updatedAt: Date.now(),
        });
      }
    }, 160);
    return () => window.clearTimeout(timer);
  }, [
    opponentMode,
    humanCamp,
    handicap,
    prefs.difficulty,
    prefs.clockPreset,
    escortMode,
    isPromotionTrial,
    baseFen,
    moves,
    redName,
    blackName,
    endState,
  ]);

  useEffect(() => {
    const flushDraft = () => {
      if (draftStateRef.current.active) {
        saveActiveMatchDraft({
          ...draftStateRef.current.payload,
          updatedAt: Date.now(),
        });
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushDraft();
    };
    window.addEventListener('pagehide', flushDraft);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flushDraft);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const handleResumeDraft = useCallback(() => {
    if (!resumeDraft) return;
    const parsedInit = parseFen(resumeDraft.baseFen);
    let b = parsedInit.board;
    let t: Camp = parsedInit.turn;
    let hm = parsedInit.halfmove;
    const builtMoves: MoveRecord[] = [];
    const repTags: MoveRepetitionTag[] = [];

    for (let i = 0; i < resumeDraft.movesIccs.length; i++) {
      const iccs = resumeDraft.movesIccs[i];
      const coords = iccsToCoords(iccs);
      if (!coords) break;
      const moving = b[coords.fromRow]?.[coords.fromCol];
      if (!moving || moving.camp !== t) break;
      const notation = formatChineseMove(b, coords.fromRow, coords.fromCol, coords.toRow, coords.toCol);
      const { nextBoard, captured } = applyMoveOnBoard(b, coords.fromRow, coords.fromCol, coords.toRow, coords.toCol);
      hm = captured ? 0 : hm + 1;
      const nextTurn: Camp = t === 'red' ? 'black' : 'red';
      const chk = isCampInCheck(nextBoard, nextTurn);
      const fenAfter = serializeFen(nextBoard, nextTurn, hm, Math.floor((i + 1) / 2) + 1);
      const actionInfo = classifyMoveRepetitionAction(b, coords.fromRow, coords.fromCol, coords.toRow, coords.toCol, nextBoard);
      repTags.push({
        camp: t,
        posKey: fenAfter.split(' ').slice(0, 2).join(' '),
        action: actionInfo.action,
        chasedKeys: actionInfo.chasedKeys,
      });
      builtMoves.push({
        id: `draft-${resumeDraft.updatedAt}-${i}`,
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

    const restoredEnd = evaluateBoardEndState(b, t, hm, repTags);
    rankedRecordedRef.current = !!restoredEnd;
    styleRecordedRef.current = !!restoredEnd;
    playMatchRewardedRef.current = !!restoredEnd;
    humanThinkMsRef.current = [];
    evalScoreByPlyRef.current.clear();
    lastHumanMoveForEvalRef.current = null;
    turnStartTimeRef.current = Date.now();
    setOpponentMode(resumeDraft.opponentMode);
    setHumanCamp(resumeDraft.humanCamp);
    setHandicap(resumeDraft.handicap);
    setEscortMode(resumeDraft.escortMode);
    setIsPromotionTrial(resumeDraft.isPromotionTrial);
    setFlipped(resumeDraft.opponentMode === 'ai' && resumeDraft.humanCamp === 'black');
    setBaseFen(resumeDraft.baseFen);
    setMoves(builtMoves);
    setActivePly(builtMoves.length);
    setRedName(resumeDraft.redName);
    setBlackName(resumeDraft.blackName);
    setRedClockMs(resumeDraft.redClockMs);
    setBlackClockMs(resumeDraft.blackClockMs);
    setClockRunning(resumeDraft.clockPreset !== 'none' && !restoredEnd && builtMoves.length > 0);
    setClockPaused(false);
    setSandboxBranch(null);
    setGuidedReplay(null);
    setSelectedSquare(null);
    setPendingTapTarget(null);
    setMoveEffect(null);
    setEndState(restoredEnd);
    setSealDismissed(false);
    setIsBotThinking(false);
    setResumeDraft(null);
    onUpdatePrefs({
      difficulty: resumeDraft.difficulty,
      clockPreset: resumeDraft.clockPreset,
    });
    showToast(`已恢复未完结对局（第 ${builtMoves.length} 手）`);
  }, [resumeDraft, onUpdatePrefs, showToast]);

  const handleDiscardDraft = useCallback(() => {
    clearActiveMatchDraft();
    setResumeDraft(null);
  }, []);

  // 开新局重置
  const startNewGame = useCallback(
    (
      nextMode = opponentMode,
      nextHumanCamp = humanCamp,
      nextHandicap = handicap,
      nextClock = prefs.clockPreset,
      nextDifficulty = prefs.difficulty,
      nextPromotion = isPromotionTrial,
      nextEscortMode = escortMode
    ) => {
      const concededBy: Camp = nextMode === 'ai' && nextHumanCamp === 'black' ? 'red' : 'black';
      const { board, turn } = createInitialBoardForHandicap(nextHandicap, concededBy);
      const nextFen = serializeFen(board, turn, 0, 1);
      clearActiveMatchDraft();
      setResumeDraft(null);
      rankedRecordedRef.current = false;
      styleRecordedRef.current = false;
      playMatchRewardedRef.current = false;
      humanThinkMsRef.current = [];
      evalScoreByPlyRef.current.clear();
      lastHumanMoveForEvalRef.current = null;
      turnStartTimeRef.current = Date.now();
      setCoachComment(null);
      setBlockedHint(null);
      setPendingBlunderGuard(null);
      setGuardSavesCount(0);
      setGuardMutedForGame(false);
      setEscortMode(nextMode === 'ai' && nextEscortMode);
      setBaseFen(nextFen);
      setMoves([]);
      setActivePly(0);
      setSandboxBranch(null);
      setGuidedReplay(null);
      if (banterTimerRef.current !== null) {
        window.clearTimeout(banterTimerRef.current);
        banterTimerRef.current = null;
      }
      setAiBanterText(null);
      lastBanterPlyRef.current = -10;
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
        const aiTitle = nextPromotion
          ? `晋级守关 · ${aiLabel}`
          : nextEscortMode
          ? `护航陪练 · ${aiLabel}`
          : `象棋X · ${aiLabel}`;
        setRedName(nextHumanCamp === 'red' ? '我方（红）' : aiTitle);
        setBlackName(nextHumanCamp === 'black' ? '我方（黑）' : aiTitle);
      } else {
        setIsPromotionTrial(false);
        setRedName('红方棋手');
        setBlackName('黑方棋手');
      }
    },
    [opponentMode, humanCamp, handicap, prefs.clockPreset, prefs.difficulty, isPromotionTrial, escortMode]
  );

  // 是否处于可自由试演的分支模式（已开沙盒或正回看历史棋步）
  const isExploringVariation = sandboxBranch !== null || activePly < moves.length;
  const guidedActive = !!guidedReplay?.active;
  const currentGuidedNode = guidedActive ? guidedReplay.nodes[guidedReplay.currentIndex] ?? null : null;
  const isZenMode = !!prefs.zenModeEnabled;

  // 合法落点计算
  const legalTargets = useMemo(() => {
    if (!selectedSquare || isBotThinking) return [];
    if (guidedActive) {
      if (!currentGuidedNode || guidedReplay?.status === 'resolved' || guidedReplay?.checking) return [];
      const p = currentPosition.board[selectedSquare.row][selectedSquare.col];
      if (!p || p.camp !== currentGuidedNode.camp) return [];
      return getLegalMovesForSquare(currentPosition.board, selectedSquare.row, selectedSquare.col);
    }
    if (endState && !isExploringVariation) return [];
    const p = currentPosition.board[selectedSquare.row][selectedSquare.col];
    if (!p || p.camp !== currentPosition.turn) return [];
    return getLegalMovesForSquare(currentPosition.board, selectedSquare.row, selectedSquare.col);
  }, [selectedSquare, currentPosition, endState, isExploringVariation, isBotThinking, guidedActive, currentGuidedNode, guidedReplay?.status, guidedReplay?.checking]);

  // 危险雷达计算（受攻子力、送子陷阱、白吃/赚子高亮）
  const tacticalOverlay = useMemo(() => {
    if (guidedActive || isZenMode) return null;
    if (!radarEnabled || (endState && !isExploringVariation) || isBotThinking) return null;
    if (opponentMode === 'ai' && currentPosition.turn !== humanCamp && !isExploringVariation) return null;
    return analyzeBoardTactics(currentPosition.board, currentPosition.turn, selectedSquare, legalTargets);
  }, [
    guidedActive,
    isZenMode,
    radarEnabled,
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
    if (guidedActive || !selectedSquare || endState || isBotThinking || sandboxBranch || legalTargets.length === 0) return undefined;
    return getPreMoveFoulWarnings(
      currentPosition.board,
      currentPosition.turn,
      currentPosition.repetitionTags,
      selectedSquare.row,
      selectedSquare.col,
      legalTargets
    );
  }, [guidedActive, selectedSquare, endState, isBotThinking, sandboxBranch, legalTargets, currentPosition]);

  // 当前回合整体违例预警条
  const turnFoulRisk = useMemo(() => {
    if (guidedActive || endState || isBotThinking || sandboxBranch) return null;
    if (opponentMode === 'ai' && currentPosition.turn !== humanCamp && activePly === moves.length) return null;
    return hasTurnFoulRisk(currentPosition.board, currentPosition.turn, currentPosition.repetitionTags);
  }, [guidedActive, endState, isBotThinking, sandboxBranch, opponentMode, currentPosition, humanCamp, activePly, moves.length]);

  const canDragPiece = useCallback(
    (piece: Piece) => {
      if (isBotThinking) return false;
      if (guidedActive) {
        return !!currentGuidedNode && guidedReplay?.status !== 'resolved' && !guidedReplay?.checking && piece.camp === currentGuidedNode.camp;
      }
      if (endState && !isExploringVariation) return false;
      if (!isExploringVariation && opponentMode === 'ai' && currentPosition.turn !== humanCamp) return false;
      return piece.camp === currentPosition.turn;
    },
    [endState, isExploringVariation, isBotThinking, opponentMode, currentPosition.turn, humanCamp, guidedActive, currentGuidedNode, guidedReplay?.status, guidedReplay?.checking]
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

  // 终局后结算每日对弈完赛任务积分（需行棋 >= 10 手）
  useEffect(() => {
    if (!endState || playMatchRewardedRef.current || !onCompletePlayMatch) return;
    if (moves.length < 10) return;
    playMatchRewardedRef.current = true;
    onCompletePlayMatch(moves.length);
  }, [endState, moves.length, onCompletePlayMatch]);

  // 大子防白送前置拦截守卫（覆盖点选与拖拽落子，仅拦截车/马/炮净亏>=350）
  const tryInterceptBlunder = useCallback(
    (fromRow: number, fromCol: number, toRow: number, toCol: number): boolean => {
      const guardActive = escortMode || !!prefs.blunderGuardEnabled;
      if (!guardActive || guardMutedForGame || isExploringVariation || endState) return false;
      if (opponentMode === 'ai' && currentPosition.turn !== humanCamp) return false;

      const moving = currentPosition.board[fromRow][fromCol];
      if (!moving || moving.camp !== currentPosition.turn) return false;
      if (moving.type !== 'rook' && moving.type !== 'horse' && moving.type !== 'cannon') return false;

      const pieceLegals = getLegalMovesForSquare(currentPosition.board, fromRow, fromCol);
      const tactics = analyzeBoardTactics(
        currentPosition.board,
        currentPosition.turn,
        { row: fromRow, col: fromCol },
        pieceLegals
      );
      const unsafe = tactics.unsafeDropTargets.get(`${toRow},${toCol}`);
      if (!unsafe || unsafe.lossValue < 350) return false;

      const pieceLabelMap: Record<'rook' | 'horse' | 'cannon', string> = {
        rook: '大车',
        horse: '马',
        cannon: '炮',
      };
      const pieceName = pieceLabelMap[moving.type];
      const isSharp = (prefs.coachPersona || 'sharp') === 'sharp';
      const coachHeadline = isSharp
        ? `慢着！这步把「${pieceName}」送进虎口了，亏大了！`
        : `且慢落子，此着恐致「${pieceName}」遭白吃之损。`;

      const safeCandidates = pieceLegals.filter((m) => {
        if (m.toRow === toRow && m.toCol === toCol) return false;
        if (tactics.unsafeDropTargets.has(`${m.toRow},${m.toCol}`)) return false;
        const after = applyMoveOnBoard(currentPosition.board, fromRow, fromCol, m.toRow, m.toCol).nextBoard;
        const nextTactics = analyzeBoardTactics(after, currentPosition.turn, null, []);
        return !nextTactics.threatenedSquares.some((sq) => sq.row === m.toRow && sq.col === m.toCol);
      });
      safeCandidates.sort((a, b) => {
        const capA = tactics.captureTargets.get(`${a.toRow},${a.toCol}`);
        const capB = tactics.captureTargets.get(`${b.toRow},${b.toCol}`);
        const score = (q?: string) => (q === 'free' ? 3 : q === 'good' ? 2 : q === 'trade' ? 1 : 0);
        return score(capB) - score(capA);
      });
      const safeSuggestions = safeCandidates
        .slice(0, 2)
        .map((m) => formatChineseMove(currentPosition.board, fromRow, fromCol, m.toRow, m.toCol));

      playInvalidTapSound(prefs.soundEnabled);
      triggerHapticFeedback('invalid', prefs.hapticsEnabled);
      setPendingBlunderGuard({
        fromRow,
        fromCol,
        toRow,
        toCol,
        pieceName,
        reason: unsafe.reason,
        coachHeadline,
        safeSuggestions,
      });
      return true;
    },
    [
      escortMode,
      prefs.blunderGuardEnabled,
      prefs.coachPersona,
      prefs.soundEnabled,
      prefs.hapticsEnabled,
      guardMutedForGame,
      isExploringVariation,
      endState,
      opponentMode,
      currentPosition.turn,
      currentPosition.board,
      humanCamp,
    ]
  );

  // P0-A 带教复盘核心走法判定
  const tryGuidedReplayMove = useCallback(
    async (fromRow: number, fromCol: number, toRow: number, toCol: number) => {
      if (!guidedReplay?.active) return;
      const node = guidedReplay.nodes[guidedReplay.currentIndex];
      if (!node || guidedReplay.status === 'resolved' || guidedReplay.checking) return;

      const iccs = coordsToIccs(fromRow, fromCol, toRow, toCol);
      const notation = formatChineseMove(currentPosition.board, fromRow, fromCol, toRow, toCol);
      setSelectedSquare(null);
      setPendingTapTarget(null);

      const triggerSuccessEffect = () => {
        const { nextBoard, captured } = applyMoveOnBoard(currentPosition.board, fromRow, fromCol, toRow, toCol);
        const oppCamp: Camp = currentPosition.turn === 'red' ? 'black' : 'red';
        const inChk = isCampInCheck(nextBoard, oppCamp);
        setMoveEffect({
          id: Date.now(),
          row: toRow,
          col: toCol,
          isCapture: !!captured,
          isCheck: inChk,
          capturedPiece: captured,
          calloutText: '精妙',
        });
        playWoodClackSound(toRow, toCol, { isCapture: !!captured, isCheck: inChk, enabled: prefs.soundEnabled });
        playGuidedSuccessSound(prefs.soundEnabled);
        speakXiangqiMove(notation, {
          isCapture: !!captured,
          isCheck: inChk,
          enabled: prefs.voiceEnabled,
        });
        triggerHapticFeedback('mate', prefs.hapticsEnabled);
      };

      if (iccs === node.bestMoveIccs) {
        triggerSuccessEffect();
        setGuidedReplay((prev) =>
          prev
            ? {
                ...prev,
                status: 'resolved',
                resolvedMove: { fromRow, fromCol, toRow, toCol },
                feedback: `精准纠偏！正是「${node.bestMoveNotation}」${node.coachComment ? `（${node.coachComment}）` : ''}`,
              }
            : prev
        );
        return;
      }

      if (iccs === node.playedIccs) {
        playInvalidTapSound(prefs.soundEnabled);
        triggerHapticFeedback('invalid', prefs.hapticsEnabled);
        setGuidedReplay((prev) => {
          if (!prev) return prev;
          const nextAttempts = prev.attempts + 1;
          return {
            ...prev,
            attempts: nextAttempts,
            status: nextAttempts >= 2 ? 'revealed' : 'hinted',
            feedback: `这是原局当时走出的「${node.playedNotation}」，换个思路试试看！`,
          };
        });
        return;
      }

      setGuidedReplay((prev) => (prev ? { ...prev, checking: true, feedback: '正在比对这一步与引擎最优解…' } : prev));
      try {
        const res = await engineClient.analyze(node.fenBefore, { maxDepth: 4, timeLimitMs: 320, multiPv: 3 });
        const bestScore = res.pvs[0]?.scoreCp ?? res.scoreCp;
        const matchedPv = res.pvs.find((pv) => pv.movesIccs[0] === iccs);
        const sideSign = node.camp === 'red' ? 1 : -1;
        const loss = matchedPv ? (bestScore - matchedPv.scoreCp) * sideSign : 999;

        if (matchedPv && loss <= 65) {
          triggerSuccessEffect();
          setGuidedReplay((prev) =>
            prev
              ? {
                  ...prev,
                  checking: false,
                  status: 'resolved',
                  resolvedMove: { fromRow, fromCol, toRow, toCol },
                  feedback: `漂亮！走出高水准替代着法「${notation}」（引擎首选为「${node.bestMoveNotation}」）`,
                }
              : prev
          );
          return;
        }
      } catch {
        // fallback to hint
      }

      playInvalidTapSound(prefs.soundEnabled);
      triggerHapticFeedback('invalid', prefs.hapticsEnabled);
      setGuidedReplay((prev) => {
        if (!prev) return prev;
        const nextAttempts = prev.attempts + 1;
        return {
          ...prev,
          checking: false,
          attempts: nextAttempts,
          status: nextAttempts >= 2 ? 'revealed' : 'hinted',
          feedback:
            nextAttempts >= 2
              ? `「${notation}」仍未抓住要点，已为你开启正着对比「${node.bestMoveNotation}」`
              : `「${notation}」偏慢，提示：留意「${node.bestMoveNotation.slice(0, 2)}」一带发力`,
        };
      });
    },
    [guidedReplay, currentPosition.board, currentPosition.turn, prefs.soundEnabled, prefs.voiceEnabled, prefs.hapticsEnabled]
  );

  // 点击棋盘交点（支持带教复盘、可选落子二次确认、大子防白送拦截、阻挡解释）
  const handleSquareClick = useCallback(
    (row: number, col: number) => {
      if (guidedActive) {
        if (!currentGuidedNode || guidedReplay?.status === 'resolved' || guidedReplay?.checking) return;
        const clickedPiece = currentPosition.board[row][col];
        if (selectedSquare) {
          if (selectedSquare.row === row && selectedSquare.col === col) {
            setSelectedSquare(null);
            setPendingTapTarget(null);
            return;
          }
          if (legalTargets.some((t) => t.toRow === row && t.toCol === col)) {
            void tryGuidedReplayMove(selectedSquare.row, selectedSquare.col, row, col);
            return;
          }
        }
        if (clickedPiece && clickedPiece.camp === currentGuidedNode.camp) {
          setSelectedSquare({ row, col });
        } else {
          setSelectedSquare(null);
        }
        return;
      }

      if (endState && !isExploringVariation) {
        showToast('本局已终局，可点「带教复盘」、回看试演，或「再来一局」');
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
          if (tryInterceptBlunder(selectedSquare.row, selectedSquare.col, row, col)) {
            return;
          }
          commitMove(selectedSquare.row, selectedSquare.col, row, col);
          return;
        }
      }

      if (clickedPiece && clickedPiece.camp === currentPosition.turn) {
        setSelectedSquare({ row, col });
        setPendingTapTarget(null);
        setBlockedHint(null);
      } else if (selectedSquare) {
        if (radarEnabled) {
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
      guidedActive,
      currentGuidedNode,
      guidedReplay?.status,
      guidedReplay?.checking,
      tryGuidedReplayMove,
      endState,
      isExploringVariation,
      opponentMode,
      currentPosition,
      humanCamp,
      selectedSquare,
      legalTargets,
      prefs.confirmMove,
      radarEnabled,
      prefs.soundEnabled,
      prefs.hapticsEnabled,
      pendingTapTarget,
      tryInterceptBlunder,
      commitMove,
      showToast,
    ]
  );

  const handleDropMove = useCallback(
    (fromRow: number, fromCol: number, toRow: number, toCol: number) => {
      if (guidedActive) {
        void tryGuidedReplayMove(fromRow, fromCol, toRow, toCol);
        return;
      }
      if ((endState && !isExploringVariation) || isBotThinking) return;
      if (!isExploringVariation && opponentMode === 'ai' && currentPosition.turn !== humanCamp) return;
      setPendingTapTarget(null);
      if (tryInterceptBlunder(fromRow, fromCol, toRow, toCol)) {
        setSelectedSquare({ row: fromRow, col: fromCol });
        return;
      }
      commitMove(fromRow, fromCol, toRow, toCol);
    },
    [
      guidedActive,
      tryGuidedReplayMove,
      endState,
      isExploringVariation,
      isBotThinking,
      opponentMode,
      currentPosition.turn,
      humanCamp,
      tryInterceptBlunder,
      commitMove,
    ]
  );

  const handleIllegalDrop = useCallback(
    (fromRow: number, fromCol: number, toRow: number, toCol: number) => {
      if (guidedActive || (endState && !isExploringVariation) || isBotThinking) return;
      if (!isExploringVariation && opponentMode === 'ai' && currentPosition.turn !== humanCamp) return;
      if (radarEnabled) {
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
      guidedActive,
      endState,
      isExploringVariation,
      isBotThinking,
      opponentMode,
      currentPosition.board,
      currentPosition.turn,
      humanCamp,
      radarEnabled,
      prefs.soundEnabled,
      prefs.hapticsEnabled,
      showToast,
    ]
  );

  // 人机对弈 AI 自动应手（低延迟启动 Worker + 干脆自然的落子节奏）
  useEffect(() => {
    if (opponentMode !== 'ai') return;
    if (endState) return;
    if (sandboxBranch !== null || activePly !== moves.length) return;
    if (currentPosition.turn === humanCamp) return;

    let cancelled = false;
    const thinkStartAt = Date.now();
    const minPaceMs =
      prefs.difficulty === 'novice'
        ? 180
        : prefs.difficulty === 'casual'
        ? 220
        : 260 + Math.floor(Math.random() * 80);

    setIsBotThinking(true);
    const recentFens = [baseFen, ...moves.slice(-12).map((m) => m.fenAfter)];

    const timer = setTimeout(async () => {
      try {
        const res = await engineClient.pickBotMove(currentPosition.fen, prefs.difficulty, recentFens);
        const remainingDelay = Math.max(0, minPaceMs - (Date.now() - thinkStartAt));
        if (remainingDelay > 0) {
          await new Promise((r) => setTimeout(r, remainingDelay));
        }
        if (cancelled) return;
        setIsBotThinking(false);
        if (res.iccs) {
          const coords = iccsToCoords(res.iccs);
          if (coords) {
            const targetPiece = currentPosition.board[coords.toRow][coords.toCol];
            const { nextBoard } = applyMoveOnBoard(
              currentPosition.board,
              coords.fromRow,
              coords.fromCol,
              coords.toRow,
              coords.toCol
            );
            const givesCheck = isCampInCheck(nextBoard, humanCamp);
            commitMove(coords.fromRow, coords.fromCol, coords.toRow, coords.toCol);

            if (prefs.aiBanterEnabled !== false && !prefs.zenModeEnabled) {
              const plyGap = moves.length - lastBanterPlyRef.current;
              let banter: string | null = null;
              if (res.fromBook && moves.length <= 4 && lastBanterPlyRef.current < 0) {
                banter = '按开局定式应对，请先走稳阵脚';
              } else if (givesCheck && plyGap >= 6) {
                banter = '这一手将军，请留神老将退路！';
              } else if (
                targetPiece &&
                (targetPiece.type === 'rook' || targetPiece.type === 'horse' || targetPiece.type === 'cannon') &&
                plyGap >= 6
              ) {
                banter = '收下这枚大子，中局节奏要收紧了';
              }
              if (banter) {
                lastBanterPlyRef.current = moves.length;
                setAiBanterText(banter);
                if (banterTimerRef.current !== null) {
                  window.clearTimeout(banterTimerRef.current);
                }
                banterTimerRef.current = window.setTimeout(() => {
                  setAiBanterText((cur) => (cur === banter ? null : cur));
                  banterTimerRef.current = null;
                }, 3600);
              }
            }
          }
        }
      } catch {
        if (!cancelled) setIsBotThinking(false);
      }
    }, 16);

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
    currentPosition.board,
    humanCamp,
    prefs.difficulty,
    prefs.aiBanterEnabled,
    prefs.zenModeEnabled,
    commitMove,
  ]);

  // 棋钟倒计时（仅在整秒变化或归零时触发状态更新，减少 75% 无效重渲染）
  const lastWarnSecRef = useRef<{ red: number; black: number }>({ red: -1, black: -1 });
  useEffect(() => {
    if (prefs.clockPreset === 'none' || !clockRunning || clockPaused || endState || setupSheetOpen || sandboxBranch) return;
    let lastTick = performance.now();
    const interval = setInterval(() => {
      const now = performance.now();
      const dt = Math.max(0, Math.round(now - lastTick));
      lastTick = now;
      if (currentPosition.turn === 'red') {
        setRedClockMs((prev) => {
          const next = Math.max(0, prev - dt);
          const prevSec = Math.ceil(prev / 1000);
          const nextSec = Math.ceil(next / 1000);
          if (nextSec <= 10 && nextSec > 0 && nextSec !== lastWarnSecRef.current.red) {
            lastWarnSecRef.current.red = nextSec;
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
            return 0;
          }
          return nextSec !== prevSec ? next : prev;
        });
      } else {
        setBlackClockMs((prev) => {
          const next = Math.max(0, prev - dt);
          const prevSec = Math.ceil(prev / 1000);
          const nextSec = Math.ceil(next / 1000);
          if (nextSec <= 10 && nextSec > 0 && nextSec !== lastWarnSecRef.current.black) {
            lastWarnSecRef.current.black = nextSec;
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
            return 0;
          }
          return nextSec !== prevSec ? next : prev;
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
    if (!analysisEnabled) {
      setEvaluation(null);
      setIsEvaluating(false);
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
        const res = await engineClient.analyze(snapFen, { maxDepth: 4, timeLimitMs: 340, multiPv: 3 });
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
    }, 45);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [analysisEnabled, currentPosition.fen, activePly, isExploringVariation, endState]);

  // 一键全盘复盘
  const handleRunReview = async () => {
    if (moves.length === 0 || isReviewing) return;
    const gameFingerprint = formatGameFingerprint(baseFen, moves.map((m) => m.iccs));
    if (onConsumeFeature) {
      const ok = onConsumeFeature({
        feature: 'game_review',
        gameFingerprint,
        customTitle: '全盘深度复盘',
      });
      if (!ok) return;
    }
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

  // P0-A 一键开启「带教复盘（错招原局重走）」
  const handleStartGuidedReplay = async () => {
    if (moves.length < 4 || isReviewing) return;
    let sourceMoves = moves;
    const alreadyReviewed = moves.every((m) => m.deltaCp !== undefined && m.bestMoveIccs !== undefined);
    if (!alreadyReviewed) {
      const gameFingerprint = formatGameFingerprint(baseFen, moves.map((m) => m.iccs));
      if (onConsumeFeature) {
        const ok = onConsumeFeature({
          feature: 'game_review',
          gameFingerprint,
          customTitle: '带教复盘（AI 逐手算路）',
        });
        if (!ok) return;
      }
      setIsReviewing(true);
      setReviewProgress({ completed: 0, total: moves.length + 1 });
      try {
        sourceMoves = await engineClient.reviewGame(baseFen, moves, (completed, total) => {
          setReviewProgress({ completed, total });
        });
        setMoves(sourceMoves);
      } catch {
        showToast('复盘分析遇到了小插曲，请稍后再试');
        return;
      } finally {
        setIsReviewing(false);
        setReviewProgress(null);
      }
    }

    const focusMoves = opponentMode === 'ai' ? sourceMoves.filter((m) => m.camp === humanCamp) : sourceMoves;
    const mistakeList = focusMoves
      .filter((m) => (m.deltaCp ?? 0) <= -150 && m.bestMoveIccs && m.bestMoveIccs !== m.iccs)
      .sort((a, b) => (a.deltaCp ?? 0) - (b.deltaCp ?? 0))
      .slice(0, 3);

    const selectedList =
      mistakeList.length > 0
        ? mistakeList
        : focusMoves
            .filter((m) => m.quality === 'brilliant' && m.bestMoveIccs)
            .slice(0, 2);

    if (selectedList.length === 0) {
      showToast('本局着法十分稳健，暂无需重走纠偏的失着');
      return;
    }

    const nodes = selectedList
      .sort((a, b) => a.ply - b.ply)
      .map((m) => {
        const idxInAll = sourceMoves.findIndex((x) => x.ply === m.ply);
        const fenBefore = idxInAll > 0 ? sourceMoves[idxInAll - 1].fenAfter : baseFen;
        return {
          ply: m.ply,
          camp: m.camp,
          fenBefore,
          playedNotation: m.notation,
          playedIccs: m.iccs,
          bestMoveIccs: m.bestMoveIccs!,
          bestMoveNotation: m.bestMoveNotation || m.bestMoveIccs!,
          lossCp: Math.max(0, -(m.deltaCp ?? 0)),
          coachComment: m.coachComment,
          isTurningPoint: mistakeList.length === 0,
        };
      });

    setSandboxBranch(null);
    setSealDismissed(true);
    setCoachComment(null);
    setSelectedSquare(null);
    setPendingTapTarget(null);
    setActivePly(nodes[0].ply - 1);
    setGuidedReplay({
      active: true,
      nodes,
      currentIndex: 0,
      attempts: 0,
      status: 'prompt',
      feedback: nodes[0].isTurningPoint
        ? `请重现你在第 ${nodes[0].ply} 手走出的妙手「${nodes[0].bestMoveNotation}」`
        : `第 ${nodes[0].ply} 手实战走出了「${nodes[0].playedNotation}」（约亏 ${(nodes[0].lossCp / 100).toFixed(1)} 兵），请直接走更好的应对`,
      checking: false,
    });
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
    if (isBotThinking || (opponentMode === 'ai' && currentPosition.turn !== humanCamp && !isExploringVariation)) {
      showToast('请等待电脑应手后再使用支招');
      return;
    }
    if (onConsumeFeature) {
      const ok = onConsumeFeature({
        feature: 'ai_hint',
        isExemptFree: escortMode,
        exemptReason: '护航首战支招免扣积分',
      });
      if (!ok) return;
    }
    setIsEvaluating(true);
    const res = await engineClient.analyze(currentPosition.fen, { maxDepth: 4, timeLimitMs: 480, multiPv: 3 });
    if (analysisEnabled) {
      setEvaluation(res);
    }
    setIsEvaluating(false);
    if (res.bestMoveNotation) {
      showToast(`引擎推荐：${res.bestMoveNotation}`);
    }
  };

  // 棋盘箭头计算（带教复盘期间仅在二次尝试揭示后显示正着指示）
  const boardArrows: BoardArrow[] = useMemo(() => {
    if (guidedActive && currentGuidedNode) {
      if (guidedReplay?.status === 'revealed') {
        return [
          {
            iccs: currentGuidedNode.bestMoveIccs,
            color: 'var(--xq-accent-jade)',
            label: currentGuidedNode.bestMoveNotation,
          },
        ];
      }
      return [];
    }
    if (!analysisEnabled || !evaluation || (endState && !isExploringVariation)) return [];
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
  }, [guidedActive, currentGuidedNode, guidedReplay?.status, analysisEnabled, prefs.showThreatArrow, evaluation, endState, isExploringVariation]);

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
    showToast('已保存至「研社 · 珍藏」');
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

  // 战报长图导出（按需动态加载 Canvas 渲染模块）
  const handleExportReport = useCallback(async () => {
    if (moves.length === 0 || isExportingReport) return;
    setIsExportingReport(true);
    try {
      const { shareOrDownloadReport } = await import('../utils/shareCardCanvas');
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

  // 多帧动态 GIF 复盘导出（按需动态加载 gifenc 编码模块）
  const handleExportGif = useCallback(async () => {
    if (moves.length === 0 || isExportingGif) return;
    setIsExportingGif(true);
    setGifProgress(0);
    try {
      const { exportAnimatedGifReplay } = await import('../utils/gifExport');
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

  // 三步杀招分解长图海报导出
  const [isExportingKillPoster, setIsExportingKillPoster] = useState(false);

  const handleExportKillPoster = useCallback(async () => {
    if (moves.length < 3 || isExportingKillPoster) return;
    setIsExportingKillPoster(true);
    try {
      const { shareOrDownloadThreeStepKillPoster } = await import('../utils/shareCardCanvas');
      const sliceStart = Math.max(0, moves.length - 3);
      let curBoard = parseFen(baseFen).board;
      for (let i = 0; i < sliceStart; i++) {
        const m = moves[i];
        curBoard = applyMoveOnBoard(curBoard, m.fromRow, m.fromCol, m.toRow, m.toCol).nextBoard;
      }
      const stepTitles = ['引离破卫 · 埋伏杀机', '催杀逼宫 · 锁死退路', '绝杀一击 · 擒王定局'];
      const frames = moves.slice(sliceStart).map((m, idx) => {
        const boardBefore = cloneBoard(curBoard);
        const { nextBoard } = applyMoveOnBoard(curBoard, m.fromRow, m.fromCol, m.toRow, m.toCol);
        curBoard = nextBoard;
        return {
          boardBefore,
          boardAfter: cloneBoard(nextBoard),
          fromRow: m.fromRow,
          fromCol: m.fromCol,
          toRow: m.toRow,
          toCol: m.toCol,
          notation: m.notation,
          camp: m.camp,
          stepTitle: stepTitles[idx] || `关键第 ${idx + 1} 着`,
        };
      });

      const token = encodeDuelToken({
        fen: baseFen,
        movesIccs: moves.slice(0, sliceStart).map((m) => m.iccs),
        title: `${redName} vs ${blackName} · 终局三步杀`,
        redName,
        blackName,
      });

      const outcome = await shareOrDownloadThreeStepKillPoster({
        title: `${openingMatch?.name ? `${openingMatch.name} · ` : ''}三步连环绝杀图谱`,
        subtitle: `${redName}（红） vs ${blackName}（黑） · 第 ${sliceStart + 1}–${moves.length} 手关键杀招分解`,
        frames,
        boardMaterial: prefs.boardMaterial,
        flipped,
        rankName: `${currentRankInfo.current.name}（${rankProfile.elo}）`,
        sealChar: endState?.winner === 'black' ? '勝' : '殺',
        qrUrl: buildDuelShareUrl(token),
      });
      showToast(outcome === 'shared' ? '已调起分享三步杀招长图' : '三步杀招分解长图已保存至本地');
    } catch {
      showToast('三步杀招长图生成失败，请稍后重试');
    } finally {
      setIsExportingKillPoster(false);
    }
  }, [
    moves,
    isExportingKillPoster,
    baseFen,
    redName,
    blackName,
    openingMatch?.name,
    prefs.boardMaterial,
    flipped,
    currentRankInfo.current.name,
    rankProfile.elo,
    endState?.winner,
    showToast,
  ]);

  // 实战开局脱谱诊断（对比内置 12 套 + 自建多分支谱库）
  const openingDeviation = useMemo(() => {
    if (!endState && !analysisEnabled) return null;
    if (moves.length < 3) return null;
    const allReps = [...ALL_BUILTIN_REPERTOIRE_TREES, ...customRepertoires];
    return detectOpeningDeviation({
      baseFen,
      moves,
      playerCamp: opponentMode === 'ai' ? humanCamp : undefined,
      repertoires: allReps,
    });
  }, [endState, analysisEnabled, moves, customRepertoires, baseFen, opponentMode, humanCamp]);

  const highlights = useMemo(() => detectGameHighlights(moves, endState), [moves, endState]);

  const reviewCostHint = '全盘深度复盘免费';

  // 一键将本局前序开局（含谱库正着纠偏分支）转存至个人自建背谱树
  const handleConvertOpeningToRepertoire = useCallback(() => {
    if (!onSaveCustomRepertoire || moves.length < 4) return;
    const maxPlies = Math.min(moves.length, 16);
    const slice = moves.slice(0, maxPlies);
    const pgnTokens: string[] = [];

    for (let i = 0; i < slice.length; i++) {
      const m = slice[i];
      const moveNum = Math.floor(i / 2) + 1;
      if (i % 2 === 0) {
        pgnTokens.push(`${moveNum}. ${m.notation}`);
      } else {
        pgnTokens.push(m.notation);
      }

      // 若当前步恰为脱谱步，自动把谱库推荐正着写入主变注解与括号分支，方便后续多分支背谱
      if (openingDeviation && openingDeviation.divergePly === i + 1) {
        pgnTokens.push(
          `{实战走 ${m.notation}，谱库正着推荐 ${openingDeviation.expectedNotation}${
            openingDeviation.expectedComment ? `：${openingDeviation.expectedComment}` : ''
          }}`
        );
        const varPrefix = i % 2 === 0 ? `${moveNum}. ` : `${moveNum}... `;
        pgnTokens.push(`(${varPrefix}${openingDeviation.expectedNotation} {谱库正着修正路线})`);
      }
    }

    const titleBase = openingMatch?.name || openingDeviation?.repertoireTitle || '实战提炼定式';
    const title = `实战订正 · ${titleBase.slice(0, 12)}`;
    const pgnText = `[Event "${title}"]\n[Red "${redName}"]\n[Black "${blackName}"]\n[Result "*"]\n\n${pgnTokens.join(' ')} *`;

    onSaveCustomRepertoire({
      id: `custom-rep-play-${Date.now()}`,
      title,
      subtitle: `${redName} vs ${blackName} · 前 ${maxPlies} 手${openingDeviation ? '（含正着修正分支）' : ''}`,
      category: '自建谱库',
      recommendedCamp: opponentMode === 'ai' ? humanCamp : 'red',
      difficulty: '进阶',
      pgnText,
      tags: ['实战订正', openingDeviation ? '脱谱纠偏' : '前序提炼'],
      isCustom: true,
      createdAt: Date.now(),
    });
    showToast(`已将前 ${maxPlies} 手（含正着修正）转存至「开局 · 自建谱库」！`);
  }, [
    onSaveCustomRepertoire,
    moves,
    openingDeviation,
    openingMatch?.name,
    redName,
    blackName,
    opponentMode,
    humanCamp,
    showToast,
  ]);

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

  const renderSeatBar = (camp: Camp, isTopSeat = false) => {
    const isRed = camp === 'red';
    const isActiveTurn = !endState && currentPosition.turn === camp;
    const isChecked = !endState && currentPosition.inCheckCamp === camp;
    const name = isRed ? redName : blackName;
    const clockMs = isRed ? redClockMs : blackClockMs;
    const showClock = prefs.clockPreset !== 'none';
    const lowTime = showClock && clockMs <= 30000;
    const isHumanSeat = opponentMode === 'ai' && camp === humanCamp;
    const capturedPieces = isRed ? currentPosition.material.capturedByRed : currentPosition.material.capturedByBlack;
    const visibleCaptured = capturedPieces.slice(0, 5);
    const overflowCaptured = Math.max(0, capturedPieces.length - 5);
    const netAdvForCamp = isRed
      ? currentPosition.material.netRedAdvantage
      : -currentPosition.material.netRedAdvantage;

    const showEmbeddedEval = isTopSeat && !isZenMode && analysisEnabled;
    const winRed = Math.max(4, Math.min(96, evaluation?.winRateRed ?? 50));
    const evalScoreText = evaluation
      ? evaluation.mateIn != null
        ? evaluation.mateIn > 0
          ? `红杀${evaluation.mateIn}`
          : `黑杀${Math.abs(evaluation.mateIn)}`
        : evaluation.scoreCp === 0
        ? '均势'
        : `${evaluation.scoreCp > 0 ? '红' : '黑'}${(Math.abs(evaluation.scoreCp) / 100).toFixed(1)}`
      : isEvaluating
      ? '算路'
      : '均势';

    return (
      <div
        className="xq-board-stage rounded-xl border xq-elevated overflow-hidden"
        style={{
          borderColor: isChecked
            ? 'var(--xq-eval-red)'
            : isActiveTurn
            ? 'var(--xq-accent-gold)'
            : 'var(--xq-border-subtle)',
        }}
      >
        <div className="px-2.5 py-1 sm:px-3 sm:py-1.5 flex items-center justify-between gap-2 min-h-[38px]">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <span
              className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full shrink-0"
              style={{ backgroundColor: isRed ? 'var(--xq-eval-red)' : 'var(--xq-eval-black)' }}
              aria-hidden="true"
            />
            <span className="text-xs sm:text-sm font-semibold truncate xq-text-primary">{name}</span>
            {isHumanSeat && (
              <span className="text-[11px] font-mono-tabular whitespace-nowrap xq-text-muted shrink-0">
                {currentRankInfo.current.shortName} · {rankProfile.elo}
              </span>
            )}
            {isChecked ? (
              <span className="text-[11px] sm:text-xs font-bold whitespace-nowrap shrink-0" style={{ color: 'var(--xq-eval-red)' }}>
                被将军
              </span>
            ) : (
              isActiveTurn && (
                <span className="text-[11px] sm:text-xs font-medium whitespace-nowrap shrink-0" style={{ color: 'var(--xq-accent-gold)' }}>
                  {opponentMode === 'ai' && camp !== humanCamp && isBotThinking ? '思考中…' : '行棋'}
                </span>
              )
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {!isZenMode && visibleCaptured.length > 0 && (
              <span className="hidden min-[380px]:inline-flex items-center gap-0.5 font-serif-sc text-[11px] leading-none">
                {visibleCaptured.map((p, idx) => (
                  <span
                    key={`${p.id}-${idx}`}
                    className="font-bold"
                    style={{ color: p.camp === 'red' ? 'var(--xq-eval-red)' : 'var(--xq-text-primary)' }}
                  >
                    {PIECE_LABELS[p.camp][p.type]}
                  </span>
                ))}
                {overflowCaptured > 0 && (
                  <span className="text-[10px] font-mono-tabular xq-text-muted">+{overflowCaptured}</span>
                )}
                {netAdvForCamp > 0 && (
                  <span className="text-[10px] font-mono-tabular font-semibold ml-0.5" style={{ color: 'var(--xq-accent-jade)' }}>
                    +{netAdvForCamp}
                  </span>
                )}
              </span>
            )}
            {isTopSeat && !isZenMode && openingMatch?.name && visibleCaptured.length === 0 && (
              <span
                className="hidden sm:inline text-[11px] font-serif-sc xq-text-muted max-w-[140px] truncate"
                title={openingMatch.name}
              >
                {openingMatch.name}
              </span>
            )}
            {showEmbeddedEval && (
              <button
                type="button"
                onClick={() => setMobileSheetOpen(true)}
                title="点击查看本地引擎详细局势与着法推荐"
                className="lg:pointer-events-none text-[11px] font-mono-tabular font-semibold whitespace-nowrap cursor-pointer"
                style={{
                  color:
                    (evaluation?.scoreCp ?? 0) > 60
                      ? 'var(--xq-eval-red)'
                      : (evaluation?.scoreCp ?? 0) < -60
                      ? 'var(--xq-text-primary)'
                      : 'var(--xq-accent-gold)',
                }}
              >
                {evalScoreText}
              </button>
            )}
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

        {/* Row 2 底部嵌入式 3px 胜率细线（仅分析开启时显现，零高度跳动） */}
        {showEmbeddedEval && (
          <div
            onClick={() => setMobileSheetOpen(true)}
            role="presentation"
            className="h-[3px] w-full flex cursor-pointer lg:cursor-default"
            style={{ backgroundColor: 'var(--xq-eval-black)' }}
          >
            <div
              className="h-full transition-all duration-300"
              style={{
                width: `${winRed}%`,
                backgroundColor: 'var(--xq-eval-red)',
              }}
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className={
        isZenMode
          ? 'w-full min-w-0 max-w-[580px] mx-auto flex flex-col gap-2'
          : 'w-full min-w-0 grid grid-cols-1 lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)] gap-4 lg:gap-5 items-start'
      }
    >
      {/* 左侧主舞台：棋盘中心主义紧凑一屏 */}
      <div className="min-w-0 flex flex-col gap-1 sm:gap-2">
        {/* 顶部模式与核心开关栏 */}
        <div className="xq-board-stage flex items-center justify-between gap-1.5">
          {!isZenMode ? (
            <SegmentedTabs
              size="sm"
              ariaLabel="对弈模式切换"
              value={opponentMode}
              onChange={(nextMode) => {
                if (nextMode === opponentMode) return;
                if (nextMode === 'ai') {
                  requestSafeReset('切换为实战对弈', '当前双人对局尚未结束，切换模式将开启新局。', '确认切换', () => {
                    setOpponentMode('ai');
                    startNewGame('ai', humanCamp, handicap, prefs.clockPreset);
                  });
                } else {
                  requestSafeReset('切换为双人摆盘', '当前实战对局尚未结束，切换模式将开启新局。', '确认切换', () => {
                    setOpponentMode('local-pvp');
                    startNewGame('local-pvp', 'red', handicap, prefs.clockPreset);
                  });
                }
              }}
              items={[
                {
                  id: 'ai',
                  label: (
                    <>
                      实战<span className="hidden sm:inline">对弈</span>
                    </>
                  ),
                },
                {
                  id: 'local-pvp',
                  label: (
                    <>
                      双人<span className="hidden sm:inline">摆盘</span>
                    </>
                  ),
                },
              ]}
            />
          ) : (
            <div className="text-xs font-serif-sc font-semibold xq-text-secondary">
              静心对弈模式 · 屏息凝神
            </div>
          )}

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {!isZenMode && prefs.clockPreset !== 'none' && clockRunning && !endState && (
              <button
                type="button"
                onClick={() => setClockPaused((p) => !p)}
                className="hidden sm:flex min-h-[38px] px-2.5 rounded-lg xq-btn-secondary text-xs items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                {clockPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                <span>{clockPaused ? '继续' : '暂停'}</span>
              </button>
            )}
            {!isZenMode && (
              <>
                <button
                  type="button"
                  onClick={() => setSetupSheetOpen(true)}
                  title="选择执子、电脑棋力档位、让子与棋钟"
                  className="min-h-[40px] sm:min-h-[38px] px-2 sm:px-2.5 rounded-lg xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Sliders className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    <span className="hidden min-[390px]:inline">棋局</span>设定
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setRadarEnabled((v) => !v)}
                  title="当前页面丢子预警开关（高亮受攻威胁、可白吃目标与高危落点）"
                  className={`min-h-[40px] sm:min-h-[38px] px-2 sm:px-2.5 rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
                    radarEnabled ? 'xq-btn-engine-on' : 'xq-btn-secondary'
                  }`}
                >
                  <Radar className="w-3.5 h-3.5 shrink-0" />
                  <span>{radarEnabled ? '预警开' : '预警关'}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => onUpdatePrefs({ zenModeEnabled: !isZenMode })}
              className={`min-h-[40px] sm:min-h-[38px] px-2 sm:px-2.5 rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
                isZenMode ? 'xq-btn-primary' : 'xq-btn-secondary'
              }`}
              title="隐藏胜率条与辅助伴读条，专注纯棋盘对弈"
            >
              {isZenMode ? <Minimize2 className="w-3.5 h-3.5 shrink-0" /> : <Maximize2 className="w-3.5 h-3.5 shrink-0" />}
              <span>{isZenMode ? '退出静心' : '静心'}</span>
            </button>
          </div>
        </div>

        {/* 自动断点续盘横幅（检测到未完结实战存档时提供一键续弈） */}
        {!isZenMode && resumeDraft && moves.length === 0 && (
          <div
            className="xq-board-stage px-3 py-2 rounded-xl border xq-surface flex items-center justify-between gap-2 text-xs"
            style={{ borderColor: 'var(--xq-accent-gold)' }}
          >
            <div className="min-w-0 truncate xq-text-primary">
              <span className="font-serif-sc font-semibold">检测到未完结对局</span>
              <span className="mx-1.5 xq-text-muted" aria-hidden="true">·</span>
              <span className="font-mono-tabular xq-text-secondary">
                第 {resumeDraft.movesIccs.length} 手
              </span>
              <span className="hidden sm:inline xq-text-muted">
                {' '}· {resumeDraft.redName} 对 {resumeDraft.blackName}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleResumeDraft}
                className="min-h-[40px] px-3 rounded-lg xq-btn-primary text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                继续对局
              </button>
              <button
                type="button"
                onClick={handleDiscardDraft}
                className="min-h-[40px] px-2.5 rounded-lg xq-btn-secondary text-xs cursor-pointer whitespace-nowrap"
              >
                放弃
              </button>
            </div>
          </div>
        )}

        {/* Row 2 · 融合对手席位栏（内联吃子/定式 + 嵌入式 3px 胜率线） */}
        {renderSeatBar(topCamp, true)}

        <div className="relative">
          {(() => {
            const resolvedM = guidedReplay?.status === 'resolved' ? guidedReplay.resolvedMove : undefined;
            const displayBoard = resolvedM
              ? applyMoveOnBoard(currentPosition.board, resolvedM.fromRow, resolvedM.fromCol, resolvedM.toRow, resolvedM.toCol)
                  .nextBoard
              : currentPosition.board;
            const displayLastMove = resolvedM || currentPosition.lastMove;
            const displayCheckCamp = resolvedM
              ? (() => {
                  const opp: Camp = currentPosition.turn === 'red' ? 'black' : 'red';
                  return isCampInCheck(displayBoard, opp) ? opp : null;
                })()
              : currentPosition.inCheckCamp;

            return (
              <XiangqiBoard
                board={displayBoard}
                flipped={flipped}
                craftStyle={prefs.pieceCraft}
                boardMaterial={prefs.boardMaterial}
                showCoordinates={prefs.showCoordinates}
                selectedSquare={selectedSquare}
                legalTargets={legalTargets}
                lastMove={displayLastMove}
                arrows={boardArrows}
                moveEffect={moveEffect}
                inkEffectsEnabled={prefs.inkEffectsEnabled !== false}
                inCheckCamp={displayCheckCamp}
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
                onSwipeStep={
                  (endState !== null || sandboxBranch !== null || opponentMode === 'local-pvp') && !guidedActive
                    ? (dir) => {
                        setSelectedSquare(null);
                        if (sandboxBranch) {
                          if (dir === 'prev' && sandboxBranch.moves.length > 0) {
                            setSandboxBranch((prev) =>
                              prev
                                ? prev.moves.length <= 1
                                  ? null
                                  : { ...prev, moves: prev.moves.slice(0, -1) }
                                : null
                            );
                          }
                          return;
                        }
                        if (dir === 'prev') {
                          setActivePly((p) => Math.max(0, p - 1));
                        } else {
                          setActivePly((p) => Math.min(moves.length, p + 1));
                        }
                      }
                    : undefined
                }
              />
            );
          })()}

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

        {/* 新手护航 / 破冰引导 / 对手短评下沉至棋盘下方，彻底保障棋盘首屏不上下跳动 */}
        {!isZenMode && escortMode && !endState ? (
          <div
            className="xq-board-stage px-2.5 py-1 rounded-xl border flex items-center justify-between gap-2 xq-elevated text-xs"
            style={{ borderColor: 'var(--xq-accent-jade)' }}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-jade)' }} />
              <span className="font-medium xq-text-primary truncate">
                护航首战 · 电脑让双马 · {guardMutedForGame ? '防白送提醒已暂免' : '大子防白送拦截已开'}
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                requestSafeReset('切换标准分先对局', '确定退出让双马护航，开启标准分先对弈吗？', '开启分先', () => {
                  setEscortMode(false);
                  setHandicap('none');
                  onUpdatePrefs({ blunderGuardEnabled: false });
                  startNewGame('ai', 'red', 'none', prefs.clockPreset, prefs.difficulty, false, false);
                })
              }
              className="min-h-[40px] px-2.5 rounded-lg xq-btn-secondary text-[11px] font-medium cursor-pointer whitespace-nowrap shrink-0"
            >
              切换分先
            </button>
          </div>
        ) : !isZenMode &&
          rankProfile.rankedGames === 0 &&
          onboardingCompletedCount >= 12 &&
          !firstRunBannerDismissed &&
          moves.length === 0 &&
          onStartEscortMatch ? (
          <div
            className="xq-board-stage px-2.5 py-1 rounded-xl border flex items-center justify-between gap-1.5 xq-elevated"
            style={{ borderColor: 'var(--xq-accent-jade)' }}
          >
            <button
              type="button"
              onClick={onStartEscortMatch}
              className="flex items-center gap-1.5 min-w-0 text-left cursor-pointer flex-1 min-h-[40px]"
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-jade)' }} />
              <span className="text-xs font-medium xq-text-primary truncate">
                破冰 12 关已毕业 · 一键开启让双马护航首战
              </span>
            </button>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onStartEscortMatch}
                className="min-h-[40px] px-2.5 rounded-lg xq-btn-engine-on text-[11px] font-semibold cursor-pointer whitespace-nowrap"
              >
                开启首战
              </button>
              {onDismissFirstRunBanner && (
                <button
                  type="button"
                  onClick={onDismissFirstRunBanner}
                  aria-label="隐藏护航提示"
                  className="min-w-[40px] min-h-[40px] rounded-lg xq-text-muted hover:text-[var(--xq-text-primary)] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        ) : !isZenMode &&
          rankProfile.rankedGames === 0 &&
          onboardingCompletedCount < 12 &&
          !firstRunBannerDismissed &&
          moves.length === 0 &&
          onOpenOnboarding ? (
          <div
            className="xq-board-stage px-2.5 py-1 rounded-xl border flex items-center justify-between gap-1.5 xq-elevated"
            style={{ borderColor: 'var(--xq-accent-gold)' }}
          >
            <button
              type="button"
              onClick={onOpenOnboarding}
              className="flex items-center gap-1.5 min-w-0 text-left cursor-pointer flex-1 min-h-[40px]"
            >
              <GraduationCap className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
              <span className="text-xs font-medium xq-text-primary truncate">
                {onboardingCompletedCount > 0
                  ? `棋道破冰进行中（${onboardingCompletedCount}/12 关）`
                  : '零基础？3 分钟闯关「棋道破冰 12 关」'}
              </span>
            </button>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onOpenOnboarding}
                className="min-h-[40px] px-2.5 rounded-lg xq-btn-primary text-[11px] font-semibold cursor-pointer whitespace-nowrap"
              >
                {onboardingCompletedCount > 0 ? '继续学棋' : '去学棋'}
              </button>
              {onDismissFirstRunBanner && (
                <button
                  type="button"
                  onClick={onDismissFirstRunBanner}
                  aria-label="隐藏入门提示"
                  className="min-w-[40px] min-h-[40px] rounded-lg xq-text-muted hover:text-[var(--xq-text-primary)] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        ) : null}

        {!isZenMode && aiBanterText && opponentMode === 'ai' && !selectedSquare && (
          <div
            className="xq-board-stage px-2.5 py-1 rounded-xl border xq-elevated text-[11px] xq-text-primary flex items-center justify-between gap-2"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            <span className="truncate">
              <strong style={{ color: 'var(--xq-accent-gold)' }}>{AI_PROFILE_MAP[prefs.difficulty]?.name ?? '棋友'}：</strong>
              {aiBanterText}
            </span>
          </div>
        )}

        {/* 零位移固定单行伴读槽（整合棋规预警 · 雷达警报 · 教练点评 · 教练语态与棋风名片，彻底消除按钮跳动） */}
        {!isZenMode && !guidedActive ? (
          (() => {
            const threats = radarEnabled && tacticalOverlay ? tacticalOverlay.threatenedSquares : [];
            const hasThreatAlert = threats.length > 0;
            const visibleCoach = prefs.coachPersona !== 'off' ? coachComment : null;

            const borderColor = turnFoulRisk
              ? 'var(--xq-eval-red)'
              : hasThreatAlert
              ? 'var(--xq-radar-warn)'
              : visibleCoach?.tone === 'blunder'
              ? 'var(--xq-eval-red)'
              : visibleCoach?.tone === 'praise'
              ? 'var(--xq-accent-jade)'
              : 'var(--xq-border-subtle)';

            const fullDetailTip = turnFoulRisk
              ? `棋规预警：${turnFoulRisk.label}（选子后棋盘将标注「禁/警」警示环）`
              : hasThreatAlert
              ? `受攻预警：${threats[0].reason}${threats.length > 1 ? `（另有 ${threats.length - 1} 处子力受攻）` : ''}`
              : visibleCoach
              ? `${visibleCoach.tag} · ${visibleCoach.headline}${visibleCoach.detail ? ` —— ${visibleCoach.detail}` : ''}`
              : '';

            return (
              <div
                className="xq-board-stage min-h-[42px] px-2.5 py-1 rounded-xl border xq-elevated flex items-center justify-between gap-2 text-xs"
                style={{ borderColor }}
              >
                <div
                  role={fullDetailTip ? 'button' : undefined}
                  tabIndex={fullDetailTip ? 0 : undefined}
                  onClick={() => {
                    if (fullDetailTip) showToast(fullDetailTip);
                  }}
                  onKeyDown={(e) => {
                    if (fullDetailTip && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      showToast(fullDetailTip);
                    }
                  }}
                  title={fullDetailTip || undefined}
                  className={`flex items-center gap-1.5 min-w-0 flex-1 truncate ${fullDetailTip ? 'cursor-pointer' : ''}`}
                >
                  {turnFoulRisk ? (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-eval-red)' }} />
                      <span className="font-semibold truncate" style={{ color: 'var(--xq-eval-red)' }}>
                        棋规预警：{turnFoulRisk.label}
                      </span>
                    </>
                  ) : hasThreatAlert ? (
                    <>
                      <Radar className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-eval-red)' }} />
                      <span className="font-semibold shrink-0" style={{ color: 'var(--xq-eval-red)' }}>
                        受攻预警
                      </span>
                      <span className="xq-text-muted shrink-0">·</span>
                      <span className="font-medium xq-text-primary truncate">{threats[0].reason}</span>
                      {threats.length > 1 && (
                        <span className="text-[11px] font-mono-tabular xq-text-muted shrink-0">
                          +{threats.length - 1}
                        </span>
                      )}
                    </>
                  ) : visibleCoach ? (
                    <>
                      <MessageSquareQuote
                        className="w-3.5 h-3.5 shrink-0"
                        style={{
                          color:
                            visibleCoach.tone === 'blunder'
                              ? 'var(--xq-eval-red)'
                              : visibleCoach.tone === 'praise'
                              ? 'var(--xq-accent-jade)'
                              : 'var(--xq-accent-gold)',
                        }}
                      />
                      <span
                        className="font-semibold shrink-0"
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
                      <span className="xq-text-muted shrink-0">·</span>
                      <span className="font-medium xq-text-primary truncate">
                        {visibleCoach.headline}
                        {visibleCoach.detail ? ` · ${visibleCoach.detail}` : ''}
                      </span>
                    </>
                  ) : (
                    <span className="xq-text-muted truncate">
                      {endState
                        ? `${endState.label} · 可点击复盘或再来一局`
                        : isBotThinking
                        ? '电脑思考应手中…'
                        : currentPosition.turn === 'red'
                        ? '红方行棋 · 轻点选子或拖拽落子'
                        : '黑方行棋 · 轻点选子或拖拽落子'}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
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
                    title="切换白话教练点评风格"
                    className="min-h-[38px] px-2.5 rounded-lg xq-btn-secondary text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <MessageSquareQuote className="w-3 h-3 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                    <span>
                      {prefs.coachPersona === 'classic' ? '国风' : prefs.coachPersona === 'off' ? '教练关' : '毒舌'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setStyleModalOpen(true)}
                    title="查看我的棋风四维图谱与 MBTI 称号"
                    className="min-h-[38px] px-2.5 rounded-lg xq-btn-secondary text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Compass className="w-3 h-3 shrink-0" style={{ color: 'var(--xq-accent-crimson)' }} />
                    <span className="hidden min-[380px]:inline">棋风·</span>
                    <span className="font-mono-tabular font-bold" style={{ color: 'var(--xq-accent-gold)' }}>
                      {mbtiArchetype.code}
                    </span>
                  </button>
                </div>
              </div>
            );
          })()
        ) : (
          turnFoulRisk && (
            <div
              className="xq-board-stage px-3 py-1.5 rounded-xl border flex items-center gap-2 xq-elevated text-xs"
              style={{ borderColor: 'var(--xq-eval-red)' }}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-eval-red)' }} />
              <span className="font-medium truncate" style={{ color: 'var(--xq-eval-red)' }}>
                棋规预警：{turnFoulRisk.label}（选子后棋盘将标注「禁/警」警示环）
              </span>
            </div>
          )
        )}

        {/* 二次确认落子提醒 */}
        {pendingTapTarget && (
          <div
            className="xq-board-stage px-3 py-1.5 rounded-xl border flex items-center justify-between gap-2 xq-elevated text-xs"
            style={{ borderColor: 'var(--xq-accent-gold)' }}
          >
            <span className="xq-text-primary">再次点击琥珀圈目标交点即可确认落子</span>
            <button
              type="button"
              onClick={() => setPendingTapTarget(null)}
              className="min-h-[40px] px-2.5 rounded-lg xq-btn-secondary text-[11px] font-medium cursor-pointer whitespace-nowrap"
            >
              取消选择
            </button>
          </div>
        )}

        {/* 试下分支沙盒状态条（带教复盘期间隐藏普通回看提示） */}
        {sandboxBranch ? (
          <div
            className="xq-board-stage px-3 py-1.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 xq-elevated text-xs"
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
                className="min-h-[38px] px-2.5 rounded-lg xq-btn-secondary text-[11px] font-medium cursor-pointer whitespace-nowrap"
              >
                覆盖为主线
              </button>
              <button
                type="button"
                onClick={handleExitSandbox}
                className="min-h-[38px] px-2.5 rounded-lg xq-btn-primary text-[11px] font-semibold cursor-pointer whitespace-nowrap"
              >
                退出沙盒回主线
              </button>
            </div>
          </div>
        ) : (
          !guidedActive &&
          activePly < moves.length && (
            <div
              className="xq-board-stage px-3 py-1.5 rounded-xl border flex items-center justify-between gap-2 xq-elevated text-xs"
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
                className="min-h-[38px] px-2.5 rounded-lg xq-btn-primary text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                回到最新
              </button>
            </div>
          )
        )}

        {/* P0-A 带教复盘（错招原局重走交互条） */}
        {guidedActive && currentGuidedNode && (
          <div
            className="xq-board-stage p-3 rounded-xl border xq-elevated flex flex-col gap-2"
            style={{
              borderColor:
                guidedReplay.status === 'resolved' ? 'var(--xq-accent-jade)' : 'var(--xq-accent-gold)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold xq-text-primary flex items-center gap-1.5 min-w-0">
                <GraduationCap className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                <span className="truncate font-mono-tabular">
                  带教复盘 · 第 {guidedReplay.currentIndex + 1}/{guidedReplay.nodes.length} 题（第 {currentGuidedNode.ply} 手）
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setGuidedReplay(null);
                  setActivePly(moves.length);
                  setSelectedSquare(null);
                }}
                className="min-h-[40px] px-2.5 rounded-lg xq-btn-secondary text-[11px] font-medium cursor-pointer whitespace-nowrap shrink-0"
              >
                退出带教
              </button>
            </div>
            <div
              className="text-xs leading-relaxed"
              style={{
                color: guidedReplay.status === 'resolved' ? 'var(--xq-accent-jade)' : 'var(--xq-text-primary)',
              }}
            >
              {guidedReplay.feedback}
            </div>
            <div className="flex items-center justify-end gap-2">
              {guidedReplay.attempts >= 1 &&
                guidedReplay.status !== 'resolved' &&
                guidedReplay.status !== 'revealed' && (
                  <button
                    type="button"
                    onClick={() =>
                      setGuidedReplay((prev) =>
                        prev
                          ? {
                              ...prev,
                              status: 'revealed',
                              feedback: `已标注正着箭头，请沿着棋盘绿色指引走出「${currentGuidedNode.bestMoveNotation}」`,
                            }
                          : prev
                      )
                    }
                    className="min-h-[42px] px-3 rounded-lg xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap"
                  >
                    查看正着指示
                  </button>
                )}
              {guidedReplay.status === 'resolved' && (
                <button
                  type="button"
                  onClick={() => {
                    const nextIdx = guidedReplay.currentIndex + 1;
                    if (nextIdx >= guidedReplay.nodes.length) {
                      setGuidedReplay(null);
                      setActivePly(moves.length);
                      showToast('本局重点纠偏全部完成！');
                      return;
                    }
                    const nextNode = guidedReplay.nodes[nextIdx];
                    setActivePly(nextNode.ply - 1);
                    setSelectedSquare(null);
                    setGuidedReplay({
                      ...guidedReplay,
                      currentIndex: nextIdx,
                      attempts: 0,
                      status: 'prompt',
                      resolvedMove: undefined,
                      feedback: nextNode.isTurningPoint
                        ? `请重现你在第 ${nextNode.ply} 手走出的妙手「${nextNode.bestMoveNotation}」`
                        : `第 ${nextNode.ply} 手实战走出了「${nextNode.playedNotation}」（约亏 ${(nextNode.lossCp / 100).toFixed(1)} 兵），请重走更佳应手`,
                      checking: false,
                    });
                  }}
                  className="min-h-[42px] px-3.5 rounded-lg xq-btn-primary text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  {guidedReplay.currentIndex + 1 >= guidedReplay.nodes.length ? '完成带教复盘' : '下一关键手'}
                </button>
              )}
            </div>
          </div>
        )}

        {/* 晋级大吉贺卡 */}
        {!isZenMode && promotedBanner && (
          <div
            className="xq-board-stage p-3 rounded-xl border xq-elevated flex items-center justify-between gap-2"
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
              className="min-h-[40px] px-3 rounded-lg xq-btn-secondary text-[11px] cursor-pointer shrink-0"
            >
              收起
            </button>
          </div>
        )}

        {/* 终局状态条（含带教复盘 CTA 与护航首胜反馈） */}
        {endState && !sandboxBranch && !guidedActive && (
          <div
            className="xq-board-stage p-2.5 sm:p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 xq-elevated"
            style={{
              borderColor:
                escortMode && endState.winner === humanCamp ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)',
            }}
          >
            <div className="min-w-0">
              <span
                className="font-serif-sc font-bold text-sm"
                style={{
                  color:
                    escortMode && endState.winner === humanCamp ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)',
                }}
              >
                {escortMode && endState.winner === humanCamp ? '护航首胜达成' : endState.label}
              </span>
              <span className="mx-2 xq-text-muted">·</span>
              <span className="text-xs xq-text-secondary">
                {escortMode && endState.winner === humanCamp
                  ? guardSavesCount > 0
                    ? `本局成功避开 ${guardSavesCount} 次大子白送，准备就绪！`
                    : '零失误拿下让双马首胜，可以挑战正式分先对局啦！'
                  : endState.detail}
              </span>
              {lastMatchDelta !== null && (
                <span
                  className="ml-2 font-mono-tabular text-xs font-semibold"
                  style={{ color: lastMatchDelta >= 0 ? 'var(--xq-accent-jade)' : 'var(--xq-eval-red)' }}
                >
                  {lastMatchDelta >= 0 ? `+${lastMatchDelta}` : lastMatchDelta} ELO
                </span>
              )}
            </div>
            <div className="flex items-center flex-wrap gap-1.5">
              {onTransferToStudy && moves.length >= 2 && (
                <button
                  type="button"
                  onClick={() =>
                    onTransferToStudy({
                      baseFen,
                      movesIccs: moves.map((m) => m.iccs),
                      currentPly: moves.length,
                      flipped,
                      title: openingMatch?.name ? `实战复盘 · ${openingMatch.name}` : '实战对弈复盘',
                      redName,
                      blackName,
                      autoRunReview: true,
                    })
                  }
                  className="min-h-[40px] px-3 rounded-lg xq-btn-primary text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>转入拆棋复盘</span>
                </button>
              )}
              {moves.length >= 4 && (
                <button
                  type="button"
                  onClick={() => setStyleModalOpen(true)}
                  className="hidden sm:flex min-h-[40px] px-2.5 rounded-lg xq-btn-secondary text-xs font-medium items-center gap-1 cursor-pointer whitespace-nowrap"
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
                    className="hidden sm:flex min-h-[40px] px-2.5 rounded-lg xq-btn-secondary text-xs font-medium items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    <Film className="w-3.5 h-3.5" />
                    <span className="tabular-nums">{isExportingGif ? `${gifProgress}%` : 'GIF'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isExportingReport}
                    onClick={handleExportReport}
                    className="hidden sm:flex min-h-[40px] px-2.5 rounded-lg xq-btn-secondary text-xs font-medium items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    <ImageDown className="w-3.5 h-3.5" />
                    <span>战报</span>
                  </button>
                  {moves.length >= 3 && (
                    <button
                      type="button"
                      disabled={isExportingKillPoster}
                      onClick={handleExportKillPoster}
                      className="hidden sm:flex min-h-[40px] px-2.5 rounded-lg xq-btn-secondary text-xs font-medium items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50"
                    >
                      <Award className="w-3.5 h-3.5" style={{ color: 'var(--xq-eval-red)' }} />
                      <span>{isExportingKillPoster ? '合成中…' : '三步杀图'}</span>
                    </button>
                  )}
                </>
              )}
              {escortMode && endState.winner === humanCamp ? (
                <button
                  type="button"
                  onClick={() => {
                    setEscortMode(false);
                    setHandicap('none');
                    onUpdatePrefs({ blunderGuardEnabled: false });
                    startNewGame('ai', 'red', 'none', prefs.clockPreset, 'novice', false, false);
                  }}
                  className="min-h-[40px] px-3 rounded-lg xq-btn-engine-on text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  开启正式分先对局
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => startNewGame()}
                  className="min-h-[40px] px-3 rounded-lg xq-btn-primary text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  再来一局
                </button>
              )}
            </div>
          </div>
        )}

        {/* 拇指热区主操作栏（高频优先：悔棋 · 支招 · 上步 · 下步 · 棋谱/翻转 · 更多/重开） */}
        <div className="xq-board-stage grid grid-cols-6 gap-1 sm:gap-1.5">
          <button
            type="button"
            disabled={guidedActive || (sandboxBranch ? sandboxBranch.activePly === 0 : activePly === 0) || isBotThinking}
            onClick={handleUndo}
            className="min-h-[44px] rounded-xl xq-btn-secondary flex flex-col items-center justify-center gap-0.5 text-[11px] whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
          >
            <Undo2 className="w-4 h-4" />
            <span>{sandboxBranch ? '退步' : '悔棋'}</span>
          </button>
          <button
            type="button"
            disabled={
              guidedActive ||
              (!!endState && !isExploringVariation) ||
              isBotThinking ||
              (opponentMode === 'ai' && currentPosition.turn !== humanCamp && !isExploringVariation)
            }
            onClick={handleHint}
            title="本地引擎实时支招（100% 免费开放）"
            className="min-h-[44px] rounded-xl xq-btn-secondary flex flex-col items-center justify-center gap-0.5 text-[11px] whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
          >
            <Lightbulb className="w-4 h-4" style={{ color: 'var(--xq-accent-gold)' }} />
            <span>支招</span>
          </button>
          <button
            type="button"
            disabled={guidedActive || (sandboxBranch ? sandboxBranch.activePly === 0 : activePly === 0)}
            onClick={() => {
              setPendingTapTarget(null);
              if (sandboxBranch) {
                setSandboxBranch((sb) => (sb ? { ...sb, activePly: Math.max(0, sb.activePly - 1) } : null));
              } else {
                setActivePly((p) => Math.max(0, p - 1));
              }
            }}
            className="min-h-[44px] rounded-xl xq-btn-secondary flex flex-col items-center justify-center gap-0.5 text-[11px] whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>上步</span>
          </button>
          <button
            type="button"
            disabled={
              guidedActive ||
              (sandboxBranch
                ? sandboxBranch.activePly >= sandboxBranch.moves.length
                : activePly >= moves.length)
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
            className="min-h-[44px] rounded-xl xq-btn-secondary flex flex-col items-center justify-center gap-0.5 text-[11px] whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
          >
            <ChevronRight className="w-4 h-4" />
            <span>下步</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileSheetOpen(true)}
            className="lg:hidden min-h-[44px] rounded-xl xq-btn-primary flex flex-col items-center justify-center gap-0.5 text-[11px] whitespace-nowrap cursor-pointer"
          >
            <ListOrdered className="w-4 h-4" />
            <span>棋谱</span>
          </button>
          <button
            type="button"
            onClick={() => setMoreSheetOpen(true)}
            className="lg:hidden min-h-[44px] rounded-xl xq-btn-secondary flex flex-col items-center justify-center gap-0.5 text-[11px] whitespace-nowrap cursor-pointer"
          >
            <MoreHorizontal className="w-4 h-4" />
            <span>更多</span>
          </button>

          {/* 桌面端高频操作直接呈现：翻转与重开 */}
          <button
            type="button"
            onClick={() => setFlipped((f) => !f)}
            title="上下翻转棋盘（红黑视角互换）"
            className="hidden lg:flex min-h-[44px] rounded-xl xq-btn-secondary flex-col items-center justify-center gap-0.5 text-[11px] whitespace-nowrap cursor-pointer"
          >
            <ArrowUpDown className="w-4 h-4" />
            <span>翻转</span>
          </button>
          <button
            type="button"
            onClick={() =>
              requestSafeReset('重开新局', '当前对局正在进行中，确定清空当前棋盘重新开局吗？', '确认重开', () => {
                startNewGame();
              })
            }
            className="hidden lg:flex min-h-[44px] rounded-xl xq-btn-secondary flex-col items-center justify-center gap-0.5 text-[11px] whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>重开</span>
          </button>
        </div>

        {/* 桌面端二级低频操作栏（静心模式隐藏） */}
        {!isZenMode && (
          <div className="hidden lg:flex xq-board-stage items-center justify-between gap-2 text-xs">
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
            </div>
            <div className="flex items-center gap-1.5">
              {onTransferToStudy && (
                <button
                  type="button"
                  onClick={() =>
                    onTransferToStudy({
                      baseFen,
                      movesIccs: moves.map((m) => m.iccs),
                      currentPly: activePly,
                      flipped,
                      title: openingMatch?.name ? `拆棋 · ${openingMatch.name}` : '实战转入拆棋',
                      redName,
                      blackName,
                      autoRunReview: moves.length >= 2,
                    })
                  }
                  className="min-h-[38px] px-2.5 rounded-lg xq-btn-secondary flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <BookOpen className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
                  <span>转入拆棋复盘</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleSaveToArchive}
                className="min-h-[38px] px-2.5 rounded-lg xq-btn-secondary flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span>珍藏棋谱</span>
              </button>
              <button
                type="button"
                onClick={() => setShareModalOpen(true)}
                className="min-h-[38px] px-2.5 rounded-lg xq-btn-secondary flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <QrCode className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
                <span>跨端分享</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 桌面端右侧轻量着法棋谱与拆棋衔接栏 (>=1024px，静心模式隐藏) */}
      {!isZenMode && (
        <aside className="hidden lg:flex flex-col gap-3 rounded-2xl border p-4 xq-surface" style={{ borderColor: 'var(--xq-border-subtle)' }}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold font-serif-sc xq-text-primary">着法棋谱记录</h2>
            <span className="text-xs font-mono-tabular xq-text-muted">第 {activePly}/{moves.length} 手</span>
          </div>
          <CapturedPiecesBar
            capturedByTop={topCamp === 'red' ? currentPosition.material.capturedByRed : currentPosition.material.capturedByBlack}
            capturedByBottom={bottomCamp === 'red' ? currentPosition.material.capturedByRed : currentPosition.material.capturedByBlack}
            topCamp={topCamp}
            netRedAdvantage={currentPosition.material.netRedAdvantage}
            openingName={openingMatch?.name}
            analysisEnabled={false}
          />

          <div
            className="min-h-[260px] max-h-[380px] overflow-y-auto rounded-xl border p-2.5 xq-elevated"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            {moves.length === 0 ? (
              <div className="h-[220px] flex flex-col items-center justify-center text-center px-4 gap-1.5">
                <span className="text-xs font-serif-sc font-semibold xq-text-secondary">棋枰待落子</span>
                <span className="text-[11px] xq-text-muted">
                  落子后自动生成红黑回合着法谱，终局或中途均可一键转入「拆棋复盘」深度审局
                </span>
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                {Array.from({ length: Math.ceil(moves.length / 2) }, (_, roundIdx) => {
                  const redMove = moves[roundIdx * 2];
                  const blackMove = moves[roundIdx * 2 + 1];
                  return (
                    <div
                      key={roundIdx}
                      className="grid grid-cols-[36px_1fr_1fr] items-center gap-1.5 text-xs py-0.5"
                    >
                      <span className="font-mono-tabular text-[11px] xq-text-muted text-right pr-1">
                        {roundIdx + 1}.
                      </span>
                      {redMove && (
                        <button
                          type="button"
                          onClick={() => {
                            setSandboxBranch(null);
                            setPendingTapTarget(null);
                            setActivePly(redMove.ply);
                          }}
                          className={`min-h-[34px] px-2.5 rounded-lg text-left font-serif-sc transition-colors cursor-pointer whitespace-nowrap ${
                            activePly === redMove.ply ? 'xq-btn-primary font-bold' : 'hover:bg-[var(--xq-bg-hover)] xq-text-primary'
                          }`}
                        >
                          {redMove.notation}
                        </button>
                      )}
                      {blackMove ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSandboxBranch(null);
                            setPendingTapTarget(null);
                            setActivePly(blackMove.ply);
                          }}
                          className={`min-h-[34px] px-2.5 rounded-lg text-left font-serif-sc transition-colors cursor-pointer whitespace-nowrap ${
                            activePly === blackMove.ply ? 'xq-btn-primary font-bold' : 'hover:bg-[var(--xq-bg-hover)] xq-text-primary'
                          }`}
                        >
                          {blackMove.notation}
                        </button>
                      ) : (
                        <span />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {onTransferToStudy && (
            <button
              type="button"
              onClick={() =>
                onTransferToStudy({
                  baseFen,
                  movesIccs: moves.map((m) => m.iccs),
                  currentPly: activePly,
                  flipped,
                  title: openingMatch?.name ? `实战复盘 · ${openingMatch.name}` : '实战对弈复盘',
                  redName,
                  blackName,
                  autoRunReview: moves.length >= 2,
                })
              }
              className="w-full min-h-[44px] px-3.5 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <BookOpen className="w-4 h-4 shrink-0" />
              <span>转入拆棋复盘（引擎审局与错招提炼）</span>
            </button>
          )}

          {moves.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={isExportingReport}
                onClick={handleExportReport}
                className="min-h-[40px] px-2.5 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <ImageDown className="w-3.5 h-3.5 shrink-0" />
                <span>{isExportingReport ? '生成中…' : '战报图'}</span>
              </button>
              <button
                type="button"
                disabled={isExportingGif}
                onClick={handleExportGif}
                className="min-h-[40px] px-2.5 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <Film className="w-3.5 h-3.5 shrink-0" />
                <span className="tabular-nums">{isExportingGif ? `${gifProgress}%` : '动态GIF'}</span>
              </button>
              <button
                type="button"
                onClick={() => setStyleModalOpen(true)}
                className="min-h-[40px] px-2.5 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Compass className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                <span>棋风卡</span>
              </button>
            </div>
          )}
        </aside>
      )}

      {/* 移动端上拉抽屉：轻量着法棋谱与拆棋衔接 */}
      <BottomSheetModal
        open={mobileSheetOpen}
        onClose={() => setMobileSheetOpen(false)}
        mobileOnly
        title="着法棋谱记录"
        closeLabel="关闭抽屉"
        headerExtra={
          <div className="flex items-center gap-1.5">
            {onTransferToStudy && (
              <button
                type="button"
                onClick={() => {
                  setMobileSheetOpen(false);
                  onTransferToStudy({
                    baseFen,
                    movesIccs: moves.map((m) => m.iccs),
                    currentPly: activePly,
                    flipped,
                    title: openingMatch?.name ? `拆棋 · ${openingMatch.name}` : '实战转入拆棋',
                    redName,
                    blackName,
                    autoRunReview: moves.length >= 2,
                  });
                }}
                className="min-h-[40px] px-2.5 rounded-lg xq-btn-primary text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>转拆棋复盘</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleSaveToArchive}
              className="min-h-[40px] px-2.5 rounded-lg xq-btn-secondary text-xs flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              <span>珍藏</span>
            </button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <CapturedPiecesBar
            capturedByTop={topCamp === 'red' ? currentPosition.material.capturedByRed : currentPosition.material.capturedByBlack}
            capturedByBottom={bottomCamp === 'red' ? currentPosition.material.capturedByRed : currentPosition.material.capturedByBlack}
            topCamp={topCamp}
            netRedAdvantage={currentPosition.material.netRedAdvantage}
            openingName={openingMatch?.name}
            analysisEnabled={false}
          />
          {moves.length === 0 ? (
            <div className="py-8 text-center text-xs xq-text-muted">
              当前尚未落子，走子后可在此回看每一回合着法，或一键送入「拆棋复盘」深度审局。
            </div>
          ) : (
            <div className="max-h-[46vh] overflow-y-auto rounded-xl border p-2.5 xq-surface flex flex-col gap-1" style={{ borderColor: 'var(--xq-border-subtle)' }}>
              {Array.from({ length: Math.ceil(moves.length / 2) }, (_, roundIdx) => {
                const redMove = moves[roundIdx * 2];
                const blackMove = moves[roundIdx * 2 + 1];
                return (
                  <div
                    key={roundIdx}
                    className="grid grid-cols-[36px_1fr_1fr] items-center gap-1.5 text-xs py-0.5"
                  >
                    <span className="font-mono-tabular text-[11px] xq-text-muted text-right pr-1">
                      {roundIdx + 1}.
                    </span>
                    {redMove && (
                      <button
                        type="button"
                        onClick={() => {
                          setSandboxBranch(null);
                          setPendingTapTarget(null);
                          setActivePly(redMove.ply);
                          setMobileSheetOpen(false);
                        }}
                        className={`min-h-[40px] px-2.5 rounded-lg text-left font-serif-sc cursor-pointer whitespace-nowrap ${
                          activePly === redMove.ply ? 'xq-btn-primary font-bold' : 'xq-elevated xq-text-primary'
                        }`}
                      >
                        {redMove.notation}
                      </button>
                    )}
                    {blackMove ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSandboxBranch(null);
                          setPendingTapTarget(null);
                          setActivePly(blackMove.ply);
                          setMobileSheetOpen(false);
                        }}
                        className={`min-h-[40px] px-2.5 rounded-lg text-left font-serif-sc cursor-pointer whitespace-nowrap ${
                          activePly === blackMove.ply ? 'xq-btn-primary font-bold' : 'xq-elevated xq-text-primary'
                        }`}
                      >
                        {blackMove.notation}
                      </button>
                    ) : (
                      <span />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </BottomSheetModal>

      {/* 对局设置与段位匹配抽屉 */}
      <PlaySetupSheetModal
        open={setupSheetOpen}
        onClose={() => setSetupSheetOpen(false)}
        opponentMode={opponentMode}
        humanCamp={humanCamp}
        handicap={handicap}
        difficulty={prefs.difficulty}
        clockPreset={prefs.clockPreset}
        clockPresetLabels={CLOCK_PRESETS}
        rankProfile={rankProfile}
        currentRankInfo={currentRankInfo}
        onSelectHumanCamp={setHumanCamp}
        onSelectDifficulty={(diff) => {
          setIsPromotionTrial(false);
          onUpdatePrefs({ difficulty: diff });
        }}
        onSelectHandicap={(nextHandicap) => {
          if (nextHandicap !== 'none') setIsPromotionTrial(false);
          setHandicap(nextHandicap);
        }}
        onSelectClockPreset={(cid) => onUpdatePrefs({ clockPreset: cid })}
        onStartPromotionTrial={(nextTier) => {
          const recDiff = nextTier.recommendedDifficulty;
          setSetupSheetOpen(false);
          setOpponentMode('ai');
          setHumanCamp('red');
          setHandicap('none');
          setIsPromotionTrial(true);
          onUpdatePrefs({ difficulty: recDiff });
          requestSafeReset(
            `开启「${nextTier.name}」晋级挑战赛`,
            `本局须分先战胜「${AI_PROFILE_MAP[recDiff].name}」方可成功晋升段位。`,
            '迎战晋级',
            () => {
              setEscortMode(false);
              startNewGame('ai', 'red', 'none', prefs.clockPreset, recDiff, true, false);
            }
          );
        }}
        onApplyAndStart={() => {
          setSetupSheetOpen(false);
          requestSafeReset('应用新参数并重开', '修改规制与棋钟将重新开局，确定放弃当前进度吗？', '应用并重开', () => {
            const keepEscort = opponentMode === 'ai' && handicap === 'double-horse' ? escortMode : false;
            startNewGame(opponentMode, humanCamp, handicap, prefs.clockPreset, prefs.difficulty, isPromotionTrial, keepEscort);
          });
        }}
      />

      {/* 移动端「更多操作」抽屉 */}
      <BottomSheetModal
        open={moreSheetOpen}
        onClose={() => setMoreSheetOpen(false)}
        mobileOnly
        title="更多对局操作"
        closeLabel="关闭操作菜单"
      >
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              setFlipped((f) => !f);
              setMoreSheetOpen(false);
            }}
            className="min-h-[46px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center justify-center gap-2 cursor-pointer"
          >
            <ArrowUpDown className="w-4 h-4" />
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
            <span>生成局面口令与扫码海报</span>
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
      </BottomSheetModal>

      {/* 防误触确认弹窗 */}
      <BottomSheetModal
        open={!!pendingConfirm}
        onClose={() => setPendingConfirm(null)}
        title={pendingConfirm?.title ?? ''}
        closeLabel="取消并关闭"
        maxWidthClass="sm:max-w-sm"
        alignMobileCenter
      >
        {pendingConfirm && (
          <div className="flex flex-col gap-4">
            <p className="text-xs xq-text-secondary leading-relaxed">{pendingConfirm.detail}</p>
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
        )}
      </BottomSheetModal>

      {/* 大子防白送拦截提醒弹窗 */}
      <BottomSheetModal
        open={!!pendingBlunderGuard}
        onClose={() => {
          setGuardSavesCount((c) => c + 1);
          setPendingBlunderGuard(null);
        }}
        title="护航防白送提醒"
        titleIcon={<ShieldCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-radar-warn)' }} />}
        closeLabel="换一步走"
        maxWidthClass="sm:max-w-sm"
        alignMobileCenter
      >
        {pendingBlunderGuard && (
          <div className="flex flex-col gap-3.5">
            <div className="text-sm font-serif-sc font-bold xq-text-primary leading-snug">
              {pendingBlunderGuard.coachHeadline}
            </div>
            <p className="text-xs xq-text-secondary leading-relaxed">
              {pendingBlunderGuard.reason}
            </p>
            {pendingBlunderGuard.safeSuggestions.length > 0 && (
              <div className="p-2.5 rounded-xl xq-surface text-xs leading-relaxed">
                <span className="font-semibold" style={{ color: 'var(--xq-accent-jade)' }}>
                  安全走法参考：
                </span>
                <span className="font-medium xq-text-primary">
                  {pendingBlunderGuard.safeSuggestions.join(' / ')}
                </span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2.5 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  setGuardSavesCount((c) => c + 1);
                  setSelectedSquare({
                    row: pendingBlunderGuard.fromRow,
                    col: pendingBlunderGuard.fromCol,
                  });
                  setPendingBlunderGuard(null);
                }}
                className="min-h-[44px] rounded-xl xq-btn-primary text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                换一步走
              </button>
              <button
                type="button"
                onClick={() => {
                  const { fromRow, fromCol, toRow, toCol } = pendingBlunderGuard;
                  setPendingBlunderGuard(null);
                  commitMove(fromRow, fromCol, toRow, toCol);
                }}
                className="min-h-[44px] rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                坚持落子
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                const { fromRow, fromCol, toRow, toCol } = pendingBlunderGuard;
                setGuardMutedForGame(true);
                setPendingBlunderGuard(null);
                commitMove(fromRow, fromCol, toRow, toCol);
              }}
              className="w-full min-h-[44px] text-[11px] xq-text-muted hover:text-[var(--xq-text-primary)] cursor-pointer"
            >
              本局不再弹出拦截提醒（并执行此步）
            </button>
          </div>
        )}
      </BottomSheetModal>

      {shareModalOpen && (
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
      )}

      {styleModalOpen && (
        <ChessStyleModal
          open={styleModalOpen}
          styleProfile={styleProfile}
          rankProfile={rankProfile}
          onUpdateStyleProfile={(next) => onUpdateStyleProfile?.(next)}
          onClose={() => setStyleModalOpen(false)}
        />
      )}
    </div>
  );
};
