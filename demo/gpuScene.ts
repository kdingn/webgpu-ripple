import type { Obstacle } from "../src/core/obstacle.ts";
import { TIME_STEP } from "../src/core/settings.ts";
import { GpuRippleSim } from "../src/gpu/rippleSim.ts";
import { GpuRenderer } from "./gpuRenderer.ts";
import { GPU_CELL_SIZE, GPU_GRID_SIZE, GRID_SIZE } from "./grid.ts";
import { LatestWorker } from "./latestWorker.ts";
import type { Scene } from "./scene.ts";
import type { TextRequest } from "./textWorker.ts";

/** 描画が遅いときは、これより多く進めずに、波をゆっくり動かす */
const MAX_STEPS_PER_FRAME = 2;

const CELLS_PER_LAYOUT_CELL = GPU_GRID_SIZE / GRID_SIZE;

/** GRID_SIZE の格子での位置を、GPU の格子での位置に直す */
function toGpuCell(position: number): number {
  return (position + 0.5) * CELLS_PER_LAYOUT_CELL - 0.5;
}

/** WebGPU で計算し、そのまま描く。WebGPU が使えなければ undefined を返す */
export async function createGpuScene(
  canvas: HTMLCanvasElement,
): Promise<Scene | undefined> {
  const device = await requestDevice();
  const context = device && canvas.getContext("webgpu");
  if (!context) return undefined;

  const sim = new GpuRippleSim(device, {
    gridWidth: GPU_GRID_SIZE,
    gridHeight: GPU_GRID_SIZE,
    cellSize: GPU_CELL_SIZE,
  });
  const renderer = new GpuRenderer(device, context, sim);
  const obstacleWorker = new LatestWorker<TextRequest, Obstacle>(
    new Worker(new URL("./obstacleWorker.ts", import.meta.url), {
      type: "module",
    }),
    (obstacle) => sim.setObstacle(obstacle),
  );
  /** 最後のステップから、表示する時刻までの時間 [s] */
  let remaining = 0;

  return {
    addDrop: ({ x, y, depth }) =>
      sim.addDrop(toGpuCell(x), toGpuCell(y), depth),
    setText: (text, layout) => obstacleWorker.post({ text, layout }),
    resize: (width, height, cellsPerPixel) =>
      renderer.resize(width, height, cellsPerPixel),
    drawText: (letters) => renderer.drawText(letters),
    draw(elapsed) {
      remaining += elapsed;
      for (let n = 0; n < MAX_STEPS_PER_FRAME && remaining >= TIME_STEP; n++) {
        sim.step();
        remaining -= TIME_STEP;
      }
      remaining = Math.min(remaining, TIME_STEP);
      renderer.draw(remaining / TIME_STEP);
    },
  };
}

async function requestDevice(): Promise<GPUDevice | undefined> {
  // ?cpu を付けて開くと、CPU で計算する
  if (new URLSearchParams(location.search).has("cpu")) return undefined;
  try {
    const adapter = await navigator.gpu?.requestAdapter();
    // GPU の代わりに CPU で WebGPU を動かす環境では、CPU 向けの計算のほうが速い
    if (!adapter || adapter.info.isFallbackAdapter) return undefined;
    return await adapter.requestDevice();
  } catch {
    return undefined;
  }
}
