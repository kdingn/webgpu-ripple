import { isConnected, OPEN_WATER, type Obstacle } from "./obstacle.ts";

/** 水滴の中心から半径の何倍まで凹ませるか。ガウシアンは 4 倍で 1e-7 まで小さくなる */
const DROP_REACH = 4;
/** 障害物の近くで、広げる前の凹みの半径。水滴の半径に対する比 */
const SEED_RATIO = 0.5;
/** 1 回の計算で広げる量。0.25 を超えると発散する */
const MAX_SPREAD = 0.2;

/** 水滴による、正方形の範囲の水面の変化 */
export interface Dent {
  /** 範囲の左上のセル。格子の外に出ることもある */
  left: number;
  top: number;
  /** 範囲の 1 辺のセル数 */
  size: number;
  /** 範囲の各セルの高さの変化 [m] */
  heights: Float64Array;
}

/** 半径 radius [セル] の水滴で凹ませる範囲の、1 辺のセル数 */
export function dentSize(radius: number): number {
  return Math.floor(2 * DROP_REACH * radius) + 1;
}

/**
 * (x, y) を中心に depth [m] だけ凹んだガウシアンを返す。
 *
 * 障害物の近くでは、小さなガウシアンを、障害物を通り抜けないように拡散させて作る。
 * 障害物の陰で凹みが急に途切れると、そこから細かい波が立つため。
 */
export function createDent(
  x: number,
  y: number,
  radius: number,
  depth: number,
  obstacle?: Obstacle,
): Dent {
  const size = dentSize(radius);
  const left = Math.ceil(x - DROP_REACH * radius);
  const top = Math.ceil(y - DROP_REACH * radius);
  const gaussian = (peak: number, width: number) =>
    Float64Array.from({ length: size * size }, (_, i) => {
      const distanceSquared =
        (left + (i % size) - x) ** 2 + (top + Math.floor(i / size) - y) ** 2;
      return -peak * Math.exp(-distanceSquared / width ** 2);
    });
  if (!obstacle || isOpenWater(obstacle, left, top, size)) {
    return { left, top, size, heights: gaussian(depth, radius) };
  }

  const seedRadius = SEED_RATIO * radius;
  const seed = gaussian(depth / SEED_RATIO ** 2, seedRadius).map((height, i) => {
    const cellX = left + (i % size);
    const cellY = top + Math.floor(i / size);
    return isConnected(obstacle, x, y, cellX, cellY) ? height : 0;
  });
  // ガウシアンの半径の 2 乗は、拡散させた量の 4 倍ずつ増える
  const spread = (radius ** 2 - seedRadius ** 2) / 4;
  const heights = diffuse(seed, spread, obstacle, left, top, size);
  return { left, top, size, heights };
}

function isOpenWater(
  { passages, gridWidth, gridHeight }: Obstacle,
  left: number,
  top: number,
  size: number,
): boolean {
  const right = Math.min(gridWidth, left + size);
  const bottom = Math.min(gridHeight, top + size);
  for (let y = Math.max(0, top); y < bottom; y++) {
    for (let x = Math.max(0, left); x < right; x++) {
      if (passages[y * gridWidth + x] !== OPEN_WATER) return false;
    }
  }
  return true;
}

/** 障害物の縁を通り抜けないように、正方形の範囲の値を拡散させる */
function diffuse(
  values: Float64Array,
  spread: number,
  obstacle: Obstacle,
  left: number,
  top: number,
  size: number,
): Float64Array {
  const { box, openingRight, openingBelow, inverseFraction } = obstacle;
  /** 障害物のまわりの範囲の外は、すべて水 */
  const valueAt = (x: number, y: number, boxValues: Float64Array) => {
    const boxX = left + x - box.left;
    const boxY = top + y - box.top;
    const isInBox =
      boxX >= 1 && boxX < box.width - 1 && boxY >= 1 && boxY < box.height - 1;
    return isInBox ? boxValues[boxY * box.width + boxX] : 1;
  };
  const sample = (boxValues: Float64Array) =>
    Float64Array.from({ length: size * size }, (_, i) =>
      valueAt(i % size, Math.floor(i / size), boxValues),
    );
  const right = sample(openingRight);
  const below = sample(openingBelow);
  const inverse = sample(inverseFraction);

  const steps = Math.ceil(spread / MAX_SPREAD);
  let current = values;
  for (let step = 0; step < steps; step++) {
    const next = current.slice();
    const exchange = (a: number, b: number, opening: number) => {
      const flow = (spread / steps) * opening * (current[b] - current[a]);
      next[a] += inverse[a] * flow;
      next[b] -= inverse[b] * flow;
    };
    for (let i = 0; i < current.length; i++) {
      if (i % size < size - 1) exchange(i, i + 1, right[i]);
      if (i + size < current.length) exchange(i, i + size, below[i]);
    }
    current = next;
  }
  return current;
}
