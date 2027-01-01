export function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;
}

const bitReversalTables = new Map<number, Uint32Array>();

/**
 * インデックスのビット反転表を作る。
 *
 * 例 (n = 8):
 *   i                : 0    1    2    3    4    5    6    7
 *   2 進             : 000  001  010  011  100  101  110  111
 *   反転             : 000  100  010  110  001  101  011  111
 *   reversedIndex[i] : 0    4    2    6    1    5    3    7
 */
function bitReversalTable(n: number): Uint32Array {
  const cached = bitReversalTables.get(n);
  if (cached !== undefined) {
    return cached;
  }
  const halfN = n / 2;
  const reversedIndex = new Uint32Array(n);
  for (let i = 1; i < n; i++) {
    const half = Math.floor(i / 2);
    const isOdd = i % 2 === 1;
    reversedIndex[i] = reversedIndex[half] / 2 + (isOdd ? halfN : 0);
  }
  bitReversalTables.set(n, reversedIndex);
  return reversedIndex;
}

interface TrigTable {
  cos: Float64Array;
  sin: Float64Array;
}

const trigTables = new Map<number, TrigTable>();

/** cos(2πi/n) と sin(2πi/n) の表 (0 ≤ i < n/2) */
function trigTable(n: number): TrigTable {
  const cached = trigTables.get(n);
  if (cached !== undefined) {
    return cached;
  }
  const cos = new Float64Array(n / 2);
  const sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) {
    const angle = (2 * Math.PI * i) / n;
    cos[i] = Math.cos(angle);
    sin[i] = Math.sin(angle);
  }
  const table = { cos, sin };
  trigTables.set(n, table);
  return table;
}

function swap(a: Float64Array, i: number, j: number): void {
  const tmp = a[i];
  a[i] = a[j];
  a[j] = tmp;
}

function bitReversePermute(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  const reversedIndex = bitReversalTable(n);
  for (let i = 0; i < n; i++) {
    const j = reversedIndex[i];
    if (i < j) {
      swap(re, i, j);
      swap(im, i, j);
    }
  }
}

/**
 * 高速フーリエ変換 (FFT) を計算する。
 *
 * 計算コスト:
 *   DFT: O(n^2) - 離散フーリエ変換の定義式をそのまま計算する場合
 *   FFT: O(n log n) - 小さい DFT の結果を合成して使い回すことで計算量を削減
 *
 * 例 (n = 8):
 *   0 段目:
 *     偶奇分割を繰り返した順に並べ換える
 *     y0 = [x0, x4, x2, x6, x1, x5, x3, x7]
 *   1 段目:
 *     2 点の DFT を 4 つ作る
 *     W_k = e^{−2πi·k/2}: W_0 = 1
 *     y1[0, 1] = DFT(x0, x4)  ← y0[0] と y0[1] を合成
 *       y1[0], y1[1] = y0[0] ± W_0·y0[1]
 *     y1[2, 3] = DFT(x2, x6)  ← y0[2] と y0[3] を合成
 *       y1[2], y1[3] = y0[2] ± W_0·y0[3]
 *     y1[4, 5] = DFT(x1, x5)  ← y0[4] と y0[5] を合成
 *       y1[4], y1[5] = y0[4] ± W_0·y0[5]
 *     y1[6, 7] = DFT(x3, x7)  ← y0[6] と y0[7] を合成
 *       y1[6], y1[7] = y0[6] ± W_0·y0[7]
 *   2 段目:
 *     4 点の DFT を 2 つ作る
 *     W_k = e^{−2πi·k/4}: W_0 = 1, W_1 = −i
 *     y2[0, 1, 2, 3] = DFT(x0, x2, x4, x6)  ← y1[0, 1] と y1[2, 3] を合成
 *       y2[0], y2[2] = y1[0] ± W_0·y1[2]
 *       y2[1], y2[3] = y1[1] ± W_1·y1[3]
 *     y2[4, 5, 6, 7] = DFT(x1, x3, x5, x7)  ← y1[4, 5] と y1[6, 7] を合成
 *       y2[4], y2[6] = y1[4] ± W_0·y1[6]
 *       y2[5], y2[7] = y1[5] ± W_1·y1[7]
 *   3 段目:
 *     8 点の DFT を 1 つ作る
 *     W_k = e^{−2πi·k/8}: W_0 = 1, W_1 = (1 − i)/√2, W_2 = −i, W_3 = −(1 + i)/√2
 *     y3[0, …, 7] = DFT(x0, x1, …, x7)  ← y2[0, …, 3] と y2[4, …, 7] を合成
 *       y3[0], y3[4] = y2[0] ± W_0·y2[4]
 *       y3[1], y3[5] = y2[1] ± W_1·y2[5]
 *       y3[2], y3[6] = y2[2] ± W_2·y2[6]
 *       y3[3], y3[7] = y2[3] ± W_3·y2[7]
 */
export function fft(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length;
  if (!isPowerOfTwo(n) || im.length !== n) {
    throw new Error(
      `fft: length must be a power of two and match, got ${n} and ${im.length}`,
    );
  }

  bitReversePermute(re, im);

  const { cos, sin } = trigTable(n);
  const sign = inverse ? 1 : -1;
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    const tableStep = n / size;
    for (let k = 0; k < half; k++) {
      const wRe = cos[k * tableStep];
      const wIm = sign * sin[k * tableStep];
      for (let start = 0; start < n; start += size) {
        const a = start + k;
        const b = a + half;
        const tRe = re[b] * wRe - im[b] * wIm;
        const tIm = re[b] * wIm + im[b] * wRe;
        re[b] = re[a] - tRe;
        im[b] = im[a] - tIm;
        re[a] += tRe;
        im[a] += tIm;
      }
    }
  }

  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

export function fft2d(
  re: Float64Array,
  im: Float64Array,
  width: number,
  height: number,
  inverse = false,
): void {
  if (!isPowerOfTwo(width) || !isPowerOfTwo(height)) {
    throw new Error(
      `fft2d: width and height must be powers of two, got ${width} x ${height}`,
    );
  }
  if (re.length !== width * height || im.length !== width * height) {
    throw new Error(
      `fft2d: arrays must have width * height = ${width * height} elements`,
    );
  }

  for (let y = 0; y < height; y++) {
    const row = y * width;
    fft(re.subarray(row, row + width), im.subarray(row, row + width), inverse);
  }

  const columnRe = new Float64Array(height);
  const columnIm = new Float64Array(height);
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      columnRe[y] = re[y * width + x];
      columnIm[y] = im[y * width + x];
    }
    fft(columnRe, columnIm, inverse);
    for (let y = 0; y < height; y++) {
      re[y * width + x] = columnRe[y];
      im[y * width + x] = columnIm[y];
    }
  }
}
