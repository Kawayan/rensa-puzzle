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
  await page.evaluate(async () => { window.app = await import("./dist/app.js"); });
  await page.waitForSelector("#bgmSelect option", { state: "attached" });
  return page;
}

const screen = (page, name) => page.waitForSelector('body[data-screen="' + name + '"]');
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
    window.app.game.score = points;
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
  await page.keyboard.press("ArrowUp");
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
