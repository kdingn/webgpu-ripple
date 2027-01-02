import { DEFAULT_CELL_SIZE } from "../src/core/settings.ts";

/** CPU で計算する正方形の格子の、1 辺のセル数。文字や水滴の位置もこの格子で表す */
export const GRID_SIZE = 256;

/** GPU で計算する格子の、1 辺のセル数。GRID_SIZE の格子と同じ範囲を細かく分ける */
export const GPU_GRID_SIZE = 512;
/** [m] */
export const GPU_CELL_SIZE = (DEFAULT_CELL_SIZE * GRID_SIZE) / GPU_GRID_SIZE;
