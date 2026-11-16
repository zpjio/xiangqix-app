import {
  Camp,
  DifficultyLevel,
  EngineEvaluation,
  GamePhase,
  MistakePuzzleItem,
  MoveQuality,
  MoveRecord,
  PvLine,
} from '../types/xiangqi';
import { applyMoveOnBoard, formatChineseMove, iccsToCoords, parseFen } from './xiangqiRules';

interface WorkerAnalysisRaw {
  fen: string;
  depth: number;
  nodes: number;
  timeMs: number;
  scoreCp: number;
  winRateRed: number;
  bestMoveIccs: string | null;
  threatMoveIccs: string | null;
  pvs: { rank: number; scoreCp: number; winRateRed: number; movesIccs: string[] }[];
  mateIn?: number | null;
}

function classifyGamePhase(fen: string, ply: number): GamePhase {
  if (ply <= 16) return 'opening';
  const { pieces } = parseFen(fen);
  const majorAttackers = pieces.filter(
    (p) => p.type === 'rook' || p.type === 'horse' || p.type === 'cannon'
  ).length;
  if (majorAttackers <= 5 || ply >= 56) return 'endgame';
  return 'middlegame';
}

function buildCoachComment(params: {
  quality: MoveQuality;
  loss: number;
  beforeSide: number;
  afterSide: number;
  isCheck: boolean;
  hasCaptured: boolean;
  phase: GamePhase;
  bestNot?: string;
  notation: string;
}): string {
  const { quality, loss, beforeSide, afterSide, isCheck, hasCaptured, phase, bestNot, notation } = params;
  const phaseZh = phase === 'opening' ? '开局' : phase === 'middlegame' ? '中局' : '残局';
  const bestLabel = bestNot ? `「${bestNot}」` : '引擎首选';

  if (quality === 'brilliant') {
    if (afterSide >= 15000) return `${phaseZh}杀招果断，走出「${notation}」直取胜势！`;
    if (isCheck) return `精妙将击！借照将先手压制对方阵型，步调紧凑。`;
    if (hasCaptured) return `犀利弃换夺势，把握住${phaseZh}核心咽喉要点。`;
    return `${phaseZh}思路精准，走法与本地引擎首选完全契合。`;
  }
  if (quality === 'good') {
    return `${phaseZh}着法稳健有力，有效巩固子力协调与空间先手。`;
  }
  if (quality === 'neutral') {
    return `${phaseZh}平稳过渡，基本维持盘面均衡态势。`;
  }
  if (quality === 'inaccuracy') {
    return `略显缓手（约损 ${(Math.max(30, loss) / 100).toFixed(1)} 兵），若改走${bestLabel}可更积极争先。`;
  }
  if (quality === 'mistake') {
    return `${phaseZh}失着，出让约 ${(loss / 100).toFixed(1)} 兵先手；改走${bestLabel}可保持主动或化解威胁。`;
  }

  // blunder
  if (beforeSide >= 18000 && afterSide < 18000) {
    return `错失速胜/绝杀良机！此处走${bestLabel}即可一锤定音。`;
  }
  if (beforeSide > -300 && afterSide <= -2200) {
    return `严重失算送出绝杀危局，必须改走${bestLabel}力挽狂澜。`;
  }
  if (loss >= 700) {
    return `大漏着！此步导致重子受攻或白丢主力（损 ${(loss / 100).toFixed(1)} 兵），正着应走${bestLabel}。`;
  }
  return `关键转折漏着（亏损 ${(loss / 100).toFixed(1)} 兵），推荐${bestLabel}稳住局势。`;
}

class XiangqiEngineClient {
  private worker: Worker | null = null;
  private reqCounter = 1;
  private evalCache = new Map<string, EngineEvaluation>();
  private pending = new Map<
    number,
    {
      resolve: (data: unknown) => void;
      reject: (err: unknown) => void;
      onProgress?: (completed: number, total: number) => void;
    }
  >();

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('../workers/engineWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent) => {
        const msg = e.data;
        if (!msg || !msg.requestId) return;
        const entry = this.pending.get(msg.requestId);
        if (!entry) return;

        if (msg.type === 'reviewProgress') {
          entry.onProgress?.(msg.completed, msg.total);
          return;
        }
        this.pending.delete(msg.requestId);
        entry.resolve(msg);
      };
      this.worker.onerror = (err) => {
        for (const entry of this.pending.values()) {
          entry.reject(err);
        }
        this.pending.clear();
      };
    }
    return this.worker;
  }

  private formatIccsToChinese(fen: string, iccs: string | null): string | null {
    if (!iccs) return null;
    const coords = iccsToCoords(iccs);
    if (!coords) return iccs;
    const { board } = parseFen(fen);
    return formatChineseMove(board, coords.fromRow, coords.fromCol, coords.toRow, coords.toCol);
  }

  private formatPvToChinese(fen: string, movesIccs: string[]): string[] {
    let { board } = parseFen(fen);
    const out: string[] = [];
    for (const iccs of movesIccs) {
      const coords = iccsToCoords(iccs);
      if (!coords) break;
      const p = board[coords.fromRow][coords.fromCol];
      if (!p) break;
      out.push(formatChineseMove(board, coords.fromRow, coords.fromCol, coords.toRow, coords.toCol));
      board = applyMoveOnBoard(board, coords.fromRow, coords.fromCol, coords.toRow, coords.toCol).nextBoard;
    }
    return out;
  }

  async analyze(
    fen: string,
    options: { maxDepth?: number; timeLimitMs?: number; multiPv?: number } = {}
  ): Promise<EngineEvaluation> {
    const maxDepth = options.maxDepth ?? 4;
    const multiPv = options.multiPv ?? 3;
    const posKey = fen.split(' ').slice(0, 2).join(' ');
    const cacheKey = `${posKey}|${maxDepth}|${multiPv}`;
    const cached = this.evalCache.get(cacheKey);
    if (cached) {
      return { ...cached, fen };
    }

    const worker = this.ensureWorker();
    const requestId = this.reqCounter++;

    const rawMsg = (await new Promise<unknown>((resolve, reject) => {
      this.pending.set(requestId, { resolve, reject });
      worker.postMessage({
        type: 'analyze',
        requestId,
        fen,
        maxDepth,
        timeLimitMs: options.timeLimitMs ?? 380,
        multiPv,
      });
    })) as { result: WorkerAnalysisRaw };

    const raw = rawMsg.result;
    const pvs: PvLine[] = raw.pvs.map((pv) => ({
      rank: pv.rank,
      scoreCp: pv.scoreCp,
      winRateRed: pv.winRateRed,
      movesIccs: pv.movesIccs,
      movesNotation: this.formatPvToChinese(fen, pv.movesIccs),
    }));

    const evaluation: EngineEvaluation = {
      fen: raw.fen,
      depth: raw.depth,
      nodes: raw.nodes,
      timeMs: raw.timeMs,
      scoreCp: raw.scoreCp,
      winRateRed: raw.winRateRed,
      bestMoveIccs: raw.bestMoveIccs,
      bestMoveNotation: this.formatIccsToChinese(fen, raw.bestMoveIccs),
      threatMoveIccs: raw.threatMoveIccs,
      threatMoveNotation: this.formatIccsToChinese(fen, raw.threatMoveIccs),
      pvs,
      mateIn: raw.mateIn ?? null,
    };

    if (this.evalCache.size >= 160) {
      const oldestKey = this.evalCache.keys().next().value;
      if (oldestKey) this.evalCache.delete(oldestKey);
    }
    this.evalCache.set(cacheKey, evaluation);

    return evaluation;
  }

  async pickBotMove(
    fen: string,
    difficulty: DifficultyLevel,
    recentFens: string[] = []
  ): Promise<{ iccs: string | null; scoreCp: number; fromBook?: boolean }> {
    const worker = this.ensureWorker();
    const requestId = this.reqCounter++;
    const msg = (await new Promise<unknown>((resolve, reject) => {
      this.pending.set(requestId, { resolve, reject });
      worker.postMessage({ type: 'playMove', requestId, fen, difficulty, recentFens });
    })) as { iccs: string | null; scoreCp: number; fromBook?: boolean };
    return { iccs: msg.iccs, scoreCp: msg.scoreCp, fromBook: !!msg.fromBook };
  }

  async reviewGame(
    baseFen: string,
    moves: MoveRecord[],
    onProgress?: (completed: number, total: number) => void
  ): Promise<MoveRecord[]> {
    const worker = this.ensureWorker();
    const requestId = this.reqCounter++;
    const fens = [baseFen, ...moves.map((m) => m.fenAfter)];

    const msg = (await new Promise<unknown>((resolve, reject) => {
      this.pending.set(requestId, { resolve, reject, onProgress });
      worker.postMessage({ type: 'reviewGame', requestId, fens });
    })) as {
      results: { plyIndex: number; scoreCp: number; winRateRed: number; bestMoveIccs: string | null }[];
    };

    const evals = msg.results;
    return moves.map((m, idx) => {
      const before = evals[idx];
      const after = evals[idx + 1];
      const beforeSide = m.camp === 'red' ? before.scoreCp : -before.scoreCp;
      const afterSide = m.camp === 'red' ? after.scoreCp : -after.scoreCp;
      const loss = beforeSide - afterSide;

      let quality: MoveQuality = 'neutral';
      if (m.iccs === before.bestMoveIccs) {
        quality = loss <= 5 && afterSide > beforeSide - 10 ? 'brilliant' : 'good';
      } else if (loss <= 25) {
        quality = 'good';
      } else if (loss <= 70) {
        quality = 'neutral';
      } else if (loss <= 150) {
        quality = 'inaccuracy';
      } else if (loss <= 320) {
        quality = 'mistake';
      } else {
        quality = 'blunder';
      }

      const prevFen = idx === 0 ? baseFen : moves[idx - 1].fenAfter;
      const bestNot = this.formatIccsToChinese(prevFen, before.bestMoveIccs) || undefined;
      const phase = classifyGamePhase(prevFen, m.ply);
      const coachComment = buildCoachComment({
        quality,
        loss,
        beforeSide,
        afterSide,
        isCheck: m.isCheck,
        hasCaptured: !!m.captured,
        phase,
        bestNot,
        notation: m.notation,
      });

      return {
        ...m,
        evalAfter: after.scoreCp,
        winRateRed: after.winRateRed,
        quality,
        deltaCp: -loss,
        bestMoveIccs: before.bestMoveIccs || undefined,
        bestMoveNotation: bestNot,
        phase,
        coachComment,
      };
    });
  }
}

export function computePhaseAccuracy(moves: MoveRecord[], camp?: Camp): {
  opening: number | null;
  middlegame: number | null;
  endgame: number | null;
} {
  const reviewed = moves.filter((m) => m.quality !== undefined && (!camp || m.camp === camp));
  const calc = (list: MoveRecord[]) => {
    if (list.length === 0) return null;
    const avgLoss =
      list.reduce((acc, m) => acc + Math.min(350, Math.max(0, -(m.deltaCp ?? 0))), 0) / list.length;
    return Math.max(25, Math.min(99, Math.round(100 - avgLoss * 0.22)));
  };
  return {
    opening: calc(reviewed.filter((m) => (m.phase || (m.ply <= 16 ? 'opening' : 'middlegame')) === 'opening')),
    middlegame: calc(reviewed.filter((m) => (m.phase || 'middlegame') === 'middlegame')),
    endgame: calc(reviewed.filter((m) => m.phase === 'endgame')),
  };
}

export function extractMistakeCandidates(
  baseFen: string,
  moves: MoveRecord[],
  gameTitle: string,
  focusCamp?: Camp
): MistakePuzzleItem[] {
  const items: MistakePuzzleItem[] = [];
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    if (focusCamp && m.camp !== focusCamp) continue;
    if (m.quality !== 'mistake' && m.quality !== 'blunder') continue;
    if (!m.bestMoveIccs || m.bestMoveIccs === m.iccs) continue;
    const prevFen = i === 0 ? baseFen : moves[i - 1].fenAfter;
    items.push({
      id: `err-${prevFen.split(' ')[0].slice(0, 18)}-${m.ply}-${m.iccs}`,
      title: `${gameTitle} · 第${m.ply}手`,
      createdAt: Date.now(),
      fen: prevFen,
      camp: m.camp,
      ply: m.ply,
      badMoveIccs: m.iccs,
      badMoveNotation: m.notation,
      bestMoveIccs: m.bestMoveIccs,
      bestMoveNotation: m.bestMoveNotation || m.bestMoveIccs,
      lossCp: Math.max(150, -(m.deltaCp ?? 0)),
      coachComment: m.coachComment,
      solved: false,
    });
  }
  return items;
}

export const engineClient = new XiangqiEngineClient();
