import { useLayoutEffect, useRef, type ReactElement } from 'react';
import type { PlantSpecies, SimulationState } from '../../index.js';
import { drawCleared } from '../draw/anatomy.js';
import { ANIMALS, PLANTS, type AnimalSpecies } from '../draw/catalogue.js';
import { drawClearedPlant } from '../draw/foliage.js';
import { linear, polygon, within, type Pen } from '../draw/pen.js';
import { lightOf } from '../lenses/limits.js';
import type { Body } from './holds.js';

export const SPECIMEN = { width: 252, height: 208 } as const;
const RATIO = 2;

/** A drawing made again only when what it shows has changed enough to see. */
function Drawn({ of, label, draw }: { of: string; label: string; draw: (pen: Pen) => void }): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { width, height } = SPECIMEN;
  useLayoutEffect(() => {
    const pen = canvas.current?.getContext('2d');
    if (!pen) return;
    pen.setTransform(RATIO, 0, 0, RATIO, 0, 0);
    pen.clearRect(0, 0, width, height);
    pen.lineJoin = 'round';
    draw(pen);
  }, [of]);
  return <canvas ref={canvas} width={width * RATIO} height={height * RATIO} style={{ width, height }} role="img" aria-label={label} />;
}

/** How finely a level shows: to a fiftieth of full. */
const seen = (levels: object): string => JSON.stringify(levels, (_, value: unknown) => (typeof value === 'number' ? Math.round(value * 50) / 50 : value));

type Levels<K extends Body['kind']> = Extract<Body, { kind: K }>['levels'];

export function Specimen({ species, levels, label }: { species: AnimalSpecies; levels: Levels<'animal'>; label: string }): ReactElement {
  const draw = (pen: Pen): void => {
    const [left, top, right, bottom] = ANIMALS[species].frame;
    const { width, height } = SPECIMEN;
    const unit = Math.min(width / (right - left), (height - 6) / (bottom - top)) * 0.98;
    pen.translate(width / 2 - ((left + right) / 2) * unit, height / 2 - ((top + bottom) / 2) * unit);
    pen.scale(unit, unit);
    drawCleared(pen, species, levels);
  };
  return <Drawn of={`${species} ${seen(levels)}`} label={label} draw={draw} />;
}

interface Step {
  par: number;
  says: string;
}

/** The least of the light something takes that is worth a step of its own. */
const TAKES = 0.01;

/** The lamp's light on its way to a leaf: what is left of it past everything that takes some. */
export function lightSteps(state: SimulationState, at: number): Step[] {
  const { path } = lightOf(state)[at]!;
  const { light } = state.equipment;
  let par = light.enabled ? light.par : 0;
  const steps: Step[] = [{ par, says: 'PAR at the lamp' }];
  const takers = [
    [path.water, 'past the water'],
    [path.blooms.greenWater, 'past green water'],
    [path.canopy, path.canopy > 1 ? 'on leaves this open' : 'past leaves above'],
    [path.blooms.film, 'past the film'],
  ] as const;
  for (const [passes, says] of takers) {
    par *= passes;
    if (Math.abs(1 - passes) >= TAKES) steps.push({ par, says });
  }
  return steps;
}

const [ACROSS, GROUND] = [178, 172];
const LAMP = { y: 9, half: 56 } as const;
const STEP = 17;

export function Planted({ species, state, at, levels, label }: { species: PlantSpecies; state: SimulationState; at: number; levels: Levels<'plant'>; label: string }): ReactElement {
  const steps = lightSteps(state, at);
  const lamp = steps[0]!.par;
  const { height, spread } = PLANTS[species];
  const inch = Math.min(136 / spread, 78 / height);
  const crown = GROUND - height * inch * 0.86;
  const half = (par: number): number => (lamp > 0 ? Math.max(3, Math.min(1.1, par / lamp) * LAMP.half) : 0);
  const levelAt = (i: number): number => LAMP.y + 9 + i * STEP;
  const draw = (pen: Pen): void => {
    pen.fillStyle = '#aebbc2';
    pen.fillRect(ACROSS - LAMP.half - 6, LAMP.y - 6, (LAMP.half + 6) * 2, 4);
    if (lamp > 0) {
      within(pen, () => {
        const foot = Math.max(crown + 14, levelAt(steps.length - 1) + 10);
        const down = [...steps.map(({ par }, i) => [half(par), levelAt(i) - (i === 0 ? 11 : 4)] as const), [half(steps.at(-1)!.par), foot] as const];
        pen.fillStyle = linear(pen, [0, LAMP.y], [0, foot], [[0, 'rgba(233,185,73,.55)'], [0.8, 'rgba(233,185,73,.3)'], [1, 'rgba(233,185,73,.1)']]);
        polygon(pen, [...down.map(([wide, y]) => [ACROSS - wide, y] as const), ...[...down].reverse().map(([wide, y]) => [ACROSS + wide, y] as const)]);
        pen.fill();
      });
    }
    if (levels.roots > 0) {
      pen.fillStyle = linear(pen, [0, GROUND], [0, GROUND + 36], [[0, 'rgba(226,217,196,.75)'], [1, 'rgba(226,217,196,0)']]);
      pen.fillRect(ACROSS - 74, GROUND, 142, 36);
    } else {
      pen.fillStyle = '#c3cdd2';
      pen.fillRect(ACROSS - 54, GROUND, 108, 2.5);
    }
    pen.translate(ACROSS, GROUND);
    drawClearedPlant(pen, species, inch, levels);
  };
  return (
    <div className="planted" style={{ ...SPECIMEN }}>
      <Drawn of={`${species} ${seen(levels)} ${steps.map(({ par }) => par.toFixed(0)).join()}`} label={label} draw={draw} />
      <svg {...SPECIMEN} role="img" aria-label={`Its light, in PAR: ${steps.map(({ par, says }) => `${par.toFixed(0)} ${says}`).join(', ')}`}>
        {steps.map(({ par, says }, i) => (
          <g key={says}>
            <path d={`M${ACROSS - half(par)} ${levelAt(i) - 4}H${i === 0 ? 122 : 116}`} />
            <text x="0" y={levelAt(i)}>
              <tspan className="par">{par.toFixed(0)}</tspan> {says}
            </text>
          </g>
        ))}
        <text x="0" y={crown + 22}>
          <tspan className="par">{steps.at(-1)!.par.toFixed(0)}</tspan> at its leaves
        </text>
      </svg>
    </div>
  );
}
