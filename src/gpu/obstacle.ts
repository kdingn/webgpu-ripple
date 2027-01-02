import type { Obstacle } from "../core/obstacle.ts";
import {
  createDispatch,
  createFilledBuffer,
  createPipeline,
  interleave,
  type EncodePass,
} from "./compute.ts";
import shaderSource from "./obstacle.wgsl?raw";

const TERM_BYTES = 32;

/** 波を 1 ステップ進める前に takeNear、後に addNear を呼ぶ */
export interface GpuObstacle {
  /** 障害物の近くの波を state から取り除く */
  takeNear: EncodePass;
  /** 取り除いた波を、障害物を通り抜けない更新で 1 ステップ進めて、state に足す */
  addNear: EncodePass;
  destroy(): void;
}

/** state は、格子の各セルの (h, φ)。返す関数で障害物を GPU に送る */
export function createObstacleLoader(
  device: GPUDevice,
  gridWidth: number,
  state: GPUBuffer,
): (obstacle: Obstacle) => GpuObstacle {
  const module = device.createShaderModule({ code: shaderSource });
  const size = { GRID_WIDTH: gridWidth };
  const takeNear = createPipeline(device, module, "takeNear", size);
  const addTerm = createPipeline(device, module, "addTerm");
  const addNear = createPipeline(device, module, "addNear", size);

  return (obstacle) => {
    const { box, series } = obstacle;
    const degree = series.c.length - 1;
    const createTermBuffer = () =>
      device.createBuffer({
        size: 8 * box.width * box.height,
        usage: GPUBufferUsage.STORAGE,
      });
    const termBuffers = [createTermBuffer(), createTermBuffer()];
    const sum = createTermBuffer();
    const cells = createFilledBuffer(
      device,
      interleave(
        obstacle.openingRight,
        obstacle.openingBelow,
        obstacle.inverseFraction,
        obstacle.nearShare,
      ),
    );
    const damping = createFilledBuffer(
      device,
      interleave(obstacle.nearDamping, obstacle.farDamping),
    );

    const stride = device.limits.minUniformBufferOffsetAlignment;
    const terms = createFilledBuffer(
      device,
      packTerms(obstacle, stride),
      GPUBufferUsage.UNIFORM,
    );
    const termAt = (j: number) => ({
      buffer: terms,
      offset: j * stride,
      size: TERM_BYTES,
    });

    const createBoxDispatch = (
      pipeline: GPUComputePipeline,
      resources: Record<number, GPUBuffer | GPUBufferBinding>,
    ) =>
      createDispatch(
        device,
        pipeline,
        resources,
        Math.ceil((box.width - 2) / 8),
        Math.ceil((box.height - 2) / 8),
      );
    const takeNearWaves = createBoxDispatch(takeNear, {
      0: termAt(0),
      1: state,
      2: cells,
      4: termBuffers[0],
      6: sum,
      7: termBuffers[1],
    });
    const addTerms = Array.from({ length: degree }, (_, n) =>
      createBoxDispatch(addTerm, {
        0: termAt(n + 1),
        2: cells,
        4: termBuffers[n % 2],
        5: termBuffers[(n + 1) % 2],
        6: sum,
      }),
    );
    const addNearWaves = createBoxDispatch(addNear, {
      0: termAt(0),
      1: state,
      3: damping,
      6: sum,
    });

    return {
      takeNear: takeNearWaves,
      addNear(pass) {
        for (const encode of [...addTerms, addNearWaves]) encode(pass);
      },
      destroy() {
        const buffers = [...termBuffers, sum, cells, damping, terms];
        for (const buffer of buffers) buffer.destroy();
      },
    };
  };
}

/** obstacle.wgsl の Term を、stride バイトごとに並べる */
function packTerms({ box, series }: Obstacle, stride: number): Uint32Array {
  const words = new Uint32Array((series.c.length * stride) / 4);
  series.c.forEach((c, j) => {
    const offset = words.byteOffset + j * stride;
    new Int32Array(words.buffer, offset, 2).set([box.left, box.top]);
    new Uint32Array(words.buffer, offset + 8, 2).set([box.width, box.height]);
    new Float32Array(words.buffer, offset + 16, 4).set([
      c,
      series.s[j],
      series.t[j],
      j === 1 ? 1 : 2,
    ]);
  });
  return words;
}
