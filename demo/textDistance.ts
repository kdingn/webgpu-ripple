import { GRID_SIZE } from "./grid.ts";
import { arrangeText, fillLetter, type TextLayout } from "./textLayout.ts";

/** 1 セルを縦横に分ける画素数。偶数 */
const PIXELS_PER_CELL = 4;
/** 文字のまわりで、距離を正確に求める範囲。GRID_SIZE の格子でのセル数 */
const MARGIN = 20;
/** それより遠くのセルに入れる値 */
const FAR = 1e3;

/**
 * 格子の中央に置いた文字の縁までの距離（セル数、内側で負）を、各セルについて求める。
 * gridSize は、layout と同じ範囲を分ける格子の 1 辺のセル数。
 */
export function textDistance(
  text: string,
  layout: TextLayout,
  gridSize: number,
): Float64Array<ArrayBuffer> {
  const { letters, width, height } = arrangeText(text, layout);
  const scale = gridSize / GRID_SIZE;
  const centerX = gridSize / 2;
  const centerY = gridSize / 2 + scale * layout.centerY;
  const reachX = scale * (width / 2 + MARGIN);
  const reachY = scale * (height / 2 + MARGIN);
  const left = Math.max(0, Math.floor(centerX - reachX));
  const top = Math.max(0, Math.floor(centerY - reachY));
  const columns = Math.min(gridSize, Math.ceil(centerX + reachX)) - left;
  const rows = Math.min(gridSize, Math.ceil(centerY + reachY)) - top;
  const pixelWidth = columns * PIXELS_PER_CELL;
  const pixelHeight = rows * PIXELS_PER_CELL;

  const context = new OffscreenCanvas(pixelWidth, pixelHeight).getContext("2d");
  if (!context) throw new Error("textDistance: 2D canvas is not available");
  // fillLetter は描画先の中央を原点とするので、格子の中央に合わせる
  context.translate(
    (gridSize / 2 - left - columns / 2) * PIXELS_PER_CELL,
    (gridSize / 2 - top - rows / 2) * PIXELS_PER_CELL,
  );
  for (const letter of letters) {
    fillLetter(context, letter, scale * PIXELS_PER_CELL);
  }
  const { data } = context.getImageData(0, 0, pixelWidth, pixelHeight);
  const isInside = (pixel: number) => data[4 * pixel + 3] >= 128;
  const toInside = distanceTo(isInside, pixelWidth, pixelHeight);
  const toOutside = distanceTo((i) => !isInside(i), pixelWidth, pixelHeight);
  // 縁は内側と外側の画素の中心の間にあるので、0.5 画素ずらす
  const signedDistance = (pixel: number) =>
    isInside(pixel) ? 0.5 - toOutside[pixel] : toInside[pixel] - 0.5;

  const distance = new Float64Array(gridSize * gridSize).fill(FAR);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      // セルの中心は 4 つの画素の角にあたるので、その平均をとる
      const pixelX = (column + 0.5) * PIXELS_PER_CELL;
      const pixelY = (row + 0.5) * PIXELS_PER_CELL;
      const corner = pixelY * pixelWidth + pixelX;
      const sum =
        signedDistance(corner) +
        signedDistance(corner - 1) +
        signedDistance(corner - pixelWidth) +
        signedDistance(corner - pixelWidth - 1);
      distance[(top + row) * gridSize + left + column] =
        sum / 4 / PIXELS_PER_CELL;
    }
  }
  return distance;
}

/** 各画素から、条件を満たす最も近い画素までの距離 */
function distanceTo(
  isTarget: (pixel: number) => boolean,
  width: number,
  height: number,
): Float64Array {
  const squared = new Float64Array(width * height);
  for (let i = 0; i < squared.length; i++) squared[i] = isTarget(i) ? 0 : 1e12;
  const sweepLine = createLineSweep(Math.max(width, height));
  for (let x = 0; x < width; x++) sweepLine(squared, x, width, height);
  for (let y = 0; y < height; y++) sweepLine(squared, y * width, 1, width);
  for (let i = 0; i < squared.length; i++) squared[i] = Math.sqrt(squared[i]);
  return squared;
}

/**
 * 1 行または 1 列について、min_j (i - j)² + values[j] を求める関数を作る。
 * 各 j の放物線のうち、最も下にあるものを順につないでいく [1]。
 *
 * [1] P. F. Felzenszwalb and D. P. Huttenlocher, "Distance Transforms of
 *     Sampled Functions," Theory of Computing, vol. 8, pp. 415–428, 2012.
 */
function createLineSweep(maxLength: number) {
  // 何度も呼ぶので、作業用の配列を使い回す
  const line = new Float64Array(maxLength);
  const centers = new Int32Array(maxLength);
  /** 各放物線が最も下になる範囲の左端 */
  const begins = new Float64Array(maxLength);

  return (
    values: Float64Array,
    start: number,
    stride: number,
    length: number,
  ): void => {
    for (let i = 0; i < length; i++) line[i] = values[start + i * stride];
    let last = 0;
    centers[0] = 0;
    begins[0] = -Infinity;
    for (let i = 1; i < length; i++) {
      let begin: number;
      while (true) {
        const center = centers[last];
        begin =
          (line[i] + i * i - line[center] - center * center) /
          (2 * (i - center));
        if (begin > begins[last]) break;
        last--;
      }
      last++;
      centers[last] = i;
      begins[last] = begin;
    }

    let n = 0;
    for (let i = 0; i < length; i++) {
      while (n < last && begins[n + 1] < i) n++;
      values[start + i * stride] = (i - centers[n]) ** 2 + line[centers[n]];
    }
  };
}
