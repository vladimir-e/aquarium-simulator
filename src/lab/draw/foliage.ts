import type { PlantSpecies } from '../../index.js';
import { PLANTS } from './catalogue.js';
import { clearing } from './clearing.js';
import { disc, linear, radial, scatter, within, type Pen } from './pen.js';

/** Where in a plant a harm is done. */
export type LeafPlace = 'crown' | 'leaves' | 'base';

export interface PlantLevels {
  seed: number;
  /** 0–1 of its grown unit. */
  fullness: number;
  reserve: number;
  /** The share of its food it takes through its roots. */
  roots: number;
  /** How far built its next young one is. */
  offshoot: number;
  stain: LeafPlace | null;
}

const GRAINS = 26;

/** A plant cleared to glass, standing on the pen's origin `inch` units to the inch, with its reserve at its foot, its roots as thick as it feeds by them and `deep` pixels down, and its young one as far as it is built. `fine` is what its thin lines are drawn wider by. */
export function drawClearedPlant(pen: Pen, species: PlantSpecies, inch: number, { seed, fullness, reserve, roots, offshoot, stain }: PlantLevels, { deep, fine }: { deep: number; fine: number } = { deep: 30, fine: 1 }): void {
  const { draw, height, spread } = PLANTS[species];
  const reach = (spread / 2) * inch;
  const tall = height * inch;
  pen.lineCap = 'round';

  if (roots > 0) {
    pen.strokeStyle = 'rgba(11,118,163,.62)';
    scatter(Math.round(26 * roots), 7, (next) => {
      const [from, lean, down] = [(next() - 0.5) * reach * 0.36, (next() - 0.5) * reach * 0.9, deep * (0.45 + next() * 0.55)];
      pen.lineWidth = (0.7 + next() * 0.6) * fine;
      pen.beginPath();
      pen.moveTo(from, 0);
      pen.bezierCurveTo(from, down * 0.5, from + lean * 0.5, down * 0.5, from + lean, down);
      pen.stroke();
    });
  }

  if (offshoot > 0.02) {
    const at = reach * 0.74;
    pen.strokeStyle = 'rgba(11,118,163,.7)';
    pen.lineWidth = 1.4 * fine;
    pen.beginPath();
    pen.moveTo(0, -1);
    pen.quadraticCurveTo(at / 2, -9, at, -1);
    pen.stroke();
    within(pen, () => {
      pen.translate(at, 0);
      draw(clearing(pen, 0.32), inch * (0.16 + 0.24 * offshoot), seed + 1, 0.15 + 0.5 * offshoot);
    });
  }

  draw(clearing(pen, 0.3), inch, seed, fullness);
  if (stain) {
    within(pen, () => {
      const wash = 'rgba(192,30,92,.5)';
      const clear = 'rgba(192,30,92,0)';
      pen.globalCompositeOperation = 'source-atop';
      pen.fillStyle =
        stain === 'leaves'
          ? 'rgba(192,30,92,.34)'
          : stain === 'crown'
            ? linear(pen, [0, -tall], [0, -tall * 0.35], [[0, wash], [1, clear]])
            : radial(pen, [0, 0], reach * 0.7, [[0, wash], [1, clear]]);
      pen.fillRect(-reach * 1.3, -tall * 1.2, reach * 2.6, tall * 1.2 + 1);
    });
  }

  const thick = Math.min(5 * fine, Math.max(2.6 * fine, inch * 0.32));
  scatter(GRAINS, 11, (next, i) => {
    const [x, y, r] = [(next() + next() - 1) * reach * 0.3, -next() * thick * 2.4 - 1, thick * (0.42 + next() * 0.3)];
    if (i < GRAINS * reserve) disc(pen, x, y, r, radial(pen, [x, y], r, [[0, '#fff0b8'], [1, 'rgba(224,166,54,.95)']]));
    pen.beginPath();
    pen.arc(x, y, r, 0, Math.PI * 2);
    pen.strokeStyle = stain === 'base' ? '#c01e5c' : 'rgba(176,120,30,.65)';
    pen.lineWidth = 0.6 * fine;
    pen.stroke();
  });
}
