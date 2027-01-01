import { mix, rgb, type Pen, type Rgb } from './pen.js';

/** What dark and light turn to in glass. */
const BONE: Rgb = [58, 110, 138];
const GLASS: Rgb = [240, 247, 250];

/** Darker than this is a pupil, and stays. */
const PUPIL = 0.1;

type Colour = readonly [...Rgb, alpha: number];

function read(colour: string): Colour | null {
  const hex = /^#([0-9a-f]{6})$/i.exec(colour)?.[1];
  if (hex) return [...([0, 2, 4].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as unknown as Rgb), 1];
  const parts = /^rgba?\(([^)]+)\)$/.exec(colour)?.[1]?.split(',').map(Number);
  return parts ? [parts[0]!, parts[1]!, parts[2]!, parts[3] ?? 1] : null;
}

/** A colour of a living thing as the same thing has it cleared to glass, `ghost` of the living colour left in it. */
export function cleared(colour: string, ghost: number): string {
  const living = read(colour);
  if (!living) return colour;
  const [r, g, b, alpha] = living;
  const light = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
  return light < PUPIL ? colour : rgb(mix(mix(BONE, GLASS, light ** 0.45), [r, g, b], ghost), alpha * 0.86);
}

/** A pen that draws whatever is drawn with it cleared to glass: every shape as it lives, and hardly any of its colour. */
export function clearing(pen: Pen, ghost = 0.15): Pen {
  const gradient = (made: CanvasGradient): CanvasGradient => {
    const add = made.addColorStop.bind(made);
    made.addColorStop = (offset, colour): void => add(offset, cleared(colour, ghost));
    return made;
  };
  return new Proxy(pen, {
    get: (own, name): unknown => {
      const value: unknown = Reflect.get(own, name, own);
      if (typeof value !== 'function') return value;
      const call = value.bind(own) as (...args: unknown[]) => unknown;
      return name === 'createLinearGradient' || name === 'createRadialGradient' ? (...args: unknown[]): unknown => gradient(call(...args) as CanvasGradient) : call;
    },
    set: (own, name, value): boolean => Reflect.set(own, name, (name === 'fillStyle' || name === 'strokeStyle') && typeof value === 'string' ? cleared(value, ghost) : value, own),
  });
}
