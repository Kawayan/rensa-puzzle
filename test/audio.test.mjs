import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";

globalThis.navigator ??= {};
globalThis.matchMedia = () => ({ matches: false });

// Web Audio のうち、再生予約と停止時刻だけを記録する。
const connect = (node) => node;
const param = () => ({ setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
globalThis.AudioContext = class {
  state = "running";
  currentTime = 0;
  started = [];
  createDynamicsCompressor() { return { connect, threshold: {}, ratio: {}, attack: {}, release: {} }; }
  createGain() { return { connect, gain: param() }; }
  async decodeAudioData(data) { return data; }
  createBufferSource() {
    const { started } = this;
    return { connect, start() { started.push(this); }, stop(when = 0) { this.stopAt = when; } };
  }
  createOscillator() { return { ...this.createBufferSource(), frequency: param() }; }
};

test("メニューの操作後も終了音を一度だけ読み込み、結果を離れると終了音と更新音を止める", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("mp3"));
  const sound = await import("../dist/sound.js?menu");
  sound.playUi();
  sound.unlockAudio();
  sound.unlockAudio();
  await setImmediate();
  sound.unlockAudio();
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(fetch.mock.calls[0].arguments[0], "sounds/gameover.mp3");

  sound.playGameOver();
  sound.playRecord();
  const [ui, end, ...record] = sound.audioContext().started;
  assert.ok(end.buffer);
  assert.ok(record.length > 0);
  sound.stopResultSounds();
  assert.ok(ui.stopAt > 0);
  assert.equal(end.stopAt, 0);
  assert.ok(record.every((src) => src.stopAt === 0));
});

test("終了音の読み込みに失敗したら合成音を使い、次のゲームで再試行する", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("mp3"));
  fetch.mock.mockImplementationOnce(async () => new Response(null, { status: 503 }));
  const sound = await import("../dist/sound.js?retry");
  sound.unlockAudio();
  await setImmediate();
  sound.playGameOver();
  const { started } = sound.audioContext();
  assert.ok(started.length > 0 && started.every((src) => src.frequency));
  sound.stopResultSounds();
  assert.ok(started.every((src) => src.stopAt === 0));

  sound.unlockAudio();
  await setImmediate();
  sound.playGameOver();
  assert.ok(started.at(-1).buffer);
});
