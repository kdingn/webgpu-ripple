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

const sim = new RippleSim({ gridWidth: GRID_SIZE, gridHeight: GRID_SIZE });
let distance: Float64Array | undefined;

self.onmessage = ({ data }: MessageEvent<StepRequest>) => {
  const startTime = performance.now();
  if (data.newDistance) {
    distance = data.newDistance;
    sim.setObstacle(distance);
  }
  for (const { x, y, depth } of data.drops) sim.addDrop(x, y, depth);
  sim.step();
  const heights = Float32Array.from(sim.heights);
  const isCalm = heights.every((height) => Math.abs(height) < CALM_HEIGHT);
  distance?.forEach((d, cell) => {
    if (d < 0) heights[cell] = OBSTACLE_HEIGHT;
  });
  const result: StepResult = {
    heights,
    isCalm,
    duration: (performance.now() - startTime) / 1000,
  };
  self.postMessage(result, { transfer: [heights.buffer] });
};
