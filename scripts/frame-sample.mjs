// 計測中は Playwright との通信を挟まず、入力処理から描画までゲーム本体を通す。
export async function measure(duration) {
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
    if (document.hidden || document.body.dataset.screen !== "play") throw new Error("プレイが中断されました");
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

export function summarize(intervals) {
  const sorted = [...intervals].sort((a, b) => a - b);
  const fraction = sorted.filter((ms) => ms <= 34).length / sorted.length;
  return {
    frames: sorted.length,
    p95Ms: +sorted[Math.ceil(sorted.length * 0.95) - 1].toFixed(2),
    maxMs: +sorted.at(-1).toFixed(2),
    within34Pct: +(fraction * 100).toFixed(2),
  };
}
