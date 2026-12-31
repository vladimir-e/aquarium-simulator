import type { Detail } from '../draw/animals.js';
import { ANIMALS, type AnimalSpecies } from '../draw/catalogue.js';
import type { Pen } from '../draw/pen.js';

export function surface(width: number, height: number): { canvas: HTMLCanvasElement; pen: Pen } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(width));
  canvas.height = Math.max(1, Math.ceil(height));
  const pen = canvas.getContext('2d')!;
  pen.lineJoin = 'round';
  return { canvas, pen };
}

/** Sizes a sprite is kept at, each this much larger than the last, so a growing fish needs a new one only now and then. */
const STEP = 1.08;

const sizeStep = (pixels: number): number => Math.max(0, Math.ceil(Math.log(pixels) / Math.log(STEP)));

const detailAt = (pixels: number): Detail => (pixels < 16 ? 'speck' : pixels < 44 ? 'far' : 'whole');

const kept = new Map<string, HTMLCanvasElement>();

function animalSprite(species: AnimalSpecies, pixels: number): HTMLCanvasElement {
  const step = sizeStep(pixels);
  const key = `${species} ${step}`;
  const found = kept.get(key);
  if (found) return found;
  const { draw, frame } = ANIMALS[species];
  const unit = STEP ** step;
  const { canvas, pen } = surface((frame[2] - frame[0]) * unit, (frame[3] - frame[1]) * unit);
  pen.scale(unit, unit);
  pen.translate(-frame[0], -frame[1]);
  draw(pen, detailAt(pixels));
  kept.set(key, canvas);
  return canvas;
}

export interface Pose {
  x: number;
  y: number;
  length: number;
  /** −1 to 1: which way it faces, and how far round it has turned. */
  facing: number;
  phase: number;
  alpha: number;
}

const STILL = new Set(['bed', 'glass']);

/** An animal swimming: its picture cut across into slices, foreshortened toward the tail as it beats. */
export function drawAnimal(pen: Pen, species: AnimalSpecies, { x, y, length, facing, phase, alpha }: Pose, ratio: number): void {
  const sprite = animalSprite(species, length * ratio);
  const { frame, level } = ANIMALS[species];
  const [left, top, right, bottom] = frame;
  const slices = length < 7 || (STILL.has(level) && species !== 'corydoras') ? 1 : length < 16 ? 5 : 10;
  pen.save();
  pen.translate(x, y);
  pen.scale(facing, 1);
  pen.globalAlpha = alpha;
  if (slices === 1) {
    pen.drawImage(sprite, (left - 0.5) * length, top * length, (right - left) * length, (bottom - top) * length);
  } else {
    const [cut, full] = [sprite.width / slices, ((right - left) * length) / slices];
    let edge = (right - 0.5) * length;
    for (let i = 0; i < slices; i++) {
      const along = i / slices;
      const bend = Math.max(0, along - 0.35) / 0.65;
      const beat = Math.sin(phase - along * 2.4);
      const width = full * (1 - bend * 0.42 * (0.5 + 0.5 * beat));
      edge -= width;
      pen.drawImage(sprite, sprite.width - (i + 1) * cut, 0, cut, sprite.height, edge - 0.35, top * length + beat * bend * length * 0.012, width + 0.7, (bottom - top) * length);
    }
  }
  pen.restore();
}
