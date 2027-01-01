import { RippleSim } from "../src/core/rippleSim.ts";
import { textDistance } from "./textDistance.ts";
import type { TextLayout } from "./textLayout.ts";

/** 位置はセル単位、depth は [m] */
export interface Drop {
  x: number;
  y: number;
  depth: number;
}

export interface SimLayout {
  gridWidth: number;
  gridHeight: number;
  textLayout: TextLayout;
}

/**
 * 最初に start を 1 回、そのあと step を送る。step のたびに StepResult が返る。
 * newText があれば、進める前に障害物をその文字に置き換える。
 */
export type SimRequest =
  | { type: "start"; layout: SimLayout }
  | { type: "step"; drops: Drop[]; newText?: string };

export interface StepResult {
  heights: Float32Array<ArrayBuffer>;
  /** 波が見えないほど小さくなった */
  isCalm: boolean;
  /** 計算にかかった時間 [s] */
  duration: number;
}

/** これより低い波は見えない [m] */
const CALM_HEIGHT = 1e-6;

let sim: RippleSim;
let distance: Float64Array;
let layout: SimLayout;

self.onmessage = ({ data }: MessageEvent<SimRequest>) => {
  if (data.type === "start") {
    layout = data.layout;
    sim = new RippleSim(layout);
    return;
  }

  const { gridWidth, gridHeight, textLayout } = layout;
  if (data.newText !== undefined) {
    distance = textDistance(data.newText, textLayout, gridWidth, gridHeight);
    sim.setObstacle(distance);
  }

  const startTime = performance.now();
  for (const { x, y, depth } of data.drops) {
    const isOnWater = distance[Math.round(y) * gridWidth + Math.round(x)] >= 0;
    if (isOnWater) sim.addDrop(x, y, depth);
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
