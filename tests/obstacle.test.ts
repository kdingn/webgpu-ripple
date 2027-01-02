import { describe, expect, it } from "vitest";
import { stepWave, type WaveState } from "../src/core/ewave.ts";
import { spectralWeightGrids, type WaterPhysics } from "../src/core/kernels.ts";
import {
  applyObstacle,
  createObstacle,
  fillObstacle,
} from "../src/core/obstacle.ts";

const water: WaterPhysics = {
  gravity: 9.81,
  surfaceTension: 7.3e-5,
  viscosity: 1.0e-6,
  depth: Infinity,
};
const dt = 1 / 60;
const dx = 1.2 / 256;
const size = 128;
const weights = spectralWeightGrids(water, dt, dx, size, size);

type CellFunction = (x: number, y: number) => number;

function gridFrom(valueAt: CellFunction): Float64Array {
  return Float64Array.from({ length: size * size }, (_, i) =>
    valueAt(i % size, Math.floor(i / size)),
  );
}

/** 静止した水面に置いた、深さ 1 のガウシアンの凹み */
function dropsAt(...centers: [number, number][]): WaveState {
  const h = gridFrom((x, y) =>
    centers.reduce(
      (sum, [cx, cy]) => sum - Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / 4.5),
      0,
    ),
  );
  return {
    gridWidth: size,
    gridHeight: size,
    h,
    phi: new Float64Array(h.length),
  };
}

function advance(
  state: WaveState,
  steps: number,
  distance?: CellFunction,
  edgeDampingRate?: number,
): WaveState {
  const obstacle =
    distance &&
    createObstacle(
      gridFrom(distance),
      water,
      dt,
      dx,
      size,
      size,
      edgeDampingRate,
    );
  let current = state;
  if (obstacle) fillObstacle(current, obstacle);
  for (let step = 0; step < steps; step++) {
    const next = stepWave(current, weights);
    if (obstacle) applyObstacle(current, next, obstacle);
    current = next;
  }
  return current;
}

function peakWhere(
  values: Float64Array,
  isIncluded: (x: number, y: number) => boolean,
): number {
  return values.reduce(
    (peak, value, i) =>
      isIncluded(i % size, Math.floor(i / size))
        ? Math.max(peak, Math.abs(value))
        : peak,
    0,
  );
}

/** 中心 (64, 64)、外側の半径 20、厚さ 3 セルの輪 */
const ring: CellFunction = (x, y) =>
  Math.abs(Math.hypot(x - 64, y - 64) - 18.5) - 1.5;
const insideRing = (x: number, y: number) => Math.hypot(x - 64, y - 64) < 17;
const outsideRing = (x: number, y: number) => Math.hypot(x - 64, y - 64) > 20;

describe("applyObstacle", () => {
  it("reflects waves without inverting them", () => {
    // 壁は x < 39.5。反射波は、壁の反対側の同じ距離に落とした水滴の波と一致する
    const wall: CellFunction = (x) => x - 39.5;
    const steps = 24;
    const actual = advance(dropsAt([55, 64]), steps, wall, 0);
    const expected = advance(dropsAt([55, 64], [24, 64]), steps);
    const incoming = advance(dropsAt([55, 64]), steps);

    const nearWall = (x: number, y: number) =>
      x >= 40 && x < 70 && y >= 40 && y < 88;
    const error = actual.h.map((value, i) => value - expected.h[i]);
    const reflected = expected.h.map((value, i) => value - incoming.h[i]);
    expect(peakWhere(error, nearWall)).toBeLessThan(
      0.15 * peakWhere(reflected, nearWall),
    );
  });

  it("reflects waves smoothly from a slanted wall", () => {
    const [normalX, normalY] = [Math.cos(0.5), Math.sin(0.5)];
    const wall: CellFunction = (x, y) =>
      (x - 50) * normalX + (y - 50) * normalY;
    const drop: [number, number] = [50 + 12 * normalX, 50 + 12 * normalY];
    const mirrored: [number, number] = [50 - 12 * normalX, 50 - 12 * normalY];
    const actual = advance(dropsAt(drop), 24, wall, 0);
    const expected = advance(dropsAt(drop, mirrored), 24);

    const nearWall = (x: number, y: number) =>
      wall(x, y) >= 0 && wall(x, y) < 6 && Math.hypot(x - 50, y - 50) < 25;
    const error = actual.h.map((value, i) => value - expected.h[i]);
    expect(peakWhere(error, nearWall)).toBeLessThan(
      0.25 * peakWhere(expected.h, nearWall),
    );
  });

  it("keeps waves from passing through a thin wall", () => {
    const peakInside = (distance?: CellFunction) => {
      let state = dropsAt([64, 36]);
      let peak = 0;
      for (let round = 0; round < 12; round++) {
        state = advance(state, 5, distance, 0);
        peak = Math.max(peak, peakWhere(state.h, insideRing));
      }
      return peak;
    };
    expect(peakInside(ring)).toBeLessThan(0.1 * peakInside());
  });

  it("does not change waves far from the obstacle", () => {
    const start = dropsAt([64, 20]);
    const disc: CellFunction = (x, y) => Math.hypot(x - 64, y - 64) - 10;
    const obstacle = createObstacle(gridFrom(disc), water, dt, dx, size, size);
    const expected = stepWave(start, weights);
    const actual = stepWave(start, weights);
    applyObstacle(start, actual, obstacle);
    const error = actual.h.map((value, i) => value - expected.h[i]);
    expect(peakWhere(error, (x, y) => disc(x, y) >= 14)).toBe(0);
  });

  it("does not blow up over 30 seconds", () => {
    const final = advance(dropsAt([64, 30], [64, 64], [90, 70]), 1800, ring, 0);
    const isWater = (x: number, y: number) =>
      insideRing(x, y) || outsideRing(x, y);
    expect(peakWhere(final.h, isWater)).toBeLessThan(1);
  }, 60_000);

  it("calms the water inside a closed obstacle", () => {
    const damped = advance(dropsAt([64, 64]), 300, ring);
    const undamped = advance(dropsAt([64, 64]), 300, ring, 0);
    expect(peakWhere(damped.h, insideRing)).toBeLessThan(
      0.5 * peakWhere(undamped.h, insideRing),
    );
  });

  it("rejects a distance grid of another size", () => {
    expect(() =>
      createObstacle(new Float64Array(16), water, dt, dx, size, size),
    ).toThrow("createObstacle");
  });
});
