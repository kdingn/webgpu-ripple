import { createWaterObstacle } from "../src/core/settings.ts";
import { GPU_CELL_SIZE, GPU_GRID_SIZE } from "./grid.ts";
import { textDistance } from "./textDistance.ts";
import type { TextRequest } from "./textWorker.ts";

/** TextRequest のたびに、文字の形の障害物（Obstacle）が返る */
self.onmessage = ({ data }: MessageEvent<TextRequest>) => {
  const distance = textDistance(data.text, data.layout, GPU_GRID_SIZE);
  const obstacle = createWaterObstacle(
    distance,
    GPU_GRID_SIZE,
    GPU_GRID_SIZE,
    GPU_CELL_SIZE,
  );
  self.postMessage(obstacle);
};
