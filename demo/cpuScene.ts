import { Playback } from "./playback.ts";
import { Renderer } from "./renderer.ts";
import type { Scene } from "./scene.ts";

/** CPU で計算し、WebGL2 で描く。WebGL2 が使えなければ undefined を返す */
export function createCpuScene(canvas: HTMLCanvasElement): Scene | undefined {
  const gl = canvas.getContext("webgl2");
  if (!gl) return undefined;
  const renderer = new Renderer(canvas, gl);
  const playback = new Playback();
  return {
    addDrop: (drop) => playback.addDrop(drop),
    setText: (text, layout) => playback.setText(text, layout),
    resize: (...screen) => renderer.resize(...screen),
    drawText: (letters) => renderer.drawText(letters),
    draw: (elapsed) => renderer.draw(playback.advance(elapsed)),
  };
}
