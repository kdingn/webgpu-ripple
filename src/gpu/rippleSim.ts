import { createDent, dentSize } from "../core/drop.ts";
import { OPEN_WATER, type Obstacle } from "../core/obstacle.ts";
import { DEFAULT_CELL_SIZE, DROP_RADIUS } from "../core/settings.ts";
import { createDispatch, createPipeline, type EncodePass } from "./compute.ts";
import dropSource from "./drop.wgsl?raw";
import { createGpuWave, type GpuWave } from "./ewave.ts";
import { createObstacleLoader, type GpuObstacle } from "./obstacle.ts";

/** drop.wgsl の Area の大きさ */
const AREA_BYTES = 16;

export interface GpuRippleSimOptions {
  /** 2 のべき乗 */
  gridWidth: number;
  /** 2 のべき乗 */
  gridHeight: number;
  /** セルの大きさ [m] */
  cellSize?: number;
}

/**
 * RippleSim と同じ計算を WebGPU で行う。結果は GPU のバッファに残るので、そのまま描画に使える。
 * 位置はすべてセル単位で、(0, 0) が左上のセルの中心。
 */
export class GpuRippleSim {
  /** 各セルの (h, φ)。h は水面の高さ [m]、φ は水面での速度ポテンシャル [m²/s] */
  readonly state: GPUBuffer;
  /** 最後の step の前の state。step の間を補間して描くために使う */
  readonly previousState: GPUBuffer;
  /** 各セルで水がつながっている向き。1 つの値は 32 bit 整数で、意味は Obstacle.passages と同じ */
  readonly passages: GPUBuffer;
  readonly #device: GPUDevice;
  readonly #dropRadius: number;
  readonly #wave: GpuWave;
  readonly #loadObstacle: (obstacle: Obstacle) => GpuObstacle;
  readonly #dentArea: GPUBuffer;
  readonly #dentHeights: GPUBuffer;
  readonly #addDent: EncodePass;
  #obstacle: Obstacle | undefined;
  #gpuObstacle: GpuObstacle | undefined;

  constructor(
    device: GPUDevice,
    { gridWidth, gridHeight, cellSize = DEFAULT_CELL_SIZE }: GpuRippleSimOptions,
  ) {
    this.#device = device;
    this.#dropRadius = DROP_RADIUS / cellSize;
    const cellCount = gridWidth * gridHeight;
    const createState = () =>
      device.createBuffer({
        size: 8 * cellCount,
        usage:
          GPUBufferUsage.STORAGE |
          GPUBufferUsage.COPY_SRC |
          GPUBufferUsage.COPY_DST,
      });
    this.state = createState();
    this.previousState = createState();
    this.#wave = createGpuWave(device, {
      gridWidth,
      gridHeight,
      cellSize,
      state: this.state,
    });
    this.#loadObstacle = createObstacleLoader(device, gridWidth, this.state);

    this.passages = device.createBuffer({
      size: 4 * cellCount,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.#writePassages(new Uint8Array(cellCount).fill(OPEN_WATER));

    const size = dentSize(this.#dropRadius);
    this.#dentArea = device.createBuffer({
      size: AREA_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.#dentHeights = device.createBuffer({
      size: 4 * size ** 2,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    const dropModule = device.createShaderModule({ code: dropSource });
    const groups = Math.ceil(size / 8);
    this.#addDent = createDispatch(
      device,
      createPipeline(device, dropModule, "addDent", {
        GRID_WIDTH: gridWidth,
        GRID_HEIGHT: gridHeight,
      }),
      { 0: this.#dentArea, 1: this.#dentHeights, 2: this.state },
      groups,
      groups,
    );
  }

  /** 波を残したまま、障害物を置き換える。obstacle は同じ格子の createWaterObstacle の結果 */
  setObstacle(obstacle: Obstacle): void {
    this.#gpuObstacle?.destroy();
    // 障害物が 1 つもないと、計算する範囲もない
    this.#gpuObstacle =
      obstacle.box.width > 0 ? this.#loadObstacle(obstacle) : undefined;
    this.#obstacle = obstacle;
    this.#writePassages(obstacle.passages);
  }

  /** (x, y) の水面を depth [m] だけ凹ませる。障害物の向こう側は凹ませない */
  addDrop(x: number, y: number, depth = 1e-3): void {
    const { left, top, size, heights } = createDent(
      x,
      y,
      this.#dropRadius,
      depth,
      this.#obstacle,
    );
    const { queue } = this.#device;
    queue.writeBuffer(this.#dentArea, 0, new Int32Array([left, top, size]));
    queue.writeBuffer(this.#dentHeights, 0, Float32Array.from(heights));
    this.#submit(this.#addDent);
  }

  /** TIME_STEP だけ進める */
  step(): void {
    const encoder = this.#device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.state, this.previousState);
    const pass = encoder.beginComputePass();
    this.#gpuObstacle?.takeNear(pass);
    this.#wave.advance(pass);
    this.#gpuObstacle?.addNear(pass);
    this.#wave.dampEdges(pass);
    pass.end();
    this.#device.queue.submit([encoder.finish()]);
  }

  #writePassages(passages: Uint8Array): void {
    this.#device.queue.writeBuffer(
      this.passages,
      0,
      Uint32Array.from(passages),
    );
  }

  #submit(encodePass: EncodePass): void {
    const encoder = this.#device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    encodePass(pass);
    pass.end();
    this.#device.queue.submit([encoder.finish()]);
  }
}
