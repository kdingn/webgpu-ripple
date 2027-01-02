/** 実空間の格子と波数空間の格子で共通 */
override GRID_WIDTH: u32;
override GRID_HEIGHT: u32;

/** h + iφ の FFT */
@group(0) @binding(0) var<storage, read> spectrum: array<vec2f>;
@group(0) @binding(1) var<storage, read_write> nextSpectrum: array<vec2f>;
/** 波数ごとの (C̃, S̃, T̃) */
@group(0) @binding(2) var<storage, read> weights: array<vec4f>;

/** 各セルの (h, φ) */
@group(0) @binding(3) var<storage, read_write> state: array<vec2f>;
@group(0) @binding(4) var<storage, read> edgeDamping: array<f32>;

/** 波数ごとに dt だけ進める（docs/ewave.md 4 節の更新式） */
@compute @workgroup_size(8, 8)
fn advanceSpectrum(@builtin(global_invocation_id) id: vec3u) {
  let i = id.y * GRID_WIDTH + id.x;
  let oppositeX = (GRID_WIDTH - id.x) % GRID_WIDTH;
  let oppositeY = (GRID_HEIGHT - id.y) % GRID_HEIGHT;
  let value = spectrum[i];
  let opposite = spectrum[oppositeY * GRID_WIDTH + oppositeX];

  // 実数の変換は波数 -k で複素共役になることを使い、h̃ と φ̃ に分ける
  let h = vec2f(value.x + opposite.x, value.y - opposite.y) / 2;
  let phi = vec2f(value.y + opposite.y, opposite.x - value.x) / 2;

  let weight = weights[i];
  let nextH = weight.x * h + weight.y * phi;
  let nextPhi = weight.x * phi - weight.z * h;
  nextSpectrum[i] = vec2f(nextH.x - nextPhi.y, nextH.y + nextPhi.x);
}

/** 外周に近づく波を弱め、反対側から戻ってこないようにする */
@compute @workgroup_size(8, 8)
fn dampEdges(@builtin(global_invocation_id) id: vec3u) {
  let i = id.y * GRID_WIDTH + id.x;
  state[i] *= edgeDamping[i];
}
