import { Playback } from "./playback.ts";
import { Renderer } from "./renderer.ts";
import type { SimLayout } from "./simWorker.ts";
import { arrangeText } from "./textLayout.ts";
import { TextMotion } from "./textMotion.ts";

/** 画面の外に隠す、格子の端のセル数。波はここで消え、反対側に出てこない */
const HIDDEN_CELLS = 28;
/** ドラッグ中に水滴を落とす間隔 [セル] */
const DRAG_SPACING = 5;
const CLICK_DEPTH = 1e-3;
const DRAG_DEPTH = 3e-4;

const wideLayout: SimLayout = {
  gridWidth: 512,
  gridHeight: 256,
  textLayout: { maxWidth: 277, maxFontSize: 36, breaksAtSpaces: false },
};
// 2 つの配置が切り替わる比率で、文字の見た目の大きさが揃う
const narrowLayout: SimLayout = {
  gridWidth: 256,
  gridHeight: 256,
  textLayout: { maxWidth: 80, maxFontSize: 24, breaksAtSpaces: true },
};

function layoutForScreen(): SimLayout {
  return innerWidth / innerHeight > 1.5 ? wideLayout : narrowLayout;
}

function start(
  canvas: HTMLCanvasElement,
  gl: WebGL2RenderingContext,
  textInput: HTMLInputElement,
): void {
  let layout = layoutForScreen();
  let renderer = new Renderer(canvas, gl, layout);
  let playback = new Playback(layout, textInput.value);
  const textMotion = new TextMotion();
  let needsResize = true;

  const cellsPerCssPixel = () =>
    Math.min(
      (layout.gridWidth - 2 * HIDDEN_CELLS) / innerWidth,
      (layout.gridHeight - 2 * HIDDEN_CELLS) / innerHeight,
    );
  const cellAt = ({ clientX, clientY }: PointerEvent) => {
    const scale = cellsPerCssPixel();
    return {
      x: layout.gridWidth / 2 + (clientX - innerWidth / 2) * scale - 0.5,
      y: layout.gridHeight / 2 + (clientY - innerHeight / 2) * scale - 0.5,
    };
  };
  const addFirstDrop = () =>
    playback.addDrop({
      x: 0.3 * layout.gridWidth,
      y: 0.3 * layout.gridHeight,
      depth: CLICK_DEPTH,
    });

  const moveText = () =>
    textMotion.moveTo(arrangeText(textInput.value, layout.textLayout).letters);

  const resize = () => {
    const nextLayout = layoutForScreen();
    if (nextLayout !== layout) {
      const previousScale = cellsPerCssPixel();
      playback.stop();
      renderer.dispose();
      layout = nextLayout;
      renderer = new Renderer(canvas, gl, layout);
      playback = new Playback(layout, textInput.value);
      addFirstDrop();
      textMotion.rescale(cellsPerCssPixel() / previousScale);
      moveText();
    }
    const pixelRatio = Math.min(devicePixelRatio, 2);
    renderer.resize(
      Math.round(innerWidth * pixelRatio),
      Math.round(innerHeight * pixelRatio),
      cellsPerCssPixel() / pixelRatio,
    );
    renderer.drawText(textMotion.letters);
  };
  addEventListener("resize", () => {
    needsResize = true;
  });

  const updateText = () => {
    moveText();
    playback.setText(textInput.value);
  };
  // 日本語などの変換中は、確定するまで待つ
  textInput.addEventListener("input", (event) => {
    if (!(event as InputEvent).isComposing) updateText();
  });
  textInput.addEventListener("compositionend", updateText);

  let lastDrop: { x: number; y: number } | undefined;
  canvas.addEventListener("pointerdown", (event) => {
    canvas.setPointerCapture(event.pointerId);
    lastDrop = cellAt(event);
    playback.addDrop({ ...lastDrop, depth: CLICK_DEPTH });
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!lastDrop) return;
    const cell = cellAt(event);
    const moved = Math.hypot(cell.x - lastDrop.x, cell.y - lastDrop.y);
    if (moved < DRAG_SPACING) return;
    lastDrop = cell;
    playback.addDrop({ ...cell, depth: DRAG_DEPTH });
  });
  canvas.addEventListener("lostpointercapture", () => {
    lastDrop = undefined;
  });

  addFirstDrop();
  moveText();
  let previousTime = performance.now();
  const frame = (time: number) => {
    // 別のタブから戻ったときに、一気に進まないようにする
    const elapsed = Math.min(0.1, Math.max(0, time - previousTime) / 1000);
    previousTime = time;
    if (needsResize) {
      needsResize = false;
      resize();
    }
    if (textMotion.advance(elapsed)) renderer.drawText(textMotion.letters);
    renderer.draw(playback.advance(elapsed));
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

const canvas = document.querySelector("canvas")!;
const controls = document.querySelector("label")!;
const textInput = document.querySelector("input")!;
const gl = canvas.getContext("webgl2");
if (gl) {
  start(canvas, gl, textInput);
} else {
  canvas.hidden = true;
  controls.textContent = "This browser cannot show the water";
}
