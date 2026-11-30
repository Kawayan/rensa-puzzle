import { clearTier, type Color } from "./constants.js";
import { boardMetrics, colOf, rowOf } from "./geometry.js";

const effects = document.getElementById("board-effects")!;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function animateEffect(el: HTMLElement, frames: Keyframe[], duration: number, parent = effects): void {
  parent.appendChild(el);
  const animation = el.animate(frames, { duration, easing: "ease-out" });
  animation.onfinish = () => el.remove();
}

const clearStyles = [
  { sparks: 2, reach: .55, duration: 310 },
  { sparks: 3, reach: .73, duration: 370 },
  { sparks: 4, reach: .95, duration: 440 },
  { sparks: 6, reach: 1.23, duration: 510 },
] as const;

export function showPanelClear(panels: { cellIndex: number; color: Color }[], chain: number): void {
  const tier = clearTier(chain);
  const style = clearStyles[tier];
  const still = reducedMotion.matches;
  effects.querySelector(".clear-effects")?.remove();
  if (still && tier === 0) return;

  const layer = document.createElement("div");
  layer.className = "clear-effects";
  layer.dataset["tier"] = String(tier + 1);
  const lifetime = tier === 0 ? style.duration : 760;
  animateEffect(layer, [{ opacity: 1 }, { opacity: 1 }], lifetime);

  if (tier > 0) {
    const badge = document.createElement("div");
    badge.className = "clear-chain";
    badge.textContent = `${chain} CHAIN`;
    animateEffect(badge, [
      still ? { opacity: 1 } : { opacity: .55, transform: "scale(.85)" },
      { opacity: 1, transform: "none", offset: .18 },
      { opacity: 1, transform: "none", offset: .70 },
      { opacity: 0 },
    ], lifetime, layer);
  }
  if (still) return;

  if (tier >= 2) {
    const edge = document.createElement("div");
    edge.className = "clear-edge";
    animateEffect(edge, [{ opacity: tier === 3 ? .9 : .55 }, { opacity: 0 }], style.duration, layer);
  }

  const { cell, gap, step } = boardMetrics();
  // 大きな消去でも最大60粒になるよう、盤面全体から均等に間引く。
  const sampleLimit = Math.min(16, Math.floor(60 / style.sparks));
  const interval = Math.ceil(panels.length / sampleLimit);
  for (let i = 0; i < panels.length; i += interval) {
    const { cellIndex, color } = panels[i]!;
    const x = gap + colOf(cellIndex) * step + cell / 2;
    const y = gap + rowOf(cellIndex) * step + cell / 2;

    if (tier > 0) {
      const ring = document.createElement("span");
      ring.className = `clear-ring color-${color}`;
      ring.style.left = `${x}px`;
      ring.style.top = `${y}px`;
      ring.style.width = `${cell * .74}px`;
      animateEffect(ring, [
        { transform: "scale(.58)", opacity: .85 },
        { transform: `scale(${1.05 + tier * .23})`, opacity: 0 },
      ], style.duration, layer);
    }

    for (let spark = 0; spark < style.sparks; spark++) {
      const angle = (spark / style.sparks) * 2 * Math.PI + (cellIndex % 4) * .32;
      const distance = cell * style.reach * (spark % 2 === 0 ? 1 : .73);
      const dx = Math.cos(angle) * distance;
      const dy = Math.sin(angle) * distance - cell * .16;
      const el = document.createElement("span");
      el.className = `clear-spark color-${color}`;
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      animateEffect(el, [
        { transform: "scale(1.15)", opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) rotate(110deg) scale(.18)`, opacity: 0 },
      ], style.duration, layer);
    }
  }
}

export function showTimeGain(ms: number): void {
  const seconds = Math.floor(ms / 100) / 10;
  if (seconds === 0) return;
  effects.querySelector(".time-gain")?.remove();
  const el = document.createElement("span");
  el.className = "time-gain";
  el.textContent = `+${seconds.toFixed(1)}s`;
  const middle = { opacity: 1, offset: .65 };
  const frames = reducedMotion.matches
    ? [{ opacity: 1 }, middle, { opacity: 0 }]
    : [{ transform: "translateY(8px)", opacity: 0 }, { transform: "translateY(12px)", ...middle },
      { transform: "translateY(4px)", opacity: 0 }];
  animateEffect(el, frames, 850);
}

export function resetEffects(): void {
  effects.replaceChildren();
}
