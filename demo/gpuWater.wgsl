// 計算の結果は water.frag と同じ見た目になる

struct View {
  /** 画面の画素数 */
  size: vec2f,
  cellsPerPixel: f32,
  /** 最後のステップの前を 0、後を 1 とした、表示する時刻 */
  stepRatio: f32,
}

@group(0) @binding(0) var<uniform> view: View;
/** 各セルの (水面の高さ [m], 速度ポテンシャル) */
@group(0) @binding(1) var<storage, read> previousState: array<vec2f>;
@group(0) @binding(2) var<storage, read> state: array<vec2f>;
/** 各セルが水か、右隣と下隣のセルに水がつながっているか */
@group(0) @binding(3) var<storage, read> passages: array<u32>;
/** 文字を塗った画像。画面と同じ画素数 */
@group(0) @binding(4) var textImage: texture_2d<f32>;

/** 正方形の格子の 1 辺のセル数 */
override GRID_SIZE: i32;
/** [m] */
override CELL_SIZE: f32;

/** src/core/obstacle.ts の PASSAGE */
override WATER: u32;
override RIGHT: u32;
override BELOW: u32;

/** 光の来る向き */
const LIGHT = vec3f(-0.45, -0.585, 0.675);
/** 水面全体の明るさと鮮やかさ */
const BRIGHTNESS = 1.8;
const SATURATION = 1.1;
/** 大きくするほど、文字の間などに残る弱い揺れが見えにくくなる */
const QUIET_LEVEL = 0.05;
/** 水のセルが少ない所で、延長した水面が傾きすぎるのを防ぐ */
const RIDGE = 0.02;
/** 文字の色が上から下へ変わる範囲 [m] */
const SHADE_LENGTH = 0.234;

/** 画面全体を覆う 1 つの三角形 */
@vertex
fn coverScreen(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  let corner = vec2f(vec2u(index & 1, index >> 1));
  return vec4f(corner * 4 - 1, 0, 1);
}

/** ある位置の周りの 4 × 4 セル */
struct Patch {
  heights: array<f32, 16>,
  passages: array<u32, 16>,
}

fn hasPassage(cells: ptr<function, Patch>, x: i32, y: i32, passage: u32) -> bool {
  return (cells.passages[4 * y + x] & passage) != 0;
}

/** 縦横斜めに隣り合うセルの間で、水がつながっているか */
fn isOpen(cells: ptr<function, Patch>, a: vec2i, b: vec2i) -> bool {
  let left = min(a.x, b.x);
  let top = min(a.y, b.y);
  let opensX = vec2(
    a.x == b.x || hasPassage(cells, left, a.y, RIGHT),
    a.x == b.x || hasPassage(cells, left, b.y, RIGHT),
  );
  let opensY = vec2(
    a.y == b.y || hasPassage(cells, a.x, top, BELOW),
    a.y == b.y || hasPassage(cells, b.x, top, BELOW),
  );
  return (opensX.x && opensY.y) || (opensY.x && opensX.y);
}

/** 2 つのセルを結ぶ線分に沿って、水がつながっているか */
fn isConnected(cells: ptr<function, Patch>, start: vec2i, end: vec2i) -> bool {
  let delta = end - start;
  let count = max(abs(delta.x), abs(delta.y));
  var cell = start;
  for (var n = 1; n <= count; n++) {
    let next = vec2i(vec2f(start) + vec2f(delta) * f32(n) / f32(count) + 0.5);
    if (!isOpen(cells, cell, next)) { return false; }
    cell = next;
  }
  return true;
}

/** 4 × 4 セルの中の、位置 f から見たセル (i, j) の (x, y, 半径の 2 乗 / 2) */
fn offsetFrom(f: vec2f, i: i32, j: i32) -> vec3f {
  let position = vec2f(vec2i(i, j)) - 1 - f;
  return vec3f(position, dot(position, position) / 2);
}

/**
 * 水面の傾き (x, y) と曲率 (z)。セルの間は 3 次 B スプラインで滑らかにつなぐ。
 * 文字の向こう側の波が透けて見えないように、最も近い水のセルと同じ側だけを使い、
 * 障害物のセルの高さは、そのまわりの水面を延長して補う
 */
fn surfaceAt(cell: vec2f) -> vec3f {
  let base = floor(cell);
  let f = cell - base;
  let g = 1 - f;

  // 周りの 4 × 4 セルに掛ける重みと、その 1 階微分、2 階微分
  let weight = array(
    g * g * g / 6,
    (3 * f * f * f - 6 * f * f + 4) / 6,
    (3 * g * g * g - 6 * g * g + 4) / 6,
    f * f * f / 6,
  );
  let slope = array(
    -g * g / 2,
    (3 * f * f - 4 * f) / 2,
    (-3 * g * g + 4 * g) / 2,
    f * f / 2,
  );
  let bend = array(g, 3 * f - 2, 3 * g - 2, f);

  var cells: Patch;
  var nearest = vec2i();
  var nearestWeight = 0.0;
  for (var j = 0; j < 4; j++) {
    for (var i = 0; i < 4; i++) {
      let neighbor = clamp(vec2i(base) + vec2i(i, j) - 1, vec2i(), vec2i(GRID_SIZE - 1));
      let index = neighbor.y * GRID_SIZE + neighbor.x;
      cells.passages[4 * j + i] = passages[index];
      cells.heights[4 * j + i] = mix(previousState[index].x, state[index].x, view.stepRatio);
      let w = weight[i].x * weight[j].y;
      if (hasPassage(&cells, i, j, WATER) && w > nearestWeight) {
        nearest = vec2i(i, j);
        nearestWeight = w;
      }
    }
  }

  // 同じ側の水のセルに、オフセット (x, y, 半径の 2 乗 / 2) の 1 次式を最小二乗法で当てはめる
  var isUsed: array<bool, 16>;
  let origin = cells.heights[4 * nearest.y + nearest.x];
  var total = 1e-6;
  var heightSum = 0.0;
  var offsetSum = vec3f();
  var heightProducts = vec3f();
  var offsetProducts = mat3x3f();
  for (var j = 0; j < 4; j++) {
    for (var i = 0; i < 4; i++) {
      let index = 4 * j + i;
      isUsed[index] = hasPassage(&cells, i, j, WATER) && isConnected(&cells, nearest, vec2i(i, j));
      if (!isUsed[index]) { continue; }
      let w = weight[i].x * weight[j].y;
      let height = cells.heights[index] - origin;
      let offset = offsetFrom(f, i, j);
      total += w;
      heightSum += w * height;
      offsetSum += w * offset;
      heightProducts += w * height * offset;
      offsetProducts += w * mat3x3f(offset * offset.x, offset * offset.y, offset * offset.z);
    }
  }
  let meanHeight = heightSum / total;
  let meanOffset = offsetSum / total;
  let covariance = heightProducts / total - meanHeight * meanOffset;
  let a = offsetProducts[0] / total - meanOffset.x * meanOffset + vec3f(RIDGE, 0, 0);
  let b = offsetProducts[1] / total - meanOffset.y * meanOffset + vec3f(0, RIDGE, 0);
  let c = offsetProducts[2] / total - meanOffset.z * meanOffset + vec3f(0, 0, RIDGE);
  let fit = vec3f(
    dot(covariance, cross(b, c)),
    dot(a, cross(covariance, c)),
    dot(a, cross(b, covariance)),
  ) / dot(a, cross(b, c));

  // 当てはめた式に、残りの差の B スプラインを足す。障害物のセルでは差を 0 とみなす
  var surface = vec3f(fit.xy, 2 * fit.z);
  for (var j = 0; j < 4; j++) {
    for (var i = 0; i < 4; i++) {
      if (!isUsed[4 * j + i]) { continue; }
      let fitted = meanHeight + dot(fit, offsetFrom(f, i, j) - meanOffset);
      let difference = cells.heights[4 * j + i] - origin - fitted;
      surface += difference * vec3f(
        slope[i].x * weight[j].y,
        weight[i].x * slope[j].y,
        bend[i].x * weight[j].y + weight[i].x * bend[j].y,
      );
    }
  }
  return vec3f(surface.xy / CELL_SIZE, surface.z / (CELL_SIZE * CELL_SIZE));
}

/** 値を -1 から 1 に収める。QUIET_LEVEL より弱い波は、揺れが目立たないように抑える */
fn compress(value: f32) -> f32 {
  let strength = abs(value);
  return value / (1 + strength) * strength / (QUIET_LEVEL + strength);
}

fn waterColor(surface: vec3f, fromCenter: vec2f) -> vec3f {
  let facing = compress(55 * dot(surface.xy, normalize(LIGHT.xy)));
  let focus = compress(0.5 * surface.z);
  let centrality = 1 - smoothstep(0.0, 1.1, length(fromCenter * vec2f(0.8, 1.3)));
  let depths = mix(vec3f(0.010, 0.016, 0.030), vec3f(0.020, 0.042, 0.070), centrality);

  let normal = normalize(vec3f(-22 * surface.xy, 1));
  let halfway = normalize(LIGHT + vec3f(0, 0, 1));
  let glint = pow(max(dot(normal, halfway), 0), 90);

  let water = depths * (1 + 0.8 * focus)
    + vec3f(0.16, 0.50, 0.72) * max(facing, 0)
    + vec3f(0.13, 0.10, 0.34) * max(-facing, 0)
    + vec3f(0.12, 0.22, 0.28) * max(focus, 0)
    + vec3f(0.51, 0.57, 0.60) * glint;
  let luminance = dot(water, vec3f(0.21, 0.72, 0.07));
  return BRIGHTNESS * max(mix(vec3f(luminance), water, SATURATION), vec3f());
}

@fragment
fn drawWater(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let fromCenter = position.xy - 0.5 * view.size;
  let cell = 0.5 * f32(GRID_SIZE) + fromCenter * view.cellsPerPixel - 0.5;

  let water = waterColor(surfaceAt(cell), fromCenter / view.size.y);
  let shade = saturate(fromCenter.y * view.cellsPerPixel * CELL_SIZE / SHADE_LENGTH + 0.5);
  let textColor = mix(vec3f(0.66, 0.77, 0.83), vec3f(0.40, 0.53, 0.63), shade);
  let coverage = textureLoad(textImage, vec2i(position.xy), 0).r;
  return vec4f(pow(mix(water, textColor, coverage), vec3f(0.9)), 1);
}
