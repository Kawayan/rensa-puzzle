import test from "node:test";
import assert from "node:assert/strict";

import { Game } from "../dist/game.js";
import { Input } from "../dist/input.js";

// 画面座標はそのままマス単位で渡し、左上の中心からドラッグを始める。
function startDrag() {
  const swaps = [];
  const matches = [];
  const game = new Game(17, (e) => {
    if (e.type === "swap") swaps.push(e.to);
    if (e.type === "match") matches.push(e.added);
  });
  const field = Object.assign(new EventTarget(), {
    dataset: {}, focus() {}, setPointerCapture() {}, hasPointerCapture: () => false,
  });
  const view = { forgetRect() {}, toPoint: (u, v) => ({ u, v }) };
  const originalWindow = globalThis.window;
  globalThis.window = new EventTarget();
  try {
    new Input(field, view, { game: () => game, onGrab() {}, onDrop() {} });
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
  function send(type, clientX, clientY) {
    field.dispatchEvent(Object.assign(new Event(type), {
      pointerId: 1, button: 0, pointerType: "touch", clientX, clientY,
    }));
  }
  send("pointerdown", 0.5, 0.5);
  return { game, send, swaps, matches };
}

test("終点が指を離した時に届いても、通るマスと5個の成立が変わらない", () => {
  const a = startDrag();
  a.send("pointermove", 2.5, 1.5);
  a.send("pointerup", 2.5, 1.5);
  const b = startDrag();
  b.send("pointerup", 2.5, 1.5);
  assert.deepEqual(a.swaps, [1, 9, 10]);
  assert.deepEqual(a.matches, [5]);
  assert.deepEqual(b.swaps, a.swaps);
  assert.deepEqual(b.matches, a.matches);
  assert.deepEqual(b.game.board, a.game.board);
  assert.equal(b.game.heldCell, -1);
});

test("角で斜め移動を待っていても、離した位置で移動を確定する", () => {
  const { send, swaps } = startDrag();
  send("pointermove", 1.12, 0.91);
  assert.deepEqual(swaps, []);
  send("pointerup", 1.12, 0.91);
  assert.deepEqual(swaps, [1]);
});

test("最後の区間でも、角をかすめたマスには寄り道しない", () => {
  const { send, swaps } = startDrag();
  send("pointermove", 1.5, 0.5);
  send("pointerup", 2.5, 1.35);
  assert.deepEqual(swaps, [1, 10]);
});

test("キャンセル時の座標では入れ替えずに手を離す", () => {
  const { send, game, swaps } = startDrag();
  send("pointermove", 1.5, 0.5);
  send("pointercancel", 2.5, 1.5);
  assert.deepEqual(swaps, [1]);
  assert.equal(game.heldCell, -1);
});
