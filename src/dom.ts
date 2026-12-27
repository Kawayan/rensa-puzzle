// HTML 上の各要素への参照をまとめたモジュール。
// このモジュールは他に依存しない。

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} が見つかりません`);
  return found as T;
}

// 背景・盤面
export const seaEl = el("sea");
export const fieldEl = el<HTMLDivElement>("field");
export const boardEl = el<HTMLCanvasElement>("board");
export const readyEl = el("ready");
export const announceEl = el("announce");

// タイトル
export const introEl = el("intro");
export const logoEl = el<HTMLCanvasElement>("logo");
export const titleBestEl = el("titleBest");
export const notesRankingEl = el("notesRanking");
export const notesRulesEl = el("notesRules");
export const titleRankingEl = el<HTMLOListElement>("titleRanking");
export const startBtn = el<HTMLButtonElement>("startBtn");
export const howtoBtn = el<HTMLButtonElement>("howtoBtn");
export const recordsBtn = el<HTMLButtonElement>("recordsBtn");
export const settingsBtn = el<HTMLButtonElement>("settingsBtn");

// プレイ中の表示
export const scoreLabelEl = el("scoreLabel");
export const scoreEl = el("score");
export const bestEl = el("best");
export const chainEl = el("chain");
export const chainCountEl = el("chainCount");
export const chainLifeEl = el("chainLife");
export const levelEl = el("level");
export const playtimeEl = el("playtime");
export const maxchainEl = el("maxchain");
export const pauseBtn = el<HTMLButtonElement>("pauseBtn");
export const timebarEl = el("timebar");
export const timebarFillEl = el("timebarFill");
export const timebarGainEl = el("timebarGain");
export const timebarTextEl = el("timebarText");
export const timebarPlusEl = el("timebarPlus");

// 一時停止
export const pauseDialog = el<HTMLDialogElement>("pauseDialog");
export const resumeBtn = el<HTMLButtonElement>("resumeBtn");
export const retryBtn = el<HTMLButtonElement>("retryBtn");
export const pauseSettingsBtn = el<HTMLButtonElement>("pauseSettingsBtn");
export const quitBtn = el<HTMLButtonElement>("quitBtn");

// 結果
// 今のプレイを捨てる前の確認
export const confirmDialog = el<HTMLDialogElement>("confirmDialog");
export const confirmTitleEl = el("confirmTitle");
export const confirmTextEl = el("confirmText");
export const confirmCancelBtn = el<HTMLButtonElement>("confirmCancelBtn");
export const confirmOkBtn = el<HTMLButtonElement>("confirmOkBtn");

export const resultDialog = el<HTMLDialogElement>("resultDialog");
export const resultTitleEl = el("resultTitle");
export const saveWarningEl = el("saveWarning");
export const finalScoreEl = el("finalScore");
export const finalChainEl = el("finalChain");
export const finalClearedEl = el("finalCleared");
export const finalLevelEl = el("finalLevel");
export const finalTimeEl = el("finalTime");
export const resultRankingEl = el<HTMLOListElement>("resultRanking");
export const againBtn = el<HTMLButtonElement>("againBtn");
export const practiceBtn = el<HTMLButtonElement>("practiceBtn");
export const titleBtn = el<HTMLButtonElement>("titleBtn");

// 記録・遊び方・設定
export const recordsDialog = el<HTMLDialogElement>("recordsDialog");
export const recordsTitleEl = el("recordsTitle");
export const recordsRankingEl = el<HTMLOListElement>("recordsRanking");
export const recordsEmptyEl = el("recordsEmpty");
export const howtoDialog = el<HTMLDialogElement>("howtoDialog");
export const settingsDialog = el<HTMLDialogElement>("settingsDialog");
export const settingsWarningEl = el("settingsWarning");
export const bgmSelectEl = el<HTMLSelectElement>("bgmSelect");
export const bgmVolumeEl = el<HTMLInputElement>("bgmVolume");
export const bgmVolumeValueEl = el("bgmVolumeValue");
export const seThemes = settingsDialog.querySelectorAll<HTMLInputElement>('input[name="seTheme"]');
export const seHintEl = el("seHint");
export const seVolumeEl = el<HTMLInputElement>("seVolume");
export const seVolumeValueEl = el("seVolumeValue");
export const patternsEl = el<HTMLInputElement>("patterns");
export const calmEl = el<HTMLInputElement>("calm");
export const vibrateEl = el<HTMLInputElement>("vibrate");
export const vibrateLabelEl = el("vibrateLabel");
export const versionEl = el("version");
