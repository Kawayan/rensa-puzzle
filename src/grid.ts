// 盤面のマス目に関する純粋な計算。DOM には触れない。

import { CELL_COUNT, SIZE } from "./constants.js";
import type { Panel } from "./constants.js";

export type Board = (Panel | null)[];

export const idx = (row: number, col: number): number => row * SIZE + col;
export const rowOf = (i: number): number => Math.floor(i / SIZE);
export const colOf = (i: number): number => i % SIZE;

export const clamp = (v: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, v));

// 上下左右の隣のマス(盤外は含まない)
export const NEIGHBORS: readonly (readonly number[])[] = Array.from(
  { length: CELL_COUNT },
  (_, i) => {
    const r = rowOf(i);
    const c = colOf(i);
    const out: number[] = [];
    if (r > 0) out.push(i - SIZE);
    if (r < SIZE - 1) out.push(i + SIZE);
    if (c > 0) out.push(i - 1);
    if (c < SIZE - 1) out.push(i + 1);
    return out;
  },
);

// 指定マスから同色でつながるマスを、近い順に返す
export function componentAt(board: Board, start: number): number[] {
  const color = board[start]?.color;
  if (color === undefined) return [];
  const seen = new Set<number>([start]);
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    for (const n of NEIGHBORS[queue[head]!]!) {
      if (!seen.has(n) && board[n]?.color === color) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  return queue;
}

// 同色のかたまりをすべて列挙する
export function findComponents(board: Board): number[][] {
  const seen = new Set<number>();
  const out: number[][] = [];
  for (let i = 0; i < CELL_COUNT; i++) {
    if (seen.has(i) || !board[i]) continue;
    const comp = componentAt(board, i);
    for (const c of comp) seen.add(c);
    out.push(comp);
  }
  return out;
}
