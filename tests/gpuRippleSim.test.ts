import { afterAll, describe, expect, it } from "vitest";
import { RippleSim } from "../src/core/rippleSim.ts";
import { createWaterObstacle, DEFAULT_CELL_SIZE } from "../src/core/settings.ts";
import { GpuRippleSim } from "../src/gpu/rippleSim.ts";
import { readBuffer, relativeError, requestTestDevice } from "./gpuDevice.ts";

const device = await requestTestDevice();

const gridWidth = 128;
const gridHeight = 64;

/** 中心 (centerX, 32)、半径 radius、厚さ 3 セルの輪までの距離 */
function ringAt(centerX: number, radius: number): Float64Array {
  return Float64Array.from({ length: gridWidth * gridHeight }, (_, i) => {
    const x = i % gridWidth;
    const y = Math.floor(i / gridWidth);
    return Math.abs(Math.hypot(x - centerX, y - 32) - radius) - 1.5;
  });
}

describe.skipIf(!device)("GpuRippleSim", () => {
  const gpu = device!;
  afterAll(() => gpu.destroy());

  /** 同じ操作をする、CPU 版と GPU 版の組 */
  function createPair(cellSize = DEFAULT_CELL_SIZE) {
    const options = { gridWidth, gridHeight, cellSize };
    const cpuSim = new RippleSim(options);
    const gpuSim = new GpuRippleSim(gpu, options);
    return {
      addDrop(x: number, y: number) {
        cpuSim.addDrop(x, y);
        gpuSim.addDrop(x, y);
      },
      setObstacle(distance: Float64Array) {
        cpuSim.setObstacle(distance);
        gpuSim.setObstacle(
          createWaterObstacle(distance, gridWidth, gridHeight, cellSize),
        );
      },
      run(steps: number) {
        for (let step = 0; step < steps; step++) {
          cpuSim.step();
          gpuSim.step();
        }
      },
      async heightError() {
        const state = await readBuffer(gpu, gpuSim.state);
        const heights = state.filter((_, i) => i % 2 === 0);
        return relativeError(heights, cpuSim.heights);
      },
    };
  }

  it("matches RippleSim without obstacles", async () => {
    const pair = createPair();
    pair.addDrop(50.3, 30.8);
    expect(await pair.heightError()).toBeLessThan(1e-5);
    pair.run(20);
    expect(await pair.heightError()).toBeLessThan(1e-5);
  });

  it.each([DEFAULT_CELL_SIZE, DEFAULT_CELL_SIZE / 2])(
    "matches RippleSim around obstacles with cells of %f m",
    async (cellSize) => {
      const pair = createPair(cellSize);
      pair.setObstacle(ringAt(70, 12));
      pair.addDrop(50, 30);
      pair.addDrop(70, 32);
      pair.run(20);
      expect(await pair.heightError()).toBeLessThan(1e-4);
    },
  );

  it("matches RippleSim after obstacles are replaced and removed", async () => {
    const pair = createPair();
    pair.setObstacle(ringAt(70, 12));
    pair.addDrop(45, 30);
    pair.run(10);
    pair.setObstacle(ringAt(60, 9));
    pair.addDrop(90, 40);
    pair.run(10);
    expect(await pair.heightError()).toBeLessThan(1e-4);
    pair.setObstacle(new Float64Array(gridWidth * gridHeight).fill(1e3));
    pair.run(10);
    expect(await pair.heightError()).toBeLessThan(1e-4);
  });
});
