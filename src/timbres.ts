// 短いモノラルの素材を合成し、音程と定位は再生時に変える。時間の単位は秒。
// 48 kHz 固定で作り、端末のサンプルレートへの変換は Web Audio に任せる。
import type { SeTheme } from "./settings.js";

export const SAMPLE_RATE = 48000;
const LENGTH = { tap: 0.17, note: 0.68, burst: 0.42, impact: 0.23, tail: 1.04, pulse: 0.18 };
export type Sample = keyof typeof LENGTH;

export function synthesize(theme: SeTheme, sample: Sample): Float32Array {
  const out = new Float32Array(Math.ceil(SAMPLE_RATE * LENGTH[sample]));
  let seed = 0x4b9705a1; // 盤面の乱数と独立した、毎回同じ質感のノイズ

  // 共鳴の一成分。最初だけ音程を曲げ、指定時間で振幅が約 -60 dB まで減衰する。
  function partial(hz: number, level: number, length: number, at = 0, attack = 0.002,
                   startHz = hz, glide = 0.01): void {
    const offset = Math.round(at * SAMPLE_RATE);
    const end = Math.min(out.length - offset, Math.round(length * SAMPLE_RATE));
    const rise = attack * SAMPLE_RATE;
    const decay = Math.exp(-6.91 / (length * SAMPLE_RATE));
    const bend = Math.exp(-1 / (glide * SAMPLE_RATE));
    const step = 2 * Math.PI * hz / SAMPLE_RATE;
    let delta = 2 * Math.PI * (startHz - hz) / SAMPLE_RATE;
    let phase = 0;
    for (let i = 0; i < end; i++) {
      out[offset + i]! += level * Math.min(1, i / rise) * Math.sin(phase);
      phase += step + delta;
      delta *= bend;
      if (i >= rise) level *= decay;
    }
  }

  // 打点や水しぶきに使う帯域ノイズ。2つのローパスの差で低域と高域を除く。
  function noise(low: number, high: number, level: number, length: number, at = 0, attack = 0.001): void {
    const offset = Math.round(at * SAMPLE_RATE);
    const end = Math.min(out.length - offset, Math.round(length * SAMPLE_RATE));
    const rise = attack * SAMPLE_RATE;
    const decay = Math.exp(-6.91 / (length * SAMPLE_RATE));
    const lo = 1 - Math.exp(-2 * Math.PI * low / SAMPLE_RATE);
    const hi = 1 - Math.exp(-2 * Math.PI * high / SAMPLE_RATE);
    let slow = 0;
    let fast = 0;
    for (let i = 0; i < end; i++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      const n = seed / 0x80000000;
      slow += lo * (n - slow);
      fast += hi * (n - fast);
      out[offset + i]! += (fast - slow) * level * Math.min(1, i / rise);
      if (i >= rise) level *= decay;
    }
  }

  // 矩形波の角を丸める。高い音に移調しても折り返しが出にくいよう倍音を制限。
  function chip(hz: number, level: number, length: number, at: number, duty: number): void {
    for (let h = 1; h <= 9 && hz * h < 5800; h++) {
      const gain = Math.sin(Math.PI * duty * h) / h ** 1.35;
      partial(hz * h, level * gain, length, at, 0.0015);
    }
  }

  function droplet(hz: number, level: number, length: number, at: number): void {
    partial(hz, level, length, at, 0.0025, hz * 0.52, 0.009);
    partial(hz * 2.02, level * 0.18, length * 0.52, at, 0.001, hz, 0.008);
  }

  if (sample === "pulse") {
    // 警告の鼓動は共通。小さなスピーカーにも残るように低音の上に倍音を置く。
    partial(63, 1, 0.17, 0, 0.006, 126, 0.021);
    partial(126, 0.42, 0.14, 0.003, 0.006, 252, 0.021);
    partial(195, 0.19, 0.12, 0.009, 0.004, 340, 0.017);
    noise(70, 600, 0.6, 0.1, 0.002);
  } else if (sample === "impact") {
    // 低い胴鳴りと、素材ごとに異なる接触音。
    partial(98, 0.86, 0.21, 0, 0.003, 246, 0.012);
    partial(196, 0.45, 0.13, 0, 0.002, 430, 0.009);
    if (theme === "wood") {
      partial(385, 0.52, 0.08);
      noise(300, 1900, 1.2, 0.06);
    } else if (theme === "aqua") {
      droplet(530, 0.46, 0.11, 0.008);
      noise(680, 3200, 0.6, 0.13);
    } else if (theme === "crystal") {
      partial(988, 0.26, 0.16);
      partial(2520, 0.12, 0.07, 0.002);
    } else {
      chip(262, 0.66, 0.056, 0, 0.5);
      chip(131, 0.48, 0.12, 0.019, 0.5);
    }
  } else if (sample === "tail") {
    // 連鎖の余韻。打点より遅く立ち上げ、わずかにずらした共鳴でうねりを作る。
    partial(522, 0.69, 0.96, 0, 0.075);
    partial(525, 0.51, 0.88, 0.007, 0.088);
    switch (theme) {
      case "aqua":
        partial(1046.5, 0.37, 0.71, 0.021, 0.094, 1002, 0.041);
        noise(600, 5300, 0.67, 0.76, 0, 0.09);
        droplet(1568, 0.25, 0.33, 0.164);
        droplet(2093, 0.15, 0.24, 0.219);
        break;
      case "crystal":
        partial(1046.5, 0.47, 0.88, 0.012, 0.076);
        partial(1569, 0.31, 0.75, 0.029, 0.063);
        partial(2101, 0.19, 0.72, 0.05, 0.09);
        break;
      case "wood":
        partial(261.6, 0.88, 0.74, 0, 0.048);
        partial(784, 0.33, 0.49, 0.019, 0.052);
        noise(350, 2400, 1.1, 0.48, 0.024, 0.041);
        break;
      case "retro":
        chip(1046.5, 0.61, 0.39, 0.095, 0.5);
        chip(784, 0.41, 0.35, 0.19, 0.25);
        chip(1046.5, 0.24, 0.32, 0.285, 0.5);
        break;
    }
  } else if (sample === "burst") {
    // 消去音の粒。主旋律を隠さず、素材がほどけていく細かい音を作る。
    switch (theme) {
      case "aqua":
        noise(480, 6800, 0.68, 0.33, 0, 0.021);
        noise(2800, 8900, 0.22, 0.25, 0.034, 0.032);
        [830, 1450, 990, 1830, 1290, 2140, 1560].forEach((hz, i) =>
          droplet(hz, 0.68 * 0.82 ** i, 0.078, i * (0.011 + i * 0.0035)));
        break;
      case "crystal":
        noise(1800, 7400, 0.27, 0.3, 0, 0.036);
        [1050, 2093, 1570, 2637, 2102, 3136].forEach((hz, i) =>
          partial(hz, 0.58 * 0.79 ** i, 0.29, 0.013 * i + i * i * 0.003, 0.002));
        break;
      case "wood":
        noise(460, 3800, 0.82, 0.24, 0.006, 0.017);
        [623, 910, 733, 1050, 1390].forEach((hz, i) => {
          const at = 0.012 * i + i * i * 0.004;
          partial(hz, 0.73 * 0.87 ** i, 0.087, at, 0.0008, hz * 1.14, 0.002);
          noise(800, 5100, 0.7 * 0.85 ** i, 0.053, at);
        });
        break;
      case "retro":
        [1047, 784, 523, 392, 262].forEach((hz, i) => {
          chip(hz, 0.72 * 0.82 ** i, 0.094, i * 0.023, 0.25);
          noise(1200, 4600, 0.45, 0.045, i * 0.023);
        });
        break;
    }
  } else {
    const tap = sample === "tap";
    const f = 523.25;
    switch (theme) {
      case "aqua":
        if (tap) {
          droplet(692, 1, 0.12, 0);
          droplet(1240, 0.24, 0.069, 0.019);
          noise(1400, 5400, 0.26, 0.042);
        } else {
          partial(f, 0.95, 0.44, 0, 0.004, 367, 0.005);
          partial(f * 2, 0.28, 0.29, 0.008, 0.005, 836, 0.006);
          droplet(f * 3, 0.14, 0.128, 0.021);
          noise(1000, 5200, 0.22, 0.145, 0.003, 0.01);
        }
        break;
      case "crystal":
        // ほぼ同じ周波数の2本に、ガラス特有の整数比から外れた響きを重ねる。
        partial(f, 0.76, tap ? 0.135 : 0.65);
        partial(f * 1.006, 0.41, tap ? 0.12 : 0.59, 0, 0.004);
        partial(f * 2.756, 0.37, tap ? 0.082 : 0.36, 0, 0.001);
        partial(f * 4.09, 0.18, tap ? 0.052 : 0.205, 0.002);
        partial(f * 6.8, 0.09, tap ? 0.035 : 0.125, 0.001, 0.0007);
        noise(1700, 6900, 0.28, 0.04);
        break;
      case "wood":
        partial(f, 1, tap ? 0.102 : 0.355, 0, 0.0015, 561, 0.002);
        partial(f * 3.97, 0.28, tap ? 0.038 : 0.094, 0, 0.0007);
        partial(f * 8.9, 0.1, 0.031);
        partial(f / 2, 0.38, tap ? 0.08 : 0.205, 0.001);
        noise(480, 3650, 0.8, 0.057, 0, 0.0007);
        noise(290, 1800, 0.46, 0.058, 0.013);
        break;
      case "retro":
        chip(f / 2, 0.75, tap ? 0.065 : 0.16, 0, 0.5);
        chip(f, 1, tap ? 0.091 : 0.28, tap ? 0.009 : 0.019, 0.25);
        if (!tap) chip(f * 2, 0.36, 0.25, 0.058, 0.5);
        noise(1200, 4900, 0.42, 0.027);
        break;
    }
  }

  // 短い反射を素材に焼き込む。再生時に残響用のノードや別ファイルは不要。
  if (sample === "note" || sample === "burst") {
    const delays = theme === "retro" ? [0.083, 0.166] : [0.019, 0.037, 0.061, 0.089];
    delays.forEach((delay, i) => {
      const shift = Math.round(delay * SAMPLE_RATE);
      const gain = (theme === "retro" ? 0.19 : 0.113) * 0.68 ** i;
      for (let j = out.length - 1; j >= shift; j--) out[j]! += gain * out[j - shift]!;
    });
  }
  // 各素材のピークをそろえ、末尾の境界でクリックが出ないようにする。
  let peak = 0.001;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]!));
  for (let i = 0; i < out.length; i++) out[i]! *= Math.min(1, (out.length - 1 - i) / 240) / peak;
  return out;
}
