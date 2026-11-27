export interface BuiltinArchiveGame {
  id: string;
  category: 'modern' | 'ancient';
  title: string;
  event: string;
  redName: string;
  blackName: string;
  result: 'red' | 'black' | 'draw';
  resultLabel: string;
  openingName: string;
  pgnText: string;
}

export const CLASSIC_ARCHIVE_GAMES: BuiltinArchiveGame[] = [
  // ── 现代名局 ──
  {
    id: 'archive-modern-hu-yang-1960',
    category: 'modern',
    title: '胡荣华 vs 杨官璘 · 顺炮直车对横车',
    event: '1960年全国象棋锦标赛',
    redName: '胡荣华',
    blackName: '杨官璘',
    result: 'red',
    resultLabel: '红胜',
    openingName: '顺炮直车对横车',
    pgnText: `[Event "1960年全国象棋锦标赛"]
[Red "胡荣华"]
[Black "杨官璘"]
[Result "1-0"]

1. 炮二平五 炮8平5
2. 马二进三 马8进7
3. 车一平二 车9进1
4. 马八进七 车9平4
5. 车二进四 马2进3
6. 兵七进一 车4进5
7. 马七进八 车4平3
8. 炮八平七 卒7进1
9. 车九平八 车1平2
10. 仕四进五 士4进5`,
  },
  {
    id: 'archive-modern-lv-xu-wuyang',
    category: 'modern',
    title: '吕钦 vs 许银川 · 中炮过河车对屏风马',
    event: '五羊杯全国象棋冠军赛',
    redName: '吕钦',
    blackName: '许银川',
    result: 'draw',
    resultLabel: '和棋',
    openingName: '中炮过河车对屏风马',
    pgnText: `[Event "五羊杯全国象棋冠军赛"]
[Red "吕钦"]
[Black "许银川"]
[Result "1/2-1/2"]

1. 炮二平五 马8进7
2. 马二进三 车9平8
3. 车一平二 马2进3
4. 兵七进一 卒7进1
5. 车二进六 炮8平9
6. 车二平三 炮9退1
7. 马八进七 象3进5
8. 车九平八 士4进5
9. 炮八平九 车1平2
10. 兵五进一 炮9平7`,
  },
  {
    id: 'archive-modern-wang-zheng-league',
    category: 'modern',
    title: '王天一 vs 郑惟桐 · 仙人指路对卒底炮',
    event: '全国象棋男子甲级联赛',
    redName: '王天一',
    blackName: '郑惟桐',
    result: 'red',
    resultLabel: '红胜',
    openingName: '仙人指路对卒底炮',
    pgnText: `[Event "全国象棋男子甲级联赛"]
[Red "王天一"]
[Black "郑惟桐"]
[Result "1-0"]

1. 兵七进一 炮8平7
2. 炮八平五 马2进3
3. 马二进三 车1平2
4. 车一平二 象3进5
5. 马八进九 卒3进1
6. 车九平八 车9进1
7. 仕四进五 车9平4
8. 车八进四 马8进9`,
  },
  {
    id: 'archive-modern-xu-hu-classic',
    category: 'modern',
    title: '许银川 vs 胡荣华 · 飞相局对过宫炮',
    event: '全国象棋个人锦标赛',
    redName: '许银川',
    blackName: '胡荣华',
    result: 'red',
    resultLabel: '红胜',
    openingName: '飞相局对过宫炮',
    pgnText: `[Event "全国象棋个人锦标赛"]
[Red "许银川"]
[Black "胡荣华"]
[Result "1-0"]

1. 相三进五 炮2平6
2. 马二进三 马2进3
3. 车一平二 车1平2
4. 兵七进一 卒7进1
5. 马八进七 马8进7
6. 炮八平九 车9平8
7. 车九平八 士4进5
8. 仕四进五 象3进5`,
  },
  {
    id: 'archive-modern-zhao-jiang-cup',
    category: 'modern',
    title: '赵鑫鑫 vs 蒋川 · 五七炮进三兵对屏风马',
    event: '碧桂园杯全国冠军邀请赛',
    redName: '赵鑫鑫',
    blackName: '蒋川',
    result: 'black',
    resultLabel: '黑胜',
    openingName: '五七炮进三兵对屏风马',
    pgnText: `[Event "碧桂园杯全国冠军邀请赛"]
[Red "赵鑫鑫"]
[Black "蒋川"]
[Result "0-1"]

1. 炮二平五 马8进7
2. 马二进三 车9平8
3. 车一平二 卒7进1
4. 兵三进一 马2进3
5. 炮八平七 象3进5
6. 马八进九 卒3进1
7. 车九平八 炮8平9
8. 车二进四 车1平2`,
  },
  // ── 古谱名局 ──
  {
    id: 'archive-ancient-juzhongmi-01',
    category: 'ancient',
    title: '橘中秘 · 顺炮直车破横车',
    event: '明·朱晋桢《橘中秘》',
    redName: '橘中秘·先手',
    blackName: '橘中秘·后手',
    result: 'red',
    resultLabel: '红胜',
    openingName: '顺炮直车对横车',
    pgnText: `[Event "明·朱晋桢《橘中秘》"]
[Red "橘中秘·先手"]
[Black "橘中秘·后手"]
[Result "1-0"]

1. 炮二平五 炮8平5
2. 马二进三 马8进7
3. 车一平二 车9进1
4. 车二进六 车9平4
5. 车二平三 车4进5
6. 马八进七 马2进3
7. 兵七进一 卒3进1
8. 车九平八 车1平2`,
  },
  {
    id: 'archive-ancient-meihuapu-01',
    category: 'ancient',
    title: '梅花谱 · 屏风马破当头炮',
    event: '清·王再越《梅花谱》',
    redName: '当头炮·先手',
    blackName: '梅花谱·后手',
    result: 'black',
    resultLabel: '黑胜',
    openingName: '屏风马平炮兑车',
    pgnText: `[Event "清·王再越《梅花谱》"]
[Red "当头炮·先手"]
[Black "梅花谱·后手"]
[Result "0-1"]

1. 炮二平五 马8进7
2. 马二进三 卒7进1
3. 车一平二 车9平8
4. 车二进六 马2进3
5. 兵七进一 炮8平9
6. 车二平三 炮9退1
7. 兵五进一 象3进5
8. 马八进七 炮9平7`,
  },
  {
    id: 'archive-ancient-juzhongmi-02',
    category: 'ancient',
    title: '橘中秘 · 列手炮急攻阵',
    event: '明·朱晋桢《橘中秘》',
    redName: '橘中秘·先手',
    blackName: '橘中秘·后手',
    result: 'red',
    resultLabel: '红胜',
    openingName: '大列手炮',
    pgnText: `[Event "明·朱晋桢《橘中秘》"]
[Red "橘中秘·先手"]
[Black "橘中秘·后手"]
[Result "1-0"]

1. 炮二平五 炮2平5
2. 马二进三 马2进3
3. 车一平二 车1平2
4. 兵七进一 卒7进1
5. 车二进六 马8进7
6. 马八进七 车9平8
7. 车二平三 炮8平9`,
  },
  {
    id: 'archive-ancient-fanyang-01',
    category: 'ancient',
    title: '反梅花谱 · 当头炮直车破反宫马',
    event: '清·巴吉人《反梅花谱》',
    redName: '反梅花·先手',
    blackName: '反宫马·后手',
    result: 'red',
    resultLabel: '红胜',
    openingName: '中炮对反宫马',
    pgnText: `[Event "清·巴吉人《反梅花谱》"]
[Red "反梅花·先手"]
[Black "反宫马·后手"]
[Result "1-0"]

1. 炮二平五 马2进3
2. 马二进三 炮8平6
3. 车一平二 马8进7
4. 兵七进一 卒7进1
5. 马八进七 车9平8
6. 车二进六 象3进5
7. 车九平八 士4进5`,
  },
];
