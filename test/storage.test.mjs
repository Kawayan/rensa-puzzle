import test from "node:test";
import assert from "node:assert/strict";

import { SCORE_KEY } from "../dist/constants.js";

// ページを開き直すとメモリ上の記録だけが消えるようにする。
let pageId = 0;
const openPage = () => import(`../dist/storage.js?page=${++pageId}`);
const entry = (score, maxChain = 0) => ({ score, maxChain });

function mockStorage(t, initial) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const device = {
    data: JSON.stringify(initial),
    getItem(key) {
      assert.equal(key, SCORE_KEY);
      if (this.readError) throw new Error("読み取り不可");
      return this.data;
    },
    setItem(key, value) {
      assert.equal(key, SCORE_KEY);
      if (this.writeError) throw new Error("容量不足");
      this.data = value;
    },
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: device });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  });
  return device;
}

test("旧形式の記録に同点を追加すると、先の記録が上位に残り再読み込みしても保持する", async (t) => {
  mockStorage(t, [20, 10]);
  const page = await openPage();
  const expected = [entry(20), entry(20, 3), entry(10)];
  assert.deepEqual(page.saveBest10(entry(20, 3)), { ranking: expected, rank: 1, saved: true });
  assert.deepEqual((await openPage()).loadBest10(), expected);
});

test("書き込みに失敗してもページ内で保持し、次の保存で復旧する", async (t) => {
  const device = mockStorage(t, [10]);
  device.writeError = true;
  const page = await openPage();
  const result = page.saveBest10(entry(20, 2));
  assert.equal(result.saved, false);
  assert.equal(result.rank, 0);
  assert.equal(page.hasUnsavedScores(), true);
  assert.deepEqual(page.loadBest10(), [entry(20, 2), entry(10)]);
  assert.deepEqual((await openPage()).loadBest10(), [entry(10)]);

  device.writeError = false;
  assert.equal(page.saveBest10(entry(15)).saved, true);
  assert.equal(page.hasUnsavedScores(), false);
  assert.deepEqual((await openPage()).loadBest10(), [entry(20, 2), entry(15), entry(10)]);
});

test("端末から読めない間は上書きせず、復旧後に既存の記録と合わせる", async (t) => {
  const device = mockStorage(t, [50]);
  device.readError = true;
  const page = await openPage();
  assert.equal(page.saveBest10(entry(10)).saved, false);
  assert.deepEqual(page.loadBest10(), [entry(10)]);
  assert.equal(device.data, "[50]");
  device.readError = false;
  assert.deepEqual(page.loadBest10(), [entry(50), entry(10)]);
  device.readError = true;
  assert.deepEqual(page.loadBest10(), [entry(50), entry(10)]);
  device.readError = false;
  assert.equal(page.saveBest10(entry(0)).saved, true);
  assert.deepEqual((await openPage()).loadBest10(), [entry(50), entry(10)]);
});

test("圏外と0点では未保存の警告を出さず、上位10件だけを保つ", async (t) => {
  const device = mockStorage(t, [100, 90, 80, 70, 60, 50, 40, 30, 20, 10]);
  device.writeError = true;
  const page = await openPage();
  for (const score of [0, 9, 10]) {
    const result = page.saveBest10(entry(score));
    assert.equal(result.rank, -1);
    assert.equal(result.saved, true);
  }
  page.saveBest10(entry(110));
  const ranking = page.loadBest10();
  assert.equal(ranking.length, 10);
  assert.equal(ranking.at(-1).score, 20);
});
