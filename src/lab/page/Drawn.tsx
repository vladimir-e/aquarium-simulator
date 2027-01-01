import { useLayoutEffect, useRef, type ReactElement } from 'react';
import type { Pen } from '../draw/pen.js';

const RATIO = 2;

export interface Size {
  width: number;
  height: number;
}

/** A drawing made again only when what it shows, `of`, has changed enough to see. */
export function Drawn({ of, label, width, height, draw }: Size & { of: string; label: string; draw: (pen: Pen) => void }): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const pen = canvas.current?.getContext('2d');
    if (!pen) return;
    pen.setTransform(RATIO, 0, 0, RATIO, 0, 0);
    pen.clearRect(0, 0, width, height);
    pen.lineJoin = 'round';
    draw(pen);
  }, [of, width, height]);
  return <canvas ref={canvas} width={width * RATIO} height={height * RATIO} style={{ width, height }} role="img" aria-label={label} />;
}

/** How finely a level shows: to a fiftieth of full. */
export const seen = (levels: object): string => JSON.stringify(levels, (_, value: unknown) => (typeof value === 'number' ? Math.round(value * 50) / 50 : value));
