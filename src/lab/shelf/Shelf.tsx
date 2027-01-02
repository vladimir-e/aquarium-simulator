import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Link } from 'wouter';
import type { PresetId } from '../../presets/index.js';
import { boxOf, type Box } from '../scene/box.js';
import type { Shot } from '../scene/camera.js';
import { TankView } from '../scene/TankView.js';
import { useLab } from '../tank/context.js';
import { DAY, age, day, gallons } from '../figures.js';
import { findingOf } from '../lenses/finding.js';
import { freshState } from '../grow/fresh.js';
import { useFresh } from '../tank/useFresh.js';
import type { LabTank } from '../terms.js';
import { Mark } from '../theme/Mark.js';
import { fittedTo } from '../hands/fitted.js';
import { NAMES, SHELVES } from './captions.js';
import './shelf.css';

/** Pixels to the inch, for every tank here and everything in them. */
const INCH = 5.05;
const LEFT = 40;
const NARROWEST = 118;
const LABEL_ABOVE = 9;

interface Spot {
  left: number;
  top: number;
  width: number;
  picture: { width: number; height: number };
  shot: Shot;
}

/** A tank standing at the foot of its picture, at `inch` pixels to the inch. */
const standing = ({ width, height }: Box, picture: number, inch: number): Shot => ({
  cx: width * inch * 0.54 + 14,
  cy: picture - 26 - height * 0.42 * inch,
  inch,
  yaw: -0.3,
  pitch: 0.12,
});

function spotsOn({ board, gap }: (typeof SHELVES)[number], tanks: { capacity: number; beside: boolean }[]): Spot[] {
  let left = LEFT;
  return tanks.map(({ capacity, beside }) => {
    const box = boxOf(capacity);
    const wide = box.width * INCH * 1.08 + (beside ? 54 : 0);
    const height = box.height * INCH + 70;
    const spot = {
      left,
      top: board - height + 16,
      width: Math.max(wide, NARROWEST),
      picture: { width: wide + 70, height },
      shot: standing(box, height, INCH),
    };
    left += spot.width + gap;
    return spot;
  });
}

function StartOver({ id, from }: { id: PresetId; from: number }): ReactElement {
  const startOver = useLab((lab) => lab.startOver);
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!asked) return undefined;
    const calm = setTimeout(() => setAsked(false), 4000);
    return (): void => clearTimeout(calm);
  }, [asked]);
  return (
    <button className="start-over" onClick={() => (asked ? startOver(id) : setAsked(true))}>
      {asked ? `Put it back to day ${from}?` : 'Start over'}
    </button>
  );
}

/** What stands out in a tank, with the fill of how badly. */
function Told({ tank }: { tank: LabTank }): ReactElement {
  const { severity, sentence } = useMemo(() => findingOf(tank), [tank]);
  return (
    <span className="label line" data-severity={severity}>
      {severity !== 'safe' && <i className="stain" data-severity={severity} />}
      {sentence}
    </span>
  );
}

const NOTHING_DONE: LabTank['done'] = [];

function ShelfTank({ id, spot }: { id: PresetId; spot: Spot }): ReactElement {
  const kept = useLab((lab) => lab.tanks[id]);
  const isOutdated = useLab((lab) => lab.outdated.includes(id));
  const grown = freshState(id);
  const fresh = useFresh(id);
  const tank = kept ?? (fresh === 'lost' ? null : fresh);
  const state = kept?.state ?? grown;
  const done = kept?.done ?? NOTHING_DONE;
  const name = NAMES[id];
  const carriedOn = done.length > 0 || state.tick - grown.tick >= DAY;
  const fitted = useMemo(() => fittedTo(id, { state, done }), [id, state, done]);
  const shot = useMemo(() => {
    const box = boxOf(state.tank.capacity);
    const outgrown = box.width / boxOf(grown.tank.capacity).width;
    return standing(box, spot.picture.height, INCH / Math.max(1, outgrown));
  }, [spot, state.tank.capacity, grown]);
  return (
    <li className="shelf-tank" style={{ left: spot.left, top: spot.top, width: spot.width }}>
      <Link href={`/tank/${id}`} aria-label={`Open ${name}`} style={{ height: spot.picture.height + 46 }}>
        <TankView state={state} fitted={fitted} hour={tank?.hour ?? null} shot={shot} {...spot.picture} footing="shelf" label={name} />
        <span className="shelf-label" style={{ top: spot.picture.height - LABEL_ABOVE }}>
          <b>{name}</b>
          <span className="label">
            {gallons(state.tank.capacity)}, {carriedOn ? `day ${day(state)}` : age(state.tick)}
          </span>
          {tank && <Told tank={tank} />}
          {isOutdated && <span className="label">Simulation changed, so it starts fresh</span>}
        </span>
      </Link>
      {carriedOn && (
        <span className="shelf-again" style={{ top: spot.picture.height + 30 }}>
          <StartOver id={id} from={day(grown)} />
        </span>
      )}
    </li>
  );
}

/** Every visit starts here. */
export function Shelf(): ReactElement {
  const shelves = useMemo(
    () =>
      SHELVES.map((shelf) => {
        const spots = spotsOn(
          shelf,
          shelf.tanks.map((id) => {
            const { tank, equipment } = freshState(id);
            return { capacity: tank.capacity, beside: equipment.filter.enabled && equipment.filter.type === 'canister' };
          })
        );
        return { ...shelf, tanks: shelf.tanks.map((id, i) => ({ id, spot: spots[i]! })) };
      }),
    []
  );
  return (
    <main className="shelf">
      <header>
        <Mark />
      </header>
      <h1>Pick a tank</h1>
      <p>Every one grown from tap water, hour by hour, and drawn to one scale.</p>
      {shelves.map(({ board }) => (
        <i key={board} className="board" style={{ top: board }} />
      ))}
      <ul>
        {shelves.flatMap(({ tanks }) => tanks.map(({ id, spot }) => <ShelfTank key={id} id={id} spot={spot} />))}
      </ul>
    </main>
  );
}
