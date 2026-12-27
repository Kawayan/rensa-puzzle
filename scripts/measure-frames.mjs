// 配布用フォルダのゲームを同じ操作列で動かし、効果音の有無で描画間隔を比較する。
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const quick = process.argv.includes("--quick");
const durationMs = quick ? 6_000 : 30_000;
const runs = quick ? 1 : 3;
const viewport = { width: 390, height: 844 };
const base = "http://localhost/rensa-puzzle/";
const site = new URL("./out/pages/", import.meta.url);

async function open(browser, volume, errors) {
  const page = await browser.newPage({ viewport, hasTouch: true, reducedMotion: "no-preference" });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (!url.startsWith(base)) return route.abort();
    const file = new URL(url.slice(base.length) || "index.html", site);
    if (!file.href.startsWith(site.href)) return route.abort();
    return route.fulfill({ path: fileURLToPath(file) });
  });
  await page.addInitScript((value) => {
    localStorage.setItem("puzzle-bgm", "");
    localStorage.setItem("puzzle-se-volume", String(value));
    localStorage.setItem("puzzle-se-theme", "aqua");
  }, volume);
  await page.goto(base);
  await page.waitForSelector("#bgmSelect option", { state: "attached" });
  return page;
}

// 計測中は Playwright との通信を挟まず、入力処理から描画までゲーム本体を通す。
async function measure(duration) {
  const { game, view } = await import("./dist/app.js");
  const { audioContext } = await import("./dist/sound.js");
  const field = document.getElementById("field");
  const send = (type, cell) => {
    const { x, y } = view.cellOnScreen(cell >> 3, cell % 8);
    field.dispatchEvent(new PointerEvent(type, {
      pointerType: "touch", pointerId: 1, clientX: x, clientY: y,
      buttons: type === "pointerup" ? 0 : 1, bubbles: true, cancelable: true,
    }));
  };
  const next = () => new Promise((resolve) => requestAnimationFrame(resolve));
  const intervals = [];
  const start = await next();
  let prev = start;

  // シード0の最初の2組を別フレームでそろえる。続けて上下左右と対角線を高速で横切る。
  send("pointerdown", 22);
  send("pointermove", 30);
  const actions = [[90, "pointermove", 29], [110, "pointerup", 29]];
  const paths = [[0, 7], [7, 63], [63, 0], [56, 7], [39, 32], [3, 59]];
  for (let t = 3400, n = 0; t + 120 < duration; t += 450, n++) {
    const [from, to] = paths[n % paths.length];
    actions.push([t, "pointerdown", from], [t + 95, "pointermove", to], [t + 120, "pointerup", to]);
  }

  let index = 0;
  while (prev - start < duration) {
    const now = await next();
    // ゲーム内の経過時間は上限付き。ここでは rAF のタイムスタンプをそのまま記録する。
    intervals.push(now - prev);
    prev = now;
    while (index < actions.length && actions[index][0] <= now - start) {
      const [, type, cell] = actions[index++];
      send(type, cell);
    }
  }
  return { intervals, score: game.score, maxChain: game.maxChain, audio: audioContext().state };
}

function summarize(intervals) {
  const sorted = [...intervals].sort((a, b) => a - b);
  const fraction = sorted.filter((ms) => ms <= 34).length / sorted.length;
  return {
    frames: sorted.length,
    p95Ms: +sorted[Math.ceil(sorted.length * 0.95) - 1].toFixed(2),
    maxMs: +sorted.at(-1).toFixed(2),
    within34Pct: +(fraction * 100).toFixed(2),
  };
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const report = { chromium: browser.version(), viewport, durationMs, seed: 0, results: [] };
  for (const volume of [10, 0]) {
    const errors = [];
    const page = await open(browser, volume, errors);
    for (let run = 1; run <= runs; run++) {
      if (run > 1) {
        await page.keyboard.press("p");
        await page.click("#retryBtn");
      }
      await page.evaluate((id) => {
        const random = Math.random;
        Math.random = () => 0;
        try { document.getElementById(id).click(); }
        finally { Math.random = random; }
      }, run === 1 ? "startBtn" : "confirmOkBtn");
      await page.waitForSelector('body[data-screen="play"]');
      const { intervals, score, maxChain, audio } = await page.evaluate(measure, durationMs);
      assert.deepEqual(errors, []);
      assert.equal(await page.getAttribute("body", "data-screen"), "play", "計測途中でプレイが終了しました");
      assert.equal(audio, "running");
      assert.ok(maxChain >= 2, "2連鎖を再現できませんでした");
      const summary = { volume, run, ...summarize(intervals), score, maxChain };
      console.log(JSON.stringify(summary));
      report.results.push({ ...summary, intervals });
    }
    await page.close();
  }
  const output = new URL(quick ? "./out/frames-quick.json" : "./out/frames.json", import.meta.url);
  await writeFile(output, JSON.stringify(report) + "\n");
  console.log("計測結果", fileURLToPath(output));
} finally {
  await browser.close();
}
