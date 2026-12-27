// 配布用フォルダだけを、GitHub Pages と同じサブパスから読み込む。
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const base = "http://localhost/rensa-puzzle/";
const site = new URL("../scripts/out/pages/", import.meta.url);
let browser;
before(async () => { browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }); });
after(async () => { await browser?.close(); });

async function open(t, width = 390, height = 844) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: true, reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(10000);
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (!url.startsWith(base)) return route.abort();
    const path = new URL(url.slice(base.length) || "index.html", site);
    if (!path.href.startsWith(site.href)) return route.abort();
    return route.fulfill({ path: fileURLToPath(path) });
  });
  await page.addInitScript(() => {
    window.Audio = class extends Audio {
      constructor(url) { super(url); window.track = this; }
    };
  });
  await page.goto(base);
  await attach(page);
  return page;
}

async function attach(page) {
  await page.evaluate(async () => { window.app = await import("./dist/app.js"); });
  await page.waitForSelector("#bgmSelect option", { state: "attached" });
}

const screen = (page, name) => page.waitForSelector('body[data-screen="' + name + '"]');
// ヘッドレスではタブを切り替えても非表示にならないため、通知を再現する。
const hidePage = (page, hidden) => page.evaluate((value) => {
  Object.defineProperty(document, "hidden", { configurable: true, value });
  document.dispatchEvent(new Event("visibilitychange"));
}, hidden);

async function start(page, seed = 17, id = "startBtn") {
  await page.evaluate(([n, id]) => {
    const random = Math.random;
    Math.random = () => n / 0x100000000;
    document.getElementById(id).click();
    Math.random = random;
  }, [seed, id]);
  await screen(page, "play");
}

// リサイズ通知が届き、盤面の座標と描画が更新されるのを待つ。
const painted = (page) => page.evaluate(() => new Promise((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
}));

// 終了待ちだけ短縮し、結果の計算・保存・画面遷移は実際の経路を通す。
async function finish(page, score) {
  await page.evaluate((points) => {
    if (points !== undefined) window.app.game.score = points;
    window.app.game.timeLeft = 0;
  }, score);
  await screen(page, "result");
}

test("配布先のサブパスからマニフェストとアイコンを読み込める", async (t) => {
  const page = await open(t);
  await page.evaluate(async () => {
    const manifest = document.querySelector('link[rel="manifest"]').href;
    const { icons } = await (await fetch(manifest)).json();
    const paths = icons.map((icon) => new URL(icon.src, manifest).href);
    paths.push(document.querySelector('link[rel="apple-touch-icon"]').href);
    await Promise.all(paths.map((src) => {
      const img = new Image();
      img.src = src;
      return img.decode();
    }));
  });
});

test("小画面で説明を開き直し、回転後も盤面の四隅を操作できる", async (t) => {
  const page = await open(t, 320, 568);
  for (const [width, height] of [[320, 568], [667, 375]]) {
    await page.setViewportSize({ width, height });
    await page.tap("#howtoBtn");
    assert.equal(await page.locator("#howtoDialog").evaluate((d) => d.scrollTop), 0);
    await page.locator("#howtoDialog").evaluate((d) => { d.scrollTop = d.scrollHeight; });
    await page.tap("#howtoDialog button");
  }
  await start(page);
  for (const [width, height] of [[360, 300], [390, 340], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await painted(page);
    await page.waitForFunction(() => {
      const field = document.getElementById("field");
      return field.clientWidth >= 190 && field.getBoundingClientRect().bottom <= innerHeight;
    });
    for (const cell of [0, 7, 56, 63]) {
      const { x, y } = await page.evaluate((i) => window.app.view.cellOnScreen(i >> 3, i % 8), cell);
      await page.mouse.move(x, y);
      await page.mouse.down();
      assert.equal(await page.evaluate(() => window.app.game.heldCell), cell);
      await page.mouse.up();
    }
  }
});

test("キーボードで開始・復帰すると最初の1打で移動し、タッチに切り替えると枠が消える", async (t) => {
  const page = await open(t, 1280, 720);
  const cursor = () => page.evaluate(() => window.app.view.cursor);
  await page.keyboard.press("Enter");
  await screen(page, "play");
  assert.equal(await cursor(), 36);
  await page.keyboard.press("ArrowUp");
  assert.equal(await cursor(), 28);
  await page.keyboard.press("p");
  await screen(page, "pause");
  assert.equal(await cursor(), -1);
  await page.keyboard.press("p");
  await screen(page, "play");
  assert.equal(await cursor(), 28);
  await page.keyboard.press("a");
  assert.equal(await cursor(), 27);
  const { x, y } = await page.evaluate(() => window.app.view.cellOnScreen(2, 1));
  await page.touchscreen.tap(x, y);
  assert.equal(await cursor(), -1);
  await page.keyboard.press("ArrowRight");
  assert.equal(await cursor(), 18);
});

test("開始直後はメニューが無効になり、終了音の取得に失敗しても結果に進める", async (t) => {
  const page = await open(t);
  await page.tap("#recordsBtn");
  await page.tap("#recordsDialog button");
  const url = base + "sounds/gameover.mp3";
  await page.route(url, (route) => route.fulfill({ status: 503 }));
  const sound = page.waitForResponse(url);
  await page.click("#startBtn");
  assert.ok(await page.locator("#intro").evaluate((menu) => menu.inert));
  assert.equal((await sound).status(), 503);
  await screen(page, "play");
  await finish(page, 0);
  assert.ok(await page.isVisible("#againBtn"));
});

test("効果音はタップと矢印キーで試聴でき、音量0や一時停止中の変更を保存する", async (t) => {
  const page = await open(t, 320, 568);
  const radio = (name) => page.locator('input[name="seTheme"][value="' + name + '"]');
  const selected = () => page.inputValue('input[name="seTheme"]:checked');
  const played = () => page.evaluate(() => window.starts);
  await page.tap("#settingsBtn");
  assert.equal(await selected(), "aqua");
  assert.ok(await page.locator("#settingsDialog").evaluate((d) => d.scrollWidth <= d.clientWidth));
  await page.evaluate(() => {
    window.starts = 0;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.starts++;
      return start.apply(this, args);
    };
  });
  await radio("crystal").tap();
  const one = await played();
  assert.ok(one > 0);
  await radio("crystal").tap();
  assert.equal(await played(), one * 2);
  await radio("crystal").focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await selected(), "wood");
  assert.equal(await played(), one * 3);
  await page.focus("#seVolume");
  await page.keyboard.press("Home");
  assert.equal(await page.textContent("#seHint"), "消音中");
  await radio("retro").tap();
  assert.equal(await played(), one * 3);
  await page.reload();
  await page.tap("#settingsBtn");
  assert.equal(await selected(), "retro");
  assert.equal(await page.inputValue("#seVolume"), "0");
  await page.keyboard.press("Escape");
  await start(page);
  await page.keyboard.press("p");
  await page.tap("#pauseSettingsBtn");
  await page.focus("#seVolume");
  await page.keyboard.press("End");
  await radio("aqua").tap();
  await page.keyboard.press("Escape");
  await screen(page, "pause");
  assert.ok(await page.evaluate(() => window.track.paused));
  assert.equal(await page.evaluate(() => localStorage.getItem("puzzle-se-theme")), "aqua");
});

test("保存できなかった設定をその場で反映し、復旧後はまとめて再保存する", async (t) => {
  const page = await open(t, 320, 568);
  await page.tap("#settingsBtn");
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = () => { throw new DOMException("容量不足", "QuotaExceededError"); };
    window.restoreWrites = () => { Storage.prototype.setItem = write; };
  });
  await page.tap('input[name="seTheme"][value="wood"]');
  await page.focus("#seVolume");
  await page.keyboard.press("Home");
  const warning = page.locator("#settingsWarning");
  assert.ok(await warning.isVisible());
  assert.match(await warning.textContent(), /このページを開いている間だけ有効/);
  assert.equal(await page.textContent("#seHint"), "消音中");
  await page.keyboard.press("Escape");
  await page.tap("#settingsBtn");
  assert.ok(await warning.isVisible());
  assert.equal(await page.inputValue('input[name="seTheme"]:checked'), "wood");
  await page.setViewportSize({ width: 360, height: 300 });
  await page.tap("#calm");
  assert.ok(await page.evaluate(() => {
    const box = (selector) => document.querySelector(selector).getBoundingClientRect();
    const warning = box("#settingsWarning");
    const close = box("#settingsDialog button");
    return box("#calm").bottom <= warning.top && warning.bottom <= close.top && close.bottom <= innerHeight;
  }));
  await page.tap("#settingsDialog button");
  await page.tap("#settingsBtn");
  await page.evaluate(() => window.restoreWrites());
  await page.tap("#patterns");
  assert.ok(await warning.isHidden());
  await page.reload();
  await page.tap("#settingsBtn");
  assert.equal(await page.inputValue('input[name="seTheme"]:checked'), "wood");
  assert.equal(await page.inputValue("#seVolume"), "0");
  assert.equal(await page.isChecked("#patterns"), false);
});

test("4種類の試聴音はステレオで、連鎖と節目が重なっても音割れしない", async (t) => {
  const page = await open(t);
  const levels = await page.evaluate(async () => {
    const { settings } = await import("./dist/settings.js");
    const measurements = [];
    for (const radio of document.querySelectorAll('input[name="seTheme"]')) {
      settings.seTheme = radio.value;
      // 実際の音声グラフの出力を、スピーカーに送らずに検査する。
      const ctx = new OfflineAudioContext(2, 96000, 48000);
      ctx.resume = async () => {};
      window.AudioContext = class { constructor() { return ctx; } };
      const sound = await import("./dist/sound.js?render=" + radio.value);
      sound.previewTheme();
      const next = ctx.suspend(1.1);
      const rendered = ctx.startRendering();
      await next;
      sound.playMatch(49, -0.45);
      sound.playVanish(18, 50, 0.45);
      sound.playMilestone();
      sound.playLand();
      await OfflineAudioContext.prototype.resume.call(ctx);
      const audio = await rendered;
      const left = audio.getChannelData(0);
      const right = audio.getChannelData(1);
      let peak = 0, stereo = 0, power = 0;
      for (let i = 0; i < left.length; i++) {
        peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
        if (i < 48000) {
          stereo += (left[i] - right[i]) ** 2;
          power += left[i] ** 2 + right[i] ** 2;
        }
      }
      measurements.push({ peak, stereo, power });
    }
    return measurements;
  });
  assert.equal(levels.length, 4);
  for (const { peak, stereo, power } of levels) {
    assert.ok(peak > 0 && peak < 1);
    assert.ok(power > 0 && stereo / power > 0.01);
  }
});

test("効果音が消音でも、中断したWeb Audio経由のBGMを同じ曲で再開する", async (t) => {
  const page = await open(t);
  await page.evaluate(async () => {
    const { settings } = await import("./dist/settings.js");
    settings.seVolume = 0;
    // audio.volume を変更できない端末の再生経路を通す。
    window.Audio = class extends Audio {
      get volume() { return 1; }
      set volume(value) {}
    };
  });
  await page.click("#startBtn");
  await screen(page, "play");
  await page.waitForFunction(() => window.track.currentTime > 0);
  await hidePage(page, true);
  await screen(page, "pause");
  const time = await page.evaluate(async () => {
    window.originalTrack = window.track;
    window.ctx = (await import("./dist/sound.js")).audioContext();
    await window.ctx.suspend();
    return window.app.game.time;
  });
  await hidePage(page, false);
  await painted(page);
  assert.equal(await page.evaluate(() => window.app.game.time), time);
  assert.ok(await page.evaluate(() => window.track.paused));
  await page.tap("#resumeBtn");
  await screen(page, "play");
  await page.waitForFunction(() => window.ctx.state === "running" && !window.track.paused);
  assert.ok(await page.evaluate(() => window.originalTrack === window.track));
});

test("結果画面を隠すと終了音と自己ベスト音が止まり、再表示しても鳴り直さない", async (t) => {
  const page = await open(t);
  await page.evaluate(() => {
    localStorage.setItem("puzzle-best10", "[10]");
    window.active = new Set();
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.active.add(this);
      this.addEventListener("ended", () => window.active.delete(this));
      return start.apply(this, args);
    };
  });
  await page.click("#startBtn");
  await screen(page, "play");
  await finish(page, 20);
  assert.ok(await page.isVisible("#resultDialog.record"));
  assert.ok(await page.evaluate(() => [...window.active].some((s) => s.buffer.duration > 2)));
  await hidePage(page, true);
  await page.waitForFunction(() => window.active.size === 0, null, { timeout: 1500 });
  await hidePage(page, false);
  await painted(page);
  assert.equal(await page.evaluate(() => window.active.size), 0);
});

test("Escは1回で停止。設定の閉じ方にかかわらずBGMの試聴が止まり、選曲は残る", async (t) => {
  const page = await open(t, 1280, 720);
  await page.click("#settingsBtn");
  await page.keyboard.press("Escape");
  const sound = page.waitForResponse(base + "sounds/gameover.mp3");
  await start(page);
  assert.ok((await sound).ok());
  await page.keyboard.press("Escape");
  await screen(page, "pause");
  const time = await page.evaluate(() => window.app.game.time);
  for (const i of [2, 3, 1]) {
    await page.click("#pauseSettingsBtn");
    await page.selectOption("#bgmSelect", { index: i });
    await page.waitForFunction(() => !window.track.paused && window.track.currentTime > 0);
    if (i === 1) await page.keyboard.press("Escape");
    if (i === 2) await page.mouse.click(4, 4);
    if (i === 3) await page.click("#settingsDialog button");
    await page.waitForFunction(() => window.track.paused);
    assert.equal(await page.evaluate(() => window.app.game.time), time);
  }
  await page.keyboard.press("Escape");
  await screen(page, "play");
  await page.waitForFunction(() => !window.track.paused && window.track.src.endsWith(document.getElementById("bgmSelect").value));
  await page.keyboard.press("p");
  await page.click("#pauseSettingsBtn");
  await page.selectOption("#bgmSelect", "");
  await page.click("#settingsDialog button");
  await page.click("#resumeBtn");
  await screen(page, "play");
  assert.ok(await page.evaluate(() => window.track.paused));
});

for (const [remaining, expected] of [[20000, "+5.0"], [29900, "+0.1"], [30000, ""]]) {
  test(`残り${remaining / 1000}秒で2組同時にそろうと回復量は${expected || "非表示"}`, async (t) => {
    const page = await open(t);
    await start(page, 12);
    await page.evaluate((ms) => {
      const { game } = window.app;
      game.timeLeft = ms;
      game.grab(36);
      game.moveHeld(44);
      game.release();
    }, remaining);
    await painted(page);
    assert.equal(await page.textContent("#timebarPlus"), expected);
  });
}

test("保存失敗を知らせ、タイトルと記録画面にも未保存のスコアを残す", async (t) => {
  const page = await open(t);
  await page.evaluate(() => {
    localStorage.setItem("puzzle-best10", "[10]");
    Storage.prototype.setItem = () => { throw new DOMException("容量不足", "QuotaExceededError"); };
  });
  await start(page);
  await finish(page, 20);
  assert.ok(await page.isVisible("#saveWarning"));
  await page.click("#titleBtn");
  assert.match(await page.textContent("#titleBest"), /20.*未保存/);
  await page.click("#recordsBtn");
  assert.deepEqual(await page.locator("#recordsRanking .points").allTextContents(), ["20", "10"]);
});

test("320×568で斜めにドラッグし、消去した5枚が通常の記録に残る", async (t) => {
  const page = await open(t, 320, 568);
  await page.evaluate(() => {
    localStorage.setItem("puzzle-best10", "[3]");
    localStorage.setItem("puzzle-se-volume", "0");
    localStorage.setItem("puzzle-bgm", "");
  });
  await page.reload();
  await attach(page);
  await start(page, 17);
  const [from, to] = await page.evaluate(() => {
    window.outlines = 0;
    const stroke = CanvasRenderingContext2D.prototype.strokeText;
    CanvasRenderingContext2D.prototype.strokeText = function (text, ...args) {
      if (text === "+5") window.outlines++;
      return stroke.call(this, text, ...args);
    };
    const { view } = window.app;
    return [view.cellOnScreen(0, 0), view.cellOnScreen(1, 2)];
  });
  const touch = await page.context().newCDPSession(page);
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
  await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [to] });
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForFunction(() => window.app.game.cleared === 5);
  await painted(page);
  assert.equal(await page.evaluate(() => window.outlines), 1);
  await finish(page);
  assert.equal(await page.textContent("#finalScore"), "5");
  assert.equal(await page.textContent("#finalCleared"), "5");
  assert.equal(await page.textContent("#finalChain"), "1");
  await page.reload();
  await page.tap("#recordsBtn");
  assert.deepEqual(await page.locator("#recordsRanking .points").allTextContents(), ["5", "3"]);
});

test("小画面でベスト10が埋まっても入賞した行と練習ボタンが見える", async (t) => {
  const page = await open(t, 360, 300);
  await page.evaluate(() => {
    localStorage.setItem("puzzle-best10", JSON.stringify([100, 90, 80, 70, 60, 50, 40, 30, 20, 10]));
  });
  await start(page);
  await finish(page, 35);
  assert.equal(await page.locator("#resultRanking li").count(), 10);
  assert.ok(await page.evaluate(() => {
    const box = (selector) => document.querySelector(selector).getBoundingClientRect();
    const row = box("#resultRanking .current");
    const ranking = box("#resultRanking");
    return row.top >= ranking.top - 1 && row.bottom <= ranking.bottom + 1
      && box("#practiceBtn").bottom <= Math.min(innerHeight, box("#resultDialog").bottom);
  }));
});

test("練習は同じ盤面と予告で始まり、通常プレイだけが自己ベストを更新する", async (t) => {
  const page = await open(t, 360, 300);
  const board = () => page.evaluate(() => {
    const { game } = window.app;
    return [game.seed, game.board.map((p) => p.color), game.nextColors];
  });
  const scores = () => page.evaluate(() => JSON.parse(localStorage.getItem("puzzle-best10")).map((e) => e.score));
  await start(page, 0);
  const initial = await board();
  assert.equal(await page.evaluate(() => window.app.view.cursor), -1);
  await page.keyboard.press("ArrowUp");
  assert.equal(await page.evaluate(() => window.app.view.cursor), 28);
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");
  assert.notDeepEqual(await board(), initial);
  await finish(page, 10);
  await page.focus("#practiceBtn");
  await page.keyboard.press("Enter");
  await screen(page, "play");
  assert.deepEqual(await board(), initial);
  assert.equal(await page.evaluate(() => window.app.view.cursor), 36);
  assert.ok(await page.evaluate(() => {
    const { game } = window.app;
    return game.score === 0 && game.chain === 0 && game.maxChain === 0 && game.timeLeft > 0;
  }));
  assert.match(await page.textContent("#scoreLabel"), /記録対象外/);
  assert.equal(await page.textContent("#score"), "0");
  await page.keyboard.press("Space");
  assert.equal(await page.evaluate(() => window.app.game.heldCell), 36);
  await page.keyboard.press("p");
  await page.click("#retryBtn");
  await page.click("#confirmOkBtn");
  await screen(page, "play");
  assert.deepEqual(await board(), initial);
  await finish(page, 100);
  assert.match(await page.textContent("#resultTitle"), /記録対象外/);
  assert.equal(await page.isVisible("#resultRanking"), false);
  assert.equal(await page.locator("#resultDialog.record, #best.beaten").count(), 0);
  assert.deepEqual(await scores(), [10]);
  await start(page, 42, "againBtn");
  assert.notDeepEqual(await board(), initial);
  await finish(page, 20);
  assert.ok(await page.isVisible("#resultDialog.record"));
  await page.reload();
  assert.deepEqual(await scores(), [20, 10]);
});
