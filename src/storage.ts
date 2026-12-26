// localStorage への保存。使えない環境(プライベートモードなど)でも落ちないようにする。

import { SCORE_KEY } from "./constants.js";

const MAX_RANKS = 10;

export function readItem(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeItem(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 保存できなくても遊べる */
  }
}

export interface ScoreEntry {
  score: number;
  maxChain: number;
}

// 1件の生データを ScoreEntry に正規化する。
// 旧フォーマット(数値のみ = maxChain 無し)との後方互換のため、数値は maxChain=0 として扱う。
function toEntry(raw: unknown): ScoreEntry | null {
  if (typeof raw === "number") return { score: raw, maxChain: 0 };
  if (raw && typeof raw === "object") {
    const o = raw as Record<string, unknown>;
    if (typeof o["score"] === "number") {
      return { score: o["score"], maxChain: typeof o["maxChain"] === "number" ? o["maxChain"] : 0 };
    }
  }
  return null;
}

export function loadBest10(): ScoreEntry[] {
  try {
    const parsed = JSON.parse(readItem(SCORE_KEY) ?? "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(toEntry)
      .filter((e): e is ScoreEntry => e !== null && e.score > 0)
      .slice(0, MAX_RANKS);
  } catch {
    return [];
  }
}

// 記録を追加し、今回の順位(0始まり。圏外と0点は -1)と一緒に返す
export function saveBest10(entry: ScoreEntry): { ranking: ScoreEntry[]; rank: number } {
  const entries = loadBest10();
  if (entry.score <= 0) return { ranking: entries, rank: -1 };
  const ranking = [...entries, entry].sort((a, b) => b.score - a.score).slice(0, MAX_RANKS);
  writeItem(SCORE_KEY, JSON.stringify(ranking));
  return { ranking, rank: ranking.indexOf(entry) };
}
