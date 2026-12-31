import type { SimulationState } from '../../index.js';
import { edgesOf, type Edge, type Edges, type Severity, type Side } from '../bands/bands.js';
import { readAll, say, type GaugeId } from '../bands/gauges.js';
import type { WaterChange } from '../hands/care.js';
import type { Forecast } from '../hands/forecast.js';
import { DRIFTWOOD, GRAVEL_VAC, LIMESTONE, opened, type Act } from '../hands/index.js';
import type { Life } from '../hands/keeping.js';
import { verdict } from '../hands/verdict.js';
import type { Species } from '../draw/catalogue.js';
import type { Reach } from '../terms.js';
import { JUDGED, outOf, type Judged, type Out } from './judging.js';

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

/** How an act may be laid on: as it opens, and a water change half as large too, for where all of it does harm. */
export function waysOf(life: Life, act: Act): Reach[] {
  const reach = opened(life, act);
  if (reach?.hand !== 'waterChange') return reach ? [reach] : [];
  const { share, vacuum } = reach.settings as WaterChange;
  return [share, Math.max(0.05, Math.round(share * 10) / 20)].map((each) => ({ hand: 'waterChange', settings: { share: each, vacuum } }));
}

type Hours = readonly (number | null)[];

/** The share of the way back to its band a mend has to bring a figure, over the two days after it. */
const WORTH_IT = 0.15;

const beyond = (hours: Hours, { watch }: Edge, side: Side): number => hours.reduce<number>((sum, value) => sum + (value === null ? 0 : Math.max(0, side === 'low' ? watch - value : value - watch)), 0);

/** A condition moves by the week: two days show no more than which way it goes. */
const SLOW: readonly GaugeId[] = ['weakestFish', 'crawlerCondition', 'weakestPlant'];

/** Whether an act brings a figure back toward its band by enough to advise it. */
export function isWorthIt({ gauge, side, edge }: Pick<Out, 'gauge' | 'side' | 'edge'>, left: Hours, done: Hours): boolean {
  if (SLOW.includes(gauge)) return say(gauge, done.at(-1)) !== say(gauge, left.at(-1)) && (side === 'low') === done.at(-1)! > left.at(-1)!;
  const otherwise = beyond(left, edge, side);
  return otherwise > 0 && beyond(done, edge, side) <= (1 - WORTH_IT) * otherwise;
}

/** How much further out than it would have been counts as worse, by the width of a figure's watch. */
const WORSE = 0.1;

/** How far into its watch another figure may slip for the sake of an alert. */
const SLIGHT = 0.5;

/** Points a species' weakest may be brought lower by over the two days and be no worse off: a condition settles anew by as much after any chore. */
const UNFELT = 3;

export type Harm = 'none' | 'slight' | 'grave';

/** The two days ahead left alone, and with an act done. */
export interface Both {
  left: Forecast;
  done: Forecast;
}

function isAnyoneWorse({ left, done }: Both): boolean {
  const lowest = (run: Forecast, species: Species): number => Math.min(...(run.weakest[species] ?? []).filter((value) => value !== null));
  return (Object.keys(left.weakest) as Species[]).some((species) => lowest(done, species) < lowest(left, species) - UNFELT);
}

/** What an act does to every figure but the one it mends, and to everyone here: `slight` where one leaves its band, or is out further, by less than half its watch. */
export function harmOf(mended: Pick<Out, 'gauge' | 'side'> | null, state: SimulationState, after: SimulationState, run: Both): Harm {
  const edges = { left: edgesOf(state), done: edgesOf(after) };
  const furthest = (gauge: Judged, side: Side, hours: Forecast, held: Edges): number =>
    Math.max(
      -Infinity,
      ...hours[gauge].map((value) => {
        const out = outOf(gauge, value, held);
        return out?.side === side ? out.far : -Infinity;
      })
    );
  const worse = JUDGED.flatMap((gauge) =>
    (['low', 'high'] as const).flatMap((side) => {
      if (gauge === mended?.gauge && side === mended.side) return [];
      const far = furthest(gauge, side, run.done, edges.done);
      return far > furthest(gauge, side, run.left, edges.left) + WORSE ? [far] : [];
    })
  );
  if (Math.max(0, ...worse) >= SLIGHT || isAnyoneWorse(run)) return 'grave';
  const isHarm = worse.length > 0 || verdict({ reads: readAll(state), edges: edges.left }, { reads: readAll(after), edges: edges.done }, run)?.harm;
  return isHarm ? 'slight' : 'none';
}

/** Of the ways an act was tried, those that may be advised: ones that harm nothing, or against an alert, where there is none, ones that do so slightly. */
export function allowed<T extends { harm: Harm }>(ways: readonly T[], severity: Severity | null): T[] {
  const harmless = ways.filter(({ harm }) => harm === 'none');
  return harmless.length > 0 || severity !== 'alert' ? harmless : ways.filter(({ harm }) => harm === 'slight');
}
