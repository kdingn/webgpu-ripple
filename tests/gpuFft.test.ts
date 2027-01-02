import { afterAll, describe, expect, it } from "vitest";
import { fft2d } from "../src/core/fft.ts";
import { interleave } from "../src/gpu/compute.ts";
import { createGpuFft2d } from "../src/gpu/fft.ts";
import {
  createStorageBuffer,
  readBuffer,
  relativeError,
  requestTestDevice,
  run,
} from "./gpuDevice.ts";

const device = await requestTestDevice();

/** 決まった波を重ねた、周期も対称性もない入力 */
function testSignal(length: number) {
  const re = Float64Array.from({ length }, (_, i) => Math.sin(i * i * 0.37));
  const im = Float64Array.from({ length }, (_, i) => Math.cos(i * i * 0.53));
  return { re, im };
}

describe.skipIf(!device)("createGpuFft2d", () => {
  const gpu = device!;
  afterAll(() => gpu.destroy());

  it.each([
    [2, 2, false],
    [8, 4, false],
    [64, 128, true],
    [256, 256, false],
    [256, 256, true],
  ])("matches fft2d on a %i x %i grid (inverse: %s)", async (width, height, inverse) => {
    const { re, im } = testSignal(width * height);
    const input = createStorageBuffer(gpu, interleave(re, im));
    const output = createStorageBuffer(gpu, new Float32Array(2 * re.length));

    const transform = createGpuFft2d(gpu, { width, height, input, output, inverse });
    run(gpu, transform);
    const actual = await readBuffer(gpu, output);

    fft2d(re, im, width, height, inverse);
    expect(relativeError(actual, interleave(re, im))).toBeLessThan(1e-6);
  });

  it("returns the input after forward then inverse in the same buffer", async () => {
    const { re, im } = testSignal(32 * 16);
    const original = interleave(re, im);
    const buffer = createStorageBuffer(gpu, original);
    const grid = { width: 32, height: 16, input: buffer, output: buffer };

    const forward = createGpuFft2d(gpu, grid);
    const inverse = createGpuFft2d(gpu, { ...grid, inverse: true });
    run(gpu, forward);
    run(gpu, inverse);
    const actual = await readBuffer(gpu, buffer);

    expect(relativeError(actual, original)).toBeLessThan(1e-6);
  });

  it.each([
    [3, 4],
    [4, 1],
    [8, 8],
  ])("rejects a %i x %i grid for a buffer of 16 values", (width, height) => {
    const buffer = createStorageBuffer(gpu, new Float32Array(32));
    expect(() =>
      createGpuFft2d(gpu, { width, height, input: buffer, output: buffer }),
    ).toThrow("createGpuFft2d");
  });
});
