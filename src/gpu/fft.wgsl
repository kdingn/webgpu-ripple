// 1 本の行を 1 つのワークグループで FFT し、結果を列として書き出す。
// 2 回続けると、行と列の両方を変換した 2 次元 FFT になり、並びも元に戻る。

/** 1 本の行の長さ。2 のべき乗 */
override LENGTH: u32;
/** 行の本数 */
override LINE_COUNT: u32;
/** ワークグループの中で並列に動く数。LENGTH / 2 の約数 */
override WORKERS: u32;
override IS_INVERSE: bool;

// 複素数は (実部, 虚部)
@group(0) @binding(0) var<storage, read> input: array<vec2f>;
@group(0) @binding(1) var<storage, read_write> output: array<vec2f>;
/** (cos(2πi/LENGTH), sin(2πi/LENGTH)) の表 (0 ≤ i < LENGTH/2) */
@group(0) @binding(2) var<storage, read> trigTable: array<vec2f>;

var<workgroup> line: array<vec2f, LENGTH>;

fn multiply(a: vec2f, b: vec2f) -> vec2f {
  return vec2f(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x);
}

@compute @workgroup_size(WORKERS)
fn transformLine(
  @builtin(workgroup_id) workgroup: vec3u,
  @builtin(local_invocation_index) worker: u32,
) {
  let lineIndex = workgroup.x;
  let sign = select(-1.0, 1.0, IS_INVERSE);
  let scale = select(1.0, 1.0 / f32(LENGTH), IS_INVERSE);

  // ビット反転した順に読み込む
  let unusedBits = countLeadingZeros(LENGTH) + 1;
  for (var i = worker; i < LENGTH; i += WORKERS) {
    line[reverseBits(i) >> unusedBits] = input[lineIndex * LENGTH + i];
  }

  // half 点の DFT を 2 つずつ合成し、2 * half 点の DFT にする
  for (var half = 1u; half < LENGTH; half *= 2) {
    workgroupBarrier();
    for (var pair = worker; pair < LENGTH / 2; pair += WORKERS) {
      let k = pair % half;
      let a = 2 * (pair - k) + k;
      let b = a + half;
      let trig = trigTable[k * (LENGTH / 2 / half)];
      let product = multiply(line[b], vec2f(trig.x, sign * trig.y));
      line[b] = line[a] - product;
      line[a] += product;
    }
  }

  workgroupBarrier();
  for (var i = worker; i < LENGTH; i += WORKERS) {
    output[i * LINE_COUNT + lineIndex] = scale * line[i];
  }
}
