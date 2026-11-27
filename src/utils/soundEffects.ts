// 空间物理木纹声学合成引擎 (Web Audio API)
// 区分盘心空腔共鸣 (低沉温润) 与边廓实木刚音 (清脆)，支持吃子双木交击与将军提示音

import { triggerCrossPlatformHaptic } from './platformBridge';

let sharedAudioCtx: AudioContext | null = null;
let wechatAudioUnlockBound = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

type WoodSoundVariant = 'zitan-dense' | 'boxwood-warm' | 'huali-crisp' | 'ebony-deep';
export type CombatSoundType = 'capture' | 'check' | 'checkmate';

const WOOD_VARIANTS: {
  id: WoodSoundVariant;
  label: string;
  pitchMultiplier: number;
  harmonicRatio: number;
  noiseFreq: number;
  noiseQ: number;
}[] = [
  {
    id: 'zitan-dense',
    label: '小叶紫檀 · 沉穆金石音',
    pitchMultiplier: 0.94,
    harmonicRatio: 2.38,
    noiseFreq: 1650,
    noiseQ: 4.2,
  },
  {
    id: 'boxwood-warm',
    label: '温润黄杨 · 醇厚木质音',
    pitchMultiplier: 1.0,
    harmonicRatio: 2.12,
    noiseFreq: 1380,
    noiseQ: 3.1,
  },
  {
    id: 'huali-crisp',
    label: '黄花梨木 · 清越激越音',
    pitchMultiplier: 1.09,
    harmonicRatio: 2.65,
    noiseFreq: 2150,
    noiseQ: 5.0,
  },
  {
    id: 'ebony-deep',
    label: '千年乌木 · 浑厚低回音',
    pitchMultiplier: 0.87,
    harmonicRatio: 1.92,
    noiseFreq: 1180,
    noiseQ: 3.6,
  },
];

function createSpatialOutput(ctx: AudioContext, col: number, panStrength: number, now: number): AudioNode {
  const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  if (panner) {
    const clampedPan = Math.max(-1, Math.min(1, ((col - 4) / 4) * panStrength));
    panner.pan.setValueAtTime(clampedPan, now);
    panner.connect(ctx.destination);
    return panner;
  }
  return ctx.destination;
}

/** 提子离案时的轻柔木纹微响（与 xiangqix-craft 声学引擎对齐） */
export function playPieceLiftSound(row = 4.5, col = 4, enabled = true) {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const outputNode = createSpatialOutput(ctx, col, 0.35, now);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const base = 320 + ((Math.abs(row - 4.5) + Math.abs(col - 4)) / 8.5) * 60;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.18, now + 0.032);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
    osc.connect(gain);
    gain.connect(outputNode);
    osc.start(now);
    osc.stop(now + 0.038);
  } catch {
    // Ignore audio context restriction errors
  }
}

/** 合成空间木纹落子声学效果（支持盘心空腔共鸣 vs 边框刚度、双子交击与立体声像） */
export function playWoodClackSound(
  row: number,
  col: number,
  options: { isCapture?: boolean; isCheck?: boolean; enabled?: boolean; variant?: WoodSoundVariant } = {}
) {
  if (options.enabled === false) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const isCapture = Boolean(options.isCapture);
  const normRow = (row - 4.5) / 4.5;
  const normCol = (col - 4) / 4;
  const normDist = Math.min(1, Math.hypot(normRow, normCol) / Math.SQRT2);
  const centerProximity = 1 - normDist;
  const chosenVariant = options.variant
    ? WOOD_VARIANTS.find((v) => v.id === options.variant) || WOOD_VARIANTS[0]
    : WOOD_VARIANTS[Math.floor(Math.random() * WOOD_VARIANTS.length)];

  const microJitter = 0.955 + Math.random() * 0.09;
  const spatialBaseFreq = 275 - centerProximity * 100;
  const baseFreq = Math.round(
    spatialBaseFreq * chosenVariant.pitchMultiplier * microJitter * (isCapture ? 0.92 : 1)
  );
  const decaySec = (0.072 + centerProximity * 0.058) * (isCapture ? 1.15 : 1);

  try {
    const now = ctx.currentTime;
    const outputNode = createSpatialOutput(ctx, col, 0.55, now);

    const triggerWoodStrike = (
      startTime: number,
      freq: number,
      duration: number,
      gainPeak: number,
      stiffnessBoost: number
    ) => {
      const bodyOsc = ctx.createOscillator();
      const bodyGain = ctx.createGain();
      bodyOsc.type = 'triangle';
      bodyOsc.frequency.setValueAtTime(freq, startTime);
      bodyOsc.frequency.exponentialRampToValueAtTime(freq * 0.34, startTime + duration);
      bodyGain.gain.setValueAtTime(0.001, startTime);
      bodyGain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.003);
      bodyGain.gain.exponentialRampToValueAtTime(0.0008, startTime + duration);
      bodyOsc.connect(bodyGain);
      bodyGain.connect(outputNode);
      bodyOsc.start(startTime);
      bodyOsc.stop(startTime + duration + 0.01);

      const overtoneOsc = ctx.createOscillator();
      const overtoneGain = ctx.createGain();
      overtoneOsc.type = 'sine';
      const overtoneFreq = freq * chosenVariant.harmonicRatio * (1 + stiffnessBoost * 0.15);
      overtoneOsc.frequency.setValueAtTime(overtoneFreq, startTime);
      overtoneOsc.frequency.exponentialRampToValueAtTime(overtoneFreq * 0.48, startTime + duration * 0.55);
      const overtonePeak = gainPeak * (0.28 + stiffnessBoost * 0.32);
      overtoneGain.gain.setValueAtTime(0.001, startTime);
      overtoneGain.gain.linearRampToValueAtTime(overtonePeak, startTime + 0.002);
      overtoneGain.gain.exponentialRampToValueAtTime(0.0008, startTime + duration * 0.55);
      overtoneOsc.connect(overtoneGain);
      overtoneGain.connect(outputNode);
      overtoneOsc.start(startTime);
      overtoneOsc.stop(startTime + duration * 0.6);

      const bufferSize = Math.floor(ctx.sampleRate * 0.024);
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.28));
      }
      const noiseSource = ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;
      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.setValueAtTime(
        chosenVariant.noiseFreq * (0.9 + stiffnessBoost * 0.35) * microJitter,
        startTime
      );
      bandpass.Q.setValueAtTime(chosenVariant.noiseQ, startTime);
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(gainPeak * (0.42 + stiffnessBoost * 0.25), startTime);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.022);
      noiseSource.connect(bandpass);
      bandpass.connect(noiseGain);
      noiseGain.connect(outputNode);
      noiseSource.start(startTime);
    };

    if (isCapture) {
      triggerWoodStrike(now, baseFreq * 1.48, 0.048, 0.26, 0.85);
      triggerWoodStrike(now + 0.018, baseFreq, decaySec, 0.38, normDist);
    } else {
      triggerWoodStrike(now, baseFreq, decaySec, 0.28, normDist);
    }

    if (options.isCheck) {
      playCombatLayer(ctx, 'check', col);
    } else if (isCapture) {
      playCombatLayer(ctx, 'capture', col);
    }
  } catch {
    // Ignore audio context restriction errors
  }
}

function playCombatLayer(ctx: AudioContext, type: CombatSoundType, col: number) {
  const now = ctx.currentTime;
  const outputNode = createSpatialOutput(ctx, col, 0.42, now);

  if (type === 'capture') {
    const snapOsc = ctx.createOscillator();
    const snapGain = ctx.createGain();
    snapOsc.type = 'triangle';
    snapOsc.frequency.setValueAtTime(1180, now + 0.012);
    snapOsc.frequency.exponentialRampToValueAtTime(420, now + 0.085);
    snapGain.gain.setValueAtTime(0.001, now + 0.012);
    snapGain.gain.linearRampToValueAtTime(0.14, now + 0.016);
    snapGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.09);
    snapOsc.connect(snapGain);
    snapGain.connect(outputNode);
    snapOsc.start(now + 0.012);
    snapOsc.stop(now + 0.095);
  } else if (type === 'check') {
    // 将军 · 金石惊弦（紧促拨弦 + 清越铜磬泛音）
    const pluckOsc = ctx.createOscillator();
    const pluckGain = ctx.createGain();
    pluckOsc.type = 'sawtooth';
    const pluckFilter = ctx.createBiquadFilter();
    pluckFilter.type = 'lowpass';
    pluckFilter.frequency.setValueAtTime(2200, now + 0.02);
    pluckFilter.frequency.exponentialRampToValueAtTime(520, now + 0.45);
    pluckOsc.frequency.setValueAtTime(311.13, now + 0.02);
    pluckOsc.frequency.exponentialRampToValueAtTime(293.66, now + 0.09);
    pluckGain.gain.setValueAtTime(0.001, now + 0.02);
    pluckGain.gain.linearRampToValueAtTime(0.13, now + 0.026);
    pluckGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.48);
    pluckOsc.connect(pluckFilter);
    pluckFilter.connect(pluckGain);
    pluckGain.connect(outputNode);
    pluckOsc.start(now + 0.02);
    pluckOsc.stop(now + 0.5);

    const chimePartials = [
      { freq: 587.33, peak: 0.14, decay: 0.72 },
      { freq: 587.33 * 1.498, peak: 0.09, decay: 0.54 },
      { freq: 587.33 * 2.756, peak: 0.045, decay: 0.34 },
    ];
    for (const p of chimePartials) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.freq, now + 0.03);
      gain.gain.setValueAtTime(0.001, now + 0.03);
      gain.gain.linearRampToValueAtTime(p.peak, now + 0.038);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.03 + p.decay);
      osc.connect(gain);
      gain.connect(outputNode);
      osc.start(now + 0.03);
      osc.stop(now + 0.05 + p.decay);
    }
  } else if (type === 'checkmate') {
    // 绝杀 · 古锣定鼎（青铜古锣低频金属谐波 + 宫徵庄重和鸣）
    const gongPartials: { freq: number; peak: number; decay: number; type: OscillatorType }[] = [
      { freq: 130.81, peak: 0.22, decay: 1.55, type: 'sine' },
      { freq: 196.0, peak: 0.14, decay: 1.32, type: 'triangle' },
      { freq: 130.81 * 2.14, peak: 0.095, decay: 1.05, type: 'sine' },
      { freq: 130.81 * 2.91, peak: 0.06, decay: 0.85, type: 'sine' },
      { freq: 130.81 * 3.74, peak: 0.04, decay: 0.65, type: 'sine' },
      { freq: 523.25, peak: 0.08, decay: 1.15, type: 'sine' },
    ];
    for (const p of gongPartials) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = p.type;
      osc.frequency.setValueAtTime(p.freq * 1.015, now + 0.025);
      osc.frequency.exponentialRampToValueAtTime(p.freq, now + 0.16);
      gain.gain.setValueAtTime(0.001, now + 0.025);
      gain.gain.linearRampToValueAtTime(p.peak, now + 0.045);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.04 + p.decay);
      osc.connect(gain);
      gain.connect(outputNode);
      osc.start(now + 0.025);
      osc.stop(now + 0.08 + p.decay);
    }

    const washLen = Math.floor(ctx.sampleRate * 0.45);
    const washBuf = ctx.createBuffer(1, washLen, ctx.sampleRate);
    const washData = washBuf.getChannelData(0);
    for (let i = 0; i < washLen; i++) {
      washData[i] = (Math.random() * 2 - 1) * Math.exp(-i / (washLen * 0.34));
    }
    const washSrc = ctx.createBufferSource();
    washSrc.buffer = washBuf;
    const washFilter = ctx.createBiquadFilter();
    washFilter.type = 'bandpass';
    washFilter.frequency.setValueAtTime(840, now + 0.03);
    washFilter.Q.setValueAtTime(2.6, now + 0.03);
    const washGain = ctx.createGain();
    washGain.gain.setValueAtTime(0.001, now + 0.03);
    washGain.gain.linearRampToValueAtTime(0.11, now + 0.06);
    washGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.48);
    washSrc.connect(washFilter);
    washFilter.connect(washGain);
    washGain.connect(outputNode);
    washSrc.start(now + 0.03);
  }
}

export function playCombatSound(
  type: CombatSoundType,
  opts: { row?: number; col?: number; enabled?: boolean } = {}
) {
  if (opts.enabled === false) return;
  const row = opts.row ?? 4.5;
  const col = opts.col ?? 4;
  playWoodClackSound(row, col, {
    isCapture: type === 'capture' || type === 'checkmate',
    isCheck: false,
    enabled: true,
  });
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    if (type !== 'capture') {
      playCombatLayer(ctx, type, col);
    }
  } catch {
    // Ignore
  }
}

export function playStreakChimeSound(streak: number, enabled = true) {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
  const base = scale[Math.min(scale.length - 1, Math.max(0, (streak - 1) % scale.length))];

  [base, base * 1.25].forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = now + idx * 0.075;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(0.11, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.3);
  });
}

export function playGuidedSuccessSound(enabled = true) {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  [587.33, 880].forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = now + idx * 0.08;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(0.1, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.26);
  });
}

export function playInvalidTapSound(enabled = true) {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(132, now);
  osc.frequency.exponentialRampToValueAtTime(84, now + 0.08);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.12, now + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.09);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.1);
}

export function playClockWarningTickSound(enabled = true) {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(920, now);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.05, now + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.045);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.05);
}

export function playCheckmateFanfareSound(enabled = true, col = 4) {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    playCombatLayer(ctx, 'checkmate', col);
  } catch {
    // Ignore
  }
}

// --- 中文象棋着法语音播报引擎（抗截断、防吞音、防 GC 回收与队列自愈） ---
interface QueuedSpeechItem {
  text: string;
  rate: number;
  pitch: number;
  volume: number;
  allowVoiceFallback: boolean;
}

const MAX_SPEECH_QUEUE_LENGTH = 2;
const CANCEL_SPEAK_DELAY_MS = 60;
const INTER_MOVE_GAP_MS = 45;

let cachedSpeechVoices: SpeechSynthesisVoice[] = [];
let voicesListenerBound = false;
let speechQueue: QueuedSpeechItem[] = [];
let activeUtterance: SpeechSynthesisUtterance | null = null;
const retainedUtterances = new Set<SpeechSynthesisUtterance>();
let speechWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
let speechDispatchTimer: ReturnType<typeof setTimeout> | null = null;
let iosSpeechPrimed = false;

function getSpeechSynthesisSafe(): SpeechSynthesis | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
    return null;
  }
  try {
    return window.speechSynthesis || null;
  } catch {
    return null;
  }
}

function refreshSpeechVoices(): SpeechSynthesisVoice[] {
  const synth = getSpeechSynthesisSafe();
  if (!synth) return [];
  try {
    const list = synth.getVoices();
    if (list && list.length > 0) {
      cachedSpeechVoices = list;
    }
  } catch {
    // ignore
  }
  return cachedSpeechVoices;
}

function ensureVoicesListenerBound() {
  const synth = getSpeechSynthesisSafe();
  if (!synth || voicesListenerBound) return;
  voicesListenerBound = true;
  refreshSpeechVoices();
  try {
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', () => {
        refreshSpeechVoices();
      });
    } else if ('onvoiceschanged' in synth) {
      const prev = synth.onvoiceschanged;
      synth.onvoiceschanged = (ev) => {
        refreshSpeechVoices();
        if (typeof prev === 'function') prev.call(synth, ev);
      };
    }
  } catch {
    // ignore
  }
}

function isZhCnLang(lang: string): boolean {
  const norm = lang.toLowerCase().replace(/_/g, '-');
  return norm === 'zh-cn' || norm === 'zh-hans' || norm === 'zh-hans-cn' || norm === 'cmn-hans-cn';
}

function isAnyChineseVoice(v: SpeechSynthesisVoice): boolean {
  const norm = (v.lang || '').toLowerCase().replace(/_/g, '-');
  if (norm.startsWith('zh') || norm.startsWith('cmn')) return true;
  return /chinese|mandarin|中文|普通话|國語|国语/i.test(v.name || '');
}

function scoreMandarinVoice(v: SpeechSynthesisVoice): number {
  const norm = (v.lang || '').toLowerCase().replace(/_/g, '-');
  const name = (v.name || '').toLowerCase();
  let score = 0;

  if (isZhCnLang(norm)) {
    score += 100;
  } else if (norm === 'zh' || norm.startsWith('zh-sg') || norm.startsWith('cmn')) {
    score += 75;
  } else if (norm.startsWith('zh-tw')) {
    score += 60;
  } else if (norm.startsWith('zh-hk') || norm.startsWith('zh-yue')) {
    score += 35;
  } else if (isAnyChineseVoice(v)) {
    score += 30;
  } else {
    return -1;
  }

  // 优先本地离线语音，避免云端语音在弱网/iframe 下静默卡死
  if (v.localService) {
    score += 40;
  }
  if (v.default) {
    score += 8;
  }
  if (/tingting|ting-ting|xiaoxiao|yunxi|yunyang|huihui|yaoyao|kangkang|yunjian|sinji|meijia|普通话|mandarin/i.test(name)) {
    score += 15;
  }
  // 排除明显偏趣味/非标准人声
  if (/whisper|novelty|bells|zarvox|trinoids/i.test(name)) {
    score -= 50;
  }
  return score;
}

function selectPreferredMandarinVoice(): SpeechSynthesisVoice | null {
  ensureVoicesListenerBound();
  const voices = refreshSpeechVoices();
  if (!voices.length) return null;

  let bestVoice: SpeechSynthesisVoice | null = null;
  let bestScore = -1;
  for (const v of voices) {
    const sc = scoreMandarinVoice(v);
    if (sc > bestScore) {
      bestScore = sc;
      bestVoice = v;
    }
  }
  return bestScore >= 0 ? bestVoice : null;
}

function clearSpeechTimers() {
  if (speechWatchdogTimer !== null) {
    clearTimeout(speechWatchdogTimer);
    speechWatchdogTimer = null;
  }
  if (speechDispatchTimer !== null) {
    clearTimeout(speechDispatchTimer);
    speechDispatchTimer = null;
  }
}

function finishActiveUtterance(utter: SpeechSynthesisUtterance, shouldContinueQueue: boolean) {
  if (activeUtterance !== utter) {
    retainedUtterances.delete(utter);
    return;
  }
  if (speechWatchdogTimer !== null) {
    clearTimeout(speechWatchdogTimer);
    speechWatchdogTimer = null;
  }
  activeUtterance = null;
  retainedUtterances.delete(utter);
  if (shouldContinueQueue && speechQueue.length > 0) {
    speechDispatchTimer = setTimeout(() => {
      speechDispatchTimer = null;
      dispatchNextSpeech();
    }, INTER_MOVE_GAP_MS);
  }
}

function dispatchNextSpeech() {
  const synth = getSpeechSynthesisSafe();
  if (!synth) {
    speechQueue = [];
    return;
  }
  if (activeUtterance || speechQueue.length === 0) return;

  // 若浏览器残留挂起的 speaking 状态但内部并无活跃任务，先复位并延迟 60ms 防止 Chromium 吞音
  if (synth.speaking || synth.pending) {
    try {
      synth.cancel();
    } catch {
      // ignore
    }
    if (speechDispatchTimer !== null) clearTimeout(speechDispatchTimer);
    speechDispatchTimer = setTimeout(() => {
      speechDispatchTimer = null;
      dispatchNextSpeech();
    }, CANCEL_SPEAK_DELAY_MS);
    return;
  }

  const nextItem = speechQueue.shift();
  if (!nextItem) return;

  try {
    if (synth.paused) {
      synth.resume();
    }

    const utter = new SpeechSynthesisUtterance(nextItem.text);
    utter.lang = 'zh-CN';
    utter.rate = nextItem.rate;
    utter.pitch = nextItem.pitch;
    utter.volume = nextItem.volume;

    const chosenVoice = nextItem.allowVoiceFallback ? selectPreferredMandarinVoice() : null;
    if (chosenVoice) {
      utter.voice = chosenVoice;
      utter.lang = chosenVoice.lang || 'zh-CN';
    }

    activeUtterance = utter;
    retainedUtterances.add(utter);

    let hasStarted = false;
    let startProbeTimer: ReturnType<typeof setTimeout> | null = null;
    const clearStartProbe = () => {
      if (startProbeTimer !== null) {
        clearTimeout(startProbeTimer);
        startProbeTimer = null;
      }
    };

    utter.onstart = () => {
      hasStarted = true;
      clearStartProbe();
    };

    // 若选中的是非本地云端语音（如受限网络下的云端 TTS），2 秒内仍未触发 onstart 则自动降级为系统默认本地语音重播
    if (nextItem.allowVoiceFallback && chosenVoice && !chosenVoice.localService) {
      startProbeTimer = setTimeout(() => {
        startProbeTimer = null;
        if (activeUtterance !== utter || hasStarted) return;
        utter.onstart = null;
        utter.onend = null;
        utter.onerror = null;
        speechQueue.unshift({ ...nextItem, allowVoiceFallback: false });
        try {
          synth.cancel();
        } catch {
          // ignore
        }
        finishActiveUtterance(utter, true);
      }, 2000);
    }

    const watchdogMs = Math.max(4500, Math.min(9000, nextItem.text.length * 420 + 2600));
    speechWatchdogTimer = setTimeout(() => {
      clearStartProbe();
      if (activeUtterance !== utter) return;
      utter.onstart = null;
      utter.onend = null;
      utter.onerror = null;
      try {
        synth.cancel();
      } catch {
        // ignore
      }
      finishActiveUtterance(utter, true);
    }, watchdogMs);

    utter.onend = () => {
      clearStartProbe();
      finishActiveUtterance(utter, true);
    };

    utter.onerror = (ev) => {
      clearStartProbe();
      const errCode = (ev as SpeechSynthesisErrorEvent | undefined)?.error;
      // 云端语音偶发网络/合成失败时，自动降级为系统默认中文语音重播一次
      if (
        nextItem.allowVoiceFallback &&
        chosenVoice &&
        !chosenVoice.localService &&
        errCode !== 'interrupted' &&
        errCode !== 'canceled'
      ) {
        speechQueue.unshift({ ...nextItem, allowVoiceFallback: false });
      }
      finishActiveUtterance(utter, errCode !== 'interrupted' && errCode !== 'canceled');
    };

    synth.speak(utter);
    if (synth.paused) {
      synth.resume();
    }
  } catch {
    activeUtterance = null;
    if (speechQueue.length > 0) {
      speechDispatchTimer = setTimeout(() => {
        speechDispatchTimer = null;
        dispatchNextSpeech();
      }, CANCEL_SPEAK_DELAY_MS);
    }
  }
}

if (typeof window !== 'undefined') {
  ensureVoicesListenerBound();
}

function enqueueSpeech(
  text: string,
  options: { rate?: number; pitch?: number; volume?: number; interrupt?: boolean } = {}
): boolean {
  const cleaned = text.trim();
  if (!cleaned) return false;
  const synth = getSpeechSynthesisSafe();
  if (!synth) return false;

  ensureVoicesListenerBound();

  const item: QueuedSpeechItem = {
    text: cleaned,
    rate: options.rate ?? 1.08,
    pitch: options.pitch ?? 1.02,
    volume: options.volume ?? 0.95,
    allowVoiceFallback: true,
  };

  if (options.interrupt) {
    clearSpeechTimers();
    speechQueue = [item];
    if (activeUtterance) {
      activeUtterance.onend = null;
      activeUtterance.onerror = null;
      retainedUtterances.delete(activeUtterance);
      activeUtterance = null;
    }
    const needsCancel = synth.speaking || synth.pending || synth.paused;
    if (needsCancel) {
      try {
        synth.cancel();
      } catch {
        // ignore
      }
      speechDispatchTimer = setTimeout(() => {
        speechDispatchTimer = null;
        dispatchNextSpeech();
      }, CANCEL_SPEAK_DELAY_MS);
    } else {
      dispatchNextSpeech();
    }
    return true;
  }

  speechQueue.push(item);
  // 限制积压队列长度：保留最近 2 手（刚好容纳“玩家落子 + AI 应手”顺畅连播，快速拉动进度条时自动跳过陈旧播报）
  if (speechQueue.length > MAX_SPEECH_QUEUE_LENGTH) {
    speechQueue = speechQueue.slice(-MAX_SPEECH_QUEUE_LENGTH);
  }

  if (!activeUtterance && speechDispatchTimer === null) {
    dispatchNextSpeech();
  }
  return true;
}

export function stopSpeech() {
  clearSpeechTimers();
  speechQueue = [];
  if (activeUtterance) {
    activeUtterance.onend = null;
    activeUtterance.onerror = null;
    retainedUtterances.delete(activeUtterance);
    activeUtterance = null;
  }
  const synth = getSpeechSynthesisSafe();
  if (synth && (synth.speaking || synth.pending || synth.paused)) {
    try {
      synth.cancel();
    } catch {
      // ignore
    }
  }
}

export function getSpeechSupportStatus(): {
  supported: boolean;
  hasChineseVoice: boolean;
  voiceCount: number;
  voiceName?: string;
} {
  const synth = getSpeechSynthesisSafe();
  if (!synth) {
    return { supported: false, hasChineseVoice: false, voiceCount: 0 };
  }
  ensureVoicesListenerBound();
  const voices = refreshSpeechVoices();
  const preferred = selectPreferredMandarinVoice();
  return {
    supported: true,
    hasChineseVoice: Boolean(preferred),
    voiceCount: voices.length,
    voiceName: preferred?.name,
  };
}

export function unlockAudioContext() {
  if (typeof window === 'undefined') return;
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }

  // 同步预热语音合成列表，并在 iOS Safari 首次手势时静默解锁 SpeechSynthesis
  const synth = getSpeechSynthesisSafe();
  if (synth) {
    ensureVoicesListenerBound();
    try {
      if (synth.paused) {
        synth.resume();
      }
      const isIosLike =
        typeof navigator !== 'undefined' &&
        (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
          (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
      if (isIosLike && !iosSpeechPrimed && !synth.speaking && !synth.pending && !activeUtterance) {
        iosSpeechPrimed = true;
        const primer = new SpeechSynthesisUtterance(' ');
        primer.lang = 'zh-CN';
        primer.volume = 0;
        primer.rate = 2;
        synth.speak(primer);
      }
    } catch {
      // ignore
    }
  }

  if (!wechatAudioUnlockBound && typeof document !== 'undefined') {
    wechatAudioUnlockBound = true;
    document.addEventListener(
      'WeixinJSBridgeReady',
      () => {
        const c = getAudioContext();
        if (c && c.state === 'suspended') {
          c.resume().catch(() => {});
        }
        ensureVoicesListenerBound();
      },
      { once: true }
    );
  }
}

export function triggerHapticFeedback(
  kind: 'move' | 'capture' | 'check' | 'mate' | 'invalid',
  enabled = true
) {
  if (!enabled) return;
  triggerCrossPlatformHaptic(kind);
}

const DIGIT_TO_ZH: Record<string, string> = {
  '1': '一',
  '2': '二',
  '3': '三',
  '4': '四',
  '5': '五',
  '6': '六',
  '7': '七',
  '8': '八',
  '9': '九',
  '１': '一',
  '２': '二',
  '３': '三',
  '４': '四',
  '５': '五',
  '６': '六',
  '７': '七',
  '８': '八',
  '９': '九',
};

export function normalizeSpokenNotation(notation: string): string {
  // 让中文语音合成把黑方阿拉伯数字、繁简棋子与象棋“车(jū)”读音念得地道清晰
  return notation
    .trim()
    .replace(/[1-9１-９]/g, (d) => DIGIT_TO_ZH[d] || d)
    .replace(/[馬傌]/g, '马')
    .replace(/[車俥车]/g, '居')
    .replace(/[砲]/g, '炮')
    .replace(/帥/g, '帅')
    .replace(/將/g, '将')
    .replace(/仕/g, '士')
    .replace(/進/g, '进')
    .replace(/後/g, '后')
    .replace(/\s+/g, '');
}

export function speakXiangqiMove(
  notation: string,
  options: {
    isCapture?: boolean;
    isCheck?: boolean;
    isMate?: boolean;
    enabled?: boolean;
    interrupt?: boolean;
  } = {}
) {
  if (options.enabled === false) return;
  const normalized = normalizeSpokenNotation(notation);
  if (!normalized) return;

  let spoken = normalized;
  if (options.isMate) {
    spoken = `${spoken}，绝杀！`;
  } else if (options.isCheck) {
    spoken = `${spoken}，将军！`;
  } else if (options.isCapture) {
    spoken = `${spoken}，吃`;
  }

  enqueueSpeech(spoken, {
    rate: 1.08,
    pitch: 1.02,
    volume: 0.95,
    interrupt: Boolean(options.interrupt),
  });
}

export function speakCustomPhrase(
  phrase: string,
  enabled = true,
  options: { interrupt?: boolean } = {}
) {
  if (!enabled) return;
  enqueueSpeech(phrase, {
    rate: 1.05,
    pitch: 1.0,
    volume: 0.95,
    interrupt: Boolean(options.interrupt),
  });
}

export function testVoiceAnnouncement(): { ok: boolean; status: ReturnType<typeof getSpeechSupportStatus> } {
  unlockAudioContext();
  const status = getSpeechSupportStatus();
  if (!status.supported) {
    return { ok: false, status };
  }
  const ok = enqueueSpeech('炮二平五，将军！', {
    rate: 1.06,
    pitch: 1.02,
    volume: 1.0,
    interrupt: true,
  });
  return { ok, status };
}


