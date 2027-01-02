import { create, globals } from "webgpu";

Object.assign(globalThis, globals);
// 途中で回収されないように、モジュールの変数で持っておく
const gpu = create([]);

/** テスト用の GPU。GitHub Actions のように GPU がない環境では undefined */
export async function requestTestDevice(): Promise<GPUDevice | undefined> {
  const adapter = await gpu.requestAdapter();
  return adapter?.requestDevice();
}

export function createStorageBuffer(
  device: GPUDevice,
  values: Float32Array<ArrayBuffer>,
): GPUBuffer {
  const buffer = device.createBuffer({
    size: values.byteLength,
    usage:
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
  });
  device.queue.writeBuffer(buffer, 0, values);
  return buffer;
}

export function run(
  device: GPUDevice,
  encodePass: (pass: GPUComputePassEncoder) => void,
): void {
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  encodePass(pass);
  pass.end();
  device.queue.submit([encoder.finish()]);
}

export async function readBuffer(
  device: GPUDevice,
  buffer: GPUBuffer,
): Promise<Float32Array> {
  const copy = device.createBuffer({
    size: buffer.size,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  const encoder = device.createCommandEncoder();
  encoder.copyBufferToBuffer(buffer, copy);
  device.queue.submit([encoder.finish()]);
  await copy.mapAsync(GPUMapMode.READ);
  const values = new Float32Array(copy.getMappedRange().slice(0));
  copy.destroy();
  return values;
}

/** 差の大きさの、expected の大きさに対する比 */
export function relativeError(
  actual: ArrayLike<number>,
  expected: ArrayLike<number>,
): number {
  if (actual.length !== expected.length) return Infinity;
  let squaredError = 0;
  let squaredSize = 0;
  for (let i = 0; i < expected.length; i++) {
    squaredError += (actual[i] - expected[i]) ** 2;
    squaredSize += expected[i] ** 2;
  }
  return Math.sqrt(squaredError / squaredSize);
}
