// 配布用フォルダのゲームを同じ操作列で動かし、効果音の有無で描画間隔を比較する。
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { measure, summarize } from "./frame-sample.mjs";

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
