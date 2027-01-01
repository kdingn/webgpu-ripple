import type { SimLayout } from "./simWorker.ts";
import { fillLetter } from "./textLayout.ts";
import type { MovingLetter } from "./textMotion.ts";
import fragmentSource from "./water.frag?raw";

// 画面全体を覆う 1 つの三角形
const VERTEX_SOURCE = `#version 300 es
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4(corner * 4.0 - 1.0, 0.0, 1.0);
}`;

const HEIGHTS_UNIT = 0;
const TEXT_UNIT = 1;

/** 真上から見た水面と、その上の文字を描く */
export class Renderer {
  readonly #canvas: HTMLCanvasElement;
  readonly #gl: WebGL2RenderingContext;
  readonly #layout: SimLayout;
  readonly #program: WebGLProgram;
  readonly #textures: WebGLTexture[];
  readonly #textContext: OffscreenCanvasRenderingContext2D;
  #cellsPerPixel = 1;

  constructor(
    canvas: HTMLCanvasElement,
    gl: WebGL2RenderingContext,
    layout: SimLayout,
  ) {
    this.#canvas = canvas;
    this.#gl = gl;
    this.#layout = layout;
    this.#program = createProgram(gl);
    gl.useProgram(this.#program);
    gl.uniform1i(this.#uniform("heights"), HEIGHTS_UNIT);
    gl.uniform1i(this.#uniform("textImage"), TEXT_UNIT);

    const { gridWidth, gridHeight } = layout;
    const textTexture = createTexture(gl, TEXT_UNIT);
    const heightsTexture = createTexture(gl, HEIGHTS_UNIT);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R32F, gridWidth, gridHeight);
    this.#textures = [textTexture, heightsTexture];

    const textContext = new OffscreenCanvas(1, 1).getContext("2d");
    if (!textContext) throw new Error("Renderer: 2D canvas is not available");
    this.#textContext = textContext;
    // 文字の縁の半透明な画素が、不透明な白にならないようにする
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  }

  /** 画面の画素数と、1 画素あたりのセル数を変える。このあと drawText で文字を描き直す */
  resize(width: number, height: number, cellsPerPixel: number): void {
    const gl = this.#gl;
    this.#canvas.width = width;
    this.#canvas.height = height;
    this.#textContext.canvas.width = width;
    this.#textContext.canvas.height = height;
    this.#cellsPerPixel = cellsPerPixel;
    gl.viewport(0, 0, width, height);
    gl.uniform2f(this.#uniform("screenSize"), width, height);
    gl.uniform1f(this.#uniform("cellsPerPixel"), cellsPerPixel);
  }

  /** 文字は画面の解像度で描き、縁を滑らかに保つ */
  drawText(letters: readonly MovingLetter[]): void {
    const gl = this.#gl;
    const context = this.#textContext;
    context.clearRect(0, 0, context.canvas.width, context.canvas.height);
    for (const letter of letters) {
      context.globalAlpha = letter.opacity;
      fillLetter(context, letter, 1 / this.#cellsPerPixel);
    }
    gl.activeTexture(gl.TEXTURE0 + TEXT_UNIT);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8,
      gl.RED,
      gl.UNSIGNED_BYTE,
      context.canvas,
    );
  }

  draw(heights: Float32Array): void {
    const gl = this.#gl;
    const { gridWidth, gridHeight } = this.#layout;
    gl.activeTexture(gl.TEXTURE0 + HEIGHTS_UNIT);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      gridWidth,
      gridHeight,
      gl.RED,
      gl.FLOAT,
      heights,
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose(): void {
    for (const texture of this.#textures) this.#gl.deleteTexture(texture);
    this.#gl.deleteProgram(this.#program);
  }

  #uniform(name: string): WebGLUniformLocation | null {
    return this.#gl.getUniformLocation(this.#program, name);
  }
}

function createTexture(gl: WebGL2RenderingContext, unit: number): WebGLTexture {
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

function createProgram(gl: WebGL2RenderingContext): WebGLProgram {
  const program = gl.createProgram();
  const attachShader = (type: number, source: string) => {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("Renderer: could not create a shader");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(`Renderer: ${gl.getShaderInfoLog(shader)}`);
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  };
  attachShader(gl.VERTEX_SHADER, VERTEX_SOURCE);
  attachShader(gl.FRAGMENT_SHADER, fragmentSource);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`Renderer: ${gl.getProgramInfoLog(program)}`);
  }
  return program;
}
