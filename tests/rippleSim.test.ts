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
    // 中心 (128, 64)、外側の半径 20、厚さ 3 セルの輪
    const ring = Float64Array.from(
      { length: gridWidth * gridHeight },
      (_, i) => {
        const x = i % gridWidth;
        const y = Math.floor(i / gridWidth);
        return Math.abs(Math.hypot(x - 128, y - 64) - 18.5) - 1.5;
      },
    );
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
});
