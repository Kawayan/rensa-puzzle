// 「遊び方」の挿絵。ゲームと同じ絵で描く。

import type { Color } from "./constants.js";
import { Painter, round } from "./painter.js";
import type { TileState } from "./painter.js";

type Spec = readonly [col: number, row: number, color: Color, level?: number];

const RULES: Record<string, { tiles: Spec[]; ring?: readonly [number, number]}> = {
  link: {
    tiles: [[0, 1, "red"], [1, 1, "red"], [2, 1, "red"], [3, 1, "red"], [2, 0, "red"], [0, 0, "blue"], [1, 0, "yellow"], [3, 0, "green"]],
    ring: [2, 0],
  },
  refill: {
    tiles: [[0, 1, "blue", 0.6], [1, 1, "blue", 0.6], [2, 1, "blue", 0.6], [3, 1, "blue", 0.6], [0, 0, "blue", 0.6], [3, 0, "blue"], [1, 0, "purple"], [2, 0, "yellow"]],
    ring: [3, 0],
  },
  chain: {
    tiles: [[0, 0, "green", 0.8], [1, 0, "green", 0.8], [0, 1, "green", 0.8], [2, 0, "purple", 0.25], [3, 0, "purple", 0.25], [3, 1, "purple", 0.25], [2, 1, "purple", 0.25], [1, 1, "green", 0.8]],
  },
};

export function drawRules(canvases: Iterable<HTMLCanvasElement>, marks: boolean): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  for (const canvas of canvases) {
    const w = 96;
    const h = 72;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const c = canvas.getContext("2d")!;
    c.scale(dpr, dpr);
    const rule = RULES[canvas.dataset["rule"] ?? ""];
    if (rule) drawTiles(c, w, h, dpr, marks, rule.tiles, rule.ring);
    else drawTime(c, w, h);
  }
}

function drawTiles(
  c: CanvasRenderingContext2D, w: number, h: number, dpr: number, marks: boolean,
  tiles: readonly Spec[], ring?: readonly [number, number],
): void {
  const size = 19;
  const pitch = 21;
  const x0 = (w - pitch * 3 - size) / 2;
  const y0 = (h - pitch - size) / 2;
  const p = new Painter(size, dpr, marks);
  const at = new Map(tiles.map(([col, row, color, level = 0]) => [`${col},${row}`, { color, level, frozen: 0 } as TileState]));
  const x = (col: number): number => x0 + col * pitch;
  const y = (row: number): number => y0 + row * pitch;
  const necks = (dx: number, dy: number): void => {
    for (const [col, row] of tiles) {
      const a = at.get(`${col},${row}`)!;
      const b = at.get(`${col + dx},${row + dy}`);
      if (b?.color === a.color) p.neck(c, x(col), y(row), a, x(col + dx), y(row + dy), b, pitch, dy > 0, 400);
    }
  };
  for (const [col, row] of tiles) p.tile(c, x(col), y(row), at.get(`${col},${row}`)!, 400);
  necks(1, 0);
  necks(0, 1);
  for (const [col, row] of tiles) {
    const a = at.get(`${col},${row}`)!;
    const same = (dx: number, dy: number): boolean => at.get(`${col + dx},${row + dy}`)?.color === a.color;
    if (same(1, 0) && same(0, 1) && same(1, 1)) p.knot(c, x(col), y(row), a, at.get(`${col},${row + 1}`)!, pitch);
  }
  if (ring) {
    c.strokeStyle = "#fff";
    c.lineWidth = 2;
    round(c, x(ring[0]) - 1.5, y(ring[1]) - 1.5, size + 3, size + 3, 6);
    c.stroke();
  }
}

function drawTime(c: CanvasRenderingContext2D, w: number, h: number): void {
  const x = 12;
  const y = h / 2 - 7;
  c.fillStyle = "#0f2850";
  round(c, x, y, w - 24, 14, 7);
  c.fill();
  c.fillStyle = "#fff";
  round(c, x, y, (w - 24) * 0.82, 14, 7);
  c.fill();
  c.fillStyle = "#1fb36f";
  round(c, x, y, (w - 24) * 0.55, 14, 7);
  c.fill();
}
