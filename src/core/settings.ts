import type { WaterPhysics } from "./kernels.ts";
import { createObstacle, type Obstacle } from "./obstacle.ts";

/** 1 ステップの時間 [s] */
export const TIME_STEP = 1 / 60;

/** セルの大きさを指定しないときの値 [m] */
export const DEFAULT_CELL_SIZE = 1.2 / 256;
/** 波が消えていく外周の層の幅 [m] */
export const EDGE_LAYER_WIDTH = 40 * DEFAULT_CELL_SIZE;
/** 水滴が作る凹みの半径 [m] */
export const DROP_RADIUS = 0.01;

export const WATER: WaterPhysics = {
  gravity: 9.81,
  surfaceTension: 7.3e-5,
  viscosity: 1.0e-6,
  depth: Infinity,
};

/** distance は createObstacle と同じ形式 */
export function createWaterObstacle(
  distance: ArrayLike<number>,
  gridWidth: number,
  gridHeight: number,
  cellSize = DEFAULT_CELL_SIZE,
): Obstacle {
  return createObstacle(
    distance,
    WATER,
    TIME_STEP,
    cellSize,
    gridWidth,
    gridHeight,
  );
}
