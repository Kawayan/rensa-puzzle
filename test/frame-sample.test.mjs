import assert from "node:assert/strict";
import test from "node:test";
import { summarize } from "../scripts/frame-sample.mjs";

test("20回中19回が34ms以内なら95%で、p95には境界の34msを含む", () => {
  const intervals = [116.7, ...Array(18).fill(16.7), 34];
  assert.deepEqual(summarize(intervals), { frames: 20, p95Ms: 34, maxMs: 116.7, within34Pct: 95 });
  assert.equal(intervals[0], 116.7); // JSONに残す時系列を並べ替えない
  intervals[1] = 34.1;
  assert.deepEqual(summarize(intervals), { frames: 20, p95Ms: 34.1, maxMs: 116.7, within34Pct: 90 });
});
