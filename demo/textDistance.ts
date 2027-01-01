import { arrangeText, fillLetter, type TextLayout } from "./textLayout.ts";

/** 1 セルを縦横に分ける画素数。偶数 */
const PIXELS_PER_CELL = 4;
/** 文字のまわりで、距離を正確に求める範囲 */
const MARGIN_CELLS = 20;
/** それより遠くのセルに入れる値 */
const FAR = 1e3;

/** 格子の中央に置いた文字の縁までの距離（セル数、内側で負）を、各セルについて求める */
export function textDistance(
  text: string,
  textLayout: TextLayout,
  gridWidth: number,
  gridHeight: number,
): Float64Array {
  const { letters, width, height } = arrangeText(text, textLayout);
  const marginAround = (gridLength: number, textLength: number) =>
    Math.max(0, Math.floor((gridLength - textLength) / 2 - MARGIN_CELLS));
  const left = marginAround(gridWidth, width);
  const top = marginAround(gridHeight, height);
  const columns = gridWidth - 2 * left;
  const rows = gridHeight - 2 * top;
  const pixelWidth = columns * PIXELS_PER_CELL;
  const pixelHeight = rows * PIXELS_PER_CELL;

  const context = new OffscreenCanvas(pixelWidth, pixelHeight).getContext("2d");
  if (!context) throw new Error("textDistance: 2D canvas is not available");
  for (const letter of letters) fillLetter(context, letter, PIXELS_PER_CELL);
  const { data } = context.getImageData(0, 0, pixelWidth, pixelHeight);
  const isInside = (pixel: number) => data[4 * pixel + 3] >= 128;
  const toInside = distanceTo(isInside, pixelWidth, pixelHeight);
  const toOutside = distanceTo((i) => !isInside(i), pixelWidth, pixelHeight);
  // 縁は内側と外側の画素の中心の間にあるので、0.5 画素ずらす
  const signedDistance = (pixel: number) =>
    isInside(pixel) ? 0.5 - toOutside[pixel] : toInside[pixel] - 0.5;

  const distance = new Float64Array(gridWidth * gridHeight).fill(FAR);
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
      distance[(top + row) * gridWidth + left + column] =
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
  const squared = Float64Array.from({ length: width * height }, (_, i) =>
    isTarget(i) ? 0 : 1e12,
  );
  for (let x = 0; x < width; x++) sweepLine(squared, x, width, height);
  for (let y = 0; y < height; y++) sweepLine(squared, y * width, 1, width);
  return squared.map(Math.sqrt);
}

/**
 * 1 行または 1 列について、min_j (i - j)² + values[j] を求める。
 * 各 j の放物線のうち、最も下にあるものを順につないでいく [1]。
 *
 * [1] P. F. Felzenszwalb and D. P. Huttenlocher, "Distance Transforms of
 *     Sampled Functions," Theory of Computing, vol. 8, pp. 415–428, 2012.
 */
function sweepLine(
  values: Float64Array,
  start: number,
  stride: number,
  length: number,
): void {
  const line = Float64Array.from(
    { length },
    (_, i) => values[start + i * stride],
  );
  const centers = [0];
  /** 各放物線が最も下になる範囲の左端 */
  const begins = [-Infinity];
  for (let i = 1; i < length; i++) {
    const beginAfter = (center: number) =>
      (line[i] + i * i - line[center] - center * center) / (2 * (i - center));
    while (beginAfter(centers[centers.length - 1]) <= begins[begins.length - 1]) {
      centers.pop();
      begins.pop();
    }
    begins.push(beginAfter(centers[centers.length - 1]));
    centers.push(i);
  }

  let n = 0;
  for (let i = 0; i < length; i++) {
    while (n + 1 < centers.length && begins[n + 1] < i) n++;
    values[start + i * stride] = (i - centers[n]) ** 2 + line[centers[n]];
  }
}
