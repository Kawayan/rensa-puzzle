// 実機計測は配布用フォルダの外で行う。GitHub Pages に計測用の画面を載せない。
import "./stage-pages.mjs";
import { copyFile, cp, readFile, writeFile } from "node:fs/promises";

const device = new URL("./out/device/", import.meta.url);
const index = new URL("index.html", device);
await cp(new URL("./out/pages/", import.meta.url), device, { recursive: true });
await copyFile(new URL("./frame-sample.mjs", import.meta.url), new URL("frame-sample.mjs", device));
const launcher = await readFile(new URL("./device-runner.html", import.meta.url), "utf8");
const html = await readFile(index, "utf8");
const main = '<script type="module" src="dist/app.js"></script>';
if (!html.includes(main)) throw new Error("ゲームの起動箇所が見つかりません");
await writeFile(index, html.replace(main, () => launcher));
console.log("実機計測用のフォルダを作成しました。scripts/out/device/");
