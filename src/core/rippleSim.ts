import {
  buildEdgeDamping,
  dampEdges,
  stepWave,
  type WaveState,
} from "./ewave.ts";
import {
  spectralWeightGrids,
  type WaterPhysics,
  type WeightGrids,
} from "./kernels.ts";
import {
  applyObstacle,
  createObstacle,
  fillObstacle,
  type Obstacle,
} from "./obstacle.ts";

/** 1 ステップの時間 [s] */
export const TIME_STEP = 1 / 60;

/** セルの大きさ [m] */
const CELL_SIZE = 1.2 / 256;
/** 波が消えていく外周の層の幅 */
const EDGE_LAYER_CELLS = 40;
/** 水滴が作る凹みの半径 [m] */
const DROP_RADIUS = 0.01;

const WATER: WaterPhysics = {
  gravity: 9.81,
  surfaceTension: 7.3e-5,
  viscosity: 1.0e-6,
  depth: Infinity,
};

export interface RippleSimOptions {
  /** 2 のべき乗 */
  gridWidth: number;
  /** 2 のべき乗 */
  gridHeight: number;
  /** 各セルから障害物の縁までの距離（セル数、障害物の内側で負） */
  obstacleDistance?: ArrayLike<number>;
}

/** 水滴の波紋。位置はすべてセル単位で、(0, 0) が左上のセルの中心 */
export class RippleSim {
  #state: WaveState;
  readonly #weights: WeightGrids;
  readonly #edgeDamping: Float64Array;
  readonly #obstacle: Obstacle | undefined;

  constructor({ gridWidth, gridHeight, obstacleDistance }: RippleSimOptions) {
    this.#weights = spectralWeightGrids(
      WATER,
      TIME_STEP,
      CELL_SIZE,
      gridWidth,
      gridHeight,
    );
    this.#edgeDamping = buildEdgeDamping(
      TIME_STEP,
      gridWidth,
      gridHeight,
      EDGE_LAYER_CELLS,
    );
    this.#obstacle =
      obstacleDistance &&
      createObstacle(
        obstacleDistance,
        WATER,
        TIME_STEP,
        CELL_SIZE,
        gridWidth,
        gridHeight,
      );
    this.#state = {
      gridWidth,
      gridHeight,
      h: new Float64Array(gridWidth * gridHeight),
      phi: new Float64Array(gridWidth * gridHeight),
    };
  }

  /** 水面の高さ [m]。step のたびに新しい配列になる */
  get heights(): Float64Array {
    return this.#state.h;
  }

  /** (x, y) の水面を depth [m] だけ凹ませる */
  addDrop(x: number, y: number, depth = 1e-3): void {
    const { gridWidth, gridHeight, h } = this.#state;
    const radius = DROP_RADIUS / CELL_SIZE;
    // ガウシアンは半径の 4 倍の距離で 1e-7 まで小さくなる
    const reach = 4 * radius;
    const left = Math.max(0, Math.ceil(x - reach));
    const right = Math.min(gridWidth - 1, Math.floor(x + reach));
    const top = Math.max(0, Math.ceil(y - reach));
    const bottom = Math.min(gridHeight - 1, Math.floor(y + reach));
    for (let cellY = top; cellY <= bottom; cellY++) {
      for (let cellX = left; cellX <= right; cellX++) {
        const distanceSquared = (cellX - x) ** 2 + (cellY - y) ** 2;
        h[cellY * gridWidth + cellX] -=
          depth * Math.exp(-distanceSquared / radius ** 2);
      }
    }
    if (this.#obstacle) fillObstacle(this.#state, this.#obstacle);
  }

  /** TIME_STEP だけ進める */
  step(): void {
    const next = stepWave(this.#state, this.#weights);
    if (this.#obstacle) applyObstacle(this.#state, next, this.#obstacle);
    dampEdges(next, this.#edgeDamping);
    this.#state = next;
  }
}
