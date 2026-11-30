// RENSA! — ゲームエンジン本体。
// 盤面状態・入力・消去判定・重力・アニメーションループなど、状態を共有する
// 中心ロジックをまとめる。独立した処理(定数/DOM/座標/乱数/サウンド/永続化)は
// 専用モジュールへ分離している。

import {
  VERSION,
  SIZE,
  CELL_COUNT,
  MIN_MATCH,
  FALL_MS,
  TIME_LIMIT_MS,
  RECOVER_MS_PER_PANEL,
  SPEED_RAMP_MS,
  SPEED_RAMP_MAX,
  SPEED_STEP_MS,
  MILESTONE_CHAIN_INTERVAL,
  FADE_MS,
  FADE_MS_MIN,
  FADE_CHAIN_STEP,
  FADE_CHAIN_MAX,
  DRAG_SCALE,
  TIME_BAR_MID_RATIO,
  TIME_BAR_LOW_RATIO,
  TICK_MAX_DT_MS,
  BOARD_INIT_GUARD,
} from "./constants.js";
import type { Color, Panel } from "./constants.js";
import {
  boardEl,
  scoreEl,
  highScoreEl,
  newRecordEl,
  chainEl,
  maxchainEl,
  levelEl,
  seedDisplayEl,
  resetBtn,
  versionEl,
  previewEl,
  timeBarFillEl,
  timeBarTextEl,
  timerEl,
  timeBarEl,
  gameOverEl,
  finalScoreEl,
  finalChainEl,
  scoreListEl,
  restartBtn,
  resultMenuBtn,
  chainMilestoneEl,
  startscreenEl,
  startBtn,
  startButtonLabelEl,
  startDescriptionEl,
  pauseDescriptionEl,
  menuRestartBtn,
  restartConfirmationEl,
  confirmRestartBtn,
  bgmSelectEl,
  bgmVolumeEl,
  bgmVolumeValueEl,
  seVolumeEl,
  seVolumeValueEl,
  patternToggleEl,
  playtimeEl,
} from "./dom.js";
import {
  idx,
  rowOf,
  colOf,
  clamp,
  boardMetrics,
  invalidateMetrics,
  cellTransform,
  pointerToCell,
} from "./geometry.js";
import { initRng, randomColor } from "./rng.js";
import {
  playMatchSound,
  playVanishSound,
  playGameOverSound,
  getSeVolumeStep,
  setSeVolumeStep,
} from "./sound.js";
import { loadBest10, saveBest10 } from "./storage.js";
import type { ScoreEntry } from "./storage.js";
import { populateBgmSelect, playBgm, stopBgm, getVolumeStep, setVolumeStep } from "./bgm.js";
import { resetEffects, showPanelClear, showTimeGain } from "./effects.js";

// ---- 状態 ----
let board: (Panel | null)[] = new Array(CELL_COUNT).fill(null);
const panelEls = new Map<number, HTMLDivElement>();
let nextId = 1;
let score = 0;
let highScore = 0;
let chain = 0;
let maxChain = 0; // セッション中の最大チェイン数

let nextColors: Color[] = [];            // 各列の次に落ちてくる色
const previewEls: HTMLDivElement[] = []; // プレビュー行のセル(列順)

let selectedId: number | null = null;
let activePointer: number | null = null;
let keyboardHeld = false;
const arrowSteps: Partial<Record<string, [number, number]>> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};
let dragCell = -1;          // ドラッグ中の保持パネルの論理セル
// ドラッグ中の盤面 rect キャッシュ。getBoundingClientRect は強制レイアウトを起こすため
// pointerdown で1回だけ取得し、resize/scroll で破棄する(盤面はドラッグ中に動かない)。
let dragRect: DOMRect | null = null;
let fallUntil = 0;
let timeLeftMs = TIME_LIMIT_MS; // 残り時間
let lastFrameTime = 0;          // 直前フレームの時刻(delta計算用)
let frame = 0;                  // 次のフレーム。0 はプレイ停止中
let pausedAt: number | null = null;
let pausedDuration = 0;
let pausedBoardAnimations: Animation[] = [];
let lastSpeedStep = 0;          // 前フレームの速度ステップ(レベル更新検知用)

// 毎フレームの無駄な DOM 書き込みを抑えるための直近値キャッシュ
let lastElapsedSec = -1; // 直近に表示したプレイ秒数(playtime更新のゲート)
let lastBarBand = "";    // 直近のタイムバー色バンド("high"|"mid"|"low")
let lastBarSec = -1;     // 直近のタイムバー表示秒

// ゲーム開始時刻。リセット時に更新し、LEVELと速度倍率を1に戻す。
let sessionStartTime = 0;

// メニューを開いている間は、消去や落下を含むゲーム内時刻を進めない。
function gameTime(): number {
  return (pausedAt ?? performance.now()) - pausedDuration;
}

// 全パネルを論理位置へ再配置(リサイズ時など)
function syncAllPositions(): void {
  for (let i = 0; i < CELL_COUNT; i++) {
    const p = board[i];
    if (!p) continue;
    const el = panelEls.get(p.id);
    if (el) el.style.transform = cellTransform(rowOf(i), colOf(i));
  }
}

// 50チェーン達成時のオーバーレイ表示(3秒、CSSアニメーションで自動フェード)
function showChainMilestone(chainCount: number): void {
  chainMilestoneEl.textContent = `CHAIN ${chainCount}!!`;
  chainMilestoneEl.classList.remove("show");
  void chainMilestoneEl.offsetWidth; // アニメーションをリセットするためのreflow
  chainMilestoneEl.classList.add("show");
}

// チェイン数に応じたフェード時間を返す。
// chain=0 → FADE_MS、chain=FADE_CHAIN_MAX → FADE_MS_MIN。FADE_CHAIN_STEP ごとに段階的に短縮。
function currentFadeMs(): number {
  const maxSteps = FADE_CHAIN_MAX / FADE_CHAIN_STEP;
  const steps = Math.min(Math.floor(chain / FADE_CHAIN_STEP), maxSteps);
  return Math.round(FADE_MS - (steps * (FADE_MS - FADE_MS_MIN)) / maxSteps);
}

// ---- 盤面生成 ----
function makePanel(color: Color): Panel {
  return { id: nextId++, color, fadingSince: null, fadePct: -1 };
}

// 同色の連結成分を全列挙 (4近傍)
function findComponents(): number[][] {
  const seen = new Array<boolean>(CELL_COUNT).fill(false);
  const comps: number[][] = [];
  for (let i = 0; i < CELL_COUNT; i++) {
    const p = board[i];
    if (!p || seen[i]) continue;
    const color = p.color;
    const stack = [i];
    const comp: number[] = [];
    seen[i] = true;
    while (stack.length) {
      const cur = stack.pop()!;
      comp.push(cur);
      const r = rowOf(cur);
      const c = colOf(cur);
      const neighbors = [
        r > 0 ? idx(r - 1, c) : -1,
        r < SIZE - 1 ? idx(r + 1, c) : -1,
        c > 0 ? idx(r, c - 1) : -1,
        c < SIZE - 1 ? idx(r, c + 1) : -1,
      ];
      for (const n of neighbors) {
        if (n < 0 || seen[n]) continue;
        const np = board[n];
        if (np && np.color === color) {
          seen[n] = true;
          stack.push(n);
        }
      }
    }
    comps.push(comp);
  }
  return comps;
}

// 初期盤面: 5連結ができないようにして生成
function initBoard(): void {
  for (let i = 0; i < CELL_COUNT; i++) {
    board[i] = makePanel(randomColor());
  }
  // 5個以上の塊が無くなるまで一部を塗り替える
  for (let guard = 0; guard < BOARD_INIT_GUARD; guard++) {
    const big = findComponents().filter((c) => c.length >= MIN_MATCH);
    if (big.length === 0) break;
    for (const comp of big) {
      const pick = comp[Math.floor(Math.random() * comp.length)]!;
      const p = board[pick]!;
      let nc = randomColor();
      while (nc === p.color) nc = randomColor();
      p.color = nc;
    }
  }
}

// ---- 描画 ----
// パネル要素を生成する。DOMへ追加する前に初期 transform を確定させることで、
// 追加直後の原点(左上)がトランジションの起点として残るのを防ぐ(斜め落下対策)。
function createPanelEl(panel: Panel, transform: string): HTMLDivElement {
  const el = document.createElement("div");
  el.className = `panel color-${panel.color}`;
  el.dataset["id"] = String(panel.id);
  el.style.opacity = "1";
  el.style.transform = transform;
  boardEl.appendChild(el);
  panelEls.set(panel.id, el);
  return el;
}

// 次に落ちてくる色のプレビュー行を描画
function renderPreview(): void {
  previewEl.innerHTML = "";
  previewEls.length = 0;
  for (let col = 0; col < SIZE; col++) {
    const cell = document.createElement("div");
    cell.className = `preview-cell color-${nextColors[col]!}`;
    previewEl.appendChild(cell);
    previewEls.push(cell);
  }
}

// 指定列の次色を更新(状態とプレビュー表示の両方)
function setNextColor(col: number, color: Color): void {
  nextColors[col] = color;
  const cell = previewEls[col];
  if (cell) cell.className = `preview-cell color-${color}`;
}

function render(): void {
  boardEl.innerHTML = "";
  panelEls.clear();
  for (let i = 0; i < CELL_COUNT; i++) {
    const p = board[i];
    if (!p) continue;
    createPanelEl(p, cellTransform(rowOf(i), colOf(i)));
  }
}

function setSelected(id: number | null): void {
  if (selectedId !== null) {
    const prev = panelEls.get(selectedId);
    if (prev) prev.classList.remove("selected");
  }
  selectedId = id;
  if (id !== null) {
    const el = panelEls.get(id);
    if (el) el.classList.add("selected");
  }
}

// ---- 入力 (マウス & タッチ) ----
function onPointerDown(e: PointerEvent): void {
  // 落下アニメ中でも掴めるようにする。board[] は重力処理後に確定済みで
  // 視覚位置だけがアニメ中なので、論理的には掴んで問題ない。
  if (!frame || activePointer !== null || !e.isPrimary || e.button !== 0) return;
  const rect = (dragRect = boardEl.getBoundingClientRect());
  const { row, col } = pointerToCell(e.clientX, e.clientY, rect);
  const cell = idx(row, col);
  const panel = board[cell];
  if (!panel) return;

  releaseKeyboardPanel();
  boardEl.focus({ preventScroll: true });
  setSelected(panel.id);
  activePointer = e.pointerId;
  dragCell = cell;
  try {
    boardEl.setPointerCapture(e.pointerId);
  } catch {
    /* synthetic pointer や未対応環境では無視 */
  }

  const el = panelEls.get(panel.id)!;
  el.classList.remove("falling"); // 落下トランジションを切り、掴んだ瞬間に指へ追従させる
  el.classList.add("dragging");
  followPointer(el, e.clientX, e.clientY, rect);
  e.preventDefault();
}

function onPointerMove(e: PointerEvent): void {
  if (activePointer !== e.pointerId || selectedId === null) return;

  const held = board[dragCell];
  if (!held || held.id !== selectedId) return;

  // rect は pointerdown で取得したキャッシュを使い回す(resize/scroll時のみ再取得)
  const rect = dragRect ?? (dragRect = boardEl.getBoundingClientRect());
  const heldEl = panelEls.get(selectedId)!;
  followPointer(heldEl, e.clientX, e.clientY, rect);

  const { row, col } = pointerToCell(e.clientX, e.clientY, rect);
  const newCell = idx(row, col);
  if (newCell === dragCell) return;
  swapPanel(dragCell, newCell, true);
  dragCell = newCell;
  resolveMatches();
}

function swapPanel(from: number, to: number, followDrag: boolean): void {
  const held = board[from]!;
  const target = board[to]!;
  board[from] = target;
  board[to] = held;
  const targetEl = panelEls.get(target.id)!;
  targetEl.classList.remove("falling");
  targetEl.style.transform = cellTransform(rowOf(from), colOf(from));
  if (!followDrag) {
    const heldEl = panelEls.get(held.id)!;
    heldEl.classList.remove("falling");
    heldEl.style.transform = cellTransform(rowOf(to), colOf(to));
  }
}

function onPointerUp(e: PointerEvent): void {
  if (activePointer !== e.pointerId) return;
  releasePointer();
  resolveMatches();
}

function releasePointer(): void {
  if (activePointer === null) return;
  const pointer = activePointer;
  activePointer = null;
  dragRect = null;
  if (selectedId !== null) {
    const el = panelEls.get(selectedId);
    if (el) {
      el.classList.remove("dragging");
      el.style.transform = cellTransform(rowOf(dragCell), colOf(dragCell));
    }
  }
  if (boardEl.hasPointerCapture(pointer)) boardEl.releasePointerCapture(pointer);
}

function releaseKeyboardPanel(): void {
  keyboardHeld = false;
  if (selectedId !== null) panelEls.get(selectedId)?.classList.remove("held");
}

function onBoardKeyDown(e: KeyboardEvent): void {
  if (!frame || activePointer !== null || e.altKey || e.ctrlKey || e.metaKey) return;
  const direction = Object.hasOwn(arrowSteps, e.key) ? arrowSteps[e.key] : undefined;
  const activate = e.key === " " || e.key === "Enter";
  if (!direction && !activate) return;
  e.preventDefault();

  let cell = board.findIndex((panel) => panel?.id === selectedId);
  if (cell < 0) {
    cell = idx(Math.floor(SIZE / 2), Math.floor(SIZE / 2));
    setSelected(board[cell]!.id);
  }

  if (activate) {
    if (e.repeat) return;
    keyboardHeld = !keyboardHeld;
    panelEls.get(board[cell]!.id)?.classList.toggle("held", keyboardHeld);
    return;
  }
  if (!direction) return;

  const [dr, dc] = direction;
  const row = clamp(rowOf(cell) + dr, 0, SIZE - 1);
  const col = clamp(colOf(cell) + dc, 0, SIZE - 1);
  const next = idx(row, col);
  if (next === cell) return;
  if (keyboardHeld) {
    swapPanel(cell, next, false);
    resolveMatches();
  } else {
    setSelected(board[next]!.id);
  }
}

// 保持パネルをポインタ位置へ追従(中心合わせ + 拡大)。
// rect は呼び出し側で1イベント1回だけ取得して渡す(cell はキャッシュ参照)。
function followPointer(
  el: HTMLDivElement,
  clientX: number,
  clientY: number,
  rect: DOMRect,
): void {
  const { cell } = boardMetrics();
  const x = clamp(clientX - rect.left - cell / 2, 0, rect.width - cell);
  const y = clamp(clientY - rect.top - cell / 2, 0, rect.height - cell);
  el.style.transform = `translate(${x}px, ${y}px) scale(${DRAG_SCALE})`;
}

// パネルをフェード開始(または連鎖巻き込みでタイマーリセット)状態にする。
// 消去の境界線と残り時間ゲージは CSS で描画し、JS は進行率だけを更新する。
function startFading(p: Panel, now: number): void {
  p.fadingSince = now;
  p.fadePct = -1;
  const el = panelEls.get(p.id);
  if (el) {
    el.classList.add("fading");
    el.style.setProperty("--fade-pct", "0%");
  }
}

// ---- 消去判定 (仕様3・5) ----
function resolveMatches(now = gameTime()): void {
  const comps = findComponents();
  let newlyFading = 0;
  for (const comp of comps) {
    const panels = comp.map((i) => board[i]!);
    const hasFading = panels.some((p) => p.fadingSince !== null);
    const hasFresh = panels.some((p) => p.fadingSince === null);
    if (hasFading && hasFresh) {
      // 消えかけのパネルに同色が接触 → サイズに関わらず連結した同色を
      // すべて巻き込んで消失させ、タイマーをリセットする。
      // 新しくフェードに加わった分だけ時間を回復する。
      newlyFading += panels.filter((p) => p.fadingSince === null).length;
      for (const p of panels) startFading(p, now);
    } else if (!hasFading && comp.length >= MIN_MATCH) {
      // 新しく5個以上つながった塊 → フェード開始
      newlyFading += comp.length;
      for (const p of panels) startFading(p, now);
    }
    // それ以外(全員フェード中で新規なし / 5未満で消えかけ無し)は変更しない
  }
  if (newlyFading > 0) {
    const before = timeLeftMs;
    timeLeftMs = Math.min(TIME_LIMIT_MS, timeLeftMs + newlyFading * RECOVER_MS_PER_PANEL);
    showTimeGain(timeLeftMs - before);
    playMatchSound(chain);
  }
}

// ---- 重力・補充 (仕様4) ----
function applyGravity(): void {
  const affectedCols: number[] = [];
  for (let col = 0; col < SIZE; col++) {
    const survivors: Panel[] = [];
    for (let row = 0; row < SIZE; row++) {
      const p = board[idx(row, col)];
      if (p) survivors.push(p);
    }
    const emptyCount = SIZE - survivors.length;
    if (emptyCount === 0) continue;
    affectedCols.push(col);

    const newPanels: Panel[] = [];
    for (let k = 0; k < emptyCount; k++) {
      // 一番下に積まれる(最初に落ちてくる)パネルはプレビューの色を使う
      const color = k === emptyCount - 1 ? nextColors[col]! : randomColor();
      newPanels.push(makePanel(color));
    }
    // プレビュー色を消費したので次色を補充し、表示を更新する
    setNextColor(col, randomColor());
    const column = [...newPanels, ...survivors]; // 上から並ぶ

    for (let row = 0; row < SIZE; row++) {
      const panel = column[row]!;
      board[idx(row, col)] = panel;
      const el = panelEls.get(panel.id);
      if (!el) {
        // 新規パネルは盤面の上(画面外)の開始位置で生成する。
        // createPanelEl が append 前に transform を設定するので、左上からの斜め移動にならない。
        const startRow = row - emptyCount; // 負の行 = 上方
        createPanelEl(panel, cellTransform(startRow, col));
      }
    }
  }

  if (affectedCols.length === 0) return;

  // 開始位置をブラウザに確定させてから(リフロー強制)目標位置へ遷移させる。
  // これをしないとトランジションが原点(左上)から斜めに走り、左右に流れて見える。
  void boardEl.offsetHeight;

  for (const col of affectedCols) {
    for (let row = 0; row < SIZE; row++) {
      const p = board[idx(row, col)];
      if (!p) continue;
      const el = panelEls.get(p.id);
      if (!el) continue;
      if (activePointer !== null && p.id === selectedId) {
        // ドラッグ中パネルは落下アニメをスキップし、dragCell だけ新位置に更新する。
        // これをしないと onPointerUp が古い dragCell で要素を誤配置し黒背景が残る。
        dragCell = idx(row, col);
        continue;
      }
      el.classList.add("falling"); // 上→下の落下アニメを有効化
      el.style.transform = cellTransform(row, col);
    }
  }

  fallUntil = gameTime() + FALL_MS;
}

// ---- タイムリミット ----
// セッション経過時間に応じた速度倍率
function timeSpeedRate(now: number): number {
  const elapsed = Math.min(now - sessionStartTime, SPEED_RAMP_MS);
  const totalSteps = SPEED_RAMP_MS / SPEED_STEP_MS;
  const step = Math.floor(elapsed / SPEED_STEP_MS); // 現在のステップ
  return 1 + (SPEED_RAMP_MAX - 1) * (step / totalSteps);
}

function updateTimeBar(): void {
  const ratio = Math.max(0, Math.min(1, timeLeftMs / TIME_LIMIT_MS));
  // レイアウトを変えずにバーを毎フレーム更新する。
  timeBarFillEl.style.transform = `scaleX(${ratio})`;
  // 色バンドは境界をまたいだ時だけ書き換える
  const band = ratio > TIME_BAR_MID_RATIO ? "high" : ratio > TIME_BAR_LOW_RATIO ? "mid" : "low";
  if (band !== lastBarBand) {
    lastBarBand = band;
    timerEl.dataset["band"] = band;
  }
  // 残り秒(切り上げ)は変わった時だけ書き換える
  const sec = Math.ceil(timeLeftMs / 1000);
  if (sec !== lastBarSec) {
    lastBarSec = sec;
    timeBarTextEl.textContent = String(sec);
    timeBarEl.setAttribute("aria-valuenow", String(sec));
  }
}

function showHighScore(value: number): void {
  highScore = value;
  highScoreEl.textContent = String(value);
}

// ---- ゲームオーバー ----
function renderScoreRanking(entries: ScoreEntry[], current: ScoreEntry): void {
  scoreListEl.innerHTML = "";
  let highlighted = false;
  for (const e of entries) {
    const li = document.createElement("li");
    li.innerHTML =
      `<span class="rank-score">${e.score}</span>` +
      `<span class="rank-chain">${e.maxChain} chain</span>`;
    // 今回の結果(スコアと最大チェインが一致する最初の行)を強調
    if (!highlighted && e.score === current.score && e.maxChain === current.maxChain) {
      li.classList.add("rank-current");
      highlighted = true;
    }
    scoreListEl.appendChild(li);
  }
}

function triggerGameOver(): void {
  stopGameLoop();
  playGameOverSound();
  finalScoreEl.textContent = String(score);
  finalChainEl.textContent = String(maxChain);
  const current: ScoreEntry = { score, maxChain };
  const top10 = saveBest10(current);
  renderScoreRanking(top10, current);
  gameOverEl.showModal();
}

// ---- アニメーションループ ----
function tick(): void {
  const now = gameTime();

  // 残り時間を減らす(タブ非表示などによる大ジャンプは抑制)
  if (lastFrameTime === 0) lastFrameTime = now;
  const dt = Math.min(now - lastFrameTime, TICK_MAX_DT_MS);
  lastFrameTime = now;
  timeLeftMs -= dt * timeSpeedRate(now);

  if (fallUntil !== 0 && now >= fallUntil) {
    fallUntil = 0;
    for (const el of panelEls.values()) el.classList.remove("falling");
    resolveMatches(now);
  }

  // 速度ステップが上がったらレベル表示を更新
  const step = Math.floor(Math.min(now - sessionStartTime, SPEED_RAMP_MS) / SPEED_STEP_MS);
  if (step !== lastSpeedStep) {
    lastSpeedStep = step;
    levelEl.textContent = String(step + 1);
  }

  // プレイ時間を秒で更新(秒が変わった時だけ書き換える)
  const elapsedSec = Math.floor((now - sessionStartTime) / 1000);
  if (elapsedSec !== lastElapsedSec) {
    lastElapsedSec = elapsedSec;
    playtimeEl.innerHTML = `${elapsedSec}<small>s</small>`;
  }

  // フェード中パネルの有無はフレーム内で不変。1回だけ走査して使い回す
  const anyFading = board.some((p) => p && p.fadingSince !== null);

  if (timeLeftMs <= 0) {
    timeLeftMs = 0;
    updateTimeBar();
    // フェード中パネルがある間はゲームオーバーを遅らせる
    if (!anyFading) {
      triggerGameOver();
      return;
    }
  }

  if (!anyFading && !fallUntil && chain !== 0) {
    chain = 0;
    chainEl.textContent = "0";
  }

  // フェード時間は chain にのみ依存し、このループ中は不変なので先に1回計算する
  const fadeMs = currentFadeMs();
  const expired: number[] = [];
  for (let i = 0; i < CELL_COUNT; i++) {
    const p = board[i];
    if (!p || p.fadingSince === null) continue;
    const elapsed = now - p.fadingSince;
    if (elapsed >= fadeMs) {
      expired.push(i);
    } else {
      // 上から色が暗くなり、下端のゲージは右から縮む。
      // 同じ進行率は DOM に書き込まない。
      const pct = Math.min(Math.floor((elapsed / fadeMs) * 100), 100);
      if (pct !== p.fadePct) {
        p.fadePct = pct;
        const el = panelEls.get(p.id);
        if (el) el.style.setProperty("--fade-pct", `${pct}%`);
      }
    }
  }

  if (expired.length > 0) {
    chain++;
    const cleared = expired.map((cellIndex) => ({ cellIndex, color: board[cellIndex]!.color }));
    for (const i of expired) {
      const p = board[i]!;
      const el = panelEls.get(p.id);
      if (el) el.remove();
      panelEls.delete(p.id);
      if (selectedId === p.id) {
        selectedId = null;
        releasePointer();
        releaseKeyboardPanel();
      }
      board[i] = null;
    }
    score += expired.length * chain;
    scoreEl.textContent = String(score);
    if (score > highScore) {
      showHighScore(score);
      if (!newRecordEl.textContent) newRecordEl.textContent = "NEW RECORD";
    }
    chainEl.textContent = String(chain);
    if (chain > maxChain) {
      maxChain = chain;
      maxchainEl.textContent = String(maxChain);
    }
    if (chain % MILESTONE_CHAIN_INTERVAL === 0) showChainMilestone(chain);
    showPanelClear(cleared, chain);
    playVanishSound(chain);
    applyGravity();
  }

  updateTimeBar();
  frame = requestAnimationFrame(tick);
}

// ---- リセット ----
function reset(): void {
  for (const animation of pausedBoardAnimations) animation.cancel();
  pausedBoardAnimations = [];
  pausedAt = null;
  pausedDuration = 0;
  fallUntil = 0;
  selectedId = null;
  score = 0;
  chain = 0;
  maxChain = 0;
  scoreEl.textContent = "0";
  showHighScore(loadBest10().reduce((best, entry) => Math.max(best, entry.score), 0));
  newRecordEl.textContent = "";
  chainEl.textContent = "0";
  maxchainEl.textContent = "0";
  timeLeftMs = TIME_LIMIT_MS;
  lastFrameTime = 0;
  resetEffects();
  chainMilestoneEl.classList.remove("show");
  chainMilestoneEl.textContent = "";
  // 表示ゲート用キャッシュをリセットし、バー・秒表示を確実に描き直す
  lastElapsedSec = -1;
  playtimeEl.innerHTML = "0<small>s</small>";
  lastBarBand = "";
  lastBarSec = -1;
  updateTimeBar();
  sessionStartTime = gameTime();
  lastSpeedStep = 0;
  levelEl.textContent = "1";

  // 新しいSeedで乱数を初期化して表示
  const seed = (Math.random() * 0x100000000) >>> 0;
  initRng(seed);
  seedDisplayEl.textContent = seed.toString(16).toUpperCase().padStart(8, "0");

  board = new Array(CELL_COUNT).fill(null);
  initBoard();
  render();
  nextColors = Array.from({ length: SIZE }, () => randomColor());
  renderPreview();
  // 中央パネルを初期選択
  const center = board[idx(Math.floor(SIZE / 2), Math.floor(SIZE / 2))];
  if (center) setSelected(center.id);
}

// ---- イベント登録 / 起動 ----
versionEl.textContent = `v${VERSION}`;
boardEl.addEventListener("pointerdown", onPointerDown);
boardEl.addEventListener("pointermove", onPointerMove);
boardEl.addEventListener("pointerup", onPointerUp);
boardEl.addEventListener("pointercancel", onPointerUp);
boardEl.addEventListener("lostpointercapture", onPointerUp);
boardEl.addEventListener("keydown", onBoardKeyDown);
boardEl.addEventListener("blur", releaseKeyboardPanel);

function stopGameLoop(): void {
  cancelAnimationFrame(frame);
  frame = 0;
  releasePointer();
  releaseKeyboardPanel();
  stopBgm();
}

function showStartScreen(): void {
  if (frame) {
    pausedAt = performance.now();
    stopGameLoop();
    pausedBoardAnimations = boardEl.getAnimations({ subtree: true })
      .filter((animation) => animation.playState === "running");
    for (const animation of pausedBoardAnimations) animation.pause();
  }
  const paused = pausedAt !== null;
  startButtonLabelEl.textContent = paused ? "再開" : "スタート";
  startDescriptionEl.hidden = paused;
  pauseDescriptionEl.hidden = !paused;
  menuRestartBtn.hidden = !paused;
  gameOverEl.close();
  startscreenEl.showModal();
}

function continueGame(): void {
  startscreenEl.close();
  lastFrameTime = 0;
  playBgm(bgmSelectEl.value);
  frame = requestAnimationFrame(tick);
  boardEl.focus({ preventScroll: true });
}

function startGame(): void {
  gameOverEl.close();
  reset();
  continueGame();
}

function resumeGame(): void {
  if (pausedAt === null) return;
  pausedDuration += performance.now() - pausedAt;
  pausedAt = null;
  for (const animation of pausedBoardAnimations) {
    if (animation.playState === "paused") animation.play();
  }
  pausedBoardAnimations = [];
  continueGame();
}

resetBtn.addEventListener("click", showStartScreen);
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.repeat || frame) e.preventDefault();
  if (!e.repeat && frame) showStartScreen();
});
restartBtn.addEventListener("click", startGame);
resultMenuBtn.addEventListener("click", showStartScreen);
menuRestartBtn.addEventListener("click", () => {
  if (pausedAt !== null) restartConfirmationEl.showModal();
});
confirmRestartBtn.addEventListener("click", () => {
  if (!restartConfirmationEl.open) return;
  restartConfirmationEl.close();
  startGame();
});
restartConfirmationEl.addEventListener("close", () => {
  if (startscreenEl.open) menuRestartBtn.focus({ preventScroll: true });
});
startscreenEl.addEventListener("cancel", (e) => {
  e.preventDefault();
  resumeGame();
});
gameOverEl.addEventListener("cancel", (e) => {
  e.preventDefault();
  showStartScreen();
});
window.addEventListener("resize", () => {
  releasePointer();
  invalidateMetrics(); // ボード幅が変わるので寸法キャッシュを破棄
  dragRect = null;     // 盤面位置も変わりうるので rect キャッシュを破棄
  syncAllPositions();
});
// スクロールで盤面の画面上の位置が変わるため rect キャッシュを破棄する
window.addEventListener("scroll", () => {
  dragRect = null;
}, { passive: true });

// スタート画面の BGM コンボボックスを構築
void populateBgmSelect(bgmSelectEl);

// スタート画面でBGMを選択したら即プレビュー再生する
bgmSelectEl.addEventListener("change", () => {
  playBgm(bgmSelectEl.value);
});

// BGM 音量スライダーを記憶値で初期化し、操作に応じて即反映する
bgmVolumeEl.value = String(getVolumeStep());
bgmVolumeValueEl.textContent = String(getVolumeStep());
bgmVolumeEl.addEventListener("input", () => {
  const step = Number(bgmVolumeEl.value);
  setVolumeStep(step);
  bgmVolumeValueEl.textContent = String(step);
});

// 効果音の音量スライダー。値表示は input で即時更新し、
// スライダーを離した change で現在音量の見本(マッチ音)を鳴らす。
seVolumeEl.value = String(getSeVolumeStep());
seVolumeValueEl.textContent = String(getSeVolumeStep());
seVolumeEl.addEventListener("input", () => {
  const step = Number(seVolumeEl.value);
  setSeVolumeStep(step);
  seVolumeValueEl.textContent = String(step);
});
seVolumeEl.addEventListener("change", () => {
  playMatchSound(0); // 設定した音量の確認用サンプル
});

// パネル模様の表示切替。既定はON。OFF時のみ body に no-patterns を付けて隠す。
const PATTERN_KEY = "puzzle-patterns"; // "on" | "off"
function applyPatterns(on: boolean): void {
  patternToggleEl.checked = on;
  document.body.classList.toggle("no-patterns", !on);
}
applyPatterns(localStorage.getItem(PATTERN_KEY) !== "off");
patternToggleEl.addEventListener("change", () => {
  const on = patternToggleEl.checked;
  document.body.classList.toggle("no-patterns", !on);
  try {
    localStorage.setItem(PATTERN_KEY, on ? "on" : "off");
  } catch {
    /* storage unavailable */
  }
});

startBtn.addEventListener("click", () => {
  if (pausedAt === null) startGame();
  else resumeGame();
});
startscreenEl.showModal();
reset();
