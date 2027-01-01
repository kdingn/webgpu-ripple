/** 文字を格子の上に収める大きさ。単位はセル */
export interface TextLayout {
  maxWidth: number;
  maxFontSize: number;
  /** 格子の中央から文字の中央まで。上が負 */
  centerY: number;
  /** 空白で改行する */
  breaksAtSpaces: boolean;
}

/** 1 文字の位置と大きさ。単位はセルで、格子の中央を原点とする */
export interface Letter {
  character: string;
  /** 書き始めの左端 */
  x: number;
  /** 文字の下の基準線 */
  y: number;
  fontSize: number;
}

const FONT_FAMILY = '"Noto Sans", "Segoe UI", system-ui, sans-serif';
/** 以下はフォントの大きさに対する比 */
const LETTER_SPACING = 0.08;
const LINE_HEIGHT = 1.25;
/** 文字の縦の中心から、文字の下の基準線まで */
const BASELINE_OFFSET = 0.36;

const segmenter = new Intl.Segmenter();

/** 文字を中央に並べる。width と height は全体の大きさ [セル] */
export function arrangeText(
  text: string,
  { maxWidth, maxFontSize, centerY, breaksAtSpaces }: TextLayout,
): { letters: Letter[]; width: number; height: number } {
  const context = new OffscreenCanvas(1, 1).getContext("2d");
  if (!context) throw new Error("arrangeText: 2D canvas is not available");
  const referenceSize = 100;
  setFont(context, referenceSize);

  const trimmed = text.trim();
  const lines = (breaksAtSpaces ? trimmed.split(/\s+/) : [trimmed]).map(
    (line) => {
      const characters = Array.from(segmenter.segment(line), (s) => s.segment);
      // 字詰めを保つため、1 文字ずつではなく先頭からの幅を測る
      const starts = characters.map(
        (_, i) =>
          context.measureText(characters.slice(0, i).join("")).width /
            referenceSize +
          i * LETTER_SPACING,
      );
      const box = context.measureText(line);
      const inkLeft = -box.actualBoundingBoxLeft / referenceSize;
      const inkRight =
        box.actualBoundingBoxRight / referenceSize +
        Math.max(0, characters.length - 1) * LETTER_SPACING;
      return { characters, starts, inkLeft, width: inkRight - inkLeft };
    },
  );

  const widest = Math.max(...lines.map(({ width }) => width));
  const fontSize = Math.min(maxFontSize, maxWidth / widest);
  const letters = lines.flatMap(({ characters, starts, inkLeft, width }, i) => {
    const lineY = (i - (lines.length - 1) / 2) * LINE_HEIGHT;
    return characters.map((character, j) => ({
      character,
      x: (starts[j] - inkLeft - width / 2) * fontSize,
      y: centerY + (lineY + BASELINE_OFFSET) * fontSize,
      fontSize,
    }));
  });
  return {
    letters,
    width: widest * fontSize,
    height: lines.length * LINE_HEIGHT * fontSize,
  };
}

/** 描画先の中央を原点として、文字を塗る */
export function fillLetter(
  context: OffscreenCanvasRenderingContext2D,
  { character, x, y, fontSize }: Letter,
  pixelsPerCell: number,
): void {
  setFont(context, fontSize * pixelsPerCell);
  context.fillStyle = "#fff";
  context.fillText(
    character,
    context.canvas.width / 2 + x * pixelsPerCell,
    context.canvas.height / 2 + y * pixelsPerCell,
  );
}

function setFont(
  context: OffscreenCanvasRenderingContext2D,
  pixelSize: number,
): void {
  context.font = `${pixelSize}px ${FONT_FAMILY}`;
}
