import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { synthesize, SAMPLE_RATE } from "../dist/timbres.js";

globalThis.navigator ??= {};
globalThis.matchMedia = () => ({ matches: false });
globalThis.requestAnimationFrame = (callback) => callback(0);
const { settings } = await import("../dist/settings.js");

// 再生時刻・バッファ・定位・停止の記録用。実際の音声処理はブラウザでも検証する。
const connect = (node) => node;
const param = () => ({ value: 1, setTargetAtTime(value) { this.value = value; } });
globalThis.AudioContext = class {
  state = "running";
  currentTime = 0;
  started = [];
  pans = [];
  createDynamicsCompressor() { return { connect, threshold: {}, knee: {}, ratio: {}, attack: {}, release: {} }; }
  createGain() { return { connect, gain: param() }; }
  createStereoPanner() {
    const panner = { connect, pan: param() };
    this.pans.push(panner);
    return panner;
  }
  createBuffer(numberOfChannels, length, sampleRate) {
    const data = new Float32Array(length);
    return { numberOfChannels, sampleRate, getChannelData: () => data };
  }
  async decodeAudioData(data) { return { decoded: data, numberOfChannels: 2 }; }
  createBufferSource() {
    const { started } = this;
    return {
      context: this, playbackRate: param(), connect,
      start(when) { this.startAt = when; started.push(this); },
      stop(when = 0) { this.stopAt = when; },
    };
  }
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

  const { started } = sound.audioContext();
  const ui = started.slice();
  sound.playGameOver();
  sound.playRecord();
  const [end, ...record] = started.slice(ui.length);
  assert.ok(end.buffer.decoded);
  assert.ok(record.length > 0);
  sound.stopResultSounds();
  assert.ok(ui.every((src) => src.stopAt === undefined));
  assert.ok(end.stopAt <= 0.015);
  assert.ok(record.every((src) => src.stopAt <= 0.015));
});

test("終了音の読み込みに失敗したら合成音を使い、次のゲームで再試行する", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("mp3"));
  fetch.mock.mockImplementationOnce(async () => new Response(null, { status: 503 }));
  const sound = await import("../dist/sound.js?retry");
  sound.unlockAudio();
  await setImmediate();
  sound.playGameOver();
  const { started } = sound.audioContext();
  assert.ok(started.length > 0 && started.every((src) => src.buffer.sampleRate === SAMPLE_RATE));
  sound.stopResultSounds();
  assert.ok(started.every((src) => src.stopAt <= 0.015));

  sound.unlockAudio();
  await setImmediate();
  sound.playGameOver();
  assert.ok(started.at(-1).buffer.decoded);
});

test("音色ごとに異なる波形を生成し、全素材が無音から始まり無音に戻る", () => {
  for (const name of ["note", "tap", "burst", "impact", "tail", "pulse"]) {
    const signatures = new Set();
    for (const theme of ["aqua", "crystal", "wood", "retro"]) {
      const wave = synthesize(theme, name);
      assert.ok(wave[0] === 0 && wave.at(-1) === 0);
      assert.ok(wave.every((x) => Number.isFinite(x) && Math.abs(x) <= 1));
      const rms = Math.sqrt(wave.reduce((sum, x) => sum + x * x, 0) / wave.length);
      assert.ok(rms > 0.025 && rms < 0.4);
      signatures.add(wave.filter((_, i) => i % 64 === 0).join(","));
    }
    assert.equal(signatures.size, name === "pulse" ? 1 : 4);
  }
});

test("試聴は選択した音色で即時に入れ替わり、消音中は鳴らず、素材は再利用する", async (t) => {
  const sound = await import("../dist/sound.js?preview");
  const original = { ...settings };
  t.after(() => Object.assign(settings, original));
  const { started } = sound.audioContext();
  sound.previewTheme();
  const first = started.slice();
  assert.ok(first.some((src) => src.startAt >= 0.5));
  settings.seTheme = "wood";
  sound.previewTheme();
  const wood = started.slice(first.length);
  assert.ok(first.every((src) => src.stopAt < 0.02));
  assert.notEqual(first[0].buffer, wood[0].buffer);
  sound.stopPreview();
  assert.ok(wood.every((src) => src.stopAt < 0.02));
  sound.playGrab();
  assert.equal(started.at(-1).buffer, wood[0].buffer);

  settings.seVolume = 0;
  sound.applySeVolume();
  assert.ok(started.at(-1).stopAt < 0.02);
  const before = started.length;
  sound.previewTheme();
  sound.playUi();
  sound.playHeartbeat();
  sound.playGameOver();
  assert.equal(started.length, before);
});

test("一度に何組そろっても成立音は重複せず、操作した側に寄る", async (t) => {
  const sound = await import("../dist/sound.js?position");
  const { started, pans } = sound.audioContext();
  let now = 0;
  t.mock.method(performance, "now", () => now);
  sound.playMatch(0, -0.45);
  const count = started.length;
  assert.ok(count > 0 && pans.every((p) => p.pan.value < 0));
  sound.playMatch(0, 0.45);
  assert.equal(started.length, count);
  now += 120;
  sound.playMatch(0, 0.45, true);
  assert.ok(started.length > count && started.length < 2 * count);
  assert.ok(pans.slice(count).every((p) => p.pan.value > 0));
});

test("多重発音は上限内に収まり、節目の音を優先して一時停止ですべて止める", async () => {
  const sound = await import("../dist/sound.js?polyphony");
  const { started } = sound.audioContext();
  sound.playMilestone();
  const milestone = started.slice();
  for (let i = 0; i < 20; i++) sound.playVanish(12, i + 1);
  assert.ok(started.length > 32);
  assert.ok(started.filter((s) => s.stopAt === undefined).length <= 32);
  assert.ok(milestone.every((s) => s.stopAt === undefined));
  sound.stopGameSounds();
  assert.ok(started.every((s) => s.stopAt < 0.02));
});
