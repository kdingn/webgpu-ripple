import { stepWave, type WaveState } from "./ewave.ts";
import {
  gridSpectralWeights,
  type WaterPhysics,
  type WeightGrids,
} from "./kernels.ts";

/** 以下のセル数と次数は、この大きさのセルでの値 [m] */
const REFERENCE_CELL_SIZE = 1.2 / 256;
/** 更新式を近似する多項式の次数。dt = 1/60 s で確認した値 */
const POLYNOMIAL_DEGREE = 16;
/** セルが小さいほど波が 1 ステップで多くのセルを進むので、次数をこの指数で増やす */
const DEGREE_EXPONENT = 1.3;
/** 縁からこのセル数までの水面は、障害物を考慮した更新だけで進める */
const BLEND_START_CELLS = 3;
/** 縁からこのセル数より遠くの水面は、stepWave だけで進める */
const BLEND_END_CELLS = 14;
/** 縁の近くで波を弱める範囲 */
const DAMPED_CELLS = 6;
/** 水の割合がこれ以下のセルは、障害物として扱う */
const MIN_WATER_FRACTION = 0.2;

/** Obstacle.passages の各ビット */
export const PASSAGE = { water: 1, right: 2, below: 4 };
/** まわりに障害物がないセルの passages */
export const OPEN_WATER = PASSAGE.water | PASSAGE.right | PASSAGE.below;

/** 各重みの、チェビシェフ多項式の係数 */
interface WeightSeries {
  c: Float64Array;
  s: Float64Array;
  t: Float64Array;
}

type WaterShape = Pick<
  Obstacle,
  "isWater" | "openingRight" | "openingBelow" | "inverseFraction"
>;

export interface Obstacle {
  gridWidth: number;
  gridHeight: number;
  series: WeightSeries;
  /** 障害物とその周りを囲む計算範囲。まわりに 1 セルの余白を含む */
  box: { left: number; top: number; width: number; height: number };
  /** box の各セルが水なら 1、障害物か余白なら 0。縁が通るセルは水に含む */
  isWater: Float64Array;
  /** box の各セルと右隣のセルの境のうち、水がつながっている割合 */
  openingRight: Float64Array;
  /** box の各セルと下隣のセルの境のうち、水がつながっている割合 */
  openingBelow: Float64Array;
  /** box の各セルで、隣のセルとの差の和を、セルの中の水の割合で割るための値 */
  inverseFraction: Float64Array;
  /** box の各セルの水面のうち、障害物を考慮した更新で進める割合 */
  nearShare: Float64Array;
  /** box の各セルで、障害物を考慮した更新の結果に掛ける値 */
  nearDamping: Float64Array;
  /** box の各セルで、stepWave の結果に掛ける値。波が届かないセルでは 0 */
  farDamping: Float64Array;
  /** 格子の各セルについて、水か、右隣と下隣のセルに水がつながっているかを PASSAGE で表す */
  passages: Uint8Array;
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
  edgeDampingRate = 2,
): Obstacle {
  if (distance.length !== gridWidth * gridHeight) {
    throw new Error(
      `createObstacle: distance must have ${gridWidth * gridHeight} elements, got ${distance.length}`,
    );
  }

  const scale = REFERENCE_CELL_SIZE / dx;
  const blendStart = scale * BLEND_START_CELLS;
  const blendEnd = scale * BLEND_END_CELLS;
  const degree = Math.round(POLYNOMIAL_DEGREE * scale ** DEGREE_EXPONENT);
  const reach = Math.ceil(blendEnd) + degree;
  const box = boxAround(distance, gridWidth, gridHeight, reach);
  const water = measureWater(distance, gridWidth, gridHeight, box);
  const isOpenWater = findOpenWater(water, box);
  const nearShare = new Float64Array(box.width * box.height);
  const nearDamping = new Float64Array(nearShare.length);
  const farDamping = new Float64Array(nearShare.length);
  forEachBoxCell({ box, gridWidth }, (i, cell) => {
    const d = distance[cell];
    const closeness = Math.max(0, 1 - Math.max(0, d) / (scale * DAMPED_CELLS));
    nearDamping[i] = Math.exp(-edgeDampingRate * closeness * dt);
    // stepWave の波は障害物を通り抜けるので、障害物に囲まれた水には使わない
    nearShare[i] = isOpenWater[i] ? smoothFall(d, blendStart, blendEnd) : 1;
    farDamping[i] = isOpenWater[i] * nearDamping[i];
  });

  return {
    gridWidth,
    gridHeight,
    series: weightSeries(physics, dt, dx, degree),
    box,
    ...water,
    nearShare,
    nearDamping,
    farDamping,
    passages: findPassages(water, box, gridWidth, gridHeight),
  };
}

/**
 * 縁が通るセルについて、水の割合と、隣のセルとつながっている割合を求める。
 * 斜めや丸い縁を階段状のセルで表すと、縁の近くの波が乱れるため。
 */
function measureWater(
  distance: ArrayLike<number>,
  gridWidth: number,
  gridHeight: number,
  { left, top, width, height }: Obstacle["box"],
): WaterShape {
  const distanceAt = (x: number, y: number) => {
    const cellX = Math.min(gridWidth - 1, Math.max(0, left + x));
    const cellY = Math.min(gridHeight - 1, Math.max(0, top + y));
    return distance[cellY * gridWidth + cellX];
  };
  /** セル (x, y) の右下の角での距離 */
  const cornerDistance = (x: number, y: number) =>
    (distanceAt(x, y) +
      distanceAt(x + 1, y) +
      distanceAt(x, y + 1) +
      distanceAt(x + 1, y + 1)) /
    4;

  const fraction = new Float64Array(width * height);
  const isWater = new Float64Array(fraction.length);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const gradientX = distanceAt(x + 1, y) - distanceAt(x - 1, y);
      const gradientY = distanceAt(x, y + 1) - distanceAt(x, y - 1);
      // 縁に垂直な向きに測ったセルの幅。まっすぐな縁で 1、45 度の縁で √2
      const cellExtent =
        (Math.abs(gradientX) + Math.abs(gradientY)) /
          Math.hypot(gradientX, gradientY) || 1;
      const ratio = distanceAt(x, y) / cellExtent + 0.5;
      fraction[i] = Math.min(1, Math.max(0, ratio));
      isWater[i] = fraction[i] > MIN_WATER_FRACTION ? 1 : 0;
    }
  }

  const openingRight = new Float64Array(fraction.length);
  const openingBelow = new Float64Array(fraction.length);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const corner = cornerDistance(x, y);
      if (isWater[i] && isWater[i + 1]) {
        openingRight[i] = positiveShare(cornerDistance(x, y - 1), corner);
      }
      if (isWater[i] && isWater[i + width]) {
        openingBelow[i] = positiveShare(cornerDistance(x - 1, y), corner);
      }
    }
  }

  const inverseFraction = new Float64Array(fraction.length);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (isWater[i] === 0) continue;
      const openingSum =
        openingRight[i - 1] +
        openingRight[i] +
        openingBelow[i - width] +
        openingBelow[i];
      // 計算が発散しないように、L の固有値を 8 以下に保つ
      inverseFraction[i] = 1 / Math.max(fraction[i], openingSum / 4);
    }
  }
  return { isWater, openingRight, openingBelow, inverseFraction };
}

/** box の各セルについて、水がつながっていて box の外から波が届くなら 1 */
function findOpenWater(
  { isWater, openingRight, openingBelow }: WaterShape,
  { width, height }: Obstacle["box"],
): Uint8Array {
  const isOpenWater = new Uint8Array(isWater.length);
  const found: number[] = [];
  const visit = (i: number) => {
    if (isOpenWater[i] || isWater[i] === 0) return;
    isOpenWater[i] = 1;
    found.push(i);
  };
  for (let x = 1; x < width - 1; x++) {
    visit(width + x);
    visit((height - 2) * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    visit(y * width + 1);
    visit(y * width + width - 2);
  }
  for (let i = found.pop(); i !== undefined; i = found.pop()) {
    if (openingRight[i] > 0) visit(i + 1);
    if (openingRight[i - 1] > 0) visit(i - 1);
    if (openingBelow[i] > 0) visit(i + width);
    if (openingBelow[i - width] > 0) visit(i - width);
  }
  return isOpenWater;
}

function findPassages(
  { isWater, openingRight, openingBelow }: WaterShape,
  box: Obstacle["box"],
  gridWidth: number,
  gridHeight: number,
): Uint8Array {
  const passages = new Uint8Array(gridWidth * gridHeight).fill(OPEN_WATER);
  forEachBoxCell({ box, gridWidth }, (i, cell) => {
    const isLastColumn = i % box.width === box.width - 2;
    const isLastRow = Math.floor(i / box.width) === box.height - 2;
    passages[cell] =
      (isWater[i] ? PASSAGE.water : 0) |
      (isLastColumn || openingRight[i] > 0 ? PASSAGE.right : 0) |
      (isLastRow || openingBelow[i] > 0 ? PASSAGE.below : 0);
  });
  return passages;
}

/** 2 つのセルの中心を結ぶ線分に沿って、水がつながっているか */
export function isConnected(
  { passages, gridWidth, gridHeight }: Obstacle,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
): boolean {
  const passagesAt = (x: number, y: number) =>
    x >= 0 && x < gridWidth && y >= 0 && y < gridHeight
      ? passages[y * gridWidth + x]
      : OPEN_WATER;
  const opensX = (x: number, nextX: number, y: number) =>
    x === nextX || (passagesAt(Math.min(x, nextX), y) & PASSAGE.right) !== 0;
  const opensY = (x: number, y: number, nextY: number) =>
    y === nextY || (passagesAt(x, Math.min(y, nextY)) & PASSAGE.below) !== 0;

  let x = Math.round(fromX);
  let y = Math.round(fromY);
  if ((passagesAt(x, y) & PASSAGE.water) === 0) return false;
  const samples = Math.ceil(4 * Math.hypot(toX - fromX, toY - fromY));
  for (let n = 1; n <= samples; n++) {
    const nextX = Math.round(fromX + (n / samples) * (toX - fromX));
    const nextY = Math.round(fromY + (n / samples) * (toY - fromY));
    // 斜めに進むときは、縦横どちらの順でもよい
    const isOpen =
      (opensX(x, nextX, y) && opensY(nextX, y, nextY)) ||
      (opensY(x, y, nextY) && opensX(x, nextX, nextY));
    if (!isOpen) return false;
    x = nextX;
    y = nextY;
  }
  return true;
}

/** 両端の値が a, b で、間が直線的に変わるとき、正になる部分の割合 */
function positiveShare(a: number, b: number): number {
  if (a >= 0 && b >= 0) return 1;
  if (a < 0 && b < 0) return 0;
  return Math.max(a, b) / Math.abs(a - b);
}

/**
 * 障害物のある水面を 1 ステップ進めた状態を返す。
 *
 * 水面を障害物の近くと遠くの 2 つに分け、近くは障害物を通り抜けない更新で、
 * 遠くは stepWave で進めて、足し合わせる。
 */
export function stepWaveAround(
  state: WaveState,
  weights: WeightGrids,
  obstacle: Obstacle,
): WaveState {
  const { gridWidth, gridHeight, series, isWater, nearShare } = obstacle;
  if (state.gridWidth !== gridWidth || state.gridHeight !== gridHeight) {
    throw new Error(
      `stepWaveAround: obstacle is for a ${gridWidth} x ${gridHeight} grid, got ${state.gridWidth} x ${state.gridHeight}`,
    );
  }

  const far = { ...state, h: state.h.slice(), phi: state.phi.slice() };
  const nearH = new Float64Array(isWater.length);
  const nearPhi = new Float64Array(isWater.length);
  forEachBoxCell(obstacle, (i, cell) => {
    nearH[i] = isWater[i] * nearShare[i] * state.h[cell];
    nearPhi[i] = isWater[i] * nearShare[i] * state.phi[cell];
    far.h[cell] *= 1 - nearShare[i];
    far.phi[cell] *= 1 - nearShare[i];
  });

  const nextH = new Float64Array(isWater.length);
  const nextPhi = new Float64Array(isWater.length);
  const minusT = series.t.map((value) => -value);
  addPolynomials(nearH, obstacle, series.c, nextH, minusT, nextPhi);
  addPolynomials(nearPhi, obstacle, series.c, nextPhi, series.s, nextH);

  const next = stepWave(far, weights);
  const { nearDamping, farDamping } = obstacle;
  forEachBoxCell(obstacle, (i, cell) => {
    next.h[cell] = farDamping[i] * next.h[cell] + nearDamping[i] * nextH[i];
    next.phi[cell] =
      farDamping[i] * next.phi[cell] + nearDamping[i] * nextPhi[i];
  });
  return next;
}

/** 余白を除く box の各セルについて、box の中と格子の中での番号を渡す */
function forEachBoxCell(
  { box, gridWidth }: Pick<Obstacle, "box" | "gridWidth">,
  visit: (boxIndex: number, cell: number) => void,
): void {
  for (let y = 1; y < box.height - 1; y++) {
    for (let x = 1; x < box.width - 1; x++) {
      visit(
        y * box.width + x,
        (box.top + y) * gridWidth + box.left + x,
      );
    }
  }
}

/**
 * X の多項式 Σ a_j T_j(X) を values に掛け、係数 a, b の結果を resultA, resultB に足す。
 *
 * X = L / 4 - 1 で、L は隣のセルとの差に、水がつながっている割合を掛けた和（-dx²∇² の差分）。
 * 障害物のセルとはつながっていないので、波は障害物を通り抜けない。
 * T_j は T_{j+1} = 2X T_j - T_{j-1} で求める。
 */
function addPolynomials(
  values: Float64Array,
  obstacle: Obstacle,
  a: Float64Array,
  resultA: Float64Array,
  b: Float64Array,
  resultB: Float64Array,
): void {
  const { openingRight, openingBelow, inverseFraction } = obstacle;
  const { width, height } = obstacle.box;
  let previous = new Float64Array(values.length);
  let current = values.slice();
  let next = new Float64Array(values.length);
  for (let i = 0; i < values.length; i++) {
    resultA[i] += a[0] * values[i];
    resultB[i] += b[0] * values[i];
  }

  for (let j = 1; j < a.length; j++) {
    const scale = j === 1 ? 1 : 2;
    for (let y = 1; y < height - 1; y++) {
      for (let i = y * width + 1; i < (y + 1) * width - 1; i++) {
        const center = current[i];
        const differenceSum =
          openingRight[i - 1] * (center - current[i - 1]) +
          openingRight[i] * (center - current[i + 1]) +
          openingBelow[i - width] * (center - current[i - width]) +
          openingBelow[i] * (center - current[i + width]);
        const x = (inverseFraction[i] / 4) * differenceSum - center;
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
  degree: number,
): WeightSeries {
  const samples = 4096;
  const c = new Float64Array(degree + 1);
  const s = new Float64Array(degree + 1);
  const t = new Float64Array(degree + 1);
  for (let sample = 0; sample < samples; sample++) {
    const theta = (Math.PI * (sample + 0.5)) / samples;
    const weights = gridSpectralWeights(
      wavenumberOfLaplacian(4 * (Math.cos(theta) + 1), dx),
      physics,
      dt,
      dx,
    );
    for (let j = 0; j <= degree; j++) {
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

/** 近くの波の範囲に、多項式が届く範囲を足した、障害物のまわりの長方形 */
function boxAround(
  distance: ArrayLike<number>,
  gridWidth: number,
  gridHeight: number,
  reach: number,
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

  left = Math.max(0, left - reach) - 1;
  top = Math.max(0, top - reach) - 1;
  right = Math.min(gridWidth - 1, right + reach) + 1;
  bottom = Math.min(gridHeight - 1, bottom + reach) + 1;
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

