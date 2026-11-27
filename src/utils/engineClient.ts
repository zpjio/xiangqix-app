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
import { detectTacticalMotifs } from './tacticalMotifs';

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
  if (ply >= 56) return 'endgame';
  const boardPart = fen.trim().split(/\s+/)[0] || '';
  let majorAttackers = 0;
  for (let i = 0; i < boardPart.length; i++) {
    const ch = boardPart[i];
    if (ch === 'R' || ch === 'r' || ch === 'N' || ch === 'n' || ch === 'C' || ch === 'c') {
      majorAttackers++;
    }
  }
  if (majorAttackers <= 5) return 'endgame';
  return 'middlegame';
}

function buildCoachComment(params: {
  prevFen: string;
  playedIccs: string;
  bestMoveIccs?: string | null;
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
  const {
    prevFen,
    playedIccs,
    bestMoveIccs,
    quality,
    loss,
    beforeSide,
    afterSide,
    isCheck,
    hasCaptured,
    phase,
    bestNot,
    notation,
  } = params;
  const phaseZh = phase === 'opening' ? '开局' : phase === 'middlegame' ? '中局' : '残局';
  const bestLabel = bestNot ? `「${bestNot}」` : '引擎首选';

  const playedMotifs = detectTacticalMotifs(prevFen, playedIccs);
  const missedMotifs =
    bestMoveIccs && bestMoveIccs !== playedIccs ? detectTacticalMotifs(prevFen, bestMoveIccs) : [];

  if (quality === 'brilliant') {
    if (playedMotifs.length > 0) {
      return `${phaseZh}妙手「${playedMotifs[0].name}」！走出「${notation}」${playedMotifs[0].summary}。`;
    }
    if (afterSide >= 15000) return `${phaseZh}杀招果断，走出「${notation}」直取胜势！`;
    if (isCheck) return `精妙将击！借照将先手压制对方阵型，步调紧凑。`;
    if (hasCaptured) return `犀利弃换夺势，把握住${phaseZh}核心咽喉要点。`;
    return `${phaseZh}思路精准，走法与深度算路首选完全契合。`;
  }
  if (quality === 'good') {
    if (playedMotifs.length > 0) {
      return `${phaseZh}走出「${playedMotifs[0].name}」好棋，${playedMotifs[0].summary}。`;
    }
    return `${phaseZh}着法稳健有力，有效巩固子力协调与空间先手。`;
  }
  if (quality === 'neutral') {
    return `${phaseZh}平稳过渡，基本维持盘面均衡态势。`;
  }
  if (quality === 'inaccuracy') {
    if (missedMotifs.length > 0) {
      return `略显缓手（约损 ${(Math.max(30, loss) / 100).toFixed(1)} 兵），错过了${bestLabel}的「${missedMotifs[0].name}」先手。`;
    }
    return `略显缓手（约损 ${(Math.max(30, loss) / 100).toFixed(1)} 兵），若改走${bestLabel}可更积极争先。`;
  }
  if (quality === 'mistake') {
    if (missedMotifs.length > 0) {
      return `${phaseZh}失着（损 ${(loss / 100).toFixed(1)} 兵）！此处正着${bestLabel}可施展「${missedMotifs[0].name}」：${missedMotifs[0].summary}。`;
    }
    return `${phaseZh}失着，出让约 ${(loss / 100).toFixed(1)} 兵先手；改走${bestLabel}可保持主动或化解威胁。`;
  }

  // blunder
  if (beforeSide >= 18000 && afterSide < 18000) {
    if (missedMotifs.length > 0) {
      return `错失「${missedMotifs[0].name}」速胜良机！此处走${bestLabel}即可一锤定音。`;
    }
    return `错失速胜/绝杀良机！此处走${bestLabel}即可一锤定音。`;
  }
  if (beforeSide > -300 && afterSide <= -2200) {
    return `严重失算送出绝杀危局，必须改走${bestLabel}力挽狂澜。`;
  }
  if (missedMotifs.length > 0) {
    return `大漏着（损 ${(loss / 100).toFixed(1)} 兵）！漏看${bestLabel}「${missedMotifs[0].name}」手段，导致盘面急转直下。`;
  }
  if (loss >= 700) {
    return `大漏着！此步导致重子受攻或白丢主力（损 ${(loss / 100).toFixed(1)} 兵），正着应走${bestLabel}。`;
  }
  return `关键转折漏着（亏损 ${(loss / 100).toFixed(1)} 兵），推荐${bestLabel}稳住局势。`;
}

interface QueuedAnalyzeJob {
  fen: string;
  maxDepth: number;
  timeLimitMs: number;
  multiPv: number;
  cacheKey: string;
  resolve: (res: EngineEvaluation) => void;
  reject: (err: unknown) => void;
}

class XiangqiEngineClient {
  private worker: Worker | null = null;
  private reqCounter = 1;
  private evalCache = new Map<string, EngineEvaluation>();
  private analyzeInFlight = false;
  private latestQueuedAnalyze: QueuedAnalyzeJob | null = null;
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
        this.analyzeInFlight = false;
        if (this.latestQueuedAnalyze) {
          this.latestQueuedAnalyze.reject(err);
          this.latestQueuedAnalyze = null;
        }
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

  private dispatchAnalyzeJob(job: QueuedAnalyzeJob): void {
    const cached = this.evalCache.get(job.cacheKey);
    if (cached) {
      job.resolve({ ...cached, fen: job.fen });
      this.pumpNextAnalyze();
      return;
    }

    this.analyzeInFlight = true;
    const worker = this.ensureWorker();
    const requestId = this.reqCounter++;

    this.pending.set(requestId, {
      resolve: (data: unknown) => {
        this.analyzeInFlight = false;
        const raw = (data as { result: WorkerAnalysisRaw }).result;
        const pvs: PvLine[] = raw.pvs.map((pv) => ({
          rank: pv.rank,
          scoreCp: pv.scoreCp,
          winRateRed: pv.winRateRed,
          movesIccs: pv.movesIccs,
          movesNotation: this.formatPvToChinese(job.fen, pv.movesIccs),
        }));

        const evaluation: EngineEvaluation = {
          fen: raw.fen,
          depth: raw.depth,
          nodes: raw.nodes,
          timeMs: raw.timeMs,
          scoreCp: raw.scoreCp,
          winRateRed: raw.winRateRed,
          bestMoveIccs: raw.bestMoveIccs,
          bestMoveNotation: this.formatIccsToChinese(job.fen, raw.bestMoveIccs),
          threatMoveIccs: raw.threatMoveIccs,
          threatMoveNotation: this.formatIccsToChinese(job.fen, raw.threatMoveIccs),
          pvs,
          mateIn: raw.mateIn ?? null,
        };

        if (this.evalCache.size >= 192) {
          const oldestKey = this.evalCache.keys().next().value;
          if (oldestKey) this.evalCache.delete(oldestKey);
        }
        this.evalCache.set(job.cacheKey, evaluation);
        job.resolve(evaluation);
        this.pumpNextAnalyze();
      },
      reject: (err: unknown) => {
        this.analyzeInFlight = false;
        job.reject(err);
        this.pumpNextAnalyze();
      },
    });

    worker.postMessage({
      type: 'analyze',
      requestId,
      fen: job.fen,
      maxDepth: job.maxDepth,
      timeLimitMs: job.timeLimitMs,
      multiPv: job.multiPv,
    });
  }

  private pumpNextAnalyze(): void {
    if (this.analyzeInFlight || !this.latestQueuedAnalyze) return;
    const nextJob = this.latestQueuedAnalyze;
    this.latestQueuedAnalyze = null;
    this.dispatchAnalyzeJob(nextJob);
  }

  async analyze(
    fen: string,
    options: { maxDepth?: number; timeLimitMs?: number; multiPv?: number } = {}
  ): Promise<EngineEvaluation> {
    const maxDepth = options.maxDepth ?? 5;
    const multiPv = options.multiPv ?? 3;
    const timeLimitMs = options.timeLimitMs ?? 360;
    const posKey = fen.split(' ').slice(0, 2).join(' ');
    const cacheKey = `${posKey}|${maxDepth}|${multiPv}`;
    const cached = this.evalCache.get(cacheKey);
    if (cached) {
      return { ...cached, fen };
    }

    return new Promise<EngineEvaluation>((resolve, reject) => {
      const job: QueuedAnalyzeJob = {
        fen,
        maxDepth,
        timeLimitMs,
        multiPv,
        cacheKey,
        resolve,
        reject,
      };

      if (!this.analyzeInFlight) {
        this.dispatchAnalyzeJob(job);
      } else {
        // Preempt any stale intermediate analyze request so rapid ply scrubbing stays lag-free
        if (this.latestQueuedAnalyze) {
          this.latestQueuedAnalyze.reject(new DOMException('Superseded by newer position', 'AbortError'));
        }
        this.latestQueuedAnalyze = job;
      }
    });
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
        prevFen,
        playedIccs: m.iccs,
        bestMoveIccs: before.bestMoveIccs,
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
