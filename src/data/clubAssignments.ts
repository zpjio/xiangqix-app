import { ClubAssignmentPack } from '../types/xiangqi';
import { encodeAssignmentPack } from '../utils/assignmentProtocol';

export const DEMO_CLUB_ASSIGNMENTS: ClubAssignmentPack[] = [
  {
    packId: 'club-novice-tactics-01',
    title: '启蒙班课后作业 · 基础杀法四式',
    coachName: '林教练（象棋社）',
    classLabel: '启蒙一班 · 周末打卡',
    items: [
      {
        id: 'ca-1',
        title: '铁门栓（一）',
        kind: 'tactic',
        fen: '3k5/3aa4/9/9/2R6/9/9/4C4/9/4K4 w - - 0 1',
        hintIdea: '中炮与帅位呼应封锁中路，肋道重车直沉底线。',
        expectedSteps: 1,
        solutionIccs: ['c5c9'],
      },
      {
        id: 'ca-2',
        title: '马后炮',
        kind: 'tactic',
        fen: '4ka3/4p4/9/9/4N4/9/9/3C5/9/4K4 w - - 0 1',
        hintIdea: '红马跃至六路将军并兼作红炮的炮架。',
        expectedSteps: 1,
        solutionIccs: ['e5d7'],
      },
      {
        id: 'ca-3',
        title: '重炮杀',
        kind: 'tactic',
        fen: 'C2kp4/3aa4/9/9/9/9/9/1C7/9/4K4 w - - 0 1',
        hintIdea: '八路炮直沉底线与九路底炮组成重炮。',
        expectedSteps: 1,
        solutionIccs: ['b2b9'],
      },
      {
        id: 'ca-4',
        title: '双车错',
        kind: 'tactic',
        fen: '4ka3/5a3/4p4/9/9/9/9/1R7/R8/3K5 w - - 0 1',
        hintIdea: '先九路车沉底逼将上二楼，再八路车进二线绝杀。',
        expectedSteps: 2,
        solutionIccs: ['a1a9', 'e9e8', 'b2b8'],
      },
    ],
  },
  {
    packId: 'club-intermediate-02',
    title: '提高班课后作业 · 两步连杀特训',
    coachName: '周教练（进阶组）',
    classLabel: '提高二班 · 算度巩固',
    items: [
      {
        id: 'cb-1',
        title: '卧槽马联合攻杀',
        kind: 'tactic',
        fen: '3k1a3/3pp4/9/9/3N5/9/9/9/1R7/4K4 w - - 0 1',
        hintIdea: '红马跃七路卧槽位叫将，黑将平中后八路车直沉底线。',
        expectedSteps: 2,
        solutionIccs: ['d5c7', 'd9e9', 'b1b9'],
      },
      {
        id: 'cb-2',
        title: '钓鱼马杀',
        kind: 'tactic',
        fen: '3pk4/4ap3/9/9/5N3/9/4R4/9/9/4K4 w - - 0 1',
        hintIdea: '先平/进车破士逼黑将进底角，再高钓马封门。',
        expectedSteps: 2,
        solutionIccs: ['e3e8', 'e9f9', 'f5g7'],
      },
      {
        id: 'cb-3',
        title: '夹车炮',
        kind: 'puzzle',
        fen: '3pp4/4kp3/3Np4/9/9/4R4/9/1C7/9/4K4 w - - 0 1',
        hintIdea: '红车借帅力冲花心逼将偏位，平炮借马成夹攻。',
        expectedSteps: 2,
        solutionIccs: ['e4e7', 'e8d8', 'b2d2'],
      },
    ],
  },
];

export const DEMO_ASSIGNMENT_TOKENS = DEMO_CLUB_ASSIGNMENTS.map((pack) => ({
  pack,
  token: encodeAssignmentPack(pack),
}));
