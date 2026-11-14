// 空间物理木纹声学合成引擎 (Web Audio API)
// 区分盘心空腔共鸣 (低沉温润) 与边廓实木刚音 (清脆)，支持吃子双木交击与将军提示音

let sharedAudioCtx: AudioContext | null = null;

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
  const baseFreq = 172 + dist * 98; // 盘心 ~172Hz 共鸣 -> 边廓 ~270Hz 实木刚音

  const triggerHit = (startTime: number, freq: number, gainPeak: number) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq * 1.45, startTime);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.72, startTime + 0.065);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq * 2.1, startTime);
    filter.Q.setValueAtTime(2.6, startTime);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0008, startTime + 0.085);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(startTime);
    osc.stop(startTime + 0.09);
  };

  if (options.isCapture) {
    triggerHit(now, baseFreq * 1.12, 0.24);
    triggerHit(now + 0.042, baseFreq * 0.92, 0.19);
  } else {
    triggerHit(now, baseFreq, 0.22);
  }

  if (options.isCheck) {
    const chime = ctx.createOscillator();
    const chimeGain = ctx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(660, now + 0.05);
    chime.frequency.exponentialRampToValueAtTime(880, now + 0.16);
    chimeGain.gain.setValueAtTime(0.001, now + 0.05);
    chimeGain.gain.linearRampToValueAtTime(0.09, now + 0.07);
    chimeGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.26);
    chime.connect(chimeGain);
    chimeGain.connect(ctx.destination);
    chime.start(now + 0.05);
    chime.stop(now + 0.28);
  }
}

export function playInvalidTapSound(enabled = true) {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(140, now);
  osc.frequency.exponentialRampToValueAtTime(95, now + 0.07);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.11, now + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.08);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.09);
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
}

export function triggerHapticFeedback(
  kind: 'move' | 'capture' | 'check' | 'mate' | 'invalid',
  enabled = true
) {
  if (!enabled || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    if (kind === 'move') navigator.vibrate(12);
    else if (kind === 'capture') navigator.vibrate([16, 28, 16]);
    else if (kind === 'check') navigator.vibrate([22, 32, 22]);
    else if (kind === 'mate') navigator.vibrate([36, 40, 56, 38, 84]);
    else navigator.vibrate([8, 22, 8]);
  } catch {
    // ignore unsupported vibration environments
  }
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

