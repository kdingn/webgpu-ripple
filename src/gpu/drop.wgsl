override GRID_WIDTH: u32;
override GRID_HEIGHT: u32;

/** src/core/drop.ts の Dent の範囲 */
struct Area {
  origin: vec2i,
  size: u32,
}

@group(0) @binding(0) var<uniform> area: Area;
/** 範囲の各セルの高さの変化 [m] */
@group(0) @binding(1) var<storage, read> heights: array<f32>;
/** 各セルの (h, φ) */
@group(0) @binding(2) var<storage, read_write> state: array<vec2f>;

@compute @workgroup_size(8, 8)
fn addDent(@builtin(global_invocation_id) id: vec3u) {
  let cell = area.origin + vec2i(id.xy);
  let gridSize = vec2i(vec2u(GRID_WIDTH, GRID_HEIGHT));
  let isInGrid = all(cell >= vec2i()) && all(cell < gridSize);
  if (any(id.xy >= vec2u(area.size)) || !isInGrid) { return; }
  state[u32(cell.y) * GRID_WIDTH + u32(cell.x)].x += heights[id.y * area.size + id.x];
}
