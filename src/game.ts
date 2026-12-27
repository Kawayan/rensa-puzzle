// ゲームのルール本体。盤面・得点・時間・連鎖だけを扱い、描画や音には触れない。
// 起きた出来事は GameEvent として通知し、見た目と音は受け取った側が決める。
//
// 時刻はすべて update(dt) で進むゲーム内時計(ms)で測る。一時停止やタブ切り替えで
// update を呼ばなければ、残り時間も、色が抜ける進み具合も、レベルも止まる。

import {
  BOARD_INIT_GUARD,
  CELL_COUNT,
  FADE_CHAIN_MAX,
  FADE_CHAIN_STEP,
  FADE_MS,
  FADE_MS_MIN,
  FALL_MS,
  MILESTONE_CHAIN_INTERVAL,
  MIN_MATCH,
  RECOVER_MS_PER_PANEL,
  SIZE,
  SPEED_RAMP_MAX,
  SPEED_RAMP_MS,
  SPEED_STEP_MS,
  TIME_LIMIT_MS,
} from "./constants.js";
import type { Color, Panel } from "./constants.js";
import { colOf, componentAt, findComponents, idx, rowOf } from "./grid.js";
import type { Board } from "./grid.js";
import { createRng } from "./rng.js";
import type { Rng } from "./rng.js";

export interface VanishGroup {
  cells: number[];
  color: Color;
  points: number;
}

export type GameEvent =
  // つかんだパネルが隣と入れ替わった。linked = 移動先でつながっている同色の枚数
  | { type: "swap"; from: number; to: number; linked: number }
  // 5個以上つながった(または消えかけに継ぎ足した)。cells はつなげた位置から近い順
  | { type: "match"; cells: number[]; added: number; recoveredMs: number; chain: number; refill: boolean }
  | { type: "vanish"; groups: VanishGroup[]; chain: number; milestone: boolean }
  // 落下開始。drops は 列ごとの補充枚数
  | { type: "fall"; drops: number[] }
  | { type: "land" }
  | { type: "chainEnd"; chain: number }
  // つかんでいたパネルが消えて手から離れた
  | { type: "heldLost" }
  | { type: "over" };

export class Game {
  board: Board = new Array<Panel | null>(CELL_COUNT).fill(null);
  nextColors: Color[] = [];
  score = 0;
  chain = 0;
  maxChain = 0;
  cleared = 0; // 消したパネルの総数
  time = 0; // 経過したゲーム内時間(ms)
  timeLeft = TIME_LIMIT_MS;
  over = false;

  heldCell = -1; // つかんでいるパネルのマス。-1=つかんでいない

  private rng: Rng;
  private nextId = 1;
  private landings: number[] = []; // 落下が終わる時刻の列

  constructor(
    readonly seed: number,
    private readonly emit: (e: GameEvent) => void = () => {},
  ) {
    this.rng = createRng(seed);
    this.fillBoard();
    this.nextColors = Array.from({ length: SIZE }, () => this.rng.color());
  }

  // ---- 状態の問い合わせ ----
  get held(): Panel | null {
    return this.heldCell < 0 ? null : (this.board[this.heldCell] ?? null);
  }

  get falling(): boolean {
    return this.landings.length > 0;
  }

  get fading(): boolean {
    return this.board.some((p) => p !== null && p.fadingSince !== null);
  }

  // 0 始まりの速度段階
  private get speedStep(): number {
    return Math.floor(Math.min(this.time, SPEED_RAMP_MS) / SPEED_STEP_MS);
  }

  get level(): number {
    return this.speedStep + 1;
  }

  // 残り時間の減る速さ(1 = 等速)
  get speedRate(): number {
    const totalSteps = SPEED_RAMP_MS / SPEED_STEP_MS;
    return 1 + (SPEED_RAMP_MAX - 1) * (this.speedStep / totalSteps);
  }

  // 色が抜けきるまでの時間。連鎖が伸びるほど段階的に短くなる
  get fadeMs(): number {
    const maxSteps = FADE_CHAIN_MAX / FADE_CHAIN_STEP;
    const steps = Math.min(Math.floor(this.chain / FADE_CHAIN_STEP), maxSteps);
    return Math.round(FADE_MS - (steps * (FADE_MS - FADE_MS_MIN)) / maxSteps);
  }

  // 色の抜け具合。0=満タン、1=消える直前
  fadeProgress(p: Panel): number {
    return p.fadingSince === null ? 0 : Math.min(1, (this.time - p.fadingSince) / this.fadeMs);
  }

  // 連鎖が途切れるまでの猶予(0〜1)。最後に消えるかたまりの残り具合
  get chainLife(): number {
    let life = this.falling ? 0.02 : 0;
    for (const p of this.board) {
      if (p && p.fadingSince !== null) life = Math.max(life, 1 - this.fadeProgress(p));
    }
    return life;
  }

  // ---- 操作 ----
  grab(cell: number): boolean {
    if (this.over || !this.board[cell]) return false;
    this.heldCell = cell;
    return true;
  }

  // つかんだパネルを to のマスへ動かし、そこにあったパネルと入れ替える
  moveHeld(to: number): void {
    const from = this.heldCell;
    const held = this.held;
    const other = this.board[to];
    if (this.over || !held || !other || from === to) return;
    this.board[from] = other;
    this.board[to] = held;
    this.heldCell = to;
    // 落下中でも入れ替えた2枚はその場で操作を優先する（描画側も落下を中断する）。
    held.landsAt = other.landsAt = 0;
    const board = this.settledBoard();
    this.emit({ type: "swap", from, to, linked: componentAt(board, to).length });
    this.resolve(to, board);
  }

  release(): void {
    if (this.heldCell < 0) return;
    const cell = this.heldCell;
    this.heldCell = -1;
    if (!this.falling) this.resolve(cell);
  }

  // ---- 時間を進める ----
  update(dt: number): void {
    if (this.over) return;
    const end = this.time + dt;
    // 1フレーム内でも期限ごとに進める。消去で落下や次の消去時刻が変わる。
    for (;;) {
      const landAt = this.landings[0] ?? Infinity;
      const vanishAt = this.nextVanishAt();
      const settled = landAt === Infinity && vanishAt === Infinity;
      if (settled && this.chain !== 0) {
        const chain = this.chain;
        this.chain = 0;
        this.emit({ type: "chainEnd", chain });
      }

      const levelAt = this.time < SPEED_RAMP_MS ? this.level * SPEED_STEP_MS : Infinity;
      const next = Math.min(landAt, vanishAt, levelAt);
      // 連鎖で消去までの時間が短くなり、すでに期限を過ぎている場合もある。
      const until = Math.max(this.time, Math.min(next, end));
      const cost = (until - this.time) * this.speedRate;
      if (settled && this.timeLeft <= cost) {
        this.time += this.timeLeft / this.speedRate;
        this.timeLeft = 0;
        this.over = true;
        this.heldCell = -1;
        this.emit({ type: "over" });
        return;
      }
      this.time = until;
      this.timeLeft = Math.max(0, this.timeLeft - cost);
      if (next > end) return;

      // 同時刻なら着地で継ぎ足せるかを先に調べてから、消去を確定する。
      if (landAt <= this.time) {
        while (this.landings[0] === landAt) this.landings.shift();
        this.emit({ type: "land" });
        this.resolve(-1);
      }
      if (vanishAt <= this.time) this.vanishExpired();
    }
  }

  // ---- 内部処理 ----
  private makePanel(color: Color): Panel {
    return { id: this.nextId++, color, fadingSince: null, landsAt: 0 };
  }

  // 最初から消えるかたまりが無いように盤面を作る
  private fillBoard(): void {
    for (let i = 0; i < CELL_COUNT; i++) this.board[i] = this.makePanel(this.rng.color());
    for (let guard = 0; guard < BOARD_INIT_GUARD; guard++) {
      const big = findComponents(this.board).filter((c) => c.length >= MIN_MATCH);
      if (big.length === 0) return;
      for (const comp of big) {
        const p = this.board[comp[Math.floor(this.rng.next() * comp.length)]!]!;
        let color = this.rng.color();
        while (color === p.color) color = this.rng.color();
        p.color = color;
      }
    }
  }

  // 論理盤面には落下先がすでに入っている。重なった落下も1枚ごとに着地を待つ。
  private settledBoard(): Board {
    if (!this.falling) return this.board;
    return this.board.map((p) => p && p.landsAt > this.time ? null : p);
  }

  // つながりを調べ、消えるかたまりの色を抜き始める。origin は演出の起点になるマス
  private resolve(origin: number, board = this.settledBoard()): void {
    for (const comp of findComponents(board)) {
      const cells = comp.includes(origin) ? componentAt(board, origin) : comp;
      const panels = cells.map((i) => board[i]!);
      const fresh = panels.filter((p) => p.fadingSince === null).length;
      const refill = fresh < panels.length;
      // 新しい仲間がいない、または消えかけが無くて5個に満たないなら何も起きない
      if (fresh === 0 || (!refill && cells.length < MIN_MATCH)) continue;

      // 消えかけに継ぎ足した場合は、かたまり全体のタイマーを最初に戻す
      for (const p of panels) p.fadingSince = this.time;
      const recoveredMs = Math.min(TIME_LIMIT_MS - this.timeLeft, fresh * RECOVER_MS_PER_PANEL);
      this.timeLeft += recoveredMs;
      this.emit({ type: "match", cells, added: fresh, recoveredMs, chain: this.chain, refill });
    }
  }

  private nextVanishAt(): number {
    let first = Infinity;
    for (const p of this.board) {
      if (p && p.fadingSince !== null) first = Math.min(first, p.fadingSince);
    }
    return first + this.fadeMs;
  }

  private vanishExpired(): void {
    const fadeMs = this.fadeMs;
    const expired = new Set<number>();
    this.board.forEach((p, i) => {
      if (p && p.fadingSince !== null && p.fadingSince + fadeMs <= this.time) expired.add(i);
    });
    if (expired.size === 0) return;

    const mult = this.chain + 1; // 1連鎖目=1倍、2連鎖目=2倍…
    const groups: VanishGroup[] = findComponents(this.board)
      .map((comp) => comp.filter((i) => expired.has(i)))
      .filter((cells) => cells.length > 0)
      .map((cells) => ({ cells, color: this.board[cells[0]!]!.color, points: cells.length * mult }));

    const lostHeld = expired.has(this.heldCell);
    if (lostHeld) this.heldCell = -1;
    for (const i of expired) this.board[i] = null;

    this.score += expired.size * mult;
    this.cleared += expired.size;
    this.chain++;
    this.maxChain = Math.max(this.maxChain, this.chain);

    this.emit({
      type: "vanish",
      groups,
      chain: this.chain,
      milestone: this.chain % MILESTONE_CHAIN_INTERVAL === 0,
    });
    if (lostHeld) this.emit({ type: "heldLost" });
    this.applyGravity();
  }

  private applyGravity(): void {
    const heldId = this.held?.id;
    const landsAt = this.time + FALL_MS;
    const drops = new Array<number>(SIZE).fill(0);
    for (let col = 0; col < SIZE; col++) {
      const survivors: Panel[] = [];
      for (let row = 0; row < SIZE; row++) {
        const p = this.board[idx(row, col)];
        if (p) survivors.push(p);
      }
      const empty = SIZE - survivors.length;
      if (empty === 0) continue;
      drops[col] = empty;

      const fresh: Panel[] = [];
      for (let k = 0; k < empty; k++) {
        // 最初に落ちてくる(一番下に積まれる)1枚は予告どおりの色
        fresh.push(this.makePanel(k === empty - 1 ? this.nextColors[col]! : this.rng.color()));
      }
      this.nextColors[col] = this.rng.color();
      [...fresh, ...survivors].forEach((p, row) => {
        const i = idx(row, col);
        if (this.board[i] !== p) p.landsAt = landsAt;
        this.board[i] = p;
      });
    }
    // つかんでいるパネルの下が消えたら、論理上の位置も一緒に下がる
    if (heldId !== undefined) this.heldCell = this.board.findIndex((p) => p?.id === heldId);
    this.landings.push(landsAt);
    this.emit({ type: "fall", drops });
  }
}

// 盤面のマスの重心(行・列)。演出の表示位置に使う
export function centroid(cells: readonly number[]): { row: number; col: number } {
  let row = 0;
  let col = 0;
  for (const i of cells) {
    row += rowOf(i);
    col += colOf(i);
  }
  return { row: row / cells.length, col: col / cells.length };
}
