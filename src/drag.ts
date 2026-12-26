// ドラッグの軌跡を「通過したマスの列」に変換する。
//
// ポインタイベントは飛び飛びに届くため、素早く動かすと途中のマスを飛び越える。
// 2点間を細かくたどって通過したマスを漏れなく拾い、あわせて次の2点を整える。
//   - 境界線上の手ブレで行ったり来たりしない(ヒステリシス)
//   - マスの角をかすめただけの時は、寄り道せず斜めに1回で移る

import {
  DRAG_CORNER,
  DRAG_CORNER_MAX,
  DRAG_HYSTERESIS,
  DRAG_SAMPLE,
  SIZE,
} from "./constants.js";
import { clamp, idx } from "./grid.js";

// 位置はマス単位の連続座標。マス(row, col) は u∈[col, col+1), v∈[row, row+1)
export interface DragPoint {
  u: number;
  v: number;
}

const EDGE = 1e-6;
const inside = (x: number): number => clamp(x, 0, SIZE - EDGE);

export function pointToCell(p: DragPoint): number {
  return idx(Math.floor(inside(p.v)), Math.floor(inside(p.u)));
}

// 1軸ぶんの判定。境界を十分に越えていれば移動先を、そうでなければ現在地を返す
function axisCell(current: number, x: number): number {
  if (x >= current + 1 + DRAG_HYSTERESIS) return Math.floor(x);
  if (x <= current - DRAG_HYSTERESIS) return Math.floor(x);
  return current;
}

// 進行方向の境界までの距離と、境界をどれだけ越えたか
const ahead = (cell: number, x: number, dir: number): number =>
  dir > 0 ? cell + 1 - x : x - cell;
const crossed = (cell: number, x: number, dir: number): number => -ahead(cell, x, dir);

// (row, col) に置かれているパネルが from → to と動いた時に通るマスを順に返す。
// 返す列は必ず隣(斜めを含む)へ1マスずつ進む。
// settle=true は指を離した時用。斜め移動の様子見をせず、いまの位置で確定させる。
export function traceCells(
  row: number,
  col: number,
  from: DragPoint,
  to: DragPoint,
  settle = false,
): number[] {
  const u0 = inside(from.u);
  const v0 = inside(from.v);
  const du = inside(to.u) - u0;
  const dv = inside(to.v) - v0;
  const dirU = Math.sign(du);
  const dirV = Math.sign(dv);
  const major = Math.max(Math.abs(du), Math.abs(dv));
  const diagonal = !settle && Math.min(Math.abs(du), Math.abs(dv)) > 0.35 * major;
  const steps = Math.max(1, Math.ceil(Math.hypot(du, dv) / DRAG_SAMPLE));
  const out: number[] = [];

  for (let i = 1; i <= steps; i++) {
    const u = u0 + (du * i) / steps;
    const v = v0 + (dv * i) / steps;
    const nc = axisCell(col, u);
    const nr = axisCell(row, v);
    if (nc === col && nr === row) continue;

    // 片方の軸だけ境界を越え、もう片方の境界も目前なら、斜め移動とみて少し待つ
    if (diagonal && (nc === col) !== (nr === row)) {
      const over = nr === row ? crossed(col, u, dirU) : crossed(row, v, dirV);
      const near = nr === row ? ahead(row, v, dirV) : ahead(col, u, dirU);
      const next = nr === row ? row + dirV : col + dirU;
      if (next >= 0 && next < SIZE && over < DRAG_CORNER_MAX && near < DRAG_CORNER) continue;
    }

    while (nc !== col || nr !== row) {
      col += Math.sign(nc - col);
      row += Math.sign(nr - row);
      out.push(idx(row, col));
    }
  }
  return out;
}
