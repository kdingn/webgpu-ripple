import { GRID_SIZE } from "./grid.ts";
import type { WaterSurface } from "./playback.ts";
import { TextImage } from "./textImage.ts";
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
const PASSAGES_UNIT = 2;

/** 真上から見た水面と、その上の文字を描く */
export class Renderer {
  readonly #canvas: HTMLCanvasElement;
  readonly #gl: WebGL2RenderingContext;
  readonly #program: WebGLProgram;
  readonly #textImage = new TextImage();
  #cellsPerPixel = 1;
  /** 最後に描いた passages */
  #passages: Uint8Array | undefined;

  constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.#canvas = canvas;
    this.#gl = gl;
    this.#program = createProgram(gl);
    gl.useProgram(this.#program);
    gl.uniform1i(this.#uniform("heights"), HEIGHTS_UNIT);
    gl.uniform1i(this.#uniform("textImage"), TEXT_UNIT);
    gl.uniform1i(this.#uniform("passages"), PASSAGES_UNIT);

    createTexture(gl, TEXT_UNIT);
    createTexture(gl, HEIGHTS_UNIT);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R32F, GRID_SIZE, GRID_SIZE);
    createTexture(gl, PASSAGES_UNIT);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8UI, GRID_SIZE, GRID_SIZE);

    // 文字の縁の半透明な画素が、不透明な白にならないようにする
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  }

  /** 画面の画素数と、1 画素あたりのセル数を変える。このあと drawText で文字を描き直す */
  resize(width: number, height: number, cellsPerPixel: number): void {
    const gl = this.#gl;
    this.#canvas.width = width;
    this.#canvas.height = height;
    this.#textImage.resize(width, height);
    this.#cellsPerPixel = cellsPerPixel;
    gl.viewport(0, 0, width, height);
    gl.uniform2f(this.#uniform("screenSize"), width, height);
    gl.uniform1f(this.#uniform("cellsPerPixel"), cellsPerPixel);
  }

  /** 文字は画面の解像度で描き、縁を滑らかに保つ */
  drawText(letters: readonly MovingLetter[]): void {
    const gl = this.#gl;
    this.#textImage.draw(letters, 1 / this.#cellsPerPixel);
    gl.activeTexture(gl.TEXTURE0 + TEXT_UNIT);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8,
      gl.RED,
      gl.UNSIGNED_BYTE,
      this.#textImage.canvas,
    );
  }

  draw({ heights, passages }: WaterSurface): void {
    const gl = this.#gl;
    if (passages !== this.#passages) {
      gl.activeTexture(gl.TEXTURE0 + PASSAGES_UNIT);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        GRID_SIZE,
        GRID_SIZE,
        gl.RED_INTEGER,
        gl.UNSIGNED_BYTE,
        passages,
      );
      this.#passages = passages;
    }
    gl.activeTexture(gl.TEXTURE0 + HEIGHTS_UNIT);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      GRID_SIZE,
      GRID_SIZE,
      gl.RED,
      gl.FLOAT,
      heights,
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  #uniform(name: string): WebGLUniformLocation | null {
    return this.#gl.getUniformLocation(this.#program, name);
  }
}

function createTexture(gl: WebGL2RenderingContext, unit: number): void {
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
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
