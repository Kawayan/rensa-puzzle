// 盤面の上に重ねる演出(しぶき・得点の飛び出し)。ゲームの進行には影響しない。

import type { Color } from "./constants.js";
import { SYRUP, round } from "./painter.js";

type Ctx = CanvasRenderingContext2D;

const FONT =
  '"SF Pro Rounded", ui-rounded, "Arial Rounded MT Bold", "Hiragino Sans", "Yu Gothic UI", "Meiryo", system-ui, sans-serif';
const INK = "#12305e";

interface Drop {
  x: number; y: number; vx: number; vy: number;
  r: number; age: number; life: number; color: string; shard: boolean; spin: number;
}
interface Pop { x: number; y: number; age: number; color: string }
interface Label {
  x: number; y: number; age: number; life: number;
  text: string; sub: string; size: number; color: string; big: boolean;
}

const MAX_DROPS = 280;
const POP_MS = 220;

export class Fx {
  private drops: Drop[] = [];
  private pops: Pop[] = [];
  private labels: Label[] = [];

  clear(): void {
    this.drops = [];
    this.pops = [];
    this.labels = [];
  }

  // パネル1枚が消えた時のしぶき。(x, y) は中心、cell は1マスの大きさ
  burst(x: number, y: number, color: Color, cell: number, amount: number): void {
    const p = SYRUP[color];
    this.pops.push({ x, y, age: 0, color: p.hi });
    for (let i = 0; i < amount && this.drops.length < MAX_DROPS; i++) {
      const shard = i % 3 === 2;
      const a = Math.random() * Math.PI * 2;
      const v = cell * (2 + Math.random() * 5);
      this.drops.push({
        x: x + Math.cos(a) * cell * 0.25,
        y: y + Math.sin(a) * cell * 0.25,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - cell * 3.5,
        r: cell * (0.045 + Math.random() * 0.06),
        age: 0,
        life: 380 + Math.random() * 320,
        color: shard ? "#f4fbfe" : i % 2 ? p.base : p.hi,
        shard,
        spin: (Math.random() - 0.5) * 0.02,
      });
    }
  }

  label(x: number, y: number, text: string, sub: string, size: number, color: Color): void {
    this.labels.push({ x, y, age: 0, life: 820, text, sub, size, color: SYRUP[color].lo, big: false });
  }

  // 節目の連鎖。盤面を隠さないよう縁取りだけの大きな文字を短く出す
  milestone(x: number, y: number, text: string, size: number): void {
    this.labels.push({ x, y, age: 0, life: 1000, text, sub: "", size, color: "#d9293d", big: true });
  }

  update(dt: number, cell: number): void {
    const s = dt / 1000;
    const g = cell * 26;
    for (const d of this.drops) {
      d.age += dt;
      d.vy += g * s;
      d.x += d.vx * s;
      d.y += d.vy * s;
    }
    for (const p of this.pops) p.age += dt;
    for (const l of this.labels) l.age += dt;
    this.drops = this.drops.filter((d) => d.age < d.life);
    this.pops = this.pops.filter((p) => p.age < POP_MS);
    this.labels = this.labels.filter((l) => l.age < l.life);
  }

  draw(c: Ctx, cell: number): void {
    for (const p of this.pops) {
      const k = p.age / POP_MS;
      const s = cell * (0.9 + 0.45 * (1 - (1 - k) ** 3));
      c.globalAlpha = 0.8 * (1 - k);
      c.strokeStyle = p.color;
      c.lineWidth = cell * 0.12 * (1 - k);
      round(c, p.x - s / 2, p.y - s / 2, s, s, s * 0.3);
      c.stroke();
    }
    for (const d of this.drops) {
      const k = d.age / d.life;
      c.globalAlpha = k < 0.7 ? 1 : (1 - k) / 0.3;
      c.fillStyle = d.color;
      if (d.shard) {
        c.save();
        c.translate(d.x, d.y);
        c.rotate(d.spin * d.age);
        c.fillRect(-d.r, -d.r * 0.7, d.r * 2, d.r * 1.4);
        c.restore();
      } else {
        c.beginPath();
        c.arc(d.x, d.y, d.r * (1 - k * 0.5), 0, Math.PI * 2);
        c.fill();
      }
    }
    c.globalAlpha = 1;
    for (const l of this.labels) this.drawLabel(c, l);
    c.globalAlpha = 1;
  }

  private drawLabel(c: Ctx, l: Label): void {
    const k = l.age / l.life;
    const enter = Math.min(1, l.age / 160);
    const scale = l.big ? 0.7 + 0.3 * backOut(enter) + k * 0.12 : 0.4 + 0.6 * backOut(enter);
    c.save();
    c.translate(l.x, l.y - (l.big ? 0 : l.size * 0.9 * (1 - (1 - k) ** 2)));
    c.scale(scale, scale);
    const hold = l.big ? 0.35 : 0.6; // 大きな文字は盤面を隠さないよう早めに薄める
    c.globalAlpha = k < hold ? 1 : (1 - k) / (1 - hold);
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.lineJoin = "round";
    outlined(c, l.text, 0, 0, l.size, "#fff", l.color);
    if (l.sub) outlined(c, l.sub, 0, l.size * 0.82, l.size * 0.5, "#fff", INK);
    c.restore();
  }
}

function outlined(c: Ctx, text: string, x: number, y: number, size: number, fill: string, stroke: string): void {
  c.font = `900 ${size}px ${FONT}`;
  c.strokeStyle = stroke;
  c.lineWidth = size * 0.24;
  c.strokeText(text, x, y);
  c.fillStyle = fill;
  c.fillText(text, x, y);
}

export function backOut(t: number): number {
  const k = t - 1;
  return 1 + 2.7 * k * k * k + 1.7 * k * k;
}
