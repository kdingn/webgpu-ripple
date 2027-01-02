import { GRID_SIZE } from "./grid.ts";
import { textDistance } from "./textDistance.ts";
import type { TextLayout } from "./textLayout.ts";

export interface TextRequest {
  text: string;
  layout: TextLayout;
}

/** TextRequest のたびに、文字の縁までの距離（Float64Array）が返る */
self.onmessage = ({ data }: MessageEvent<TextRequest>) => {
  const distance = textDistance(data.text, data.layout, GRID_SIZE);
  self.postMessage(distance, { transfer: [distance.buffer] });
};
