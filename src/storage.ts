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

export function writeItem(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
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

function parseScores(raw: string | null): ScoreEntry[] {
  try {
    const parsed = JSON.parse(raw ?? "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(toEntry)
      .filter((e): e is ScoreEntry => e !== null && Number.isFinite(e.score) && e.score > 0);
  } catch {
    return [];
  }
}

// このページで最後に読めた記録と、まだ端末に書けていない記録を分けて持つ。
let stored: ScoreEntry[] = [];
let pending: ScoreEntry[] = [];

export function hasUnsavedScores(): boolean {
  return pending.length > 0;
}

function snapshot(): { ranking: ScoreEntry[]; readable: boolean } {
  let readable = true;
  try {
    stored = parseScores(localStorage.getItem(SCORE_KEY));
  } catch {
    // 読めなかった場合は保存先に既存の記録が残っている可能性があり、上書きできない。
    readable = false;
  }
  const ranking = [...stored, ...pending].sort((a, b) => b.score - a.score).slice(0, MAX_RANKS);
  pending = pending.filter((e) => ranking.includes(e));
  return { ranking, readable };
}

export function loadBest10(): ScoreEntry[] {
  return snapshot().ranking;
}

// 記録を追加し、今回の順位(0始まり。圏外と0点は -1)と一緒に返す
export function saveBest10(entry: ScoreEntry): { ranking: ScoreEntry[]; rank: number; saved: boolean } {
  const current = { ...entry };
  if (Number.isFinite(current.score) && current.score > 0) pending.push(current);
  const { ranking, readable } = snapshot();
  // 書き込みが復旧したら、前回までの未保存分も一緒に残す。
  if (readable && hasUnsavedScores() && writeItem(SCORE_KEY, JSON.stringify(ranking))) {
    stored = ranking;
    pending = [];
  }
  return { ranking, rank: ranking.indexOf(current), saved: !hasUnsavedScores() };
}
