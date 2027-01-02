import { describe, expect, it } from "vitest";
import {
  buildEdgeDamping,
  dampEdges,
  stepWave,
  type WaveState,
} from "../src/core/ewave.ts";
import {
  shortWaveDamping,
  spectralWeightGrids,
  type WaterPhysics,
} from "../src/core/kernels.ts";

const water: WaterPhysics = {
  gravity: 9.81,
  surfaceTension: 7.3e-5,
  viscosity: 1.0e-6,
  depth: Infinity,
};
const dx = 2e-3;
const gridWidth = 32;
const gridHeight = 16;

function stateFrom(heightAt: (x: number, y: number) => number): WaveState {
  const h = new Float64Array(gridWidth * gridHeight);
  for (let y = 0; y < gridHeight; y++) {
    for (let x = 0; x < gridWidth; x++) {
      h[y * gridWidth + x] = heightAt(x, y);
    }
  }
  return { gridWidth, gridHeight, h, phi: new Float64Array(h.length) };
}

/** 静止した水面に置いたガウシアンの凹み */
function dropState(): WaveState {
  return stateFrom((x, y) => -Math.exp(-((x - 5) ** 2 + (y - 9) ** 2) / 4));
}

function advance(state: WaveState, dt: number, steps: number): WaveState {
  const weights = spectralWeightGrids(water, dt, dx, gridWidth, gridHeight);
  let current = state;
  for (let step = 0; step < steps; step++) current = stepWave(current, weights);
  return current;
}

function maxDifference(a: Float64Array, b: Float64Array): number {
  return a.reduce((max, value, i) => Math.max(max, Math.abs(value - b[i])), 0);
}

function sum(values: Float64Array): number {
  return values.reduce((total, value) => total + value, 0);
}

describe("stepWave", () => {
  it("matches the analytic standing wave", () => {
    // x 方向に 3 波長、y 方向に 2 波長
    const kx = (6 * Math.PI) / (gridWidth * dx);
    const ky = (4 * Math.PI) / (gridHeight * dx);
    const initial = stateFrom(
      (x, y) => Math.cos(kx * x * dx) * Math.cos(ky * y * dx),
    );
    const k = Math.hypot(kx, ky);
    const gamma = water.gravity + water.surfaceTension * k ** 2;
    const omega = Math.sqrt(k * gamma);

    const dt = 1 / 60;
    const steps = 20;
    const time = steps * dt;
    const damping =
      Math.exp(-2 * water.viscosity * k ** 2 * time) *
      shortWaveDamping(k, time, dx);
    const expectedH = initial.h.map(
      (value) => value * damping * Math.cos(omega * time),
    );
    const expectedPhi = initial.h.map(
      (value) => -value * damping * (gamma / omega) * Math.sin(omega * time),
    );

    const actual = advance(initial, dt, steps);
    expect(maxDifference(actual.h, expectedH)).toBeLessThan(1e-12);
    expect(maxDifference(actual.phi, expectedPhi)).toBeLessThan(1e-12);
  });

  it("gives the same result for one large step and many small steps", () => {
    const large = advance(dropState(), 1 / 10, 1);
    const small = advance(dropState(), 1 / 240, 24);
    expect(maxDifference(large.h, small.h)).toBeLessThan(1e-12);
    expect(maxDifference(large.phi, small.phi)).toBeLessThan(1e-12);
  });

  it("conserves the sum of h", () => {
    const initial = dropState();
    const final = advance(initial, 1 / 60, 100);
    expect(sum(final.h)).toBeCloseTo(sum(initial.h), 10);
  });

  it("does not blow up over 30 seconds", () => {
    const final = advance(dropState(), 1 / 60, 1800);
    expect(final.h.every((value) => Math.abs(value) <= 1)).toBe(true);
  });

  it("rejects weights built for another grid size", () => {
    const weights = spectralWeightGrids(water, 1 / 60, dx, 16, 16);
    expect(() => stepWave(dropState(), weights)).toThrow("stepWave");
  });
});

describe("dampEdges", () => {
  it("leaves the area inside the layer unchanged", () => {
    const damping = buildEdgeDamping(1 / 60, 32, 16, 4);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 32; x++) {
        const inLayer = x < 4 || x >= 28 || y < 4 || y >= 12;
        expect(damping[y * 32 + x] < 1).toBe(inLayer);
      }
    }
  });

  it("lets waves leave through the edges", () => {
    const size = 128;
    const cell = 5e-3;
    const dt = 1 / 60;
    const weights = spectralWeightGrids(water, dt, cell, size, size);
    const damping = buildEdgeDamping(dt, size, size, 20);
    const h = Float64Array.from({ length: size * size }, (_, i) => {
      const x = (i % size) - size / 2;
      const y = Math.floor(i / size) - size / 2;
      return -Math.exp(-(x ** 2 + y ** 2) / 4);
    });
    const start = {
      gridWidth: size,
      gridHeight: size,
      h,
      phi: new Float64Array(h.length),
    };

    let open: WaveState = start;
    let periodic: WaveState = start;
    for (let step = 0; step < 300; step++) {
      open = stepWave(open, weights);
      dampEdges(open, damping);
      periodic = stepWave(periodic, weights);
    }
    const peak = (state: WaveState) =>
      state.h.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
    expect(peak(open)).toBeLessThan(1e-3);
    expect(peak(open)).toBeLessThan(peak(periodic) / 20);
  });
});
