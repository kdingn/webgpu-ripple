import { describe, expect, it } from "vitest";
import { fft, fft2d } from "../src/core/fft.ts";

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32 - 0.5;
  };
}

function randomArray(length: number, random: () => number): Float64Array {
  return Float64Array.from({ length }, random);
}

function naiveDft2d(re: Float64Array, im: Float64Array, width: number, height: number) {
  const outRe = new Float64Array(width * height);
  const outIm = new Float64Array(width * height);
  for (let v = 0; v < height; v++) {
    for (let u = 0; u < width; u++) {
      let sumRe = 0;
      let sumIm = 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const angle = -2 * Math.PI * ((u * x) / width + (v * y) / height);
          const i = y * width + x;
          sumRe += re[i] * Math.cos(angle) - im[i] * Math.sin(angle);
          sumIm += re[i] * Math.sin(angle) + im[i] * Math.cos(angle);
        }
      }
      outRe[v * width + u] = sumRe;
      outIm[v * width + u] = sumIm;
    }
  }
  return { re: outRe, im: outIm };
}

function expectClose(actual: Float64Array, expected: Float64Array) {
  expect(actual.length).toBe(expected.length);
  for (let i = 0; i < actual.length; i++) {
    expect(actual[i]).toBeCloseTo(expected[i], 10);
  }
}

describe("fft", () => {
  it.each([1, 2, 8, 64])("matches the naive DFT for length %i", (n) => {
    const random = seededRandom(n);
    const re = randomArray(n, random);
    const im = randomArray(n, random);
    const expected = naiveDft2d(re, im, n, 1);

    fft(re, im);

    expectClose(re, expected.re);
    expectClose(im, expected.im);
  });

  it("returns the input after forward then inverse", () => {
    const random = seededRandom(1);
    const re = randomArray(32, random);
    const im = randomArray(32, random);
    const originalRe = re.slice();
    const originalIm = im.slice();

    fft(re, im);
    fft(re, im, true);

    expectClose(re, originalRe);
    expectClose(im, originalIm);
  });

  it("rejects a length that is not a power of two", () => {
    expect(() => fft(new Float64Array(6), new Float64Array(6))).toThrow();
  });
});

describe("fft2d", () => {
  it("matches the naive DFT on a non-square grid", () => {
    const width = 8;
    const height = 4;
    const random = seededRandom(2);
    const re = randomArray(width * height, random);
    const im = randomArray(width * height, random);
    const expected = naiveDft2d(re, im, width, height);

    fft2d(re, im, width, height);

    expectClose(re, expected.re);
    expectClose(im, expected.im);
  });

  it("returns the input after forward then inverse", () => {
    const width = 16;
    const height = 8;
    const random = seededRandom(3);
    const re = randomArray(width * height, random);
    const im = randomArray(width * height, random);
    const originalRe = re.slice();
    const originalIm = im.slice();

    fft2d(re, im, width, height);
    fft2d(re, im, width, height, true);

    expectClose(re, originalRe);
    expectClose(im, originalIm);
  });

  it("rejects arrays whose length is not width * height", () => {
    expect(() => fft2d(new Float64Array(8), new Float64Array(8), 4, 4)).toThrow();
  });

  it.each([
    [3, 4],
    [4, 3],
  ])("rejects a %i x %i grid without modifying the input", (width, height) => {
    const random = seededRandom(4);
    const re = randomArray(width * height, random);
    const im = randomArray(width * height, random);
    const originalRe = re.slice();
    const originalIm = im.slice();

    expect(() => fft2d(re, im, width, height)).toThrow("fft2d");

    expect(re).toEqual(originalRe);
    expect(im).toEqual(originalIm);
  });
});
