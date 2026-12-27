import test from "node:test";
import assert from "node:assert/strict";

import { Game } from "../dist/game.js";
import { Input } from "../dist/input.js";

globalThis.HTMLButtonElement ??= class HTMLButtonElement {};

// 画面座標はそのままマス単位で渡す。
function controls() {
  const swaps = [];
  const matches = [];
  const game = new Game(17, (e) => {
    if (e.type === "swap") swaps.push(e.to);
    if (e.type === "match") matches.push(e.added);
  });
  const field = Object.assign(new EventTarget(), {
    dataset: {}, focus() {}, setPointerCapture() {}, hasPointerCapture: () => false,
  });
  const view = { cursor: -1, forgetRect() {}, toPoint: (u, v) => ({ u, v }) };
  const originalWindow = globalThis.window;
  const keys = new EventTarget();
  globalThis.window = keys;
  let input;
  try {
    input = new Input(field, view, { game: () => game, onGrab() {}, onDrop() {} });
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
  function send(type, clientX, clientY) {
    field.dispatchEvent(Object.assign(new Event(type), {
      pointerId: 1, button: 0, pointerType: "touch", clientX, clientY,
    }));
  }
  function press(code) {
    keys.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { code }));
  }
  return { game, input, view, press, send, swaps, matches };
}

function startDrag() {
  const board = controls();
  board.send("pointerdown", 0.5, 0.5);
  return board;
}

test("キーボード開始時は中央が見え、最初の1打で移動し、復帰時だけ位置を引き継ぐ", () => {
  const { input, view, game, press } = controls();
  input.showCursor(true);
  assert.equal(view.cursor, 36);
  press("ArrowUp");
  assert.equal(view.cursor, 28);
  press("Space");
  press("KeyA");
  assert.equal(game.heldCell, 27);
  input.cancel();
  assert.equal(game.heldCell, -1);
  assert.equal(view.cursor, -1);
  input.showCursor(true);
  assert.equal(view.cursor, 27);
  press("ArrowDown");
  assert.equal(view.cursor, 35);
  input.resetCursor();
  input.showCursor(true);
  assert.equal(view.cursor, 36);
});

test("タッチ中はカーソルを隠し、指を離した位置からWASDの1打目で動く", () => {
  const { input, view, send, press } = controls();
  input.showCursor(true);
  send("pointerdown", 0.5, 0.5);
  press("KeyS");
  assert.equal(view.cursor, -1);
  send("pointerup", 1.5, 0.5);
  assert.equal(view.cursor, -1);
  press("KeyS");
  assert.equal(view.cursor, 9);
});

test("ドラッグ中に停止しタッチで復帰しても、盤外を指す矢印で現在地が分かる", () => {
  const { input, game, view, send, press } = startDrag();
  send("pointermove", 2.5, 0.5);
  assert.equal(game.heldCell, 2);
  input.cancel();
  input.showCursor(false);
  assert.equal(view.cursor, -1);
  press("ArrowUp");
  assert.equal(view.cursor, 2);
  press("ArrowLeft");
  assert.equal(view.cursor, 1);
});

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
