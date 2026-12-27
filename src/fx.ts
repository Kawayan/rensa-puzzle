// 盤面の上に重ねる演出(しぶき・得点の飛び出し)。ゲームの進行には影響しない。

import type { ClearTier, Color } from "./constants.js";
import { SYRUP, round } from "./painter.js";

type Ctx = CanvasRenderingContext2D;

const FONT =
  '"SF Pro Rounded", ui-rounded, "Arial Rounded MT Bold", "Hiragino Sans", "Yu Gothic UI", "Meiryo", system-ui, sans-serif';
const INK = "#12305e";

interface Drop {
  x: number; y: number; vx: number; vy: number;
  r: number; age: number; life: number; color: string; shard: boolean; spin: number;
}
interface Pop { x: number; y: number; age: number; color: string; grow: number }
interface Flash { x: number; y: number; w: number; h: number; r: number; age: number; power: number; color: string }
interface Label {
  x: number; y: number; age: number; life: number;
  text: string; sub: string; subSize: number; size: number; color: string; big: boolean;
  sprite?: LabelSprite;
}
interface LabelSprite { image: HTMLCanvasElement; width: number; height: number }

const MAX_DROPS = 280;
const POP_MS = 220;
const FLASH_MS = 460;

// 連鎖の段階(clearTier)ごとの派手さ。
// drops: しぶきの量 / reach: 飛ぶ勢い / ring: 輪の広がり / flash: 盤面のふちの光 / sub: 連鎖数の文字の大きさ
const TIERS: Record<ClearTier, { drops: number; reach: number; ring: number; flash: number; sub: number }> = {
  0: { drops: 0.6, reach: 0.8, ring: 0.3, flash: 0, sub: 0.5 },
  1: { drops: 1, reach: 1, ring: 0.45, flash: 0, sub: 0.52 },
  2: { drops: 1.3, reach: 1.2, ring: 0.65, flash: 0.55, sub: 0.6 },
  3: { drops: 1.7, reach: 1.45, ring: 0.9, flash: 1, sub: 0.7 },
};

export class Fx {
  private drops: Drop[] = [];
  private pops: Pop[] = [];
  private labels: Label[] = [];
  private flashes: Flash[] = [];

  clear(): void {
    this.drops = [];
    this.pops = [];
    this.labels = [];
    this.flashes = [];
  }

  // パネル1枚が消えた時のしぶき。(x, y) は中心、cell は1マスの大きさ
  burst(x: number, y: number, color: Color, cell: number, amount: number, tier: ClearTier): void {
    const p = SYRUP[color];
    const { drops, reach, ring } = TIERS[tier];
    this.pops.push({ x, y, age: 0, color: p.hi, grow: ring });
    for (let i = 0; i < Math.round(amount * drops) && this.drops.length < MAX_DROPS; i++) {
      const shard = i % 3 === 2;
      const a = Math.random() * Math.PI * 2;
      const v = cell * (2 + Math.random() * 5) * reach;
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

  // 連鎖が伸びてきたら、盤面のふちを消えた色で光らせる
  flash(x: number, y: number, w: number, h: number, r: number, color: Color, tier: ClearTier): void {
    const power = TIERS[tier].flash;
    if (power > 0) this.flashes = [{ x, y, w, h, r, age: 0, power, color: SYRUP[color].base }];
  }

  label(x: number, y: number, text: string, sub: string, size: number, color: Color, tier: ClearTier): void {
    this.labels.push({
      x, y, age: 0, life: 820, text, sub, subSize: size * TIERS[tier].sub, size, color: SYRUP[color].lo, big: false,
    });
  }

  // 節目の連鎖。盤面を隠さないよう縁取りだけの大きな文字を短く出す
  milestone(x: number, y: number, text: string, size: number): void {
    this.labels.push({ x, y, age: 0, life: 1000, text, sub: "", subSize: 0, size, color: "#d9293d", big: true });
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
    for (const f of this.flashes) f.age += dt;
    this.drops = this.drops.filter((d) => d.age < d.life);
    this.pops = this.pops.filter((p) => p.age < POP_MS);
    this.labels = this.labels.filter((l) => l.age < l.life);
    this.flashes = this.flashes.filter((f) => f.age < FLASH_MS);
  }

  draw(c: Ctx, cell: number): void {
    for (const f of this.flashes) {
      // 紺の枠の上に白い光、その外へ消えた色の輪。空と海のどちらが背景でも見える組み合わせ
      const k = f.age / FLASH_MS;
      const out = cell * (0.06 + 0.5 * f.power * (1 - (1 - k) ** 3));
      c.strokeStyle = f.color;
      c.globalAlpha = f.power * (1 - k);
      c.lineWidth = cell * 0.16 * f.power * (1 - k * 0.7);
      round(c, f.x - out, f.y - out, f.w + out * 2, f.h + out * 2, f.r + out);
      c.stroke();
      const line = cell * 0.09;
      c.strokeStyle = "#fff";
      c.globalAlpha = f.power * (1 - k) ** 1.5;
      c.lineWidth = line;
      round(c, f.x + line / 2, f.y + line / 2, f.w - line, f.h - line, f.r - line / 2);
      c.stroke();
    }
    c.globalAlpha = 1;
    for (const p of this.pops) {
      const k = p.age / POP_MS;
      const s = cell * (0.9 + p.grow * (1 - (1 - k) ** 3));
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
    const { image, width, height } = l.sprite ??= paintLabel(l);
    c.drawImage(image, -width / 2, -l.size, width, height);
    c.restore();
  }
}

// 文字の形は表示中ずっと同じ。縁取りまで一度だけ描き、ラベルの寿命と共に破棄する。
function paintLabel(l: Label): LabelSprite {
  const image = document.createElement("canvas");
  const c = image.getContext("2d")!;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  c.font = `900 ${l.size}px ${FONT}`;
  let width = c.measureText(l.text).width;
  if (l.sub) {
    c.font = `900 ${l.subSize}px ${FONT}`;
    width = Math.max(width, c.measureText(l.sub).width);
  }
  image.width = Math.ceil((width + l.size * 0.65) * dpr);
  image.height = Math.ceil((2 * l.size + l.subSize) * dpr);
  c.setTransform(dpr, 0, 0, dpr, image.width / 2, l.size * dpr);
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.lineJoin = "round";
  outlined(c, l.text, 0, 0, l.size, "#fff", l.color);
  if (l.sub) outlined(c, l.sub, 0, l.size * 0.57 + l.subSize * 0.5, l.subSize, "#fff", INK);
  return { image, width: image.width / dpr, height: image.height / dpr };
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
