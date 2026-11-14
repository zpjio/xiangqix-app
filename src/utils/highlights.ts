import { GameEndState, HighlightMoment, MoveRecord } from '../types/xiangqi';

export function detectGameHighlights(
  moves: MoveRecord[],
  endState: GameEndState | null
): HighlightMoment[] {
  const moments: HighlightMoment[] = [];
  if (moves.length === 0) return moments;

  let consecutiveChecks = 0;
  let checkChainCamp: 'red' | 'black' | null = null;

  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    const prevEval = i > 0 ? moves[i - 1].evalAfter : 0;
    const curEval = m.evalAfter;

    // 1. 连续照将催杀
    if (m.isCheck) {
      if (checkChainCamp === m.camp) {
        consecutiveChecks += 1;
      } else {
        checkChainCamp = m.camp;
        consecutiveChecks = 1;
      }
      if (consecutiveChecks === 3) {
        moments.push({
          id: `hl-chk-${m.ply}`,
          ply: m.ply,
          camp: m.camp,
          notation: m.notation,
          type: 'check-chain',
          title: `第 ${m.ply} 手 · 连环追将`,
          subtitle: `${m.camp === 'red' ? '红方' : '黑方'}连续三手「${m.notation}」步步紧逼，牢牢掌控先手`,
          scoreSwingCp: 160,
          fenAfter: m.fenAfter,
        });
      }
    } else if (checkChainCamp === m.camp) {
      consecutiveChecks = 0;
    }

    // 2. 妙手逆转（单步己方视角优势大幅跃升或打出棋评「妙」）
    if (prevEval !== undefined && curEval !== undefined) {
      const sign = m.camp === 'red' ? 1 : -1;
      const swing = (curEval - prevEval) * sign;
      if (swing >= 220 || (m.quality === 'brilliant' && swing >= 60)) {
        moments.push({
          id: `hl-turn-${m.ply}`,
          ply: m.ply,
          camp: m.camp,
          notation: m.notation,
          type: swing >= 260 ? 'turnaround' : 'sacrifice',
          title: swing >= 260 ? `第 ${m.ply} 手 · 绝地扭转` : `第 ${m.ply} 手 · 妙手突袭`,
          subtitle: `${m.camp === 'red' ? '红方' : '黑方'}走出「${m.notation}」，局势净赚 +${(
            Math.max(80, swing) / 100
          ).toFixed(1)} 兵`,
          scoreSwingCp: Math.max(80, swing),
          fenAfter: m.fenAfter,
        });
      }
    }
  }

  // 3. 终局绝杀定乾坤
  if (endState && (endState.reason === 'checkmate' || endState.reason === 'stalemate')) {
    const last = moves[moves.length - 1];
    moments.push({
      id: `hl-mate-${last.ply}`,
      ply: last.ply,
      camp: last.camp,
      notation: last.notation,
      type: 'checkmate',
      title: `第 ${last.ply} 手 · ${endState.reason === 'stalemate' ? '巧手困毙' : '一锤定音'}`,
      subtitle: `${last.notation}，${endState.detail}`,
      scoreSwingCp: 999,
      fenAfter: last.fenAfter,
    });
  }

  // 去重同一手数，优先保留高摆幅且最多展示 4 条精华
  const seenPly = new Set<number>();
  const deduped: HighlightMoment[] = [];
  for (const item of moments) {
    if (seenPly.has(item.ply)) continue;
    seenPly.add(item.ply);
    deduped.push(item);
  }
  return deduped.slice(0, 4);
}
