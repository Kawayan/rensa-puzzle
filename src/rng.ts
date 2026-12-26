// シード付き乱数 (Mulberry32)。
// 盤面に関わる抽選はすべてここを通すので、同じシードなら同じ盤面になる。

import { COLORS } from "./constants.js";
import type { Color } from "./constants.js";

export interface Rng {
  next(): number; // 0 以上 1 未満
  color(): Color;
}

export function createRng(seed: number): Rng {
  let s = seed >>> 0;
  const next = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
  return {
    next,
    color: () => COLORS[Math.floor(next() * COLORS.length)]!,
  };
}

export function randomSeed(): number {
  return (Math.random() * 0x100000000) >>> 0;
}
