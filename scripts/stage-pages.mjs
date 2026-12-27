// npm test で検証したビルドと、ゲームに必要な静的ファイルだけを配布する。
import { copyFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = join(root, "scripts/out/pages");
const files = ["index.html", "style.css", "manifest.webmanifest", "LICENSE", "bgm/list.json"];
for (const [dir, pattern] of [
  ["icons", /\.(png|svg)$/i],
  ["bgm", /\.mp3$/i],
  ["sounds", /\.mp3$/i],
]) {
  for (const name of readdirSync(join(root, dir))) {
    if (pattern.test(name)) files.push(join(dir, name));
  }
}
// 古いビルドの残骸や型定義・ソースマップを含めない。
for (const name of readdirSync(join(root, "src"))) {
  if (name.endsWith(".ts")) files.push(join("dist", name.replace(/\.ts$/, ".js")));
}

rmSync(out, { recursive: true, force: true });
for (const file of files) {
  const dest = join(out, file);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(join(root, file), dest);
}
console.log(`GitHub Pages 用に ${files.length} ファイルを配置しました: ${out}`);
