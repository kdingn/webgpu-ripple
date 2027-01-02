import { fillLetter } from "./textLayout.ts";
import type { MovingLetter } from "./textMotion.ts";

/** 画面と同じ画素数で文字を塗った画像 */
export class TextImage {
  readonly #context: OffscreenCanvasRenderingContext2D;

  constructor() {
    const context = new OffscreenCanvas(1, 1).getContext("2d");
    if (!context) throw new Error("TextImage: 2D canvas is not available");
    this.#context = context;
  }

  get canvas(): OffscreenCanvas {
    return this.#context.canvas;
  }

  resize(width: number, height: number): void {
    this.canvas.width = width;
    this.canvas.height = height;
  }

  draw(letters: readonly MovingLetter[], pixelsPerCell: number): void {
    const context = this.#context;
    context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    for (const letter of letters) {
      context.globalAlpha = letter.opacity;
      fillLetter(context, letter, pixelsPerCell);
    }
  }
}
