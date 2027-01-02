import { buildEdgeDamping } from "../core/ewave.ts";
import { spectralWeightGrids } from "../core/kernels.ts";
import { EDGE_LAYER_WIDTH, TIME_STEP, WATER } from "../core/settings.ts";
import {
  createDispatch,
  createFilledBuffer,
  createPipeline,
  interleave,
  type EncodePass,
} from "./compute.ts";
import shaderSource from "./ewave.wgsl?raw";
import { createGpuFft2d } from "./fft.ts";

export interface GpuWaveOptions {
  /** 2 のべき乗 */
  gridWidth: number;
  /** 2 のべき乗 */
  gridHeight: number;
  /** [m] */
  cellSize: number;
  /** 各セルの (h, φ)。32 bit 浮動小数点数 */
  state: GPUBuffer;
}

export interface GpuWave {
  /** state を 1 ステップ進める。格子は周期境界になる */
  advance: EncodePass;
  /** state の外周に近い波を弱める */
  dampEdges: EncodePass;
}

export function createGpuWave(
  device: GPUDevice,
  { gridWidth, gridHeight, cellSize, state }: GpuWaveOptions,
): GpuWave {
  const createSpectrum = () =>
    device.createBuffer({ size: state.size, usage: GPUBufferUsage.STORAGE });
  const spectrum = createSpectrum();
  const nextSpectrum = createSpectrum();
  const grid = { width: gridWidth, height: gridHeight };
  const transform = createGpuFft2d(device, {
    ...grid,
    input: state,
    output: spectrum,
  });
  const transformBack = createGpuFft2d(device, {
    ...grid,
    input: nextSpectrum,
    output: state,
    inverse: true,
  });

  const { c, s, t } = spectralWeightGrids(
    WATER,
    TIME_STEP,
    cellSize,
    gridWidth,
    gridHeight,
  );
  const unused = new Float32Array(c.length);
  const weights = createFilledBuffer(device, interleave(c, s, t, unused));
  const edgeDamping = createFilledBuffer(
    device,
    Float32Array.from(
      buildEdgeDamping(
        TIME_STEP,
        gridWidth,
        gridHeight,
        EDGE_LAYER_WIDTH / cellSize,
      ),
    ),
  );

  const module = device.createShaderModule({ code: shaderSource });
  const createGridDispatch = (
    entryPoint: string,
    constants: Record<string, number>,
    buffers: Record<number, GPUBuffer>,
  ) =>
    createDispatch(
      device,
      createPipeline(device, module, entryPoint, constants),
      buffers,
      Math.ceil(gridWidth / 8),
      Math.ceil(gridHeight / 8),
    );
  const size = { GRID_WIDTH: gridWidth, GRID_HEIGHT: gridHeight };
  const advanceSpectrum = createGridDispatch("advanceSpectrum", size, {
    0: spectrum,
    1: nextSpectrum,
    2: weights,
  });
  const dampEdges = createGridDispatch("dampEdges", size, {
    3: state,
    4: edgeDamping,
  });

  return {
    advance(pass) {
      transform(pass);
      advanceSpectrum(pass);
      transformBack(pass);
    },
    dampEdges,
  };
}
