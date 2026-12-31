import { useLayoutEffect, useRef, type ReactElement } from 'react';
import { ANIMALS, PLANTS, isAnimal, type Species } from '../draw/catalogue.js';

const RATIO = 2;

/** One of a species, filling the frame it is given. */
export function Portrait({ species, width, height }: { species: Species; width: number; height: number }): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const pen = canvas.current?.getContext('2d');
    if (!pen) return;
    pen.setTransform(RATIO, 0, 0, RATIO, 0, 0);
    pen.clearRect(0, 0, width, height);
    pen.lineJoin = 'round';
    if (isAnimal(species)) {
      const { draw, frame } = ANIMALS[species];
      const [left, top, right, bottom] = frame;
      const unit = Math.min(width / (right - left), height / (bottom - top)) * 0.94;
      pen.translate(width / 2 - ((left + right) / 2) * unit, height / 2 - ((top + bottom) / 2) * unit);
      pen.scale(unit, unit);
      draw(pen, 'whole');
    } else {
      const drawing = PLANTS[species];
      const inch = Math.min((width * 1.1) / drawing.spread, (height * 0.94) / drawing.height);
      pen.translate(width / 2, height - 2);
      drawing.draw(pen, inch, 5, 0.9);
    }
  }, [species, width, height]);
  return <canvas ref={canvas} width={width * RATIO} height={height * RATIO} style={{ width, height }} aria-hidden="true" />;
}
