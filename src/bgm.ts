// BGM の再生。曲の一覧は bgm/list.json(ビルド時に scripts/gen-bgm-list.mjs が生成)。

import { VOLUME_STEPS, settings } from "./settings.js";
import { audioContext } from "./sound.js";

const BGM_DIR = "bgm";
const FADE_MS = 350;

let audio: HTMLAudioElement | null = null;
let current = "";                 // 再生中(一時停止中を含む)のファイル
let gain: GainNode | null = null; // 音量を直接変えられない環境(iOS)でだけ使う
let fadeTimer = 0;

export async function loadTracks(): Promise<string[]> {
  try {
    const res = await fetch(`${BGM_DIR}/list.json`, { cache: "no-cache" });
    const data = res.ok ? ((await res.json()) as unknown) : [];
    return Array.isArray(data) ? data.filter((f): f is string => typeof f === "string") : [];
  } catch {
    return [];
  }
}

// 表示名(例: "BGM_01.mp3" → "BGM 01")
export const trackLabel = (file: string): string => file.replace(/\.mp3$/i, "").replaceAll("_", " ");

function setLevel(level: number): void {
  if (gain) gain.gain.value = level;
  else if (audio) audio.volume = level;
}

export function applyBgmVolume(): void {
  setLevel(settings.bgmVolume / VOLUME_STEPS);
}

// ループ再生する。すでに同じ曲が流れていればそのまま続ける。空文字なら止める。
export function playBgm(file: string): void {
  if (file && file === current && audio && !fadeTimer) {
    resumeBgm();
    return;
  }
  halt();
  if (!file) return;
  audio = new Audio(`${BGM_DIR}/${file}`);
  audio.loop = true;
  current = file;

  // iOS は audio.volume を変えられないので、Web Audio を経由して音量を調整する
  audio.volume = 0.5;
  if (audio.volume !== 0.5) {
    const c = audioContext();
    gain = c.createGain();
    c.createMediaElementSource(audio).connect(gain).connect(c.destination);
  }
  applyBgmVolume();
  void audio.play().catch(() => { /* 自動再生が止められた場合は鳴らさない */ });
}

export function pauseBgm(): void {
  audio?.pause();
}

export function resumeBgm(): void {
  // 音量を Web Audio 経由で調整する端末では再生経路も中断から復帰させる。
  if (gain) audioContext();
  if (audio) void audio.play().catch(() => {});
}

// 音量を絞りながら止める
export function stopBgm(): void {
  if (!audio || fadeTimer) return;
  if (audio.paused) {
    halt();
    return;
  }
  const from = settings.bgmVolume / VOLUME_STEPS;
  const start = performance.now();
  fadeTimer = window.setInterval(() => {
    const k = (performance.now() - start) / FADE_MS;
    if (k >= 1) halt();
    else setLevel(from * (1 - k));
  }, 30);
}

function halt(): void {
  window.clearInterval(fadeTimer);
  fadeTimer = 0;
  audio?.pause();
  audio = null;
  gain?.disconnect();
  gain = null;
  current = "";
}
