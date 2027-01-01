import type { WaveState } from "./ewave.ts";
import { spectralWeights, type WaterPhysics } from "./kernels.ts";

/** 更新式を近似する多項式の次数。dt = 1/60 s、dx = 4.7 mm で確認した値 */
const POLYNOMIAL_DEGREE = 16;
/** 縁からこのセル数までは、障害物を考慮した更新だけを使う */
const BLEND_START_CELLS = 3;
/** 縁からこのセル数より遠くでは、stepWave の結果だけを使う */
const BLEND_END_CELLS = 14;
/** 縁の近くで波を弱める範囲 */
const DAMPED_CELLS = 6;

/** 障害物の内側のセルと、その値を決める外側のセル */
interface MirrorCell {
  cell: number;
  sources: number[];
  sourceWeights: number[];
}

/** 各重みの、チェビシェフ多項式の係数 */
interface WeightSeries {
  c: Float64Array;
  s: Float64Array;
  t: Float64Array;
}

export interface Obstacle {
  gridWidth: number;
  gridHeight: number;
  mirrorCells: MirrorCell[];
  series: WeightSeries;
  /** 障害物とその周りを囲む計算範囲。まわりに 1 セルの余白を含む */
  box: { left: number; top: number; width: number; height: number };
  /** box の各セルが水なら 1、障害物か余白なら 0 */
  isWater: Float64Array;
  /** box の各セルで、上下左右にある水のセルの数 */
  waterNeighbors: Float64Array;
  /** box の各セルで、障害物を考慮した更新を使う割合 */
  blend: Float64Array;
  /** box の各セルで、1 ステップごとに h と φ に掛ける値 */
  damping: Float64Array;
}

/**
 * 動かない障害物を準備する。
 *
 * distance は各セルから障害物の縁までの距離をセル数で表したもので、障害物の内側では負。
 * edgeDampingRate は障害物の縁での減衰率 [1/s]。
 */
export function createObstacle(
  distance: ArrayLike<number>,
  physics: WaterPhysics,
  dt: number,
  dx: number,
  gridWidth: number,
  gridHeight: number,
  edgeDampingRate = 4,
): Obstacle {
  if (distance.length !== gridWidth * gridHeight) {
    throw new Error(
      `createObstacle: distance must have ${gridWidth * gridHeight} elements, got ${distance.length}`,
    );
  }

  const box = boxAround(distance, gridWidth, gridHeight);
  const isWater = new Float64Array(box.width * box.height);
  const blend = new Float64Array(isWater.length);
  const damping = new Float64Array(isWater.length);
  for (let y = 1; y < box.height - 1; y++) {
    for (let x = 1; x < box.width - 1; x++) {
      const i = y * box.width + x;
      const d = distance[(box.top + y) * gridWidth + box.left + x];
      const closeness = Math.max(0, 1 - Math.max(0, d) / DAMPED_CELLS);
      isWater[i] = d < 0 ? 0 : 1;
      blend[i] = smoothFall(d, BLEND_START_CELLS, BLEND_END_CELLS);
      damping[i] = Math.exp(-edgeDampingRate * closeness * dt);
    }
  }

  const waterNeighbors = new Float64Array(isWater.length);
  for (let y = 1; y < box.height - 1; y++) {
    for (let x = 1; x < box.width - 1; x++) {
      const i = y * box.width + x;
      waterNeighbors[i] =
        isWater[i - 1] +
        isWater[i + 1] +
        isWater[i - box.width] +
        isWater[i + box.width];
    }
  }

  return {
    gridWidth,
    gridHeight,
    mirrorCells: findMirrorCells(distance, gridWidth, gridHeight),
    series: weightSeries(physics, dt, dx),
    box,
    isWater,
    waterNeighbors,
    blend,
    damping,
  };
}

/** 障害物の内側を、縁で折り返した位置の水面の値で埋める。stepWave の前に呼ぶ */
export function fillObstacle(state: WaveState, obstacle: Obstacle): void {
  for (const { cell, sources, sourceWeights } of obstacle.mirrorCells) {
    let h = 0;
    let phi = 0;
    for (let n = 0; n < sources.length; n++) {
      h += sourceWeights[n] * state.h[sources[n]];
      phi += sourceWeights[n] * state.phi[sources[n]];
    }
    state.h[cell] = h;
    state.phi[cell] = phi;
  }
}

/**
 * stepWave の結果 after のうち、障害物の近くを、障害物を通り抜けない更新に置き換える。
 * before は stepWave に渡した状態。
 */
export function applyObstacle(
  before: WaveState,
  after: WaveState,
  obstacle: Obstacle,
): void {
  const { gridWidth, gridHeight, box, series, isWater, blend, damping } =
    obstacle;
  if (after.gridWidth !== gridWidth || after.gridHeight !== gridHeight) {
    throw new Error(
      `applyObstacle: obstacle is for a ${gridWidth} x ${gridHeight} grid, got ${after.gridWidth} x ${after.gridHeight}`,
    );
  }

  const nextH = new Float64Array(isWater.length);
  const nextPhi = new Float64Array(isWater.length);
  const minusT = series.t.map((value) => -value);
  addPolynomials(before.h, obstacle, series.c, nextH, minusT, nextPhi);
  addPolynomials(before.phi, obstacle, series.c, nextPhi, series.s, nextH);

  for (let y = 1; y < box.height - 1; y++) {
    for (let x = 1; x < box.width - 1; x++) {
      const i = y * box.width + x;
      if (isWater[i] === 0) continue;
      const cell = (box.top + y) * gridWidth + box.left + x;
      const h = after.h[cell] + blend[i] * (nextH[i] - after.h[cell]);
      const phi = after.phi[cell] + blend[i] * (nextPhi[i] - after.phi[cell]);
      after.h[cell] = h * damping[i];
      after.phi[cell] = phi * damping[i];
    }
  }
  fillObstacle(after, obstacle);
}

/**
 * X の多項式 Σ a_j T_j(X) を values に掛け、係数 a, b の結果を resultA, resultB に足す。
 *
 * X = L / 4 - 1 で、L は隣のセルとの差の和（-dx²∇² の差分）。障害物のセルとの差を
 * 含めないので、波は障害物を通り抜けない。T_j は T_{j+1} = 2X T_j - T_{j-1} で求める。
 */
function addPolynomials(
  values: Float64Array,
  obstacle: Obstacle,
  a: Float64Array,
  resultA: Float64Array,
  b: Float64Array,
  resultB: Float64Array,
): void {
  const { box, isWater, waterNeighbors, gridWidth } = obstacle;
  const { width, height } = box;
  let previous = new Float64Array(isWater.length);
  let current = new Float64Array(isWater.length);
  let next = new Float64Array(isWater.length);

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      current[i] =
        isWater[i] * values[(box.top + y) * gridWidth + box.left + x];
      resultA[i] += a[0] * current[i];
      resultB[i] += b[0] * current[i];
    }
  }

  for (let j = 1; j < a.length; j++) {
    const scale = j === 1 ? 1 : 2;
    for (let y = 1; y < height - 1; y++) {
      for (let i = y * width + 1; i < (y + 1) * width - 1; i++) {
        // 障害物のセルの値は常に 0 なので、和に含めても影響しない
        const neighborSum =
          current[i - 1] +
          current[i + 1] +
          current[i - width] +
          current[i + width];
        const x =
          (waterNeighbors[i] / 4 - 1) * current[i] -
          (isWater[i] / 4) * neighborSum;
        next[i] = scale * x - previous[i];
        resultA[i] += a[j] * next[i];
        resultB[i] += b[j] * next[i];
      }
    }
    [previous, current, next] = [current, next, previous];
  }
}

/** C̃, S̃, T̃ を、X = cos θ の多項式 Σ a_j cos(jθ) で近似したときの係数 */
function weightSeries(
  physics: WaterPhysics,
  dt: number,
  dx: number,
): WeightSeries {
  const samples = 4096;
  const c = new Float64Array(POLYNOMIAL_DEGREE + 1);
  const s = new Float64Array(POLYNOMIAL_DEGREE + 1);
  const t = new Float64Array(POLYNOMIAL_DEGREE + 1);
  for (let sample = 0; sample < samples; sample++) {
    const theta = (Math.PI * (sample + 0.5)) / samples;
    const weights = spectralWeights(
      wavenumberOfLaplacian(4 * (Math.cos(theta) + 1), dx),
      physics,
      dt,
    );
    for (let j = 0; j <= POLYNOMIAL_DEGREE; j++) {
      const factor = ((j === 0 ? 1 : 2) / samples) * Math.cos(j * theta);
      c[j] += factor * weights.c;
      s[j] += factor * weights.s;
      t[j] += factor * weights.t;
    }
  }
  return { c, s, t };
}

/** L の固有値に対応する波数。差分の誤差を補正し、波の速さを stepWave に近づける */
function wavenumberOfLaplacian(eigenvalue: number, dx: number): number {
  return Math.sqrt(eigenvalue * (1 + eigenvalue / 16)) / dx;
}

/** value が start 以下で 1、end 以上で 0 になる滑らかな関数 */
function smoothFall(value: number, start: number, end: number): number {
  const ratio = Math.min(1, Math.max(0, (end - value) / (end - start)));
  return ratio * ratio * (3 - 2 * ratio);
}

/** 混ぜる範囲に多項式が届く範囲を足した、障害物のまわりの長方形 */
function boxAround(
  distance: ArrayLike<number>,
  gridWidth: number,
  gridHeight: number,
): Obstacle["box"] {
  let left = gridWidth;
  let top = gridHeight;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < gridHeight; y++) {
    for (let x = 0; x < gridWidth; x++) {
      if (distance[y * gridWidth + x] >= 0) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < 0) return { left: 0, top: 0, width: 0, height: 0 };

  const reach = BLEND_END_CELLS + POLYNOMIAL_DEGREE;
  left = Math.max(0, left - reach) - 1;
  top = Math.max(0, top - reach) - 1;
  right = Math.min(gridWidth - 1, right + reach) + 1;
  bottom = Math.min(gridHeight - 1, bottom + reach) + 1;
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

/** 障害物の内側の各セルについて、縁で折り返した位置を囲む水のセルを求める */
function findMirrorCells(
  distance: ArrayLike<number>,
  gridWidth: number,
  gridHeight: number,
): MirrorCell[] {
  const clampX = (x: number) => Math.min(gridWidth - 1, Math.max(0, x));
  const clampY = (y: number) => Math.min(gridHeight - 1, Math.max(0, y));
  const distanceAt = (x: number, y: number) =>
    distance[clampY(y) * gridWidth + clampX(x)];

  const mirrorCells: MirrorCell[] = [];
  for (let y = 0; y < gridHeight; y++) {
    for (let x = 0; x < gridWidth; x++) {
      const d = distanceAt(x, y);
      if (d >= 0) continue;

      const gradientX = distanceAt(x + 1, y) - distanceAt(x - 1, y);
      const gradientY = distanceAt(x, y + 1) - distanceAt(x, y - 1);
      const length = Math.hypot(gradientX, gradientY) || 1;
      const mirrorX = clampX(x - (2 * d * gradientX) / length);
      const mirrorY = clampY(y - (2 * d * gradientY) / length);

      const sources: number[] = [];
      const sourceWeights: number[] = [];
      for (const sourceY of [Math.floor(mirrorY), Math.floor(mirrorY) + 1]) {
        for (const sourceX of [Math.floor(mirrorX), Math.floor(mirrorX) + 1]) {
          const weight =
            (1 - Math.abs(mirrorX - sourceX)) *
            (1 - Math.abs(mirrorY - sourceY));
          if (weight === 0 || distanceAt(sourceX, sourceY) < 0) continue;
          sources.push(sourceY * gridWidth + sourceX);
          sourceWeights.push(weight);
        }
      }
      // 周りに水のセルがなければ sources は空で、値は 0 になる
      const total = sourceWeights.reduce((sum, weight) => sum + weight, 0);
      mirrorCells.push({
        cell: y * gridWidth + x,
        sources,
        sourceWeights: sourceWeights.map((weight) => weight / total),
      });
    }
  }
  return mirrorCells;
}
