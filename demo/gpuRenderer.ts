import { PASSAGE } from "../src/core/obstacle.ts";
import type { GpuRippleSim } from "../src/gpu/rippleSim.ts";
import { GPU_CELL_SIZE, GPU_GRID_SIZE, GRID_SIZE } from "./grid.ts";
import shaderSource from "./gpuWater.wgsl?raw";
import { TextImage } from "./textImage.ts";
import type { MovingLetter } from "./textMotion.ts";

/** 真上から見た水面と、その上の文字を WebGPU で描く */
export class GpuRenderer {
  readonly #device: GPUDevice;
  readonly #context: GPUCanvasContext;
  readonly #sim: GpuRippleSim;
  readonly #pipeline: GPURenderPipeline;
  readonly #view: GPUBuffer;
  readonly #textImage = new TextImage();
  #textTexture: GPUTexture | undefined;
  #bindGroup: GPUBindGroup | undefined;
  #cellsPerPixel = 1;

  constructor(
    device: GPUDevice,
    context: GPUCanvasContext,
    sim: GpuRippleSim,
  ) {
    this.#device = device;
    this.#context = context;
    this.#sim = sim;
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format });
    const module = device.createShaderModule({ code: shaderSource });
    this.#pipeline = device.createRenderPipeline({
      layout: "auto",
      vertex: { module },
      fragment: {
        module,
        constants: {
          GRID_SIZE: GPU_GRID_SIZE,
          CELL_SIZE: GPU_CELL_SIZE,
          WATER: PASSAGE.water,
          RIGHT: PASSAGE.right,
          BELOW: PASSAGE.below,
        },
        targets: [{ format }],
      },
    });
    this.#view = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
  }

  /** cellsPerPixel は GRID_SIZE の格子でのセル数 */
  resize(width: number, height: number, cellsPerPixel: number): void {
    this.#context.canvas.width = width;
    this.#context.canvas.height = height;
    this.#textImage.resize(width, height);
    this.#cellsPerPixel = cellsPerPixel;

    this.#textTexture?.destroy();
    this.#textTexture = this.#device.createTexture({
      size: [width, height],
      format: "r8unorm",
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });
    const resources = [
      this.#view,
      this.#sim.previousState,
      this.#sim.state,
      this.#sim.passages,
      this.#textTexture,
    ];
    this.#bindGroup = this.#device.createBindGroup({
      layout: this.#pipeline.getBindGroupLayout(0),
      entries: resources.map((resource, binding) => ({ binding, resource })),
    });
  }

  /** 文字は画面の解像度で描き、縁を滑らかに保つ */
  drawText(letters: readonly MovingLetter[]): void {
    if (!this.#textTexture) return;
    this.#textImage.draw(letters, 1 / this.#cellsPerPixel);
    const { width, height } = this.#textTexture;
    this.#device.queue.copyExternalImageToTexture(
      { source: this.#textImage.canvas },
      { texture: this.#textTexture, premultipliedAlpha: true },
      [width, height],
    );
  }

  /** stepRatio は、最後のステップの前を 0、後を 1 とした、表示する時刻 */
  draw(stepRatio: number): void {
    const { width, height } = this.#context.canvas;
    const cellsPerPixel = (this.#cellsPerPixel * GPU_GRID_SIZE) / GRID_SIZE;
    this.#device.queue.writeBuffer(
      this.#view,
      0,
      new Float32Array([width, height, cellsPerPixel, stepRatio]),
    );
    const encoder = this.#device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.#context.getCurrentTexture(),
          loadOp: "clear",
          storeOp: "store",
        },
      ],
    });
    pass.setPipeline(this.#pipeline);
    pass.setBindGroup(0, this.#bindGroup);
    pass.draw(3);
    pass.end();
    this.#device.queue.submit([encoder.finish()]);
  }
}
