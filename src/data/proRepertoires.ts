import { OpeningRepertoire, ProRepertoireTree } from '../types/xiangqi';
import { OPENING_REPERTOIRES } from './openings';

function openingToProRepertoireTree(op: OpeningRepertoire): ProRepertoireTree {
  const lines: string[] = [
    `[Event "${op.name}"]`,
    `[Red "经典定式·红"]`,
    `[Black "经典定式·黑"]`,
    `[Result "*"]`,
    '',
  ];
  for (let i = 0; i < op.moves.length; i += 2) {
    const round = Math.floor(i / 2) + 1;
    const red = op.moves[i];
    const black = op.moves[i + 1];
    const redComment = red.comment ? ` {${red.comment.replace(/[{}]/g, '')}}` : '';
    const blackPart = black
      ? ` ${black.notation}${black.comment ? ` {${black.comment.replace(/[{}]/g, '')}}` : ''}`
      : '';
    lines.push(`${round}. ${red.notation}${redComment}${blackPart}`);
  }
  return {
    id: op.id,
    title: op.name,
    subtitle: op.summary,
    category: '入门定式',
    recommendedCamp: 'red',
    difficulty: op.difficulty,
    pgnText: lines.join('\n'),
    tags: ['经典入门', op.category, '主线定式'],
  };
}

export const CLASSIC_OPENING_IDS = new Set(OPENING_REPERTOIRES.map((o) => o.id));
export const CLASSIC_REPERTOIRE_TREES: ProRepertoireTree[] = OPENING_REPERTOIRES.map(openingToProRepertoireTree);

export const PRO_REPERTOIRE_TREES: ProRepertoireTree[] = [
  {
    id: 'pro-rep-central-cannon-vs-screen-horse',
    title: '中炮过河车对屏风马 · 锦标赛三大主流变例',
    subtitle: '涵盖平炮兑车正变、左马盘河反击变、右马盘河急攻变，实战遇到任何分支皆可对答如流。',
    category: '锦标赛主武器',
    recommendedCamp: 'red',
    difficulty: '省市赛',
    tags: ['执红主修', '3条核心分支', '中炮体系'],
    pgnText: `[Event "中炮过河车对屏风马 · 锦标赛全分支谱"]
[Red "执红专修"]
[Black "屏风马应对"]
[Result "*"]

1. 炮二平五 {当头炮直指中卒，锦标赛执红头号主武器} 马8进7
2. 马二进三 车9平8
3. 车一平二 马2进3
4. 兵七进一 {挺七兵活通马路，同时试探黑方卒林部署} 卒7进1 (4... 卒3进1 {分支一：黑方改挺3卒，意图跃左马盘河反击} 5. 车二进六 马3进4 {黑方跃左马盘河争先} 6. 车二平三 {平车吃卒压制黑方右翼} 象3进5 7. 马八进七 {红方稳步出左马，局面宽广占优})
5. 车二进六 {红车果断过河深入黑方卒林，制造高压} 炮8平9 (5... 马7进6 {分支二：黑方不兑车而跃右马盘河对攻} 6. 马八进七 象3进5 7. 炮八平九 {红方平边炮亮出左直车，子力全线通畅} 车1平2 8. 车九平八 {红双直车控场，握有稳固先手})
6. 车二平三 {平车吃卒压马，屏风马平炮兑车经典定式} 炮9退1
7. 马八进七 {红方跳正马，准备出左车夺取主动} 象3进5
8. 车九平八 {红方亮出左直车，开局理想部署圆满完成}`,
  },
  {
    id: 'pro-rep-same-cannon-trap-buster',
    title: '顺手炮直车对横车 · 肋道飞刀与破除专修',
    subtitle: '针对棋社与网棋高频出现的顺手炮横车压境及缓出车变例，精准拆解飞刀攻防路线。',
    category: '飞刀与防坑',
    recommendedCamp: 'red',
    difficulty: '进阶',
    tags: ['防坑必背', '3条核心分支', '顺手炮'],
    pgnText: `[Event "顺手炮直车对横车 · 飞刀攻防谱"]
[Red "执红破刀"]
[Black "横车攻势"]
[Result "*"]

1. 炮二平五 炮8平5
2. 马二进三 马8进7
3. 车一平二 车9进1
4. 马八进七 车9平4 {黑方横车占四路肋道，顺手炮经典对攻阵型} (4... 马2进3 {分支一：黑方先跳正马缓出肋车} 5. 兵七进一 车9平4 6. 炮八进四 {红方进左炮封锁巡河线，先手稳固} 卒3进1 7. 车九进一 {红方起左横车，双车灵活调动})
5. 车二进四 {红起巡河车守河口要道，预防黑车深入} 马2进3
6. 兵七进一 车4进5 {黑车直压红方七路马位，试探红方应手} (6... 卒7进1 {分支二：黑方挺7卒活马对攻} 7. 车二平四 {红车移至四路肋道，控制要津兼防黑车过河} 炮2进4 8. 兵三进一 {红方两翼兵路畅通，阵型舒展})
7. 马七进八 {红马跃外肋避兑同时反踩黑车，柔中带刚} 车4平3
8. 炮八平七 {平炮护三兵兼瞄黑方底象，圆满化解黑方横车飞刀}`,
  },
  {
    id: 'pro-rep-black-screen-horse-counter',
    title: '屏风马平炮兑车 · 执黑后手反先武器库',
    subtitle: '职业棋手执黑应对当头炮的黄金盾牌，覆盖红方进七兵、五七炮及急进中兵三大常见攻势。',
    category: '后手反击库',
    recommendedCamp: 'black',
    difficulty: '省市赛',
    tags: ['执黑主修', '3条核心分支', '屏风马后手'],
    pgnText: `[Event "屏风马平炮兑车 · 执黑后手反先谱"]
[Red "中炮攻势"]
[Black "执黑专修"]
[Result "*"]

1. 炮二平五 马8进7 {黑跳正马护中卒，构筑屏风马第一道防线}
2. 马二进三 车9平8 {亮出直车占据八路要道}
3. 车一平二 卒7进1 {挺7卒制马，同时为后续跃马预留通路}
4. 车二进六 马2进3 {补齐双正马，结构严密}
5. 兵七进一 (5. 炮八平七 {分支一：红方改走五七炮直接瞄象} 象3进5 {黑方稳健飞中象固守} 6. 马八进九 卒3进1 {黑挺3卒反制红方边马，后手足以抗衡}) 炮8平9 {黑方核心精髓：平边炮亮车邀兑，消除红方过河车威胁}
6. 车二平三 炮9退1 {退边炮暗伏打车反击，逼迫红车表态}
7. 马八进七 (7. 兵五进一 {分支二：红方急进中兵强攻中路} 炮9平7 {黑方冷静平炮瞄准红方三路底相反牵制} 8. 马八进七 象3进5 {黑方巩固中防后随时准备反击}) 象3进5 {飞象联防，黑方阵型工整无懈可击}`,
  },
  {
    id: 'pro-rep-angel-guide-tree',
    title: '仙人指路对卒底炮 · 职业慢棋弹性布局树',
    subtitle: '现代等级赛与慢棋赛首选开局，兼顾刚猛转中炮与柔缓飞相两大战略走向。',
    category: '锦标赛主武器',
    recommendedCamp: 'red',
    difficulty: '大师级',
    tags: ['执红慢棋', '3条核心分支', '仙人指路'],
    pgnText: `[Event "仙人指路对卒底炮 · 职业慢棋谱"]
[Red "执红专修"]
[Black "卒底炮体系"]
[Result "*"]

1. 兵七进一 {仙人指路投石问路，职业大赛出镜率极高的弹性布局} 炮8平7
2. 炮八平五 {红方顺势架左中炮反击中路} (2. 相三进五 {分支一：红方先飞中相化解底相隐患，转入阵地战} 马2进3 3. 马二进三 车1平2 4. 车一平二 马8进9 5. 马八进七 {红方子力协调，稳健控盘}) 马2进3
3. 马二进三 车1平2
4. 车一平二 象3进5
5. 马八进九 {红跳边马避开黑卒底炮塞马腿，准备亮出左直车} 卒3进1 (5... 车9进1 {分支二：黑方起左横车抢占肋道} 6. 车九平八 车9平4 7. 仕四进五 {红方补仕固防，左车随时过河施压})
6. 炮二退一 {红方退右炮，准备平七路反打黑车或调运中路} 车9进1
7. 车九平八 {红方双直车全部亮出，掌握先行主动权}`,
  },
  {
    id: 'pro-rep-sandwiched-horse-counter',
    title: '反宫马对中炮 · 后手柔化反击专修',
    subtitle: '以柔克刚的后手名局体系，通过士角炮与边马配合化解中炮猛攻并伺机反夺先手。',
    category: '后手反击库',
    recommendedCamp: 'black',
    difficulty: '大师级',
    tags: ['执黑反击', '2条核心分支', '反宫马'],
    pgnText: `[Event "反宫马对中炮 · 后手反击专修谱"]
[Red "中炮体系"]
[Black "执黑专修"]
[Result "*"]

1. 炮二平五 马2进3 {黑先跳右正马，准备构筑反宫马体系}
2. 马二进三 炮8平6 {平士角炮护中兼顾左翼，反宫马标志性着法}
3. 车一平二 马8进9 {黑跳边马避开红过河车直接压制，反宫马成形}
4. 兵七进一 (4. 马八进七 {分支一：红方稳健先跳正马} 车1平2 {黑方迅速亮出右直车对峙} 5. 车九平八 卒3进1 6. 兵七进一 象3进5 {黑方阵脚稳固，随时准备平炮亮左车}) 车1平2 {黑亮右直车抢占要道}
5. 马八进七 卒3进1 {黑挺3卒制马，争夺河界控制权}
6. 炮八平九 象3进5 {黑飞中象稳固中防}
7. 车九平八 车9进1 {黑起左横车蓄势待发，反宫马反击阵势圆满落成}`,
  },
];

export const ALL_BUILTIN_REPERTOIRE_TREES: ProRepertoireTree[] = [
  ...PRO_REPERTOIRE_TREES,
  ...CLASSIC_REPERTOIRE_TREES,
];
