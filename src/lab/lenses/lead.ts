import type { SimulationState } from '../../index.js';
import { KEEPER_HOUR } from '../../keeper/index.js';
import { edgesOf, type Edge, type Edges, type Side } from '../bands/bands.js';
import { GAUGES, readAll, say, sayWithUnit, type GaugeId } from '../bands/gauges.js';
import type { WaterChange } from '../hands/care.js';
import { choreSays, untilDue } from '../hands/chores.js';
import { DEVICES } from '../hands/devices.js';
import { forecast, type Forecast } from '../hands/forecast.js';
import { HANDS, reached, titleOf } from '../hands/index.js';
import { busyWith, dueIn, lifeOf, type Life } from '../hands/keeping.js';
import { verdict } from '../hands/verdict.js';
import type { HandId, LabTank, Reach } from '../terms.js';
import { JUDGED, habitOf, outOf, swingsOf, wrongsOf, type Judged, type Wrong } from './judging.js';
import { standingOf } from './standing.js';

/** What the panel puts first: something to do, or that there is nothing. */
export interface Lead {
  /** Null where nothing is to be done. */
  reach: Reach | null;
  /** The figure it is for. */
  gauge: GaugeId | null;
  title: string;
  result: string;
}

const lower = (name: string): string => (/^(p?[A-Z]{2}|pH)/.test(name) ? name : name[0]!.toLowerCase() + name.slice(1));

/** The hands that put each figure right, best first. One the tank does not take, or that does more harm than good, makes way for the next. */
const MENDS: Record<Judged, readonly HandId[] | Record<Side, readonly HandId[]>> = {
  bodies: ['removeBodies'],
  freeAmmonia: ['filter', 'waterChange'],
  nitrite: ['filter', 'waterChange'],
  oxygen: { low: ['filter', 'airPump', 'waterChange'], high: [] },
  temperature: { low: ['heater', 'waterChange'], high: ['waterChange'] },
  co2: ['airPump', 'waterChange'],
  ammonia: ['filter', 'waterChange'],
  ph: ['waterChange'],
  nitrate: ['waterChange'],
  level: ['topOff'],
  weakestFish: [],
  crawlerCondition: [],
  weakestPlant: ['light'],
  fishFed: ['feed'],
  kh: ['waterChange'],
  gh: ['waterChange'],
  phosphate: ['waterChange'],
  waste: ['waterChange'],
  mulm: ['waterChange'],
  greenWater: ['waterChange'],
  film: ['scrubAlgae'],
};

function mendsFor({ gauge, side, lost, falling }: Wrong): readonly HandId[] {
  const mends = MENDS[gauge];
  return lost || falling ? [] : 'low' in mends ? mends[side] : mends;
}

const opened = ({ state, keeper }: Life, hand: HandId): Reach | null => {
  const settings = HANDS[hand].start(state, keeper);
  return typeof settings === 'string' ? null : { hand, settings };
};

/** The share of the mulm a gravel vac takes where it is what the water change is for. */
const VACUUMED = 0.5;

/** How a hand may be laid on: as it opens, or a water change half as large where all of it does harm. */
function waysOf(life: Life, hand: HandId, gauge: GaugeId): Reach[] {
  const reach = opened(life, hand);
  if (!reach) return [];
  if (hand !== 'waterChange') return [reach];
  const { share, vacuum: kept } = reach.settings as WaterChange;
  const vacuum = gauge === 'mulm' ? Math.max(kept, VACUUMED) : kept;
  return [share, Math.max(0.05, Math.round(share * 10) / 20)].map((each) => ({ hand, settings: { share: each, vacuum } }));
}

type Hours = readonly (number | null)[];

/** The share of the way back to its band a mend has to bring a figure, over the two days after it. */
const WORTH_IT = 0.15;

const beyond = (hours: Hours, { watch }: Edge, side: Side): number => hours.reduce<number>((sum, value) => sum + (value === null ? 0 : Math.max(0, side === 'low' ? watch - value : value - watch)), 0);

/** A condition moves by the week: two days show no more than which way it goes. */
const SLOW: readonly GaugeId[] = ['weakestPlant'];

function isWorthIt({ gauge, side, edge }: Wrong, left: Hours, done: Hours): boolean {
  if (SLOW.includes(gauge)) return say(gauge, done.at(-1)) !== say(gauge, left.at(-1)) && (side === 'low') === done.at(-1)! > left.at(-1)!;
  const otherwise = beyond(left, edge, side);
  return otherwise > 0 && beyond(done, edge, side) <= (1 - WORTH_IT) * otherwise;
}

/** How much further out than it would have been counts as worse, by the width of a figure's watch. */
const WORSE = 0.1;

/** How far into its watch another figure may slip for the sake of an alert. */
const SLIGHT = 0.5;

type Harm = 'none' | 'slight' | 'grave';

/** What an act does to every other figure: `slight` where one leaves its band, or is out further, by less than half its watch. */
function harmOf(mended: Wrong, left: Forecast, done: Forecast, edges: { left: Edges; done: Edges }): Harm {
  const furthest = (gauge: Judged, side: Side, run: Forecast, held: Edges): number =>
    Math.max(
      -Infinity,
      ...run[gauge].map((value) => {
        const out = outOf(gauge, value, held);
        return out?.side === side ? out.far : -Infinity;
      })
    );
  const worse = JUDGED.flatMap((gauge) =>
    (['low', 'high'] as const).flatMap((side) => {
      if (gauge === mended.gauge && side === mended.side) return [];
      const far = furthest(gauge, side, done, edges.done);
      return far > furthest(gauge, side, left, edges.left) + WORSE ? [far] : [];
    })
  );
  if (worse.length === 0) return 'none';
  return Math.max(...worse) < SLIGHT ? 'slight' : 'grave';
}

const changes = (gauge: GaugeId, state: SimulationState, after: SimulationState): string =>
  `${lower(GAUGES[gauge].name)} ${say(gauge, GAUGES[gauge].read(state))} to ${sayWithUnit(gauge, GAUGES[gauge].read(after))}`;

/** What a hand that works by the hour brings a figure to over the second day after it, and what it would have come to. */
function keeps({ gauge, side }: Wrong, left: Hours, done: Hours): string {
  const worst = (hours: Hours): number => {
    const day = hours.slice(-24).filter((value) => value !== null);
    return side === 'low' ? Math.min(...day) : Math.max(...day);
  };
  return `${lower(GAUGES[gauge].name)} stays ${side === 'low' ? 'over' : 'under'} ${sayWithUnit(gauge, worst(done))}, not ${say(gauge, worst(left))}`;
}

/** What there is to mend here: the most wrong figure a hand could move, or with nothing wrong now one that leaves its band every day. The water of a tank everyone has died in is nobody's any more. */
export function toMend(tank: LabTank): Wrong | null {
  const { lost, isEmpty } = standingOf(tank);
  const isDead = isEmpty && lost.length > 0;
  const wrongs = wrongsOf(tank);
  const all = wrongs.length > 0 ? wrongs : swingsOf(tank).filter((swing) => habitOf(tank, swing) !== null);
  return all.find((wrong) => mendsFor(wrong).length > 0 && (!isDead || wrong.gauge === 'level')) ?? null;
}

/**
 * What mends it, each way run two days ahead beside the tank left alone; null
 * where nothing does. No other figure may be worse for it, but that an alert is
 * worth a slight slip of one where the hand has no gentler way.
 */
export function mendFor(life: Life, wrong: Wrong): Lead | null {
  const { state } = life;
  const { gauge, severity } = wrong;
  const left = forecast(life);
  const stood = { reads: readAll(state), edges: edgesOf(state) };

  const tried = (reach: Reach): { harm: Harm; lead: Lead } | null => {
    const after = reached(state, reach);
    if (after === state) return null;
    const done = forecast({ ...life, state: after });
    if (!isWorthIt(wrong, left[gauge], done[gauge])) return null;
    const stands = { reads: readAll(after), edges: edgesOf(after) };
    const harm = harmOf(wrong, left, done, { left: stood.edges, done: stands.edges });
    const isSlow = reach.hand in DEVICES || reach.hand === 'feed';
    return {
      harm: harm === 'none' && verdict(stood, stands, { left, done })?.harm ? 'slight' : harm,
      lead: { reach, gauge, title: titleOf(reach, state), result: isSlow ? keeps(wrong, left[gauge], done[gauge]) : changes(gauge, state, after) },
    };
  };

  for (const hand of mendsFor(wrong)) {
    const ways = waysOf(life, hand, gauge).flatMap((reach) => tried(reach) ?? []);
    const found = ways.find(({ harm }) => harm === 'none') ?? (severity === 'alert' ? ways.find(({ harm }) => harm === 'slight') : undefined);
    if (found) return found.lead;
  }
  return null;
}

/** ppm of ammonia the bacteria of a cycling tank have eaten a dose down to when it is time for another. */
const EATEN = 0.25;

/** What a tank nobody has lived in yet wants next. */
function setup({ state, keeper }: LabTank): Lead | null {
  const next = !state.equipment.filter.enabled
    ? ({ hand: 'filter', gauge: 'flow' } as const)
    : (GAUGES.ammonia.read(state) ?? Infinity) < EATEN
      ? ({ hand: 'doseAmmonia', gauge: 'ammonia' } as const)
      : null;
  const reach = next && opened({ state, keeper }, next.hand);
  return reach && { reach, gauge: next.gauge, title: titleOf(reach, state), result: changes(next.gauge, state, reached(state, reach)) };
}

function nextVisit(tank: LabTank): string {
  const { keeper, state } = tank;
  const dues = busyWith(lifeOf(tank).keeper, state).flatMap((entry) => {
    const due = dueIn(entry, state.tick, keeper.hour ?? KEEPER_HOUR);
    return due === null ? [] : [{ due, says: choreSays(entry.action, state) }];
  });
  if (dues.length === 0) return 'Nobody else sees to this tank';
  const due = Math.min(...dues.map((each) => each.due));
  const [first, ...others] = dues.filter((each) => each.due === due);
  return `Keeper ${untilDue(due)}: ${lower(first!.says)}${others.length > 0 ? `, ${others.length} more` : ''}`;
}

/** Nothing for a hand to do, and when the keeper next has something. */
export const calmLead = (tank: LabTank): Lead => ({
  reach: null,
  gauge: null,
  title: wrongsOf(tank).length > 0 || toMend(tank) ? 'No act here mends this' : 'Nothing to do',
  result: nextVisit(tank),
});

/** What can be told at once; null where the two days after an act have to be run first. */
export function leadAtOnce(tank: LabTank): Lead | null {
  const { lost, isEmpty } = standingOf(tank);
  const { state, keeper } = tank;
  if (isEmpty) {
    const bodies = opened({ state, keeper }, 'removeBodies');
    if (bodies) return { reach: bodies, gauge: 'bodies', title: titleOf(bodies, state), result: changes('bodies', state, reached(state, bodies)) };
  }
  if (toMend(tank)) return null;
  return (isEmpty && lost.length === 0 && setup(tank)) || calmLead(tank);
}

/** What a tank whose clock is running, or whose two days are being run, says meanwhile. */
export const WAITING: Record<'running' | 'seeking', Lead> = {
  running: { reach: null, gauge: null, title: 'Pause to see what helps', result: 'Each act is run two days ahead first' },
  seeking: { reach: null, gauge: null, title: 'Looking for what helps', result: 'Running each act two days ahead' },
};

export const UNKNOWN: Lead = { reach: null, gauge: null, title: 'No advice this time', result: 'The two days ahead could not be worked out' };
