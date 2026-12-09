import { fft2d, isPowerOfTwo } from "./fft.ts";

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

export interface Kernels {
  size: number;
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

/** 波数空間における kIndex での波数 */
export function wavenumberAt(
  kIndex: number,
  fftLength: number,
  dx: number,
): number {
  const signedIndex = kIndex < fftLength / 2 ? kIndex : kIndex - fftLength;
  return (2 * Math.PI * signedIndex) / (fftLength * dx);
}

export function nextPowerOfTwo(n: number): number {
  let size = 1;
  while (size < n) size *= 2;
  return size;
}

/** 格子全体での実空間の C, S, T */
export function realSpaceWeights(
  physics: WaterPhysics,
  dt: number,
  dx: number,
  fftWidth: number,
  fftHeight: number,
): WeightGrids {
  if (!isPowerOfTwo(fftWidth) || !isPowerOfTwo(fftHeight)) {
    throw new Error(
      `realSpaceWeights: fftWidth and fftHeight must be powers of two, got ${fftWidth} x ${fftHeight}`,
    );
  }

  const kx = Float64Array.from({ length: fftWidth }, (_, kxIndex) =>
    wavenumberAt(kxIndex, fftWidth, dx),
  );
  const ky = Float64Array.from({ length: fftHeight }, (_, kyIndex) =>
    wavenumberAt(kyIndex, fftHeight, dx),
  );

  const c = new Float64Array(fftWidth * fftHeight);
  const s = new Float64Array(fftWidth * fftHeight);
  const t = new Float64Array(fftWidth * fftHeight);
  for (let kyIndex = 0; kyIndex < fftHeight; kyIndex++) {
    for (let kxIndex = 0; kxIndex < fftWidth; kxIndex++) {
      const k = Math.hypot(kx[kxIndex], ky[kyIndex]);
      const weights = spectralWeights(k, physics, dt);
      const i = kyIndex * fftWidth + kxIndex;
      c[i] = weights.c;
      s[i] = weights.s;
      t[i] = weights.t;
    }
  }

  for (const grid of [c, s, t]) {
    fft2d(
      grid,
      new Float64Array(fftWidth * fftHeight),
      fftWidth,
      fftHeight,
      true,
    );
  }
  return { fftWidth, fftHeight, c, s, t };
}

/** 原点を中心とする size × size にクロップ */
export function cropAroundOrigin(
  grid: Float64Array,
  fftWidth: number,
  fftHeight: number,
  size: number,
): Float64Array {
  if (
    !Number.isInteger(size) ||
    size < 1 ||
    size % 2 === 0 ||
    size > fftWidth ||
    size > fftHeight
  ) {
    throw new Error(
      `cropAroundOrigin: size must be odd and fit in ${fftWidth} x ${fftHeight}, got ${size}`,
    );
  }
  const half = (size - 1) / 2;
  const cropped = new Float64Array(size * size);
  for (let offsetY = -half; offsetY <= half; offsetY++) {
    for (let offsetX = -half; offsetX <= half; offsetX++) {
      const x = (offsetX + fftWidth) % fftWidth;
      const y = (offsetY + fftHeight) % fftHeight;
      cropped[(offsetY + half) * size + (offsetX + half)] =
        grid[y * fftWidth + x];
    }
  }
  return cropped;
}

export function buildKernels(
  physics: WaterPhysics,
  dt: number,
  dx: number,
  gridWidth: number,
  gridHeight: number,
  kernelSize: number,
): Kernels {
  const fftWidth = nextPowerOfTwo(gridWidth);
  const fftHeight = nextPowerOfTwo(gridHeight);
  const grids = realSpaceWeights(physics, dt, dx, fftWidth, fftHeight);
  return {
    size: kernelSize,
    c: cropAroundOrigin(grids.c, fftWidth, fftHeight, kernelSize),
    s: cropAroundOrigin(grids.s, fftWidth, fftHeight, kernelSize),
    t: cropAroundOrigin(grids.t, fftWidth, fftHeight, kernelSize),
  };
}
