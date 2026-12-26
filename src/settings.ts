// 遊ぶ人が変えられる設定。変更はすぐに保存する。

import { readItem, writeItem } from "./storage.js";

export const VOLUME_STEPS = 10;

function volume(key: string, fallback: number): number {
  const raw = readItem(key);
  const n = raw === null ? NaN : Number(raw);
  return Number.isFinite(n) ? Math.max(0, Math.min(VOLUME_STEPS, Math.round(n))) : fallback;
}

function flag(key: string, fallback: boolean): boolean {
  const raw = readItem(key);
  return raw === null ? fallback : raw === "on";
}

const KEYS = {
  bgm: "puzzle-bgm",
  bgmVolume: "puzzle-bgm-volume",
  seVolume: "puzzle-se-volume",
  patterns: "puzzle-patterns",
  vibrate: "puzzle-vibrate",
  calm: "puzzle-calm",
} as const;

export interface Settings {
  bgm: string | null; // 曲のファイル名。""=なし、null=まだ選んでいない
  bgmVolume: number;  // 0〜VOLUME_STEPS
  seVolume: number;
  patterns: boolean;  // パネルの模様
  vibrate: boolean;
  calm: boolean;      // 演出を控えめにする
}

export const settings: Settings = {
  bgm: readItem(KEYS.bgm),
  bgmVolume: volume(KEYS.bgmVolume, 4),
  seVolume: volume(KEYS.seVolume, 10),
  patterns: flag(KEYS.patterns, true),
  vibrate: flag(KEYS.vibrate, true),
  // 未設定なら、OSの「視差効果を減らす」に合わせる
  calm: flag(KEYS.calm, matchMedia("(prefers-reduced-motion: reduce)").matches),
};

export function save<K extends keyof Settings>(key: K, value: Settings[K]): void {
  settings[key] = value;
  writeItem(KEYS[key], typeof value === "boolean" ? (value ? "on" : "off") : String(value));
}

export const canVibrate = typeof navigator.vibrate === "function" && matchMedia("(pointer: coarse)").matches;

export function vibrate(ms: number): void {
  if (settings.vibrate && canVibrate) navigator.vibrate(ms);
}
