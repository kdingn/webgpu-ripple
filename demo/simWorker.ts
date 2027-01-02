import { RippleSim } from "../src/core/rippleSim.ts";
import { GRID_SIZE } from "./grid.ts";

/** 位置はセル単位、depth は [m] */
export interface Drop {
  x: number;
  y: number;
  depth: number;
}

/**
 * 1 ステップ進める。そのたびに StepResult が返る。
 * newDistance（障害物の縁までの距離）があれば、進める前に障害物を置き換える。
 */
export interface StepRequest {
  drops: Drop[];
  newDistance?: Float64Array;
}

export interface StepResult {
  /** 水面の高さ [m]。障害物のセルでは OBSTACLE_HEIGHT */
  heights: Float32Array<ArrayBuffer>;
  /** 波が見えないほど小さくなった */
  isCalm: boolean;
  /** 計算にかかった時間 [s] */
  duration: number;
}

/** これより低い波は見えない [m] */
const CALM_HEIGHT = 1e-6;

/** 描画で障害物のセルを見分けるための、波ではありえない高さ [m] */
const OBSTACLE_HEIGHT = 1e9;

/** 縁までの距離がこれより小さいセルは、縁が通っていても水として描かない */
const OBSTACLE_DISTANCE = -0.3;
/** 縁に垂直な向きの距離の変化（2 セル分）が、これより小さい所は、線の両側に水がある */
const MIN_GRADIENT = 1.2;

const sim = new RippleSim({ gridWidth: GRID_SIZE, gridHeight: GRID_SIZE });
/** 障害物として描くセル */
let drawnObstacle: number[] = [];

self.onmessage = ({ data }: MessageEvent<StepRequest>) => {
  const startTime = performance.now();
  if (data.newDistance) {
    sim.setObstacle(data.newDistance);
    drawnObstacle = findDrawnObstacle(data.newDistance);
  }
  for (const { x, y, depth } of data.drops) sim.addDrop(x, y, depth);
  sim.step();
  const heights = Float32Array.from(sim.heights);
  const isCalm = heights.every((height) => Math.abs(height) < CALM_HEIGHT);
  for (const cell of drawnObstacle) heights[cell] = OBSTACLE_HEIGHT;
  const result: StepResult = {
    heights,
    isCalm,
    duration: (performance.now() - startTime) / 1000,
  };
  self.postMessage(result, { transfer: [heights.buffer] });
};

/**
 * 障害物として描くセルを選ぶ。縁が通るセルは、縁まで波が見えるように水として描く。
 * ただし細い線では、両側の水がつながって見えないように、障害物のセルを残す。
 */
function findDrawnObstacle(distance: Float64Array): number[] {
  const at = (x: number, y: number) => {
    const isInGrid = x >= 0 && x < GRID_SIZE && y >= 0 && y < GRID_SIZE;
    return isInGrid ? distance[y * GRID_SIZE + x] : Infinity;
  };
  const cells: number[] = [];
  distance.forEach((d, cell) => {
    if (d >= 0) return;
    const x = cell % GRID_SIZE;
    const y = Math.floor(cell / GRID_SIZE);
    const gradientX = at(x + 1, y) - at(x - 1, y);
    const gradientY = at(x, y + 1) - at(x, y - 1);
    const gradient = Math.hypot(gradientX, gradientY);
    const deeper = at(
      x - Math.round(gradientX / gradient),
      y - Math.round(gradientY / gradient),
    );
    const isDrawnAsWater =
      d >= OBSTACLE_DISTANCE &&
      gradient > MIN_GRADIENT &&
      deeper < OBSTACLE_DISTANCE;
    if (!isDrawnAsWater) cells.push(cell);
  });
  return cells;
}
