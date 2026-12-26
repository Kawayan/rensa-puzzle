// タイトル画面のお手本プレイ。本物のゲームを、人が動かすのと同じ手順で操作して見せる。

import { CELL_COUNT, MIN_MATCH, SIZE, TIME_LIMIT_MS } from "./constants.js";
import { traceCells } from "./drag.js";
import type { DragPoint } from "./drag.js";
import type { Game } from "./game.js";
import { colOf, findComponents, idx, rowOf } from "./grid.js";
import type { BoardView } from "./view.js";

const SPEED = 5.5 / 1000; // 指の速さ(マス/ms)
const TRIES = 140;        // 1手ごとに試す動かし方の数

export class Bot {
  private path: number[] = [];
  private wait = 900;
  private at: DragPoint = { u: 0, v: 0 };
  private pressing = 0; // 押してから動かし始めるまでの間

  constructor(
    private readonly game: Game,
    private readonly view: BoardView,
  ) {}

  update(dt: number): void {
    const { game, view } = this;
    game.timeLeft = TIME_LIMIT_MS; // お手本は時間切れにならない

    if (game.heldCell < 0) {
      view.hold = view.finger = null;
      if (this.path.length > 0) this.stop(); // 動かしている途中で消えた
      this.wait -= dt;
      if (this.wait <= 0 && !game.falling) this.begin();
      return;
    }

    if (this.pressing > 0) {
      this.pressing -= dt;
      return;
    }
    const target = this.path[0];
    if (target === undefined) {
      game.release();
      this.stop();
      return;
    }
    const to = { u: colOf(target) + 0.5, v: rowOf(target) + 0.5 };
    const dist = Math.hypot(to.u - this.at.u, to.v - this.at.v);
    const k = Math.min(1, (SPEED * dt) / Math.max(dist, 1e-6));
    const next = { u: this.at.u + (to.u - this.at.u) * k, v: this.at.v + (to.v - this.at.v) * k };
    for (const cell of traceCells(rowOf(game.heldCell), colOf(game.heldCell), this.at, next)) {
      game.moveHeld(cell);
    }
    this.at = next;
    if (k >= 1) this.path.shift();
    view.hold = { ...next, touch: false };
    view.finger = { ...next, touch: false };
  }

  private stop(): void {
    this.path = [];
    this.wait = 380 + Math.random() * 300;
    this.view.hold = this.view.finger = null;
  }

  private begin(): void {
    const best = this.plan();
    if (!best || !this.game.grab(best.start)) {
      this.wait = 400;
      return;
    }
    this.path = best.path;
    this.at = { u: colOf(best.start) + 0.5, v: rowOf(best.start) + 0.5 };
    this.view.hold = { ...this.at, touch: false };
    this.view.finger = { ...this.at, touch: false };
    this.pressing = 160;
  }

  // でたらめな動かし方をいくつも頭の中で試し、いちばん大きくつながるものを選ぶ
  private plan(): { start: number; path: number[] } | null {
    let best: { start: number; path: number[] } | null = null;
    let bestValue = this.value(this.game.board);
    for (let n = 0; n < TRIES; n++) {
      const start = Math.floor(Math.random() * CELL_COUNT);
      if (this.game.board[start]?.fadingSince !== null) continue;
      const path = this.randomPath(start);
      const board = this.game.board.slice();
      let at = start;
      for (const to of path) {
        [board[at], board[to]] = [board[to]!, board[at]!];
        at = to;
      }
      const value = this.value(board) - path.length * 0.6;
      if (value > bestValue) {
        bestValue = value;
        best = { start, path };
      }
    }
    return best;
  }

  private randomPath(start: number): number[] {
    let row = rowOf(start);
    let col = colOf(start);
    const path: number[] = [];
    const legs = 1 + Math.floor(Math.random() * 2);
    let vertical = Math.random() < 0.5;
    for (let leg = 0; leg < legs; leg++, vertical = !vertical) {
      const step = Math.random() < 0.5 ? 1 : -1;
      const len = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < len; i++) {
        const r = row + (vertical ? step : 0);
        const c = col + (vertical ? 0 : step);
        if (r < 0 || r >= SIZE || c < 0 || c >= SIZE) break;
        row = r;
        col = c;
        path.push(idx(row, col));
      }
    }
    return path;
  }

  private value(board: Game["board"]): number {
    let v = 0;
    for (const comp of findComponents(board)) {
      v += comp.length ** 2 + (comp.length >= MIN_MATCH ? 14 : 0);
    }
    return v;
  }
}
