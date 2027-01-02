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
  #obstacle: Obstacle | undefined;
  #isObstacle: Uint8Array | undefined;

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
    this.#state = {
      gridWidth,
      gridHeight,
      h: new Float64Array(gridWidth * gridHeight),
      phi: new Float64Array(gridWidth * gridHeight),
    };
    if (obstacleDistance) this.setObstacle(obstacleDistance);
  }

  /** 水面の高さ [m]。step のたびに新しい配列になる */
  get heights(): Float64Array {
    return this.#state.h;
  }

  /** 波を残したまま、障害物を置き換える。distance は obstacleDistance と同じ形式 */
  setObstacle(distance: ArrayLike<number>): void {
    const { gridWidth, gridHeight, h, phi } = this.#state;
    const obstacle = createObstacle(
      distance,
      WATER,
      TIME_STEP,
      CELL_SIZE,
      gridWidth,
      gridHeight,
    );
    // 前の障害物の内側には仮の値が入っているので、静止した水面に戻す
    for (const { cell } of this.#obstacle?.mirrorCells ?? []) {
      h[cell] = 0;
      phi[cell] = 0;
    }
    fillObstacle(this.#state, obstacle);
    this.#obstacle = obstacle;
    this.#isObstacle = new Uint8Array(h.length);
    for (const { cell } of obstacle.mirrorCells) this.#isObstacle[cell] = 1;
  }

  /** (x, y) の水面を depth [m] だけ凹ませる。障害物の向こう側は凹ませない */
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
        if (this.#isBlocked(x, y, cellX, cellY)) continue;
        const distanceSquared = (cellX - x) ** 2 + (cellY - y) ** 2;
        h[cellY * gridWidth + cellX] -=
          depth * Math.exp(-distanceSquared / radius ** 2);
      }
    }
    if (this.#obstacle) fillObstacle(this.#state, this.#obstacle);
  }

  /** 2 点を結ぶ線分が障害物を通るか */
  #isBlocked(fromX: number, fromY: number, toX: number, toY: number): boolean {
    if (!this.#isObstacle) return false;
    const { gridWidth, gridHeight } = this.#state;
    const samples = Math.ceil(4 * Math.hypot(toX - fromX, toY - fromY));
    for (let n = 0; n <= samples; n++) {
      const ratio = samples === 0 ? 0 : n / samples;
      const x = Math.round(fromX + ratio * (toX - fromX));
      const y = Math.round(fromY + ratio * (toY - fromY));
      const isInGrid = x >= 0 && x < gridWidth && y >= 0 && y < gridHeight;
      if (isInGrid && this.#isObstacle[y * gridWidth + x]) return true;
    }
    return false;
  }

  /** TIME_STEP だけ進める */
  step(): void {
    const next = stepWave(this.#state, this.#weights);
    if (this.#obstacle) applyObstacle(this.#state, next, this.#obstacle);
    dampEdges(next, this.#edgeDamping);
    this.#state = next;
  }
}
