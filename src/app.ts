// RENSA! — 全体の進行。画面の切り替えと、ゲームの出来事を見た目・音・振動へつなぐ役目を持つ。
// ルールは game.ts、描画は view.ts、操作は input.ts にある。

import { SIZE, TICK_MAX_DT_MS, TIME_BAR_LOW_RATIO, TIME_LIMIT_MS, VERSION } from "./constants.js";
import {
  againBtn, announceEl, bgmSelectEl, bgmVolumeEl, bgmVolumeValueEl, boardEl, calmEl,
  confirmCancelBtn, confirmDialog, confirmOkBtn, confirmTextEl, confirmTitleEl, fieldEl,
  finalChainEl, finalClearedEl, finalLevelEl, finalScoreEl, finalTimeEl, howtoBtn, howtoDialog, introEl,
  logoEl, notesRankingEl, notesRulesEl, patternsEl, pauseBtn, pauseDialog, pauseSettingsBtn, quitBtn, readyEl, recordsBtn,
  practiceBtn, recordsDialog, recordsEmptyEl, recordsRankingEl, recordsTitleEl, resultDialog, resultRankingEl,
  resultTitleEl, resumeBtn, retryBtn, saveWarningEl, scoreLabelEl, seVolumeEl, seVolumeValueEl, settingsBtn, settingsDialog, startBtn,
  seHintEl, seThemes, settingsWarningEl, titleBestEl, titleBtn, titleRankingEl, versionEl, vibrateEl, vibrateLabelEl,
} from "./dom.js";
import { applyBgmVolume, loadTracks, pauseBgm, playBgm, resumeBgm, stopBgm, trackLabel } from "./bgm.js";
import { Bot } from "./bot.js";
import { Game } from "./game.js";
import type { GameEvent } from "./game.js";
import { colOf } from "./grid.js";
import { drawRules } from "./howto.js";
import { Hud, formatNumber, formatTime } from "./hud.js";
import { Input } from "./input.js";
import { Logo } from "./logo.js";
import { randomSeed } from "./rng.js";
import { VOLUME_STEPS, canVibrate, isSeTheme, save as saveSetting, settings, vibrate } from "./settings.js";
import type { Settings } from "./settings.js";
import {
  applySeVolume, audioContext, playCount, playDrop, playGameOver, playGrab, playHeartbeat, playLand, playMatch,
  playMilestone, playRecord, playStart, playSwap, playUi, playVanish, previewTheme,
  stopAllSounds, stopGameSounds, stopPreview, stopResultSounds, unlockAudio,
} from "./sound.js";
import { hasUnsavedScores, loadBest10, saveBest10 } from "./storage.js";
import type { ScoreEntry } from "./storage.js";
import { BoardView, INTRO_MS } from "./view.js";

// title: タイトル(お手本プレイ中) / intro: パネルが降ってくる / play: プレイ中
// pause: 一時停止 / resume: 再開の数え / ending: 盤面が凍る / result: 結果
type Screen = "title" | "intro" | "play" | "pause" | "resume" | "ending" | "result";

const RESUME_STEP_MS = 420;
const FREEZE_MS = 900;
const ENDING_MS = 1300;

let screen: Screen = "title";
let screenTime = 0; // 今の画面になってからの時間(ms)
let game: Game;
let practice = false;
let bot: Bot | null = null;
let looping = false;
let lastFrame = 0;
let heartbeatIn = 0;
let resumeCount = 0;

const view = new BoardView(fieldEl, boardEl);
const hud = new Hud();
const logo = new Logo(logoEl);
const input = new Input(fieldEl, view, {
  game: () => (screen === "play" ? game : null),
  onGrab: playGrab,
  onDrop: playDrop,
});

function setScreen(next: Screen): void {
  screen = next;
  screenTime = 0;
  if (next === "play") input.showCursor(document.body.dataset["input"] === "keys");
  introEl.inert = next !== "title"; // フェードアウト中もタイトルのボタンを押せないようにする
  document.body.dataset["screen"] = next;
}

// ---- ゲームの出来事 ----
// 左右端でも両耳に聞こえる範囲で、音の位置を操作した列に寄せる。
const panAt = (cell: number): number => (colOf(cell) / (SIZE - 1) - 0.5) * 0.9;

function onEvent(e: GameEvent): void {
  view.onEvent(e);
  switch (e.type) {
    case "swap":
      playSwap(e.linked, panAt(e.to));
      break;
    case "match":
      playMatch(e.chain, panAt(e.cells[0]!), e.refill);
      hud.recover(e.recoveredMs);
      vibrate(12);
      break;
    case "vanish": {
      const cells = e.groups.flatMap((g) => g.cells);
      const pan = cells.reduce((sum, cell) => sum + panAt(cell), 0) / cells.length;
      playVanish(cells.length, e.chain, pan);
      hud.chain(e.chain);
      vibrate(e.milestone ? 60 : 22);
      if (e.milestone) playMilestone();
      break;
    }
    case "land":
      playLand();
      break;
    case "chainEnd":
      hud.chainEnd();
      break;
    case "heldLost":
      input.letGo();
      break;
    case "over":
      finish();
      break;
  }
}

// ---- 進行 ----
function showTitle(): void {
  const demo = new Game(randomSeed(), (e) => view.onEvent(e));
  game = demo;
  bot = settings.calm ? null : new Bot(demo, view);
  view.attach(demo, false);
  hud.titleSea();
  readyEl.textContent = "";
  const ranking = loadBest10();
  const best = ranking[0];
  titleBestEl.innerHTML = best
    ? `自己ベスト <b>${formatNumber(best.score)}</b>${hasUnsavedScores() ? "（未保存あり）" : ""}`
    : "同じ色を5個以上つなげて消そう";
  renderRanking(titleRankingEl, ranking, -1);
  notesRankingEl.hidden = !best;
  notesRulesEl.hidden = Boolean(best);
  setScreen("title");
  logo.replay(settings.calm);
  startLoop();
}

// 練習だけ直前のシードを渡す。得点・時間・補充の乱数列も新しい1局として初期化する。
function startGame(practiceSeed?: number): void {
  stopResultSounds();
  unlockAudio();
  closeDialogs();
  bot = null;
  practice = practiceSeed !== undefined;
  game = new Game(practiceSeed ?? randomSeed(), onEvent);
  document.documentElement.dataset["seed"] = game.seed.toString(16).toUpperCase().padStart(8, "0");
  scoreLabelEl.textContent = practice ? "練習・記録対象外" : "スコア";
  hud.reset(practice ? 0 : loadBest10()[0]?.score ?? 0);
  view.attach(game, !settings.calm);
  input.resetCursor();
  playBgm(settings.bgm ?? "");
  playCount();
  readyEl.textContent = "よーい";
  popReady();
  heartbeatIn = 0;
  setScreen("intro");
  fieldEl.focus({ preventScroll: true });
  startLoop();
}

function beginPlay(): void {
  setScreen("play");
  playStart();
  readyEl.textContent = "スタート!";
  popReady(true);
}

function pause(): void {
  if (screen !== "play" && screen !== "resume") return;
  input.cancel();
  setScreen("pause");
  readyEl.textContent = "";
  view.danger = 0;
  view.freeze(1, 0); // 止めている間に盤面を読めないよう、氷にして隠す
  view.update(0);
  view.draw();
  pauseBgm();
  stopGameSounds();
  pauseDialog.showModal();
}

function resume(): void {
  // 効果音が消音でも、ユーザー操作の時点で中断された音声経路を再開する。
  audioContext();
  pauseDialog.close();
  setScreen("resume");
  view.freeze(0, 260);
  resumeCount = 3;
  countDown();
  fieldEl.focus({ preventScroll: true });
  startLoop();
}

function countDown(): void {
  readyEl.textContent = String(resumeCount);
  popReady();
  playCount();
}

function finish(): void {
  input.letGo();
  view.cursor = -1;
  view.danger = 0;
  view.freeze(1, FREEZE_MS);
  stopBgm();
  playGameOver();
  setScreen("ending");
}

function showResult(): void {
  let record = false;
  resultRankingEl.hidden = practice;
  saveWarningEl.hidden = true;
  if (!practice) {
    const previous = loadBest10()[0]?.score ?? 0;
    const { ranking, rank, saved } = saveBest10({ score: game.score, maxChain: game.maxChain });
    saveWarningEl.hidden = saved;
    record = saved && rank === 0 && previous > 0 && game.score > previous;
    renderRanking(resultRankingEl, ranking, rank);
  }
  resultDialog.classList.toggle("record", record);
  resultDialog.classList.toggle("practice", practice);
  resultTitleEl.textContent = practice ? "練習結果（記録対象外）" : record ? "自己ベスト更新!" : "タイムアップ";
  againBtn.textContent = practice ? "通常プレイ" : "もう一度";
  finalChainEl.textContent = String(game.maxChain);
  finalClearedEl.textContent = formatNumber(game.cleared);
  finalLevelEl.textContent = String(game.level);
  finalTimeEl.textContent = formatTime(game.time);
  setScreen("result");
  resultDialog.showModal();
  resultRankingEl.scrollTop = 0;
  resultRankingEl.querySelector(".current")?.scrollIntoView({ block: "nearest" });
  resultDialog.scrollTop = 0;
  countUp(finalScoreEl, game.score);
  if (record) playRecord();
  announceEl.textContent = `${resultTitleEl.textContent} スコア ${game.score}点`;
}

function countUp(el: HTMLElement, to: number): void {
  const start = performance.now();
  const step = (): void => {
    const k = settings.calm ? 1 : Math.min(1, (performance.now() - start) / 700);
    el.textContent = formatNumber(Math.round(to * (1 - (1 - k) ** 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  step();
}

function popReady(leave = false): void {
  readyEl.animate(
    leave
      ? [
          { transform: "scale(.7)", opacity: 1, offset: 0 },
          { transform: "scale(1)", opacity: 1, offset: 0.35 },
          { transform: "scale(1.25)", opacity: 0, offset: 1 },
        ]
      : [{ transform: "scale(.6)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }],
    { duration: leave ? 620 : 200, easing: "cubic-bezier(.2,1.3,.4,1)", fill: "forwards" },
  );
}

// ---- 毎フレーム ----
function startLoop(): void {
  lastFrame = 0;
  if (looping) return;
  looping = true;
  requestAnimationFrame(frame);
}

function frame(): void {
  // 動きのない画面ではループごと止める
  if (document.hidden || screen === "pause" || screen === "result") {
    looping = false;
    return;
  }
  requestAnimationFrame(frame);
  const now = performance.now();
  const dt = lastFrame === 0 ? 0 : Math.min(now - lastFrame, TICK_MAX_DT_MS);
  lastFrame = now;
  screenTime += dt;

  switch (screen) {
    case "title":
      bot?.update(dt);
      if (bot) game.update(dt);
      logo.update(dt);
      break;
    case "intro":
      if (screenTime >= (settings.calm ? 500 : INTRO_MS)) beginPlay();
      hud.update(game, dt);
      break;
    case "resume":
      if (screenTime >= RESUME_STEP_MS) {
        screenTime = 0;
        if (--resumeCount > 0) {
          countDown();
        } else {
          readyEl.textContent = "";
          playBgm(settings.bgm ?? "");
          setScreen("play");
        }
      }
      break;
    case "play":
      game.update(dt);
      input.syncCursor(game);
      warn(dt);
      hud.update(game, dt);
      break;
    case "ending":
      hud.update(game, dt);
      if (screenTime >= ENDING_MS) {
        showResult();
      }
      break;
  }
  view.update(dt);
  view.draw();
}

// 残り時間が少なくなったら、盤面のふちと鼓動で知らせる
function warn(dt: number): void {
  if (game.over) return;
  const ratio = game.timeLeft / TIME_LIMIT_MS;
  const urgency = Math.max(0, 1 - ratio / TIME_BAR_LOW_RATIO);
  view.danger = urgency > 0 ? 0.35 + 0.65 * urgency : 0;
  if (urgency <= 0) {
    heartbeatIn = 0;
    return;
  }
  heartbeatIn -= dt;
  if (heartbeatIn <= 0) {
    playHeartbeat();
    heartbeatIn = 900 - 400 * urgency;
  }
}

// ---- ダイアログ ----
function renderRanking(list: HTMLOListElement, entries: readonly ScoreEntry[], current: number): void {
  list.replaceChildren(
    ...entries.map((e, i) => {
      const li = document.createElement("li");
      if (i === current) {
        li.className = "current";
        li.setAttribute("aria-current", "true");
      }
      for (const [name, text] of [
        ["rank", `${i + 1}`],
        ["points", formatNumber(e.score)],
        ["best-chain", e.maxChain > 0 ? `${e.maxChain}連鎖` : ""],
      ] as const) {
        const span = document.createElement("span");
        span.className = name;
        span.textContent = text;
        li.append(span);
      }
      return li;
    }),
  );
}

function closeDialogs(): void {
  for (const d of document.querySelectorAll("dialog")) if (d.open) d.close();
}

function openSettings(): void {
  playUi();
  settingsDialog.showModal();
  settingsDialog.scrollTop = 0;
}

settingsDialog.addEventListener("close", () => {
  stopPreview();
  if (screen === "pause" || screen === "resume") pauseBgm();
});

startBtn.addEventListener("click", () => startGame());
againBtn.addEventListener("click", () => startGame());
practiceBtn.addEventListener("click", () => startGame(game.seed));
resumeBtn.addEventListener("click", resume);
pauseBtn.addEventListener("click", pause);
settingsBtn.addEventListener("click", openSettings);
pauseSettingsBtn.addEventListener("click", openSettings);
function backToTitle(): void {
  stopResultSounds();
  playUi();
  stopBgm();
  closeDialogs();
  showTitle();
}
titleBtn.addEventListener("click", backToTitle);

// 今のプレイを捨てる操作は、押し間違いに備えて一度確かめる
let onConfirm: () => void = () => {};
function confirmLeave(title: string, text: string, ok: string, then: () => void): void {
  playUi();
  confirmTitleEl.textContent = title;
  confirmTextEl.textContent = text;
  confirmOkBtn.textContent = ok;
  onConfirm = then;
  confirmDialog.showModal();
}
retryBtn.addEventListener("click", () => confirmLeave(
  "最初からやり直しますか？",
  practice ? "同じ盤面で練習をやり直します。スコアは記録に残りません。"
    : "今のプレイを終了し、新しい盤面で始めます。スコアは記録に残りません。",
  "やり直す", () => startGame(practice ? game.seed : undefined),
));
quitBtn.addEventListener("click", () => confirmLeave(
  "タイトルへ戻りますか？", "今のプレイを終了します。スコアは記録に残りません。", "タイトルへ", backToTitle,
));
confirmOkBtn.addEventListener("click", () => onConfirm());
confirmCancelBtn.addEventListener("click", () => {
  playUi();
  confirmDialog.close();
});
howtoBtn.addEventListener("click", () => {
  playUi();
  howtoDialog.showModal();
  howtoDialog.scrollTop = 0;
  drawRules(howtoDialog.querySelectorAll("canvas"), settings.patterns);
});
recordsBtn.addEventListener("click", () => {
  playUi();
  const entries = loadBest10();
  recordsTitleEl.textContent = hasUnsavedScores() ? "ベスト10（未保存あり）" : "ベスト10";
  renderRanking(recordsRankingEl, entries, -1);
  recordsEmptyEl.hidden = entries.length > 0;
  recordsDialog.showModal();
  recordsDialog.scrollTop = 0;
});

for (const dialog of [recordsDialog, howtoDialog, settingsDialog]) {
  dialog.querySelector("[data-close]")!.addEventListener("click", () => {
    playUi();
    dialog.close();
  });
  // 外側を押しても閉じる
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
}
// Esc: 一時停止からは再開、結果からはタイトルへ
pauseDialog.addEventListener("cancel", (e) => {
  e.preventDefault();
  resume();
});
resultDialog.addEventListener("cancel", (e) => {
  e.preventDefault();
  titleBtn.click();
});

window.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  // 停止に使ったEscやその長押しで、開いたばかりのダイアログを閉じない。
  if (e.code === "Escape" && (screen === "play" || screen === "resume" || e.repeat)) {
    e.preventDefault();
    if (!e.repeat) pause();
    return;
  }
  if (e.repeat) return;
  // タイトルでは、ボタンを選んでいなくても Enter / スペースで始められる
  if (screen === "title" && (e.code === "Enter" || e.code === "Space")
    && !document.querySelector("dialog[open]") && !(e.target instanceof HTMLButtonElement)) {
    e.preventDefault();
    startGame();
    return;
  }
  if (e.code === "KeyP") {
    if (screen !== "pause") pause();
    else if (!settingsDialog.open && !confirmDialog.open) resume();
  }
});

// いまの操作方法。フォーカス枠を出すかどうかに使う(style.css)
window.addEventListener("pointerdown", () => { document.body.dataset["input"] = "pointer"; }, true);
window.addEventListener("keydown", () => { document.body.dataset["input"] = "keys"; }, true);

// 画面を離れたら自動で一時停止する
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    stopAllSounds();
    if (screen === "play" || screen === "resume") pause();
    else pauseBgm();
    return;
  }
  // 開始・終了演出の途中で離れた場合は、見えていたところから続ける。
  if (screen === "pause" || screen === "result") return;
  startLoop();
  if (screen === "intro" || screen === "play") {
    playBgm(settings.bgm ?? "");
  } else if (screen === "title") {
    resumeBgm();
  }
});

// ---- 設定 ----
function save<K extends keyof Settings>(key: K, value: Settings[K]): void {
  settingsWarningEl.hidden = saveSetting(key, value);
}

type FlagKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];
function bindSwitch(el: HTMLInputElement, key: FlagKey, apply: () => void): void {
  el.checked = settings[key];
  apply();
  el.addEventListener("change", () => {
    save(key, el.checked);
    playUi();
    apply();
  });
}

function bindSlider(
  el: HTMLInputElement, out: HTMLElement, key: "bgmVolume" | "seVolume", apply: () => void,
): void {
  const show = (): void => {
    out.textContent = el.value;
    el.style.setProperty("--v", `${(Number(el.value) / VOLUME_STEPS) * 100}%`);
  };
  el.value = String(settings[key]);
  show();
  el.addEventListener("input", () => {
    save(key, Number(el.value));
    show();
    apply();
  });
}

bindSwitch(patternsEl, "patterns", () => {
  view.setMarks(settings.patterns);
  if (!looping) view.draw();
});
bindSwitch(calmEl, "calm", () => {
  view.calm = settings.calm;
  document.body.classList.toggle("calm", settings.calm);
  if (screen === "title" && game) {
    view.hold = view.finger = null;
    game.release();
    bot = settings.calm ? null : new Bot(game, view);
  }
});
bindSwitch(vibrateEl, "vibrate", () => {});
vibrateEl.addEventListener("change", () => vibrate(30));
vibrateEl.hidden = vibrateLabelEl.hidden = !canVibrate;
bindSlider(bgmVolumeEl, bgmVolumeValueEl, "bgmVolume", applyBgmVolume);
function showSeHint(): void {
  seHintEl.textContent = settings.seVolume === 0 ? "消音中" : "選んで試聴";
}
showSeHint();
bindSlider(seVolumeEl, seVolumeValueEl, "seVolume", () => {
  applySeVolume();
  showSeHint();
});
seVolumeEl.addEventListener("change", previewTheme);
for (const radio of seThemes) {
  radio.checked = radio.value === settings.seTheme;
  radio.addEventListener("change", () => {
    if (!radio.checked || !isSeTheme(radio.value)) return;
    save("seTheme", radio.value);
    previewTheme();
  });
  // 選択済みのカードは change が起きないので、再タップでも試聴できるようにする。
  radio.addEventListener("click", () => {
    if (radio.value === settings.seTheme) previewTheme();
  });
}

void loadTracks().then((files) => {
  bgmSelectEl.append(new Option("なし", ""), ...files.map((f) => new Option(trackLabel(f), f)));
  // 初めて遊ぶ人には最初の曲を流す。消えた曲を選んでいた場合は「なし」に戻す
  const previous = settings.bgm;
  settings.bgm ??= files[0] ?? "";
  if (!files.includes(settings.bgm)) settings.bgm = "";
  bgmSelectEl.value = settings.bgm;
  // 初回の選曲より先にスタートした場合も、再生中の曲と設定を合わせる。
  if (previous !== settings.bgm && !document.hidden && (screen === "intro" || screen === "play")) {
    playBgm(settings.bgm);
  }
});
bgmSelectEl.addEventListener("change", () => {
  save("bgm", bgmSelectEl.value);
  playBgm(bgmSelectEl.value); // 選んだ曲をその場で試聴する
});
versionEl.textContent = `v${VERSION}`;

// ---- 起動 ----
new ResizeObserver(() => {
  view.resize();
  logo.resize();
  view.draw();
}).observe(fieldEl);
window.addEventListener("scroll", () => view.forgetRect(), { passive: true });

showTitle();
view.warmUp();

// 動作確認・録画スクリプト用
export { game, screen, view };
