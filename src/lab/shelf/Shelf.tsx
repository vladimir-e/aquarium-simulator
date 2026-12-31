import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Link } from 'wouter';
import type { PresetId } from '../../presets/index.js';
import { boxOf } from '../scene/box.js';
import type { Shot } from '../scene/camera.js';
import { TankView } from '../scene/TankView.js';
import { useLab } from '../tank/context.js';
import { age, day, gallons } from '../tank/figures.js';
import { freshTank } from '../tank/tank.js';
import { Mark } from '../theme/Mark.js';
import { CAPTIONS, SHELVES } from './captions.js';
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
      shot: { cx: box.width * INCH * 0.54 + 14, cy: height - 26 - box.height * 0.42 * INCH, inch: INCH, yaw: -0.3, pitch: 0.12 },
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

function ShelfTank({ id, spot }: { id: PresetId; spot: Spot }): ReactElement {
  const kept = useLab((lab) => lab.tanks[id]);
  const grown = useMemo(() => freshTank(id).state, [id]);
  const state = kept?.state ?? grown;
  const { name, line } = CAPTIONS[id];
  const carriedOn = state.tick - grown.tick >= 24;
  return (
    <li className="shelf-tank" style={{ left: spot.left, top: spot.top, width: spot.width }}>
      <Link href={`/tank/${id}`} aria-label={`Open ${name}`} style={{ height: spot.picture.height + 46 }}>
        <TankView state={state} shot={spot.shot} {...spot.picture} footing="shelf" label={name} />
        <span className="shelf-label" style={{ top: spot.picture.height - LABEL_ABOVE }}>
          <b>{name}</b>
          <span className="label">
            {gallons(state.tank.capacity)}, {carriedOn ? `day ${day(state)}` : age(state.tick)}
          </span>
          {!carriedOn && <span className="label line">{line}</span>}
        </span>
      </Link>
      {carriedOn && (
        <span className="shelf-again" style={{ top: spot.picture.height + 16 }}>
          <StartOver id={id} from={day(grown)} />
        </span>
      )}
    </li>
  );
}

/** Every visit starts here: the nine tanks, to one scale. The room under them is the stories'. */
export function Shelf(): ReactElement {
  const shelves = useMemo(
    () =>
      SHELVES.map((shelf) => {
        const spots = spotsOn(
          shelf,
          shelf.tanks.map((id) => {
            const { tank, equipment } = freshTank(id).state;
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
      <p>Nine tanks the engine grew from tap water, hour by hour, drawn to scale.</p>
      {shelves.map(({ board }) => (
        <i key={board} className="board" style={{ top: board }} />
      ))}
      <ul>
        {shelves.flatMap(({ tanks }) => tanks.map(({ id, spot }) => <ShelfTank key={id} id={id} spot={spot} />))}
      </ul>
    </main>
  );
}
