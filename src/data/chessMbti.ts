import { Camp, ChessStyleAxes, ChessStyleProfile, MoveRecord } from '../types/xiangqi';

export interface MbtiQuizOption {
  id: string;
  label: string;
  subtext: string;
  delta: Partial<ChessStyleAxes>;
}

export interface MbtiQuizScenario {
  id: string;
  question: string;
  sceneHint: string;
  options: MbtiQuizOption[];
}

export interface ChessMbtiArchetype {
  code: string; // e.g. ATRF
  title: string;
  badge: string;
  tagline: string;
  description: string;
  strength: string;
  blindspot: string;
  nemesis: string;
  soulmate: string;
}

export const MBTI_QUIZ_SCENARIOS: MbtiQuizScenario[] = [
  {
    id: 'q1-opening',
    question: '刚开局第 1 手，你更习惯怎么亮招？',
    sceneHint: '第一印象决定牌桌气场',
    options: [
      {
        id: 'q1-a',
        label: '直接当头炮，中路正面硬刚',
        subtext: '先声夺人，先把气势拉满',
        delta: { aggression: 18, tactical: 8 },
      },
      {
        id: 'q1-b',
        label: '飞相或挺兵探路，先看对面想干嘛',
        subtext: '后发制人，稳字当头',
        delta: { aggression: -18, tactical: -8 },
      },
    ],
  },
  {
    id: 'q2-trade',
    question: '你的大马被对方小卒盯上了，此时另一侧能偷袭对方老将，你选？',
    sceneHint: '攻守抉择瞬间见真章',
    options: [
      {
        id: 'q2-a',
        label: '不管那匹马，直接弃子抢攻！',
        subtext: '舍不得孩子套不着狼',
        delta: { aggression: 14, risk: 20, tactical: 10 },
      },
      {
        id: 'q2-b',
        label: '先退马保命，稳住子力再算账',
        subtext: '留得青山在，不怕没柴烧',
        delta: { aggression: -12, risk: -18, tactical: -6 },
      },
    ],
  },
  {
    id: 'q3-pace',
    question: '面对一个有点复杂的局面，你通常会怎么走？',
    sceneHint: '直觉派 vs 精算派',
    options: [
      {
        id: 'q3-a',
        label: '看准大概方向 3 秒内果断拍子',
        subtext: '天下武功，唯快不破',
        delta: { pace: 22, risk: 8 },
      },
      {
        id: 'q3-b',
        label: '把对方接下来两步的应对都算一遍再下',
        subtext: '谋定而后动，一步顶三步',
        delta: { pace: -22, risk: -10 },
      },
    ],
  },
  {
    id: 'q4-plan',
    question: '下棋时让你最兴奋的瞬间是？',
    sceneHint: '寻找你的多巴胺来源',
    options: [
      {
        id: 'q4-a',
        label: '抓到对方破绽，“捉双”或“马后炮”偷袭成功',
        subtext: '专挑漏洞下手，刀刀见血',
        delta: { tactical: 20, risk: 6 },
      },
      {
        id: 'q4-b',
        label: '阵型滴水不漏，慢慢把对手逼到无棋可走',
        subtext: '温水煮青蛙，全局掌控感',
        delta: { tactical: -20, risk: -8 },
      },
    ],
  },
  {
    id: 'q5-behind',
    question: '不小心丢了一颗大子陷入逆风局，你会怎么打？',
    sceneHint: '逆风心理素质测试',
    options: [
      {
        id: 'q5-a',
        label: '全军压上把水搅浑，搏一把绝地翻盘',
        subtext: '富贵险中求，越残越要冲',
        delta: { risk: 20, aggression: 12 },
      },
      {
        id: 'q5-b',
        label: '收缩防线补好士象，等对手自己犯错',
        subtext: '耐心周旋，伺机抓漏',
        delta: { risk: -18, aggression: -12 },
      },
    ],
  },
];

const ARCHETYPE_MAP: Record<string, ChessMbtiArchetype> = {
  ATRF: {
    code: 'ATRF',
    title: '烈焰奇袭官',
    badge: '猛攻 · 杀伐 · 敢赌 · 闪电',
    tagline: '落子如风，不讲道理的破局狂人',
    description: '你在棋盘上信奉“最好的防守就是进攻”，习惯极快节奏下直接扑脸强攻，哪怕弃子也绝不憋屈防守。',
    strength: '中局爆发力极强，经常用冷门弃子把稳健型对手直接打懵。',
    blindspot: '偶尔出子太快容易忽略自家后院起火，需要善用「丢子预警」。',
    nemesis: 'DSCM · 不动明王',
    soulmate: 'ATCM · 玉面算师',
  },
  ATRM: {
    code: 'ATRM',
    title: '狂飙破军手',
    badge: '猛攻 · 杀伐 · 敢赌 · 深思',
    tagline: '算清楚再开大的重装刺客',
    description: '别看你下棋前爱盯棋盘琢磨半天，一旦算出杀招路径，就会毫不犹豫弃子强杀，气势逼人。',
    strength: '深算后的孤注一掷极具压迫感，绝杀成功率极高。',
    blindspot: '过度追求华丽杀招时，容易错过简明优势的稳妥收官。',
    nemesis: 'DSCF · 禅意守门人',
    soulmate: 'ASCF · 灵动布局师',
  },
  ATCF: {
    code: 'ATCF',
    title: '灵蛇快剑手',
    badge: '猛攻 · 杀伐 · 精密 · 闪电',
    tagline: '快准狠的战术小雷达',
    description: '手速极快但很少白送大子，最擅长抓住对方一瞬间露出的马脚，用捉双、抽车等小连招快速滚大雪球。',
    strength: '快棋赛场的绝对王者，擅长乱战中精确吃子。',
    blindspot: '遇到死缠烂打的超长拉锯残局时，容易失去耐心。',
    nemesis: 'DSRM · 磐石诡士',
    soulmate: 'DTRF · 诡道伏兵',
  },
  ATCM: {
    code: 'ATCM',
    title: '玉面算师',
    badge: '猛攻 · 杀伐 · 精密 · 深思',
    tagline: '优雅又致命的棋盘狙击家',
    description: '攻势凌厉却不鲁莽，每一步进攻都经过精密验证，属于“笑着把对面老将装进笼子”的学院派杀手。',
    strength: '攻守兼备且准确率高，几乎不给对手反扑缝隙。',
    blindspot: '遇到完全不按套路出牌的乱战流时，前期会略感不适。',
    nemesis: 'ASRM · 破阵狂生',
    soulmate: 'ATRF · 烈焰奇袭官',
  },
  ASRF: {
    code: 'ASRF',
    title: '铁骑先锋',
    badge: '猛攻 · 阵地 · 敢赌 · 闪电',
    tagline: '大军压境的闪电指挥官',
    description: '喜欢快节奏把全军压过河界，哪怕暂时不求一步绝杀，也要用阵型优势把对手挤到喘不过气。',
    strength: '全局推进感极强，擅长大子联动抢占河口要道。',
    blindspot: '过河太急时容易脱节，后方士象经常顾不上补齐。',
    nemesis: 'DTCM · 冷面狙击手',
    soulmate: 'DSCM · 不动明王',
  },
  ASRM: {
    code: 'ASRM',
    title: '破阵狂生',
    badge: '猛攻 · 阵地 · 敢赌 · 深思',
    tagline: '用厚重兵力硬碾防线的战略家',
    description: '擅长先把大军摆出威慑阵型，再突然发起不讲理的强攻突破，有种慢热型的爆发力。',
    strength: '大局观配合敢打敢拼的胆色，经常在中盘强行撕开缺口。',
    blindspot: '节奏偏慢，在限时快棋里容易遇到读秒压力。',
    nemesis: 'ATCF · 灵蛇快剑手',
    soulmate: 'ATCM · 玉面算师',
  },
  ASCF: {
    code: 'ASCF',
    title: '灵动布局师',
    badge: '猛攻 · 阵地 · 精密 · 闪电',
    tagline: '丝滑出子的中局节奏大师',
    description: '开局落子行云流水，极少犯低级失误，靠着一步步微小的先手积累把胜利稳稳攥在手里。',
    strength: '子力协调度极高，开中局很少出现被捉双或卡死的尴尬。',
    blindspot: '有时过于追求阵型好看，错过了早早直接强杀的机会。',
    nemesis: 'DTRM · 暗夜刺客',
    soulmate: 'ATRM · 狂飙破军手',
  },
  ASCM: {
    code: 'ASCM',
    title: '经纬谋士',
    badge: '猛攻 · 阵地 · 精密 · 深思',
    tagline: '运筹帷幄的古典宗师风范',
    description: '每一步棋都兼具大局纵深与精确计算，像在棋盘上铺开一幅稳步推进的兵法长卷。',
    strength: '几乎没有明显短板，顺风局稳如泰山，最适合打高段位晋级赛。',
    blindspot: '遭遇劣势时不太敢剑走偏锋去搏逆转。',
    nemesis: 'DTRF · 诡道伏兵',
    soulmate: 'DTCF · 幽谷猎手',
  },
  DTRF: {
    code: 'DTRF',
    title: '诡道伏兵',
    badge: '稳守 · 杀伐 · 敢赌 · 闪电',
    tagline: '专打防守反击的街头鬼才',
    description: '平时缩在自家半场看似人畜无害，其实到处藏着暗炮和偷袭陷阱，专等对手冲上来一脚踩空。',
    strength: '防反速度极快，极其擅长在乱战中偷袭翻盘。',
    blindspot: '面对同样不动声色的控盘大师时，容易先沉不住气。',
    nemesis: 'ASCM · 经纬谋士',
    soulmate: 'ATCF · 灵蛇快剑手',
  },
  DTRM: {
    code: 'DTRM',
    title: '暗夜刺客',
    badge: '稳守 · 杀伐 · 敢赌 · 深思',
    tagline: '蓄力反咬一口的致命潜伏者',
    description: '擅长先把防守阵脚扎稳，暗中反复计算反击通道，一旦抓到对方空虚，立刻反手掏心一击。',
    strength: '极具韧性的反击流，落后一子也能靠复杂杀招翻盘。',
    blindspot: '过度等待反击时机时，偶尔会白白放过主动出击权。',
    nemesis: 'ASCF · 灵动布局师',
    soulmate: 'ASCF · 灵动布局师',
  },
  DTCF: {
    code: 'DTCF',
    title: '幽谷猎手',
    badge: '稳守 · 杀伐 · 精密 · 闪电',
    tagline: '专捡对方失误的冷静捕手',
    description: '自己绝不轻易犯错送子，反应飞快地把所有防线补齐，专门耐心等着对面送上门的免费大礼。',
    strength: '失误率极低，对喜欢强攻但不够细心的新手简直是降维打击。',
    blindspot: '面对滴水不漏的高手时，进攻主动性略显不足。',
    nemesis: 'ATRM · 狂飙破军手',
    soulmate: 'ASCM · 经纬谋士',
  },
  DTCM: {
    code: 'DTCM',
    title: '冷面狙击手',
    badge: '稳守 · 杀伐 · 精密 · 深思',
    tagline: '铁桶阵里掏大炮的精密猎人',
    description: '士象完整、防线无懈可击，同时眼神极其毒辣，能一眼看穿对手攻势背后的破绽并精确反杀。',
    strength: '极其擅长破解激进型棋手的进攻，残局收割能力一流。',
    blindspot: '前期偏被动，偶尔会把简单局面下得过于谨慎。',
    nemesis: 'ASRF · 铁骑先锋',
    soulmate: 'DSCF · 禅意守门人',
  },
  DSRF: {
    code: 'DSRF',
    title: '太极推手',
    badge: '稳守 · 阵地 · 敢赌 · 闪电',
    tagline: '以柔克刚、越混乱越来劲的鬼手',
    description: '不爱硬碰硬，习惯用快速灵活的调度化解对手攻势，在胶着中突然变招打对手一个措手不及。',
    strength: '局面适应力极强，能把对手拖入自己熟悉的太极缠斗。',
    blindspot: '偶尔随手一推容易出现意料之外的空档。',
    nemesis: 'ATCM · 玉面算师',
    soulmate: 'DSRM · 磐石诡士',
  },
  DSRM: {
    code: 'DSRM',
    title: '磐石诡士',
    badge: '稳守 · 阵地 · 敢赌 · 深思',
    tagline: '看似老实防守，实则满盘暗礁',
    description: '擅长构筑极其顽固的城防体系，再通过诡异的调子诱使对手冒进犯错，耐力堪比马拉松选手。',
    strength: '残局缠斗与逆风和棋能力极强，对手很难赢下你一局。',
    blindspot: '节奏较慢，赢棋耗时往往比一般玩家更长。',
    nemesis: 'ATCF · 灵蛇快剑手',
    soulmate: 'DSRF · 太极推手',
  },
  DSCF: {
    code: 'DSCF',
    title: '禅意守门人',
    badge: '稳守 · 阵地 · 精密 · 闪电',
    tagline: '波澜不惊的快棋守护神',
    description: '哪怕对面大军压境也能秒速摆好铁桶阵，不贪功不冒进，用极简且高效的防守把对手耗到失去耐心。',
    strength: '防线极稳、失误极少，快棋中面对狂攻流胜率奇高。',
    blindspot: '过于求稳有时会让优势局面平淡收和。',
    nemesis: 'ATRM · 狂飙破军手',
    soulmate: 'DTCM · 冷面狙击手',
  },
  DSCM: {
    code: 'DSCM',
    title: '不动明王',
    badge: '稳守 · 阵地 · 精密 · 深思',
    tagline: '滴水不漏、把稳健刻进 DNA 的残局宗师',
    description: '你把防守与控制做到了极致，士象如山、一步一个脚印，哪怕优势只是一颗小兵，也能稳稳磨到终局胜利。',
    strength: '抗压能力天花板，专治各种花里胡哨的急躁进攻流。',
    blindspot: '太讲究稳妥时，遇到需要孤注一掷的局面会稍微犹豫。',
    nemesis: 'ATRF · 烈焰奇袭官',
    soulmate: 'ASRF · 铁骑先锋',
  },
};

export function getMbtiCodeFromAxes(axes: ChessStyleAxes): string {
  const c1 = axes.aggression >= 50 ? 'A' : 'D';
  const c2 = axes.tactical >= 50 ? 'T' : 'S';
  const c3 = axes.risk >= 50 ? 'R' : 'C';
  const c4 = axes.pace >= 50 ? 'F' : 'M';
  return `${c1}${c2}${c3}${c4}`;
}

export function getChessMbtiArchetype(profile: ChessStyleProfile): ChessMbtiArchetype {
  const code = getMbtiCodeFromAxes(profile.axes);
  return ARCHETYPE_MAP[code] || ARCHETYPE_MAP.ATCM;
}

export function applyQuizAnswersToProfile(
  prev: ChessStyleProfile,
  selectedOptions: MbtiQuizOption[]
): ChessStyleProfile {
  const base: ChessStyleAxes = {
    aggression: 50,
    tactical: 50,
    risk: 50,
    pace: 50,
  };
  for (const opt of selectedOptions) {
    if (opt.delta.aggression) base.aggression += opt.delta.aggression;
    if (opt.delta.tactical) base.tactical += opt.delta.tactical;
    if (opt.delta.risk) base.risk += opt.delta.risk;
    if (opt.delta.pace) base.pace += opt.delta.pace;
  }

  const clamp = (v: number) => Math.max(8, Math.min(92, Math.round(v)));

  // 如果已经有真实对局样本，做 65% 测试 + 35% 历史习惯平滑融合
  const blend = (qVal: number, oldVal: number) =>
    prev.gamesSampled > 0 ? clamp(qVal * 0.65 + oldVal * 0.35) : clamp(qVal);

  return {
    axes: {
      aggression: blend(base.aggression, prev.axes.aggression),
      tactical: blend(base.tactical, prev.axes.tactical),
      risk: blend(base.risk, prev.axes.risk),
      pace: blend(base.pace, prev.axes.pace),
    },
    gamesSampled: prev.gamesSampled,
    quizCompleted: true,
    updatedAt: Date.now(),
  };
}

/**
 * 每完成一局真实对局（>=4步），根据着法行为动态演化四维棋风人格
 */
export function updateStyleProfileFromGame(
  prev: ChessStyleProfile,
  params: {
    moves: MoveRecord[];
    humanCamp: Camp;
    avgMoveMs: number;
  }
): ChessStyleProfile {
  const myMoves = params.moves.filter((m) => m.camp === params.humanCamp);
  if (myMoves.length < 2) return prev;

  // 1. 进攻倾向 (A vs D)：前进着法比例 + 吃子率 + 将军率
  const forwardMoves = myMoves.filter((m) =>
    params.humanCamp === 'red' ? m.toRow < m.fromRow : m.toRow > m.fromRow
  ).length;
  const checkMoves = myMoves.filter((m) => m.isCheck).length;
  const captureMoves = myMoves.filter((m) => !!m.captured).length;
  const gameAgg = Math.min(
    95,
    Math.max(10, 32 + (forwardMoves / myMoves.length) * 42 + (checkMoves / myMoves.length) * 38 + (captureMoves / myMoves.length) * 20)
  );

  // 2. 杀伐战术度 (T vs S)：将军/吃子密集度与妙手占比
  const tacDensity = (checkMoves * 2.2 + captureMoves * 1.1) / myMoves.length;
  const gameTac = Math.min(94, Math.max(12, 34 + tacDensity * 42));

  // 3. 冒险偏好 (R vs C)：大波动步数或过河激进比例
  const deepInvasions = myMoves.filter((m) =>
    params.humanCamp === 'red' ? m.toRow <= 3 : m.toRow >= 6
  ).length;
  const reviewedErrs = myMoves.filter((m) => m.quality === 'blunder' || m.quality === 'mistake').length;
  const gameRisk = Math.min(
    92,
    Math.max(12, 34 + (deepInvasions / myMoves.length) * 45 + (reviewedErrs / myMoves.length) * 25)
  );

  // 4. 节奏特征 (F vs M)：平均单步用时 (<4.5s 偏闪电，>12s 偏深思)
  const sec = Math.max(1, params.avgMoveMs / 1000);
  const gamePace = Math.min(94, Math.max(10, Math.round(92 - Math.min(18, sec) * 4.2)));

  const weight = prev.gamesSampled === 0 && !prev.quizCompleted ? 0.55 : 0.28;
  const blend = (oldV: number, newV: number) => Math.max(6, Math.min(94, Math.round(oldV * (1 - weight) + newV * weight)));

  return {
    axes: {
      aggression: blend(prev.axes.aggression, gameAgg),
      tactical: blend(prev.axes.tactical, gameTac),
      risk: blend(prev.axes.risk, gameRisk),
      pace: blend(prev.axes.pace, gamePace),
    },
    gamesSampled: prev.gamesSampled + 1,
    quizCompleted: prev.quizCompleted,
    updatedAt: Date.now(),
  };
}
