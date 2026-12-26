import test from "node:test";
import assert from "node:assert/strict";

import { traceCells, pointToCell } from "../dist/drag.js";
import { idx } from "../dist/grid.js";

const at = (row, col) => ({ u: col + 0.5, v: row + 0.5 });
const cells = (...list) => list.map(([r, c]) => idx(r, c));

test("1イベントで何マス飛んでも、途中のマスを順に通る", () => {
  assert.deepEqual(
    traceCells(0, 0, at(0, 0), at(0, 6)),
    cells([0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [0, 6]),
  );
  assert.deepEqual(traceCells(5, 2, at(5, 2), at(2, 2)), cells([4, 2], [3, 2], [2, 2]));
});

test("まっすぐ斜めなら斜めに進む", () => {
  assert.deepEqual(traceCells(0, 0, at(0, 0), at(3, 3)), cells([1, 1], [2, 2], [3, 3]));
});

test("角をわずかにかすめただけなら寄り道しない", () => {
  assert.deepEqual(traceCells(0, 0, { u: 0.55, v: 0.45 }, { u: 1.55, v: 1.45 }), cells([1, 1]));
});

test("はっきり曲がった時は曲がり角のマスを通る", () => {
  const a = traceCells(0, 0, at(0, 0), at(0, 1));
  const b = traceCells(0, 1, at(0, 1), at(1, 1));
  assert.deepEqual([...a, ...b], cells([0, 1], [1, 1]));
});

test("境界線上の細かな揺れでは入れ替わらない", () => {
  let p = { u: 0.97, v: 0.5 };
  for (const u of [1.03, 0.98, 1.05, 0.96, 1.02]) {
    const q = { u, v: 0.5 };
    assert.deepEqual(traceCells(0, 0, p, q), []);
    p = q;
  }
});

test("境界に沿って動かしても、隣の列へは進める", () => {
  assert.deepEqual(
    traceCells(2, 3, { u: 3.5, v: 3.04 }, { u: 6.5, v: 3.04 }),
    cells([2, 4], [2, 5], [2, 6]),
  );
});

test("盤の外まで動かしても端のマスで止まる", () => {
  assert.deepEqual(traceCells(0, 6, at(0, 6), { u: 12, v: -3 }), cells([0, 7]));
  assert.equal(pointToCell({ u: 99, v: -5 }), idx(0, 7));
});

test("どんな動きでも、返す列は必ず隣のマスへ1つずつ進む", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let n = 0; n < 3000; n++) {
    const from = { u: rnd() * 8, v: rnd() * 8 };
    const to = { u: rnd() * 9 - 0.5, v: rnd() * 9 - 0.5 };
    let r = Math.floor(from.v);
    let c = Math.floor(from.u);
    for (const cell of traceCells(r, c, from, to, n % 2 === 0)) {
      const nr = Math.floor(cell / 8);
      const nc = cell % 8;
      assert.ok(Math.max(Math.abs(nr - r), Math.abs(nc - c)) === 1);
      r = nr;
      c = nc;
    }
    assert.ok(Math.abs(c + 0.5 - Math.min(8, Math.max(0, to.u))) <= 0.85);
    assert.ok(Math.abs(r + 0.5 - Math.min(8, Math.max(0, to.v))) <= 0.85);
  }
});
