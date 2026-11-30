import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Compass,
  EyeOff,
  Flame,
  GraduationCap,
  Play,
  Swords,
  Trash2,
} from 'lucide-react';
import {
  ANTI_TRAP_SCENARIOS,
  QuickAssessmentOutcome,
} from '../data/assessmentPack';
import { ENDGAME_THEORY_LIST } from '../data/endgameTheory';
import { AI_PROFILE_MAP, getRankForElo, XIANGQI_RANK_TIERS } from '../data/rankSystem';
import { TACTIC_ENCYCLOPEDIA } from '../data/tacticEncyclopedia';
import {
  MistakePuzzleItem,
  UserPreferences,
  UserProgress,
} from '../types/xiangqi';
import { analyzeMistakeWeaknessProfile } from '../utils/tacticalMotifs';
import { BlindfoldTrainView } from './BlindfoldTrainView';
import { MicroPracticeReceipt, MicroPracticeRunner, MicroPracticeTask } from './MicroPracticeRunner';
import { OnboardingStage } from './OnboardingStage';
import { QuickAssessmentRunner } from './QuickAssessmentRunner';
import { SegmentedTabs } from './ui';

interface ChallengeWorkspaceProps {
  prefs: UserPreferences;
  progress: UserProgress;
  quickShortcut?: { id: number; target: 'daily' | 'mistakes' | 'onboarding' | 'path' | 'repertoire' } | null;
  onConsumeQuickShortcut?: () => void;
  onReviewMistakeOutcome: (id: string, success: boolean) => void;
  onDeleteMistake: (id: string) => void;
  onClearMasteredMistakes?: () => void;
  onMasterTactic: (tacticId: string, attempts: number) => void;
  onClearEndgame: (endgameId: string, steps: number) => void;
  onClearAntiTrap?: (scenarioId: string, rounds: number) => void;
  onClearBlindfold: (drillId: string, attempts: number) => void;
  onCompleteOnboarding: (lessonId: string, attempts: number) => void;
  onSendToAnalysis: (payload: { baseFen: string; movesIccs: string[]; title?: string }) => void;
  onGoToPlay: () => void;
  onStartRatedExam?: () => void;
  onApplyQuickAssessment?: (outcome: QuickAssessmentOutcome, missedMistakes: MistakePuzzleItem[]) => void;
}

type TopicTab = 'mistakes' | 'antitrap' | 'tactics' | 'endgame';
type SubView = 'hub' | 'quick-test' | 'micro-practice' | 'blindfold' | 'onboarding';

function getMistakePhase(ply: number): 'opening' | 'middlegame' | 'endgame' {
  if (ply <= 14) return 'opening';
  if (ply <= 44) return 'middlegame';
  return 'endgame';
}

function isMasteredMistake(m: MistakePuzzleItem): boolean {
  return Boolean(m.solved && (m.reviewBox ?? 0) >= 3);
}

function isDueMistake(m: MistakePuzzleItem, nowTs: number): boolean {
  if (isMasteredMistake(m)) return false;
  return !m.solved || (m.nextReviewAt ?? 0) <= nowTs;
}

function formatNextReviewHint(m: MistakePuzzleItem, nowTs: number): string {
  const diffMs = (m.nextReviewAt ?? 0) - nowTs;
  if (diffMs <= 0) return '即将复测';
  const days = Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
  return `${days} 天后复测`;
}

export const ChallengeWorkspace: React.FC<ChallengeWorkspaceProps> = ({
  prefs,
  progress,
  quickShortcut,
  onConsumeQuickShortcut,
  onReviewMistakeOutcome,
  onDeleteMistake,
  onClearMasteredMistakes,
  onMasterTactic,
  onClearEndgame,
  onClearAntiTrap,
  onClearBlindfold,
  onCompleteOnboarding,
  onSendToAnalysis,
  onGoToPlay,
  onStartRatedExam,
  onApplyQuickAssessment,
}) => {
  const [topicTab, setTopicTab] = useState<TopicTab>(() =>
    progress.mistakeBook.length > 0 ? 'mistakes' : 'antitrap'
  );
  const [topicFilter, setTopicFilter] = useState<string>(() =>
    progress.mistakeBook.length > 0 ? 'due' : 'all'
  );
  const [confirmClearMastered, setConfirmClearMastered] = useState(false);
  const [subView, setSubView] = useState<SubView>('hub');
  const [activeQueue, setActiveQueue] = useState<MicroPracticeTask[]>([]);
  const [queueIndex, setQueueIndex] = useState(0);
  const [localClearedAntiTrapIds, setLocalClearedAntiTrapIds] = useState<Record<string, boolean>>({});
  const topicsSectionRef = useRef<HTMLElement | null>(null);

  const handleSelectTopicTab = (nextTab: TopicTab) => {
    setTopicTab(nextTab);
    setTopicFilter(nextTab === 'mistakes' ? 'due' : 'all');
    setConfirmClearMastered(false);
  };

  useEffect(() => {
    if (!quickShortcut) return;
    if (quickShortcut.target === 'mistakes') {
      setSubView('hub');
      setTopicTab('mistakes');
      setTopicFilter('due');
      setConfirmClearMastered(false);
    } else if (quickShortcut.target === 'onboarding') {
      setSubView('onboarding');
    } else if (quickShortcut.target === 'repertoire') {
      setSubView('hub');
      setTopicTab('antitrap');
      setTopicFilter('all');
    } else {
      setSubView('hub');
    }
    onConsumeQuickShortcut?.();
  }, [quickShortcut, onConsumeQuickShortcut]);

  const rankProfile = progress.rankProfile;
  const isCalibrated =
    rankProfile.rankedGames > 0 || Boolean(rankProfile.quickAssessmentCompletedAt);
  const rankInfo = useMemo(() => getRankForElo(rankProfile.elo), [rankProfile.elo]);
  const promotionTarget = useMemo(() => {
    if (!rankProfile.promotionReadyTierId) return null;
    return XIANGQI_RANK_TIERS.find((t) => t.id === rankProfile.promotionReadyTierId) || rankInfo.next;
  }, [rankInfo.next, rankProfile.promotionReadyTierId]);

  const examDifficulty = rankInfo.current.recommendedDifficulty;
  const examOpponent = AI_PROFILE_MAP[examDifficulty];
  const winRatePct =
    rankProfile.rankedGames > 0 ? Math.round((rankProfile.wins / rankProfile.rankedGames) * 100) : 0;

  // 错题薄弱诊断
  const weakness = useMemo(
    () => analyzeMistakeWeaknessProfile(progress.mistakeBook),
    [progress.mistakeBook]
  );

  const nowTs = useMemo(() => Date.now(), [progress.mistakeBook]);
  const sortedMistakes = useMemo(() => {
    return [...progress.mistakeBook].sort((a, b) => {
      const aRank = isDueMistake(a, nowTs) ? 0 : isMasteredMistake(a) ? 2 : 1;
      const bRank = isDueMistake(b, nowTs) ? 0 : isMasteredMistake(b) ? 2 : 1;
      if (aRank !== bRank) return aRank - bRank;
      return b.lossCp - a.lossCp;
    });
  }, [nowTs, progress.mistakeBook]);

  const dueMistakes = useMemo(
    () => sortedMistakes.filter((m) => isDueMistake(m, nowTs)),
    [nowTs, sortedMistakes]
  );

  const archivedMistakes = useMemo(
    () => sortedMistakes.filter((m) => !isDueMistake(m, nowTs)),
    [nowTs, sortedMistakes]
  );

  const masteredMistakes = useMemo(
    () => sortedMistakes.filter((m) => isMasteredMistake(m)),
    [sortedMistakes]
  );

  const coolingMistakesCount = Math.max(0, archivedMistakes.length - masteredMistakes.length);

  // 将四类专题统一转为 3 分钟微实战任务对象
  const mistakeToTask = (m: MistakePuzzleItem): MicroPracticeTask => ({
    id: m.id,
    sourceKind: 'mistake',
    title: m.title || `第 ${m.ply} 手关键漏着`,
    subtitle: `错题档案 · 第 ${m.ply} 手`,
    fen: m.fen,
    camp: m.camp,
    solutionIccs: [m.bestMoveIccs],
    badMoveIccs: m.badMoveIccs,
    badMoveLabel: m.badMoveNotation,
    bestMoveLabel: m.bestMoveNotation,
    lossCp: m.lossCp,
    principle:
      m.coachComment ||
      `原战局走了「${m.badMoveNotation}」导致亏损 ${(m.lossCp / 100).toFixed(1)} 兵，先走出正着「${m.bestMoveNotation}」，再稳守 3 回合巩固棋感。`,
    sparringRounds: 3,
    sparringDifficulty: examDifficulty,
  });

  const antiTrapToTask = (item: (typeof ANTI_TRAP_SCENARIOS)[number]): MicroPracticeTask => ({
    id: item.id,
    sourceKind: 'anti-trap',
    title: item.title,
    subtitle: `${item.openingFamily} · ${item.trapName}`,
    fen: item.fen,
    camp: item.camp,
    solutionIccs: [item.bestMoveIccs],
    badMoveIccs: item.badMoveIccs,
    badMoveLabel: item.badMoveLabel,
    bestMoveLabel: item.bestMoveLabel,
    principle: item.principle,
    sparringRounds: item.sparringMoves,
    sparringDifficulty: 'am-3',
  });

  const tacticToTask = (t: (typeof TACTIC_ENCYCLOPEDIA)[number]): MicroPracticeTask => ({
    id: t.id,
    sourceKind: 'tactic',
    title: t.name,
    subtitle: `杀法直觉 · ${t.categoryLabel}`,
    fen: t.fen,
    camp: 'red',
    solutionIccs: t.solutionIccs,
    principle: `${t.mnemonic}（${t.drillHint}）`,
    sparringRounds: 2,
    sparringDifficulty: 'am-3',
  });

  const endgameToTask = (e: (typeof ENDGAME_THEORY_LIST)[number]): MicroPracticeTask => ({
    id: e.id,
    sourceKind: 'endgame',
    title: e.title,
    subtitle: `残局赢棋 · ${e.goalLabel}`,
    fen: e.fen,
    camp: 'red',
    solutionIccs: e.openingHintIccs ? [e.openingHintIccs] : [],
    principle: e.keyPrinciple,
    sparringRounds: 3,
    sparringDifficulty: 'am-3',
  });

  const launchMicroPractice = (tasks: MicroPracticeTask[], startIdx = 0) => {
    if (tasks.length === 0) return;
    setActiveQueue(tasks);
    setQueueIndex(startIdx);
    setSubView('micro-practice');
  };

  const handleLaunchTodayRecommended = () => {
    if (dueMistakes.length > 0) {
      launchMicroPractice(dueMistakes.map(mistakeToTask), 0);
      return;
    }
    if (sortedMistakes.length > 0) {
      launchMicroPractice(sortedMistakes.map(mistakeToTask), 0);
      return;
    }
    // 新棋友暂无错题时，默认推荐「防飞刀」首个高频陷阱局
    launchMicroPractice(ANTI_TRAP_SCENARIOS.map(antiTrapToTask), 0);
  };

  const handleCompleteMicroPractice = (receipt: MicroPracticeReceipt) => {
    if (receipt.sourceKind === 'mistake') {
      onReviewMistakeOutcome(receipt.taskId, true);
    } else if (receipt.sourceKind === 'tactic') {
      onMasterTactic(receipt.taskId, Math.max(1, receipt.attemptsOnKeyMove + 1));
    } else if (receipt.sourceKind === 'endgame') {
      onClearEndgame(receipt.taskId, Math.max(1, receipt.sparringCompletedRounds + 1));
    } else if (receipt.sourceKind === 'anti-trap') {
      setLocalClearedAntiTrapIds((prev) => ({ ...prev, [receipt.taskId]: true }));
      onClearAntiTrap?.(receipt.taskId, Math.max(1, receipt.sparringCompletedRounds));
    }
  };

  const handleStartExam = () => {
    if (onStartRatedExam) {
      onStartRatedExam();
    } else {
      onGoToPlay();
    }
  };

  // 子视图：3 分钟 5 题快测 / 棋力复测
  if (subView === 'quick-test') {
    return (
      <QuickAssessmentRunner
        prefs={prefs}
        currentElo={rankProfile.elo}
        hasRankedGames={rankProfile.rankedGames > 0}
        hasCompletedQuickTest={Boolean(rankProfile.quickAssessmentCompletedAt)}
        onExit={() => setSubView('hub')}
        onApplyResult={(outcome, missed) => {
          onApplyQuickAssessment?.(outcome, missed);
        }}
        onStartRatedExam={() => {
          setSubView('hub');
          handleStartExam();
        }}
      />
    );
  }

  // 子视图：3 分钟微实战（破招 → 3 回合对练 → 成长回执）
  if (subView === 'micro-practice' && activeQueue[queueIndex]) {
    const activeTask = activeQueue[queueIndex];
    return (
      <MicroPracticeRunner
        key={`${activeTask.id}-${queueIndex}`}
        task={activeTask}
        prefs={prefs}
        onExit={() => setSubView('hub')}
        onComplete={handleCompleteMicroPractice}
        hasNextTask={queueIndex + 1 < activeQueue.length}
        onNextTask={() => setQueueIndex((i) => Math.min(activeQueue.length - 1, i + 1))}
      />
    );
  }

  // 次级入口：盲棋心算
  if (subView === 'blindfold') {
    return (
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => setSubView('hub')}
          className="min-h-[40px] px-3 rounded-xl xq-btn-secondary text-xs font-semibold cursor-pointer"
        >
          ← 返回棋力评测
        </button>
        <BlindfoldTrainView
          prefs={prefs}
          progress={progress}
          onClearBlindfold={onClearBlindfold}
        />
      </div>
    );
  }

  // 次级入口：入门基础走法
  if (subView === 'onboarding') {
    return (
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => setSubView('hub')}
          className="min-h-[40px] px-3 rounded-xl xq-btn-secondary text-xs font-semibold cursor-pointer"
        >
          ← 返回棋力评测
        </button>
        <OnboardingStage
          prefs={prefs}
          progress={progress}
          onCompleteLesson={onCompleteOnboarding}
          onExitToLibrary={() => setSubView('hub')}
          onGoToPlay={onGoToPlay}
          onStartGraduationMatch={handleStartExam}
        />
      </div>
    );
  }

  const phaseLabels: Record<'opening' | 'middlegame' | 'endgame', string> = {
    opening: '开局',
    middlegame: '中局',
    endgame: '残局',
  };

  const handleJumpToDiagnosisMistakes = () => {
    setTopicTab('mistakes');
    if (dueMistakes.length > 0) {
      setTopicFilter('due');
    } else if (weakness && weakness.totalMistakes > 0) {
      setTopicFilter(weakness.weakestPhase);
    } else {
      setTopicFilter('all');
    }
    topicsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  // 已定级态动态计算唯一主推荐动作；仅在存在待巩固错题时展示次按钮，避免与下方专题重复
  const primaryAction = promotionTarget
    ? {
        label: '开始晋级守关赛',
        icon: Play,
        onClick: handleStartExam,
      }
    : dueMistakes.length > 0
    ? {
        label: `今日微实战（${dueMistakes.length}）`,
        icon: Swords,
        onClick: handleLaunchTodayRecommended,
      }
    : {
        label: '开始棋力评测',
        icon: Play,
        onClick: handleStartExam,
      };

  const secondaryAction =
    dueMistakes.length > 0
      ? promotionTarget
        ? {
            label: `巩固漏着(${dueMistakes.length})`,
            onClick: handleLaunchTodayRecommended,
          }
        : {
            label: '棋力评测',
            onClick: handleStartExam,
          }
      : null;

  const PrimaryActionIcon = primaryAction.icon;

  return (
    <div className="w-full max-w-5xl mx-auto flex flex-col gap-3 sm:gap-4 pb-4">
      {/* 1. 棋力中枢单卡（新老分态 + 段位与诊断合并 + 唯一焦点主按钮，释放移动端首屏空间给实用专题） */}
      {!isCalibrated ? (
        <section className="rounded-2xl xq-card p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5 lg:gap-6">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center justify-between lg:justify-start gap-2.5 text-[11.5px] font-semibold xq-text-muted">
              <span className="inline-flex items-center gap-1.5">
                <Award className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
                <span>棋力定级中枢</span>
              </span>
              <span className="font-mono-tabular">5 题 · 约 3 分钟</span>
            </div>
            <h1 className="text-[22px] sm:text-[24px] font-bold font-serif-sc xq-text-primary leading-tight">
              棋力待定级
            </h1>
            <p className="text-[12.5px] sm:text-[13px] xq-text-secondary leading-relaxed">
              先用 5 道阶梯实战题校准初始段位，自动生成开中残薄弱诊断；完成后快测将自动收拢至底部。
            </p>
          </div>

          <div className="grid grid-cols-[1.45fr_1fr] gap-2.5 shrink-0 lg:min-w-[310px]">
            <button
              type="button"
              onClick={() => setSubView('quick-test')}
              className="min-h-[46px] px-3.5 rounded-xl xq-btn-primary text-[13.5px] font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Compass className="w-4 h-4 shrink-0" />
              <span>开始 3 分钟快测</span>
            </button>
            <button
              type="button"
              onClick={handleStartExam}
              className="min-h-[46px] px-3 rounded-xl xq-btn-secondary text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 shrink-0" />
              <span>实战定级</span>
            </button>
          </div>
        </section>
      ) : (
        <section className="rounded-2xl xq-card p-4 sm:p-5 flex flex-col lg:grid lg:grid-cols-[1.15fr_1fr] lg:items-center gap-3 lg:gap-6">
          {/* 左/上：段位坐标 + 进度条 + 无边框单行战绩 */}
          <div className="space-y-2.5 min-w-0">
            <div className="flex items-baseline justify-between gap-3">
              <div className="flex items-baseline gap-2 min-w-0">
                <h1 className="text-[22px] sm:text-[25px] font-bold font-serif-sc xq-text-primary leading-tight truncate">
                  {rankInfo.current.name}
                </h1>
                {rankProfile.lastDelta !== null && rankProfile.lastDelta !== 0 && (
                  <span
                    className="text-[12px] font-bold font-mono-tabular shrink-0"
                    style={{
                      color:
                        rankProfile.lastDelta > 0
                          ? 'var(--xq-accent-jade)'
                          : 'var(--xq-accent-crimson)',
                    }}
                  >
                    {rankProfile.lastDelta > 0 ? `+${rankProfile.lastDelta}` : rankProfile.lastDelta}
                  </span>
                )}
              </div>
              <div className="flex items-baseline gap-1 font-mono-tabular shrink-0">
                <span
                  className="text-[22px] sm:text-[25px] font-extrabold leading-none"
                  style={{ color: 'var(--xq-accent-gold)' }}
                >
                  {rankProfile.elo}
                </span>
                <span className="text-[11px] xq-text-muted">分</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11.5px] sm:text-[12px] xq-text-secondary font-mono-tabular">
                <span className="truncate">
                  {promotionTarget ? (
                    <span className="font-semibold" style={{ color: 'var(--xq-accent-gold)' }}>
                      已解锁「{promotionTarget.name}」晋级守关赛
                    </span>
                  ) : rankInfo.next ? (
                    `距 ${rankInfo.next.name} 差 ${rankInfo.pointsToNext} 分`
                  ) : (
                    '已达最高棋力段位'
                  )}
                </span>
                <span className="shrink-0">考官：{examOpponent.name}</span>
              </div>
              <div
                className="w-full h-1.5 rounded-full overflow-hidden"
                style={{ backgroundColor: 'var(--xq-border-subtle)' }}
              >
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${promotionTarget ? 100 : rankInfo.progressPct}%`,
                    backgroundColor: 'var(--xq-accent-gold)',
                  }}
                />
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] sm:text-[12px] xq-text-muted font-mono-tabular">
                {rankProfile.rankedGames > 0 ? (
                  <>
                    <span>评测 {rankProfile.rankedGames} 局</span>
                    <span className="opacity-45">·</span>
                    <span>胜率 {winRatePct}%</span>
                    <span className="opacity-45">·</span>
                    <span>连胜 {rankProfile.winStreak}</span>
                    <span className="opacity-45">·</span>
                    <span>峰值 {rankProfile.peakElo}</span>
                  </>
                ) : (
                  <>
                    <span>快测已定级</span>
                    <span className="opacity-45">·</span>
                    <span>峰值 {rankProfile.peakElo}</span>
                    <span className="opacity-45">·</span>
                    <span>待实战评测校验</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* 右/下：仅在存在待巩固漏着时展示紧凑诊断条，清零后自动收起释放首屏空间 */}
          <div
            className={`lg:border-l lg:pl-6 flex flex-col gap-3 ${
              dueMistakes.length > 0 && weakness && weakness.totalMistakes > 0
                ? 'border-t pt-3 lg:border-t-0 lg:pt-0'
                : 'pt-0.5 lg:pt-0'
            }`}
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            {dueMistakes.length > 0 && weakness && weakness.totalMistakes > 0 && (
              <button
                type="button"
                onClick={handleJumpToDiagnosisMistakes}
                className="w-full min-h-[44px] -mx-1.5 px-1.5 py-1 rounded-xl text-left hover:bg-[var(--xq-bg-hover)] transition-colors flex items-center justify-between gap-2 cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[12.5px]">
                    <span className="font-semibold xq-text-primary truncate">
                      薄弱：{phaseLabels[weakness.weakestPhase]}
                    </span>
                    <span
                      className="font-mono-tabular font-semibold shrink-0"
                      style={{ color: 'var(--xq-accent-crimson)' }}
                    >
                      均损 {weakness.avgLossPawns} 兵
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11.5px] xq-text-muted font-mono-tabular truncate">
                    开 {weakness.phaseCounts.opening} / 中 {weakness.phaseCounts.middlegame} / 残{' '}
                    {weakness.phaseCounts.endgame}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span
                    className="text-[11.5px] font-semibold font-mono-tabular whitespace-nowrap"
                    style={{ color: 'var(--xq-accent-crimson)' }}
                  >
                    待巩固 {dueMistakes.length}
                  </span>
                  <ChevronRight className="w-4 h-4 xq-text-muted" />
                </div>
              </button>
            )}

            {secondaryAction ? (
              <div className="grid grid-cols-[1.45fr_1fr] gap-2.5">
                <button
                  type="button"
                  onClick={primaryAction.onClick}
                  className="min-h-[46px] px-3.5 rounded-xl xq-btn-primary text-[13.5px] font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <PrimaryActionIcon className="w-4 h-4 shrink-0" />
                  <span>{primaryAction.label}</span>
                </button>
                <button
                  type="button"
                  onClick={secondaryAction.onClick}
                  className="min-h-[46px] px-3 rounded-xl xq-btn-secondary text-[13px] font-semibold inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
                >
                  <span>{secondaryAction.label}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={primaryAction.onClick}
                className="w-full min-h-[46px] px-4 rounded-xl xq-btn-primary text-[14px] font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <PrimaryActionIcon className="w-4 h-4 shrink-0" />
                <span>{primaryAction.label}</span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* 3. 实用专题：进度摘要 + 分类筛选 + 响应式双列紧凑卡片 */}
      {(() => {
        const isAntiTrapCleared = (id: string) =>
          Boolean(progress.antiTrapClears?.[id] || localClearedAntiTrapIds[id]);

        const antiTrapClearedCount = ANTI_TRAP_SCENARIOS.filter((item) => isAntiTrapCleared(item.id)).length;
        const tacticsMasteredCount = TACTIC_ENCYCLOPEDIA.filter((t) => Boolean(progress.masteredTactics?.[t.id])).length;
        const endgameClearedCount = ENDGAME_THEORY_LIST.filter((e) => Boolean(progress.endgameClears?.[e.id])).length;

        const filteredMistakes = sortedMistakes.filter((m) => {
          if (topicFilter === 'all') return true;
          if (topicFilter === 'due') return isDueMistake(m, nowTs);
          if (topicFilter === 'archived') return !isDueMistake(m, nowTs);
          return getMistakePhase(m.ply) === topicFilter;
        });

        const filteredAntiTraps = ANTI_TRAP_SCENARIOS.filter((item) => {
          if (topicFilter === 'todo') return !isAntiTrapCleared(item.id);
          if (topicFilter === 'done') return isAntiTrapCleared(item.id);
          return true;
        });

        const filteredTactics = TACTIC_ENCYCLOPEDIA.filter((t) => {
          if (topicFilter === 'all') return true;
          if (topicFilter === 'todo') return !progress.masteredTactics?.[t.id];
          return t.categoryLabel === topicFilter;
        });

        const filteredEndgames = ENDGAME_THEORY_LIST.filter((e) => {
          if (topicFilter === 'all') return true;
          if (topicFilter === 'todo') return !progress.endgameClears?.[e.id];
          return e.categoryLabel === topicFilter;
        });

        const antiTrapRemainingCount = Math.max(0, ANTI_TRAP_SCENARIOS.length - antiTrapClearedCount);
        const tacticsRemainingCount = Math.max(0, TACTIC_ENCYCLOPEDIA.length - tacticsMasteredCount);
        const endgameRemainingCount = Math.max(0, ENDGAME_THEORY_LIST.length - endgameClearedCount);

        const filterOptions: { id: string; label: string }[] =
          topicTab === 'mistakes'
            ? [
                { id: 'due', label: `待巩固(${dueMistakes.length})` },
                { id: 'archived', label: `已巩固(${archivedMistakes.length})` },
                { id: 'opening', label: '开局' },
                { id: 'middlegame', label: '中局' },
                { id: 'endgame', label: '残局' },
                { id: 'all', label: `全部(${sortedMistakes.length})` },
              ]
            : topicTab === 'antitrap'
            ? [
                { id: 'all', label: '全部' },
                { id: 'todo', label: `未通关(${antiTrapRemainingCount})` },
                { id: 'done', label: `已通关(${antiTrapClearedCount})` },
              ]
            : topicTab === 'tactics'
            ? [
                { id: 'all', label: '全部' },
                { id: 'todo', label: `未掌握(${tacticsRemainingCount})` },
                { id: '车杀体系', label: '车杀' },
                { id: '马杀体系', label: '马杀' },
                { id: '炮杀体系', label: '炮杀' },
                { id: '兵将联合', label: '兵将' },
              ]
            : [
                { id: 'all', label: '全部' },
                { id: 'todo', label: `未通关(${endgameRemainingCount})` },
                { id: '兵卒残局', label: '兵卒' },
                { id: '车类残局', label: '车类' },
                { id: '马类残局', label: '马类' },
                { id: '炮类残局', label: '炮类' },
                { id: '守和定式', label: '守和' },
              ];

        const progressSummary =
          topicTab === 'mistakes'
            ? {
                label:
                  sortedMistakes.length === 0
                    ? '暂无错题记录'
                    : dueMistakes.length > 0
                    ? `待巩固 ${dueMistakes.length} · 已巩固 ${archivedMistakes.length}`
                    : `今日已清零（归档 ${archivedMistakes.length} 题）`,
                pct:
                  sortedMistakes.length === 0
                    ? 0
                    : Math.round((archivedMistakes.length / sortedMistakes.length) * 100),
                accent: dueMistakes.length > 0 ? 'var(--xq-accent-crimson)' : 'var(--xq-accent-jade)',
              }
            : topicTab === 'antitrap'
            ? {
                label: `防飞刀通关 ${antiTrapClearedCount} / ${ANTI_TRAP_SCENARIOS.length}`,
                pct: Math.round((antiTrapClearedCount / Math.max(1, ANTI_TRAP_SCENARIOS.length)) * 100),
                accent: 'var(--xq-accent-jade)',
              }
            : topicTab === 'tactics'
            ? {
                label: `杀法掌握 ${tacticsMasteredCount} / ${TACTIC_ENCYCLOPEDIA.length}`,
                pct: Math.round((tacticsMasteredCount / Math.max(1, TACTIC_ENCYCLOPEDIA.length)) * 100),
                accent: 'var(--xq-accent-jade)',
              }
            : {
                label: `残局通关 ${endgameClearedCount} / ${ENDGAME_THEORY_LIST.length}`,
                pct: Math.round((endgameClearedCount / Math.max(1, ENDGAME_THEORY_LIST.length)) * 100),
                accent: 'var(--xq-accent-jade)',
              };

        return (
          <section ref={topicsSectionRef} className="space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="flex items-center justify-between sm:justify-start gap-2.5">
                <h2 className="text-[15px] font-bold xq-text-primary">实用专题</h2>
                <span className="sm:hidden text-[11.5px] font-medium xq-text-muted font-mono-tabular whitespace-nowrap">
                  {progressSummary.label}
                </span>
              </div>
              <SegmentedTabs<TopicTab>
                value={topicTab}
                onChange={handleSelectTopicTab}
                items={[
                  {
                    id: 'mistakes',
                    label:
                      dueMistakes.length > 0
                        ? `错题档案(${dueMistakes.length})`
                        : '错题档案',
                  },
                  { id: 'antitrap', label: '防飞刀' },
                  { id: 'tactics', label: '杀法直觉' },
                  { id: 'endgame', label: '残局赢棋' },
                ]}
              />
            </div>

            {/* 紧凑进度摘要 + 语义分类筛选条（无嵌套重边框，筛选激活态克制不抢主 CTA） */}
            <div className="px-0.5 py-1 flex flex-col md:flex-row md:items-center md:justify-between gap-2">
              <div className="hidden sm:flex items-center gap-3 min-w-0">
                <span className="text-xs font-semibold xq-text-primary font-mono-tabular whitespace-nowrap">
                  {progressSummary.label}
                </span>
                <div
                  className="w-24 sm:w-28 h-1.5 rounded-full overflow-hidden shrink-0"
                  style={{ backgroundColor: 'var(--xq-bg-hover)' }}
                >
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${progressSummary.pct}%`,
                      backgroundColor: progressSummary.accent,
                    }}
                  />
                </div>
              </div>

              <div
                className="flex items-center gap-1 overflow-x-auto no-scrollbar"
                role="group"
                aria-label="专题分类筛选"
              >
                {filterOptions.map((opt) => {
                  const active = topicFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setTopicFilter(opt.id);
                        setConfirmClearMastered(false);
                      }}
                      className={`min-h-[36px] px-2.5 rounded-lg text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        active
                          ? 'xq-option-selected font-semibold'
                          : 'xq-text-secondary hover:bg-[var(--xq-bg-hover)] hover:text-[var(--xq-text-primary)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tab 1: 错题档案（默认聚焦待巩固，满阶自动归档，保留手动清理权） */}
            {topicTab === 'mistakes' && (
              <>
                {sortedMistakes.length === 0 ? (
                  <div className="rounded-2xl xq-card p-6 text-center space-y-3">
                    <div className="text-[14px] font-semibold xq-text-primary">暂无错题记录</div>
                    <p className="text-[12.5px] xq-text-muted max-w-md mx-auto">
                      快测或复盘中发现的关键失误将自动收入这里。
                    </p>
                    <div className="flex items-center justify-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={isCalibrated ? handleStartExam : () => setSubView('quick-test')}
                        className="min-h-[44px] px-4 rounded-xl xq-btn-primary text-xs font-bold whitespace-nowrap cursor-pointer"
                      >
                        {isCalibrated ? '打一盘实战评测' : '做 3 分钟快测采集'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectTopicTab('antitrap')}
                        className="min-h-[44px] px-4 rounded-xl xq-btn-secondary text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        先练防飞刀专题
                      </button>
                    </div>
                  </div>
                ) : filteredMistakes.length === 0 && topicFilter === 'due' ? (
                  <div className="rounded-2xl xq-card p-6 text-center space-y-3">
                    <div
                      className="inline-flex items-center justify-center gap-1.5 text-[14px] font-semibold"
                      style={{ color: 'var(--xq-accent-jade)' }}
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>今日错题已全部巩固</span>
                    </div>
                    <p className="text-[12.5px] xq-text-muted max-w-md mx-auto font-mono-tabular">
                      {coolingMistakesCount > 0 && masteredMistakes.length > 0
                        ? `${coolingMistakesCount} 题已进入间隔复习，${masteredMistakes.length} 题满阶已掌握并归档。`
                        : masteredMistakes.length > 0
                        ? `共 ${masteredMistakes.length} 题已满阶掌握并自动归档，随时可在归档中回看。`
                        : `${coolingMistakesCount} 题已进入遗忘曲线间隔，到期后自动回到待巩固。`}
                    </p>
                    <div className="flex items-center justify-center gap-2.5 pt-1 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setTopicFilter('archived')}
                        className="min-h-[40px] px-3.5 rounded-xl xq-btn-secondary text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        查看已巩固归档 ({archivedMistakes.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectTopicTab('antitrap')}
                        className="min-h-[40px] px-3.5 rounded-xl xq-btn-secondary text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        去练防飞刀
                      </button>
                    </div>
                  </div>
                ) : filteredMistakes.length === 0 ? (
                  <div className="rounded-2xl xq-card p-6 text-center space-y-2.5">
                    <div className="text-xs xq-text-muted">当前筛选下暂无错题</div>
                    <button
                      type="button"
                      onClick={() => setTopicFilter(dueMistakes.length > 0 ? 'due' : 'all')}
                      className="min-h-[38px] px-3.5 rounded-xl xq-btn-secondary text-xs font-semibold cursor-pointer"
                    >
                      {dueMistakes.length > 0 ? '回到待巩固' : '查看全部错题'}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {/* 已巩固归档页头：清晰告知保留意义 + 安全二次确认一键清理已掌握 */}
                    {topicFilter === 'archived' && masteredMistakes.length > 0 && onClearMasteredMistakes && (
                      <div className="rounded-xl xq-card px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="xq-text-secondary">
                          已掌握 <span className="font-mono-tabular font-semibold xq-text-primary">{masteredMistakes.length}</span> 题（默认保留，用于开中残薄弱画像统计）
                        </span>
                        {confirmClearMastered ? (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setConfirmClearMastered(false)}
                              className="min-h-[34px] px-2.5 rounded-lg xq-btn-secondary text-[11px] cursor-pointer whitespace-nowrap"
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onClearMasteredMistakes();
                                setConfirmClearMastered(false);
                              }}
                              className="min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                              style={{
                                backgroundColor: 'var(--xq-accent-crimson)',
                                color: 'var(--xq-text-on-accent)',
                              }}
                            >
                              确认清理 ({masteredMistakes.length})
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmClearMastered(true)}
                            className="min-h-[34px] px-2.5 rounded-lg xq-btn-secondary text-[11px] font-medium xq-text-secondary hover:text-[var(--xq-accent-crimson)] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5 shrink-0" />
                            <span>一键清理已掌握</span>
                          </button>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {filteredMistakes.map((m, idx) => {
                        const isDue = isDueMistake(m, nowTs);
                        const isMastered = isMasteredMistake(m);
                        const box = m.reviewBox ?? (m.solved ? 1 : 0);
                        const phase = phaseLabels[getMistakePhase(m.ply)];
                        return (
                          <div
                            key={m.id}
                            className="rounded-xl xq-card px-3.5 py-3 flex items-center justify-between gap-2.5 hover:border-[var(--xq-border-strong)] transition-colors"
                          >
                            <button
                              type="button"
                              onClick={() => launchMicroPractice(filteredMistakes.map(mistakeToTask), idx)}
                              className="flex-1 min-w-0 text-left cursor-pointer"
                            >
                              <div className="flex items-center gap-2">
                                <span className="text-[14px] font-semibold xq-text-primary truncate">
                                  {m.title || `第 ${m.ply} 手漏着`}
                                </span>
                                {isDue ? (
                                  <span
                                    className="text-[11px] font-semibold shrink-0"
                                    style={{ color: 'var(--xq-accent-crimson)' }}
                                  >
                                    待巩固
                                  </span>
                                ) : isMastered ? (
                                  <span
                                    className="inline-flex items-center gap-0.5 text-[11px] font-semibold shrink-0"
                                    style={{ color: 'var(--xq-accent-jade)' }}
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                    已掌握
                                  </span>
                                ) : (
                                  <span
                                    className="text-[11px] font-semibold font-mono-tabular shrink-0"
                                    style={{ color: 'var(--xq-accent-jade)' }}
                                  >
                                    巩固中 {box}/3 · {formatNextReviewHint(m, nowTs)}
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 text-[12px] xq-text-muted font-mono-tabular truncate">
                                {phase} · 实着 {m.badMoveNotation} → 正着 {m.bestMoveNotation} · 亏{' '}
                                {(m.lossCp / 100).toFixed(1)} 兵
                              </div>
                            </button>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  onSendToAnalysis({
                                    baseFen: m.fen,
                                    movesIccs: [],
                                    title: m.title || '错题拆解',
                                  })
                                }
                                title="转入拆棋复盘深拆"
                                aria-label="转入拆棋复盘深拆"
                                className="min-w-[40px] min-h-[40px] rounded-lg xq-btn-secondary flex items-center justify-center cursor-pointer"
                              >
                                <BookOpen className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteMistake(m.id)}
                                title="移出错题档案"
                                aria-label="移出错题档案"
                                className="min-w-[40px] min-h-[40px] rounded-lg xq-btn-secondary flex items-center justify-center xq-text-muted hover:text-[var(--xq-accent-crimson)] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}

            {/* Tab 2: 防飞刀（前 8 手避坑） */}
            {topicTab === 'antitrap' &&
              (filteredAntiTraps.length === 0 ? (
                <div
                  className="rounded-2xl border xq-elevated p-6 text-center space-y-2.5"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <div className="text-xs xq-text-muted">当前筛选下暂无防飞刀关卡</div>
                  <button
                    type="button"
                    onClick={() => setTopicFilter('all')}
                    className="min-h-[38px] px-3.5 rounded-xl xq-btn-secondary text-xs font-semibold cursor-pointer"
                  >
                    查看全部关卡
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {filteredAntiTraps.map((item, idx) => {
                    const cleared = isAntiTrapCleared(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => launchMicroPractice(filteredAntiTraps.map(antiTrapToTask), idx)}
                        className="w-full rounded-xl xq-card px-3.5 py-3 flex items-center justify-between gap-3 text-left hover:border-[var(--xq-border-strong)] transition-colors cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[14px] font-semibold xq-text-primary truncate">
                              {item.title}
                            </span>
                            {cleared && (
                              <span
                                className="inline-flex items-center gap-0.5 text-[11px] font-semibold shrink-0"
                                style={{ color: 'var(--xq-accent-jade)' }}
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                已通关
                              </span>
                            )}
                          </div>
                          <div className="mt-1 text-[12px] xq-text-muted truncate">
                            {item.openingFamily} · {item.trapName}
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 xq-text-muted shrink-0" />
                      </button>
                    );
                  })}
                </div>
              ))}

            {/* Tab 3: 杀法直觉 */}
            {topicTab === 'tactics' &&
              (filteredTactics.length === 0 ? (
                <div
                  className="rounded-2xl border xq-elevated p-6 text-center space-y-2.5"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <div className="text-xs xq-text-muted">该分类下杀法已全部掌握</div>
                  <button
                    type="button"
                    onClick={() => setTopicFilter('all')}
                    className="min-h-[38px] px-3.5 rounded-xl xq-btn-secondary text-xs font-semibold cursor-pointer"
                  >
                    查看全部杀法
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {filteredTactics.map((t, idx) => {
                    const mastered = Boolean(progress.masteredTactics?.[t.id]);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => launchMicroPractice(filteredTactics.map(tacticToTask), idx)}
                        className="w-full rounded-xl xq-card px-3.5 py-3 flex items-center justify-between gap-3 text-left hover:border-[var(--xq-border-strong)] transition-colors cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[14px] font-semibold xq-text-primary truncate">
                              {t.name}
                            </span>
                            {mastered && (
                              <CheckCircle2
                                className="w-3.5 h-3.5 shrink-0"
                                style={{ color: 'var(--xq-accent-jade)' }}
                              />
                            )}
                          </div>
                          <div className="mt-1 text-[12px] xq-text-muted truncate">
                            {t.categoryLabel} · {t.expectedSteps} 步杀 · {t.mnemonic}
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 xq-text-muted shrink-0" />
                      </button>
                    );
                  })}
                </div>
              ))}

            {/* Tab 4: 残局赢棋 */}
            {topicTab === 'endgame' &&
              (filteredEndgames.length === 0 ? (
                <div
                  className="rounded-2xl border xq-elevated p-6 text-center space-y-2.5"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <div className="text-xs xq-text-muted">该分类下残局已全部通关</div>
                  <button
                    type="button"
                    onClick={() => setTopicFilter('all')}
                    className="min-h-[38px] px-3.5 rounded-xl xq-btn-secondary text-xs font-semibold cursor-pointer"
                  >
                    查看全部残局
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {filteredEndgames.map((e, idx) => {
                    const cleared = Boolean(progress.endgameClears?.[e.id]);
                    return (
                      <button
                        key={e.id}
                        type="button"
                        onClick={() => launchMicroPractice(filteredEndgames.map(endgameToTask), idx)}
                        className="w-full rounded-xl xq-card px-3.5 py-3 flex items-center justify-between gap-3 text-left hover:border-[var(--xq-border-strong)] transition-colors cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[14px] font-semibold xq-text-primary truncate">
                              {e.title}
                            </span>
                            {cleared && (
                              <CheckCircle2
                                className="w-3.5 h-3.5 shrink-0"
                                style={{ color: 'var(--xq-accent-jade)' }}
                              />
                            )}
                          </div>
                          <div className="mt-1 text-[12px] xq-text-muted truncate">
                            {e.categoryLabel} · {e.goalLabel} · {e.keyPrinciple}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {!cleared && (
                            <Flame className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
                          )}
                          <ChevronRight className="w-4 h-4 xq-text-muted" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              ))}
          </section>
        );
      })()}

      {/* 次级安静入口：定级完成后收拢的「棋力快测复测」 / 盲棋心算 / 入门走法 */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[12px] xq-text-muted">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {isCalibrated && (
            <button
              type="button"
              onClick={() => setSubView('quick-test')}
              className="min-h-[44px] inline-flex items-center gap-1.5 hover:text-[var(--xq-text-primary)] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Compass className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
              <span>棋力快测复测</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setSubView('blindfold')}
            className="min-h-[44px] inline-flex items-center gap-1.5 hover:text-[var(--xq-text-primary)] transition-colors whitespace-nowrap cursor-pointer"
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span>盲棋心算训练</span>
          </button>
          <button
            type="button"
            onClick={() => setSubView('onboarding')}
            className="min-h-[44px] inline-flex items-center gap-1.5 hover:text-[var(--xq-text-primary)] transition-colors whitespace-nowrap cursor-pointer"
          >
            <GraduationCap className="w-3.5 h-3.5" />
            <span>零基础走法入门</span>
          </button>
        </div>
      </div>
    </div>
  );
};
