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

let sharedNoiseBuffer: AudioBuffer | null = null;

function getWoodNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
  try {
    if (!sharedNoiseBuffer || sharedNoiseBuffer.sampleRate !== ctx.sampleRate) {
      const length = Math.floor(ctx.sampleRate * 0.045);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.22));
      }
      sharedNoiseBuffer = buffer;
    }
    return sharedNoiseBuffer;
  } catch {
    return null;
  }
}

export function playWoodClackSound(
  row: number,
  col: number,
  options: { isCapture?: boolean; isCheck?: boolean; enabled?: boolean } = {}
) {
  if (options.enabled === false) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  // 计算距盘心 (4.5, 4) 的归一化径向距离
  const dist = Math.hypot(row - 4.5, col - 4) / 6.02;
  const baseFreq = 166 + dist * 96; // 盘心 ~166Hz 温润空腔共鸣 -> 边廓 ~262Hz 实木刚音

  const triggerHit = (startTime: number, freq: number, gainPeak: number, heavy = false) => {
    // 1. 紫檀/黄杨木纹瞬态敲击噪波层
    const noiseBuf = getWoodNoiseBuffer(ctx);
    if (noiseBuf) {
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      const noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = 'bandpass';
      noiseFilter.frequency.setValueAtTime(heavy ? 1150 : 1480, startTime);
      noiseFilter.Q.setValueAtTime(1.8, startTime);
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.001, startTime);
      noiseGain.gain.linearRampToValueAtTime(heavy ? gainPeak * 0.95 : gainPeak * 0.55, startTime + 0.002);
      noiseGain.gain.exponentialRampToValueAtTime(0.0008, startTime + (heavy ? 0.036 : 0.024));
      noiseSrc.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      noiseGain.connect(ctx.destination);
      noiseSrc.start(startTime);
    }

    // 2. 棋盘共鸣腔木质基音
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq * (heavy ? 1.6 : 1.42), startTime);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.68, startTime + (heavy ? 0.075 : 0.062));

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq * 2.1, startTime);
    filter.Q.setValueAtTime(2.6, startTime);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0008, startTime + (heavy ? 0.095 : 0.08));

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(startTime);
    osc.stop(startTime + 0.1);
  };

  if (options.isCapture) {
    // 吃子重手拍棋：双木脆击 + 厚重瞬态
    triggerHit(now, baseFreq * 1.15, 0.27, true);
    triggerHit(now + 0.044, baseFreq * 0.88, 0.21, true);
  } else {
    triggerHit(now, baseFreq, 0.21, false);
  }

  if (options.isCheck) {
    // 将军低音铜锣微鸣 + 醒目清音
    const gong = ctx.createOscillator();
    const gongGain = ctx.createGain();
    gong.type = 'triangle';
    gong.frequency.setValueAtTime(220, now + 0.03);
    gong.frequency.exponentialRampToValueAtTime(196, now + 0.34);
    gongGain.gain.setValueAtTime(0.001, now + 0.03);
    gongGain.gain.linearRampToValueAtTime(0.11, now + 0.045);
    gongGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.36);
    gong.connect(gongGain);
    gongGain.connect(ctx.destination);
    gong.start(now + 0.03);
    gong.stop(now + 0.38);

    const chime = ctx.createOscillator();
    const chimeGain = ctx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(660, now + 0.05);
    chime.frequency.exponentialRampToValueAtTime(880, now + 0.16);
    chimeGain.gain.setValueAtTime(0.001, now + 0.05);
    chimeGain.gain.linearRampToValueAtTime(0.09, now + 0.07);
    chimeGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.28);
    chime.connect(chimeGain);
    chimeGain.connect(ctx.destination);
    chime.start(now + 0.05);
    chime.stop(now + 0.3);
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

export function playCheckmateFanfareSound(enabled = true) {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;

  // 1. 沉重战鼓与震盘低音冲击
  const drumOsc = ctx.createOscillator();
  const drumGain = ctx.createGain();
  drumOsc.type = 'triangle';
  drumOsc.frequency.setValueAtTime(126, now);
  drumOsc.frequency.exponentialRampToValueAtTime(42, now + 0.34);
  drumGain.gain.setValueAtTime(0.001, now);
  drumGain.gain.linearRampToValueAtTime(0.32, now + 0.012);
  drumGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.42);
  drumOsc.connect(drumGain);
  drumGain.connect(ctx.destination);
  drumOsc.start(now);
  drumOsc.stop(now + 0.44);

  // 2. 飞白剑气扫掠余韵
  const slashOsc = ctx.createOscillator();
  const slashGain = ctx.createGain();
  const slashFilter = ctx.createBiquadFilter();
  slashOsc.type = 'sawtooth';
  slashOsc.frequency.setValueAtTime(420, now + 0.04);
  slashOsc.frequency.exponentialRampToValueAtTime(1280, now + 0.19);
  slashFilter.type = 'bandpass';
  slashFilter.frequency.setValueAtTime(980, now + 0.04);
  slashFilter.Q.setValueAtTime(3.2, now + 0.04);
  slashGain.gain.setValueAtTime(0.001, now + 0.04);
  slashGain.gain.linearRampToValueAtTime(0.08, now + 0.08);
  slashGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.25);
  slashOsc.connect(slashFilter);
  slashFilter.connect(slashGain);
  slashGain.connect(ctx.destination);
  slashOsc.start(now + 0.04);
  slashOsc.stop(now + 0.27);

  // 3. 古风五声金石终局凯旋和弦 (C5 - G5 - C6 - E6)
  const notes = [
    { freq: 523.25, delay: 0.14, peak: 0.11, dur: 0.52 },
    { freq: 783.99, delay: 0.21, peak: 0.1, dur: 0.56 },
    { freq: 1046.5, delay: 0.29, peak: 0.12, dur: 0.72 },
    { freq: 1318.5, delay: 0.37, peak: 0.085, dur: 0.78 },
  ];
  for (const n of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(n.freq, now + n.delay);
    gain.gain.setValueAtTime(0.001, now + n.delay);
    gain.gain.linearRampToValueAtTime(n.peak, now + n.delay + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + n.delay + n.dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + n.delay);
    osc.stop(now + n.delay + n.dur + 0.02);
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


