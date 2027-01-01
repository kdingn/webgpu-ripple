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
  heights: Float32Array<ArrayBuffer>;
  /** 波が見えないほど小さくなった */
  isCalm: boolean;
  /** 計算にかかった時間 [s] */
  duration: number;
}

/** これより低い波は見えない [m] */
const CALM_HEIGHT = 1e-6;

const sim = new RippleSim({ gridWidth: GRID_SIZE, gridHeight: GRID_SIZE });
let distance: Float64Array | undefined;

self.onmessage = ({ data }: MessageEvent<StepRequest>) => {
  const startTime = performance.now();
  if (data.newDistance) {
    distance = data.newDistance;
    sim.setObstacle(distance);
  }
  for (const { x, y, depth } of data.drops) {
    const cell = Math.round(y) * GRID_SIZE + Math.round(x);
    const isOnObstacle = distance !== undefined && distance[cell] < 0;
    if (!isOnObstacle) sim.addDrop(x, y, depth);
  }
  sim.step();
  const heights = Float32Array.from(sim.heights);
  const result: StepResult = {
    heights,
    isCalm: heights.every((height) => Math.abs(height) < CALM_HEIGHT),
    duration: (performance.now() - startTime) / 1000,
  };
  self.postMessage(result, { transfer: [heights.buffer] });
};
