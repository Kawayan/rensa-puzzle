// Web Audio API による効果音。
// AudioContext はこのモジュールに閉じ込め、必要なパラメータは引数で受け取る。

import {
  clearTier,
  MILESTONE_CHAIN_INTERVAL,
  SOUND_MATCH_GAIN,
  SOUND_MATCH_ATTACK_S,
  SOUND_MATCH_DECAY_S,
  SOUND_MATCH_DUR_S,
  SOUND_MATCH_NOTE_DELAY_S,
  SOUND_MATCH_PITCH_RISE,
  SOUND_VANISH_FREQ_HI,
  SOUND_VANISH_FREQ_LO,
  SOUND_VANISH_SWEEP_S,
  SOUND_VANISH_GAIN,
  SOUND_VANISH_DUR_S,
} from "./constants.js";

let audioCtx: AudioContext | null = null;

function getAudioCtx(): AudioContext {
  if (!audioCtx) audioCtx = new AudioContext();
  if (audioCtx.state === "suspended") void audioCtx.resume();
  return audioCtx;
}

// ---- 効果音のマスター音量(0〜10段階) ----
const SE_VOLUME_KEY = "puzzle-se-volume"; // localStorage キー
const SE_VOLUME_STEPS = 10;               // スライダーの段階数
const DEFAULT_SE_VOLUME_STEP = 10;        // 既定は最大(=従来の音量を維持)

let seVolumeStep = loadSeVolumeStep(); // 現在の音量段階(0〜SE_VOLUME_STEPS)

// localStorage から音量段階を読み込む。無効値は既定値にフォールバック。
function loadSeVolumeStep(): number {
  const raw = localStorage.getItem(SE_VOLUME_KEY);
  const n = raw === null ? NaN : Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_SE_VOLUME_STEP;
  return Math.max(0, Math.min(SE_VOLUME_STEPS, Math.round(n)));
}

// 各効果音のゲインに掛けるマスター係数(0〜1)
function seGain(): number {
  return seVolumeStep / SE_VOLUME_STEPS;
}

// 現在の音量段階(0〜SE_VOLUME_STEPS)を返す。スライダーの初期値に使う。
export function getSeVolumeStep(): number {
  return seVolumeStep;
}

// 音量段階を設定して記憶する。
export function setSeVolumeStep(step: number): void {
  seVolumeStep = Math.max(0, Math.min(SE_VOLUME_STEPS, Math.round(step)));
  try {
    localStorage.setItem(SE_VOLUME_KEY, String(seVolumeStep));
  } catch {
    /* storage unavailable */
  }
}

// 5個以上つながった時: 明るいアルペジオ。
// MILESTONE_CHAIN_INTERVAL チェーンごとに和音と音色を切り替え、tier内は最大30%の音程上昇に抑える。
export function playMatchSound(chain: number): void {
  if (seVolumeStep === 0) return; // 消音時は鳴らさない
  const g = seGain();
  const ctx = getAudioCtx();
  const t = ctx.currentTime;

  const tier = Math.floor(chain / MILESTONE_CHAIN_INTERVAL);
  const withinTier = chain % MILESTONE_CHAIN_INTERVAL;
  const pitchMult = 1 + (withinTier / MILESTONE_CHAIN_INTERVAL) * SOUND_MATCH_PITCH_RISE;

  const tiers: { freqs: [number, number, number]; type: OscillatorType }[] = [
    { freqs: [523, 659, 784], type: "triangle" }, // C major  (やわらかい)
    { freqs: [349, 440, 523], type: "sine" },     // F major  (まろやか・低め)
    { freqs: [392, 494, 587], type: "triangle" }, // G major  (明るい)
    { freqs: [440, 554, 659], type: "sine" },     // A major  (きらびやか)
  ];
  const { freqs, type } = tiers[tier % tiers.length]!;

  freqs.forEach((hz, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = hz * pitchMult;
    const nd = i * SOUND_MATCH_NOTE_DELAY_S;
    gain.gain.setValueAtTime(0, t + nd);
    gain.gain.linearRampToValueAtTime(SOUND_MATCH_GAIN * g, t + nd + SOUND_MATCH_ATTACK_S);
    gain.gain.exponentialRampToValueAtTime(0.001, t + nd + SOUND_MATCH_DECAY_S);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t + nd);
    osc.stop(t + nd + SOUND_MATCH_DUR_S);
  });
}

// ゲームオーバー時: sounds/gameover.mp3 を再生する
export function playGameOverSound(): void {
  if (seVolumeStep === 0) return; // 消音時は鳴らさない
  const audio = new Audio("sounds/gameover.mp3");
  audio.volume = seGain();
  void audio.play().catch(() => { /* 再生できない場合は無視 */ });
}

const clearVoicings = [
  { tuning: 1, intervals: [], noteGain: 0 },
  { tuning: 2 ** (2 / 12), intervals: [7, 12], noteGain: .055 },
  { tuning: 2 ** (4 / 12), intervals: [0, 7, 12], noteGain: .054 },
  { tuning: 2 ** (7 / 12), intervals: [0, 4, 7, 12], noteGain: .049 },
] as const;

// 消去音の輪郭を保ちながら、連鎖が伸びると上昇する和音を重ねる。
export function playVanishSound(chain: number): void {
  if (seVolumeStep === 0) return; // 消音時は鳴らさない
  const ctx = getAudioCtx();
  const t = ctx.currentTime;
  const tier = clearTier(chain);
  const { tuning, intervals, noteGain } = clearVoicings[tier];
  const volume = seGain();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = tier >= 2 ? "triangle" : "sine";
  osc.frequency.setValueAtTime(SOUND_VANISH_FREQ_HI * tuning, t);
  osc.frequency.exponentialRampToValueAtTime(SOUND_VANISH_FREQ_LO * tuning, t + SOUND_VANISH_SWEEP_S);
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(SOUND_VANISH_GAIN * volume, t + .005);
  gain.gain.exponentialRampToValueAtTime(.001 * volume, t + SOUND_VANISH_SWEEP_S);
  gain.gain.linearRampToValueAtTime(0, t + SOUND_VANISH_DUR_S);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + SOUND_VANISH_DUR_S);

  intervals.forEach((semitones, i) => {
    const note = ctx.createOscillator();
    const envelope = ctx.createGain();
    const start = t + .035 + i * .039;
    const end = start + .22 + tier * .025;
    note.type = i === 0 && tier >= 2 ? "triangle" : "sine";
    note.frequency.value = 440 * tuning * 2 ** (semitones / 12);
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(noteGain * volume, start + .012);
    envelope.gain.exponentialRampToValueAtTime(.001 * volume, end - .015);
    envelope.gain.linearRampToValueAtTime(0, end);
    note.connect(envelope);
    envelope.connect(ctx.destination);
    note.start(start);
    note.stop(end);
  });
}
