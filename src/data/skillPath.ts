import { BLINDFOLD_DRILLS } from './blindfoldDrills';
import { getLocalDateKey } from './dailyPuzzles';
import { ENDGAME_THEORY_LIST } from './endgameTheory';
import { OnboardingLesson, ONBOARDING_LESSONS } from './onboardingLessons';
import { PUZZLE_CHALLENGES } from './puzzles';
import { TACTIC_ENCYCLOPEDIA } from './tacticEncyclopedia';
import {
  BlindfoldDrillItem,
  DifficultyLevel,
  EndgameTheoryItem,
  MistakePuzzleItem,
  NodeMasteryProgress,
  PuzzleChallenge,
  TacticEncyclopediaItem,
  TrainingHabitState,
  UserProgress,
  WeeklyLeagueTierId,
} from '../types/xiangqi';

export const HEART_REGEN_INTERVAL_MS = 30 * 60 * 1000; // 每 30 分钟自然恢复 1 颗红心
export const MAX_HEARTS_DEFAULT = 5;
export const MAX_STREAK_FREEZES = 2;
export const STREAK_FREEZE_COST_POINTS = 40;
export const HEART_FULL_REFILL_COST_POINTS = 25;

export type MicroQuestionKind =
  | 'onboarding'
  | 'tactic'
  | 'endgame'
  | 'puzzle'
  | 'blindfold'
  | 'mistake';

export interface MicroDrillQuestion {
  uid: string;
  sourceId: string;
  kind: MicroQuestionKind;
  title: string;
  kicker: string;
  prompt: string;
  hintText: string;
  successExplanation: string;
  onboardingItem?: OnboardingLesson;
  tacticItem?: TacticEncyclopediaItem;
  endgameItem?: EndgameTheoryItem;
  puzzleItem?: PuzzleChallenge;
  blindfoldItem?: BlindfoldDrillItem;
  mistakeItem?: MistakePuzzleItem;
}

export interface SkillPathNode {
  id: string;
  chapterId: string;
  indexInChapter: number;
  title: string;
  subtitle: string;
  badgeGlyph: string;
  xpReward: number;
  estimatedMinutes: number;
  isBossNode?: boolean;
  offsetStep: -1 | 0 | 1; // 用于宣纸卷轴 S 型蜿蜒节点排布
  questions: MicroDrillQuestion[];
}

export interface ChapterSealMeta {
  id: string;
  sealText: string; // 2字篆印，如「初阵」
  name: string;
  description: string;
}

export interface SkillPathChapter {
  id: string;
  volumeLabel: string;
  title: string;
  subtitle: string;
  seal: ChapterSealMeta;
  nodes: SkillPathNode[];
}

export interface WeeklyLeagueTierMeta {
  id: WeeklyLeagueTierId;
  name: string;
  shortName: string;
  promoteTopN: number;
  demoteBottomN: number;
  minBaseXp: number;
  aiSparDifficulty: DifficultyLevel;
}

export const WEEKLY_LEAGUE_TIERS: WeeklyLeagueTierMeta[] = [
  {
    id: 'bronze',
    name: '青铜棋案',
    shortName: '青铜案',
    promoteTopN: 5,
    demoteBottomN: 0,
    minBaseXp: 25,
    aiSparDifficulty: 'beginner',
  },
  {
    id: 'silver',
    name: '白银书斋',
    shortName: '白银案',
    promoteTopN: 5,
    demoteBottomN: 3,
    minBaseXp: 55,
    aiSparDifficulty: 'intermediate',
  },
  {
    id: 'gold',
    name: '鎏金讲堂',
    shortName: '黄金案',
    promoteTopN: 5,
    demoteBottomN: 3,
    minBaseXp: 95,
    aiSparDifficulty: 'advanced',
  },
  {
    id: 'zitan',
    name: '紫檀雅院',
    shortName: '紫檀案',
    promoteTopN: 4,
    demoteBottomN: 3,
    minBaseXp: 145,
    aiSparDifficulty: 'master',
  },
  {
    id: 'grandmaster',
    name: '国手殿堂',
    shortName: '宗师阁',
    promoteTopN: 3,
    demoteBottomN: 3,
    minBaseXp: 210,
    aiSparDifficulty: 'grandmaster',
  },
];

export interface LeagueStandingEntry {
  id: string;
  rank: number;
  nickname: string;
  sealChar: string;
  weeklyXp: number;
  elo: number;
  isCurrentUser: boolean;
  zone: 'promote' | 'safe' | 'demote';
  styleTag: string;
  challenged: boolean;
}

function wrapOnboarding(item: OnboardingLesson): MicroDrillQuestion {
  return {
    uid: `onb:${item.id}`,
    sourceId: item.id,
    kind: 'onboarding',
    title: item.title.replace(/^第.+?课\s*·\s*/, ''),
    kicker: `破冰微课 · ${item.pieceBadge}字诀`,
    prompt: item.goalText,
    hintText: item.tipText,
    successExplanation: `${item.mantra} —— ${item.successNote}`,
    onboardingItem: item,
  };
}

function wrapTactic(item: TacticEncyclopediaItem): MicroDrillQuestion {
  return {
    uid: `tac:${item.id}`,
    sourceId: item.id,
    kind: 'tactic',
    title: item.name,
    kicker: `${item.categoryLabel} · ${item.expectedSteps}步成杀`,
    prompt: `请执红走出「${item.name}」正着杀法（${item.keyRoles}）`,
    hintText: item.drillHint,
    successExplanation: `口诀：「${item.mnemonic}」 ${item.demoNotes[item.demoNotes.length - 1] || ''}`,
    tacticItem: item,
  };
}

function wrapEndgame(item: EndgameTheoryItem): MicroDrillQuestion {
  return {
    uid: `end:${item.id}`,
    sourceId: item.id,
    kind: 'endgame',
    title: item.title,
    kicker: `${item.categoryLabel} · ${item.goalLabel} · 限${item.maxSteps}步`,
    prompt:
      item.goal === 'win'
        ? `请执红在 ${item.maxSteps} 回合内运用官子定式攻破黑方防线`
        : `请执红稳固城池，守满回合达成和棋定式`,
    hintText: item.keyPrinciple,
    successExplanation: `定式要诀：${item.keyPrinciple}`,
    endgameItem: item,
  };
}

function wrapPuzzle(item: PuzzleChallenge): MicroDrillQuestion {
  return {
    uid: `puz:${item.id}`,
    sourceId: item.id,
    kind: 'puzzle',
    title: item.title,
    kicker: `${item.source} · ${item.difficulty} · ${item.expectedSteps}步杀`,
    prompt: `红先连照破局，寻找 ${item.expectedSteps} 步制胜杀着`,
    hintText: item.hintIdea,
    successExplanation: `《${item.source.replace(/[《》]/g, '')}》精髓：${item.hintIdea}`,
    puzzleItem: item,
  };
}

function wrapBlindfold(item: BlindfoldDrillItem): MicroDrillQuestion {
  return {
    uid: `bld:${item.id}`,
    sourceId: item.id,
    kind: 'blindfold',
    title: item.title,
    kicker: `盲棋心算 · ${item.difficulty}`,
    prompt: item.promptText,
    hintText: item.description,
    successExplanation:
      item.mode === 'read-target'
        ? `精准锁定「${item.targetPieceLabel || '目标棋子'}」坐标，脑内棋盘定位无误！`
        : `无字天书盲算成杀，空间记忆力出色！`,
    blindfoldItem: item,
  };
}

export function wrapMistakeForRefill(item: MistakePuzzleItem): MicroDrillQuestion {
  return {
    uid: `mst:${item.id}`,
    sourceId: item.id,
    kind: 'mistake',
    title: item.title,
    kicker: `实战恶手订正 · 曾损 ${(item.lossCp / 100).toFixed(1)} 兵`,
    prompt: `你在实战第 ${item.ply} 手曾误走「${item.badMoveNotation}」，请找出挽回局势的最佳正着`,
    hintText: item.coachComment || `正着提示：考虑走出「${item.bestMoveNotation}」争先解危`,
    successExplanation:
      item.coachComment || `成功订正实战漏着！改走「${item.bestMoveNotation}」即可稳住盘面主动权。`,
    mistakeItem: item,
  };
}

function buildSkillChapters(): SkillPathChapter[] {
  const star1Puzzles = PUZZLE_CHALLENGES.filter((p) => p.stars === 1);
  const star2Puzzles = PUZZLE_CHALLENGES.filter((p) => p.stars === 2);
  const star3Puzzles = PUZZLE_CHALLENGES.filter((p) => p.stars >= 3);

  return [
    {
      id: 'vol-1-onboarding',
      volumeLabel: '第一卷',
      title: '破冰识阵 · 七子兵法',
      subtitle: '掌握车炮马相仕帅兵走子、蹩腿塞眼与护子直觉',
      seal: {
        id: 'seal-vol-1',
        sealText: '初阵',
        name: '初识兵阵印',
        description: '通晓象棋七兵种行棋法度与应将铁律',
      },
      nodes: [
        {
          id: 'c1-n1',
          chapterId: 'vol-1-onboarding',
          indexInChapter: 0,
          title: '车炮马 · 三大主力冲锋',
          subtitle: '直线冲杀 · 隔山打牛 · 日字绕腿',
          badgeGlyph: '俥',
          xpReward: 15,
          estimatedMinutes: 2,
          offsetStep: 0,
          questions: ONBOARDING_LESSONS.slice(0, 4).map(wrapOnboarding),
        },
        {
          id: 'c1-n2',
          chapterId: 'vol-1-onboarding',
          indexInChapter: 1,
          title: '相仕帅兵 · 九宫城防与过河卒',
          subtitle: '飞田护院 · 斜行贴卫 · 过河横行',
          badgeGlyph: '帥',
          xpReward: 15,
          estimatedMinutes: 3,
          offsetStep: -1,
          questions: ONBOARDING_LESSONS.slice(4, 8).map(wrapOnboarding),
        },
        {
          id: 'c1-n3',
          chapterId: 'vol-1-onboarding',
          indexInChapter: 2,
          title: '卷末试炼 · 应将避险与一击必杀',
          subtitle: '化解将军 · 逃离险地 · 首尝绝杀',
          badgeGlyph: '印',
          xpReward: 25,
          estimatedMinutes: 3,
          isBossNode: true,
          offsetStep: 1,
          questions: ONBOARDING_LESSONS.slice(8, 13).map(wrapOnboarding),
        },
      ],
    },
    {
      id: 'vol-2-tactics',
      volumeLabel: '第二卷',
      title: '基本杀法 · 十二定式',
      subtitle: '建立一眼识杀条件反射，吃透实战最高频破城组合',
      seal: {
        id: 'seal-vol-2',
        sealText: '斩将',
        name: '雷霆斩将印',
        description: '熟稔十二路车马炮联合绝杀定式',
      },
      nodes: [
        {
          id: 'c2-n1',
          chapterId: 'vol-2-tactics',
          indexInChapter: 0,
          title: '借帅助威 · 白脸将与铁门栓',
          subtitle: '中路锁喉 · 双车交替错位斩',
          badgeGlyph: '栓',
          xpReward: 15,
          estimatedMinutes: 3,
          offsetStep: 0,
          questions: TACTIC_ENCYCLOPEDIA.slice(0, 3).map(wrapTactic),
        },
        {
          id: 'c2-n2',
          chapterId: 'vol-2-tactics',
          indexInChapter: 1,
          title: '跃马扬鞭 · 马后炮与卧槽挂角',
          subtitle: '控宫封退 · 借马作架轰中宫',
          badgeGlyph: '傌',
          xpReward: 15,
          estimatedMinutes: 3,
          offsetStep: 1,
          questions: TACTIC_ENCYCLOPEDIA.slice(3, 6).map(wrapTactic),
        },
        {
          id: 'c2-n3',
          chapterId: 'vol-2-tactics',
          indexInChapter: 2,
          title: '火炮轰城 · 重炮闷宫与天地炮',
          subtitle: '双炮叠架 · 塞死双士一击绝杀',
          badgeGlyph: '炮',
          xpReward: 20,
          estimatedMinutes: 3,
          offsetStep: 0,
          questions: TACTIC_ENCYCLOPEDIA.slice(6, 9).map(wrapTactic),
        },
        {
          id: 'c2-n4',
          chapterId: 'vol-2-tactics',
          indexInChapter: 3,
          title: '卷末试炼 · 立体合围连环杀',
          subtitle: '夹车炮 · 钓鱼马 · 侧面虎总验',
          badgeGlyph: '印',
          xpReward: 25,
          estimatedMinutes: 3,
          isBossNode: true,
          offsetStep: -1,
          questions: TACTIC_ENCYCLOPEDIA.slice(9, 12).map(wrapTactic),
        },
      ],
    },
    {
      id: 'vol-3-endgame',
      volumeLabel: '第三卷',
      title: '实用残局 · 官子功底',
      subtitle: '把微小多兵优势稳稳转化为胜势，劣势巧筑铜墙守和',
      seal: {
        id: 'seal-vol-3',
        sealText: '官子',
        name: '乾坤官子印',
        description: '深谙兵马车炮实用残局必胜与巧和之理',
      },
      nodes: [
        {
          id: 'c3-n1',
          chapterId: 'vol-3-endgame',
          indexInChapter: 0,
          title: '小兵立功 · 高兵与双兵破士',
          subtitle: '占宫顶线 · 借帅抢肋 · 兑士擒王',
          badgeGlyph: '兵',
          xpReward: 20,
          estimatedMinutes: 3,
          offsetStep: 0,
          questions: ENDGAME_THEORY_LIST.slice(0, 3).map(wrapEndgame),
        },
        {
          id: 'c3-n2',
          chapterId: 'vol-3-endgame',
          indexInChapter: 1,
          title: '车马巧胜 · 破单象与三子归边',
          subtitle: '塞象眼捉双 · 马低兵困宫',
          badgeGlyph: '車',
          xpReward: 20,
          estimatedMinutes: 3,
          offsetStep: 1,
          questions: ENDGAME_THEORY_LIST.slice(3, 6).map(wrapEndgame),
        },
        {
          id: 'c3-n3',
          chapterId: 'vol-3-endgame',
          indexInChapter: 2,
          title: '卷末试炼 · 炮兵攻坚与守和铁阵',
          subtitle: '炮仕辅助破防 · 关键官子综合考',
          badgeGlyph: '印',
          xpReward: 25,
          estimatedMinutes: 4,
          isBossNode: true,
          offsetStep: 0,
          questions: [
            ...ENDGAME_THEORY_LIST.slice(6, 8).map(wrapEndgame),
            ...(star1Puzzles[0] ? [wrapPuzzle(star1Puzzles[0])] : []),
          ],
        },
      ],
    },
    {
      id: 'vol-4-ancient',
      volumeLabel: '第四卷',
      title: '古谱绝杀 · 适情雅趣',
      subtitle: '精选明清古谱弃子争先妙局，锤炼三至五步深度算杀',
      seal: {
        id: 'seal-vol-4',
        sealText: '雅趣',
        name: '适情雅趣印',
        description: '洞悉古谱弃车引离、腾挪闪击之妙谛',
      },
      nodes: [
        {
          id: 'c4-n1',
          chapterId: 'vol-4-ancient',
          indexInChapter: 0,
          title: '一星初试 · 快刀连照破城',
          subtitle: '直取九宫咽喉 · 两至三步紧凑杀着',
          badgeGlyph: '壹',
          xpReward: 20,
          estimatedMinutes: 3,
          offsetStep: -1,
          questions: star1Puzzles.slice(0, 4).map(wrapPuzzle),
        },
        {
          id: 'c4-n2',
          chapterId: 'vol-4-ancient',
          indexInChapter: 1,
          title: '一星进阶 · 破卫锁肋巧手',
          subtitle: '拆散士象联防 · 借炮使马制敌',
          badgeGlyph: '贰',
          xpReward: 20,
          estimatedMinutes: 3,
          offsetStep: 0,
          questions: star1Puzzles.slice(4, 8).map(wrapPuzzle),
        },
        {
          id: 'c4-n3',
          chapterId: 'vol-4-ancient',
          indexInChapter: 2,
          title: '二星巧手 · 弃车引离入扣',
          subtitle: '舍重子诱敌离位 · 后手绝杀无解',
          badgeGlyph: '叁',
          xpReward: 25,
          estimatedMinutes: 4,
          offsetStep: 1,
          questions: star2Puzzles.slice(0, 4).map(wrapPuzzle),
        },
        {
          id: 'c4-n4',
          chapterId: 'vol-4-ancient',
          indexInChapter: 3,
          title: '二星攻坚 · 腾挪闪击妙算',
          subtitle: '闪将抽杀 · 连环催杀步步紧逼',
          badgeGlyph: '肆',
          xpReward: 25,
          estimatedMinutes: 4,
          offsetStep: 0,
          questions: star2Puzzles.slice(4, 8).map(wrapPuzzle),
        },
        {
          id: 'c4-n5',
          chapterId: 'vol-4-ancient',
          indexInChapter: 4,
          title: '卷末试炼 · 三星名局绝杀阵',
          subtitle: '《适情雅趣》《百局谱》巅峰弃子杀局',
          badgeGlyph: '印',
          xpReward: 35,
          estimatedMinutes: 5,
          isBossNode: true,
          offsetStep: -1,
          questions: star3Puzzles.slice(0, 4).map(wrapPuzzle),
        },
      ],
    },
    {
      id: 'vol-5-blindfold',
      volumeLabel: '第五卷',
      title: '盲棋心算 · 无字天书',
      subtitle: '闭目推演多手变化，锻造高段位棋手必备的脑内棋盘',
      seal: {
        id: 'seal-vol-5',
        sealText: '心眼',
        name: '玲珑心眼印',
        description: '不假木石亦能于方寸心间推演十步生克',
      },
      nodes: [
        {
          id: 'c5-n1',
          chapterId: 'vol-5-blindfold',
          indexInChapter: 0,
          title: '开局目测 · 四至八手追落点',
          subtitle: '顺炮屏风马脑内走子 · 精准点选停靠格',
          badgeGlyph: '目',
          xpReward: 20,
          estimatedMinutes: 3,
          offsetStep: 0,
          questions: BLINDFOLD_DRILLS.slice(0, 3).map(wrapBlindfold),
        },
        {
          id: 'c5-n2',
          chapterId: 'vol-5-blindfold',
          indexInChapter: 1,
          title: '残局暗算 · 隐子杀招定位',
          subtitle: '多回合连续坐标映射 · 无视觉拐杖推演',
          badgeGlyph: '算',
          xpReward: 25,
          estimatedMinutes: 4,
          offsetStep: 1,
          questions: BLINDFOLD_DRILLS.slice(3, 6).map(wrapBlindfold),
        },
        {
          id: 'c5-n3',
          chapterId: 'vol-5-blindfold',
          indexInChapter: 2,
          title: '终极试炼 · 全盲无字破敌',
          subtitle: '全盘隐子连续叫杀 · 登顶心算殿堂',
          badgeGlyph: '印',
          xpReward: 35,
          estimatedMinutes: 4,
          isBossNode: true,
          offsetStep: 0,
          questions: BLINDFOLD_DRILLS.slice(5, 8).map(wrapBlindfold),
        },
      ],
    },
  ];
}

export const SKILL_PATH_CHAPTERS: SkillPathChapter[] = buildSkillChapters();

export const ALL_SKILL_PATH_NODES: SkillPathNode[] = SKILL_PATH_CHAPTERS.flatMap((c) => c.nodes);

export function getIsoWeekKey(date = new Date()): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function parseDateKeyToUtcDays(dateKey: string): number | null {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return Math.floor(Date.UTC(parts[0], parts[1] - 1, parts[2]) / 86400000);
}

function inferInitialLeagueTier(elo: number): WeeklyLeagueTierId {
  if (elo >= 1650) return 'grandmaster';
  if (elo >= 1450) return 'zitan';
  if (elo >= 1280) return 'gold';
  if (elo >= 1150) return 'silver';
  return 'bronze';
}

function isQuestionHistoricallySolved(q: MicroDrillQuestion, progress?: Partial<UserProgress>): boolean {
  if (!progress) return false;
  if (q.kind === 'onboarding') return Boolean(progress.onboardingCompleted?.[q.sourceId]);
  if (q.kind === 'tactic') return Boolean(progress.masteredTactics?.[q.sourceId]);
  if (q.kind === 'endgame') return Boolean(progress.endgameClears?.[q.sourceId]);
  if (q.kind === 'puzzle') return Boolean(progress.solvedPuzzles?.[q.sourceId]);
  if (q.kind === 'blindfold') return Boolean(progress.blindfoldCleared?.[q.sourceId]);
  return false;
}

export function createDefaultHabitState(elo = 1200, nowMs = Date.now()): TrainingHabitState {
  return {
    dailyGoalXp: 30,
    dailyXpMap: {},
    streakDays: 0,
    bestStreakDays: 0,
    lastActiveDate: null,
    streakFreezeCount: 1, // 初始赠予 1 枚断签护身符，降低首周断签流失
    lastFreezeSavedDate: null,
    hearts: MAX_HEARTS_DEFAULT,
    maxHearts: MAX_HEARTS_DEFAULT,
    lastHeartUpdatedAt: nowMs,
    clearedNodes: {},
    collectedSeals: [],
    leagueWeekKey: getIsoWeekKey(new Date(nowMs)),
    leagueTier: inferInitialLeagueTier(elo),
    weeklyXp: 0,
    challengedPeerIds: [],
  };
}

/**
 * 归一化修业习惯状态：
 * 1. 自动迁移老用户已完成的微课/杀法/残局/古谱至闯关路径节点进度；
 * 2. 自动结算每 30 分钟 +1 红心的离线自然恢复；
 * 3. 跨日校验连胜薪火：若昨日漏签且持有护身符，自动消耗 1 枚护身符保住连胜天数；
 * 4. 自然周切换时自动重置本周修业值并根据上周表现升降棋院等级。
 */
export function normalizeHabitState(
  raw: Partial<TrainingHabitState> | undefined | null,
  progressContext?: Partial<UserProgress>,
  todayKey = getLocalDateKey(),
  nowMs = Date.now()
): TrainingHabitState {
  const elo = progressContext?.rankProfile?.elo ?? 1200;
  const base = createDefaultHabitState(elo, nowMs);
  const mergedCleared: Record<string, NodeMasteryProgress> = {
    ...(raw?.clearedNodes || {}),
  };

  // 自动回填历史已通关子项对应的章节微单元节点
  for (const chapter of SKILL_PATH_CHAPTERS) {
    for (const node of chapter.nodes) {
      if (mergedCleared[node.id]) continue;
      if (
        node.questions.length > 0 &&
        node.questions.every((q) => isQuestionHistoricallySolved(q, progressContext))
      ) {
        mergedCleared[node.id] = {
          stars: 3,
          bestAccuracy: 100,
          clearedCount: 1,
          clearedAt: nowMs,
        };
      }
    }
  }

  // 自动校验整卷通关印章
  const sealSet = new Set<string>(Array.isArray(raw?.collectedSeals) ? raw!.collectedSeals! : []);
  for (const chapter of SKILL_PATH_CHAPTERS) {
    if (chapter.nodes.every((n) => Boolean(mergedCleared[n.id]))) {
      sealSet.add(chapter.seal.id);
    }
  }

  // 红心离线自然恢复计算
  const maxHearts = MAX_HEARTS_DEFAULT;
  let hearts =
    typeof raw?.hearts === 'number' && Number.isFinite(raw.hearts)
      ? Math.max(0, Math.min(maxHearts, Math.round(raw.hearts)))
      : maxHearts;
  let lastHeartUpdatedAt =
    typeof raw?.lastHeartUpdatedAt === 'number' && Number.isFinite(raw.lastHeartUpdatedAt)
      ? raw.lastHeartUpdatedAt
      : nowMs;

  if (hearts < maxHearts && nowMs > lastHeartUpdatedAt) {
    const elapsed = nowMs - lastHeartUpdatedAt;
    const recovered = Math.floor(elapsed / HEART_REGEN_INTERVAL_MS);
    if (recovered > 0) {
      hearts = Math.min(maxHearts, hearts + recovered);
      lastHeartUpdatedAt =
        hearts >= maxHearts ? nowMs : lastHeartUpdatedAt + recovered * HEART_REGEN_INTERVAL_MS;
    }
  } else if (hearts >= maxHearts) {
    lastHeartUpdatedAt = nowMs;
  }

  // 连胜薪火与护身符跨日结算
  let streakDays = Math.max(
    typeof raw?.streakDays === 'number' ? raw.streakDays : 0,
    progressContext?.dailyChallenge?.currentStreak || 0
  );
  let bestStreakDays = Math.max(
    typeof raw?.bestStreakDays === 'number' ? raw.bestStreakDays : 0,
    streakDays,
    progressContext?.dailyChallenge?.bestStreak || 0
  );
  const lastActiveDate = typeof raw?.lastActiveDate === 'string' ? raw.lastActiveDate : null;
  let streakFreezeCount =
    typeof raw?.streakFreezeCount === 'number'
      ? Math.max(0, Math.min(MAX_STREAK_FREEZES, Math.round(raw.streakFreezeCount)))
      : base.streakFreezeCount;
  let lastFreezeSavedDate =
    typeof raw?.lastFreezeSavedDate === 'string' ? raw.lastFreezeSavedDate : null;

  if (lastActiveDate && lastActiveDate !== todayKey && streakDays > 0) {
    const lastDays = parseDateKeyToUtcDays(lastActiveDate);
    const curDays = parseDateKeyToUtcDays(todayKey);
    if (lastDays !== null && curDays !== null) {
      const gap = curDays - lastDays;
      if (gap === 2 && streakFreezeCount > 0 && lastFreezeSavedDate !== todayKey) {
        // 恰好漏签 1 天，护身符自动生效护火
        streakFreezeCount -= 1;
        lastFreezeSavedDate = todayKey;
      } else if (gap > 2 || (gap === 2 && lastFreezeSavedDate !== todayKey)) {
        streakDays = 0;
      }
    }
  }

  // 周晋级榜自然周结算
  const currentWeekKey = getIsoWeekKey(new Date(nowMs));
  const tierOrder: WeeklyLeagueTierId[] = ['bronze', 'silver', 'gold', 'zitan', 'grandmaster'];
  let leagueTier: WeeklyLeagueTierId =
    raw?.leagueTier && tierOrder.includes(raw.leagueTier)
      ? raw.leagueTier
      : inferInitialLeagueTier(elo);
  let weeklyXp = typeof raw?.weeklyXp === 'number' ? Math.max(0, Math.round(raw.weeklyXp)) : 0;
  let challengedPeerIds = Array.isArray(raw?.challengedPeerIds) ? raw!.challengedPeerIds! : [];

  if (raw?.leagueWeekKey && raw.leagueWeekKey !== currentWeekKey) {
    const tierIdx = tierOrder.indexOf(leagueTier);
    const tierMeta = WEEKLY_LEAGUE_TIERS[tierIdx];
    if (weeklyXp >= tierMeta.minBaseXp * 1.6 && tierIdx < tierOrder.length - 1) {
      leagueTier = tierOrder[tierIdx + 1];
    } else if (weeklyXp < tierMeta.minBaseXp * 0.35 && tierIdx > 0) {
      leagueTier = tierOrder[tierIdx - 1];
    }
    weeklyXp = 0;
    challengedPeerIds = [];
  }

  // 仅保留近 21 天的每日 XP 记录避免膨胀
  const rawDailyMap = raw?.dailyXpMap && typeof raw.dailyXpMap === 'object' ? raw.dailyXpMap : {};
  const trimmedKeys = Object.keys(rawDailyMap).sort().slice(-21);
  const dailyXpMap: Record<string, number> = {};
  for (const k of trimmedKeys) {
    const v = Number(rawDailyMap[k]);
    if (Number.isFinite(v) && v > 0) dailyXpMap[k] = Math.round(v);
  }

  const goalRaw = raw?.dailyGoalXp;
  const dailyGoalXp: 15 | 30 | 50 = goalRaw === 15 || goalRaw === 30 || goalRaw === 50 ? goalRaw : 30;

  return {
    dailyGoalXp,
    dailyXpMap,
    streakDays,
    bestStreakDays,
    lastActiveDate,
    streakFreezeCount,
    lastFreezeSavedDate,
    hearts,
    maxHearts,
    lastHeartUpdatedAt,
    clearedNodes: mergedCleared,
    collectedSeals: Array.from(sealSet),
    leagueWeekKey: currentWeekKey,
    leagueTier,
    weeklyXp,
    challengedPeerIds,
  };
}

export function grantHabitXp(
  habit: TrainingHabitState,
  xpAmount: number,
  todayKey = getLocalDateKey()
): {
  nextHabit: TrainingHabitState;
  streakIncremented: boolean;
  dailyGoalJustReached: boolean;
} {
  const prevTodayXp = habit.dailyXpMap[todayKey] || 0;
  const nextTodayXp = prevTodayXp + Math.max(0, Math.round(xpAmount));
  const dailyGoalJustReached = prevTodayXp < habit.dailyGoalXp && nextTodayXp >= habit.dailyGoalXp;

  let streakDays = habit.streakDays;
  let streakIncremented = false;
  if (habit.lastActiveDate !== todayKey && xpAmount > 0) {
    streakDays = habit.streakDays + 1;
    streakIncremented = true;
  }
  const bestStreakDays = Math.max(habit.bestStreakDays, streakDays);

  return {
    nextHabit: {
      ...habit,
      dailyXpMap: {
        ...habit.dailyXpMap,
        [todayKey]: nextTodayXp,
      },
      streakDays,
      bestStreakDays,
      lastActiveDate: xpAmount > 0 ? todayKey : habit.lastActiveDate,
      weeklyXp: habit.weeklyXp + Math.max(0, Math.round(xpAmount)),
    },
    streakIncremented,
    dailyGoalJustReached,
  };
}

export function getNextActiveNode(habit: TrainingHabitState): {
  chapter: SkillPathChapter;
  node: SkillPathNode;
} {
  for (const chapter of SKILL_PATH_CHAPTERS) {
    for (const node of chapter.nodes) {
      if (!habit.clearedNodes[node.id]) {
        return { chapter, node };
      }
    }
  }
  const lastChapter = SKILL_PATH_CHAPTERS[SKILL_PATH_CHAPTERS.length - 1];
  return {
    chapter: lastChapter,
    node: lastChapter.nodes[lastChapter.nodes.length - 1],
  };
}

export function getMsUntilNextHeart(habit: TrainingHabitState, nowMs = Date.now()): number {
  if (habit.hearts >= habit.maxHearts) return 0;
  const elapsed = Math.max(0, nowMs - habit.lastHeartUpdatedAt);
  const rem = HEART_REGEN_INTERVAL_MS - (elapsed % HEART_REGEN_INTERVAL_MS);
  return Math.max(1000, rem);
}

/**
 * 构建错题回血专练题目池：
 * 优先抽取个人「实战错题本」中的待巩固恶手；若错题本已清空或不足，自动补充高频基本杀法巩固题。
 */
export function buildHeartRefillQuestions(
  progress: UserProgress,
  count = 3
): { questions: MicroDrillQuestion[]; fromMistakeBookCount: number } {
  const now = Date.now();
  const sortedMistakes = [...progress.mistakeBook].sort((a, b) => {
    const aDue = !a.solved || (a.nextReviewAt ?? 0) <= now ? 0 : 1;
    const bDue = !b.solved || (b.nextReviewAt ?? 0) <= now ? 0 : 1;
    if (aDue !== bDue) return aDue - bDue;
    return (a.reviewBox ?? 0) - (b.reviewBox ?? 0);
  });

  const pickedMistakes = sortedMistakes.slice(0, count).map(wrapMistakeForRefill);
  const out = [...pickedMistakes];

  if (out.length < count) {
    const fallbackPool = [
      ...TACTIC_ENCYCLOPEDIA.slice(0, 6).map(wrapTactic),
      ...ONBOARDING_LESSONS.slice(8, 12).map(wrapOnboarding),
    ];
    for (const item of fallbackPool) {
      if (out.length >= count) break;
      out.push(item);
    }
  }

  return {
    questions: out,
    fromMistakeBookCount: pickedMistakes.length,
  };
}

const ACADEMY_PEERS_SEED: {
  id: string;
  nickname: string;
  sealChar: string;
  styleTag: string;
  xpFactor: number;
  eloOffset: number;
}[] = [
  { id: 'peer-01', nickname: '松风观弈', sealChar: '松', styleTag: '中炮急攻', xpFactor: 1.82, eloOffset: 45 },
  { id: 'peer-02', nickname: '云林居士', sealChar: '云', styleTag: '屏风马柔守', xpFactor: 1.64, eloOffset: 30 },
  { id: 'peer-03', nickname: '听雨轩主', sealChar: '雨', styleTag: '残局绵密', xpFactor: 1.48, eloOffset: 20 },
  { id: 'peer-04', nickname: '南山橘隐', sealChar: '橘', styleTag: '弃子争先', xpFactor: 1.31, eloOffset: 15 },
  { id: 'peer-05', nickname: '砚池墨客', sealChar: '墨', styleTag: '仙人指路', xpFactor: 1.18, eloOffset: 8 },
  { id: 'peer-06', nickname: '竹溪棋叟', sealChar: '竹', styleTag: '顺炮对攻', xpFactor: 1.05, eloOffset: 0 },
  { id: 'peer-07', nickname: '兰亭问道', sealChar: '兰', styleTag: '飞相稳健', xpFactor: 0.94, eloOffset: -10 },
  { id: 'peer-08', nickname: '石梁秋水', sealChar: '秋', styleTag: '单提马巧守', xpFactor: 0.85, eloOffset: -15 },
  { id: 'peer-09', nickname: '清溪钓徒', sealChar: '溪', styleTag: '过宫炮均衡', xpFactor: 0.74, eloOffset: -20 },
  { id: 'peer-10', nickname: '梅坞晚晴', sealChar: '梅', styleTag: '反宫马冷箭', xpFactor: 0.63, eloOffset: -25 },
  { id: 'peer-11', nickname: '鹤鸣九皋', sealChar: '鹤', styleTag: '左马盘河', xpFactor: 0.52, eloOffset: -30 },
  { id: 'peer-12', nickname: '澄怀观道', sealChar: '澄', styleTag: '稳健兑子', xpFactor: 0.41, eloOffset: -35 },
  { id: 'peer-13', nickname: '古渡寒烟', sealChar: '渡', styleTag: '快马飞刀', xpFactor: 0.30, eloOffset: -45 },
  { id: 'peer-14', nickname: '素琴静弈', sealChar: '琴', styleTag: '阵地推演', xpFactor: 0.21, eloOffset: -55 },
  { id: 'peer-15', nickname: '半榻茶烟', sealChar: '茶', styleTag: '初探棋理', xpFactor: 0.14, eloOffset: -65 },
];

export function buildWeeklyLeagueStandings(params: {
  habit: TrainingHabitState;
  userElo: number;
  nickname?: string;
  sealChar?: string;
  nowMs?: number;
}): {
  tierMeta: WeeklyLeagueTierMeta;
  standings: LeagueStandingEntry[];
  userRank: number;
  daysLeftInWeek: number;
} {
  const now = new Date(params.nowMs ?? Date.now());
  const dayOfWeek = now.getDay() === 0 ? 7 : now.getDay(); // 1(周一) .. 7(周日)
  const daysLeftInWeek = Math.max(1, 8 - dayOfWeek);
  const weekProgressRatio = Math.min(1, (dayOfWeek - 0.35 + now.getHours() / 24) / 7);

  const tierMeta =
    WEEKLY_LEAGUE_TIERS.find((t) => t.id === params.habit.leagueTier) || WEEKLY_LEAGUE_TIERS[0];

  const entries: Omit<LeagueStandingEntry, 'rank' | 'zone'>[] = ACADEMY_PEERS_SEED.map((peer, idx) => {
    const wave = ((idx * 17 + dayOfWeek * 7) % 15) - 6;
    const rawXp = Math.max(
      10,
      Math.round(tierMeta.minBaseXp * peer.xpFactor * (0.38 + 0.68 * weekProgressRatio) + wave)
    );
    return {
      id: peer.id,
      nickname: peer.nickname,
      sealChar: peer.sealChar,
      weeklyXp: Math.round(rawXp / 5) * 5,
      elo: Math.max(1000, params.userElo + peer.eloOffset),
      isCurrentUser: false,
      styleTag: peer.styleTag,
      challenged: params.habit.challengedPeerIds.includes(peer.id),
    };
  });

  entries.push({
    id: 'current-user',
    nickname: params.nickname || '书房棋友（我）',
    sealChar: params.sealChar || '我',
    weeklyXp: params.habit.weeklyXp,
    elo: params.userElo,
    isCurrentUser: true,
    styleTag: '主线修业中',
    challenged: false,
  });

  entries.sort((a, b) => {
    if (b.weeklyXp !== a.weeklyXp) return b.weeklyXp - a.weeklyXp;
    if (a.isCurrentUser) return -1;
    if (b.isCurrentUser) return 1;
    return b.elo - a.elo;
  });

  const total = entries.length;
  const standings: LeagueStandingEntry[] = entries.map((item, idx) => {
    const rank = idx + 1;
    let zone: LeagueStandingEntry['zone'] = 'safe';
    if (rank <= tierMeta.promoteTopN) {
      zone = 'promote';
    } else if (tierMeta.demoteBottomN > 0 && rank > total - tierMeta.demoteBottomN) {
      zone = 'demote';
    }
    return {
      ...item,
      rank,
      zone,
    };
  });

  const userRank = standings.find((s) => s.isCurrentUser)?.rank ?? total;

  return {
    tierMeta,
    standings,
    userRank,
    daysLeftInWeek,
  };
}
