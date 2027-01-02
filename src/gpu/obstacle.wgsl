// 障害物の近くの計算。box は障害物とその周りを囲む範囲で、まわりに 1 セルの余白を含む

override GRID_WIDTH: u32;

/** 多項式の 1 つの項の計算に使う値 */
struct Term {
  /** 格子の中での box の左上。余白が格子の外に出ると負になる */
  boxOrigin: vec2i,
  boxSize: vec2u,
  /** C̃, S̃, T̃ を近似する多項式の、この項の係数 */
  c: f32,
  s: f32,
  t: f32,
  /** 1 次の項では 1、2 次以上では 2 */
  scale: f32,
}

@group(0) @binding(0) var<uniform> term: Term;
/** 格子の各セルの (h, φ) */
@group(0) @binding(1) var<storage, read_write> state: array<vec2f>;
/**
 * box の各セルの
 * (右隣とつながっている割合, 下隣とつながっている割合, 1 / 水の割合, 障害物の近くの波として進める割合)。
 * 障害物のセルでは 1 / 水の割合 を 0 とする
 */
@group(0) @binding(2) var<storage, read> cells: array<vec4f>;
/** box の各セルの (近くの波に掛ける値, 遠くの波に掛ける値) */
@group(0) @binding(3) var<storage, read> damping: array<vec2f>;
/** box の各セルの T_{j-1}(X) (h, φ)。計算すると T_{j+1}(X) (h, φ) に置き換わる */
@group(0) @binding(4) var<storage, read_write> previousTerm: array<vec2f>;
/** box の各セルの T_j(X) (h, φ) */
@group(0) @binding(5) var<storage, read> currentTerm: array<vec2f>;
/** box の各セルの、これまでの項の和 */
@group(0) @binding(6) var<storage, read_write> sum: array<vec2f>;
/** takeNear で書き込むときの currentTerm */
@group(0) @binding(7) var<storage, read_write> firstTerm: array<vec2f>;

fn isInside(id: vec3u) -> bool {
  return all(id.xy < term.boxSize - 2);
}

/** 余白を除いた範囲の id 番目のセルの、box の中での番号 */
fn boxIndex(id: vec3u) -> u32 {
  return (id.y + 1) * term.boxSize.x + id.x + 1;
}

/** 同じセルの、格子の中での番号 */
fn gridIndex(id: vec3u) -> u32 {
  let position = vec2u(term.boxOrigin + vec2i(id.xy) + 1);
  return position.y * GRID_WIDTH + position.x;
}

/** 項の値 (h, φ) に係数を掛けた、次の (h, φ) への寄与 */
fn contribution(value: vec2f) -> vec2f {
  return term.c * value + vec2f(term.s * value.y, -term.t * value.x);
}

/** 障害物の近くの波を state から取り出し、多項式の最初の項を求める */
@compute @workgroup_size(8, 8)
fn takeNear(@builtin(global_invocation_id) id: vec3u) {
  if (!isInside(id)) { return; }
  let i = boxIndex(id);
  let grid = gridIndex(id);
  let isWater = cells[i].z > 0;
  let value = select(vec2f(), cells[i].w * state[grid], isWater);
  state[grid] *= 1 - cells[i].w;
  previousTerm[i] = vec2f();
  firstTerm[i] = value;
  sum[i] = contribution(value);
}

/** src/core/obstacle.ts の addPolynomials と同じ漸化式で、次の項を足す */
@compute @workgroup_size(8, 8)
fn addTerm(@builtin(global_invocation_id) id: vec3u) {
  if (!isInside(id)) { return; }
  let i = boxIndex(id);
  let width = term.boxSize.x;
  let center = currentTerm[i];
  let cell = cells[i];
  let differenceSum =
    cells[i - 1].x * (center - currentTerm[i - 1]) +
    cell.x * (center - currentTerm[i + 1]) +
    cells[i - width].y * (center - currentTerm[i - width]) +
    cell.y * (center - currentTerm[i + width]);
  let product = cell.z / 4 * differenceSum - center;
  let next = term.scale * product - previousTerm[i];
  previousTerm[i] = next;
  sum[i] += contribution(next);
}

/** 障害物の近くの波と遠くの波を足し合わせる */
@compute @workgroup_size(8, 8)
fn addNear(@builtin(global_invocation_id) id: vec3u) {
  if (!isInside(id)) { return; }
  let i = boxIndex(id);
  let grid = gridIndex(id);
  state[grid] = damping[i].x * sum[i] + damping[i].y * state[grid];
}
