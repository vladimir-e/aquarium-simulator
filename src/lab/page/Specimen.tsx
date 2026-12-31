import type { ReactElement } from 'react';
import { drawCleared, spotsOf, type Levels } from '../draw/anatomy.js';
import { ANIMALS, type AnimalSpecies } from '../draw/catalogue.js';
import { radial, within, disc, type Pen, type Point } from '../draw/pen.js';
import { Drawn, seen } from './Drawn.js';
import type { OnAnimal, Slot, Told } from './parts.js';
import type { Place } from './places.js';

/** The full width of the page, for the specimen being read. */
export const WIDE = 752;

/** How large an animal lies on the page, where its tail's base falls, and where what is said of it is written. */
interface Stage {
  unit: number;
  at: Point;
  height: number;
  slots: Record<Slot, Point>;
}

const HEIGHT = 336;

const LONG: Record<Slot, Point> = { aside: [40, 12], gills: [512, 8], brood: [70, 292], reserve: [306, 292], gut: [560, 292] };

const STAGES: Record<AnimalSpecies, Stage> = {
  neon_tetra: { unit: 520, at: [142, 164], height: HEIGHT, slots: LONG },
  guppy: { unit: 392, at: [325, 166], height: HEIGHT, slots: { ...LONG, aside: [160, 2], gills: [516, 12], brood: [184, 292], reserve: [372, 292] } },
  betta: { unit: 372, at: [326, 160], height: HEIGHT, slots: { ...LONG, aside: [136, 0], gills: [516, 34], brood: [128, 292], reserve: [464, 292], gut: [626, 292] } },
  corydoras: { unit: 420, at: [170, 198], height: HEIGHT, slots: { ...LONG, aside: [40, 20], gills: [520, 14] } },
  angelfish: { unit: 184, at: [312, 214], height: 440, slots: { aside: [54, 66], gills: [500, 66], brood: [54, 330], reserve: [452, 380], gut: [540, 318] } },
  cherry_shrimp: { unit: 440, at: [112, 168], height: HEIGHT, slots: { ...LONG, aside: [40, 292], gills: [440, 292], reserve: [330, 12], gut: [60, 24] } },
  amano_shrimp: { unit: 440, at: [112, 168], height: HEIGHT, slots: { ...LONG, aside: [40, 292], gills: [440, 292], reserve: [330, 12], gut: [60, 24] } },
  nerite: { unit: 400, at: [176, 176], height: HEIGHT, slots: { ...LONG, aside: [24, 20], gills: [528, 40], reserve: [24, 232], gut: [500, 296] } },
  pest_snail: { unit: 420, at: [166, 158], height: HEIGHT, slots: { ...LONG, aside: [40, 16], gills: [520, 22], reserve: [4, 256], gut: [470, 290] } },
};

export const stageOf = (species: AnimalSpecies): Pick<Stage, 'height'> => STAGES[species];

const TALL = 40;
/** Pixels in from a leader's corner its line meets it. */
const CORNER = 20;

/** How far over or under its box a spot has to lie for a line to leave by that edge, to how far beside it: a flatter one leaves by the side. */
const STEEP = 0.2;

/** Where a leader's line leaves its box: by the edge that faces what it names, or from behind it. */
function leaves([x, y]: Point, [across, spot]: Point): Point {
  const middle = y + TALL / 2;
  if (Math.abs(spot - middle) < STEEP * Math.abs(across - x - CORNER)) return [x + CORNER, middle];
  return [x + CORNER, spot > y + TALL ? y + TALL : spot < y ? y : middle];
}

/** Something said of a part of a drawing: what it points at, and where it is written. */
export interface Placed extends Told {
  key: string;
  spot: Point;
  box: Point;
}

/** What is said of a drawing's parts: a ring on each, a hairline and a label, that leads where it is read. */
export function Leaders({ told, height, onGo }: { told: readonly Placed[]; height: number; onGo: (place: Place) => void }): ReactElement {
  return (
    <>
      <svg width={WIDE} height={height} aria-hidden="true">
        {told.map(({ key, spot: [x, y], box, spot, isWrong }) => {
          const line = `M${x} ${y}L${leaves(box, spot).join(' ')}`;
          return (
            <g key={key} data-wrong={isWrong || undefined}>
              <path className="halo" d={line} />
              <path d={line} />
              <circle cx={x} cy={y} r="4" />
            </g>
          );
        })}
      </svg>
      {told.map(({ key, box: [left, top], title, line, isWrong, to }) => {
        const about = { className: 'told', 'data-part': key, 'data-wrong': isWrong || undefined, style: { left, top } };
        const inside = (
          <>
            <b className="figure">{title}</b>
            <span>{line}</span>
          </>
        );
        return to ? (
          <button key={key} {...about} onClick={() => onGo(to)}>
            {inside}
          </button>
        ) : (
          <div key={key} {...about}>
            {inside}
          </div>
        );
      })}
    </>
  );
}

/** An animal cleared, the width of the page, with what is inside it named at its place. */
export function Specimen({ species, levels, leaders, label, onGo }: { species: AnimalSpecies; levels: Levels; leaders: OnAnimal; label: string; onGo: (place: Place) => void }): ReactElement {
  const { unit, at: [left, middle], height, slots } = STAGES[species];
  const spots = spotsOf(species);
  const [, , , foot] = ANIMALS[species].frame;
  const draw = (pen: Pen): void => {
    within(pen, () => {
      pen.translate(left + unit * 0.45, Math.min(height - 26, middle + unit * foot + 18));
      pen.scale(1, 0.07);
      disc(pen, 0, 0, unit * 0.6, radial(pen, [0, 0], unit * 0.6, [[0, 'rgba(28,58,76,.2)'], [1, 'rgba(28,58,76,0)']]));
    });
    pen.translate(left, middle);
    pen.scale(unit, unit);
    drawCleared(pen, species, levels);
  };
  const told = (Object.keys(leaders) as Slot[]).map((slot): Placed => {
    const { part, ...says } = leaders[slot]!;
    const [x, y] = spots[part];
    return { ...says, key: slot, box: slots[slot], spot: [left + x * unit, middle + y * unit] };
  });
  return (
    <div className="specimen" style={{ height }}>
      <Drawn of={`${species} ${seen(levels)}`} label={label} width={WIDE} height={height} draw={draw} />
      <Leaders told={told} height={height} onGo={onGo} />
    </div>
  );
}

const SMALL = { width: 252, height: 212 } as const;
/** Pixels at the foot of a small one for its two names. */
const NAMES = 34;

/** The same animal small, its gut and its reserve named. A tap clears it large. */
export function SmallSpecimen({ species, levels, leaders, label, onOpen }: { species: AnimalSpecies; levels: Levels; leaders: OnAnimal; label: string; onOpen: () => void }): ReactElement {
  const [left, top, right, bottom] = ANIMALS[species].frame;
  const { width, height } = SMALL;
  const room = height - NAMES;
  const unit = Math.min(width / (right - left), room / (bottom - top)) * 0.98;
  const [x0, y0] = [width / 2 - ((left + right) / 2) * unit, room / 2 - ((top + bottom) / 2) * unit];
  const draw = (pen: Pen): void => {
    pen.translate(x0, y0);
    pen.scale(unit, unit);
    drawCleared(pen, species, levels);
  };
  const spots = spotsOf(species);
  const named = (['reserve', 'gut'] as const).map((slot) => {
    const [x, y] = spots[slot];
    const isFirst = slot === 'reserve';
    return { slot, leader: leaders[slot]!, spot: [x0 + x * unit, y0 + y * unit] as Point, x: isFirst ? 0 : width, end: isFirst ? 44 : width - 34, anchor: isFirst ? 'start' : 'end' } as const;
  });
  return (
    <button className="specimen small" style={SMALL} onClick={onOpen} aria-label={`${label}. Clear it large`}>
      <Drawn of={`${species} ${seen(levels)}`} label={label} width={width} height={height} draw={draw} />
      <svg {...SMALL} aria-hidden="true">
        {named.map(({ slot, leader, spot: [sx, sy], x, end, anchor }) => (
          <g key={slot} data-wrong={leader.isWrong || undefined}>
            <path className="halo" d={`M${sx} ${sy}L${end} ${height - 20}`} />
            <path d={`M${sx} ${sy}L${end} ${height - 20}`} />
            <circle cx={sx} cy={sy} r="3" />
            <text x={x} y={height - 6} textAnchor={anchor}>
              {leader.title}
            </text>
          </g>
        ))}
      </svg>
    </button>
  );
}
