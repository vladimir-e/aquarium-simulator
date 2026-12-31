import type { SimulationState } from '../../index.js';
import { KEEPER_HOUR } from '../../keeper/index.js';
import type { Side } from '../bands/bands.js';
import { GAUGES, inSentence, say, sayWithUnit, type GaugeId } from '../bands/gauges.js';
import { drawingOf, type Species } from '../draw/catalogue.js';
import { DAY } from '../figures.js';
import { choreInShort, untilDue } from '../hands/chores.js';
import type { Hours } from '../hands/forecast.js';
import { opened, reached } from '../hands/index.js';
import { busyWith, dueIn, lifeOf } from '../hands/keeping.js';
import { isFitting, titleOf } from '../hands/record.js';
import type { LabTank, Reach } from '../terms.js';
import { atHand, comesBack, helpWith, hoursOf, type Concern, type Row, type Table, type Target } from './advice.js';
import { wrongsOf } from './judging.js';
import { standingOf } from './standing.js';

/** What the panel puts first: something to do with what the tank has, where to read of what it would have to be fitted with, or that there is nothing. */
export interface Lead {
  /** Null where nothing is to be done with what the tank has. */
  reach: Reach | null;
  /** The figure it is for, or that is to be read of where there is no reach, and the species where it is one's. */
  gauge: GaugeId | null;
  species?: Species;
  title: string;
  result: string;
  /** What it costs those here, or the water. */
  cost?: string;
}

const changes = (gauge: GaugeId, state: SimulationState, after: SimulationState): string =>
  `${inSentence(gauge)} ${say(gauge, GAUGES[gauge].read(state))} to ${sayWithUnit(gauge, GAUGES[gauge].read(after))}, now`;

/** The worst of a figure over its second day, as low as it goes or as high. */
const worstOf = (side: Side, hours: Hours): number => {
  const day = hours.slice(-DAY).map((value) => value ?? 0);
  return side === 'low' ? Math.min(...day) : Math.max(...day);
};

/** What leaving a device off comes to for what it is started again for. */
function leftOff({ gauge, side, species }: Concern, hours: Hours): string {
  const [now, then] = [hours[0]!, species ? hours.at(-1)! : worstOf(side, hours)];
  const [stays, back, goes] = species ? ['stay at', 'are still at', 'drop to'] : ['stays at', 'is still at', side === 'low' ? 'drops to' : 'climbs to'];
  const verb = say(gauge, now) === say(gauge, then) ? stays : (side === 'low' ? then > now : then < now) ? back : goes;
  if (!species) return `Left off, ${inSentence(gauge)} ${verb} ${sayWithUnit(gauge, then)}`;
  const { many } = drawingOf(species);
  return Number(say(gauge, then)) === 0 ? `Left off, some of the ${many} die` : `Left off, the ${many} ${verb} ${sayOf(gauge, then)}`;
}

/** How a species stands: its condition, or what is left of its reserve. */
const sayOf = (gauge: GaugeId, value: number): string => (gauge === 'fishFed' ? `${say(gauge, value)}% reserve` : `${say(gauge, value)} condition`);

/** What an act brings what is wrong to, beside what it would have come to. */
function brings(concern: Concern, { state, left }: Table, { after, done }: Row): string {
  const { gauge, side, species } = concern;
  const [otherwise, then] = [hoursOf(concern, left, done), hoursOf(concern, done, left)];
  if (species) return `${drawingOf(species).many} at ${sayOf(gauge, then.at(-1)!)}, not ${say(gauge, otherwise.at(-1))}`;
  const [atOnce, inTwoDays] = [0, -1].map((hour) => Math.abs((then.at(hour) ?? 0) - (otherwise.at(hour) ?? 0))) as [number, number];
  if (atOnce > inTwoDays / 2 && atOnce >= 10 ** -GAUGES[gauge].digits) return changes(gauge, state, after);
  return `${inSentence(gauge)} ${side === 'low' ? 'over' : 'under'} ${say(gauge, worstOf(side, then))}, not ${sayWithUnit(gauge, worstOf(side, otherwise))}`;
}

const pointTo = ({ gauge, species }: Target, title: string): Lead => ({ reach: null, gauge, ...(species && { species }), title, result: 'See what would help' });

/** What comes first of all: the best help for the most wrong of what anything helps, with what the tank has; where all that helps would have to be fitted first, where to read of it; null where nothing does. */
function leadFrom(table: Table): Lead | null {
  let elsewhere: Lead | null = null;
  for (const concern of table.concerns) {
    const { offers } = helpWith(concern, table);
    const best = atHand(concern, offers);
    if (!best) {
      if (offers.some(({ row }) => row.starts === 'new')) elsewhere ??= pointTo(concern, 'No quick fix');
      continue;
    }
    const { row } = best;
    return {
      reach: row.reach,
      gauge: concern.gauge,
      ...(concern.species && { species: concern.species }),
      title: row.title,
      result: row.starts === 'again' ? leftOff(concern, hoursOf(concern, table.left, row.done)) : brings(concern, table, row),
      ...((row.harm ?? row.cost) && { cost: (row.harm ?? row.cost)!.says }),
    };
  }
  return elsewhere;
}

/** ppm of ammonia the bacteria of a cycling tank have eaten a dose down to when it is time for another. */
const EATEN = 0.25;

/** What a tank nobody has lived in yet wants next. */
function setup(tank: LabTank): Lead | null {
  const { state, keeper } = tank;
  const next = !state.equipment.filter.enabled
    ? ({ hand: 'filter', gauge: 'flow' } as const)
    : (GAUGES.ammonia.read(state) ?? Infinity) < EATEN
      ? ({ hand: 'doseAmmonia', gauge: 'ammonia' } as const)
      : null;
  const reach = next && opened({ state, keeper }, next.hand);
  if (reach && isFitting(tank, reach)) return pointTo(next, 'No filter yet');
  return reach && { reach, gauge: next.gauge, title: titleOf(reach, tank), result: changes(next.gauge, state, reached(state, reach)) };
}

function nextVisit(tank: LabTank): string {
  const { keeper, state } = tank;
  const dues = busyWith(lifeOf(tank).keeper, state).flatMap((entry) => {
    const due = dueIn(entry, state.tick, keeper.hour ?? KEEPER_HOUR);
    return due === null ? [] : [{ due, says: choreInShort(entry.action, state) }];
  });
  if (dues.length === 0) return 'Nobody else looks after this tank';
  const due = Math.min(...dues.map((each) => each.due));
  const [first, ...others] = dues.filter((each) => each.due === due);
  return others.length > 0 ? `Keeper ${untilDue(due)}, with ${others.length + 1} chores` : `Keeper ${untilDue(due)}: ${first!.says}`;
}

/** Nothing for a hand to do, and when the keeper next has something. */
export const calmLead = (tank: LabTank, concerns: readonly Concern[] = []): Lead => ({
  reach: null,
  gauge: null,
  title: concerns.length > 0 || (!standingOf(tank).isEmpty && wrongsOf(tank).length > 0) ? 'No quick fix for this' : 'Nothing to do',
  result: nextVisit(tank),
});

/** What can be told of a tank nobody lives in without running any of its days ahead; null for any other. */
export function leadAtOnce(tank: LabTank): Lead | null {
  const { lost, isEmpty } = standingOf(tank);
  if (!isEmpty) return null;
  const { state, keeper } = tank;
  const bodies = opened({ state, keeper }, 'removeBodies');
  if (bodies) return { reach: bodies, gauge: 'bodies', title: titleOf(bodies, tank), result: changes('bodies', state, reached(state, bodies)) };
  return lost.length === 0 ? setup(tank) : null;
}

/** What to do first, once every act has been tried. */
export function leadOf(tank: LabTank, table: Table): Lead {
  const { concerns } = table;
  const isPassing = concerns.length > 0 && concerns.every((concern) => !concern.species && comesBack(concern, table));
  return leadFrom(table) ?? { ...calmLead(tank, concerns), ...(isPassing && { title: 'It comes right by itself' }) };
}

/** What a tank whose clock is running, or whose two days are being run, says meanwhile. */
export const WAITING: Record<'running' | 'seeking', Lead> = {
  running: { reach: null, gauge: null, title: 'Pause to see what helps', result: 'Each act is tried two days ahead' },
  seeking: { reach: null, gauge: null, title: 'Looking for what helps', result: 'Trying each act two days ahead' },
};

export const UNKNOWN: Lead = { reach: null, gauge: null, title: 'No advice this time', result: 'The two days ahead did not run' };
