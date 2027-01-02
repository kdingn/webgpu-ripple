import { isPowerOfTwo } from "../core/fft.ts";
import {
  createDispatch,
  createFilledBuffer,
  createPipeline,
  interleave,
  type EncodePass,
} from "./compute.ts";
import shaderSource from "./fft.wgsl?raw";

const BYTES_PER_COMPLEX = 8;

export interface GpuFft2dOptions {
  /** 2 のべき乗 */
  width: number;
  /** 2 のべき乗 */
  height: number;
  /** width * height 個の複素数。1 つの値は 32 bit 浮動小数点数の (実部, 虚部) */
  input: GPUBuffer;
  /** input と同じ形式。input と同じバッファでもよい */
  output: GPUBuffer;
  inverse?: boolean;
}

/** input の 2 次元 FFT を output に書く計算を準備し、その計算を pass に積む関数を返す */
export function createGpuFft2d(
  device: GPUDevice,
  { width, height, input, output, inverse = false }: GpuFft2dOptions,
): EncodePass {
  const { maxComputeWorkgroupStorageSize } = device.limits;
  const maxLength = maxComputeWorkgroupStorageSize / BYTES_PER_COMPLEX;
  for (const length of [width, height]) {
    if (!isPowerOfTwo(length) || length < 2 || length > maxLength) {
      throw new Error(
        `createGpuFft2d: width and height must be powers of two from 2 to ${maxLength}, got ${width} x ${height}`,
      );
    }
  }
  const size = width * height * BYTES_PER_COMPLEX;
  if (input.size !== size || output.size !== size) {
    throw new Error(
      `createGpuFft2d: buffers must have ${size} bytes, got ${input.size} and ${output.size}`,
    );
  }

  const module = device.createShaderModule({ code: shaderSource });
  const transposed = device.createBuffer({
    size,
    usage: GPUBufferUsage.STORAGE,
  });

  /** 長さ length の行を lineCount 本変換し、転置して書き出す */
  const createLinePass = (
    length: number,
    lineCount: number,
    from: GPUBuffer,
    to: GPUBuffer,
  ) => {
    const { maxComputeInvocationsPerWorkgroup, maxComputeWorkgroupSizeX } =
      device.limits;
    const pipeline = createPipeline(device, module, "transformLine", {
      LENGTH: length,
      LINE_COUNT: lineCount,
      WORKERS: Math.min(
        length / 2,
        maxComputeInvocationsPerWorkgroup,
        maxComputeWorkgroupSizeX,
      ),
      IS_INVERSE: Number(inverse),
    });
    const buffers = { 0: from, 1: to, 2: createTrigTable(device, length) };
    return createDispatch(device, pipeline, buffers, lineCount);
  };

  const transformRows = createLinePass(width, height, input, transposed);
  const transformColumns = createLinePass(height, width, transposed, output);
  return (pass) => {
    transformRows(pass);
    transformColumns(pass);
  };
}

/** WGSL の cos と sin は誤差が大きいので、表を作って渡す */
function createTrigTable(device: GPUDevice, length: number): GPUBuffer {
  const angles = Array.from(
    { length: length / 2 },
    (_, i) => (2 * Math.PI * i) / length,
  );
  return createFilledBuffer(
    device,
    interleave(angles.map(Math.cos), angles.map(Math.sin)),
  );
}
