import type { TextLayout } from "./textLayout.ts";
import type { MovingLetter } from "./textMotion.ts";

/** 位置は GRID_SIZE の格子でのセル単位、depth は [m] */
export interface Drop {
  x: number;
  y: number;
  depth: number;
}

/** 水面と文字。計算と描画の方法によらず、同じように使う */
export interface Scene {
  addDrop(drop: Drop): void;
  /** 波をさえぎる文字を変える。見た目は drawText で変える */
  setText(text: string, layout: TextLayout): void;
  /** 画面の画素数と、1 画素あたりのセル数を変える。このあと drawText で文字を描き直す */
  resize(width: number, height: number, cellsPerPixel: number): void;
  drawText(letters: readonly MovingLetter[]): void;
  /** 波を elapsed 秒進めて描く */
  draw(elapsed: number): void;
}
