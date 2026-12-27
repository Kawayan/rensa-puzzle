// パネル1枚の絵。色のついたシロップが氷の器に入っている、という見立てで描く。
//   full  … シロップが満タン(通常の状態)
//   empty … シロップが抜けたあとの器。元の色がうっすら残る
//   ice   … 一時停止や終了時の、色の分からない氷
// 毎フレーム図形を描くと重いので、大きさごとに一度だけ描いて画像として使い回す。

import type { Color } from "./constants.js";

interface Syrup {
  hi: string;
  base: string;
  lo: string;
  empty: string;
  emptyLo: string;
  mark: string;
}

export const SYRUP: Record<Color, Syrup> = {
  // いちご
  red: { hi: "#ff7d8b", base: "#ee3d55", lo: "#c01d3b", empty: "#ffdfe3", emptyLo: "#f2b5be", mark: "rgba(255,255,255,.38)" },
  // ブルーハワイ
  blue: { hi: "#74cbff", base: "#2699ef", lo: "#0f6bc2", empty: "#d8eeff", emptyLo: "#a9d3f2", mark: "rgba(255,255,255,.42)" },
  // メロン
  green: { hi: "#6fe0a8", base: "#1fb36f", lo: "#0b834c", empty: "#d5f5e4", emptyLo: "#a3dcc0", mark: "rgba(255,255,255,.38)" },
  // レモン
  yellow: { hi: "#ffe680", base: "#ffc81f", lo: "#dd9500", empty: "#fff5cf", emptyLo: "#eed794", mark: "rgba(176,104,0,.42)" },
  // ぶどう
  purple: { hi: "#b996ff", base: "#8855df", lo: "#5f2fb0", empty: "#e9deff", emptyLo: "#c5b0ec", mark: "rgba(255,255,255,.38)" },
};

const RADIUS = 0.24;     // 角の丸み(1マス比)
const RIM = 0.075;       // 下側の厚み(1マス比)
const BAND = 0.2;        // 上側のつやの幅(1マス比)
const LINE_INSET = 0.05;  // 水面の線とパネルの端とのすき間(1マス比)
const JOIN_MARGIN = 0.22; // つなぎ目がパネルにかぶさる深さ(1マス比)
const NECK_REACH = 0.34; // この距離(マス)までずれても、つなぎ目が伸びてつながって見える

type Ctx = CanvasRenderingContext2D;

export interface TileState {
  color: Color;
  level: number;   // シロップの抜け具合 0=満タン 1=空
  frozen: number;  // 氷に戻った割合 0〜1(上から)
}

export class Painter {
  private cache = new Map<string, HTMLCanvasElement>();

  // size: 1マスの大きさ(CSS px) / dpr: 画素密度 / marks: 模様を描くか
  constructor(
    readonly size: number,
    readonly dpr: number,
    readonly marks: boolean,
  ) {}

  // ---- パネル ----
  // (x, y) を左上に、1枚描く。time は水面のゆらぎに使う(ms)
  tile(c: Ctx, x: number, y: number, t: TileState, time: number, scale = 1): void {
    const s = this.size;
    if (t.frozen >= 1) {
      c.drawImage(this.ice(scale), x, y, s, s);
      return;
    }
    if (t.level <= 0) {
      c.drawImage(this.full(t.color, scale), x, y, s, s);
    } else {
      c.drawImage(this.empty(t.color, scale), x, y, s, s);
      if (t.level < 1) this.liquid(c, x, y, t, time, scale);
    }
    if (t.frozen > 0) {
      c.save();
      c.beginPath();
      c.rect(x - 1, y - 1, s + 2, s * t.frozen + 1);
      c.clip();
      c.drawImage(this.ice(scale), x, y, s, s);
      c.restore();
    }
  }

  // 減っていくシロップ。水面より下だけを切り抜いて満タンの絵を重ねる
  private liquid(c: Ctx, x: number, y: number, t: TileState, time: number, scale: number): void {
    const s = this.size;
    const wave = (px: number): number => y + s * t.level + this.ripple(px, t.level, time);
    const seg = 12;

    c.save();
    c.beginPath();
    c.moveTo(x, y + s);
    for (let i = 0; i <= seg; i++) c.lineTo(x + (s * i) / seg, wave(x + (s * i) / seg));
    c.lineTo(x + s, y + s);
    c.closePath();
    c.clip();
    c.drawImage(this.full(t.color, scale), x, y, s, s);

    // しゅわしゅわと昇る泡
    c.fillStyle = "rgba(255,255,255,.55)";
    c.beginPath();
    for (let i = 0; i < 3; i++) {
      const phase = (time * 0.00055 * (1 + i * 0.35) + i * 0.37 + x * 0.013) % 1;
      const by = y + s * (0.95 - phase * 0.95);
      const bx = x + s * (0.26 + i * 0.24 + 0.04 * Math.sin(time * 0.006 + i * 2));
      const radius = s * (0.028 + i * 0.008);
      c.moveTo(bx + radius, by);
      c.arc(bx, by, radius, 0, Math.PI * 2);
    }
    c.fill();
    c.restore();

    // 水面のふち。角の丸みからはみ出さないよう、底に近いほど短くする
    const r = s * RADIUS;
    const edge = Math.min(r, s * t.level, s * (1 - t.level));
    const inset = s * LINE_INSET + r - Math.sqrt(r * r - (r - edge) ** 2);
    this.waterline(c, t.color, t.level, x + inset, x + s - inset, wave);
  }

  // 水面のゆらぎ。横に並んだパネルの波がつながるよう、盤面での x 座標から求める
  private ripple(px: number, level: number, time: number): number {
    const s = this.size;
    const amp = s * 0.035 * Math.min(1, level * 6, (1 - level) * 6);
    return amp * (Math.sin(px * (6.6 / s) + time * 0.009) + 0.5 * Math.sin(px * (11 / s) - time * 0.013));
  }

  private waterline(
    c: Ctx, color: Color, level: number, from: number, to: number, wave: (px: number) => number,
  ): void {
    if (to <= from) return;
    const seg = Math.max(2, Math.ceil(((to - from) / this.size) * 12));
    const alpha = c.globalAlpha;
    c.beginPath();
    for (let i = 0; i <= seg; i++) {
      const px = from + ((to - from) * i) / seg;
      if (i === 0) c.moveTo(px, wave(px));
      else c.lineTo(px, wave(px));
    }
    c.strokeStyle = SYRUP[color].hi;
    c.lineWidth = Math.max(1, this.size * 0.045);
    c.lineCap = "round";
    c.lineJoin = "round";
    c.globalAlpha = alpha * Math.min(1, (1 - level) * 10);
    c.stroke();
    c.globalAlpha = alpha;
  }

  // ---- つなぎ目 ----
  // 同色で隣り合う2枚 a→b の間を埋める。b は a の右(vertical=false)か下。
  // 角の丸みから接線のまま伸びて、水あめのようにくびれてつながる。
  // 位置がずれるほど細くなり、離れると切れる。パネルの縁を消すため、上に重ねて描く。
  neck(
    c: Ctx,
    ax: number, ay: number, a: TileState,
    bx: number, by: number, b: TileState,
    pitch: number, vertical: boolean, time: number,
  ): void {
    const s = this.size;
    const ice = Math.max(a.frozen, b.frozen);
    if (ice >= 1 || (vertical && b.frozen > 0)) return;
    if (!vertical && ice > 0) {
      // 上から凍っていく途中は、まだ凍っていない所だけつなぐ
      c.save();
      c.beginPath();
      c.rect(ax, Math.max(ay, by) + s * ice, bx - ax + s, s);
      c.clip();
      this.neck(c, ax, ay, { ...a, frozen: 0 }, bx, by, { ...b, frozen: 0 }, pitch, vertical, time);
      c.restore();
      return;
    }
    const dx = bx - ax - (vertical ? 0 : pitch);
    const dy = by - ay - (vertical ? pitch : 0);
    const off = Math.hypot(dx, dy) / s;
    if (off >= NECK_REACH) return;

    // 定位置どうしなら、描いておいた画像を貼るだけで済む
    const still = off < 0.004;
    const m = this.snap(s * JOIN_MARGIN);
    const draw = (full: boolean): void => {
      if (still) {
        const el = this.join(a.color, full, pitch, vertical);
        if (vertical) c.drawImage(el, ax, ay + s - m, s, pitch - s + m * 2);
        else c.drawImage(el, ax + s - m, ay, pitch - s + m * 2, s);
      } else {
        this.bridge(c, a.color, full, ax, ay, bx, by, vertical, 1 - off / NECK_REACH);
      }
    };

    // 高さ top〜bottom の範囲だけを描く。色の付いた所と抜けた所を重ねずに塗り分け、
    // 境目に下の色がにじまないようにする
    const band = (full: boolean, top: number, bottom: number): void => {
      if (bottom <= top) return;
      c.save();
      c.beginPath();
      c.rect(Math.min(ax, bx) - 1, top, Math.abs(bx - ax) + s + 2, bottom - top);
      c.clip();
      draw(full);
      c.restore();
    };

    if (vertical) {
      const top = ay + s * (1 - JOIN_MARGIN);
      const bottom = by + s * JOIN_MARGIN;
      const upper = Math.min(by, Math.max(top, ay + s * sink(a.level)));
      const lower = Math.min(bottom, by + s * b.level);
      if (upper <= top && lower <= by) {
        draw(true);
      } else if (upper >= by && lower >= bottom) {
        draw(false);
      } else {
        band(false, top, upper);
        band(true, upper, by);
        band(false, by, lower);
        band(true, lower, bottom);
      }
      // 下のパネルの上側のつやを消して、一続きのかたまりに見せる
      if (b.level < BAND && off < 0.15) {
        const cut = s * b.level;
        const el = this.cap(b.color);
        const k = el.height / m;
        const alpha = c.globalAlpha;
        c.globalAlpha = alpha * (1 - off / 0.15);
        c.drawImage(el, 0, cut * k, el.width, (m - cut) * k, bx, by + cut, s, m - cut);
        c.globalAlpha = alpha;
      }
      return;
    }

    const level = (a.level + b.level) / 2;
    if (level <= 0 || level >= 1) {
      draw(level <= 0);
      return;
    }
    // 左右のパネルの水面を、波の形のまま結ぶ
    const x0 = ax + s - m;
    const x1 = bx + m;
    const wave = (px: number): number => {
      const k = (px - x0) / (x1 - x0);
      return ay + s * a.level + (by - ay + s * (b.level - a.level)) * k + this.ripple(px, level, time);
    };
    const side = (full: boolean, edge: number): void => {
      c.save();
      c.beginPath();
      c.moveTo(x0, edge);
      for (let i = 0; i <= 6; i++) c.lineTo(x0 + ((x1 - x0) * i) / 6, wave(x0 + ((x1 - x0) * i) / 6));
      c.lineTo(x1, edge);
      c.closePath();
      c.clip();
      draw(full);
      c.restore();
    };
    side(false, Math.min(ay, by) - 1);
    side(true, Math.max(ay, by) + s + 1);
    if (level > RADIUS / 2 && level < 1 - RADIUS / 2) {
      const lap = s * (LINE_INSET + 0.05); // パネル側の線の端に少し重ね、線をとぎれさせない
      this.waterline(c, a.color, level, ax + s - lap, bx + lap, wave);
    }
  }

  // 2×2 で集まった時の、真ん中のすき間を埋める。a は左上、b は左下のパネル
  knot(c: Ctx, ax: number, ay: number, a: TileState, b: TileState, pitch: number): void {
    if (a.frozen >= 1 || b.frozen > 0) return;
    const s = this.size;
    const reach = s * 0.15;
    const x = ax + s - reach;
    const w = pitch - s + reach * 2;
    const top = ay + s - reach - s * RIM;
    const middle = ay + pitch;
    const bottom = middle + s * BAND;
    const upper = Math.min(middle, Math.max(top, ay + s * sink(a.level)));
    const lower = Math.min(bottom, middle + s * b.level);
    const { base, empty } = SYRUP[a.color];
    const fill = (color: string, from: number, to: number): void => {
      if (to <= from) return;
      c.fillStyle = color;
      c.fillRect(x, from, w, to - from);
    };
    // 同じ色を継ぎ足したり重ねたりすると境目が線になるので、色の変わり目でだけ分ける
    if (upper <= top && lower <= middle) {
      fill(base, top, bottom);
    } else if (upper >= middle) {
      fill(empty, top, lower);
      fill(base, lower, bottom);
    } else {
      fill(empty, top, upper);
      fill(base, upper, middle);
      fill(empty, middle, lower);
      fill(base, lower, bottom);
    }
  }

  // つなぎ目の画像をまとめて先に作る
  warmJoins(color: Color, pitch: number): void {
    for (const full of [true, false]) {
      this.join(color, full, pitch, true);
      this.join(color, full, pitch, false);
    }
    this.cap(color);
  }

  // 定位置でのつなぎ目の画像
  private join(color: Color, full: boolean, pitch: number, vertical: boolean): HTMLCanvasElement {
    const s = this.size;
    const m = this.snap(s * JOIN_MARGIN);
    const long = pitch - s + m * 2;
    const key = `join-${vertical ? "v" : "h"}-${full ? "full" : "empty"}-${color}`;
    return vertical
      ? this.sprite(key, s, long, (c) => this.bridge(c, color, full, 0, m - s, 0, m - s + pitch, true, 1))
      : this.sprite(key, long, s, (c) => this.bridge(c, color, full, m - s, 0, m - s + pitch, 0, false, 1));
  }

  // つなぎ目の形。k: 1=しっかりつながっている 0=切れる寸前
  private bridge(
    c: Ctx, color: Color, full: boolean,
    ax: number, ay: number, bx: number, by: number,
    vertical: boolean, k: number,
  ): void {
    const s = this.size;
    const p = SYRUP[color];
    const e = s * RADIUS * (1 - Math.SQRT1_2); // 角の丸みの、ちょうど45度の点
    const t = s * RIM;
    const gap = vertical ? by - ay - s + e * 2 : bx - ax - s + e * 2;
    if (gap <= 0) return;
    // 45度の接線どうしの交点。k が小さいほど中央へ寄せて細くする
    // 縁の色がパネルとの境目に線として残らないよう、本体の色を少しだけ重ねる
    const lap = 1.5 / this.dpr;
    const dip = gap / 2 + (s - e * 2 - gap / 2) * (1 - k);

    c.save();
    if (vertical) {
      const y0 = ay + s - e;
      const y1 = by + e;
      const my = (y0 + y1) / 2;
      const mx = (ax + bx) / 2;
      const shape = (lift: number): void => {
        c.beginPath();
        c.moveTo(ax + e, y0 - t - lap);
        c.lineTo(ax + e, y0 - lift);
        c.quadraticCurveTo(mx + e + dip, my - lift, bx + e, y1 - lift);
        c.lineTo(bx + e, y1);
        c.lineTo(bx + s - e, y1);
        c.lineTo(bx + s - e, y1 - lift);
        c.quadraticCurveTo(mx + s - e - dip, my - lift, ax + s - e, y0 - lift);
        c.lineTo(ax + s - e, y0 - t - lap);
        c.closePath();
      };
      shape(0);
      c.clip();
      // 縁の厚みは、くびれに向かって細くなって消える
      c.fillStyle = full ? p.lo : p.emptyLo;
      c.fillRect(Math.min(ax, bx), y0 - t, s + Math.abs(ax - bx), my - y0 + t);
      shape(t);
      c.fillStyle = full ? p.base : p.empty;
      c.fill();
    } else {
      const x0 = ax + s - e;
      const x1 = bx + e;
      const mx = (x0 + x1) / 2;
      const my = (ay + by) / 2;
      const shape = (lift: number, over: number): void => {
        c.beginPath();
        c.moveTo(x0 - over, ay + e);
        c.lineTo(x0, ay + e);
        c.quadraticCurveTo(mx, my + e + dip, x1, by + e);
        c.lineTo(x1 + over, by + e);
        c.lineTo(x1 + over, by + s - e - lift);
        c.lineTo(x1, by + s - e - lift);
        c.quadraticCurveTo(mx, my + s - e - dip - lift, x0, ay + s - e - lift);
        c.lineTo(x0 - over, ay + s - e - lift);
        c.closePath();
      };
      shape(0, 0);
      c.fillStyle = full ? p.lo : p.emptyLo;
      c.fill();
      shape(t, lap);
      c.fillStyle = full ? this.gloss(c, color, my) : p.empty;
      c.fill();
    }
    c.restore();
  }

  // 上につながっているパネルの、上側のつやを隠すふた。両肩だけは光を残す
  private cap(color: Color): HTMLCanvasElement {
    const s = this.size;
    const m = this.snap(s * JOIN_MARGIN);
    return this.sprite(`cap-${color}`, s, m, (c) => {
      round(c, 0, 0, s, s, s * RADIUS);
      c.clip();
      c.fillStyle = SYRUP[color].base;
      c.fillRect(0, 0, s, s * BAND);
      const g = c.createLinearGradient(0, 0, s, 0);
      g.addColorStop(0.02, "rgba(0,0,0,0)");
      g.addColorStop(0.12, "#000");
      g.addColorStop(0.88, "#000");
      g.addColorStop(0.98, "rgba(0,0,0,0)");
      c.globalCompositeOperation = "destination-in";
      c.fillStyle = g;
      c.fillRect(0, 0, s, m);
      c.globalCompositeOperation = "source-over";
      glint(c, s, 0.8);
    });
  }

  private gloss(c: Ctx, color: Color, y: number): CanvasGradient {
    const g = c.createLinearGradient(0, y, 0, y + this.size);
    g.addColorStop(0, SYRUP[color].hi);
    g.addColorStop(BAND, SYRUP[color].base);
    return g;
  }

  // 画素の境目にそろえる
  private snap(v: number): number {
    return Math.ceil(v * this.dpr) / this.dpr;
  }

  // ---- 予告(次に落ちてくる色) ----
  next(color: Color, w: number, h: number): HTMLCanvasElement {
    return this.sprite(`next-${color}`, w, h, (c) => {
      const p = SYRUP[color];
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, p.hi);
      g.addColorStop(0.4, p.base);
      g.addColorStop(1, p.base);
      c.fillStyle = g;
      round(c, 0, 0, w, h, h * 0.36);
      c.fill();
      rim(c, 0, 0, w, h, h * 0.36, h * 0.12, p.lo);
      if (this.marks) {
        const m = h * 0.78;
        drawMark(c, color, (w - m) / 2, (h - m) / 2, m);
      }
    });
  }

  // ---- 画像の生成 ----
  full(color: Color, scale = 1): HTMLCanvasElement {
    return this.square(`full-${color}`, scale, (c, s) => {
      const p = SYRUP[color];
      const g = c.createLinearGradient(0, 0, 0, s);
      g.addColorStop(0, p.hi);
      g.addColorStop(BAND, p.base);
      c.fillStyle = g;
      round(c, 0, 0, s, s, s * RADIUS);
      c.fill();
      rim(c, 0, 0, s, s, s * RADIUS, s * RIM, p.lo);
      if (this.marks) drawMark(c, color, s * 0.2, s * 0.2, s * 0.6);
      glint(c, s, 0.8);
    });
  }

  empty(color: Color, scale = 1): HTMLCanvasElement {
    return this.square(`empty-${color}`, scale, (c, s) => {
      const p = SYRUP[color];
      c.fillStyle = p.empty;
      round(c, 0, 0, s, s, s * RADIUS);
      c.fill();
      rim(c, 0, 0, s, s, s * RADIUS, s * RIM, p.emptyLo);
      if (this.marks) drawMark(c, color, s * 0.2, s * 0.2, s * 0.6, p.emptyLo);
      glint(c, s, 1);
    });
  }

  ice(scale = 1): HTMLCanvasElement {
    return this.square("ice", scale, (c, s) => {
      const g = c.createLinearGradient(0, 0, s, s);
      g.addColorStop(0, "#f4fbfe");
      g.addColorStop(1, "#cfe4ef");
      c.fillStyle = g;
      round(c, 0, 0, s, s, s * RADIUS);
      c.fill();
      rim(c, 0, 0, s, s, s * RADIUS, s * RIM, "#a5c6d8");
      // 氷の割れ目
      c.strokeStyle = "rgba(255,255,255,.9)";
      c.lineWidth = s * 0.03;
      c.lineCap = "round";
      c.lineJoin = "round";
      c.beginPath();
      c.moveTo(s * 0.62, s * 0.2);
      c.lineTo(s * 0.5, s * 0.42);
      c.lineTo(s * 0.68, s * 0.55);
      c.moveTo(s * 0.5, s * 0.42);
      c.lineTo(s * 0.3, s * 0.52);
      c.stroke();
      glint(c, s, 1);
    });
  }

  private square(key: string, scale: number, paint: (c: Ctx, s: number) => void): HTMLCanvasElement {
    const s = this.size * scale;
    return this.sprite(`${key}@${scale}`, s, s, (c) => paint(c, s));
  }

  private sprite(key: string, w: number, h: number, paint: (c: Ctx) => void): HTMLCanvasElement {
    let el = this.cache.get(key);
    if (!el) {
      el = document.createElement("canvas");
      el.width = Math.max(1, Math.round(w * this.dpr));
      el.height = Math.max(1, Math.round(h * this.dpr));
      const c = el.getContext("2d")!;
      c.scale(el.width / w, el.height / h);
      paint(c);
      this.cache.set(key, el);
    }
    return el;
  }
}

// 上のパネルの抜け具合から、下のつなぎ目まで含めた水面の高さ(1マス比)を求める。
// 底に近づいたら速めに吸い込ませ、パネルが空になる前につなぎ目も空にする
function sink(level: number): number {
  const from = 0.85;
  return level < from ? level : from + (level - from) * 3;
}

export function round(c: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
}

// 下側の厚み
function rim(
  c: Ctx, x: number, y: number, w: number, h: number, r: number, depth: number, color: string,
): void {
  c.save();
  round(c, x, y, w, h, r);
  c.clip();
  c.beginPath();
  c.rect(x - 1, y - 1, w + 2, h + 2);
  c.roundRect(x, y - depth, w, h, r);
  c.fillStyle = color;
  c.fill("evenodd");
  c.restore();
}

function glint(c: Ctx, s: number, alpha: number): void {
  c.fillStyle = `rgba(255,255,255,${alpha})`;
  round(c, s * 0.15, s * 0.1, s * 0.24, s * 0.075, s * 0.04);
  c.fill();
  c.beginPath();
  c.arc(s * 0.475, s * 0.1375, s * 0.0375, 0, Math.PI * 2);
  c.fill();
}

// 色だけに頼らず見分けられるよう、色ごとに形の違う模様をつける
function drawMark(c: Ctx, color: Color, x: number, y: number, s: number, ink = SYRUP[color].mark): void {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  c.fillStyle = c.strokeStyle = ink;
  c.lineWidth = 0.11;
  c.lineCap = "round";
  c.lineJoin = "round";
  c.beginPath();
  switch (color) {
    case "red": // いちご: 下向きの丸い三角
      c.moveTo(0.2, 0.26);
      c.lineTo(0.8, 0.26);
      c.lineTo(0.5, 0.8);
      c.closePath();
      c.lineWidth = 0.16;
      c.stroke();
      break;
    case "blue": // ブルーハワイ: 波
      for (const y0 of [0.3, 0.52, 0.74]) {
        c.moveTo(0.12, y0);
        c.bezierCurveTo(0.27, y0 - 0.2, 0.37, y0 - 0.02, 0.5, y0);
        c.bezierCurveTo(0.63, y0 + 0.02, 0.73, y0 + 0.2, 0.88, y0);
      }
      c.stroke();
      break;
    case "green": // メロン: 網目
      for (const d of [-0.24, 0, 0.24]) {
        const a = 0.36 - Math.abs(d) * 0.55;
        c.moveTo(0.5 + d - a, 0.5 + d + a);
        c.lineTo(0.5 + d + a, 0.5 + d - a);
        c.moveTo(0.5 + d - a, 0.5 - d - a);
        c.lineTo(0.5 + d + a, 0.5 - d + a);
      }
      c.lineWidth = 0.08;
      c.stroke();
      break;
    case "yellow": // レモン: 輪切り
      c.arc(0.5, 0.5, 0.38, 0, Math.PI * 2);
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI) / 3 + Math.PI / 6;
        c.moveTo(0.5 - 0.3 * Math.cos(a), 0.5 - 0.3 * Math.sin(a));
        c.lineTo(0.5 + 0.3 * Math.cos(a), 0.5 + 0.3 * Math.sin(a));
      }
      c.lineWidth = 0.085;
      c.stroke();
      break;
    case "purple": // ぶどう: 粒
      for (const [px, py] of [[0.27, 0.32], [0.73, 0.32], [0.5, 0.72]] as const) {
        c.moveTo(px + 0.18, py);
        c.arc(px, py, 0.18, 0, Math.PI * 2);
      }
      c.fill();
      break;
  }
  c.restore();
}
