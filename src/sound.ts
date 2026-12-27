// 効果音は短い素材を再利用し、Web Audio の時計で重ねる。BGM は別系統。
import { clearTier } from "./constants.js";
import { VOLUME_STEPS, settings } from "./settings.js";
import { SAMPLE_RATE, synthesize } from "./timbres.js";
import type { Sample } from "./timbres.js";

let ctx: AudioContext | null = null;
let bus: DynamicsCompressorNode;
let volume: GainNode;
let gameOverBuffer: AudioBuffer | null = null;
let loadingGameOver = false;
const buffers = new Map<string, AudioBuffer>();

type Group = "game" | "milestone" | "ui" | "preview" | "result";
interface Voice {
  source: AudioBufferSourceNode;
  level: GainNode;
  group: Group;
}

const voices = new Set<Voice>();
const MAX_VOICES = 32;

export function audioContext(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: "interactive" });
    bus = ctx.createDynamicsCompressor();
    bus.threshold.value = -13;
    bus.knee.value = 10;
    bus.ratio.value = 8;
    bus.attack.value = 0.002;
    bus.release.value = 0.135;
    volume = ctx.createGain();
    volume.gain.value = seLevel();
    bus.connect(volume).connect(ctx.destination);
  }
  if (ctx.state !== "running") void ctx.resume();
  return ctx;
}

// コンプレッサーの後で音量を調整し、小音量でも強弱を保つ。
const seLevel = (): number => 0.78 * settings.seVolume / VOLUME_STEPS;

export function applySeVolume(): void {
  if (!ctx) return;
  volume.gain.setTargetAtTime(seLevel(), ctx.currentTime, 0.005);
  if (settings.seVolume === 0) stopSounds();
}

function bufferFor(c: AudioContext, name: Sample): AudioBuffer {
  const key = name === "pulse" ? name : settings.seTheme + "/" + name;
  let buffer = buffers.get(key);
  if (!buffer) {
    const wave = synthesize(settings.seTheme, name);
    buffer = c.createBuffer(1, wave.length, SAMPLE_RATE);
    buffer.getChannelData(0).set(wave);
    buffers.set(key, buffer);
  }
  return buffer;
}

export function unlockAudio(): void {
  const c = audioContext();
  // カウント音はすぐ鳴らし、残りの素材は開始演出中に1フレームずつ準備する。
  if (settings.seVolume > 0) {
    const queue: Sample[] = ["note", "impact", "burst", "tail", "pulse"];
    const prepare = (): void => {
      bufferFor(c, queue.shift()!);
      if (queue.length) requestAnimationFrame(prepare);
    };
    requestAnimationFrame(prepare);
  }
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

function fade(voice: Voice): void {
  // 試聴を連打しても波形が途中で切れないよう、予約済みの音も含めて短く消す。
  const now = voice.source.context.currentTime;
  voice.level.gain.setTargetAtTime(0, now, 0.002);
  voice.source.stop(now + 0.012);
  voices.delete(voice);
}

function stopSounds(group?: Group): void {
  for (const v of voices) if (!group || v.group === group) fade(v);
}

export const stopResultSounds = (): void => stopSounds("result");
export const stopPreview = (): void => stopSounds("preview");
export const stopAllSounds = (): void => stopSounds();
export function stopGameSounds(): void {
  stopSounds("game");
  stopSounds("milestone");
}

function sound(c: AudioContext, group: Group, buffer: AudioBuffer, when: number,
               gain: number, semitones: number, pan: number): void {
  if (voices.size >= MAX_VOICES) {
    // 重なった通常音から先に消し、発音待ちの節目の音を守る。
    const oldest = [...voices].find((v) => v.group === "game") ?? voices.values().next().value!;
    fade(oldest);
  }
  const source = c.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = 2 ** (semitones / 12);
  const level = c.createGain();
  level.gain.value = gain;
  source.connect(level);
  if (buffer.numberOfChannels === 1 && c.createStereoPanner) {
    const position = c.createStereoPanner();
    position.pan.value = Math.max(-0.82, Math.min(0.82, pan));
    level.connect(position).connect(bus);
  } else {
    level.connect(bus);
  }
  const voice = { source, level, group };
  voices.add(voice);
  source.onended = () => { voices.delete(voice); };
  source.start(when);
}

// 同じピークでも短く減衰する音は小さく聞こえるため、素材ごとに補正する。
const TRIM = {
  aqua:    { tap: 1,    note: 1,    burst: 1,    impact: 1,    tail: 1,    pulse: 1 },
  crystal: { tap: 1.02, note: 0.99, burst: 0.89, impact: 1,    tail: 0.88, pulse: 1 },
  wood:    { tap: 1.25, note: 1.29, burst: 1.22, impact: 1.14, tail: 1.22, pulse: 1 },
  retro:   { tap: 1.35, note: 1.19, burst: 0.95, impact: 0.95, tail: 1,    pulse: 1 },
};

// 一つの出来事の打点・響き・余韻は開始時刻を共有する。delay は秒、pan は中央が 0。
type Hit = (sample: Sample, semitones: number, gain: number, delay?: number, pan?: number) => void;
function cue(group: Group, pan = 0, after = 0): Hit {
  if (settings.seVolume === 0) return () => {};
  const c = audioContext();
  const start = c.currentTime + after;
  const trim = TRIM[settings.seTheme];
  return (name, pitch, gain, delay = 0, offset = 0) =>
    sound(c, group, bufferFor(c, name), start + delay, gain * trim[name], pitch, pan + offset);
}

// 速いドラッグや同時成立では同じ音を重複させない。
const last = { swap: -Infinity, match: -Infinity, land: -Infinity };
function allow(event: keyof typeof last, gapMs: number): boolean {
  const now = performance.now();
  if (now - last[event] < gapMs) return false;
  last[event] = now;
  return true;
}

export function playUi(): void {
  const hit = cue("ui");
  hit("tap", 3, 0.124);
  hit("tap", 10, 0.048, 0.033, 0.12);
}

export const playGrab = (): void => cue("game")("tap", 0, 0.12);
export function playDrop(): void {
  const hit = cue("game");
  hit("tap", -7, 0.089);
  hit("impact", 4, 0.052);
}

const SWAP_NOTES = [-5, -3, 0, 4, 7];
let swapIndex = 0;
export function playSwap(linked: number, pan = 0): void {
  if (!allow("swap", 27)) return;
  const step = Math.max(0, Math.min(linked - 1, SWAP_NOTES.length - 1));
  // 同じ列を往復しても機械的な連打音にならない程度に打点を揺らす。
  const detune = [0, 0.14, -0.19, 0.08, -0.1][swapIndex++ % 5]!;
  cue("game", pan)("tap", SWAP_NOTES[step]! + detune, 0.074 + step * 0.006);
}

const RISE = [0, 2, 4, 7];
function match(hit: Hit, chain: number, refill: boolean): void {
  const pitch = RISE[clearTier(chain)]!;
  if (refill) {
    hit("tap", pitch + 7, 0.1);
    hit("note", pitch + 12, 0.087, 0.042, 0.16);
    return;
  }
  hit("note", pitch, 0.185);
  hit("note", pitch + 7, 0.133, 0.057, -0.19);
  hit("note", pitch + 12, 0.091, 0.108, 0.24);
}

export function playMatch(chain: number, pan = 0, refill = false): void {
  if (allow("match", refill ? 65 : 42)) match(cue("game", pan), chain, refill);
}

// 反射の到達時間と音程を左右で少しずらし、中央の打点を残して奥行きを出す。
function resonance(hit: Hit, pitch: number, gain: number, delay: number): void {
  hit("tail", pitch - 0.07, gain, delay, -0.66);
  hit("tail", pitch + 0.07, gain, delay + 0.017, 0.66);
}

function vanish(hit: Hit, count: number, chain: number): void {
  const tier = clearTier(chain);
  const pitch = RISE[tier]!;
  const size = Math.min(1, count / 16);
  // 消す枚数は打撃の重み、連鎖は余韻の高さと広がりで伝える。
  hit("impact", 1 - size * 4, 0.155 + 0.068 * size);
  hit("burst", pitch * 0.5, 0.141 + size * 0.049, 0.006, -0.18);
  hit("note", pitch - 5, 0.125, 0.019, 0.13);
  if (tier >= 1) hit("note", pitch + 2, 0.123, 0.061, -0.32);
  if (tier >= 1) resonance(hit, pitch - 5, 0.022 * tier, 0.054);
  if (tier >= 2) hit("note", pitch + 7, 0.109, 0.105, 0.44);
  if (tier >= 3) {
    hit("note", pitch + 11, 0.078, 0.143, -0.42);
    hit("note", pitch + 14, 0.068, 0.183, 0.35);
  }
  if (count >= 8) hit("burst", pitch - 3, 0.066, 0.083, 0.52);
}

export function playVanish(count: number, chain: number, pan = 0): void {
  vanish(cue("game", pan), count, chain);
}

export function playLand(): void {
  if (!allow("land", 42)) return;
  const hit = cue("game");
  hit("impact", -2, 0.14);
  hit("tap", -9, 0.044, 0.021, 0.15);
}

export function playHeartbeat(): void {
  const hit = cue("game");
  hit("pulse", 0, 0.23);
  hit("pulse", -3, 0.144, 0.145);
}

export const playCount = (): void => cue("game")("tap", -2, 0.16);
export function playStart(): void {
  const hit = cue("game");
  hit("impact", 2, 0.12);
  hit("note", 0, 0.17);
  hit("note", 7, 0.154, 0.082, 0.18);
  hit("burst", 5, 0.06, 0.087, -0.26);
}

// 50連鎖の節目は消去音が広がった直後に鳴らす。
export function playMilestone(): void {
  const hit = cue("milestone");
  [0, 7, 12, 16, 19].forEach((n, i) =>
    hit("note", n, 0.142, 0.17 + i * 0.052, (i - 2) * 0.26));
  hit("burst", 7, 0.093, 0.37, -0.36);
  resonance(hit, 0, 0.065, 0.31);
}

export function playGameOver(): void {
  stopGameSounds();
  if (settings.seVolume === 0) return;
  if (gameOverBuffer) {
    const c = audioContext();
    sound(c, "result", gameOverBuffer, c.currentTime, 0.48, 0, 0);
  } else {
    const hit = cue("result");
    [-5, -8, -12].forEach((n, i) => hit("note", n, 0.17, i * 0.16));
  }
}

export function playRecord(): void {
  const hit = cue("result");
  hit("impact", -3, 0.196);
  [-5, 0, 4, 7, 12].forEach((n, i) =>
    hit("note", n, 0.184, i * 0.068, (i % 2 ? -1 : 1) * i * 0.113));
  hit("note", 7, 0.12, 0.282, -0.4);
  hit("burst", 3, 0.105, 0.276, -0.54);
  hit("note", 12, 0.044, 0.43, -0.58);
  resonance(hit, 0, 0.065, 0.25);
}

// 試聴はゲーム本体の音を短く並べる。ゲームの間引き処理や記録に干渉しない。
export function previewTheme(): void {
  stopPreview();
  if (settings.seVolume === 0) return;
  const hit = cue("preview");
  hit("tap", 0, 0.12);
  hit("tap", 4, 0.095, 0.097, -0.22);
  match(cue("preview", -0.14, 0.218), 0, false);
  vanish(cue("preview", 0.12, 0.558), 8, 5);
  hit("impact", -2, 0.12, 0.808);
}
