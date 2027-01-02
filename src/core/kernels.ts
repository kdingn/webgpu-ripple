import { isPowerOfTwo } from "./fft.ts";

/** 波長が 2 セルの波の減衰率 [1/s]。長い波ほど弱まりにくい */
const SHORT_WAVE_DAMPING_RATE = 500;

export interface WaterPhysics {
  /** g [m/s²] */
  gravity: number;
  /** σ/ρ [m³/s²] */
  surfaceTension: number;
  /** ν [m²/s] */
  viscosity: number;
  /** H [m] */
  depth: number;
}

export interface SpectralWeights {
  c: number;
  s: number;
  t: number;
}

export interface WeightGrids {
  fftWidth: number;
  fftHeight: number;
  c: Float64Array;
  s: Float64Array;
  t: Float64Array;
}

/** 波数 k での C̃, S̃, T̃ の計算 */
export function spectralWeights(
  k: number,
  physics: WaterPhysics,
  dt: number,
): SpectralWeights {
  if (k === 0) {
    return { c: 1, s: 0, t: physics.gravity * dt };
  }
  const kappa = k * Math.tanh(k * physics.depth);
  const gamma = physics.gravity + physics.surfaceTension * k * k;
  const omega = Math.sqrt(kappa * gamma);
  const damping = Math.exp(-2 * physics.viscosity * k * k * dt);
  const sinOmegaDt = Math.sin(omega * dt);
  return {
    c: damping * Math.cos(omega * dt),
    s: (damping * kappa * sinOmegaDt) / omega,
    t: (damping * gamma * sinOmegaDt) / omega,
  };
}

/**
 * 大きさ dx のセルで使う C̃, S̃, T̃。
 *
 * 波長が数セルの波は格子では正しく表せず、障害物の縁から生まれて細かい縞として残るので、弱める。
 */
export function gridSpectralWeights(
  k: number,
  physics: WaterPhysics,
  dt: number,
  dx: number,
): SpectralWeights {
  const { c, s, t } = spectralWeights(k, physics, dt);
  const damping = shortWaveDamping(k, dt, dx);
  return { c: damping * c, s: damping * s, t: damping * t };
}

/** 波数 k の短い波が、計算上の処理で dt の間に弱まる割合 */
export function shortWaveDamping(k: number, dt: number, dx: number): number {
  return Math.exp(-SHORT_WAVE_DAMPING_RATE * ((k * dx) / Math.PI) ** 6 * dt);
}

/** 波数空間における kIndex での波数 */
export function wavenumberAt(
  kIndex: number,
  fftLength: number,
  dx: number,
): number {
  const signedIndex = kIndex < fftLength / 2 ? kIndex : kIndex - fftLength;
  return (2 * Math.PI * signedIndex) / (fftLength * dx);
}

/** 波数空間の格子全体での C̃, S̃, T̃ */
export function spectralWeightGrids(
  physics: WaterPhysics,
  dt: number,
  dx: number,
  fftWidth: number,
  fftHeight: number,
): WeightGrids {
  if (!isPowerOfTwo(fftWidth) || !isPowerOfTwo(fftHeight)) {
    throw new Error(
      `spectralWeightGrids: fftWidth and fftHeight must be powers of two, got ${fftWidth} x ${fftHeight}`,
    );
  }

  const c = new Float64Array(fftWidth * fftHeight);
  const s = new Float64Array(fftWidth * fftHeight);
  const t = new Float64Array(fftWidth * fftHeight);
  for (let kyIndex = 0; kyIndex < fftHeight; kyIndex++) {
    const ky = wavenumberAt(kyIndex, fftHeight, dx);
    for (let kxIndex = 0; kxIndex < fftWidth; kxIndex++) {
      const kx = wavenumberAt(kxIndex, fftWidth, dx);
      const k = Math.hypot(kx, ky);
      const weights = gridSpectralWeights(k, physics, dt, dx);
      const i = kyIndex * fftWidth + kxIndex;
      c[i] = weights.c;
      s[i] = weights.s;
      t[i] = weights.t;
    }
  }

  return { fftWidth, fftHeight, c, s, t };
}
