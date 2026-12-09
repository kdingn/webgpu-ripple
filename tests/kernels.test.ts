import { describe, expect, it } from "vitest";
import {
  buildKernels,
  cropAroundOrigin,
  nextPowerOfTwo,
  realSpaceWeights,
  spectralWeights,
  wavenumberAt,
  type WaterPhysics,
} from "../src/core/kernels.ts";

const water: WaterPhysics = {
  gravity: 9.81,
  surfaceTension: 7.3e-5,
  viscosity: 1.0e-6,
  depth: Infinity,
};
const dt = 1 / 60;
const dx = 1e-3;

function sum(values: Float64Array): number {
  return values.reduce((total, value) => total + value, 0);
}

describe("spectralWeights", () => {
  it("uses the limits at k = 0", () => {
    expect(spectralWeights(0, water, dt)).toEqual({
      c: 1,
      s: 0,
      t: water.gravity * dt,
    });
  });

  it("approaches the k = 0 limits continuously", () => {
    const nearZero = spectralWeights(1e-6, water, dt);
    expect(nearZero.c).toBeCloseTo(1, 6);
    expect(nearZero.s).toBeCloseTo(0, 6);
    expect(nearZero.t).toBeCloseTo(water.gravity * dt, 6);
  });

  it("matches deep-water gravity waves without surface tension or viscosity", () => {
    const gravityOnly = { ...water, surfaceTension: 0, viscosity: 0 };
    const k = 100;
    const omega = Math.sqrt(water.gravity * k);
    const weights = spectralWeights(k, gravityOnly, dt);
    expect(weights.c).toBeCloseTo(Math.cos(omega * dt), 12);
    expect(weights.s).toBeCloseTo((k / omega) * Math.sin(omega * dt), 12);
    expect(weights.t).toBeCloseTo((water.gravity / omega) * Math.sin(omega * dt), 12);
  });

  it("damps every weight by exp(-2 nu k^2 dt)", () => {
    const k = 2000;
    const inviscid = spectralWeights(k, { ...water, viscosity: 0 }, dt);
    const viscous = spectralWeights(k, water, dt);
    const damping = Math.exp(-2 * water.viscosity * k * k * dt);
    expect(viscous.c).toBeCloseTo(inviscid.c * damping, 12);
    expect(viscous.s).toBeCloseTo(inviscid.s * damping, 12);
    expect(viscous.t).toBeCloseTo(inviscid.t * damping, 12);
  });
});

describe("wavenumberAt", () => {
  it("maps the upper half of the indices to negative wavenumbers", () => {
    const unit = (2 * Math.PI) / (4 * dx);
    expect([0, 1, 2, 3].map((kIndex) => wavenumberAt(kIndex, 4, dx))).toEqual([
      0,
      unit,
      -2 * unit,
      -unit,
    ]);
  });
});

describe("nextPowerOfTwo", () => {
  it.each([
    [1, 1],
    [2, 2],
    [3, 4],
    [455, 512],
    [512, 512],
  ])("rounds %i up to %i", (n, expected) => {
    expect(nextPowerOfTwo(n)).toBe(expected);
  });
});

describe("realSpaceWeights", () => {
  const fftWidth = 32;
  const fftHeight = 16;
  const grids = realSpaceWeights(water, dt, dx, fftWidth, fftHeight);

  it("sums to the k = 0 weights over the whole grid", () => {
    expect(sum(grids.c)).toBeCloseTo(1, 10);
    expect(sum(grids.s)).toBeCloseTo(0, 10);
    expect(sum(grids.t)).toBeCloseTo(water.gravity * dt, 10);
  });

  it("is symmetric under negating the offset", () => {
    for (const grid of [grids.c, grids.s, grids.t]) {
      for (let y = 0; y < fftHeight; y++) {
        for (let x = 0; x < fftWidth; x++) {
          const mirrored = ((fftHeight - y) % fftHeight) * fftWidth + ((fftWidth - x) % fftWidth);
          expect(grid[y * fftWidth + x]).toBeCloseTo(grid[mirrored], 12);
        }
      }
    }
  });

  it("rejects a grid that is not a power of two", () => {
    expect(() => realSpaceWeights(water, dt, dx, 12, 16)).toThrow();
  });
});

describe("cropAroundOrigin", () => {
  const fftWidth = 8;
  const fftHeight = 4;
  const grid = Float64Array.from({ length: fftWidth * fftHeight }, (_, i) => i);

  it("puts the origin at the centre and wraps negative offsets", () => {
    const cropped = cropAroundOrigin(grid, fftWidth, fftHeight, 3);
    const at = (offsetX: number, offsetY: number) => cropped[(offsetY + 1) * 3 + (offsetX + 1)];
    expect(at(0, 0)).toBe(grid[0]);
    expect(at(1, 0)).toBe(grid[1]);
    expect(at(-1, 0)).toBe(grid[fftWidth - 1]);
    expect(at(0, -1)).toBe(grid[(fftHeight - 1) * fftWidth]);
    expect(at(-1, -1)).toBe(grid[(fftHeight - 1) * fftWidth + fftWidth - 1]);
  });

  it.each([2, 0, 5])("rejects size %i", (size) => {
    expect(() => cropAroundOrigin(grid, fftWidth, fftHeight, size)).toThrow();
  });
});

describe("buildKernels", () => {
  it("returns N x N weights that are symmetric about the centre", () => {
    const size = 5;
    const kernels = buildKernels(water, dt, dx, 30, 20, size);
    expect(kernels.size).toBe(size);
    for (const weights of [kernels.c, kernels.s, kernels.t]) {
      expect(weights.length).toBe(size * size);
      for (let i = 0; i < size * size; i++) {
        expect(weights[i]).toBeCloseTo(weights[size * size - 1 - i], 12);
      }
    }
  });
});
