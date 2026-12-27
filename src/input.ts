// 盤面の操作。マウス・タッチ・キーボードを Game への指示に変える。

import { SIZE } from "./constants.js";
import { pointToCell, traceCells } from "./drag.js";
import type { DragPoint } from "./drag.js";
import type { Game } from "./game.js";
import { colOf, idx, rowOf } from "./grid.js";
import { centerCell } from "./view.js";
import type { BoardView } from "./view.js";

const ARROWS: Record<string, readonly [number, number]> = {
  ArrowUp: [-1, 0], KeyW: [-1, 0],
  ArrowDown: [1, 0], KeyS: [1, 0],
  ArrowLeft: [0, -1], KeyA: [0, -1],
  ArrowRight: [0, 1], KeyD: [0, 1],
};

interface Host {
  game(): Game | null; // 操作を受け付けない間は null
  onGrab(): void;
  onDrop(): void;
}

export class Input {
  private pointer: number | null = null; // つかんでいる指(ポインタ)の番号
  private last: DragPoint = { u: 0, v: 0 };
  private cursor = centerCell;

  constructor(
    private readonly field: HTMLElement,
    private readonly view: BoardView,
    private readonly host: Host,
  ) {
    field.addEventListener("pointerdown", (e) => this.down(e));
    field.addEventListener("pointermove", (e) => this.move(e));
    field.addEventListener("pointerup", (e) => this.up(e, true));
    field.addEventListener("pointercancel", (e) => this.up(e, false));
    field.addEventListener("contextmenu", (e) => e.preventDefault());
    window.addEventListener("keydown", (e) => this.key(e));
  }

  // 新しい局では同じマスから操作できるようにする。一時停止からの復帰時は維持する。
  resetCursor(): void {
    this.cursor = centerCell;
    this.showCursor(false);
  }

  // 開始・復帰時の操作方法に応じて、位置は保ったまま表示だけを切り替える。
  showCursor(visible: boolean): void {
    this.view.cursor = visible ? this.cursor : -1;
  }

  // つかんでいるものを放す(一時停止・終了・パネルの消失)
  cancel(): void {
    const game = this.host.game();
    if (game && game.heldCell >= 0) this.cursor = game.heldCell;
    game?.release();
    this.letGo();
    this.showCursor(false);
  }

  // 手だけを空にする。ルール側ではすでに離れている時に使う
  letGo(): void {
    if (this.pointer !== null && this.field.hasPointerCapture(this.pointer)) {
      this.field.releasePointerCapture(this.pointer);
    }
    this.pointer = null;
    this.view.hold = null;
    delete this.field.dataset["grabbing"];
  }

  private down(e: PointerEvent): void {
    const game = this.host.game();
    // 右クリックや2本目の指では、いまの操作を邪魔しない
    if (!game || e.button !== 0 || this.pointer !== null) return;
    this.view.forgetRect();
    const p = this.view.toPoint(e.clientX, e.clientY);
    if (p.v < -0.1) return; // 予告の列
    e.preventDefault();
    this.field.focus({ preventScroll: true });

    if (game.heldCell >= 0) game.release(); // キーボードでつかんでいたぶん
    const cell = pointToCell(p);
    if (!game.grab(cell)) return;
    this.pointer = e.pointerId;
    this.last = p;
    this.cursor = cell;
    this.showCursor(false);
    this.view.hold = { ...p, touch: e.pointerType !== "mouse" };
    this.field.dataset["grabbing"] = "";
    try {
      this.field.setPointerCapture(e.pointerId);
    } catch {
      /* 合成イベントなど、捕捉できない場合もそのまま動く */
    }
    this.host.onGrab();
  }

  private move(e: PointerEvent): void {
    if (e.pointerId !== this.pointer) return;
    const game = this.host.game();
    if (!game) return;
    // 1フレームに間引かれた途中の点もたどり、曲がった動きを取りこぼさない
    const points = e.getCoalescedEvents?.() ?? [];
    for (const q of points.length > 0 ? points : [e]) this.follow(game, q, false);
  }

  private follow(game: Game, e: PointerEvent, settle: boolean): void {
    if (!this.view.hold || game.heldCell < 0) return;
    const p = this.view.toPoint(e.clientX, e.clientY);
    // 指を離した時も最後の区間をたどり、終点で保留中の斜め判定だけを確定する。
    this.trace(game, this.last, p);
    if (settle) this.trace(game, p, p, true);
    this.last = p;
    this.view.hold.u = p.u;
    this.view.hold.v = p.v;
  }

  private trace(game: Game, from: DragPoint, to: DragPoint, settle = false): void {
    for (const cell of traceCells(rowOf(game.heldCell), colOf(game.heldCell), from, to, settle)) {
      game.moveHeld(cell);
    }
  }

  private up(e: PointerEvent, settle: boolean): void {
    if (e.pointerId !== this.pointer) return;
    const game = this.host.game();
    if (game) {
      if (settle) this.follow(game, e, true);
      this.cursor = Math.max(0, game.heldCell);
      game.release();
      this.host.onDrop();
    }
    this.letGo();
  }

  // 矢印キー/WASD で移動、スペース/Enter でつかむ・離す
  private key(e: KeyboardEvent): void {
    const game = this.host.game();
    if (!game || this.pointer !== null || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target instanceof HTMLButtonElement && !(e.code in ARROWS)) return;

    const dir = ARROWS[e.code];
    if (dir) {
      e.preventDefault();
      const at = game.heldCell >= 0 ? game.heldCell : this.cursor;
      const row = rowOf(at) + dir[0];
      const col = colOf(at) + dir[1];
      if (row < 0 || row >= SIZE || col < 0 || col >= SIZE) {
        this.view.cursor = at; // タッチから切り替えた最初の1打が盤外向きでも現在地を示す
        return;
      }
      if (game.heldCell >= 0) game.moveHeld(idx(row, col));
      this.view.cursor = this.cursor = idx(row, col);
    } else if (e.code === "Space" || e.code === "Enter") {
      e.preventDefault();
      if (e.repeat) return;
      if (game.heldCell >= 0) {
        game.release();
        this.host.onDrop();
      } else if (game.grab(this.cursor)) {
        this.host.onGrab();
      }
      this.view.cursor = this.cursor;
    }
  }

  // 落下でつかんだパネルが下がった時に、カーソルも付いていく
  syncCursor(game: Game): void {
    if (this.view.cursor >= 0 && game.heldCell >= 0) this.view.cursor = this.cursor = game.heldCell;
  }
}
