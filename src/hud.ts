// プレイ中の数字とバーの表示。変わった時だけ DOM を書き換える。

import { TIME_BAR_LOW_RATIO, TIME_BAR_MID_RATIO, TIME_LIMIT_MS } from "./constants.js";
import {
  bestEl,
  chainCountEl,
  chainEl,
  chainLifeEl,
  levelEl,
  maxchainEl,
  playtimeEl,
  scoreEl,
  seaEl,
  timebarEl,
  timebarFillEl,
  timebarGainEl,
  timebarPlusEl,
  timebarTextEl,
} from "./dom.js";
import type { Game } from "./game.js";
import { settings } from "./settings.js";

export const formatNumber = (n: number): string => n.toLocaleString("ja-JP");

export function formatTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const SEA_FULL = 38;  // 残り時間が満タンの時の水面の高さ(画面上端からの%)
const SEA_EMPTY = 97;
const SEA_TITLE = 58;

export class Hud {
  private written = new Map<HTMLElement, string>();
  private shownScore = 0;
  private shownRatio = 1; // バーの見た目の長さ。回復時は遅れて追いつく
  private recoveredMs = 0;
  private best = 0;
  private seaAt = -1;

  reset(best: number): void {
    this.best = best;
    this.shownScore = 0;
    this.shownRatio = 1;
    this.recoveredMs = 0;
    for (const animation of timebarPlusEl.getAnimations()) animation.cancel();
    timebarPlusEl.textContent = "";
    chainEl.classList.remove("live");
    bestEl.classList.remove("beaten");
    this.text(bestEl, best > 0 ? `自己ベスト ${formatNumber(best)}` : "");
  }

  update(game: Game, dt: number): void {
    // スコアは目標へ素早く数え上げる
    if (this.shownScore !== game.score) {
      const gap = game.score - this.shownScore;
      this.shownScore += Math.min(gap, Math.max(1, Math.ceil(gap * (1 - Math.exp(-dt / 70)))));
      this.text(scoreEl, formatNumber(this.shownScore));
      if (this.best > 0 && game.score > this.best && !bestEl.classList.contains("beaten")) {
        bestEl.classList.add("beaten");
        this.text(bestEl, "自己ベスト更新中!");
      }
    } else if (game.score === 0) {
      this.text(scoreEl, "0");
    }

    this.text(levelEl, String(game.level));
    this.text(playtimeEl, formatTime(game.time));
    this.text(maxchainEl, String(game.maxChain));

    const ratio = game.timeLeft / TIME_LIMIT_MS;
    this.shownRatio = ratio <= this.shownRatio
      ? ratio
      : Math.min(ratio, this.shownRatio + Math.max((ratio - this.shownRatio) * (1 - Math.exp(-dt / 110)), 0.0005 * dt));
    slide(timebarFillEl, this.shownRatio);
    slide(timebarGainEl, ratio);
    const band = ratio > TIME_BAR_MID_RATIO ? "high" : ratio > TIME_BAR_LOW_RATIO ? "mid" : "low";
    if (timebarEl.dataset["band"] !== band) timebarEl.dataset["band"] = band;
    this.text(timebarTextEl, String(Math.ceil(game.timeLeft / 1000)));
    if (this.recoveredMs > 0) {
      this.showRecovery(this.recoveredMs);
      this.recoveredMs = 0;
    }
    this.sea(SEA_EMPTY + (SEA_FULL - SEA_EMPTY) * ratio);

    if (game.chain > 0) chainLifeEl.style.transform = `scaleX(${game.chainLife})`;
  }

  chain(count: number): void {
    this.text(chainCountEl, String(count));
    chainEl.classList.add("live");
    if (settings.calm) return;
    chainCountEl.parentElement!.animate(
      [{ transform: "scale(1.28)" }, { transform: "scale(1)" }],
      { duration: 240, easing: "cubic-bezier(.2,1.4,.4,1)" },
    );
  }

  chainEnd(): void {
    chainEl.classList.remove("live");
  }

  recover(ms: number): void {
    // 1回の入れ替えで複数の組がつながっても、画面には合計だけを出す。
    this.recoveredMs += ms;
  }

  private showRecovery(ms: number): void {
    if (ms < 50) return; // 小数1桁で +0.0 になる場合は表示しない
    timebarPlusEl.textContent = `+${(ms / 1000).toFixed(1)}`;
    timebarPlusEl.animate(
      [{ opacity: 1, offset: 0 }, { opacity: 1, offset: 0.6 }, { opacity: 0, offset: 1 }],
      { duration: 800 },
    );
  }

  titleSea(): void {
    this.sea(SEA_TITLE);
  }

  // 水位は 1% 動くごとに CSS トランジションへ任せる
  private sea(top: number): void {
    if (Math.abs(top - this.seaAt) < 1) return;
    this.seaAt = top;
    seaEl.style.transform = `translateY(${top.toFixed(1)}%)`;
  }

  private text(el: HTMLElement, value: string): void {
    if (this.written.get(el) === value) return;
    this.written.set(el, value);
    el.textContent = value;
  }
}

const slide = (el: HTMLElement, ratio: number): void => {
  el.style.transform = `translateX(${((ratio - 1) * 100).toFixed(2)}%)`;
};
