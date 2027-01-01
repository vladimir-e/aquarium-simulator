import type { ReactElement } from 'react';
import { isPowered, type PlantSpecies, type SimulationState } from '../../index.js';
import { PLANTS } from '../draw/catalogue.js';
import { drawClearedPlant, type LeafPlace, type PlantLevels } from '../draw/foliage.js';
import { linear, polygon, type Pen, type Point } from '../draw/pen.js';
import { uncapital } from '../figures.js';
import { memberOf } from '../lenses/condition.js';
import { HARM_AT, readingBehind } from '../lenses/harms.js';
import { lightOf, livesOn } from '../lenses/limits.js';
import { lampLit } from '../scene/scene.js';
import { useLab } from '../tank/context.js';
import { showsNight } from '../tank/lab.js';
import type { LabTank } from '../terms.js';
import { Drawn, seen } from './Drawn.js';
import { worstHarm, type Body } from './holds.js';
import { sayCost, type Told } from './parts.js';
import type { Place } from './places.js';
import { Leaders, WIDE, type Placed } from './Specimen.js';

interface Step {
  par: number;
  says: string;
}

/** Whether the lamp is shown burning, as the tank beside it shows it: one carried on by the day would only flicker. */
function useLit(state: SimulationState): boolean {
  const isNightShown = useLab(({ running, speed }) => showsNight(running, speed));
  return !isNightShown || !isPowered(state.equipment.light) || lampLit(state);
}

/** The least of the light something takes that is worth a step of its own. */
const TAKES = 0.01;

/** The lamp's light on its way to a leaf, by day or as it will be: what is left of it past everything that takes some. */
export function lightSteps(state: SimulationState, at: number, isLit = true): Step[] {
  const { path } = lightOf(state)[at]!;
  const { light } = state.equipment;
  let par = isPowered(light) ? light.par : 0;
  const steps: Step[] = [{ par, says: isLit ? 'PAR at the lamp' : 'PAR while it burns' }];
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

/** How a plant, the lamp over it and the bed under it lie in a drawing. */
interface Layout {
  width: number;
  height: number;
  across: number;
  ground: number;
  deep: number;
  lamp: { y: number; half: number };
  /** Where the first of the light's steps is read, and how far under it each of the others. */
  steps: readonly [first: number, apart: number];
  /** The room a grown one has, and the most pixels an inch of it takes. */
  room: { wide: number; tall: number; inch: number };
  /** Pixels to a fine line, to those of the small one. */
  fine: number;
}

const SMALL: Layout = { width: 252, height: 212, across: 178, ground: 168, deep: 28, lamp: { y: 9, half: 56 }, steps: [18, 17], room: { wide: 136, tall: 78, inch: 20 }, fine: 1 };
export const LARGE: Layout = { width: WIDE, height: 336, across: 390, ground: 262, deep: 52, lamp: { y: 12, half: 172 }, steps: [30, 26], room: { wide: 380, tall: 178, inch: 40 }, fine: 1.7 };

/** How much of the lamp's light is drawn in the hours it is out: where it will fall. */
const UNLIT = 0.3;

/** Its lamp and its light, spent on the way down, and the plant cleared in it. */
function Scene({ species, state, at, levels, label, layout }: { species: PlantSpecies; state: SimulationState; at: number; levels: PlantLevels; label: string; layout: Layout }): ReactElement {
  const { width, height, across, ground, deep, lamp: { y: top, half: most }, steps: [first, apart], fine } = layout;
  const isLit = useLit(state);
  const steps = lightSteps(state, at, isLit);
  const lamp = steps[0]!.par;
  const inch = inchOf(species, layout);
  const crown = ground - PLANTS[species].height * inch * 0.86;
  const half = (par: number): number => (lamp > 0 ? Math.max(3, Math.min(1.1, par / lamp) * most) : 0);
  const levelAt = (i: number): number => first + i * apart;
  const draw = (pen: Pen): void => {
    pen.fillStyle = '#aebbc2';
    pen.fillRect(across - most - 6, top - 6, (most + 6) * 2, 4 * fine ** 0.5);
    if (lamp > 0) {
      pen.save();
      pen.globalAlpha = isLit ? 1 : UNLIT;
      const foot = Math.max(crown + 14 * fine, levelAt(steps.length - 1) + 10);
      const down = [...steps.map(({ par }, i) => [half(par), i === 0 ? top - 2 : levelAt(i) - 4] as const), [half(steps.at(-1)!.par), foot] as const];
      pen.fillStyle = linear(pen, [0, top], [0, foot], [[0, 'rgba(233,185,73,.5)'], [0.7, 'rgba(233,185,73,.24)'], [1, 'rgba(233,185,73,0)']]);
      polygon(pen, [...down.map(([wide, y]) => [across - wide, y] as const), ...[...down].reverse().map(([wide, y]) => [across + wide, y] as const)]);
      pen.fill();
      pen.restore();
    }
    const reach = Math.max(most * 1.25, (PLANTS[species].spread / 2) * inch * 1.15);
    if (levels.roots > 0) {
      pen.fillStyle = linear(pen, [0, ground], [0, ground + deep * 1.3], [[0, 'rgba(226,217,196,.75)'], [1, 'rgba(226,217,196,0)']]);
      pen.fillRect(Math.max(across - reach, 0), ground, Math.min(reach, width - across) + Math.min(reach, across), deep * 1.3);
    } else {
      pen.fillStyle = '#c3cdd2';
      pen.beginPath();
      pen.roundRect(across - reach * 0.7, ground, reach * 1.4, 3 * fine, 1.5 * fine);
      pen.fill();
    }
    pen.translate(across, ground);
    drawClearedPlant(pen, species, inch, levels, { deep, fine });
  };
  return (
    <>
      <Drawn of={`${species} ${seen(levels)} ${steps.map(({ par }) => par.toFixed(0)).join()} ${isLit}`} label={label} {...{ width, height, draw }} />
      <svg width={width} height={height} role="img" aria-label={`Its light, in PAR: ${steps.map(({ par, says }) => `${par.toFixed(0)} ${says}`).join(', ')}`}>
        {lamp === 0 ? (
          <text x="0" y={levelAt(0)}>
            The lamp is off
          </text>
        ) : (
          steps.map(({ par, says }, i) => (
            <g key={says} className="light-step">
              <path d={`M${across - half(par)} ${levelAt(i) - 4}H${fine > 1 ? 140 : i === 0 ? 122 : 116}`} />
              <text x="0" y={levelAt(i)}>
                <tspan className="par">{par.toFixed(0)}</tspan> {says}
              </text>
            </g>
          ))
        )}
      </svg>
    </>
  );
}

const inchOf = (species: PlantSpecies, { room: { wide, tall, inch } }: Layout): number => Math.min(wide / PLANTS[species].spread, tall / PLANTS[species].height, inch);

const LEAF: Record<LeafPlace, readonly [across: number, up: number]> = { crown: [-0.04, 0.72], leaves: [-0.22, 0.42], base: [0, 0.03] };

/** Where its leaves are pointed at for the light they stand in, clear of the reserve at its foot. */
const litAt = (species: PlantSpecies): readonly [across: number, up: number] => (PLANTS[species].stand === 'carpet' ? [0.2, 0.34] : [-0.02, 0.45]);

const WHERE: Record<LeafPlace, string> = { crown: 'at the top of its leaves', leaves: 'in the leaves', base: 'at its foot' };

/** What there is to point at in a plant, at its place. */
function namedOn(species: PlantSpecies, tank: LabTank, { rows }: Body, levels: PlantLevels, par: number, isLit: boolean): Placed[] {
  const { state } = tank;
  const inch = inchOf(species, LARGE);
  const { height, spread } = PLANTS[species];
  const spot = (across: number, up: number): Point => [LARGE.across + across * spread * inch, LARGE.ground - up * height * inch];
  const value = (mark: string): string => rows.find((row) => row.mark === mark)!.value;
  const harm = worstHarm(tank, species);
  const leaf = HARM_AT[harm ?? '']?.leaf;
  const isStarving = leaf === 'base';
  const told = (key: string, at: Point, box: Point, says: Pick<Told, 'title' | 'line'> & Partial<Told>): Placed => ({ key, spot: at, box, isWrong: false, to: null, ...says });
  return [
    ...(harm && leaf && !isStarving ? [told('stain', spot(...LEAF[leaf]), [0, 150], { title: sayCost(harm, species, tank), line: WHERE[leaf], isWrong: true, to: readingBehind(harm, species, tank) })] : []),
    told('light', spot(...litAt(species)), [574, 104], { title: `${par.toFixed(0)} PAR at its leaves`, line: `${isLit ? '' : 'by day, '}needs ${livesOn(species, state).toFixed(0)} to live`, isWrong: par < livesOn(species, state), to: 'light' }),
    told('reserve', spot(-0.03, 0.04), [0, 214], { title: `Reserve ${value('reserve')}`, line: isStarving ? uncapital(sayCost(harm!, species, tank)) : 'pays upkeep first, repair last', isWrong: isStarving, ...(isStarving && { to: readingBehind(harm!, species, tank) }) }),
    ...(levels.roots > 0 ? [told('roots', [LARGE.across - 26, LARGE.ground + 24], [0, 284], { title: `Feeds ${Math.round(100 * levels.roots)}% by its roots`, line: 'the rest from the water' })] : []),
    told('brood', [LARGE.across + (levels.offshoot > 0.02 ? (spread / 2) * inch * 0.74 : 34), LARGE.ground - 6], [574, 284], { title: `Plantlet ${value('brood')}`, line: 'made of what its reserve can spare' }),
  ];
}

interface Plant {
  species: PlantSpecies;
  tank: LabTank;
  body: Extract<Body, { kind: 'plant' }>;
  label: string;
}

const placeIn = (tank: LabTank, species: PlantSpecies): number => tank.state.plants.findIndex(({ id }) => id === memberOf(tank, species));

/** A plant cleared, the width of the page, under its lamp. */
export function PlantSpecimen({ species, tank, body, label, onGo }: Plant & { onGo: (place: Place) => void }): ReactElement {
  const at = placeIn(tank, species);
  const isLit = useLit(tank.state);
  return (
    <div className="specimen" style={{ height: LARGE.height }}>
      <Scene {...{ species, at, label }} state={tank.state} levels={body.levels} layout={LARGE} />
      <Leaders told={namedOn(species, tank, body, body.levels, lightOf(tank.state)[at]!.par, isLit)} height={LARGE.height} onGo={onGo} />
    </div>
  );
}

export function SmallPlant({ species, tank, body, label, onOpen }: Plant & { onOpen: () => void }): ReactElement {
  const { width, height, across, ground } = SMALL;
  const reserve = body.rows.find(({ mark }) => mark === 'reserve')!;
  return (
    <button className="specimen small" style={{ width, height }} onClick={onOpen} aria-label={`${label}. Clear it large`}>
      <Scene {...{ species, label }} at={placeIn(tank, species)} state={tank.state} levels={body.levels} layout={SMALL} />
      <svg width={width} height={height} aria-hidden="true">
        <g data-wrong={body.levels.stain === 'base' || undefined}>
          <path className="halo" d={`M${across} ${ground - 5}L78 ${height - 18}`} />
          <path d={`M${across} ${ground - 5}L78 ${height - 18}`} />
          <circle cx={across} cy={ground - 5} r="3" />
          <text x="0" y={height - 8}>
            Reserve {reserve.value}
          </text>
        </g>
      </svg>
    </button>
  );
}
