import { OPEN_WATER } from "../src/core/obstacle.ts";
import { TIME_STEP } from "../src/core/settings.ts";
import { GRID_SIZE } from "./grid.ts";
import { LatestWorker } from "./latestWorker.ts";
import type { Drop } from "./scene.ts";
import type { StepRequest, StepResult } from "./simWorker.ts";
import type { TextLayout } from "./textLayout.ts";
import type { TextRequest } from "./textWorker.ts";

/** 表示より先に計算しておくステップ数の目安 */
const TARGET_LEAD = 2;
/** 表示より先に計算しておくステップ数の上限 */
const MAX_LEAD = 3;

/** 障害物のある水面。どちらも GRID_SIZE の格子の各セルの値 */
export interface WaterSurface {
  /** [m] */
  heights: Float32Array;
  /** 水がつながっている向き。Obstacle.passages と同じ形式 */
  passages: Uint8Array;
}

interface Snapshot extends WaterSurface {
  time: number;
}

/**
 * 別スレッドで波を計算し、表示する時刻の水面を前後の計算結果から補間する。
 * 計算が実時間に間に合わないときは、一定の速さでゆっくり進める。
 */
export class Playback {
  readonly #worker = new Worker(new URL("./simWorker.ts", import.meta.url), {
    type: "module",
  });
  /** 文字の形の計算には時間がかかるので、波の計算を止めないように分ける */
  readonly #textWorker = new LatestWorker<TextRequest, Float64Array>(
    new Worker(new URL("./textWorker.ts", import.meta.url), { type: "module" }),
    (distance) => {
      this.#newDistance = distance;
    },
  );
  /** 表示する水面 */
  readonly #heights: Float32Array;
  /** 表示する時刻の直前から、計算済みの最後までの水面 */
  readonly #snapshots: Snapshot[];
  #displayTime = 0;
  #drops: Drop[] = [];
  #newDistance: Float64Array | undefined;
  #isStepping = false;
  #isCalm = true;
  #stepDuration = TIME_STEP;

  constructor() {
    this.#heights = new Float32Array(GRID_SIZE ** 2);
    this.#snapshots = [
      {
        time: 0,
        heights: this.#heights.slice(),
        passages: new Uint8Array(GRID_SIZE ** 2).fill(OPEN_WATER),
      },
    ];
    this.#worker.onmessage = ({ data }: MessageEvent<StepResult>) =>
      this.#receive(data);
  }

  addDrop(drop: Drop): void {
    this.#drops.push(drop);
  }

  setText(text: string, layout: TextLayout): void {
    this.#textWorker.post({ text, layout });
  }

  /** 表示を elapsed 秒進め、そのときの水面を返す。heights の配列は使い回す */
  advance(elapsed: number): WaterSurface {
    this.#requestStep();

    // 計算が追いつく速さで進め、先に計算した分が増減したら少しだけ調整する
    const sustainableSpeed = TIME_STEP / this.#stepDuration;
    const adjustment = 1 + 0.15 * (this.#lead - TARGET_LEAD);
    const speed = Math.min(1, sustainableSpeed * adjustment);
    this.#displayTime = Math.min(
      this.#latest.time,
      this.#displayTime + elapsed * speed,
    );
    this.#interpolate();
    return {
      heights: this.#heights,
      passages: this.#snapshots[0].passages,
    };
  }

  get #latest(): Snapshot {
    return this.#snapshots[this.#snapshots.length - 1];
  }

  /** 表示より先に計算してあるステップ数 */
  get #lead(): number {
    return (this.#latest.time - this.#displayTime) / TIME_STEP;
  }

  #requestStep(): void {
    const hasWork =
      !this.#isCalm ||
      this.#drops.length > 0 ||
      this.#newDistance !== undefined;
    if (!hasWork || this.#isStepping || this.#lead >= MAX_LEAD) return;
    this.#isStepping = true;
    const request: StepRequest = {
      drops: this.#drops,
      newDistance: this.#newDistance,
    };
    this.#worker.postMessage(request);
    this.#drops = [];
    this.#newDistance = undefined;
  }

  #receive({ heights, newPassages, isCalm, duration }: StepResult): void {
    this.#isStepping = false;
    this.#isCalm = isCalm;
    this.#stepDuration += 0.05 * (duration - this.#stepDuration);
    this.#snapshots.push({
      time: this.#latest.time + TIME_STEP,
      heights,
      passages: newPassages ?? this.#latest.passages,
    });
    this.#requestStep();
  }

  /** 表示する時刻の水面の高さを #heights に書く */
  #interpolate(): void {
    while (
      this.#snapshots.length > 1 &&
      this.#snapshots[1].time <= this.#displayTime
    ) {
      this.#snapshots.shift();
    }
    const [before, after] = this.#snapshots;
    if (after === undefined) {
      this.#heights.set(before.heights);
      return;
    }
    const ratio =
      (this.#displayTime - before.time) / (after.time - before.time);
    for (let i = 0; i < this.#heights.length; i++) {
      this.#heights[i] =
        before.heights[i] + ratio * (after.heights[i] - before.heights[i]);
    }
  }
}
