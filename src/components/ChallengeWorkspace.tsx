import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Compass,
  EyeOff,
  Flame,
  GraduationCap,
  Play,
  ShieldAlert,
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
  Camp,
  DifficultyLevel,
  MistakePuzzleItem,
  ProRepertoireTree,
  RepertoireMasteryRecord,
  TrainingHabitState,
  UserPreferences,
  UserProgress,
} from '../types/xiangqi';
import { DuelSharePayload } from '../utils/shareProtocol';
import { analyzeMistakeWeaknessProfile } from '../utils/tacticalMotifs';
import { BlindfoldTrainView } from './BlindfoldTrainView';
import { MicroPracticeReceipt, MicroPracticeRunner, MicroPracticeTask } from './MicroPracticeRunner';
import { OnboardingStage } from './OnboardingStage';
import { QuickAssessmentRunner } from './QuickAssessmentRunner';
import { SegmentedTabs } from './ui/SegmentedTabs';

interface ChallengeWorkspaceProps {
  prefs: UserPreferences;
  progress: UserProgress;
  userNickname?: string;
  userSealChar?: string;
  mysteryChallenge?: DuelSharePayload | null;
  onClearMysteryChallenge?: () => void;
  quickShortcut?: { id: number; target: 'daily' | 'mistakes' | 'onboarding' | 'path' | 'repertoire' } | null;
  onConsumeQuickShortcut?: () => void;
  repertoireQuickJump?: { id: number; repertoireId: string; branchIndex: number; cursorPly: number } | null;
  onConsumeRepertoireQuickJump?: () => void;
  onUpdateRepertoireMastery?: (repertoireId: string, record: RepertoireMasteryRecord) => void;
  onSaveCustomRepertoire?: (tree: ProRepertoireTree) => void;
  onDeleteCustomRepertoire?: (id: string) => void;
  onUpdateHabitState?: (updater: (prev: TrainingHabitState) => TrainingHabitState) => void;
  onSpendPointsForHabit?: (
    action: 'buy_streak_freeze' | 'buy_heart_refill',
    cost: number,
    title: string
  ) => boolean;
  onAwardHabitMilestonePoints?: (
    action: 'micro_lesson_clear' | 'chapter_seal_unlock',
    idempotencySuffix: string,
    title: string
  ) => void;
  onSendToPlay?: (payload: {
    baseFen: string;
    movesIccs: string[];
    title?: string;
    opponentMode?: 'ai' | 'local-pvp';
    humanCamp?: Camp;
    difficulty?: DifficultyLevel;
  }) => void;
  onMarkSolved: (puzzleId: string, steps: number) => void;
  onRecordDailySolve: (dateKey: string, steps: number, parSteps: number) => number;
  onReviewMistakeOutcome: (id: string, success: boolean) => void;
  onRecordStreakResult: (score: number) => void;
  onDeleteMistake: (id: string) => void;
  onMasterTactic: (tacticId: string, attempts: number) => void;
  onClearEndgame: (endgameId: string, steps: number) => void;
  onClearBlindfold: (drillId: string, attempts: number) => void;
  onCompleteOnboarding: (lessonId: string, attempts: number) => void;
  onConsumeFeature: (params: {
    feature: 'puzzle_hint' | 'game_review' | 'ai_hint';
    isExemptFree?: boolean;
    exemptReason?: string;
    customTitle?: string;
  }) => boolean;
  onSendToAnalysis: (payload: { baseFen: string; movesIccs: string[]; title?: string }) => void;
  onGoToPlay: () => void;
  onStartGraduationMatch: () => void;
  onStartRatedExam?: () => void;
  onApplyQuickAssessment?: (outcome: QuickAssessmentOutcome, missedMistakes: MistakePuzzleItem[]) => void;
}

type TopicTab = 'mistakes' | 'antitrap' | 'tactics' | 'endgame';
type SubView = 'hub' | 'quick-test' | 'micro-practice' | 'blindfold' | 'onboarding';

export const ChallengeWorkspace: React.FC<ChallengeWorkspaceProps> = ({
  prefs,
  progress,
  quickShortcut,
  onConsumeQuickShortcut,
  onReviewMistakeOutcome,
  onDeleteMistake,
  onMasterTactic,
  onClearEndgame,
  onClearBlindfold,
  onCompleteOnboarding,
  onSendToAnalysis,
  onGoToPlay,
  onStartRatedExam,
  onApplyQuickAssessment,
}) => {
  const [topicTab, setTopicTab] = useState<TopicTab>('mistakes');
  const [subView, setSubView] = useState<SubView>('hub');
  const [activeQueue, setActiveQueue] = useState<MicroPracticeTask[]>([]);
  const [queueIndex, setQueueIndex] = useState(0);
  const [clearedAntiTrapIds, setClearedAntiTrapIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!quickShortcut) return;
    if (quickShortcut.target === 'mistakes') {
      setSubView('hub');
      setTopicTab('mistakes');
    } else if (quickShortcut.target === 'onboarding') {
      setSubView('onboarding');
    } else if (quickShortcut.target === 'repertoire') {
      setSubView('hub');
      setTopicTab('antitrap');
    } else {
      setSubView('hub');
    }
    onConsumeQuickShortcut?.();
  }, [quickShortcut, onConsumeQuickShortcut]);

  const rankProfile = progress.rankProfile;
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

  const nowTs = Date.now();
  const sortedMistakes = useMemo(() => {
    return [...progress.mistakeBook].sort((a, b) => {
      const aDue = !a.solved || (a.nextReviewAt ?? 0) <= nowTs ? 0 : 1;
      const bDue = !b.solved || (b.nextReviewAt ?? 0) <= nowTs ? 0 : 1;
      if (aDue !== bDue) return aDue - bDue;
      return b.lossCp - a.lossCp;
    });
  }, [nowTs, progress.mistakeBook]);

  const dueMistakes = useMemo(
    () => sortedMistakes.filter((m) => !m.solved || (m.nextReviewAt ?? 0) <= nowTs),
    [nowTs, sortedMistakes]
  );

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
    sparringDifficulty: 'casual',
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
    sparringDifficulty: 'casual',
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
    sparringDifficulty: 'casual',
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
      setClearedAntiTrapIds((prev) => ({ ...prev, [receipt.taskId]: true }));
    }
  };

  const handleStartExam = () => {
    if (onStartRatedExam) {
      onStartRatedExam();
    } else {
      onGoToPlay();
    }
  };

  // 子视图：3 分钟 5 题快测
  if (subView === 'quick-test') {
    return (
      <QuickAssessmentRunner
        prefs={prefs}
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

  return (
    <div className="w-full max-w-5xl mx-auto flex flex-col gap-4 pb-4">
      {/* 顶部双列响应（桌面端左评测+右诊断，移动端纵排优先） */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {/* 1. 我的棋力段位卡 */}
        <section
          className="rounded-2xl border xq-elevated p-4 sm:p-5 flex flex-col justify-between gap-4"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[11.5px] font-semibold xq-text-muted flex items-center gap-1.5">
                <Award className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
                <span>当前棋力段位</span>
              </div>
              <div className="flex items-baseline gap-2.5 mt-1">
                <h1 className="text-[24px] sm:text-[26px] font-bold font-serif-sc xq-text-primary leading-tight">
                  {rankInfo.current.name}
                </h1>
                {rankProfile.lastDelta !== null && rankProfile.lastDelta !== 0 && (
                  <span
                    className="text-[12px] font-bold font-mono-tabular"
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
            </div>
            <div className="text-right font-mono-tabular shrink-0">
              <div className="text-[11px] xq-text-muted">ELO 等级分</div>
              <div
                className="text-[24px] sm:text-[26px] font-extrabold leading-tight mt-0.5"
                style={{ color: 'var(--xq-accent-gold)' }}
              >
                {rankProfile.elo}
              </div>
            </div>
          </div>

          {/* 细微段位进度条 + 距下一级 */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[12px] xq-text-secondary font-mono-tabular">
              <span>
                {promotionTarget ? (
                  <span className="font-semibold" style={{ color: 'var(--xq-accent-gold)' }}>
                    已解锁「{promotionTarget.name}」晋级守关赛
                  </span>
                ) : rankInfo.next ? (
                  `距 ${rankInfo.next.name} 还差 ${rankInfo.pointsToNext} 分`
                ) : (
                  '已达最高棋力段位'
                )}
              </span>
              <span>考官：{examOpponent.name}</span>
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
            {/* 无边框清爽数据行 */}
            <div className="pt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] xq-text-muted font-mono-tabular">
              <span>评测 {rankProfile.rankedGames} 局</span>
              <span className="opacity-45">·</span>
              <span>胜率 {winRatePct}%</span>
              <span className="opacity-45">·</span>
              <span>连胜 {rankProfile.winStreak}</span>
              <span className="opacity-45">·</span>
              <span>峰值 {rankProfile.peakElo}</span>
            </div>
          </div>

          {/* 两大主操作按钮 */}
          <div className="grid grid-cols-[1.35fr_1fr] gap-2.5 pt-0.5">
            <button
              type="button"
              onClick={handleStartExam}
              className="min-h-[46px] px-3.5 rounded-xl xq-btn-primary text-[13.5px] font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current shrink-0" />
              <span>{promotionTarget ? '开启晋级守关赛' : '开启实战评测局'}</span>
            </button>
            <button
              type="button"
              onClick={() => setSubView('quick-test')}
              className="min-h-[46px] px-3 rounded-xl xq-btn-secondary text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Compass className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
              <span>3分钟快测</span>
            </button>
          </div>
        </section>

        {/* 2. 棋力问题诊断 & 今日 3 分钟微实战卡 */}
        <section
          className="rounded-2xl border xq-elevated p-4 sm:p-5 flex flex-col justify-between gap-4"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11.5px] font-semibold xq-text-muted flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-crimson)' }} />
                <span>棋力问题诊断 · 今日微实战</span>
              </div>
              {dueMistakes.length > 0 && (
                <span
                  className="text-[11.5px] font-semibold font-mono-tabular"
                  style={{ color: 'var(--xq-accent-crimson)' }}
                >
                  待修补 {dueMistakes.length} 处
                </span>
              )}
            </div>

            {weakness && weakness.totalMistakes > 0 ? (
              <div className="mt-2.5 space-y-2.5">
                {/* 开 / 中 / 残 失着统计（清晰文本行） */}
                <div className="grid grid-cols-3 gap-2 font-mono-tabular">
                  {(['opening', 'middlegame', 'endgame'] as const).map((phase) => {
                    const count = weakness.phaseCounts[phase];
                    const isWeakest = weakness.weakestPhase === phase && count > 0;
                    return (
                      <div
                        key={phase}
                        className="rounded-xl xq-surface px-3 py-2 border"
                        style={{
                          borderColor: isWeakest
                            ? 'var(--xq-accent-crimson)'
                            : 'var(--xq-border-subtle)',
                        }}
                      >
                        <div className="text-[11px] xq-text-muted">{phaseLabels[phase]}</div>
                        <div
                          className="text-[15px] font-bold mt-0.5"
                          style={{
                            color: isWeakest ? 'var(--xq-accent-crimson)' : 'var(--xq-text-primary)',
                          }}
                        >
                          {count} 处漏着
                        </div>
                      </div>
                    );
                  })}
                </div>
                <p className="text-[12.5px] xq-text-secondary leading-relaxed">
                  当前最大失分点集中在
                  <span className="font-semibold xq-text-primary mx-1">
                    {phaseLabels[weakness.weakestPhase]}阶段
                  </span>
                  （单处漏着平均亏{' '}
                  <span className="font-mono-tabular font-bold" style={{ color: 'var(--xq-accent-crimson)' }}>
                    {weakness.avgLossPawns} 兵
                  </span>
                  ）。破招后直接与引擎连战 3 回合，把优势走稳。
                </p>
              </div>
            ) : (
              <div className="mt-2.5 space-y-2">
                <div className="text-[15px] font-bold xq-text-primary">
                  尚未采集到对局失着样本
                </div>
                <p className="text-[12.5px] xq-text-secondary leading-relaxed">
                  完成 1 场「3 分钟快测」或「实战评测局」后，系统将自动按开局、中局、残局归类你的高频漏着，生成针对性 3 分钟微实战处方。现在可直接从高频「防飞刀」开练。
                </p>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleLaunchTodayRecommended}
            className="w-full min-h-[46px] px-4 rounded-xl xq-btn-engine-on text-[13.5px] font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Swords className="w-4 h-4 shrink-0" />
            <span>
              {dueMistakes.length > 0
                ? '进入 3 分钟微实战 · 破招并连战 3 回合'
                : '进入 3 分钟微实战 · 先练防飞刀'}
            </span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </section>
      </div>

      {/* 3. 实用专题（不背长谱）：错题档案 | 防飞刀 | 杀法直觉 | 残局赢棋 */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-[15.5px] font-bold xq-text-primary">实用专题 · 不背长谱</h2>
            <p className="text-[11.5px] xq-text-muted mt-0.5">
              点击任意局面立即进入「找关键正着 → 稳守 3 回合」实战闭环
            </p>
          </div>
          <SegmentedTabs<TopicTab>
            value={topicTab}
            onChange={setTopicTab}
            items={[
              {
                id: 'mistakes',
                label:
                  progress.mistakeBook.length > 0
                    ? `错题档案(${progress.mistakeBook.length})`
                    : '错题档案',
              },
              { id: 'antitrap', label: '防飞刀' },
              { id: 'tactics', label: '杀法直觉' },
              { id: 'endgame', label: '残局赢棋' },
            ]}
          />
        </div>

        {/* 单层列表容器（去边框细线分割） */}
        <div
          className="rounded-2xl border xq-elevated divide-y overflow-hidden"
          style={{ borderColor: 'var(--xq-border-subtle)' }}
        >
          {/* Tab 1: 错题档案 */}
          {topicTab === 'mistakes' && (
            <>
              {sortedMistakes.length === 0 ? (
                <div className="p-6 text-center space-y-3">
                  <div className="text-[14px] font-semibold xq-text-primary">暂无实战错题记录</div>
                  <p className="text-[12.5px] xq-text-muted max-w-md mx-auto">
                    进行 3 分钟快测或在「拆棋复盘」中对任意对局执行全盘复盘，亏损超过 1.5 兵的关键漏着将自动收入此处。
                  </p>
                  <div className="flex items-center justify-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setSubView('quick-test')}
                      className="min-h-[42px] px-4 rounded-xl xq-btn-primary text-xs font-bold cursor-pointer"
                    >
                      做 3 分钟快测采集
                    </button>
                    <button
                      type="button"
                      onClick={() => setTopicTab('antitrap')}
                      className="min-h-[42px] px-4 rounded-xl xq-btn-secondary text-xs font-semibold cursor-pointer"
                    >
                      先练防飞刀专题
                    </button>
                  </div>
                </div>
              ) : (
                sortedMistakes.map((m, idx) => {
                  const isDue = !m.solved || (m.nextReviewAt ?? 0) <= nowTs;
                  const box = m.reviewBox ?? (m.solved ? 1 : 0);
                  return (
                    <div
                      key={m.id}
                      className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[var(--xq-bg-hover)]/45 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => launchMicroPractice(sortedMistakes.map(mistakeToTask), idx)}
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
                              待修补
                            </span>
                          ) : (
                            <span
                              className="text-[11px] font-semibold shrink-0"
                              style={{ color: 'var(--xq-accent-jade)' }}
                            >
                              复习箱 {box}/3
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-[12px] xq-text-muted font-mono-tabular truncate">
                          实着 {m.badMoveNotation} → 正着 {m.bestMoveNotation} · 亏{' '}
                          {(m.lossCp / 100).toFixed(1)} 兵
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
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
                          className="w-9 h-9 rounded-lg xq-btn-secondary flex items-center justify-center cursor-pointer"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteMistake(m.id)}
                          title="移出错题档案"
                          className="w-9 h-9 rounded-lg xq-btn-secondary flex items-center justify-center xq-text-muted hover:text-[var(--xq-accent-crimson)] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </>
          )}

          {/* Tab 2: 防飞刀（前 8 手避坑） */}
          {topicTab === 'antitrap' &&
            ANTI_TRAP_SCENARIOS.map((item, idx) => {
              const cleared = !!clearedAntiTrapIds[item.id];
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => launchMicroPractice(ANTI_TRAP_SCENARIOS.map(antiTrapToTask), idx)}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--xq-bg-hover)]/45 transition-colors cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[14px] font-semibold xq-text-primary truncate">
                        {item.title}
                      </span>
                      {cleared && (
                        <CheckCircle2
                          className="w-4 h-4 shrink-0"
                          style={{ color: 'var(--xq-accent-jade)' }}
                        />
                      )}
                    </div>
                    <div className="mt-1 text-[12px] xq-text-muted truncate">
                      {item.openingFamily} · {item.trapName}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 text-[12px] font-semibold xq-text-secondary">
                    <span className="hidden sm:inline">微实战</span>
                    <ChevronRight className="w-4 h-4 xq-text-muted" />
                  </div>
                </button>
              );
            })}

          {/* Tab 3: 杀法直觉 */}
          {topicTab === 'tactics' &&
            TACTIC_ENCYCLOPEDIA.map((t, idx) => {
              const mastered = !!progress.masteredTactics?.[t.id];
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => launchMicroPractice(TACTIC_ENCYCLOPEDIA.map(tacticToTask), idx)}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--xq-bg-hover)]/45 transition-colors cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[14px] font-semibold xq-text-primary truncate">
                        {t.name}
                      </span>
                      {mastered && (
                        <CheckCircle2
                          className="w-4 h-4 shrink-0"
                          style={{ color: 'var(--xq-accent-jade)' }}
                        />
                      )}
                    </div>
                    <div className="mt-1 text-[12px] xq-text-muted truncate">
                      {t.categoryLabel} · {t.mnemonic}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 text-[12px] font-mono-tabular xq-text-secondary">
                    <span>{t.expectedSteps} 步杀</span>
                    <ChevronRight className="w-4 h-4 xq-text-muted" />
                  </div>
                </button>
              );
            })}

          {/* Tab 4: 残局赢棋 */}
          {topicTab === 'endgame' &&
            ENDGAME_THEORY_LIST.map((e, idx) => {
              const cleared = !!progress.endgameClears?.[e.id];
              return (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => launchMicroPractice(ENDGAME_THEORY_LIST.map(endgameToTask), idx)}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--xq-bg-hover)]/45 transition-colors cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[14px] font-semibold xq-text-primary truncate">
                        {e.title}
                      </span>
                      {cleared && (
                        <CheckCircle2
                          className="w-4 h-4 shrink-0"
                          style={{ color: 'var(--xq-accent-jade)' }}
                        />
                      )}
                    </div>
                    <div className="mt-1 text-[12px] xq-text-muted truncate">
                      {e.categoryLabel} · {e.goalLabel} · {e.keyPrinciple}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 text-[12px] font-semibold xq-text-secondary">
                    <Flame className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />
                    <ChevronRight className="w-4 h-4 xq-text-muted" />
                  </div>
                </button>
              );
            })}
        </div>
      </section>

      {/* 次级安静入口：盲棋心算 / 入门基础走法（不抢占首屏视觉权重） */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[12px] xq-text-muted">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setSubView('blindfold')}
            className="min-h-[38px] inline-flex items-center gap-1.5 hover:text-[var(--xq-text-primary)] transition-colors cursor-pointer"
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span>盲棋心算训练</span>
          </button>
          <button
            type="button"
            onClick={() => setSubView('onboarding')}
            className="min-h-[38px] inline-flex items-center gap-1.5 hover:text-[var(--xq-text-primary)] transition-colors cursor-pointer"
          >
            <GraduationCap className="w-3.5 h-3.5" />
            <span>零基础走法入门</span>
          </button>
        </div>
        <span className="font-mono-tabular">所有训练均在本地引擎即时算路，无体力限制</span>
      </div>
    </div>
  );
};
