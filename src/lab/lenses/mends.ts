import type { SimulationState } from '../../index.js';
import { edgesOf, sideOut, theKin, type Edge, type Edges, type Severity, type Side } from '../bands/bands.js';
import { GAUGES, inSentence, readAll, say, sayWithUnit, type GaugeId } from '../bands/gauges.js';
import { drawingOf, isAnimal, type Species } from '../draw/catalogue.js';
import { DAY, capital, fahrenheit, mean } from '../figures.js';
import type { WaterChange } from '../hands/care.js';
import type { Forecast, Hours } from '../hands/forecast.js';
import { DRIFTWOOD, GRAVEL_VAC, LIMESTONE, opened, type Act } from '../hands/index.js';
import type { Life } from '../hands/keeping.js';
import { meetsAfter, verdict } from '../hands/verdict.js';
import type { DeviceId, Reach } from '../terms.js';
import { JUDGED, isJudged, outOf, type Judged, type Out, type Wrong } from './judging.js';

/** The acts a keeper puts each figure right by, best first. */
const MENDS: Record<Judged, readonly Act[] | Record<Side, readonly Act[]>> = {
  bodies: ['removeBodies'],
  freeAmmonia: ['filter', 'waterChange', 'removeBodies'],
  nitrite: ['filter', 'waterChange'],
  oxygen: { low: ['filter', 'airPump', 'waterChange', 'powerhead'], high: [] },
  temperature: { low: ['heater', 'waterChange'], high: ['waterChange', 'heater'] },
  co2: { low: ['waterChange', 'co2Generator'], high: ['airPump', 'waterChange', 'co2Generator'] },
  ammonia: ['filter', 'waterChange', 'removeBodies'],
  ph: { low: ['waterChange', LIMESTONE, 'airPump', 'co2Generator'], high: ['waterChange', DRIFTWOOD] },
  nitrate: ['waterChange'],
  level: ['topOff', 'ato'],
  weakestFish: [],
  crawlerCondition: [],
  weakestPlant: ['light'],
  fishFed: ['feed', 'autoFeeder'],
  kh: { low: ['waterChange', LIMESTONE], high: ['waterChange'] },
  gh: { low: ['waterChange', LIMESTONE], high: ['waterChange', 'topOff'] },
  phosphate: ['waterChange'],
  waste: [],
  mulm: [GRAVEL_VAC],
  greenWater: ['waterChange'],
  film: ['scrubAlgae'],
};

export function putsRight(gauge: Judged, side: Side): readonly Act[] {
  const mends = MENDS[gauge];
  return 'low' in mends ? mends[side] : mends;
}

const BACTERIA = ['ammoniaBacteria', 'nitriteBacteria', 'nitrosomonas', 'comammox', 'filterAmmoniaBacteria', 'filterNitriteBacteria'] as const satisfies readonly GaugeId[];

/** The figures each device keeps where they belong for as long as it runs, by the side they go to without it. */
const KEEPS: Partial<Record<DeviceId, { [S in Side]?: readonly GaugeId[] }>> = {
  filter: { high: ['freeAmmonia', 'nitrite', 'ammonia', 'oxygen'], low: ['oxygen', 'filterFlow', 'flow', ...BACTERIA] },
  heater: { low: ['temperature'] },
  light: { low: ['weakestPlant', 'plantCondition', 'light', 'floorLight'] },
  airPump: { high: ['oxygen'], low: ['oxygen'] },
  co2Generator: { low: ['co2'] },
  ato: { low: ['level'] },
};

const SIDES = ['high', 'low'] as const;

export const isKeptBy = (device: DeviceId, gauge: GaugeId, side?: Side): boolean => SIDES.some((each) => (side ?? each) === each && KEEPS[device]?.[each]?.includes(gauge));

/** The devices to start again for a figure, out on a side where one is told, of those that were stopped here. */
export const restartsFor = (gauge: GaugeId, stopped: readonly DeviceId[] = [], side?: Side): DeviceId[] => stopped.filter((device) => isKeptBy(device, gauge, side));

type Stopped = { state: SimulationState; left: Forecast };

/** The devices a tank may live or die by, the gravest to be without first, and whether this one does, by its two days with it off. */
const LIFELINES: Partial<Record<DeviceId, (tank: Stopped) => boolean>> = {
  filter: () => true,
  heater: ({ state }) => {
    const low = edgesOf(state).temperature?.low;
    return low?.who !== undefined && fahrenheit(state.environment.roomTemperature) < low.watch;
  },
  airPump: ({ state, left }) => left.oxygen.some((value) => sideOut('oxygen', value, edgesOf(state)) === 'low'),
};

const isLivedIn = ({ fish, colonies, plants }: SimulationState): boolean => fish.length + colonies.length + plants.length > 0;

/** Those of the stopped devices a tank with anyone in it may live by. Which of them it does takes its two days with them off. */
export const mayLiveBy = (state: SimulationState, stopped: readonly DeviceId[]): DeviceId[] => (isLivedIn(state) ? (Object.keys(LIFELINES) as DeviceId[]).filter((device) => stopped.includes(device)) : []);

/** Whether a tank lives by a device that was stopped here: such a one is started again before anything else is done, whatever it costs on the way. */
export const livesBy = (device: DeviceId, tank: Stopped): boolean => isLivedIn(tank.state) && LIFELINES[device]?.(tank) === true;

/** What leaving a device off comes to in two days, and the figure that is told by: the one furthest out of its band, or where none is what the device keeps. */
export function leftOff(device: DeviceId, { state, left }: Stopped): { gauge: GaugeId; says: string } | null {
  const edges = edgesOf(state);
  const told = SIDES.flatMap((side) =>
    (KEEPS[device]?.[side] ?? []).flatMap((gauge) => {
      const held = left[gauge].filter((value) => value !== null);
      if (held.length === 0) return [];
      const value = side === 'low' ? Math.min(...held) : Math.max(...held);
      const out = isJudged(gauge) ? outOf(gauge, value, edges) : null;
      return [{ gauge, side, value, now: held[0]!, far: out?.side === side ? out.far : -1 }];
    })
  );
  const [worst] = told.sort((a, b) => b.far - a.far);
  if (!worst) return null;
  if (device === 'filter' && worst.far < 0) {
    const [now, then] = ([0, -1] as const).map((at) => (left.filterAmmoniaBacteria.at(at) ?? 0) + (left.filterNitriteBacteria.at(at) ?? 0)) as [number, number];
    const lost = now > 0 ? Math.round(100 * (1 - then / now)) : 0;
    return { gauge: 'nitrite', says: lost > 0 ? `Left off, ${lost}% of its bacteria die in two days` : 'Left off, no bacteria can settle in it' };
  }
  const { gauge, side, value, now } = worst;
  const goes = say(gauge, value) === say(gauge, now) ? 'stays at' : side === 'low' ? 'drops to' : 'climbs to';
  return { gauge, says: `Left off, ${inSentence(gauge)} ${goes} ${sayWithUnit(gauge, value)}` };
}

/** The figures nothing done for them may bring lower: a colony of bacteria is only ever wanted larger. */
export const onlyGrows = (gauge: GaugeId): boolean => (BACTERIA as readonly GaugeId[]).includes(gauge);

/** Whether rinsing the filter would only cost it bacteria: with none of the flow they live on, they grow none back. */
export const isRinseHarmful = ({ equipment: { filter } }: SimulationState): boolean => !filter.enabled;

/** How an act may be laid on: as it opens, and a water change half as large too, for where all of it does harm. */
export function waysOf(life: Life, act: Act): Reach[] {
  const reach = opened(life, act);
  if (reach?.hand === 'filterClean' && isRinseHarmful(life.state)) return [];
  if (reach?.hand !== 'waterChange') return reach ? [reach] : [];
  const { share, vacuum } = reach.settings as WaterChange;
  return [share, Math.max(0.05, Math.round(share * 10) / 20)].map((each) => ({ hand: 'waterChange', settings: { share: each, vacuum } }));
}

/** The share of the way back to its band a mend has to bring a figure, over the two days after it. */
const WORTH_IT = 0.15;

const beyond = (hours: Hours, { watch }: Edge, side: Side): number => hours.reduce<number>((sum, value) => sum + (value === null ? 0 : Math.max(0, side === 'low' ? watch - value : value - watch)), 0);

/** A condition moves by the week: two days show no more than which way it goes. */
const SLOW: readonly GaugeId[] = ['weakestFish', 'crawlerCondition', 'weakestPlant'];

/** Whether an act brings a figure back toward its band by enough to advise it. */
export function isWorthIt({ gauge, side, edge }: Pick<Out, 'gauge' | 'side' | 'edge'>, left: Hours, done: Hours): boolean {
  if (SLOW.includes(gauge)) return say(gauge, done.at(-1)) !== say(gauge, left.at(-1)) && (side === 'low') === done.at(-1)! > left.at(-1)!;
  if (meetsAfter(gauge, left, done) !== null && say(gauge, left[0]) === say(gauge, done[0])) return false;
  const otherwise = beyond(left, edge, side);
  return otherwise > 0 && beyond(done, edge, side) <= (1 - WORTH_IT) * otherwise;
}

/** Shown digits' worth a figure in its band has to be moved by to be worth a word. */
const NOTICED = 1.5;

/** How far an act moves a figure nothing is wrong with, over the second day after it: what it did at once and that has come back by then is nothing. */
export function lastsBy(gauge: GaugeId, left: Hours, done: Hours): number {
  const moved = left.map((value, hour) => (done[hour] ?? 0) - (value ?? 0)).slice(-DAY);
  return mean(moved.map(Math.abs)) < NOTICED * 10 ** -GAUGES[gauge].digits ? 0 : mean(moved);
}

/** How much further out than it would have been counts as worse, by the width of a figure's watch. */
const WORSE = 0.1;

/** How far into its watch another figure may slip for the sake of an alert. */
const SLIGHT = 0.5;

/** Points a species' weakest may be brought lower by over the two days and be no worse off: a condition settles anew by as much after any chore. */
const UNFELT = 3;

/** What an act does to everything but what it is for: how badly, and the gravest of it. */
export interface Price {
  is: 'none' | 'slight' | 'grave';
  says: string | null;
}

/** The two days ahead left alone, and with an act done. */
export interface Both {
  left: Forecast;
  done: Forecast;
}

/** The hours ahead of what is wrong: its own figure, or the reserve of the hungriest where one species goes hungry. */
export const hoursOf = ({ gauge, hungry }: Pick<Wrong, 'gauge' | 'hungry'>, run: Forecast): Hours => (hungry ? (run.fed[hungry[0]!] ?? []) : run[gauge]);

/** Who comes out of an act worst, and where it leaves their weakest; null where nobody is worse off. */
function worseOff({ left, done }: Both): { species: Species; lowest: number } | null {
  const lowest = (run: Forecast, species: Species): number => Math.min(...left.weakest[species]!.map((_, hour) => run.weakest[species]?.[hour] ?? 0));
  const [most] = (Object.keys(left.weakest) as Species[])
    .map((species) => ({ species, lowest: lowest(done, species), by: lowest(left, species) - lowest(done, species) }))
    .filter(({ by }) => by > UNFELT)
    .sort((a, b) => b.by - a.by);
  return most ?? null;
}

/** The figures an act brings out of their band, or further out, over its two days: how far, and where to. */
function worsened(state: SimulationState, after: SimulationState, run: Both): Out[] {
  const edges = { left: edgesOf(state), done: edgesOf(after) };
  const furthest = (gauge: Judged, side: Side, hours: Forecast, held: Edges): Out | null =>
    hours[gauge].reduce<Out | null>((most, value) => {
      const out = outOf(gauge, value, held);
      return out?.side === side && out.far > (most?.far ?? -Infinity) ? out : most;
    }, null);
  return JUDGED.flatMap((gauge) =>
    (['low', 'high'] as const).flatMap((side) => {
      const is = furthest(gauge, side, run.done, edges.done);
      return is && is.far > (furthest(gauge, side, run.left, edges.left)?.far ?? -Infinity) + WORSE ? [is] : [];
    })
  );
}

const sayWorse = ({ species, lowest }: { species: Species; lowest: number }): string => {
  const who = isAnimal(species) ? theKin([species]) : `the ${drawingOf(species).many}`;
  return lowest < 0.5 ? `${capital(who)} die of it.` : `${capital(who)} drop to ${lowest.toFixed(0)} condition.`;
};

const sayOut = ({ gauge, side, value }: Out): string => `${GAUGES[gauge].name} ${side === 'low' ? 'drops' : 'climbs'} to ${sayWithUnit(gauge, value)}`;

/** What an act does to every figure but the one it mends, and to everyone here: `slight` where one leaves its band, or is out further, by less than half its watch. */
export function priceOf(mended: Pick<Out, 'gauge' | 'side'> | null, state: SimulationState, after: SimulationState, run: Both): Price {
  const [most] = worsened(state, after, run)
    .filter(({ gauge, side }) => gauge !== mended?.gauge || side !== mended.side)
    .sort((a, b) => b.far - a.far);
  const worse = worseOff(run);
  if (worse) return { is: 'grave', says: sayWorse(worse) };
  if (most) return { is: most.far >= SLIGHT ? 'grave' : 'slight', says: `${sayOut(most)}.` };
  const ruling = verdict({ reads: readAll(state), edges: edgesOf(state) }, { reads: readAll(after), edges: edgesOf(after) }, run);
  return ruling?.harm ? { is: 'slight', says: ruling.text } : { is: 'none', says: null };
}

/** What starting a device again costs on the way to what it is for: the figure it brings furthest out of its band. Null where it costs nothing. */
export function costOf(state: SimulationState, after: SimulationState, run: Both): string | null {
  const [most] = worsened(state, after, run).sort((a, b) => b.far - a.far);
  return most ? `${sayOut(most)} first.` : null;
}

/** Of the ways an act was tried, those that may be advised: ones that harm nothing, or against an alert, where there is none, ones that do so slightly. */
export function allowed<T extends { price: Price }>(ways: readonly T[], severity: Severity | null): T[] {
  const harmless = ways.filter(({ price }) => price.is === 'none');
  return harmless.length > 0 || severity !== 'alert' ? harmless : ways.filter(({ price }) => price.is === 'slight');
}
