import { DEFAULT_CONFIG, applyAction, createSimulation, type Action, type SimulationConfig, type SimulationState } from '../index.js';
import type { Pen } from './draw/pen.js';

/** Where a canvas throws: at which arguments of a call it takes no number under nothing. */
const RADII: Record<string, readonly number[]> = { arc: [2], ellipse: [2, 3], arcTo: [4], createRadialGradient: [2, 5], roundRect: [4] };

const gradient = {
  addColorStop: (offset: number): void => {
    if (!(offset >= 0 && offset <= 1)) throw new Error(`addColorStop(${offset})`);
  },
};

export interface TestPen {
  pen: Pen;
  marks: () => number;
  /** How each picture was laid down, and at what alpha. */
  pictures: { image: HTMLCanvasElement; alpha: number }[];
}

/** A pen that counts the marks it makes, and throws where a canvas would or where it would draw nothing without a word. */
export function testPen(): TestPen {
  let marks = 0;
  const pictures: TestPen['pictures'] = [];
  const pen = new Proxy({ globalAlpha: 1 } as Record<string, unknown>, {
    get: (own, name: string): unknown =>
      own[name] ??
      ((...args: unknown[]): unknown => {
        const says = `${name}(${args.join()})`;
        for (const arg of args) if (typeof arg === 'number' && !Number.isFinite(arg)) throw new Error(says);
        for (const at of RADII[name] ?? []) if ((args[at] as number) < 0) throw new Error(says);
        if (name === 'drawImage') pictures.push({ image: args[0] as HTMLCanvasElement, alpha: own.globalAlpha as number });
        if (['fill', 'stroke', 'fillRect', 'strokeRect'].includes(name)) marks++;
        return name.startsWith('create') ? gradient : undefined;
      }),
  });
  return { pen: pen as unknown as Pen, marks: () => marks, pictures };
}

/** A tank a test builds: new, at 2 pm, with what these actions put in it. Every one has to take. */
export function tankOf(kit: Partial<SimulationConfig>, ...actions: Action[]): SimulationState {
  const empty = { ...createSimulation({ tankCapacity: 150, ...kit }, 1), tick: 14 };
  return actions.reduce((state, action) => {
    const { state: after } = applyAction(state, action, DEFAULT_CONFIG);
    if (after === state) throw new Error(`The tank does not take ${JSON.stringify(action)}`);
    return after;
  }, empty);
}

export const fishOf = (count: number, species: Extract<Action, { type: 'addFish' }>['species']): Action[] =>
  Array.from({ length: count }, () => ({ type: 'addFish', species, size: 60 }));
