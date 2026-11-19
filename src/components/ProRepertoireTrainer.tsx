import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  FolderPlus,
  GitBranch,
  Lightbulb,
  Play,
  RotateCcw,
  Shuffle,
  Target,
  Trash2,
} from 'lucide-react';
import { ALL_BUILTIN_REPERTOIRE_TREES } from '../data/proRepertoires';
import {
  Camp,
  Piece,
  ProRepertoireCategory,
  ProRepertoireTree,
  RepertoireMasteryRecord,
  UserPreferences,
  UserProgress,
} from '../types/xiangqi';
import { extractRepertoireBranches, parseBranchedPgn, RepertoireBranchLine, SAMPLE_BRANCH_PGN } from '../utils/branchPgn';
import { playInvalidTapSound, playWoodClackSound, speakXiangqiMove, triggerHapticFeedback } from '../utils/soundEffects';
import {
  applyMoveOnBoard,
  BoardMatrix,
  coordsToIccs,
  getLegalMovesForSquare,
  iccsToCoords,
  isCampInCheck,
  parseFen,
  STANDARD_FEN,
} from '../utils/xiangqiRules';
import { BoardActionDock, BoardActionItem } from './ui/BoardStagePrimitives';
import { BottomSheetModal } from './ui/BottomSheetModal';
import { SegmentedTabs } from './ui/SegmentedTabs';
import { BoardArrow, XiangqiBoard } from './XiangqiBoard';

interface ProRepertoireTrainerProps {
  prefs: UserPreferences;
  progress: UserProgress;
  quickJump?: {
    id: number;
    repertoireId: string;
    branchIndex?: number;
    cursorPly?: number;
  } | null;
  onConsumeQuickJump?: () => void;
  onActiveTreeChange?: (active: boolean) => void;
  onUpdateMastery: (repertoireId: string, record: RepertoireMasteryRecord) => void;
  onSaveCustomRepertoire: (tree: ProRepertoireTree) => void;
  onDeleteCustomRepertoire: (id: string) => void;
  onLoadIntoStudy?: (payload: {
    baseFen: string;
    movesIccs: string[];
    currentPly: number;
    flipped: boolean;
    title: string;
    redName: string;
    blackName: string;
  }) => void;
  onSendToPlay: (payload: {
    baseFen: string;
    movesIccs: string[];
    redName: string;
    blackName: string;
    opponentMode?: 'ai' | 'local-pvp';
    enableAnalysis?: boolean;
  }) => void;
}

type RepertoireFilter = 'all' | ProRepertoireCategory;
type TrainerMode = 'explore' | 'sequential' | 'random-exam' | 'weak-nodes';

export const ProRepertoireTrainer: React.FC<ProRepertoireTrainerProps> = ({
  prefs,
  progress,
  quickJump,
  onConsumeQuickJump,
  onActiveTreeChange,
  onUpdateMastery,
  onSaveCustomRepertoire,
  onDeleteCustomRepertoire,
  onLoadIntoStudy,
  onSendToPlay,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<RepertoireFilter>('all');
  const [selectedTree, setSelectedTree] = useState<ProRepertoireTree | null>(null);
  const [trainerMode, setTrainerMode] = useState<TrainerMode>('sequential');
  const [drillSide, setDrillSide] = useState<Camp>('red');
  const [branchSheetOpen, setBranchSheetOpen] = useState(false);

  useEffect(() => {
    onActiveTreeChange?.(Boolean(selectedTree));
    return () => {
      onActiveTreeChange?.(false);
    };
  }, [selectedTree, onActiveTreeChange]);

  // 分支与游标状态
  const [branchIndex, setBranchIndex] = useState(0);
  const [cursorPly, setCursorPly] = useState(0); // 0..activeBranch.nodeIds.length
  const [selectedSq, setSelectedSq] = useState<{ row: number; col: number } | null>(null);
  const [showHintArrow, setShowHintArrow] = useState(false);
  const [smartForkRewind, setSmartForkRewind] = useState(true);
  const [blindMask, setBlindMask] = useState(false);

  // 训练统计与反馈
  const [attemptsCount, setAttemptsCount] = useState(0);
  const [mistakesCount, setMistakesCount] = useState(0);
  const [sessionWeakNodes, setSessionWeakNodes] = useState<string[]>([]);
  const [, setWeakDrillIdx] = useState(0);
  const [feedback, setFeedback] = useState<{
    tone: 'ok' | 'warn' | 'done' | 'fork';
    text: string;
  } | null>(null);
  const [dustBurst, setDustBurst] = useState<{ id: number; row: number; col: number; isCapture: boolean } | null>(null);

  // 自建/导入背谱树弹层状态
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customSubtitle, setCustomSubtitle] = useState('');
  const [customCamp, setCustomCamp] = useState<Camp>('red');
  const [customPgn, setCustomPgn] = useState(SAMPLE_BRANCH_PGN);
  const [creatorError, setCreatorError] = useState<string | null>(null);

  const [visibleCount, setVisibleCount] = useState(12);

  useEffect(() => {
    setVisibleCount(12);
  }, [categoryFilter]);

  const allRepertoires = useMemo(() => {
    const customs = progress.customRepertoires || [];
    return [...ALL_BUILTIN_REPERTOIRE_TREES, ...customs];
  }, [progress.customRepertoires]);

  const preparedRepertoires = useMemo(() => {
    return allRepertoires.map((tree) => {
      const study = parseBranchedPgn(tree.pgnText);
      const treeBranches = extractRepertoireBranches(study);
      return { tree, study, treeBranches };
    });
  }, [allRepertoires]);

  const repertoireSummary = useMemo(() => {
    let totalBranchesCount = 0;
    let totalClearedBranches = 0;
    for (const { tree, treeBranches } of preparedRepertoires) {
      totalBranchesCount += treeBranches.length;
      const rec = progress.repertoireMastery?.[tree.id];
      if (rec) {
        totalClearedBranches += treeBranches.filter((b) => rec.clearedBranchKeys.includes(b.branchKey)).length;
      } else if (progress.openingDrills?.[tree.id] && treeBranches.length > 0) {
        totalClearedBranches += 1;
      }
    }
    return { totalBranchesCount, totalClearedBranches };
  }, [preparedRepertoires, progress.repertoireMastery, progress.openingDrills]);

  const filteredPreparedRepertoires = useMemo(() => {
    if (categoryFilter === 'all') return preparedRepertoires;
    return preparedRepertoires.filter((item) => item.tree.category === categoryFilter);
  }, [preparedRepertoires, categoryFilter]);

  const visiblePreparedRepertoires = useMemo(
    () => filteredPreparedRepertoires.slice(0, visibleCount),
    [filteredPreparedRepertoires, visibleCount]
  );

  const parsedStudy = useMemo(() => {
    if (!selectedTree) return null;
    return parseBranchedPgn(selectedTree.pgnText);
  }, [selectedTree]);

  const branches: RepertoireBranchLine[] = useMemo(() => {
    if (!parsedStudy || parsedStudy.error) return [];
    return extractRepertoireBranches(parsedStudy);
  }, [parsedStudy]);

  const activeMastery: RepertoireMasteryRecord = useMemo(() => {
    if (!selectedTree) {
      return {
        repertoireId: '',
        clearedBranchKeys: [],
        weakNodeIds: [],
        totalDrills: 0,
        bestAccuracy: 0,
        lastDrilledAt: 0,
      };
    }
    const existing = progress.repertoireMastery?.[selectedTree.id];
    if (existing) return existing;
    const legacy = progress.openingDrills?.[selectedTree.id];
    if (legacy) {
      return {
        repertoireId: selectedTree.id,
        clearedBranchKeys: branches[0]?.branchKey ? [branches[0].branchKey] : [],
        weakNodeIds: [],
        totalDrills: 1,
        bestAccuracy: legacy.bestAccuracy,
        lastDrilledAt: legacy.completedAt,
      };
    }
    return {
      repertoireId: selectedTree.id,
      clearedBranchKeys: [],
      weakNodeIds: [],
      totalDrills: 0,
      bestAccuracy: 0,
      lastDrilledAt: 0,
    };
  }, [selectedTree, progress.repertoireMastery, progress.openingDrills, branches]);

  const combinedWeakNodeIds = useMemo(() => {
    return Array.from(new Set([...activeMastery.weakNodeIds, ...sessionWeakNodes]));
  }, [activeMastery.weakNodeIds, sessionWeakNodes]);

  const activeBranch: RepertoireBranchLine | null = useMemo(() => {
    if (branches.length === 0) return null;
    return branches[Math.min(branchIndex, branches.length - 1)] || branches[0];
  }, [branches, branchIndex]);

  // 开启某套多分支谱
  const openRepertoireTree = useCallback((tree: ProRepertoireTree, mode: TrainerMode = 'sequential') => {
    setSelectedTree(tree);
    setDrillSide(tree.recommendedCamp);
    setTrainerMode(mode);
    setBranchIndex(0);
    setCursorPly(0);
    setSelectedSq(null);
    setShowHintArrow(false);
    setAttemptsCount(0);
    setMistakesCount(0);
    setSessionWeakNodes([]);
    setWeakDrillIdx(0);
    setFeedback(
      mode === 'explore'
        ? { tone: 'ok', text: '图谱精讲模式：可自由点击下方分支或着法节点推演全局变化。' }
        : { tone: 'ok', text: `请走${tree.recommendedCamp === 'red' ? '红方' : '黑方'}正着，通关后将自动回退分叉点演练下一分支。` }
    );
  }, []);

  // 从实战对弈「开局脱谱诊断」一键跳回指定谱库与脱谱手数
  useEffect(() => {
    if (!quickJump) return;
    const found = allRepertoires.find((r) => r.id === quickJump.repertoireId);
    if (found) {
      const study = parseBranchedPgn(found.pgnText);
      const treeBranches = extractRepertoireBranches(study);
      const targetBranchIdx = Math.min(
        Math.max(0, quickJump.branchIndex ?? 0),
        Math.max(0, treeBranches.length - 1)
      );
      const targetBranch = treeBranches[targetBranchIdx];
      const targetPly = Math.min(
        Math.max(0, quickJump.cursorPly ?? 0),
        targetBranch ? Math.max(0, targetBranch.nodeIds.length - 1) : 0
      );
      setSelectedTree(found);
      setDrillSide(found.recommendedCamp);
      setTrainerMode('sequential');
      setBranchIndex(targetBranchIdx);
      setCursorPly(targetPly);
      setSelectedSq(null);
      setShowHintArrow(false);
      setAttemptsCount(0);
      setMistakesCount(0);
      setSessionWeakNodes([]);
      setFeedback({
        tone: 'fork',
        text: `已定位至实战脱谱点（第 ${targetPly + 1} 手前）· 请在棋盘上走出谱库正着巩固记忆！`,
      });
    }
    onConsumeQuickJump?.();
  }, [quickJump, allRepertoires, onConsumeQuickJump]);

  // 切换到指定分支与步数
  const jumpToBranch = useCallback(
    (nextBranchIdx: number, startAtFork = false) => {
      const targetBranch = branches[nextBranchIdx];
      if (!targetBranch) return;
      const targetPly = startAtFork && targetBranch.forkPly > 0 ? targetBranch.forkPly : 0;
      setBranchIndex(nextBranchIdx);
      setCursorPly(targetPly);
      setSelectedSq(null);
      setShowHintArrow(false);
      if (startAtFork && targetPly > 0) {
        setFeedback({
          tone: 'fork',
          text: `已智能回退至第 ${targetPly} 手分叉点 ⎇ · 准备背诵「${targetBranch.label}」`,
        });
      } else {
        setFeedback(null);
      }
    },
    [branches]
  );

  // 切换到卡点特训目标节点
  const startWeakNodesMode = useCallback(() => {
    if (!parsedStudy || combinedWeakNodeIds.length === 0) return;
    const firstWeakId = combinedWeakNodeIds[0];
    const bIdx = branches.findIndex((b) => b.nodeIds.includes(firstWeakId));
    if (bIdx >= 0) {
      const pIdx = branches[bIdx].nodeIds.indexOf(firstWeakId);
      setTrainerMode('weak-nodes');
      setWeakDrillIdx(0);
      setBranchIndex(bIdx);
      setCursorPly(Math.max(0, pIdx));
      setSelectedSq(null);
      setShowHintArrow(false);
      setFeedback({
        tone: 'warn',
        text: `卡点特训 (1/${combinedWeakNodeIds.length})：请找出曾走错的第 ${pIdx + 1} 手正着`,
      });
    }
  }, [parsedStudy, combinedWeakNodeIds, branches]);

  // 计算当前棋盘局面
  const { board, turn, lastMove, currentNode, expectedNextNode } = useMemo(() => {
    const base = parseFen(parsedStudy?.baseFen || STANDARD_FEN);
    if (!parsedStudy || !activeBranch) {
      return {
        board: base.board,
        turn: base.turn,
        lastMove: null,
        currentNode: null,
        expectedNextNode: null,
      };
    }

    const clampedPly = Math.max(0, Math.min(cursorPly, activeBranch.nodeIds.length));
    const currentId = clampedPly === 0 ? parsedStudy.rootId : activeBranch.nodeIds[clampedPly - 1];
    const curNode = parsedStudy.nodes[currentId] || parsedStudy.nodes[parsedStudy.rootId];
    const nextId = clampedPly < activeBranch.nodeIds.length ? activeBranch.nodeIds[clampedPly] : null;
    const nextNode = nextId ? parsedStudy.nodes[nextId] : null;

    const pos = parseFen(curNode?.fenAfter || parsedStudy.baseFen);
    const lastCoords = curNode?.iccs ? iccsToCoords(curNode.iccs) : null;

    return {
      board: pos.board,
      turn: pos.turn,
      lastMove: lastCoords,
      currentNode: curNode,
      expectedNextNode: nextNode,
    };
  }, [parsedStudy, activeBranch, cursorPly]);

  // 保存分支通关进度
  const recordBranchCleared = useCallback(
    (clearedKey: string, nextAcc: number, extraWeakIds: string[]) => {
      if (!selectedTree) return;
      const mergedCleared = Array.from(new Set([...activeMastery.clearedBranchKeys, clearedKey]));
      const mergedWeak = Array.from(new Set([...activeMastery.weakNodeIds, ...extraWeakIds]));
      const nextRecord: RepertoireMasteryRecord = {
        repertoireId: selectedTree.id,
        clearedBranchKeys: mergedCleared,
        weakNodeIds: mergedWeak,
        totalDrills: activeMastery.totalDrills + 1,
        bestAccuracy: Math.max(activeMastery.bestAccuracy, nextAcc),
        lastDrilledAt: Date.now(),
      };
      onUpdateMastery(selectedTree.id, nextRecord);
    },
    [selectedTree, activeMastery, onUpdateMastery]
  );

  // 当一条分支背诵到底部时，推进下一条分支或完成整棵树
  const handleBranchCompleted = useCallback(
    (finalAttempts: number, finalMistakes: number) => {
      if (!activeBranch || !selectedTree) return;
      const acc =
        finalAttempts <= 0 ? 100 : Math.max(0, Math.round(((finalAttempts - finalMistakes) / finalAttempts) * 100));
      recordBranchCleared(activeBranch.branchKey, acc, sessionWeakNodes);

      if (trainerMode === 'sequential') {
        if (branchIndex + 1 < branches.length) {
          const nextBranch = branches[branchIndex + 1];
          const rewindPly = smartForkRewind && nextBranch.forkPly > 0 ? nextBranch.forkPly : 0;
          window.setTimeout(() => {
            setBranchIndex(branchIndex + 1);
            setCursorPly(rewindPly);
            setSelectedSq(null);
            setShowHintArrow(false);
            setFeedback({
              tone: 'fork',
              text:
                rewindPly > 0
                  ? `「${activeBranch.label}」通关！已智能回退至第 ${rewindPly} 手分叉处，请背诵「${nextBranch.label}」`
                  : `「${activeBranch.label}」通关！进入下一条分支「${nextBranch.label}」`,
            });
          }, 550);
        } else {
          setFeedback({
            tone: 'done',
            text: `恭喜！本谱全部 ${branches.length} 条分支均已背诵通关（综合准确率 ${acc}%）`,
          });
        }
      } else if (trainerMode === 'random-exam') {
        setFeedback({
          tone: 'done',
          text: `随机抽考完赛！你成功应对了「${activeBranch.label}」（准确率 ${acc}%）`,
        });
      }
    },
    [
      activeBranch,
      selectedTree,
      recordBranchCleared,
      sessionWeakNodes,
      trainerMode,
      branchIndex,
      branches,
      smartForkRewind,
    ]
  );

  // 在背谱模式下，轮到对手走棋时自动应手（随机抽考模式在分叉点自动随机选变着！）
  useEffect(() => {
    if (!parsedStudy || !activeBranch || trainerMode === 'explore') return;
    if (cursorPly >= activeBranch.nodeIds.length) return;
    if (turn === drillSide) return;

    const timer = window.setTimeout(() => {
      let targetBranchIdx = branchIndex;
      let targetBranch = activeBranch;

      // 若是实战随机抽考模式，且当前节点存在多条对手分支，随机抽选一条分支考验棋手
      if (trainerMode === 'random-exam' && currentNode && currentNode.childrenIds.length > 1) {
        const pickedChildId =
          currentNode.childrenIds[Math.floor(Math.random() * currentNode.childrenIds.length)];
        const matchedBranchIdx = branches.findIndex(
          (b) => b.nodeIds[cursorPly] === pickedChildId && b.nodeIds.slice(0, cursorPly).every((id, i) => id === activeBranch.nodeIds[i])
        );
        if (matchedBranchIdx >= 0) {
          targetBranchIdx = matchedBranchIdx;
          targetBranch = branches[matchedBranchIdx];
          setBranchIndex(matchedBranchIdx);
        }
      }

      const nextNodeId = targetBranch.nodeIds[cursorPly];
      const nextNode = nextNodeId ? parsedStudy.nodes[nextNodeId] : null;
      const coords = nextNode ? iccsToCoords(nextNode.iccs) : null;
      if (coords && nextNode) {
        const targetOccupied = !!board[coords.toRow][coords.toCol];
        const { nextBoard } = applyMoveOnBoard(board, coords.fromRow, coords.fromCol, coords.toRow, coords.toCol);
        const nextTurn: Camp = turn === 'red' ? 'black' : 'red';
        const inChk = isCampInCheck(nextBoard, nextTurn);
        playWoodClackSound(coords.toRow, coords.toCol, {
          isCapture: targetOccupied,
          isCheck: inChk,
          enabled: prefs.soundEnabled,
        });
        speakXiangqiMove(nextNode.notation, {
          isCapture: targetOccupied,
          isCheck: inChk,
          enabled: prefs.voiceEnabled,
        });
        setDustBurst({ id: Date.now(), row: coords.toRow, col: coords.toCol, isCapture: targetOccupied });
      }

      const nextPly = cursorPly + 1;
      setCursorPly(nextPly);
      setShowHintArrow(false);

      if (nextPly >= targetBranch.nodeIds.length && trainerMode !== 'weak-nodes') {
        handleBranchCompleted(attemptsCount, mistakesCount);
      }
    }, 420);

    return () => window.clearTimeout(timer);
  }, [
    parsedStudy,
    activeBranch,
    trainerMode,
    cursorPly,
    turn,
    drillSide,
    branchIndex,
    currentNode,
    branches,
    board,
    prefs.soundEnabled,
    prefs.voiceEnabled,
    handleBranchCompleted,
    attemptsCount,
    mistakesCount,
  ]);

  const legalTargets = useMemo(() => {
    if (trainerMode === 'explore' || !selectedSq || !expectedNextNode) return [];
    if (turn !== drillSide) return [];
    const p = board[selectedSq.row][selectedSq.col];
    if (!p || p.camp !== drillSide) return [];
    return getLegalMovesForSquare(board, selectedSq.row, selectedSq.col);
  }, [trainerMode, selectedSq, expectedNextNode, turn, drillSide, board]);

  const canDragPiece = useCallback(
    (piece: Piece) => {
      if (trainerMode === 'explore' || !expectedNextNode || turn !== drillSide) return false;
      return piece.camp === drillSide;
    },
    [trainerMode, expectedNextNode, turn, drillSide]
  );

  const getLegalTargetsForDrag = useCallback(
    (row: number, col: number) => getLegalMovesForSquare(board, row, col),
    [board]
  );

  const attemptMove = useCallback(
    (fromRow: number, fromCol: number, toRow: number, toCol: number) => {
      if (!parsedStudy || !activeBranch || !expectedNextNode || trainerMode === 'explore') return;
      if (turn !== drillSide) return;

      const playedIccs = coordsToIccs(fromRow, fromCol, toRow, toCol);
      const nextAttempts = attemptsCount + 1;
      setAttemptsCount(nextAttempts);

      // 检查是否走中当前分支正着，或者在随机模式下走中当前节点的合法主支正着
      let matchedNode = playedIccs === expectedNextNode.iccs ? expectedNextNode : null;
      if (!matchedNode && currentNode) {
        for (const cid of currentNode.childrenIds) {
          const child = parsedStudy.nodes[cid];
          if (child && child.iccs === playedIccs) {
            matchedNode = child;
            const newBIdx = branches.findIndex((b) => b.nodeIds[cursorPly] === cid);
            if (newBIdx >= 0) setBranchIndex(newBIdx);
            break;
          }
        }
      }

      if (matchedNode) {
        const targetOccupied = !!board[toRow][toCol];
        const { nextBoard } = applyMoveOnBoard(board, fromRow, fromCol, toRow, toCol);
        const nextTurn: Camp = turn === 'red' ? 'black' : 'red';
        const chk = isCampInCheck(nextBoard, nextTurn);
        playWoodClackSound(toRow, toCol, {
          isCapture: targetOccupied,
          isCheck: chk,
          enabled: prefs.soundEnabled,
        });
        speakXiangqiMove(matchedNode.notation, {
          isCapture: targetOccupied,
          isCheck: chk,
          enabled: prefs.voiceEnabled,
        });
        triggerHapticFeedback(chk ? 'check' : targetOccupied ? 'capture' : 'move', prefs.hapticsEnabled);
        setDustBurst({ id: Date.now(), row: toRow, col: toCol, isCapture: targetOccupied });
        setSelectedSq(null);
        setShowHintArrow(false);

        // 若处于卡点特训模式，答对当前卡点即可从卡点列表中移除并跳至下一卡点
        if (trainerMode === 'weak-nodes') {
          const remainingWeak = combinedWeakNodeIds.filter((id) => id !== matchedNode!.id);
          setSessionWeakNodes((prev) => prev.filter((id) => id !== matchedNode!.id));
          if (selectedTree) {
            onUpdateMastery(selectedTree.id, {
              ...activeMastery,
              weakNodeIds: remainingWeak,
              lastDrilledAt: Date.now(),
            });
          }
          if (remainingWeak.length === 0) {
            setCursorPly((p) => p + 1);
            setFeedback({
              tone: 'done',
              text: `卡点全部攻克！第 ${cursorPly + 1} 手「${matchedNode.notation}」已彻底记牢。`,
            });
            return;
          }
          const nextWeakId = remainingWeak[0];
          const nextBIdx = branches.findIndex((b) => b.nodeIds.includes(nextWeakId));
          if (nextBIdx >= 0) {
            const nextPIdx = branches[nextBIdx].nodeIds.indexOf(nextWeakId);
            window.setTimeout(() => {
              setBranchIndex(nextBIdx);
              setCursorPly(Math.max(0, nextPIdx));
              setFeedback({
                tone: 'ok',
                text: `卡点突破！已自动切至下一处易错卡点（余 ${remainingWeak.length} 处）`,
              });
            }, 460);
          }
          return;
        }

        const nextPly = cursorPly + 1;
        setCursorPly(nextPly);

        if (nextPly >= activeBranch.nodeIds.length) {
          handleBranchCompleted(nextAttempts, mistakesCount);
        } else {
          setFeedback({
            tone: 'ok',
            text: `谱招精准：${matchedNode.notation}${matchedNode.comment ? ` · ${matchedNode.comment}` : ''}`,
          });
        }
      } else {
        playInvalidTapSound(prefs.soundEnabled);
        triggerHapticFeedback('invalid', prefs.hapticsEnabled);
        const nextMistakes = mistakesCount + 1;
        setMistakesCount(nextMistakes);
        setSelectedSq(null);

        const weakId = expectedNextNode.id;
        const updatedWeak = Array.from(new Set([...sessionWeakNodes, weakId]));
        setSessionWeakNodes(updatedWeak);
        if (selectedTree) {
          onUpdateMastery(selectedTree.id, {
            ...activeMastery,
            weakNodeIds: Array.from(new Set([...activeMastery.weakNodeIds, weakId])),
            lastDrilledAt: Date.now(),
          });
        }

        setFeedback({
          tone: 'warn',
          text: `偏离谱招！此处已记入「易错卡点」，请重走或点击「提示正着」`,
        });
      }
    },
    [
      parsedStudy,
      activeBranch,
      expectedNextNode,
      trainerMode,
      turn,
      drillSide,
      attemptsCount,
      currentNode,
      branches,
      cursorPly,
      board,
      prefs.soundEnabled,
      prefs.voiceEnabled,
      prefs.hapticsEnabled,
      combinedWeakNodeIds,
      selectedTree,
      onUpdateMastery,
      activeMastery,
      handleBranchCompleted,
      mistakesCount,
      sessionWeakNodes,
    ]
  );

  const handleSquareClick = useCallback(
    (row: number, col: number) => {
      if (trainerMode === 'explore' || !expectedNextNode || turn !== drillSide) return;
      const clicked = board[row][col];
      if (selectedSq) {
        if (selectedSq.row === row && selectedSq.col === col) {
          setSelectedSq(null);
          return;
        }
        if (legalTargets.some((t) => t.toRow === row && t.toCol === col)) {
          attemptMove(selectedSq.row, selectedSq.col, row, col);
          return;
        }
      }
      if (clicked && clicked.camp === drillSide) {
        setSelectedSq({ row, col });
      } else {
        setSelectedSq(null);
      }
    },
    [trainerMode, expectedNextNode, turn, drillSide, board, selectedSq, legalTargets, attemptMove]
  );

  const arrows: BoardArrow[] = useMemo(() => {
    if (!expectedNextNode) return [];
    if (trainerMode === 'explore') {
      const list: BoardArrow[] = [
        { iccs: expectedNextNode.iccs, color: 'var(--xq-accent-jade)', label: expectedNextNode.notation, dashed: true },
      ];
      if (currentNode && currentNode.childrenIds.length > 1 && parsedStudy) {
        currentNode.childrenIds.forEach((cid, idx) => {
          if (cid === expectedNextNode.id) return;
          const alt = parsedStudy.nodes[cid];
          if (alt) {
            list.push({ iccs: alt.iccs, color: 'var(--xq-accent-gold)', label: `变${idx}:${alt.notation}`, dashed: true });
          }
        });
      }
      return list;
    }
    if (showHintArrow && turn === drillSide) {
      return [{ iccs: expectedNextNode.iccs, color: 'var(--xq-accent-gold)', label: expectedNextNode.notation }];
    }
    return [];
  }, [expectedNextNode, trainerMode, currentNode, parsedStudy, showHintArrow, turn, drillSide]);

  const handleCreateCustomTree = () => {
    const check = parseBranchedPgn(customPgn);
    if (check.error || check.mainLineIds.length === 0) {
      setCreatorError(check.error || '未能从 PGN 中解析出有效着法，请检查格式');
      return;
    }
    const extracted = extractRepertoireBranches(check);
    const title = customTitle.trim() || check.title || '自建开局飞刀谱';
    const newTree: ProRepertoireTree = {
      id: `custom-rep-${Date.now()}`,
      title,
      subtitle:
        customSubtitle.trim() ||
        `含 ${extracted.length} 条分支路线 · 主变 ${check.mainLineIds.length} 手 · 支持多分支连续背谱`,
      category: '自建谱库',
      recommendedCamp: customCamp,
      difficulty: '省市赛',
      pgnText: customPgn.trim(),
      tags: [customCamp === 'red' ? '执红自建' : '执黑自建', `${extracted.length}条分支`, '自建飞刀'],
      isCustom: true,
      createdAt: Date.now(),
    };
    onSaveCustomRepertoire(newTree);
    setCreatorOpen(false);
    setCreatorError(null);
    openRepertoireTree(newTree, 'sequential');
  };

  // ==================== 1. 谱库目录与自建导入视图 ====================
  if (!selectedTree) {
    const { totalBranchesCount, totalClearedBranches } = repertoireSummary;

    const filterTabs: { id: RepertoireFilter; label: string }[] = [
      { id: 'all', label: '全部谱库' },
      { id: '入门定式', label: '入门定式' },
      { id: '锦标赛主武器', label: '锦标赛主武器' },
      { id: '飞刀与防坑', label: '飞刀与防坑' },
      { id: '后手反击库', label: '后手反击库' },
      { id: '自建谱库', label: `自建谱库 (${(progress.customRepertoires || []).length})` },
    ];

    return (
      <div className="w-full min-w-0 flex flex-col gap-3.5 sm:gap-4">
        {/* 顶部进度摘要 + 导入自建背谱树（避免与父级「拆棋复盘」标题双重堆叠） */}
        <section className="w-full min-w-0 flex items-center justify-between gap-2 pt-0.5">
          <p className="min-w-0 flex-1 text-xs xq-text-secondary font-mono-tabular truncate">
            已背熟 <strong className="xq-text-primary">{totalClearedBranches}/{totalBranchesCount}</strong> 条路线
            <span className="hidden sm:inline"> · 从入门定式到锦标赛多分支变着 · 分叉回退与随机抽考</span>
          </p>

          <button
            type="button"
            onClick={() => {
              setCreatorError(null);
              setCreatorOpen((v) => !v);
            }}
            className="min-h-[42px] px-3 sm:px-3.5 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span>{creatorOpen ? '收起导入' : '导入自建谱'}</span>
          </button>
        </section>

        {/* 自建/导入多分支 PGN 背谱树面板 */}
        {creatorOpen && (
          <section
            className="w-full min-w-0 rounded-2xl border p-3.5 sm:p-5 xq-elevated flex flex-col gap-3.5"
            style={{ borderColor: 'var(--xq-accent-gold)' }}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="min-w-0">
                <h3 className="text-sm font-bold font-serif-sc xq-text-primary">
                  创建 / 导入个人多分支背谱树
                </h3>
                <p className="text-xs xq-text-secondary mt-0.5 leading-relaxed">
                  粘贴含 (变着) 与 {'{批注}'} 的中文纵线 PGN，或从「局面编辑 · 我的珍藏」一键转入背谱库
                </p>
              </div>
              {progress.savedGames.length > 0 && (
                <div className="flex items-center gap-1.5 max-w-full overflow-x-auto no-scrollbar">
                  <span className="text-[11px] xq-text-muted shrink-0">从珍藏调入：</span>
                  {progress.savedGames.slice(0, 3).map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        setCustomTitle(g.title);
                        if (g.pgnText) {
                          setCustomPgn(g.pgnText);
                        }
                      }}
                      className="min-h-[38px] max-w-[160px] px-2.5 rounded-lg xq-btn-secondary text-xs font-medium cursor-pointer truncate shrink-0"
                    >
                      {g.title}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="谱库名称（如：五七炮进三兵飞刀谱）"
                className="w-full min-w-0 min-h-[42px] px-3 py-2 rounded-xl border text-xs xq-surface xq-text-primary"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              />
              <input
                type="text"
                value={customSubtitle}
                onChange={(e) => setCustomSubtitle(e.target.value)}
                placeholder="核心要点备注（选填）"
                className="w-full min-w-0 min-h-[42px] px-3 py-2 rounded-xl border text-xs xq-surface xq-text-primary"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              />
              <div className="min-w-0 flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl border xq-surface" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                <span className="text-xs xq-text-secondary whitespace-nowrap shrink-0">主修方位</span>
                <SegmentedTabs
                  size="sm"
                  ariaLabel="自建谱主修方位"
                  value={customCamp}
                  onChange={setCustomCamp}
                  items={[
                    { id: 'red', label: '执红先手' },
                    { id: 'black', label: '执黑后手' },
                  ]}
                />
              </div>
            </div>

            <textarea
              value={customPgn}
              onChange={(e) => setCustomPgn(e.target.value)}
              rows={6}
              placeholder="粘贴支持 (变着) 与 {解说} 的中文 PGN 棋谱..."
              className="w-full min-w-0 p-3 rounded-xl border text-xs font-mono-tech xq-surface xq-text-primary leading-relaxed"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            />

            {creatorError && (
              <div className="text-xs font-medium" style={{ color: 'var(--xq-eval-red)' }}>
                {creatorError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setCreatorOpen(false)}
                className="min-h-[42px] px-3.5 rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleCreateCustomTree}
                className="min-h-[42px] px-4 rounded-xl xq-btn-primary text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <GitBranch className="w-3.5 h-3.5 shrink-0" />
                <span>解析分支树并开始背谱</span>
              </button>
            </div>
          </section>
        )}

        {/* 谱库分类过滤（严格限制于当前视口宽度内横向滚动，杜绝撑宽整页） */}
        <div className="w-full min-w-0 overflow-x-auto no-scrollbar pb-0.5">
          <SegmentedTabs
            ariaLabel="多分支谱库分类筛选"
            value={categoryFilter}
            onChange={setCategoryFilter}
            items={filterTabs}
          />
        </div>

        {/* 谱库卡片网格 */}
        <div className="w-full min-w-0 grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {visiblePreparedRepertoires.map(({ tree, treeBranches }) => {
            const legacyDrill = progress.openingDrills?.[tree.id];
            const m: RepertoireMasteryRecord | undefined =
              progress.repertoireMastery?.[tree.id] ||
              (legacyDrill
                ? {
                    repertoireId: tree.id,
                    clearedBranchKeys: treeBranches[0]?.branchKey ? [treeBranches[0].branchKey] : [],
                    weakNodeIds: [],
                    totalDrills: 1,
                    bestAccuracy: legacyDrill.bestAccuracy,
                    lastDrilledAt: legacyDrill.completedAt,
                  }
                : undefined);
            const clearedCount = m ? treeBranches.filter((b) => m.clearedBranchKeys.includes(b.branchKey)).length : 0;
            const weakCount = m?.weakNodeIds?.length || 0;
            const allCleared = treeBranches.length > 0 && clearedCount >= treeBranches.length;

            return (
              <div
                key={tree.id}
                className="min-w-0 xq-card-virtual rounded-2xl border p-4 sm:p-5 xq-surface flex flex-col justify-between gap-3.5 transition-colors hover:border-[var(--xq-border-strong)]"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div className="min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="min-w-0 text-base font-bold font-serif-sc xq-text-primary leading-snug">
                      {tree.title}
                    </h3>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {allCleared && (
                        <CheckCircle2 className="w-4 h-4" style={{ color: 'var(--xq-accent-jade)' }} />
                      )}
                      {tree.isCustom && (
                        <button
                          type="button"
                          onClick={() => onDeleteCustomRepertoire(tree.id)}
                          aria-label="删除自建谱"
                          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg xq-btn-secondary cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 零胶囊纯文本元数据 */}
                  <div className="text-xs xq-text-muted mt-1 font-mono-tabular flex items-center flex-wrap gap-x-1.5 gap-y-0.5">
                    <span>{tree.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>{tree.difficulty}</span>
                    <span aria-hidden="true">·</span>
                    <span style={{ color: tree.recommendedCamp === 'red' ? 'var(--xq-eval-red)' : 'var(--xq-text-primary)' }}>
                      {tree.recommendedCamp === 'red' ? '推荐执红' : '推荐执黑'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>共 {treeBranches.length} 条分支</span>
                  </div>

                  <p className="text-xs xq-text-secondary mt-2 leading-relaxed">{tree.subtitle}</p>

                  {/* 分支预览清单（移动端折叠以压缩卡片高度，平板/桌面端展开） */}
                  <div className="hidden sm:flex mt-3 pt-2.5 border-t flex-col gap-1" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                    {treeBranches.slice(0, 3).map((b) => {
                      const isDone = m?.clearedBranchKeys.includes(b.branchKey);
                      return (
                        <div key={b.branchKey} className="text-[11px] flex items-center justify-between gap-2 font-mono-tabular">
                          <span className="xq-text-secondary truncate">
                            {b.branchIndex === 0 ? '主线' : `⎇ 分支${b.branchIndex}`} · {b.forkMoveNotation}
                          </span>
                          <span className="shrink-0" style={{ color: isDone ? 'var(--xq-accent-jade)' : 'var(--xq-text-muted)' }}>
                            {isDone ? '已背熟' : `${b.nodeIds.length}手`}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="min-w-0 flex flex-col gap-2 pt-2 border-t" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular xq-text-muted">
                    <span className="truncate">
                      已背熟分支 <strong className="xq-text-primary">{clearedCount}/{treeBranches.length}</strong>
                      {m && m.bestAccuracy > 0 ? ` · 最佳准确率 ${m.bestAccuracy}%` : ''}
                    </span>
                    {weakCount > 0 && (
                      <span className="shrink-0" style={{ color: 'var(--xq-eval-red)' }}>待消卡点 {weakCount} 处</span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => openRepertoireTree(tree, 'explore')}
                      className="min-w-0 min-h-[44px] px-2.5 sm:px-3 rounded-xl text-xs font-medium xq-btn-secondary flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <BookOpen className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">分支图谱精讲</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openRepertoireTree(tree, 'sequential')}
                      className="min-w-0 min-h-[44px] px-2.5 sm:px-3 rounded-xl text-xs font-semibold xq-btn-primary flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <GitBranch className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">多分支背谱特训</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {filteredPreparedRepertoires.length > visibleCount && (
          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={() => setVisibleCount((prev) => prev + 16)}
              className="min-h-[44px] px-5 rounded-xl xq-btn-secondary text-xs font-medium cursor-pointer"
            >
              展开更多谱库（剩余 {filteredPreparedRepertoires.length - visibleCount} 套）
            </button>
          </div>
        )}
      </div>
    );
  }

  // ==================== 2. 多分支背谱与飞刀特训工作台视图（统一 4 层棋盘舞台） ====================
  const branchFinished = activeBranch ? cursorPly >= activeBranch.nodeIds.length : false;
  const inCheckCamp: Camp | null = isCampInCheck(board, turn) ? turn : null;

  const dockItems: BoardActionItem[] =
    trainerMode === 'explore'
      ? [
          {
            key: 'prev',
            label: '上一步',
            icon: <ChevronLeft className="w-3.5 h-3.5 shrink-0" />,
            disabled: cursorPly === 0,
            onClick: () => setCursorPly((p) => Math.max(0, p - 1)),
          },
          {
            key: 'fork',
            label: '回分叉',
            icon: <GitBranch className="w-3.5 h-3.5 shrink-0" />,
            disabled: !activeBranch || cursorPly <= (activeBranch.forkPly || 0),
            onClick: () => setCursorPly(activeBranch?.forkPly || 0),
          },
          {
            key: 'reset',
            label: '回开局',
            icon: <RotateCcw className="w-3.5 h-3.5 shrink-0" />,
            disabled: cursorPly === 0,
            onClick: () => setCursorPly(0),
          },
          {
            key: 'next',
            label: '下一手',
            icon: <ChevronRight className="w-3.5 h-3.5 shrink-0" />,
            variant: 'primary',
            disabled: !activeBranch || cursorPly >= activeBranch.nodeIds.length,
            onClick: () => setCursorPly((p) => Math.min(activeBranch?.nodeIds.length || 0, p + 1)),
          },
        ]
      : [
          {
            key: 'fork',
            label: '回分叉',
            icon: <GitBranch className="w-3.5 h-3.5 shrink-0" />,
            onClick: () => jumpToBranch(branchIndex, true),
          },
          {
            key: 'restart',
            label: trainerMode === 'random-exam' ? '换抽考' : '从头背',
            icon:
              trainerMode === 'random-exam' ? (
                <Shuffle className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              ),
            onClick: () => {
              if (trainerMode === 'random-exam') {
                const randIdx = Math.floor(Math.random() * Math.max(1, branches.length));
                jumpToBranch(randIdx, false);
              } else {
                jumpToBranch(branchIndex, false);
              }
            },
          },
          {
            key: 'hint',
            label: '提示正着',
            icon: <Lightbulb className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />,
            disabled: branchFinished || turn !== drillSide,
            onClick: () => setShowHintArrow(true),
          },
          {
            key: 'ai-sparring',
            label: '续战AI',
            icon: <Play className="w-3.5 h-3.5 shrink-0" />,
            variant: 'primary',
            onClick: () => {
              if (!parsedStudy || !activeBranch) return;
              const sliceIds = activeBranch.nodeIds.slice(0, cursorPly > 0 ? cursorPly : activeBranch.nodeIds.length);
              const movesIccs = sliceIds.map((id) => parsedStudy.nodes[id]?.iccs).filter(Boolean);
              onSendToPlay({
                baseFen: parsedStudy.baseFen,
                movesIccs,
                redName: drillSide === 'red' ? '我方（红）' : '象棋X 锦标赛陪练',
                blackName: drillSide === 'black' ? '我方（黑）' : '象棋X 锦标赛陪练',
                opponentMode: 'ai',
                enableAnalysis: false,
              });
            },
          },
        ];

  const handleChangeTrainerMode = (mode: TrainerMode) => {
    if (mode === 'weak-nodes') {
      if (combinedWeakNodeIds.length > 0) {
        startWeakNodesMode();
      } else {
        setTrainerMode('sequential');
        setFeedback({ tone: 'ok', text: '当前暂无易错卡点记录，可先进行遍历背谱或随机抽考。' });
      }
      return;
    }
    setTrainerMode(mode);
    setCursorPly(0);
    setSelectedSq(null);
    setShowHintArrow(false);
    if (mode === 'random-exam') {
      const randIdx = Math.floor(Math.random() * Math.max(1, branches.length));
      setBranchIndex(randIdx);
      setFeedback({
        tone: 'ok',
        text: '实战随机抽考已启动：对手将在分叉点随机变招，请凭记忆沉着应对！',
      });
    } else {
      setFeedback(null);
    }
  };

  const renderBranchConsoleContent = (closeSheetOnSelect = false) => (
    <div className="flex flex-col gap-3.5 min-w-0">
      <div className="min-w-0">
        <h2 className="text-base font-bold font-serif-sc xq-text-primary truncate">{selectedTree.title}</h2>
        <div className="text-xs xq-text-muted mt-0.5 font-mono-tabular truncate">
          {trainerMode === 'random-exam' && !branchFinished
            ? `实战随机抽考中 · 当前第 ${cursorPly} 手`
            : `${activeBranch?.label || '主线'} · 进度 ${cursorPly}/${activeBranch?.nodeIds.length || 0} 手`}
        </div>
      </div>

      {/* 配置性开关 */}
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={() => setSmartForkRewind((v) => !v)}
          className={`min-h-[42px] px-2 rounded-xl text-[11px] sm:text-xs font-medium flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${
            smartForkRewind ? 'xq-btn-primary font-semibold' : 'xq-btn-secondary'
          }`}
        >
          <GitBranch className="w-3.5 h-3.5 shrink-0" />
          <span>回退 {smartForkRewind ? '开' : '关'}</span>
        </button>

        <button
          type="button"
          onClick={() => setBlindMask((v) => !v)}
          className={`min-h-[42px] px-2 rounded-xl text-[11px] sm:text-xs font-medium flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${
            blindMask ? 'xq-btn-primary font-semibold' : 'xq-btn-secondary'
          }`}
        >
          <EyeOff className="w-3.5 h-3.5 shrink-0" />
          <span>盲算 {blindMask ? '开' : '关'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            const nextSide: Camp = drillSide === 'red' ? 'black' : 'red';
            setDrillSide(nextSide);
            setCursorPly(0);
            setSelectedSq(null);
          }}
          className="min-h-[42px] px-2 rounded-xl text-[11px] sm:text-xs font-medium xq-btn-secondary flex items-center justify-center whitespace-nowrap cursor-pointer"
        >
          <span>{drillSide === 'red' ? '执红视角' : '执黑视角'}</span>
        </button>
      </div>

      {/* 分支树导航图谱（支持一键切分支或跳至分叉点） */}
      <div className="flex flex-col gap-1.5 min-w-0">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold xq-text-secondary truncate">多分支变着树 ({branches.length} 条路线)</span>
          <span className="font-mono-tabular text-[11px] xq-text-muted shrink-0">
            准确率 {attemptsCount === 0 ? 100 : Math.max(0, Math.round(((attemptsCount - mistakesCount) / attemptsCount) * 100))}%
          </span>
        </div>

        <div className="flex flex-col gap-1.5 max-h-56 overflow-y-auto pr-0.5">
          {branches.map((b, idx) => {
            const isCur = idx === branchIndex;
            const isCleared = activeMastery.clearedBranchKeys.includes(b.branchKey);
            return (
              <div
                key={b.branchKey}
                className={`p-2.5 rounded-xl text-xs flex items-center justify-between gap-2 transition-colors xq-elevated ${
                  isCur ? 'ring-1 ring-[var(--xq-accent-gold)]' : 'opacity-90 hover:opacity-100'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    jumpToBranch(idx, false);
                    if (closeSheetOnSelect) setBranchSheetOpen(false);
                  }}
                  className="flex-1 min-w-0 text-left cursor-pointer"
                >
                  <div className="font-semibold xq-text-primary truncate">
                    {trainerMode === 'random-exam' && !branchFinished && isCur
                      ? '随机盲考路线（完赛揭晓）'
                      : b.label}
                  </div>
                  <div className="text-[11px] xq-text-muted font-mono-tabular mt-0.5 truncate">
                    {b.forkPly > 0 ? `⎇ 自第 ${b.forkPly} 手分叉 · 共 ${b.nodeIds.length} 手` : `主干全长 ${b.nodeIds.length} 手`}
                  </div>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  {b.forkPly > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        jumpToBranch(idx, true);
                        if (closeSheetOnSelect) setBranchSheetOpen(false);
                      }}
                      title="直接跳至该分支的分叉点开始背谱"
                      className="min-h-[38px] px-2.5 rounded-lg xq-btn-secondary text-[11px] font-medium cursor-pointer whitespace-nowrap"
                    >
                      从分叉背
                    </button>
                  )}
                  <span
                    className="text-[11px] font-mono-tabular font-semibold whitespace-nowrap"
                    style={{
                      color: isCleared
                        ? 'var(--xq-accent-jade)'
                        : isCur
                        ? 'var(--xq-accent-gold)'
                        : 'var(--xq-text-muted)',
                    }}
                  >
                    {isCleared ? '已背熟' : isCur ? '当前' : '待背'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {trainerMode === 'explore' && activeBranch && parsedStudy && (
        <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pt-2 border-t" style={{ borderColor: 'var(--xq-border-subtle)' }}>
          {activeBranch.nodeIds.map((nid, idx) => {
            const nd = parsedStudy.nodes[nid];
            if (!nd) return null;
            const isCur = cursorPly === idx + 1;
            const isFork = idx === activeBranch.forkPly && activeBranch.forkPly > 0;
            const isWeak = combinedWeakNodeIds.includes(nid);
            return (
              <button
                key={nid}
                type="button"
                onClick={() => {
                  setCursorPly(idx + 1);
                  if (closeSheetOnSelect) setBranchSheetOpen(false);
                }}
                className={`min-h-[38px] px-2.5 rounded-lg text-xs font-serif-sc cursor-pointer whitespace-nowrap ${
                  isCur ? 'xq-btn-primary font-semibold' : 'xq-elevated xq-text-primary'
                }`}
              >
                {idx + 1}.{nd.notation}
                {isFork ? ' ⎇' : ''}
                {isWeak ? ' !' : ''}
              </button>
            );
          })}
        </div>
      )}

      {/* 底部审局与实战衔接区 */}
      <div className="pt-2.5 border-t grid grid-cols-1 sm:grid-cols-2 gap-2" style={{ borderColor: 'var(--xq-border-subtle)' }}>
        <button
          type="button"
          onClick={() => {
            if (!parsedStudy || !activeBranch) return;
            const sliceIds = activeBranch.nodeIds.slice(0, cursorPly > 0 ? cursorPly : activeBranch.nodeIds.length);
            const movesIccs = sliceIds.map((id) => parsedStudy.nodes[id]?.iccs).filter(Boolean);
            setBranchSheetOpen(false);
            if (onLoadIntoStudy) {
              onLoadIntoStudy({
                baseFen: parsedStudy.baseFen,
                movesIccs,
                currentPly: movesIccs.length,
                flipped: drillSide === 'black',
                title: `${selectedTree.title} · ${activeBranch.label}`,
                redName: `${selectedTree.title}·红`,
                blackName: `${selectedTree.title}·黑`,
              });
            } else {
              onSendToPlay({
                baseFen: parsedStudy.baseFen,
                movesIccs,
                redName: `${selectedTree.title}·红`,
                blackName: `${selectedTree.title}·黑`,
                opponentMode: 'local-pvp',
                enableAnalysis: true,
              });
            }
          }}
          className="min-h-[44px] px-3 rounded-xl text-xs font-semibold xq-btn-secondary flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <Target className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
          <span>送入拆棋审局</span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (!parsedStudy || !activeBranch) return;
            const sliceIds = activeBranch.nodeIds.slice(0, cursorPly > 0 ? cursorPly : activeBranch.nodeIds.length);
            const movesIccs = sliceIds.map((id) => parsedStudy.nodes[id]?.iccs).filter(Boolean);
            setBranchSheetOpen(false);
            onSendToPlay({
              baseFen: parsedStudy.baseFen,
              movesIccs,
              redName: drillSide === 'red' ? '我方（红）' : '象棋X 锦标赛陪练',
              blackName: drillSide === 'black' ? '我方（黑）' : '象棋X 锦标赛陪练',
              opponentMode: 'ai',
              enableAnalysis: false,
            });
          }}
          className="min-h-[44px] px-3 rounded-xl text-xs font-semibold xq-btn-primary flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <Play className="w-4 h-4 shrink-0" />
          <span>接此分支实战</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="w-full min-w-0 grid grid-cols-1 lg:grid-cols-12 gap-3.5 lg:gap-5 items-start xq-stage-compact">
      {/* 左侧 7 列统一棋盘舞台（移动端一屏紧凑呈现，桌面端与拆棋审局严格同构） */}
      <div className="lg:col-span-7 min-w-0 flex flex-col gap-1.5 sm:gap-2.5">
        {/* 第一行：返回谱库 + 当前谱名与步数 + 移动端路线/偏好抽屉入口 */}
        <div className="xq-board-stage flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setBranchSheetOpen(false);
              setSelectedTree(null);
            }}
            className="min-h-[42px] px-2.5 sm:px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ChevronLeft className="w-4 h-4 shrink-0" />
            <span>返回谱库</span>
          </button>

          <div className="min-w-0 flex-1 text-center lg:text-right px-1">
            <div className="text-xs sm:text-sm font-serif-sc font-bold xq-text-primary truncate">
              {selectedTree.title}
            </div>
            <div className="text-[11px] font-mono-tabular xq-text-muted truncate">
              {trainerMode === 'random-exam' && !branchFinished
                ? `随机盲考 · 第 ${cursorPly} 手`
                : `${activeBranch?.label || '主线'} · ${cursorPly}/${activeBranch?.nodeIds.length || 0}手`}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setBranchSheetOpen(true)}
            className="lg:hidden min-h-[42px] px-2.5 rounded-xl xq-btn-secondary text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <GitBranch className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
            <span className="font-mono-tabular">路线 ({branches.length})</span>
          </button>
        </div>

        {/* 第二行：全宽等分 4 态训练模式切换（零横向裁切、零双排挤压） */}
        <div className="xq-board-stage">
          <SegmentedTabs
            fullWidth
            size="sm"
            ariaLabel="背谱训练模式切换"
            value={trainerMode}
            onChange={handleChangeTrainerMode}
            items={[
              { id: 'explore', label: '图谱精讲' },
              { id: 'sequential', label: '遍历背谱' },
              { id: 'random-exam', label: '随机抽考' },
              { id: 'weak-nodes', label: `卡点(${combinedWeakNodeIds.length})` },
            ]}
          />
        </div>

        <XiangqiBoard
          board={board}
          flipped={drillSide === 'black'}
          craftStyle={prefs.pieceCraft}
          boardMaterial={prefs.boardMaterial}
          showCoordinates={prefs.showCoordinates}
          selectedSquare={selectedSq}
          legalTargets={legalTargets}
          lastMove={blindMask && trainerMode !== 'explore' ? null : lastMove}
          arrows={arrows}
          dustBurst={dustBurst}
          inCheckCamp={inCheckCamp}
          canDragPiece={canDragPiece}
          getLegalTargetsForDrag={getLegalTargetsForDrag}
          onDropMove={attemptMove}
          onSquareClick={handleSquareClick}
        />

        {/* Layer 3 · 提示与反馈槽（实时反馈 / 布局要旨直接紧贴棋盘下方） */}
        <div
          className="xq-board-stage px-3 py-2 sm:p-3 rounded-xl border text-xs leading-snug sm:leading-relaxed flex items-start gap-2"
          style={{
            backgroundColor:
              feedback?.tone === 'warn' ? 'var(--xq-radar-warn-bg)' : 'var(--xq-bg-elevated)',
            borderColor:
              feedback?.tone === 'warn'
                ? 'var(--xq-eval-red)'
                : feedback?.tone === 'done'
                ? 'var(--xq-accent-jade)'
                : feedback?.tone === 'fork'
                ? 'var(--xq-accent-gold)'
                : 'var(--xq-border-subtle)',
            color:
              feedback?.tone === 'warn'
                ? 'var(--xq-eval-red)'
                : feedback?.tone === 'done'
                ? 'var(--xq-accent-jade)'
                : feedback?.tone === 'fork'
                ? 'var(--xq-accent-gold)'
                : 'var(--xq-text-primary)',
          }}
        >
          {feedback?.tone === 'warn' && <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />}
          {feedback?.tone === 'done' && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}
          {feedback?.tone === 'fork' && <GitBranch className="w-4 h-4 shrink-0 mt-0.5" />}
          <div className="min-w-0 flex-1 line-clamp-2 sm:line-clamp-none">
            {feedback ? (
              <span className="font-medium">{feedback.text}</span>
            ) : !blindMask || trainerMode === 'explore' || branchFinished ? (
              <>
                <span className="font-semibold mr-1" style={{ color: 'var(--xq-accent-gold)' }}>
                  {cursorPly === 0 ? '布局要旨：' : `第 ${cursorPly} 手（${currentNode?.notation || ''}）：`}
                </span>
                <span className="xq-text-secondary">
                  {cursorPly === 0
                    ? selectedTree.subtitle
                    : currentNode?.comment || '紧扣子力效率与肋道控制，衔接下一手正着。'}
                </span>
              </>
            ) : (
              <span className="xq-text-muted">无痕盲算开启中 · 请根据局面记忆走出正着</span>
            )}
          </div>
        </div>

        {/* Layer 4 · 统一位序拇指操作坞 */}
        <BoardActionDock items={dockItems} columns={4} />
      </div>

      {/* 桌面端右侧 5 列：分支树图谱与训练偏好常驻控制台 (>=1024px) */}
      <aside className="hidden lg:flex lg:col-span-5 min-w-0 flex-col gap-3">
        <div
          className="rounded-2xl border p-4 sm:p-5 xq-surface"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          {renderBranchConsoleContent(false)}
        </div>
      </aside>

      {/* 移动端上拉抽屉：多分支路线树、视角盲算开关与审局/实战衔接 */}
      <BottomSheetModal
        open={branchSheetOpen}
        onClose={() => setBranchSheetOpen(false)}
        mobileOnly
        title="多分支路线与背谱设置"
        titleIcon={<GitBranch className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />}
        closeLabel="收起面板"
      >
        {renderBranchConsoleContent(true)}
      </BottomSheetModal>
    </div>
  );
};
