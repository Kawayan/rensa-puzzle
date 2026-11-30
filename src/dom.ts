// HTML 上の各要素への参照をまとめたモジュール。
// このモジュールは他に依存しない。

export const boardEl = document.getElementById("board") as HTMLDivElement;
export const scoreEl = document.getElementById("score") as HTMLDivElement;
export const chainEl = document.getElementById("chain") as HTMLDivElement;
export const maxchainEl = document.getElementById("maxchain") as HTMLDivElement;
export const levelEl = document.getElementById("level") as HTMLDivElement;
export const seedDisplayEl = document.getElementById("seed-display") as HTMLSpanElement;
export const resetBtn = document.getElementById("resetBtn") as HTMLButtonElement;
export const versionEl = document.getElementById("version") as HTMLElement;
export const previewEl = document.getElementById("preview") as HTMLDivElement;
export const timeBarFillEl = document.getElementById("timebar-fill") as HTMLDivElement;
export const timeBarTextEl = document.getElementById("timebar-text") as HTMLSpanElement;
export const timerEl = document.getElementById("timer") as HTMLDivElement;
export const timeBarEl = document.getElementById("timebar") as HTMLDivElement;
export const gameOverEl = document.getElementById("gameover") as HTMLDialogElement;
export const finalScoreEl = document.getElementById("finalScore") as HTMLSpanElement;
export const finalChainEl = document.getElementById("finalChain") as HTMLDivElement;
export const scoreListEl = document.getElementById("scoreList") as HTMLOListElement;
export const restartBtn = document.getElementById("restartBtn") as HTMLButtonElement;
export const resultMenuBtn = document.getElementById("result-menu") as HTMLButtonElement;
export const chainMilestoneEl = document.getElementById("chain-milestone") as HTMLDivElement;
export const startscreenEl = document.getElementById("startscreen") as HTMLDialogElement;
export const startBtn = document.getElementById("startBtn") as HTMLButtonElement;
export const startButtonLabelEl = document.getElementById("start-button-label") as HTMLSpanElement;
export const startDescriptionEl = document.getElementById("start-description") as HTMLParagraphElement;
export const pauseDescriptionEl = document.getElementById("pause-description") as HTMLParagraphElement;
export const menuRestartBtn = document.getElementById("menu-restart") as HTMLButtonElement;
export const restartConfirmationEl = document.getElementById("restart-confirmation") as HTMLDialogElement;
export const confirmRestartBtn = document.getElementById("confirm-restart") as HTMLButtonElement;
export const bgmSelectEl = document.getElementById("bgm-select") as HTMLSelectElement;
export const bgmVolumeEl = document.getElementById("bgm-volume") as HTMLInputElement;
export const bgmVolumeValueEl = document.getElementById("bgm-volume-value") as HTMLSpanElement;
export const seVolumeEl = document.getElementById("se-volume") as HTMLInputElement;
export const seVolumeValueEl = document.getElementById("se-volume-value") as HTMLSpanElement;
export const patternToggleEl = document.getElementById("pattern-toggle") as HTMLInputElement;
export const playtimeEl = document.getElementById("playtime") as HTMLDivElement;
