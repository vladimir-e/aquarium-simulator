import { disc, linear, rgb, scatter, type Pen } from './pen.js';

export interface Pane {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Units to the inch. */
  inch: number;
}

/** A bloom as it stands between the reader and the tank: laid over the front pane, `coverage` of 100 of its habitat full. */
export type BloomDraw = (pen: Pen, pane: Pane, coverage: number, seed: number) => void;

/** Share of the look of heavy green water a coverage has: it reads as green well before the column is full. */
export const greenness = (coverage: number): number => Math.min(1, coverage / 30);

export const greenWater: BloomDraw = (pen, { x, y, width, height }, coverage) => {
  const strength = greenness(coverage);
  pen.fillStyle = linear(pen, [x, y], [x, y + height], [
    [0, rgb([176, 210, 108], strength * 0.46)],
    [1, rgb([84, 130, 52], strength * 0.54)],
  ]);
  pen.fillRect(x, y, width, height);
};

export const film: BloomDraw = (pen, { x, y, width, height, inch }, coverage, seed) => {
  scatter(Math.round(Math.min(900, coverage * 22)), seed, (next) => {
    const at = [x + next() * width, y + height * (1 - next() ** 1.6)] as const;
    const r = ((1 + next() * 5) * inch) / 12;
    disc(pen, ...at, r, `rgba(${Math.round(88 + next() * 40)},${Math.round(116 + next() * 30)},40,${0.05 + next() * 0.12})`);
  });
};
