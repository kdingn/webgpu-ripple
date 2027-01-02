import { describe, expect, it } from "vitest";
import {
  gridSpectralWeights,
  spectralWeightGrids,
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

describe("gridSpectralWeights", () => {
  const ratioAt = (cellsPerWave: number) => {
    const k = (2 * Math.PI) / (cellsPerWave * dx);
    return gridSpectralWeights(k, water, dt, dx).c / spectralWeights(k, water, dt).c;
  };

  it("removes waves of a few cells and keeps longer ones", () => {
    expect(ratioAt(2)).toBeLessThan(1e-3);
    expect(ratioAt(4)).toBeLessThan(0.9);
    expect(ratioAt(10)).toBeGreaterThan(0.999);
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

describe("spectralWeightGrids", () => {
  it("rejects a grid that is not a power of two", () => {
    expect(() => spectralWeightGrids(water, dt, dx, 12, 16)).toThrow();
  });
});
