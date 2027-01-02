import { describe, expect, it } from "vitest";
import { RippleSim } from "../src/core/rippleSim.ts";

const gridWidth = 256;
const gridHeight = 128;

function peakWhere(
  sim: RippleSim,
  isIncluded: (x: number, y: number) => boolean = () => true,
): number {
  return sim.heights.reduce(
    (peak, value, i) =>
      isIncluded(i % gridWidth, Math.floor(i / gridWidth))
        ? Math.max(peak, Math.abs(value))
        : peak,
    0,
  );
}

function run(sim: RippleSim, steps: number): void {
  for (let step = 0; step < steps; step++) sim.step();
}

/** 中心 (centerX, centerY)、外側の半径 20、厚さ 3 セルの輪までの距離 */
function ringAt(centerX: number, centerY: number): Float64Array {
  return Float64Array.from({ length: gridWidth * gridHeight }, (_, i) => {
    const x = i % gridWidth;
    const y = Math.floor(i / gridWidth);
    return Math.abs(Math.hypot(x - centerX, y - centerY) - 18.5) - 1.5;
  });
}

describe("RippleSim", () => {
  it("stays still without drops", () => {
    const sim = new RippleSim({ gridWidth, gridHeight });
    run(sim, 10);
    expect(peakWhere(sim)).toBe(0);
  });

  it("dents the surface where a drop lands", () => {
    const sim = new RippleSim({ gridWidth, gridHeight });
    sim.addDrop(100, 60, 2e-3);
    expect(sim.heights[60 * gridWidth + 100]).toBeCloseTo(-2e-3, 12);
    expect(peakWhere(sim, (x, y) => Math.hypot(x - 100, y - 60) > 9)).toBeLessThan(
      1e-9,
    );
  });

  it("calms down after the waves leave", () => {
    const sim = new RippleSim({ gridWidth, gridHeight });
    sim.addDrop(128, 64);
    run(sim, 600);
    expect(peakWhere(sim)).toBeLessThan(1e-6);
  });

  it("does not send waves to the opposite side from a drop near the edge", () => {
    // 端から 28 セルを画面の外に隠す想定で、見える範囲の上端に落とす
    const hidden = 28;
    const sim = new RippleSim({ gridWidth, gridHeight });
    sim.addDrop(128, hidden);
    run(sim, 15);
    const onOppositeSide = (_x: number, y: number) =>
      y >= gridHeight - hidden - 20 && y < gridHeight - hidden;
    expect(peakWhere(sim, onOppositeSide)).toBeLessThan(0.02 * peakWhere(sim));
  });

  it("blocks waves with the obstacle", () => {
    const ring = ringAt(128, 64);
    const open = new RippleSim({ gridWidth, gridHeight });
    const blocked = new RippleSim({
      gridWidth,
      gridHeight,
      obstacleDistance: ring,
    });
    for (const sim of [open, blocked]) {
      sim.addDrop(90, 64);
      run(sim, 40);
    }
    const insideRing = (x: number, y: number) =>
      Math.hypot(x - 128, y - 64) < 17;
    expect(peakWhere(blocked, insideRing)).toBeLessThan(
      0.1 * peakWhere(open, insideRing),
    );
  });

  it("does not dent the water behind the obstacle", () => {
    const sim = new RippleSim({
      gridWidth,
      gridHeight,
      obstacleDistance: ringAt(128, 64),
    });
    sim.addDrop(128 - 23, 64);
    expect(peakWhere(sim, (x, y) => Math.hypot(x - 128, y - 64) < 17)).toBe(0);
    expect(sim.heights[64 * gridWidth + 128 - 23]).toBeLessThan(0);
  });

  it("dents the water smoothly around the end of an obstacle", () => {
    // (128, 64) から上へ伸びる、斜めの薄い壁
    const wall = Float64Array.from({ length: gridWidth * gridHeight }, (_, i) => {
      const x = (i % gridWidth) - 128;
      const y = Math.floor(i / gridWidth) - 64;
      const along = 0.5 * x - 0.866 * y;
      const across = 0.866 * x + 0.5 * y;
      return Math.hypot(Math.min(0, along), across) - 1;
    });
    const steepest = (obstacleDistance?: Float64Array) => {
      const sim = new RippleSim({ gridWidth, gridHeight, obstacleDistance });
      sim.addDrop(125, 65);
      const { heights } = sim;
      // 壁の端より下では、壁の陰でも水がつながっている
      let steepest = 0;
      for (let i = 67 * gridWidth; i < 90 * gridWidth; i++) {
        steepest = Math.max(steepest, Math.abs(heights[i] - heights[i + 1]));
      }
      return steepest;
    };
    expect(steepest(wall)).toBeLessThan(1.5 * steepest());
  });

  it("keeps waves far away when the obstacle is replaced", () => {
    const sim = new RippleSim({
      gridWidth,
      gridHeight,
      obstacleDistance: ringAt(70, 64),
    });
    sim.addDrop(200, 64);
    run(sim, 10);
    const before = sim.heights.slice();
    sim.setObstacle(ringAt(100, 64));
    const change = sim.heights.map((value, i) => value - before[i]);
    const farPeak = change.reduce(
      (peak, value, i) =>
        i % gridWidth > 125 ? Math.max(peak, Math.abs(value)) : peak,
      0,
    );
    expect(farPeak).toBe(0);
  });

  it("does not blow up when the obstacle is replaced repeatedly", () => {
    const sim = new RippleSim({ gridWidth, gridHeight });
    for (let round = 0; round < 60; round++) {
      sim.addDrop(60 + 2 * round, 30);
      sim.setObstacle(ringAt(80 + ((round * 17) % 90), 64));
      run(sim, 5);
    }
    run(sim, 300);
    expect(peakWhere(sim)).toBeLessThan(1e-3);
  }, 60_000);
});
