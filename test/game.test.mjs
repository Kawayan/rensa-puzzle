// ルールの単体テスト。実行: npm test (ビルド後の dist/ を対象にする)
import test from "node:test";
import assert from "node:assert/strict";

import { Game } from "../dist/game.js";
import { findComponents, idx } from "../dist/grid.js";
import { FADE_MS, FALL_MS, MIN_MATCH, SIZE, SPEED_STEP_MS, TIME_LIMIT_MS, clearTier } from "../dist/constants.js";

const KEY = { r: "red", b: "blue", g: "green", y: "yellow", p: "purple" };

// 文字の盤面からゲームを作る。'.' は連結しない市松模様で埋める
function gameFrom(rows) {
  const events = [];
  const game = new Game(1, (e) => events.push(e));
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const ch = rows[r]?.[c] ?? ".";
      game.board[idx(r, c)].color = ch === "." ? ((r + c) % 2 ? "yellow" : "purple") : KEY[ch];
    }
  }
  return { game, events, of: (type) => events.filter((e) => e.type === type) };
}

const run = (game, ms, step = 10) => {
  for (let t = 0; t < ms; t += step) game.update(step);
};

test("初期盤面に5個以上のかたまりが無く、同じシードなら同じ盤面になる", () => {
  for (let seed = 0; seed < 300; seed++) {
    const g = new Game(seed);
    assert.ok(findComponents(g.board).every((c) => c.length < MIN_MATCH), `seed ${seed}`);
  }
  const colors = (s) => new Game(s).board.map((p) => p.color).join();
  assert.equal(colors(42), colors(42));
  assert.notEqual(colors(42), colors(43));
});

test("4個では消えず、5個目をつなぐと色が抜け始めて時間が回復する", () => {
  const { game, of } = gameFrom(["rrrr....", "....r..."]);
  run(game, 4000);
  assert.equal(of("match").length, 0);
  const before = game.timeLeft;

  game.grab(idx(1, 4));
  game.moveHeld(idx(0, 4));
  assert.equal(of("swap")[0].linked, 5);
  assert.equal(of("match").length, 1);
  assert.equal(of("match")[0].cells[0], idx(0, 4), "つなげた位置が演出の起点");
  assert.equal(game.timeLeft, before + 5 * 500);
});

test("上限30秒までの実際の回復量を通知する", () => {
  for (const missing of [0, 100]) {
    const { game, of } = gameFrom(["rrrr....", "....r..."]);
    game.update(missing);
    game.grab(idx(1, 4));
    game.moveHeld(idx(0, 4));
    assert.equal(game.timeLeft, TIME_LIMIT_MS);
    assert.equal(of("match")[0].recoveredMs, missing);
  }
});

test("2組が同時にそろうと、回復の通知も上限を適用した合計と一致する", () => {
  for (const missing of [3000, 7500]) {
    const amounts = [];
    const game = new Game(12, (e) => {
      if (e.type === "match") amounts.push(e.recoveredMs);
    });
    game.timeLeft -= missing;
    game.grab(36);
    game.moveHeld(44);
    assert.deepEqual(amounts, [2500, Math.min(2500, missing - 2500)]);
    assert.equal(game.timeLeft, TIME_LIMIT_MS - missing + Math.min(5000, missing));
  }
});

test("色が抜けきると消えて得点になり、予告の色が落ちてくる", () => {
  const { game, of } = gameFrom(["", "", "", "", "", "", "", "rrrrr..."]);
  game.nextColors = ["blue", "green", "blue", "green", "blue", "red", "red", "red"];
  game.grab(idx(7, 0));
  game.release();
  run(game, FADE_MS - 20);
  assert.equal(game.score, 0);
  run(game, 40);
  assert.equal(game.score, 5);
  assert.equal(game.cleared, 5);
  assert.equal(game.chain, 1);
  assert.deepEqual(of("fall")[0].drops, [1, 1, 1, 1, 1, 0, 0, 0]);
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((c) => game.board[idx(0, c)].color),
    ["blue", "green", "blue", "green", "blue"],
  );
  assert.ok(game.board.every(Boolean), "空きマスは残らない");
});

test("連鎖中は倍率が上がり、落ち着くと0に戻る", () => {
  const { game, of } = gameFrom(["rrrrr...", "", "", "", "", "", "", "bbbbb..."]);
  game.grab(idx(0, 0));
  game.release();
  // 先に赤だけ始めたことにして、青を遅らせる
  for (let c = 0; c < 5; c++) game.board[idx(7, c)].fadingSince = 500;
  run(game, FADE_MS + 20);
  assert.equal(game.score, 5);
  run(game, 500);
  assert.equal(game.score, 5 + 10, "2連鎖目は2倍");
  assert.equal(game.maxChain, 2);
});

test("消去の期限を2つまたぐフレームでも、連鎖・得点・補充順が変わらない", () => {
  function play(step) {
    const events = [];
    const game = new Game(0, (e) => events.push([game.time, e.type]));
    game.update(100);
    game.grab(22);
    game.moveHeld(30);
    game.update(20);
    game.moveHeld(29);
    game.release();
    run(game, 2440 - game.time);
    run(game, 40, step); // 消去は2450msと2470ms
    const { score, chain, cleared, board, nextColors } = game;
    return { score, chain, cleared, board, nextColors, events };
  }
  const slow = play(40);
  assert.equal(slow.score, 15);
  assert.equal(slow.chain, 2);
  assert.equal(slow.cleared, 10);
  assert.deepEqual(slow, play(10));
});

test("同時に消えた2組は1連鎖としてまとめて数える", () => {
  const { game, of } = gameFrom(["rrrrr...", "bbbbb..."]);
  game.grab(0);
  game.release();
  game.update(FADE_MS);
  assert.equal(game.score, 10);
  assert.equal(game.chain, 1);
  assert.equal(of("vanish").length, 1);
  assert.equal(of("vanish")[0].groups.length, 2);
});

test("10連鎖で次の消去期限が過去になった場合は、時刻を戻さずその場で消す", () => {
  const { game } = gameFrom(["rrrrr...", "bbbbb..."]);
  game.grab(0);
  game.release();
  game.chain = 9;
  for (let c = 0; c < 5; c++) game.board[idx(1, c)].fadingSince = 20;
  game.update(FADE_MS);
  assert.equal(game.time, FADE_MS);
  assert.equal(game.chain, 11);
  assert.equal(game.score, 5 * 10 + 5 * 11);
});

test("消えかけに同色を継ぎ足すと、全体のタイマーが最初に戻る", () => {
  const { game, of } = gameFrom(["rrrrr...", "......r."]);
  game.grab(idx(0, 0));
  game.release();
  run(game, 2000);
  game.grab(idx(1, 6));
  game.moveHeld(idx(1, 5));
  assert.equal(of("match").length, 1, "斜めはつながらない");
  game.moveHeld(idx(0, 5));
  assert.equal(of("match").length, 2);
  assert.equal(of("match")[1].refill, true);
  assert.equal(of("match")[1].added, 1, "回復は増えたぶんだけ");
  assert.equal(game.fadeProgress(game.board[idx(0, 0)]), 0);
});

test("時間切れでも、消えかけと落下が終わるまで決着を待つ", () => {
  const { game, of } = gameFrom(["", "", "", "", "", "", "", "rrrrr..."]);
  game.grab(idx(7, 0));
  game.release();
  game.timeLeft = 1;
  run(game, 1000);
  assert.equal(game.timeLeft, 0);
  assert.equal(game.over, false);
  run(game, FADE_MS - 1000 + FALL_MS - 40);
  assert.equal(game.over, false, "落下中も待つ");
  for (let i = 0; i < 2000 && !game.over; i++) game.update(10);
  assert.equal(game.over, true);
  assert.equal(of("over").length, 1);
});

test("落下が重なっても、最後の着地まで連鎖が途切れない", () => {
  const { game } = gameFrom(["rrrrr...", "", "", "", "", "", "", "bbbbb..."]);
  game.grab(idx(0, 0));
  game.release();
  for (let c = 0; c < 5; c++) game.board[idx(7, c)].fadingSince = FALL_MS - 50;
  run(game, FADE_MS + FALL_MS - 50 + 60); // 2つ目が消えた直後。1つ目の着地も過ぎている
  assert.equal(game.chain, 2);
  run(game, FALL_MS - 80);
  assert.equal(game.falling, true);
  assert.equal(game.chain, 2);
});

test("落下中の無関係なタップや入れ替えで、継ぎ足しや時間回復が起きない", () => {
  for (const action of ["何もしない", "タップ", "入れ替え"]) {
    const game = new Game(2);
    game.grab(27);
    game.moveHeld(19);
    game.update(100);
    game.moveHeld(18);
    game.release();
    run(game, 2400 - game.time);
    assert.ok(game.falling);
    if (action !== "何もしない") {
      game.grab(63);
      if (action === "入れ替え") game.moveHeld(62);
      game.release();
    }
    run(game, 300);
    assert.equal(game.score, 15, action);
    assert.equal(game.cleared, 10, action);
    assert.equal(game.timeLeft, 27400, action);
  }
});

test("落下が重なるとき、後から落ちたパネルは自身の着地まで判定に加わらない", () => {
  const { game } = gameFrom(["", "", "", "", "", "", "...bbbbb", "rrrrr..."]);
  game.nextColors.fill("green");
  game.grab(56);
  game.release();
  for (let c = 3; c < 8; c++) game.board[idx(6, c)].fadingSince = 100;
  game.update(FADE_MS);
  game.nextColors.fill("red");
  run(game, FALL_MS);
  assert.equal(game.board[3].fadingSince, null);
  game.update(100);
  assert.equal(game.board[3].fadingSince, FADE_MS + FALL_MS + 100);
});

test("着地と消去が同時なら、着地で継ぎ足したかたまりは消えない", () => {
  const { game, of } = gameFrom(["bbbbb...", "", "", "", "", "", "", "rrrrr..."]);
  game.nextColors.fill("blue");
  game.grab(56);
  game.release();
  for (let c = 0; c < 5; c++) game.board[c].fadingSince = FALL_MS;
  game.update(FADE_MS + FALL_MS);
  assert.equal(game.cleared, 5);
  assert.equal(of("match").at(-1).refill, true);
  assert.equal(game.board[0].fadingSince, game.time);
});

test("つかんだパネルが消えたら手から離れ、下が消えたら位置が追従する", () => {
  const a = gameFrom(["rrrrr..."]);
  a.game.grab(idx(0, 0));
  a.game.release();
  a.game.grab(idx(0, 2));
  run(a.game, FADE_MS + 20);
  assert.equal(a.game.held, null);
  assert.equal(a.of("heldLost").length, 1);

  const b = gameFrom(["", "", "", "", "", "", "", "rrrrr..."]);
  b.game.grab(idx(7, 0));
  b.game.release();
  b.game.grab(idx(3, 2));
  const id = b.game.held.id;
  run(b.game, FADE_MS + 20);
  assert.equal(b.game.heldCell, idx(4, 2));
  assert.equal(b.game.held.id, id);
});

test("レベルは5秒ごとに上がり、時間の減りも速くなる", () => {
  const g = new Game(3);
  assert.equal(g.level, 1);
  run(g, SPEED_STEP_MS);
  assert.equal(g.level, 2);
  assert.ok(g.speedRate > 1);
  assert.equal(g.timeLeft, TIME_LIMIT_MS - SPEED_STEP_MS);
  const oneFrame = new Game(3);
  oneFrame.update(SPEED_STEP_MS + 20);
  g.update(20);
  assert.equal(g.timeLeft, oneFrame.timeLeft);
});

test("消えた時の演出は2・5・10連鎖で段階が上がる", () => {
  const tiers = [0, 1, 2, 4, 5, 9, 10, 50].map(clearTier);
  assert.deepEqual(tiers, [0, 0, 1, 1, 2, 2, 3, 3]);
});
