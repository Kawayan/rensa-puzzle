// Web Audio API による効果音。
// すべての音は1本のバス(音量 → コンプレッサー)を通り、連鎖で音が重なっても割れない。

import {
  clearTier,
  MILESTONE_CHAIN_INTERVAL,
  SOUND_MATCH_ATTACK_S,
  SOUND_MATCH_DECAY_S,
  SOUND_MATCH_GAIN,
  SOUND_MATCH_NOTE_DELAY_S,
  SOUND_MATCH_PITCH_RISE,
  SOUND_VANISH_FREQ_HI,
  SOUND_VANISH_FREQ_LO,
  SOUND_VANISH_GAIN,
  SOUND_VANISH_SWEEP_S,
} from "./constants.js";
import { VOLUME_STEPS, settings } from "./settings.js";

let ctx: AudioContext | null = null;
let bus: GainNode | null = null;
let gameOverBuffer: AudioBuffer | null = null;
let loadingGameOver = false;
const resultSounds = new Set<AudioScheduledSourceNode>();

export function audioContext(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: "interactive" });
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;
    comp.attack.value = 0.002;
    comp.release.value = 0.12;
    bus = ctx.createGain();
    bus.connect(comp).connect(ctx.destination);
    applySeVolume();
  }
  if (ctx.state !== "running") void ctx.resume();
  return ctx;
}

// ユーザー操作の中で呼び、以後の音を遅れなく鳴らせるようにする
export function unlockAudio(): void {
  const c = audioContext();
  // タイトルで操作音を鳴らすと、ゲーム開始前に AudioContext が作られている。
  if (!gameOverBuffer && !loadingGameOver) void loadGameOver(c);
}

async function loadGameOver(c: AudioContext): Promise<void> {
  loadingGameOver = true;
  try {
    const res = await fetch("sounds/gameover.mp3");
    if (res.ok) gameOverBuffer = await c.decodeAudioData(await res.arrayBuffer());
  } catch {
    // 今回は合成音を使い、次にゲームを始めた時に再試行する。
  } finally {
    loadingGameOver = false;
  }
}

export function applySeVolume(): void {
  if (bus) bus.gain.value = settings.seVolume / VOLUME_STEPS;
}

interface Tone {
  hz: number;
  to?: number;         // 終わりの高さ(省略時は一定)
  at?: number;         // 鳴らし始めるまでの遅れ(秒)
  dur: number;
  gain: number;
  attack?: number;
  type?: OscillatorType;
  result?: boolean;
}

function tone({ hz, to, at = 0, dur, gain, attack = 0.004, type = "sine", result }: Tone): void {
  if (settings.seVolume === 0) return;
  const c = audioContext();
  const t = c.currentTime + at;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(hz, t);
  if (to !== undefined) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  osc.connect(g).connect(bus!);
  osc.start(t);
  osc.stop(t + dur + 0.02);
  if (result) trackResultSound(osc);
}

// ---- 操作 ----
export const playGrab = (): void => tone({ hz: 520, to: 680, dur: 0.05, gain: 0.07 });
export const playDrop = (): void => tone({ hz: 360, to: 240, dur: 0.06, gain: 0.07 });
export const playUi = (): void => tone({ hz: 620, to: 820, dur: 0.07, gain: 0.08, type: "triangle" });

// 入れ替え音。つながった枚数が増えるほど高くなり、あと何枚かが耳で分かる
const SWAP_SCALE = [392, 440, 523, 659, 784];
let lastSwapAt = 0;
export function playSwap(linked: number): void {
  const now = performance.now();
  if (now - lastSwapAt < 28) return;
  lastSwapAt = now;
  tone({ hz: SWAP_SCALE[Math.min(linked, SWAP_SCALE.length) - 1]!, dur: 0.055, gain: 0.06, type: "triangle" });
}

// ---- 進行 ----
// 5個以上つながった時: 明るいアルペジオ。
// MILESTONE_CHAIN_INTERVAL チェーンごとに和音と音色を切り替え、tier内は最大30%の音程上昇に抑える。
const MATCH_TIERS: { freqs: readonly number[]; type: OscillatorType }[] = [
  { freqs: [523, 659, 784], type: "triangle" }, // C major  (やわらかい)
  { freqs: [349, 440, 523], type: "sine" },     // F major  (まろやか・低め)
  { freqs: [392, 494, 587], type: "triangle" }, // G major  (明るい)
  { freqs: [440, 554, 659], type: "sine" },     // A major  (きらびやか)
];
export function playMatch(chain: number): void {
  const tier = MATCH_TIERS[Math.floor(chain / MILESTONE_CHAIN_INTERVAL) % MATCH_TIERS.length]!;
  const pitch = 1 + ((chain % MILESTONE_CHAIN_INTERVAL) / MILESTONE_CHAIN_INTERVAL) * SOUND_MATCH_PITCH_RISE;
  tier.freqs.forEach((hz, i) => {
    tone({
      hz: hz * pitch,
      at: i * SOUND_MATCH_NOTE_DELAY_S,
      dur: SOUND_MATCH_DECAY_S,
      gain: SOUND_MATCH_GAIN,
      attack: SOUND_MATCH_ATTACK_S,
      type: tier.type,
    });
  });
}

// パネル消失時: 高音から低音へのすっきりしたスウィープに、泡のはじける音を添える。
// 連鎖が伸びると全体の音程が上がり、重なる和音も厚くなる
const VANISH_VOICES: readonly { pitch: number; chord: readonly number[]; gain: number }[] = [
  { pitch: 1, chord: [], gain: 0 },
  { pitch: 2 ** (2 / 12), chord: [7, 12], gain: 0.055 },
  { pitch: 2 ** (4 / 12), chord: [0, 7, 12], gain: 0.054 },
  { pitch: 2 ** (7 / 12), chord: [0, 4, 7, 12], gain: 0.049 },
];
export function playVanish(count: number, chain: number): void {
  const tier = clearTier(chain);
  const { pitch, chord, gain } = VANISH_VOICES[tier]!;
  tone({
    hz: SOUND_VANISH_FREQ_HI * pitch,
    to: SOUND_VANISH_FREQ_LO * pitch,
    dur: SOUND_VANISH_SWEEP_S,
    gain: SOUND_VANISH_GAIN,
    type: tier >= 2 ? "triangle" : "sine",
  });
  chord.forEach((semitones, i) => {
    tone({
      hz: 440 * pitch * 2 ** (semitones / 12),
      at: 0.035 + i * 0.039,
      dur: 0.22 + tier * 0.025,
      gain,
      attack: 0.012,
      type: i === 0 && tier >= 2 ? "triangle" : "sine",
    });
  });
  for (let i = 0; i < Math.min(6, Math.ceil(count / 2)); i++) {
    const hz = 900 + Math.random() * 900;
    tone({ hz, to: hz * 1.7, at: 0.02 + Math.random() * 0.14, dur: 0.035, gain: 0.05 });
  }
}

export const playLand = (): void => tone({ hz: 150, to: 70, dur: 0.07, gain: 0.12 });

export function playMilestone(): void {
  [523, 659, 784, 1047, 1319].forEach((hz, i) =>
    tone({ hz, at: i * 0.06, dur: 0.4, gain: 0.13, type: "triangle" }));
}

// 残り時間が少ない時の鼓動
export function playHeartbeat(): void {
  tone({ hz: 95, to: 55, dur: 0.12, gain: 0.3 });
  tone({ hz: 80, to: 48, at: 0.14, dur: 0.12, gain: 0.2 });
}

export const playCount = (): void => tone({ hz: 440, dur: 0.12, gain: 0.12, type: "triangle" });

export function playStart(): void {
  tone({ hz: 523, dur: 0.14, gain: 0.13, type: "triangle" });
  tone({ hz: 784, at: 0.08, dur: 0.3, gain: 0.15, type: "triangle" });
}

// 結果画面を離れる時、まだ鳴り始めていない自己ベスト更新音も止める。
function trackResultSound(src: AudioScheduledSourceNode): void {
  resultSounds.add(src);
  src.onended = () => { resultSounds.delete(src); };
}

export function stopResultSounds(): void {
  for (const src of resultSounds) src.stop();
  resultSounds.clear();
}

export function playGameOver(): void {
  if (settings.seVolume === 0) return;
  const c = audioContext();
  if (gameOverBuffer) {
    const src = c.createBufferSource();
    src.buffer = gameOverBuffer;
    src.connect(bus!);
    src.start();
    trackResultSound(src);
  } else {
    [392, 330, 262].forEach((hz, i) =>
      tone({ hz, at: i * 0.18, dur: 0.4, gain: 0.16, type: "triangle", result: true }));
  }
}

export function playRecord(): void {
  [659, 784, 1047, 784, 1047, 1319].forEach((hz, i) =>
    tone({ hz, at: i * 0.09, dur: 0.3, gain: 0.12, type: "triangle", result: true }));
}
