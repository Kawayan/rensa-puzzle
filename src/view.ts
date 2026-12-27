// 盤面の描画。Game の状態を毎フレーム読み取り、なめらかに動く絵にして Canvas へ描く。
// パネルの見た目の位置はここだけが持ち、ルール側の位置(board)へ追いかけるように近づく。

import {
  COLORS,
  FALL_MS,
  HOLD_LIFT_TOUCH,
  HOLD_SCALE,
  HOLD_SCALE_TOUCH,
  SIZE,
  clearTier,
} from "./constants.js";
import type { Color, Panel } from "./constants.js";
import type { DragPoint } from "./drag.js";
import { Fx, backOut } from "./fx.js";
import { centroid } from "./game.js";
import type { Game, GameEvent } from "./game.js";
import { clamp, colOf, idx, rowOf } from "./grid.js";
import { Painter, round } from "./painter.js";
import type { TileState } from "./painter.js";

// ---- 寸法(すべて1マス比)。style.css の --field-ratio と対応する ----
const GAP = 0.075;
const PAD = 0.14;
const NEXT_H = 0.44;
const NEXT_GAP = 0.16;
const UNIT_W = PAD * 2 + SIZE + GAP * (SIZE - 1);
const UNIT_H = UNIT_W + NEXT_H + NEXT_GAP; // UNIT_W / UNIT_H が --field-ratio
const BLEED = 0.9; // 盤面の外へはみ出す演出のための余白

const SWAP_TAU = 30;      // 入れ替わりの速さ(ms。小さいほど素早い)
const LAND_MS = 150;      // 着地のつぶれ
const PULSE_MS = 260;     // つながった時の弾み
const PULSE_STAGGER = 22; // 弾みが隣へ伝わる間隔
const NEXT_MS = 180;      // 予告が差し替わる動き
const INTRO_FALL_MS = 420;
const INTRO_STAGGER = 34;
export const INTRO_MS = INTRO_FALL_MS + INTRO_STAGGER * (SIZE - 1) + LAND_MS;

interface Tile extends TileState {
  id: number;
  x: number; // 見た目の位置(列・行。小数)
  y: number;
  tx: number; // 向かっている位置
  ty: number;
  fall: { from: number; start: number; dur: number } | null;
  landedAt: number;
  pulseAt: number;
  hold: number; // つかまれ具合 0〜1(拡大・影に使う)
  tilt: number;
  cell: number;
}

export interface Hold extends DragPoint {
  touch: boolean;
}

interface Layout {
  dpr: number;
  bleed: number;
  cell: number;
  pitch: number;
  gap: number;
  x0: number; // マス(0,0)の左上
  y0: number;
  frame: { x: number; y: number; w: number; h: number };
  nextY: number;
  nextH: number;
}

export class BoardView {
  hold: Hold | null = null;    // ポインタでつかんでいる位置
  cursor = -1;                 // キーボード操作のカーソル。-1=非表示
  finger: Hold | null = null;  // お手本プレイの指
  calm = false;                // 演出を控えめにする
  danger = 0;                  // 残り時間が少ない時の警告の強さ 0〜1

  private game: Game | null = null;
  private tiles = new Map<number, Tile>();
  private fx = new Fx();
  private clock = 0;
  private marks = true;
  private frozen = 0;       // 凍り具合(0〜1)
  private frozenTo = 0;
  private freezeMs = 1;
  private kick = 0;
  private kickAt = 0;
  private nextShown: { color: Color; at: number }[] = [];

  private readonly ctx: CanvasRenderingContext2D;
  private drawable = false;
  private layout!: Layout;
  private painter!: Painter;
  private backdrop!: HTMLCanvasElement;
  private rect: DOMRect | null = null;

  constructor(
    private readonly field: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
  ) {
    this.ctx = canvas.getContext("2d")!;
    this.resize();
  }

  // ---- 寸法 ----
  resize(): void {
    this.rect = null;
    this.drawable = false;
    const w = this.field.clientWidth;
    const h = this.field.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const snap = (v: number): number => Math.round(v * dpr) / dpr;
    // ぼやけないよう、マスの大きさを実画素の整数倍にそろえる
    const cell = Math.floor(Math.min(w / UNIT_W, h / UNIT_H) * dpr) / dpr;
    if (cell === 0) return; // 非表示や回転中は、ResizeObserver で寸法が確定するまで待つ
    const gap = Math.max(1 / dpr, snap(cell * GAP));
    const pad = snap(cell * PAD);
    const nextH = snap(cell * NEXT_H);
    const board = cell * SIZE + gap * (SIZE - 1);
    const frameW = board + pad * 2;
    const frameH = frameW + nextH + snap(cell * NEXT_GAP);
    const fx = snap((w - frameW) / 2);
    const fy = snap((h - frameH) / 2);
    const bleed = Math.ceil(cell * BLEED);

    this.layout = {
      dpr, bleed, cell, gap,
      pitch: cell + gap,
      x0: fx + pad,
      y0: fy + frameH - pad - board,
      frame: { x: fx, y: fy, w: frameW, h: frameH },
      nextY: fy + pad,
      nextH,
    };
    this.canvas.style.inset = `${-bleed}px`;
    this.canvas.style.width = `${w + bleed * 2}px`;
    this.canvas.style.height = `${h + bleed * 2}px`;
    this.canvas.width = Math.round((w + bleed * 2) * dpr);
    this.canvas.height = Math.round((h + bleed * 2) * dpr);
    this.painter = new Painter(cell, dpr, this.marks);
    this.backdrop = this.paintBackdrop();
    this.drawable = true;
  }

  setMarks(on: boolean): void {
    if (on === this.marks) return;
    this.marks = on;
    if (!this.drawable) return;
    this.painter = new Painter(this.layout.cell, this.layout.dpr, on);
  }

  // 画面上の座標 → マス単位の位置。盤面はドラッグ中に動かないので矩形は使い回す
  toPoint(clientX: number, clientY: number): DragPoint {
    if (!this.drawable) return { u: -1, v: -1 };
    const r = (this.rect ??= this.field.getBoundingClientRect());
    const { x0, y0, pitch, gap } = this.layout;
    return {
      u: (clientX - r.left - x0 + gap / 2) / pitch,
      v: (clientY - r.top - y0 + gap / 2) / pitch,
    };
  }

  // マスの中心の、画面上の座標。動作確認・録画スクリプト用
  cellOnScreen(row: number, col: number): { x: number; y: number } {
    const r = this.field.getBoundingClientRect();
    const p = this.center(row, col);
    return { x: r.left + p.x, y: r.top + p.y };
  }

  forgetRect(): void {
    this.rect = null;
  }

  // ---- ゲームとの接続 ----
  attach(game: Game, intro: boolean): void {
    this.game = game;
    this.tiles.clear();
    this.fx.clear();
    this.hold = this.finger = null;
    this.cursor = -1;
    this.danger = 0;
    this.kick = 0;
    this.frozen = this.frozenTo = 0;
    this.nextShown = game.nextColors.map((color) => ({ color, at: -NEXT_MS }));
    game.board.forEach((p, i) => {
      if (!p) return;
      const t = this.addTile(p, i, rowOf(i));
      if (intro) {
        const from = rowOf(i) - SIZE - 1;
        t.y = from;
        t.fall = { from, start: this.clock + colOf(i) * INTRO_STAGGER, dur: INTRO_FALL_MS };
      }
    });
  }

  // 盤面を氷にする(1)/戻す(0)
  freeze(to: 0 | 1, ms: number): void {
    this.frozenTo = to;
    this.freezeMs = ms;
    if (ms === 0) this.frozen = to;
  }

  onEvent(e: GameEvent): void {
    switch (e.type) {
      case "match":
        e.cells.forEach((i, order) => {
          const t = this.tileAt(i);
          if (t) t.pulseAt = this.clock + order * PULSE_STAGGER;
        });
        break;

      case "vanish": {
        if (!this.drawable) break;
        const { cell } = this.layout;
        const total = e.groups.reduce((n, g) => n + g.cells.length, 0);
        const amount = this.calm ? 0 : total > 20 ? 4 : total > 10 ? 6 : 9;
        const tier = clearTier(e.chain);
        for (const g of e.groups) {
          for (const i of g.cells) {
            const { x, y } = this.center(rowOf(i), colOf(i));
            this.fx.burst(x, y, g.color, cell, amount, tier);
          }
          const mid = centroid(g.cells);
          const { x, y } = this.center(mid.row, clamp(mid.col, 0.6, SIZE - 1.6));
          const size = cell * clamp(0.52 + g.cells.length * 0.022, 0.6, 1);
          this.fx.label(x, y, `+${g.points}`, e.chain > 1 ? `${e.chain}連鎖` : "", size, g.color, tier);
        }
        if (e.milestone) {
          const { x, y } = this.center((SIZE - 1) / 2, (SIZE - 1) / 2);
          this.fx.milestone(x, y, `${e.chain}連鎖!`, cell * 1.5);
        }
        if (!this.calm) {
          const f = this.layout.frame;
          this.fx.flash(f.x, f.y, f.w, f.h, cell * 0.36, e.groups[0]!.color, tier);
          this.kick = Math.min(cell * 0.11, 1.5 + total * 0.22);
          this.kickAt = this.clock;
        }
        break;
      }

      case "fall":
        this.dropColumns(e.drops);
        break;
    }
  }

  // 補充があった列のパネルを落とし始める
  private dropColumns(drops: readonly number[]): void {
    const game = this.game!;
    const alive = new Set<number>();
    game.board.forEach((p, i) => {
      if (!p) return;
      alive.add(p.id);
      const row = rowOf(i);
      const empty = drops[colOf(i)]!;
      if (empty === 0) return;
      const t = this.tiles.get(p.id) ?? this.addTile(p, i, row - empty);
      if (Math.abs(t.y - row) > 0.01) {
        t.fall = { from: t.y, start: this.clock, dur: FALL_MS };
        t.cell = i;
        t.tx = colOf(i);
        t.ty = row;
      }
    });
    for (const id of this.tiles.keys()) if (!alive.has(id)) this.tiles.delete(id);
  }

  private addTile(p: Panel, cell: number, y: number): Tile {
    const t: Tile = {
      id: p.id, color: p.color, level: 0, frozen: 0,
      x: colOf(cell), y, tx: colOf(cell), ty: rowOf(cell),
      fall: null, landedAt: -LAND_MS, pulseAt: Infinity, hold: 0, tilt: 0, cell,
    };
    this.tiles.set(p.id, t);
    return t;
  }

  private tileAt(cell: number): Tile | undefined {
    const p = this.game?.board[cell];
    return p ? this.tiles.get(p.id) : undefined;
  }

  // マス(row, col)の中心(CSS px)
  private center(row: number, col: number): { x: number; y: number } {
    const { x0, y0, pitch, cell } = this.layout;
    return { x: x0 + col * pitch + cell / 2, y: y0 + row * pitch + cell / 2 };
  }

  // ---- 毎フレームの更新 ----
  update(dt: number): void {
    const game = this.game;
    if (!game) return;
    this.clock += dt;
    if (this.frozen !== this.frozenTo) {
      const step = dt / this.freezeMs;
      this.frozen = this.frozenTo > this.frozen
        ? Math.min(this.frozenTo, this.frozen + step)
        : Math.max(this.frozenTo, this.frozen - step);
    }

    const follow = 1 - Math.exp(-dt / SWAP_TAU);
    game.board.forEach((p, i) => {
      if (!p) return;
      const t = this.tiles.get(p.id);
      if (t) this.updateTile(t, p, i, dt, follow);
    });

    game.nextColors.forEach((color, col) => {
      if (this.nextShown[col]!.color !== color) this.nextShown[col] = { color, at: this.clock };
    });
    if (this.drawable) this.fx.update(dt, this.layout.cell);
  }

  private updateTile(t: Tile, p: Panel, i: number, dt: number, follow: number): void {
    const game = this.game!;
    if (t.cell !== i) {
      t.cell = i;
      t.tx = colOf(i);
      t.ty = rowOf(i);
      t.fall = null; // 落下中に入れ替わったら、その場から新しい位置へ向かう
    }

    // シロップ。減る時は正確に、継ぎ足しで増える時はすばやく満たす
    const level = game.fadeProgress(p);
    t.level = level >= t.level ? level : approach(t.level, level, 1 - Math.exp(-dt / 55));
    t.frozen = clamp(this.frozen * (1 + SIZE * 0.12) - rowOf(i) * 0.12, 0, 1);

    const isHeld = i === game.heldCell;
    t.hold += ((isHeld ? 1 : 0) - t.hold) * (1 - Math.exp(-dt / (isHeld ? 26 : 45)));
    if (!isHeld && t.hold < 0.01) t.hold = 0;

    const point = isHeld ? this.hold : null;
    if (point) {
      const nx = clamp(point.u - 0.5, -0.1, SIZE - 0.9);
      const ny = clamp(point.v - 0.5 - (point.touch ? HOLD_LIFT_TOUCH * t.hold : 0), -0.55, SIZE - 0.9);
      const vx = ((nx - t.x) / Math.max(dt, 1)) * 16;
      t.tilt += (clamp(vx * 0.5, -0.16, 0.16) - t.tilt) * (1 - Math.exp(-dt / 60));
      t.x = nx;
      t.y = ny;
      t.fall = null;
      return;
    }
    t.tilt *= Math.exp(-dt / 50);

    if (t.fall) {
      const k = (this.clock - t.fall.start) / t.fall.dur;
      if (k >= 1) {
        t.y = t.ty;
        t.landedAt = t.fall.start + t.fall.dur;
        t.fall = null;
      } else {
        t.y = t.fall.from + (t.ty - t.fall.from) * Math.max(0, k) ** 1.7;
      }
      t.x += (t.tx - t.x) * follow;
      return;
    }
    t.x = approach(t.x, t.tx, follow);
    t.y = approach(t.y, t.ty, follow);
  }

  // ---- 描画 ----
  draw(): void {
    const { game, ctx: c, layout: l } = this;
    if (!game || !this.drawable) return;
    c.setTransform(l.dpr, 0, 0, l.dpr, 0, 0);
    c.clearRect(0, 0, this.canvas.width / l.dpr, this.canvas.height / l.dpr);
    const age = this.clock - this.kickAt;
    const kick = age < 400 ? this.kick * Math.exp(-age / 80) * Math.cos(age * 0.045) : 0;
    c.translate(l.bleed, l.bleed + kick);
    c.drawImage(this.backdrop, l.frame.x, l.frame.y, l.frame.w, l.frame.h);

    this.drawNext(c);

    c.save();
    c.beginPath();
    c.rect(l.frame.x, l.y0 - l.gap, l.frame.w, l.frame.y + l.frame.h - l.y0 + l.gap);
    c.clip();
    this.drawTiles(c);
    c.restore();

    if (this.danger > 0) this.drawDanger(c);
    if (this.cursor >= 0) this.drawCursor(c, this.cursor);
    for (const t of this.tiles.values()) if (t.hold > 0) this.drawHeld(c, t);
    this.fx.draw(c, l.cell);
    if (this.finger) this.drawFinger(c, this.finger);
  }

  private pos(t: Tile): { x: number; y: number } {
    const { x0, y0, pitch } = this.layout;
    return { x: x0 + t.x * pitch, y: y0 + t.y * pitch };
  }

  private drawTiles(c: CanvasRenderingContext2D): void {
    const game = this.game!;
    const { pitch, cell } = this.layout;

    // つかんでいるパネルは指の下に浮くので、置かれる予定のマスには薄い影武者を描く
    const at: (Tile | null)[] = game.board.map((p, i) => {
      const t = p ? this.tiles.get(p.id) : undefined;
      if (!t) return null;
      return i === game.heldCell && this.hold
        ? { ...t, x: colOf(i), y: rowOf(i), hold: 0, tilt: 0 }
        : t;
    });
    const ghost = this.hold ? game.heldCell : -1;

    const joined = (a: Tile, j: number): Tile | null => {
      const b = at[j];
      return b && b.color === a.color && b.hold <= 0.5 ? b : null;
    };
    const necks = (vertical: boolean): void => {
      const step = vertical ? SIZE : 1;
      at.forEach((a, i) => {
        if (!a || a.hold > 0.5 || (vertical ? rowOf(i) : colOf(i)) === SIZE - 1) return;
        const b = joined(a, i + step);
        // 弾んでいる間はパネル自体がふくらんですき間を埋める
        if (!b || this.pulse(a) !== null || this.pulse(b) !== null) return;
        c.globalAlpha = i === ghost || i + step === ghost ? 0.5 : 1;
        const pa = this.pos(a);
        const pb = this.pos(b);
        this.painter.neck(c, pa.x, pa.y, a, pb.x, pb.y, b, pitch, vertical, this.clock);
      });
      c.globalAlpha = 1;
    };

    at.forEach((t, i) => {
      if (!t) return;
      if (i === ghost) {
        const p = this.pos(t);
        c.globalAlpha = 0.45;
        this.painter.tile(c, p.x, p.y, t, this.clock);
        c.globalAlpha = 1;
        c.strokeStyle = "rgba(255,255,255,.85)";
        c.lineWidth = Math.max(1.5, cell * 0.045);
        round(c, p.x, p.y, cell, cell, cell * 0.24);
        c.stroke();
      } else if (t.hold === 0) {
        this.drawTile(c, t);
      }
    });
    necks(false);
    necks(true);
    const still = (t: Tile | null, j: number): boolean =>
      t !== null && j !== ghost && settled(t) && this.pulse(t) === null;
    at.forEach((a, i) => {
      if (!a || rowOf(i) === SIZE - 1 || colOf(i) === SIZE - 1 || !still(a, i)) return;
      if ([i + 1, i + SIZE, i + SIZE + 1].every((j) => still(joined(a, j), j))) {
        const p = this.pos(a);
        this.painter.knot(c, p.x, p.y, a, at[i + SIZE]!, pitch);
      }
    });
  }

  // つながった時の弾みの進み具合(0〜1)。弾んでいなければ null
  private pulse(t: Tile): number | null {
    const k = (this.clock - t.pulseAt) / PULSE_MS;
    return k >= 0 && k < 1 ? k : null;
  }

  private drawTile(c: CanvasRenderingContext2D, t: Tile): void {
    const { cell } = this.layout;
    const { x, y } = this.pos(t);
    const pulse = this.pulse(t);
    const land = (this.clock - t.landedAt) / LAND_MS;
    const landing = land >= 0 && land < 1;
    if (pulse === null && !landing) {
      this.painter.tile(c, x, y, t, this.clock);
      return;
    }

    let sx = 1;
    let sy = 1;
    if (landing) {
      const q = Math.sin(land * Math.PI) * 0.1;
      sx += q * 0.6;
      sy -= q;
    }
    if (pulse !== null) {
      const q = Math.sin(pulse * Math.PI) * 0.15;
      sx += q;
      sy += q;
    }
    c.save();
    c.translate(x + cell / 2, y + (landing ? cell : cell / 2));
    c.scale(sx, sy);
    c.translate(-cell / 2, landing ? -cell : -cell / 2);
    this.painter.tile(c, 0, 0, t, this.clock);
    if (pulse !== null) {
      c.fillStyle = `rgba(255,255,255,${0.75 * (1 - pulse) ** 2})`;
      round(c, 0, 0, cell, cell, cell * 0.24);
      c.fill();
    }
    c.restore();
  }

  private drawHeld(c: CanvasRenderingContext2D, t: Tile): void {
    const { cell } = this.layout;
    const { x, y } = this.pos(t);
    const max = this.hold?.touch ? HOLD_SCALE_TOUCH : HOLD_SCALE;
    const s = 1 + (max - 1) * t.hold;
    c.save();
    c.translate(x + cell / 2, y + cell / 2);
    c.fillStyle = `rgba(6,18,48,${0.35 * t.hold})`;
    round(c, (-cell * s) / 2, (-cell * s) / 2 + cell * 0.16 * t.hold, cell * s, cell * s, cell * 0.28);
    c.fill();
    c.rotate(t.tilt);
    c.scale(s, s);
    this.painter.tile(c, -cell / 2, -cell / 2, t, this.clock, HOLD_SCALE_TOUCH);
    c.strokeStyle = `rgba(255,255,255,${t.hold})`;
    c.lineWidth = cell * 0.05;
    round(c, -cell / 2, -cell / 2, cell, cell, cell * 0.24);
    c.stroke();
    c.restore();
  }

  private drawNext(c: CanvasRenderingContext2D): void {
    const { x0, pitch, cell, nextY, nextH } = this.layout;
    this.nextShown.forEach(({ color, at }, col) => {
      const k = clamp((this.clock - at) / NEXT_MS, 0, 1);
      const x = x0 + col * pitch;
      if (this.frozen >= 1) {
        c.fillStyle = "#cfe4ef";
        round(c, x, nextY, cell, nextH, nextH * 0.36);
        c.fill();
        return;
      }
      const s = k < 1 ? Math.max(0.01, backOut(k)) : 1;
      c.globalAlpha = 1 - this.frozen * 0.8;
      c.drawImage(
        this.painter.next(color, cell, nextH),
        x + (cell * (1 - s)) / 2, nextY + (nextH * (1 - s)) / 2, cell * s, nextH * s,
      );
      c.globalAlpha = 1;
    });
  }

  // 残り時間が少ない時、盤面のふちを赤く明滅させる
  private drawDanger(c: CanvasRenderingContext2D): void {
    const { frame: f, cell } = this.layout;
    const beat = this.calm ? 0.6 : 0.5 + 0.5 * Math.sin(this.clock * 0.0095);
    c.save();
    c.globalAlpha = this.danger * (0.35 + 0.65 * beat);
    c.strokeStyle = "#ff4a5f";
    c.lineWidth = cell * 0.1;
    round(c, f.x + cell * 0.03, f.y + cell * 0.03, f.w - cell * 0.06, f.h - cell * 0.06, cell * 0.34);
    c.stroke();
    c.restore();
  }

  private drawCursor(c: CanvasRenderingContext2D, i: number): void {
    const { cell, pitch, x0, y0 } = this.layout;
    const o = cell * (0.05 + 0.02 * Math.sin(this.clock * 0.007));
    const x = x0 + colOf(i) * pitch - o;
    const y = y0 + rowOf(i) * pitch - o;
    const s = cell + o * 2;
    round(c, x, y, s, s, cell * 0.28);
    c.strokeStyle = "#12305e";
    c.lineWidth = cell * 0.15;
    c.stroke();
    c.strokeStyle = "#fff";
    c.lineWidth = cell * 0.075;
    c.stroke();
  }

  private drawFinger(c: CanvasRenderingContext2D, f: Hold): void {
    const { cell, pitch, x0, y0 } = this.layout;
    const x = x0 + f.u * pitch;
    const y = y0 + f.v * pitch;
    c.beginPath();
    c.arc(x, y, cell * 0.24, 0, Math.PI * 2);
    c.fillStyle = "rgba(255,255,255,.5)";
    c.fill();
    c.strokeStyle = "#12305e";
    c.lineWidth = cell * 0.06;
    c.stroke();
  }

  // 動かない部分(枠とくぼみ)。大きさが変わった時だけ描き直す
  private paintBackdrop(): HTMLCanvasElement {
    const { frame: f, cell, pitch, x0, y0, nextY, nextH, dpr } = this.layout;
    const el = document.createElement("canvas");
    el.width = Math.round(f.w * dpr);
    el.height = Math.round(f.h * dpr);
    const c = el.getContext("2d")!;
    c.scale(dpr, dpr);
    c.translate(-f.x, -f.y);
    c.fillStyle = "#17386d";
    round(c, f.x, f.y, f.w, f.h, cell * 0.36);
    c.fill();
    c.fillStyle = "#0f2850";
    for (let col = 0; col < SIZE; col++) {
      round(c, x0 + col * pitch, nextY, cell, nextH, nextH * 0.36);
      c.fill();
      for (let row = 0; row < SIZE; row++) {
        round(c, x0 + col * pitch, y0 + row * pitch, cell, cell, cell * 0.24);
        c.fill();
      }
    }
    return el;
  }

  // 使う画像を先に作っておき、遊び始めの引っかかりを防ぐ
  warmUp(): void {
    if (!this.drawable) return;
    for (const color of COLORS) {
      this.painter.full(color);
      this.painter.empty(color);
      this.painter.full(color, HOLD_SCALE_TOUCH);
      this.painter.empty(color, HOLD_SCALE_TOUCH);
      this.painter.warmJoins(color, this.layout.pitch);
    }
    this.painter.ice();
  }
}

const approach = (v: number, to: number, k: number): number =>
  Math.abs(to - v) < 0.002 ? to : v + (to - v) * k;

const settled = (t: Tile): boolean =>
  Math.abs(t.x - t.tx) < 0.05 && Math.abs(t.y - t.ty) < 0.05;

export const centerCell = idx(Math.floor(SIZE / 2), Math.floor(SIZE / 2));
