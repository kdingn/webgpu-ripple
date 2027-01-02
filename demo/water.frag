#version 300 es
precision highp float;
precision highp sampler2D;
precision highp usampler2D;

// 水面の高さ [m]。1 画素が 1 セル
uniform sampler2D heights;
// 各セルが水か、右隣と下隣のセルに水がつながっているか
uniform usampler2D passages;
// 文字を塗った画像。画面と同じ画素数
uniform sampler2D textImage;
uniform vec2 screenSize;
uniform float cellsPerPixel;

out vec4 color;

// セルの大きさ [m]
const float CELL_SIZE = 1.2 / 256.0;
// 光の来る向き
const vec3 LIGHT = vec3(-0.45, -0.585, 0.675);

// 水面全体の明るさと鮮やかさ
const float BRIGHTNESS = 1.8;
const float SATURATION = 1.1;

// 大きくするほど、文字の間などに残る弱い揺れが見えにくくなる
const float QUIET_LEVEL = 0.05;

// 水のセルが少ない所で、延長した水面が傾きすぎるのを防ぐ
const float RIDGE = 0.02;

// src/core/obstacle.ts の PASSAGE と同じ値
const uint WATER = 1u;
const uint RIGHT = 2u;
const uint BELOW = 4u;

// 4 × 4 セルの passages の (x, y) の値に、passage のビットがあるか
bool hasPassage(uint cells[16], int x, int y, uint passage) {
  return (cells[4 * y + x] & passage) != 0u;
}

// 縦横斜めに隣り合うセルの間で、水がつながっているか
bool isOpen(uint cells[16], ivec2 a, ivec2 b) {
  int left = min(a.x, b.x);
  int top = min(a.y, b.y);
  bool opensXAtA = a.x == b.x || hasPassage(cells, left, a.y, RIGHT);
  bool opensXAtB = a.x == b.x || hasPassage(cells, left, b.y, RIGHT);
  bool opensYAtA = a.y == b.y || hasPassage(cells, a.x, top, BELOW);
  bool opensYAtB = a.y == b.y || hasPassage(cells, b.x, top, BELOW);
  return (opensXAtA && opensYAtB) || (opensYAtA && opensXAtB);
}

// 2 つのセルを結ぶ線分に沿って、水がつながっているか
bool isConnected(uint cells[16], ivec2 start, ivec2 end) {
  ivec2 delta = end - start;
  int count = max(abs(delta.x), abs(delta.y));
  ivec2 cell = start;
  for (int n = 1; n <= count; n++) {
    ivec2 next = ivec2(vec2(start) + vec2(delta) * float(n) / float(count) + 0.5);
    if (!isOpen(cells, cell, next)) return false;
    cell = next;
  }
  return true;
}

// 4 × 4 セルの中の、位置 f から見たセル (i, j) の (x, y, 半径の 2 乗 / 2)
vec3 offsetFrom(vec2 f, int i, int j) {
  vec2 position = vec2(i, j) - 1.0 - f;
  return vec3(position, dot(position, position) / 2.0);
}

// 水面の傾き (x, y) と曲率 (z)。セルの間は 3 次 B スプラインで滑らかにつなぐ。
// 文字の向こう側の波が透けて見えないように、最も近い水のセルと同じ側だけを使い、
// 障害物のセルの高さは、そのまわりの水面を延長して補う
vec3 surfaceAt(vec2 cell) {
  vec2 base = floor(cell);
  vec2 f = cell - base;
  vec2 g = 1.0 - f;

  // 周りの 4 × 4 セルに掛ける重みと、その 1 階微分、2 階微分
  mat4x2 weight = mat4x2(
    g * g * g,
    3.0 * f * f * f - 6.0 * f * f + 4.0,
    3.0 * g * g * g - 6.0 * g * g + 4.0,
    f * f * f) / 6.0;
  mat4x2 slope = mat4x2(
    -g * g,
    3.0 * f * f - 4.0 * f,
    -3.0 * g * g + 4.0 * g,
    f * f) / 2.0;
  mat4x2 bend = mat4x2(g, 3.0 * f - 2.0, 3.0 * g - 2.0, f);

  ivec2 lastCell = textureSize(heights, 0) - 1;
  float patchHeights[16];
  uint patchPassages[16];
  ivec2 nearest = ivec2(0);
  float nearestWeight = 0.0;
  for (int j = 0; j < 4; j++) {
    for (int i = 0; i < 4; i++) {
      ivec2 neighbor = clamp(ivec2(base) + ivec2(i, j) - 1, ivec2(0), lastCell);
      patchHeights[4 * j + i] = texelFetch(heights, neighbor, 0).r;
      patchPassages[4 * j + i] = texelFetch(passages, neighbor, 0).r;
      float w = weight[i].x * weight[j].y;
      if (hasPassage(patchPassages, i, j, WATER) && w > nearestWeight) {
        nearest = ivec2(i, j);
        nearestWeight = w;
      }
    }
  }

  // 同じ側の水のセルに、オフセット (x, y, 半径の 2 乗 / 2) の 1 次式を最小二乗法で当てはめる
  bool isUsed[16];
  float origin = patchHeights[4 * nearest.y + nearest.x];
  float total = 1e-6;
  float heightSum = 0.0;
  vec3 offsetSum = vec3(0.0);
  vec3 heightProducts = vec3(0.0);
  mat3 offsetProducts = mat3(0.0);
  for (int j = 0; j < 4; j++) {
    for (int i = 0; i < 4; i++) {
      int index = 4 * j + i;
      isUsed[index] = hasPassage(patchPassages, i, j, WATER)
        && isConnected(patchPassages, nearest, ivec2(i, j));
      if (!isUsed[index]) continue;
      float w = weight[i].x * weight[j].y;
      float height = patchHeights[index] - origin;
      vec3 offset = offsetFrom(f, i, j);
      total += w;
      heightSum += w * height;
      offsetSum += w * offset;
      heightProducts += w * height * offset;
      offsetProducts += w * outerProduct(offset, offset);
    }
  }
  float meanHeight = heightSum / total;
  vec3 meanOffset = offsetSum / total;
  vec3 covariance = heightProducts / total - meanHeight * meanOffset;
  mat3 spread = offsetProducts / total - outerProduct(meanOffset, meanOffset) + mat3(RIDGE);
  vec3 fit = inverse(spread) * covariance;

  // 当てはめた式に、残りの差の B スプラインを足す。障害物のセルでは差を 0 とみなす
  vec3 surface = vec3(fit.xy, 2.0 * fit.z);
  for (int j = 0; j < 4; j++) {
    for (int i = 0; i < 4; i++) {
      if (!isUsed[4 * j + i]) continue;
      float fitted = meanHeight + dot(fit, offsetFrom(f, i, j) - meanOffset);
      float difference = patchHeights[4 * j + i] - origin - fitted;
      surface += difference * vec3(
        slope[i].x * weight[j].y,
        weight[i].x * slope[j].y,
        bend[i].x * weight[j].y + weight[i].x * bend[j].y);
    }
  }
  return vec3(surface.xy / CELL_SIZE, surface.z / (CELL_SIZE * CELL_SIZE));
}

// 値を -1 から 1 に収める。QUIET_LEVEL より弱い波は、揺れが目立たないように抑える
float compress(float value) {
  float strength = abs(value);
  return value / (1.0 + strength) * strength / (QUIET_LEVEL + strength);
}

vec3 waterColor(vec3 surface, vec2 fromCenter) {
  float facing = compress(55.0 * dot(surface.xy, normalize(LIGHT.xy)));
  float focus = compress(0.5 * surface.z);
  float centrality = smoothstep(1.1, 0.0, length(fromCenter * vec2(0.8, 1.3)));
  vec3 depths = mix(vec3(0.010, 0.016, 0.030), vec3(0.020, 0.042, 0.070), centrality);

  vec3 normal = normalize(vec3(-22.0 * surface.xy, 1.0));
  vec3 halfway = normalize(LIGHT + vec3(0.0, 0.0, 1.0));
  float glint = pow(max(dot(normal, halfway), 0.0), 90.0);

  vec3 water = depths * (1.0 + 0.8 * focus)
    + vec3(0.16, 0.50, 0.72) * max(facing, 0.0)
    + vec3(0.13, 0.10, 0.34) * max(-facing, 0.0)
    + vec3(0.12, 0.22, 0.28) * max(focus, 0.0)
    + vec3(0.51, 0.57, 0.60) * glint;
  float luminance = dot(water, vec3(0.21, 0.72, 0.07));
  return BRIGHTNESS * max(mix(vec3(luminance), water, SATURATION), 0.0);
}

void main() {
  // 格子と同じく、左上を原点、下を +y とする
  vec2 pixel = vec2(gl_FragCoord.x, screenSize.y - gl_FragCoord.y);
  vec2 fromCenter = pixel - 0.5 * screenSize;
  vec2 gridSize = vec2(textureSize(heights, 0));
  vec2 cell = 0.5 * gridSize + fromCenter * cellsPerPixel - 0.5;

  vec3 water = waterColor(surfaceAt(cell), fromCenter / screenSize.y);
  float shade = clamp(fromCenter.y * cellsPerPixel / 50.0 + 0.5, 0.0, 1.0);
  vec3 textColor = mix(vec3(0.66, 0.77, 0.83), vec3(0.40, 0.53, 0.63), shade);
  float coverage = texelFetch(textImage, ivec2(pixel), 0).r;
  color = vec4(pow(mix(water, textColor, coverage), vec3(0.9)), 1.0);
}
