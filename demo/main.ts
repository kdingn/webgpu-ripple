import { GRID_SIZE } from "./grid.ts";
import { Playback } from "./playback.ts";
import { Renderer } from "./renderer.ts";
import { arrangeText, type TextLayout } from "./textLayout.ts";
import { TextMotion } from "./textMotion.ts";

/** 画面の外に隠す、格子の端のセル数。波はここで消え、反対側に出てこない */
const HIDDEN_CELLS = 28;
/** ドラッグ中に水滴を落とす間隔 [セル] */
const DRAG_SPACING = 14;
const CLICK_DEPTH = 1e-3;
const DRAG_DEPTH = 3e-4;
/** 操作がないときに水滴を落とす間隔の、最短と最長 [s] */
const IDLE_DROP_INTERVAL = [10, 15];

/** 横長の画面では 1 行、それ以外では空白で改行する */
const ONE_LINE: TextLayout = {
  maxWidth: 160,
  maxFontSize: 20,
  centerY: -10,
  breaksAtSpaces: false,
};
const STACKED: TextLayout = { ...ONE_LINE, maxWidth: 80, breaksAtSpaces: true };

function randomIdleWait(): number {
  const [shortest, longest] = IDLE_DROP_INTERVAL;
  return shortest + Math.random() * (longest - shortest);
}

function layoutForScreen(): TextLayout {
  return innerWidth / innerHeight > 1.5 ? ONE_LINE : STACKED;
}

function start(
  canvas: HTMLCanvasElement,
  gl: WebGL2RenderingContext,
  textInput: HTMLInputElement,
): void {
  let layout = layoutForScreen();
  const renderer = new Renderer(canvas, gl);
  const playback = new Playback();
  const textMotion = new TextMotion();
  let needsResize = true;

  const cellsPerCssPixel = () =>
    (GRID_SIZE - 2 * HIDDEN_CELLS) / Math.max(innerWidth, innerHeight);
  const cellAt = ({ clientX, clientY }: PointerEvent) => {
    const scale = cellsPerCssPixel();
    return {
      x: GRID_SIZE / 2 + (clientX - innerWidth / 2) * scale - 0.5,
      y: GRID_SIZE / 2 + (clientY - innerHeight / 2) * scale - 0.5,
    };
  };

  const allowsIdleDrops = !matchMedia("(prefers-reduced-motion: reduce)")
    .matches;
  let idleWait = randomIdleWait();
  const postponeIdleDrop = () => {
    idleWait = randomIdleWait();
  };
  const addIdleDrop = () => {
    const randomOffset = (screenLength: number) =>
      0.8 * (Math.random() - 0.5) * screenLength * cellsPerCssPixel();
    playback.addDrop({
      x: GRID_SIZE / 2 + randomOffset(innerWidth),
      y: GRID_SIZE / 2 + randomOffset(innerHeight),
      depth: CLICK_DEPTH,
    });
  };

  const updateText = () => {
    textMotion.moveTo(arrangeText(textInput.value, layout).letters);
    playback.setText(textInput.value, layout);
  };

  const resize = () => {
    const nextLayout = layoutForScreen();
    if (nextLayout !== layout) {
      layout = nextLayout;
      updateText();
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

  const acceptInput = () => {
    updateText();
    postponeIdleDrop();
  };
  // 日本語などの変換中は、確定するまで待つ
  textInput.addEventListener("input", (event) => {
    if (!(event as InputEvent).isComposing) acceptInput();
  });
  textInput.addEventListener("compositionend", acceptInput);

  let lastDrop: { x: number; y: number } | undefined;
  canvas.addEventListener("pointerdown", (event) => {
    canvas.setPointerCapture(event.pointerId);
    lastDrop = cellAt(event);
    playback.addDrop({ ...lastDrop, depth: CLICK_DEPTH });
    postponeIdleDrop();
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!lastDrop) return;
    const cell = cellAt(event);
    const moved = Math.hypot(cell.x - lastDrop.x, cell.y - lastDrop.y);
    if (moved < DRAG_SPACING) return;
    lastDrop = cell;
    playback.addDrop({ ...cell, depth: DRAG_DEPTH });
    postponeIdleDrop();
  });
  canvas.addEventListener("lostpointercapture", () => {
    lastDrop = undefined;
  });

  playback.addDrop({
    x: 0.3 * GRID_SIZE,
    y: 0.4 * GRID_SIZE,
    depth: CLICK_DEPTH,
  });
  updateText();
  let previousTime = performance.now();
  const frame = (time: number) => {
    // 別のタブから戻ったときに、一気に進まないようにする
    const elapsed = Math.min(0.1, Math.max(0, time - previousTime) / 1000);
    previousTime = time;
    if (needsResize) {
      needsResize = false;
      resize();
    }
    idleWait -= elapsed;
    if (allowsIdleDrops && idleWait <= 0) {
      postponeIdleDrop();
      addIdleDrop();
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
