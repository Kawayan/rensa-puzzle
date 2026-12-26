// ロゴ「RENSA!」。ゲームのパネルをつないだ文字で描く。

import type { Color } from "./constants.js";
import { Painter } from "./painter.js";
import type { TileState } from "./painter.js";

const LETTERS: { color: Color; rows: string[] }[] = [
  { color: "red", rows: ["####", "#..#", "####", "#.#.", "#.##"] },
  { color: "blue", rows: ["###", "#..", "###", "#..", "###"] },
  { color: "green", rows: ["#..#", "##.#", "####", "#.##", "#..#"] },
  { color: "yellow", rows: ["###", "#..", "###", "..#", "###"] },
  { color: "purple", rows: ["####", "#..#", "####", "#..#", "#..#"] },
  { color: "red", rows: ["#", "#", "#", ".", "#"] },
];
const ROWS = 5;
const SPACE = 0.7;  // 文字の間隔(マス)
const PITCH = 1.07;
const FILL_MS = 520;
const STAGGER_MS = 95;

const COLS = LETTERS.reduce((n, l) => n + l.rows[0]!.length, 0) + SPACE * (LETTERS.length - 1);

export class Logo {
  private painter: Painter | null = null;
  private time = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.resize();
  }

  resize(): void {
    const w = this.canvas.clientWidth;
    if (w === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const cell = w / (COLS * PITCH);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(cell * PITCH * ROWS * dpr);
    this.painter = new Painter(cell, dpr, false);
    this.draw();
  }

  replay(calm: boolean): void {
    this.time = calm ? Infinity : 0;
    this.draw();
  }

  // 器にシロップが注がれるように、左の文字から色が満ちていく
  update(dt: number): void {
    if (this.time > FILL_MS + STAGGER_MS * LETTERS.length) return;
    this.time += dt;
    this.draw();
  }

  private draw(): void {
    const p = this.painter;
    if (!p) return;
    const c = this.canvas.getContext("2d")!;
    const pitch = p.size * PITCH;
    c.setTransform(p.dpr, 0, 0, p.dpr, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    let left = 0;
    LETTERS.forEach(({ color, rows }, n) => {
      const k = Math.max(0, Math.min(1, (this.time - n * STAGGER_MS) / FILL_MS));
      const filled = (1 - (1 - k) ** 2) * ROWS; // 下から何マスぶん満ちたか
      const on = (r: number, q: number): boolean => rows[r]?.[q] === "#";
      const tile = (r: number): TileState => ({
        color,
        level: Math.max(0, Math.min(1, ROWS - filled - r)),
        frozen: 0,
      });
      const x = (q: number): number => (left + q) * pitch;
      const y = (r: number): number => r * pitch;
      const w = rows[0]!.length;
      const cells: [number, number][] = [];
      rows.forEach((_, r) => { for (let q = 0; q < w; q++) if (on(r, q)) cells.push([r, q]); });
      for (const [r, q] of cells) p.tile(c, x(q), y(r), tile(r), this.time);
      for (const [r, q] of cells) {
        if (on(r, q + 1)) p.neck(c, x(q), y(r), tile(r), x(q + 1), y(r), tile(r), pitch, false, this.time);
        if (on(r + 1, q)) p.neck(c, x(q), y(r), tile(r), x(q), y(r + 1), tile(r + 1), pitch, true, this.time);
      }
      for (const [r, q] of cells) {
        if (on(r, q + 1) && on(r + 1, q) && on(r + 1, q + 1)) p.knot(c, x(q), y(r), tile(r), tile(r + 1), pitch);
      }
      left += w + SPACE;
    });
  }
}
