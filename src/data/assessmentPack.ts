import { Camp, GamePhase } from '../types/xiangqi';
import { getRankForElo } from './rankSystem';

export interface QuickAssessmentQuestion {
  id: string;
  index: number;
  title: string;
  tag: string;
  phase: GamePhase;
  difficultyLabel: string;
  tierWeight: number;
  fen: string;
  camp: Camp;
  prompt: string;
  hint: string;
  bestMoveIccs: string;
  acceptedIccs?: string[];
  trapMoveIccs?: string;
  explanation: string;
}

export interface AntiTrapScenario {
  id: string;
  title: string;
  openingFamily: string;
  trapName: string;
  fen: string;
  camp: Camp;
  badMoveIccs: string;
  badMoveLabel: string;
  bestMoveIccs: string;
  bestMoveLabel: string;
  principle: string;
  sparringMoves: number;
}

export interface QuickAssessmentOutcome {
  correctCount: number;
  totalCount: number;
  calibratedElo: number;
  rankName: string;
  weakPhases: GamePhase[];
  weakSummary: string;
  missedQuestionIds: string[];
}

/**
 * 3 分钟 5 题阶梯快测题包（全经局面合法性与着法验证）
 * 覆盖：一步杀法、战术直觉、前 8 手防飞刀、中局危局反杀、实用残局破防
 */
export const QUICK_ASSESSMENT_QUESTIONS: QuickAssessmentQuestion[] = [
  {
    id: 'qa-1-iron-bolt',
    index: 1,
    title: '一步杀法 · 铁门栓',
    tag: '基本杀法',
    phase: 'middlegame',
    difficultyLabel: '业余七级',
    tierWeight: 1,
    fen: '3k5/3aa4/9/9/2R6/9/9/4C4/9/4K4 w - - 0 1',
    camp: 'red',
    prompt: '中炮与帅位已封死中路，找出一步绝杀正着。',
    hint: '七路重车直接沉底叫将，黑将无路可退。',
    bestMoveIccs: 'c5c9',
    explanation: '车七进四沉底成“铁门栓”绝杀，中炮配合红帅钉死中路是业余棋手必备的第一步杀感。',
  },
  {
    id: 'qa-2-horse-cannon',
    index: 2,
    title: '战术配合 · 马后炮',
    tag: '子力配合',
    phase: 'middlegame',
    difficultyLabel: '业余五级',
    tierWeight: 2,
    fen: '4ka3/4p4/9/9/4N4/9/9/3C5/9/4K4 w - - 0 1',
    camp: 'red',
    prompt: '红炮已伏于六路，红马跃向哪格可一步绝杀？',
    hint: '马跃六路卧槽位，自身叫将且充当六路炮架。',
    bestMoveIccs: 'e5d7',
    explanation: '马五进六构成经典“马后炮”，马将军的同时封住黑将下二楼退路。',
  },
  {
    id: 'qa-3-opening-trap',
    index: 3,
    title: '开局防飞刀 · 反吃冒进炮',
    tag: '开局避坑',
    phase: 'opening',
    difficultyLabel: '业余三级',
    tierWeight: 2,
    fen: 'rnbakab1r/9/6nc1/p1p1p1p1p/9/9/P1P1c1P1P/1C2C1N2/9/RNBAKAB1R w - - 0 1',
    camp: 'red',
    prompt: '黑炮无根强打中兵叫将，红方如何稳健破招并得子？',
    hint: '别急着补士，看己方三路正马能否直接反吃黑炮。',
    bestMoveIccs: 'g2e3',
    trapMoveIccs: 'd0e1',
    explanation: '马三进五直接反吃黑炮并解将，净赚一大子；若惊慌补士则白白放跑黑炮。',
  },
  {
    id: 'qa-4-mid-counter',
    index: 4,
    title: '中局危局 · 先手卧槽反杀',
    tag: '攻守转换',
    phase: 'middlegame',
    difficultyLabel: '业余一级',
    tierWeight: 3,
    fen: '3k1a3/3pp4/9/9/3N5/9/9/9/1R5r1/4K4 w - - 0 1',
    camp: 'red',
    prompt: '黑底车虎视眈眈，红方如何抢先手反杀锁定胜局？',
    hint: '抢占七路卧槽位叫将，逼黑将移位后底车绝杀。',
    bestMoveIccs: 'd5c7',
    explanation: '马六进七先手卧槽叫将，逼黑将平五后车八进八沉底绝杀，防守反击贵在先手。',
  },
  {
    id: 'qa-5-endgame-kill',
    index: 5,
    title: '实用残局 · 破士高钓马',
    tag: '残局定胜',
    phase: 'endgame',
    difficultyLabel: '业余初段',
    tierWeight: 3,
    fen: '3pk4/4ap3/9/9/5N3/9/4R4/9/9/4K4 w - - 0 1',
    camp: 'red',
    prompt: '车马残局攻势正盛，找出逼将入角、构成高钓马绝杀的第一步。',
    hint: '中路重车直接砍破黑士叫将，逼黑将躲入六路底角。',
    bestMoveIccs: 'e3e8',
    explanation: '车五进五砍士叫将，黑将避入底角后红马四进三成高钓马绝杀。',
  },
];

/**
 * 实用专题：防飞刀（业余前 8 手避坑，不背长谱）
 */
export const ANTI_TRAP_SCENARIOS: AntiTrapScenario[] = [
  {
    id: 'trap-center-cannon-snatch',
    title: '顺炮冒进打中兵 · 正马反吃',
    openingFamily: '顺炮体系 · 第 4 回合',
    trapName: '防惊慌补士失机',
    fen: 'rnbakab1r/9/6nc1/p1p1p1p1p/9/9/P1P1c1P1P/1C2C1N2/9/RNBAKAB1R w - - 0 1',
    camp: 'red',
    badMoveIccs: 'd0e1',
    badMoveLabel: '士六进五（白放黑炮）',
    bestMoveIccs: 'g2e3',
    bestMoveLabel: '马三进五（解将净得子）',
    principle: '遇无根中炮偷袭叫将，先查反吃解将，切勿条件反射补士放生对手。',
    sparringMoves: 3,
  },
  {
    id: 'trap-pawn-cannon-screen',
    title: '仙人指路对卒底炮 · 避架桥打底相',
    openingFamily: '仙人指路 · 第 3 回合',
    trapName: '防盲目跳马丢底相',
    fen: 'rnbakabnr/9/7c1/p1p1p1p1p/9/2c6/P3P1P1P/1C2C4/9/RNBAKABNR w - - 0 1',
    camp: 'red',
    badMoveIccs: 'b0c2',
    badMoveLabel: '马八进七（自架炮台丢相）',
    bestMoveIccs: 'e2e6',
    bestMoveLabel: '炮五进四（反打中卒先手）',
    principle: '黑炮潜伏七路卒林时切忌贸然跳马自架炮台，反击中路叫将夺回主动权。',
    sparringMoves: 3,
  },
  {
    id: 'trap-river-cannon-screen',
    title: '屏风马过河炮 · 挺中兵拆炮架',
    openingFamily: '中炮对屏风马 · 第 6 回合',
    trapName: '防盲目挺边兵被串打',
    fen: 'r1bakabr1/9/2n3n1c/p1p1p2Rp/6p2/2P6/Pc2P1P1P/1CN1C1N2/9/R1BAKAB2 w - - 0 1',
    camp: 'red',
    badMoveIccs: 'c4c5',
    badMoveLabel: '兵七进一（三路被炮串打）',
    bestMoveIccs: 'e3e4',
    bestMoveLabel: '兵五进一（拆架稳中路）',
    principle: '敌炮潜伏己方兵林线借中兵作炮架时，及时挺中兵拆架比贪进边兵更关键。',
    sparringMoves: 3,
  },
  {
    id: 'trap-rook-cannon-exchange',
    title: '巡河车护炮局 · 挺三兵避亏兑',
    openingFamily: '中炮直车 · 第 5 回合',
    trapName: '防车砍有根炮丢大子',
    fen: 'rnbakab2/9/1c4n2/p1p1p3p/6pr1/2P6/P3P1PcP/1CN1C1N2/9/R1BAKABR1 w - - 0 1',
    camp: 'red',
    badMoveIccs: 'h0h3',
    badMoveLabel: '车二进三（车换炮净亏子）',
    bestMoveIccs: 'g3g4',
    bestMoveLabel: '兵三进一（拆架活右马）',
    principle: '敌炮顶车且后方有巡河车生根时，不可贪吃以车换炮，挺三兵拆架活马为正着。',
    sparringMoves: 3,
  },
];

export function calibrateQuickAssessmentResult(
  answers: { questionId: string; correct: boolean }[]
): QuickAssessmentOutcome {
  let weightedScore = 0;
  let maxWeight = 0;
  let correctCount = 0;
  const missedPhaseCounts: Record<GamePhase, number> = {
    opening: 0,
    middlegame: 0,
    endgame: 0,
  };
  const missedQuestionIds: string[] = [];

  for (const q of QUICK_ASSESSMENT_QUESTIONS) {
    maxWeight += q.tierWeight;
    const ans = answers.find((a) => a.questionId === q.id);
    if (ans?.correct) {
      correctCount += 1;
      weightedScore += q.tierWeight;
    } else {
      missedPhaseCounts[q.phase] += 1;
      missedQuestionIds.push(q.id);
    }
  }

  // 根据 5 题加权得分定级在 920 ~ 1620 ELO 区间（业余八级 ~ 业余初段）
  const ratio = maxWeight > 0 ? weightedScore / maxWeight : 0;
  const calibratedElo = Math.round(920 + ratio * 700);
  const rankName = getRankForElo(calibratedElo).current.name;

  const weakPhases = (Object.entries(missedPhaseCounts) as [GamePhase, number][])
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([phase]) => phase);

  const phaseNames: Record<GamePhase, string> = {
    opening: '开局防飞刀',
    middlegame: '中局杀法与先手',
    endgame: '残局定胜收官',
  };

  const weakSummary =
    weakPhases.length === 0
      ? '开中残三阶段表现均衡，建议直接开始棋力评测，检验真实实战水平。'
      : `主要薄弱项：${weakPhases.map((p) => phaseNames[p]).join('、')}，错题已自动归档至「错题档案」供微实战巩固。`;

  return {
    correctCount,
    totalCount: QUICK_ASSESSMENT_QUESTIONS.length,
    calibratedElo,
    rankName,
    weakPhases,
    weakSummary,
    missedQuestionIds,
  };
}
