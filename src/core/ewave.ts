import { fft2d } from "./fft.ts";
import type { WeightGrids } from "./kernels.ts";

export interface WaveState {
  gridWidth: number;
  gridHeight: number;
  /** 水面の高さ [m] */
  h: Float64Array;
  /** 水面での速度ポテンシャル [m²/s] */
  phi: Float64Array;
}

/** dt だけ進めた新しい状態を返す（docs/ewave.md 4 節の更新式）。格子は周期境界になる */
export function stepWave(state: WaveState, weights: WeightGrids): WaveState {
  const { gridWidth, gridHeight } = state;
  const { fftWidth, fftHeight, c, s, t } = weights;
  if (fftWidth !== gridWidth || fftHeight !== gridHeight) {
    throw new Error(
      `stepWave: weights are for a ${fftWidth} x ${fftHeight} grid, got ${gridWidth} x ${gridHeight}`,
    );
  }

  // h と φ は実数なので、h + iφ として 1 回の FFT にまとめる
  const re = state.h.slice();
  const im = state.phi.slice();
  fft2d(re, im, fftWidth, fftHeight);

  const nextRe = new Float64Array(re.length);
  const nextIm = new Float64Array(im.length);
  for (let kyIndex = 0; kyIndex < fftHeight; kyIndex++) {
    const oppositeRow = ((fftHeight - kyIndex) % fftHeight) * fftWidth;
    for (let kxIndex = 0; kxIndex < fftWidth; kxIndex++) {
      const i = kyIndex * fftWidth + kxIndex;
      const opposite = oppositeRow + ((fftWidth - kxIndex) % fftWidth);

      // 実数の変換は波数 -k で複素共役になることを使い、h̃ と φ̃ に分ける
      const hRe = (re[i] + re[opposite]) / 2;
      const hIm = (im[i] - im[opposite]) / 2;
      const phiRe = (im[i] + im[opposite]) / 2;
      const phiIm = (re[opposite] - re[i]) / 2;

      const nextHRe = c[i] * hRe + s[i] * phiRe;
      const nextHIm = c[i] * hIm + s[i] * phiIm;
      const nextPhiRe = c[i] * phiRe - t[i] * hRe;
      const nextPhiIm = c[i] * phiIm - t[i] * hIm;

      nextRe[i] = nextHRe - nextPhiIm;
      nextIm[i] = nextHIm + nextPhiRe;
    }
  }

  fft2d(nextRe, nextIm, fftWidth, fftHeight, true);
  return { gridWidth, gridHeight, h: nextRe, phi: nextIm };
}

/** 減衰層の外周での減衰率 [1/s] */
const MAX_DAMPING_RATE = 10;

/** 外周の減衰層で、1 ステップごとに h と φ に掛ける値。層の内側では 1 */
export function buildEdgeDamping(
  dt: number,
  gridWidth: number,
  gridHeight: number,
  layerCells: number,
): Float64Array {
  // 層の内側の縁で 0、外周で 1
  const depthInLayer = (index: number, length: number) => {
    const distanceToEdge = Math.min(index, length - 1 - index) + 0.5;
    return Math.max(0, 1 - distanceToEdge / layerCells);
  };

  const damping = new Float64Array(gridWidth * gridHeight);
  for (let y = 0; y < gridHeight; y++) {
    const depthY = depthInLayer(y, gridHeight);
    for (let x = 0; x < gridWidth; x++) {
      const depth = Math.min(1, Math.hypot(depthInLayer(x, gridWidth), depthY));
      damping[y * gridWidth + x] = Math.exp(-MAX_DAMPING_RATE * depth ** 2 * dt);
    }
  }
  return damping;
}

/** 外周に近づく波を弱め、反対側から戻ってこないようにする */
export function dampEdges(state: WaveState, edgeDamping: Float64Array): void {
  for (let i = 0; i < edgeDamping.length; i++) {
    state.h[i] *= edgeDamping[i];
    state.phi[i] *= edgeDamping[i];
  }
}
