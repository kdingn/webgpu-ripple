#version 300 es
precision highp float;
precision highp sampler2D;

// 水面の高さ [m]。1 画素が 1 セル。障害物のセルには大きな値が入る
uniform sampler2D heights;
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

// これより大きい値は、水ではなく障害物のセルを表す
const float OBSTACLE_HEIGHT = 0.1;

// 4 × 4 セルの高さ patchHeights の中で、2 つのセルの間に障害物があるか
bool isSeparated(float patchHeights[16], ivec2 from, ivec2 to) {
  ivec2 delta = to - from;
  int count = max(abs(delta.x), abs(delta.y));
  for (int n = 1; n < count; n++) {
    vec2 between = vec2(from) + vec2(delta) * float(n) / float(count);
    // 2 つのセルのちょうど間を通るときは、両方が障害物のときだけ遮る
    ivec2 a = ivec2(between + 0.49);
    ivec2 b = ivec2(between + 0.51);
    float lower = min(patchHeights[4 * a.y + a.x], patchHeights[4 * b.y + b.x]);
    if (lower > OBSTACLE_HEIGHT) return true;
  }
  return false;
}

// 水面の傾き (x, y) と曲率 (z)。セルの間は 3 次 B スプラインで滑らかにつなぐ。
// 文字の向こう側の波が透けて見えないように、最も近い水のセルと同じ側だけの加重平均をとる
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
  ivec2 nearest = ivec2(0);
  float nearestWeight = 0.0;
  for (int j = 0; j < 4; j++) {
    for (int i = 0; i < 4; i++) {
      ivec2 neighbor = ivec2(base) + ivec2(i, j) - 1;
      float h = texelFetch(heights, clamp(neighbor, ivec2(0), lastCell), 0).r;
      patchHeights[4 * j + i] = h;
      float w = weight[i].x * weight[j].y;
      if (h < OBSTACLE_HEIGHT && w > nearestWeight) {
        nearest = ivec2(i, j);
        nearestWeight = w;
      }
    }
  }

  // 高さの加重和と重みの和。xy は 1 階微分、z はラプラシアン、w は値
  vec4 heightSum = vec4(0.0);
  vec4 weightSum = vec4(0.0);
  for (int j = 0; j < 4; j++) {
    for (int i = 0; i < 4; i++) {
      float h = patchHeights[4 * j + i];
      if (h > OBSTACLE_HEIGHT) continue;
      if (isSeparated(patchHeights, nearest, ivec2(i, j))) continue;
      vec4 w = vec4(
        slope[i].x * weight[j].y,
        weight[i].x * slope[j].y,
        bend[i].x * weight[j].y + weight[i].x * bend[j].y,
        weight[i].x * weight[j].y);
      heightSum += h * w;
      weightSum += w;
    }
  }
  // 商の微分
  float total = max(weightSum.w, 0.05);
  float mean = heightSum.w / total;
  vec2 gradient = (heightSum.xy - mean * weightSum.xy) / total;
  float laplacian = (heightSum.z - mean * weightSum.z
    - 2.0 * dot(gradient, weightSum.xy)) / total;
  // 周りに障害物が多い所では値が不安定になるので、平らに近づける。曲率は特に乱れやすい
  gradient *= smoothstep(0.0, 0.4, weightSum.w);
  laplacian *= smoothstep(0.6, 1.0, weightSum.w);
  return vec3(gradient / CELL_SIZE, laplacian / (CELL_SIZE * CELL_SIZE));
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
