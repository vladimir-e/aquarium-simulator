import type { SimulationState } from '../../index.js';
import { KEEPER_HOUR } from '../../keeper/index.js';
import { GAUGES, inSentence, say, sayWithUnit, type GaugeId } from '../bands/gauges.js';
import { choreInShort, untilDue } from '../hands/chores.js';
import { forecast, type Forecast, type Hours } from '../hands/forecast.js';
import { opened, reached, titleOf, type Act } from '../hands/index.js';
import { busyWith, dueIn, lifeOf, type Life } from '../hands/keeping.js';
import { DAY } from '../figures.js';
import { stoppedIn } from '../hands/record.js';
import type { DeviceId, LabTank, Reach } from '../terms.js';
import { habitOf, swingsOf, wrongsOf, type Wrong } from './judging.js';
import { allowed, hoursOf, isWorthIt, leftOff, livesBy, mayLiveBy, priceOf, putsRight, restartsFor, waysOf, type Price } from './mends.js';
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

const mendsFor = ({ gauge, side, lost, falling, stopped }: Wrong): readonly Act[] => (lost ? [] : [...new Set<Act>([...restartsFor(gauge, stopped, side), ...(falling ? [] : putsRight(gauge, side))])]);

const changes = (gauge: GaugeId, state: SimulationState, after: SimulationState): string =>
  `${inSentence(gauge)} ${say(gauge, GAUGES[gauge].read(state))} to ${sayWithUnit(gauge, GAUGES[gauge].read(after))}, now`;

/** What a hand that works by the hour brings a figure to over the second day after it, and what it would have come to. */
function keeps({ gauge, side }: Wrong, left: Hours, done: Hours): string {
  const worst = (hours: Hours): number => {
    const day = hours.slice(-DAY).filter((value) => value !== null);
    return side === 'low' ? Math.min(...day) : Math.max(...day);
  };
  return `${inSentence(gauge)} ${side === 'low' ? 'over' : 'under'} ${say(gauge, worst(done))}, not ${sayWithUnit(gauge, worst(left))}`;
}

/** The most wrong figure a hand could move, or with nothing wrong now one that leaves its band every day. The water of a tank everyone has died in is nobody's any more. */
export function wrongToMend(tank: LabTank): Wrong | null {
  const { lost, isEmpty } = standingOf(tank);
  const isDead = isEmpty && lost.length > 0;
  const wrongs = wrongsOf(tank);
  const all = wrongs.length > 0 ? wrongs : swingsOf(tank).filter((swing) => habitOf(tank, swing) !== null);
  return all.find((wrong) => mendsFor(wrong).length > 0 && (!isDead || wrong.gauge === 'level')) ?? null;
}

/** What there is to mend here: the stopped devices the tank may live by, and the figure to put right. */
export interface Mending {
  off: DeviceId[];
  wrong: Wrong | null;
}

export function toMend(tank: LabTank): Mending | null {
  const [off, wrong] = [mayLiveBy(tank.state, stoppedIn(tank)), wrongToMend(tank)];
  return off.length > 0 || wrong ? { off, wrong } : null;
}

/** A stopped device started again, for what leaving it off comes to. */
function restarted({ state, keeper }: Life, device: DeviceId, left: Forecast): Lead | null {
  const [reach, told] = [opened({ state, keeper }, device), leftOff(device, { state, left })];
  return reach && told && { reach, gauge: told.gauge, title: titleOf(reach, state), result: told.says };
}

/**
 * What comes first of all, each way run two days ahead beside the tank left alone;
 * null where nothing does. A stopped device the tank lives by is started again
 * before anything else, and any other that keeps the wrong figure before what else
 * might mend that, whatever it costs on the way. Of the rest none may leave another
 * figure worse, but that an alert is worth a slight slip of one where the hand has
 * no gentler way.
 */
export function mendFor(life: Life, { off, wrong }: Mending): Lead | null {
  const { state } = life;
  const left = forecast(life);
  for (const device of off) {
    const lead = livesBy(device, { state, left }) ? restarted(life, device, left) : null;
    if (lead) return lead;
  }
  if (!wrong) return null;
  const { gauge, side, severity } = wrong;
  const restarts = restartsFor(gauge, wrong.stopped, side);

  const tried = (reach: Reach): { price: Price; lead: Lead } | null => {
    const after = reached(state, reach);
    if (after === state) return null;
    const done = forecast({ ...life, state: after });
    const [otherwise, then] = [hoursOf(wrong, left), hoursOf(wrong, done)];
    if (!isWorthIt(wrong, otherwise, then)) return null;
    const isAtOnce = say(gauge, GAUGES[gauge].read(state)) !== say(gauge, GAUGES[gauge].read(after));
    return {
      price: priceOf(wrong, state, after, { left, done }),
      lead: { reach, gauge, title: titleOf(reach, state), result: isAtOnce ? changes(gauge, state, after) : keeps(wrong, otherwise, then) },
    };
  };

  for (const act of mendsFor(wrong)) {
    const restart = restarts.find((device) => device === act);
    const lead = restart ? restarted(life, restart, left) : allowed(waysOf(life, act).flatMap((reach) => tried(reach) ?? []), severity)[0]?.lead;
    if (lead) return lead;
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
    return due === null ? [] : [{ due, says: choreInShort(entry.action, state) }];
  });
  if (dues.length === 0) return 'Nobody else looks after this tank';
  const due = Math.min(...dues.map((each) => each.due));
  const [first, ...others] = dues.filter((each) => each.due === due);
  return others.length > 0 ? `Keeper ${untilDue(due)}, with ${others.length + 1} chores` : `Keeper ${untilDue(due)}: ${first!.says}`;
}

/** Nothing for a hand to do, and when the keeper next has something. */
export const calmLead = (tank: LabTank): Lead => ({
  reach: null,
  gauge: null,
  title: !standingOf(tank).isEmpty && (wrongsOf(tank).length > 0 || wrongToMend(tank)) ? 'No quick fix for this' : 'Nothing to do',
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
  running: { reach: null, gauge: null, title: 'Pause to see what helps', result: 'Each act is tried two days ahead' },
  seeking: { reach: null, gauge: null, title: 'Looking for what helps', result: 'Trying each act two days ahead' },
};

export const UNKNOWN: Lead = { reach: null, gauge: null, title: 'No advice this time', result: 'The two days ahead did not run' };
