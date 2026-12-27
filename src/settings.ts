// 遊ぶ人が変えられる設定。変更はすぐに保存する。

import { readItem, writeItem } from "./storage.js";

export const VOLUME_STEPS = 10;

export type SeTheme = "aqua" | "crystal" | "wood" | "retro";

export function isSeTheme(value: string | null): value is SeTheme {
  return value === "aqua" || value === "crystal" || value === "wood" || value === "retro";
}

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
  seTheme: "puzzle-se-theme",
  seVolume: "puzzle-se-volume",
  patterns: "puzzle-patterns",
  vibrate: "puzzle-vibrate",
  calm: "puzzle-calm",
} as const;

export interface Settings {
  bgm: string | null; // 曲のファイル名。""=なし、null=まだ選んでいない
  bgmVolume: number;  // 0〜VOLUME_STEPS
  seTheme: SeTheme;
  seVolume: number;
  patterns: boolean;  // パネルの模様
  vibrate: boolean;
  calm: boolean;      // 演出を控えめにする
}

const savedTheme = readItem(KEYS.seTheme);

export const settings: Settings = {
  bgm: readItem(KEYS.bgm),
  bgmVolume: volume(KEYS.bgmVolume, 4),
  seTheme: isSeTheme(savedTheme) ? savedTheme : "aqua",
  seVolume: volume(KEYS.seVolume, 10),
  patterns: flag(KEYS.patterns, true),
  vibrate: flag(KEYS.vibrate, true),
  // 未設定なら、OSの「視差効果を減らす」に合わせる
  calm: flag(KEYS.calm, matchMedia("(prefers-reduced-motion: reduce)").matches),
};

// 書き込めなかった項目ごとに最新の値だけを残し、次の設定変更で再試行する。
const pending = new Map<string, string>();

export function save<K extends keyof Settings>(key: K, value: Settings[K]): boolean {
  settings[key] = value;
  pending.set(KEYS[key], typeof value === "boolean" ? (value ? "on" : "off") : String(value));
  for (const [item, raw] of pending) {
    if (writeItem(item, raw)) pending.delete(item);
  }
  return pending.size === 0;
}

export const canVibrate = typeof navigator.vibrate === "function" && matchMedia("(pointer: coarse)").matches;

export function vibrate(ms: number): void {
  if (settings.vibrate && canVibrate) navigator.vibrate(ms);
}
