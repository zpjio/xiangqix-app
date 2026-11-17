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

export function unlockAudioContext() {
  if (typeof window === 'undefined') return;
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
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

function normalizeSpokenNotation(notation: string): string {
  // 让中文语音合成把“将/帥/車/馬/炮”念得地道自然
  return notation
    .replace(/馬/g, '马')
    .replace(/傌/g, '马')
    .replace(/車/g, '车')
    .replace(/俥/g, '车')
    .replace(/砲/g, '炮')
    .replace(/帥/g, '帅')
    .replace(/將/g, '将');
}

export function speakXiangqiMove(
  notation: string,
  options: { isCapture?: boolean; isCheck?: boolean; isMate?: boolean; enabled?: boolean } = {}
) {
  if (options.enabled === false) return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();

    let spoken = normalizeSpokenNotation(notation);
    if (options.isMate) {
      spoken = `${spoken}，绝杀！`;
    } else if (options.isCheck) {
      spoken = `${spoken}，将军！`;
    } else if (options.isCapture) {
      spoken = `${spoken}，吃`;
    }

    const utter = new SpeechSynthesisUtterance(spoken);
    utter.lang = 'zh-CN';
    utter.rate = 1.15;
    utter.pitch = 1.02;
    utter.volume = 0.85;
    const voices = synth.getVoices();
    const zhVoice = voices.find((v) => v.lang.startsWith('zh')) || null;
    if (zhVoice) utter.voice = zhVoice;
    synth.speak(utter);
  } catch {
    // ignore unsupported speech environments
  }
}

export function speakCustomPhrase(phrase: string, enabled = true) {
  if (!enabled) return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const utter = new SpeechSynthesisUtterance(phrase);
    utter.lang = 'zh-CN';
    utter.rate = 1.08;
    utter.volume = 0.85;
    const voices = synth.getVoices();
    const zhVoice = voices.find((v) => v.lang.startsWith('zh')) || null;
    if (zhVoice) utter.voice = zhVoice;
    synth.speak(utter);
  } catch {
    // ignore
  }
}

