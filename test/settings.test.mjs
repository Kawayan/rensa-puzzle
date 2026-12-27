import test from "node:test";
import assert from "node:assert/strict";

globalThis.navigator ??= {};
globalThis.matchMedia ??= () => ({ matches: false });

let pageId = 0;
const openPage = () => import(`../dist/settings.js?page=${++pageId}`);

function mockStorage(t, initial = {}) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const data = new Map(Object.entries(initial));
  const storage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  });
  return storage;
}

test("効果音の種類が未設定または不正なら aqua を使う", async (t) => {
  const storage = mockStorage(t);
  const { settings, isSeTheme } = await openPage();
  assert.equal(settings.seTheme, "aqua");
  assert.equal(isSeTheme(null), false);
  for (const value of ["", "unknown", "AQUA", "toString"]) {
    assert.equal(isSeTheme(value), false);
    storage.setItem("puzzle-se-theme", value);
    assert.equal((await openPage()).settings.seTheme, "aqua");
  }
});

test("4種類の効果音を選んで再読み込みしても、音量0や既存の設定を保つ", async (t) => {
  const storage = mockStorage(t, {
    "puzzle-se-volume": "0",
    "puzzle-bgm": "BGM_03.mp3",
    "puzzle-bgm-volume": "7",
    "puzzle-patterns": "off",
    "puzzle-vibrate": "off",
    "puzzle-calm": "on",
  });
  const { save, isSeTheme } = await openPage();
  for (const theme of ["crystal", "wood", "retro", "aqua"]) {
    assert.equal(isSeTheme(theme), true);
    save("seTheme", theme);
    assert.equal(storage.getItem("puzzle-se-theme"), theme);
    assert.deepEqual((await openPage()).settings, {
      bgm: "BGM_03.mp3", bgmVolume: 7, seTheme: theme, seVolume: 0,
      patterns: false, vibrate: false, calm: true,
    });
  }
});

test("保存できないときも開いているページでは効果音を変更できる", async (t) => {
  const storage = mockStorage(t);
  storage.getItem = storage.setItem = () => { throw new Error("保存先にアクセスできません"); };
  const { settings, save } = await openPage();
  assert.equal(settings.seTheme, "aqua");
  assert.equal(save("seVolume", 0), false);
  assert.equal(save("seTheme", "wood"), false);
  assert.equal(settings.seTheme, "wood");
  assert.equal(settings.seVolume, 0);
  assert.equal((await openPage()).settings.seTheme, "aqua");
});

test("一部だけ保存できても警告を残し、復旧時には最後に選んだ値を再保存する", async (t) => {
  const storage = mockStorage(t);
  const write = storage.setItem;
  storage.setItem = (key, value) => {
    if (key === "puzzle-se-theme") throw new Error("容量不足");
    write(key, value);
  };
  const { settings, save } = await openPage();
  assert.equal(save("seTheme", "wood"), false);
  assert.equal(save("seTheme", "retro"), false);
  assert.equal(save("patterns", false), false);
  assert.equal(settings.seTheme, "retro");
  assert.equal(storage.getItem("puzzle-patterns"), "off");
  assert.equal(storage.getItem("puzzle-se-theme"), null);
  storage.setItem = write;
  assert.equal(save("seVolume", 0), true);
  const restored = (await openPage()).settings;
  assert.equal(restored.seTheme, "retro");
  assert.equal(restored.seVolume, 0);
  assert.equal(restored.patterns, false);
});
