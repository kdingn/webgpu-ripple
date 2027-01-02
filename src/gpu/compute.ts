export type EncodePass = (pass: GPUComputePassEncoder) => void;

/** 1 つの計算を準備し、それを pass に積む関数を返す。resources は binding の番号ごとのバッファ */
export function createDispatch(
  device: GPUDevice,
  pipeline: GPUComputePipeline,
  resources: Record<number, GPUBuffer | GPUBufferBinding>,
  countX: number,
  countY = 1,
): EncodePass {
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: Object.entries(resources).map(([binding, resource]) => ({
      binding: Number(binding),
      resource,
    })),
  });
  return (pass) => {
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(countX, countY);
  };
}

export function createPipeline(
  device: GPUDevice,
  module: GPUShaderModule,
  entryPoint: string,
  constants: Record<string, number> = {},
): GPUComputePipeline {
  return device.createComputePipeline({
    layout: "auto",
    compute: { module, entryPoint, constants },
  });
}

/** values を書き込んだバッファを作る */
export function createFilledBuffer(
  device: GPUDevice,
  values: Float32Array | Uint32Array | Int32Array,
  usage = GPUBufferUsage.STORAGE,
): GPUBuffer {
  const buffer = device.createBuffer({
    size: values.byteLength,
    usage,
    mappedAtCreation: true,
  });
  const bytes = new Uint8Array(buffer.getMappedRange());
  bytes.set(new Uint8Array(values.buffer, values.byteOffset, values.byteLength));
  buffer.unmap();
  return buffer;
}

/** 同じ長さの配列を、要素ごとに交互に並べる */
export function interleave(
  ...arrays: ArrayLike<number>[]
): Float32Array<ArrayBuffer> {
  const values = new Float32Array(arrays.length * arrays[0].length);
  arrays.forEach((array, offset) => {
    for (let i = 0; i < array.length; i++) {
      values[i * arrays.length + offset] = array[i];
    }
  });
  return values;
}
