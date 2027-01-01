import { TIME_STEP } from "../src/core/rippleSim.ts";
import type { Drop, SimLayout, SimRequest, StepResult } from "./simWorker.ts";

/** 表示より先に計算しておくステップ数の目安 */
const TARGET_LEAD = 2;
/** 表示より先に計算しておくステップ数の上限 */
const MAX_LEAD = 3;

interface Snapshot {
  time: number;
  heights: Float32Array;
}

/**
 * 別スレッドで波を計算し、表示する時刻の水面を前後の計算結果から補間する。
 * 計算が実時間に間に合わないときは、一定の速さでゆっくり進める。
 */
export class Playback {
  readonly #worker = new Worker(new URL("./simWorker.ts", import.meta.url), {
    type: "module",
  });
  /** 表示する水面 */
  readonly #heights: Float32Array;
  /** 表示する時刻の直前から、計算済みの最後までの水面 */
  readonly #snapshots: Snapshot[];
  #displayTime = 0;
  #drops: Drop[] = [];
  #newText: string | undefined;
  #isStepping = false;
  #isCalm = true;
  #stepDuration = TIME_STEP;

  constructor(layout: SimLayout, text: string) {
    this.#heights = new Float32Array(layout.gridWidth * layout.gridHeight);
    this.#snapshots = [{ time: 0, heights: this.#heights.slice() }];
    this.#worker.onmessage = ({ data }: MessageEvent<StepResult>) =>
      this.#receive(data);
    this.#send({ type: "start", layout });
    this.setText(text);
  }

  addDrop(drop: Drop): void {
    this.#drops.push(drop);
  }

  setText(text: string): void {
    this.#newText = text;
  }

  /** 表示を elapsed 秒進め、そのときの水面の高さを返す。返す配列は使い回す */
  advance(elapsed: number): Float32Array {
    this.#requestStep();

    // 計算が追いつく速さで進め、先に計算した分が増減したら少しだけ調整する
    const sustainableSpeed = TIME_STEP / this.#stepDuration;
    const adjustment = 1 + 0.15 * (this.#lead - TARGET_LEAD);
    const speed = Math.min(1, sustainableSpeed * adjustment);
    this.#displayTime = Math.min(
      this.#latest.time,
      this.#displayTime + elapsed * speed,
    );
    return this.#interpolate();
  }

  stop(): void {
    this.#worker.terminate();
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
      !this.#isCalm || this.#drops.length > 0 || this.#newText !== undefined;
    if (!hasWork || this.#isStepping || this.#lead >= MAX_LEAD) return;
    this.#isStepping = true;
    this.#send({ type: "step", drops: this.#drops, newText: this.#newText });
    this.#drops = [];
    this.#newText = undefined;
  }

  #send(request: SimRequest): void {
    this.#worker.postMessage(request);
  }

  #receive({ heights, isCalm, duration }: StepResult): void {
    this.#isStepping = false;
    this.#isCalm = isCalm;
    this.#stepDuration += 0.05 * (duration - this.#stepDuration);
    this.#snapshots.push({ time: this.#latest.time + TIME_STEP, heights });
    this.#requestStep();
  }

  #interpolate(): Float32Array {
    while (
      this.#snapshots.length > 1 &&
      this.#snapshots[1].time <= this.#displayTime
    ) {
      this.#snapshots.shift();
    }
    const [before, after] = this.#snapshots;
    if (after === undefined) {
      this.#heights.set(before.heights);
      return this.#heights;
    }
    const ratio =
      (this.#displayTime - before.time) / (after.time - before.time);
    for (let i = 0; i < this.#heights.length; i++) {
      this.#heights[i] =
        before.heights[i] + ratio * (after.heights[i] - before.heights[i]);
    }
    return this.#heights;
  }
}
