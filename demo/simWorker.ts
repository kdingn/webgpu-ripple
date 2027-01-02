import { RippleSim } from "../src/core/rippleSim.ts";
import { GRID_SIZE } from "./grid.ts";
import type { Drop } from "./scene.ts";

/**
 * 1 ステップ進める。そのたびに StepResult が返る。
 * newDistance（障害物の縁までの距離）があれば、進める前に障害物を置き換える。
 */
export interface StepRequest {
  drops: Drop[];
  newDistance?: Float64Array;
}

export interface StepResult {
  /** 水面の高さ [m] */
  heights: Float32Array<ArrayBuffer>;
  /** 障害物を置き換えたときの、新しい Obstacle.passages */
  newPassages?: Uint8Array;
  /** 波が見えないほど小さくなった */
  isCalm: boolean;
  /** 計算にかかった時間 [s] */
  duration: number;
}

/** これより低い波は見えない [m] */
const CALM_HEIGHT = 1e-6;

const sim = new RippleSim({ gridWidth: GRID_SIZE, gridHeight: GRID_SIZE });

self.onmessage = ({ data }: MessageEvent<StepRequest>) => {
  const startTime = performance.now();
  if (data.newDistance) sim.setObstacle(data.newDistance);
  for (const { x, y, depth } of data.drops) sim.addDrop(x, y, depth);
  sim.step();
  const heights = Float32Array.from(sim.heights);
  const isCalm = heights.every((height) => Math.abs(height) < CALM_HEIGHT);
  const result: StepResult = {
    heights,
    newPassages: data.newDistance && sim.passages,
    isCalm,
    duration: (performance.now() - startTime) / 1000,
  };
  self.postMessage(result, { transfer: [heights.buffer] });
};
