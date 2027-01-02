import { createDent } from "./drop.ts";
import {
  buildEdgeDamping,
  dampEdges,
  stepWave,
  type WaveState,
} from "./ewave.ts";
import { spectralWeightGrids, type WeightGrids } from "./kernels.ts";
import { stepWaveAround, type Obstacle } from "./obstacle.ts";
import {
  createWaterObstacle,
  DEFAULT_CELL_SIZE,
  DROP_RADIUS,
  EDGE_LAYER_WIDTH,
  TIME_STEP,
  WATER,
} from "./settings.ts";

export interface RippleSimOptions {
  /** 2 のべき乗 */
  gridWidth: number;
  /** 2 のべき乗 */
  gridHeight: number;
  /** セルの大きさ [m] */
  cellSize?: number;
  /** 各セルから障害物の縁までの距離（セル数、障害物の内側で負） */
  obstacleDistance?: ArrayLike<number>;
}

/** 水滴の波紋。位置はすべてセル単位で、(0, 0) が左上のセルの中心 */
export class RippleSim {
  readonly #cellSize: number;
  #state: WaveState;
  readonly #weights: WeightGrids;
  readonly #edgeDamping: Float64Array;
  #obstacle: Obstacle | undefined;

  constructor({
    gridWidth,
    gridHeight,
    cellSize = DEFAULT_CELL_SIZE,
    obstacleDistance,
  }: RippleSimOptions) {
    this.#cellSize = cellSize;
    this.#weights = spectralWeightGrids(
      WATER,
      TIME_STEP,
      cellSize,
      gridWidth,
      gridHeight,
    );
    this.#edgeDamping = buildEdgeDamping(
      TIME_STEP,
      gridWidth,
      gridHeight,
      EDGE_LAYER_WIDTH / cellSize,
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

  /** 各セルで水がつながっている向き。Obstacle.passages と同じ形式で、障害物がなければ undefined */
  get passages(): Uint8Array | undefined {
    return this.#obstacle?.passages;
  }

  /** 波を残したまま、障害物を置き換える。distance は obstacleDistance と同じ形式 */
  setObstacle(distance: ArrayLike<number>): void {
    const { gridWidth, gridHeight } = this.#state;
    this.#obstacle = createWaterObstacle(
      distance,
      gridWidth,
      gridHeight,
      this.#cellSize,
    );
  }

  /** (x, y) の水面を depth [m] だけ凹ませる。障害物の向こう側は凹ませない */
  addDrop(x: number, y: number, depth = 1e-3): void {
    const { gridWidth, gridHeight, h } = this.#state;
    const radius = DROP_RADIUS / this.#cellSize;
    const dent = createDent(x, y, radius, depth, this.#obstacle);
    dent.heights.forEach((height, i) => {
      const cellX = dent.left + (i % dent.size);
      const cellY = dent.top + Math.floor(i / dent.size);
      const isInGrid =
        cellX >= 0 && cellX < gridWidth && cellY >= 0 && cellY < gridHeight;
      if (isInGrid) h[cellY * gridWidth + cellX] += height;
    });
  }

  /** TIME_STEP だけ進める */
  step(): void {
    const next = this.#obstacle
      ? stepWaveAround(this.#state, this.#weights, this.#obstacle)
      : stepWave(this.#state, this.#weights);
    dampEdges(next, this.#edgeDamping);
    this.#state = next;
  }
}
