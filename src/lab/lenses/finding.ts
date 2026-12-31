import type { SimulationState } from '../../index.js';
import { kin, theKin, type Severity, type Side } from '../bands/bands.js';
import { GAUGES, say, sayWithUnit, type GaugeId } from '../bands/gauges.js';
import { drawingOf, isAnimal, type Species } from '../draw/catalogue.js';
import { ago, hourName } from '../figures.js';
import { dayOf } from '../../keeper/index.js';
import type { LastHour } from '../tank/hour.js';
import type { LabTank } from '../terms.js';
import { sayAmountWithUnit } from './amounts.js';
import { sayCause } from './causes.js';
import { habitOf, swingsIn, swingsOf, wrongsOf, type Judged, type Out, type Swing, type Wrong } from './judging.js';
import { lensFor, lensOf, stockOf, type LensId } from './lenses.js';
import { standingOf } from './standing.js';

/** What each figure is said to be doing once it is out of its band on a side. */
type Says = { [S in Side]?: (value: string) => string };

const SENTENCES = {
  bodies: { high: (v) => `There are ${v} of bodies in the tank` },
  freeAmmonia: { high: (v) => `Free ammonia is standing at ${v}` },
  nitrite: { high: (v) => `Nitrite is standing at ${v}` },
  oxygen: { low: (v) => `Oxygen is down to ${v}`, high: (v) => `Oxygen is up at ${v}` },
  temperature: { low: (v) => `The water has cooled to ${v}`, high: (v) => `The water has warmed to ${v}` },
  co2: { low: (v) => `CO₂ is drawn down to ${v}`, high: (v) => `CO₂ is up at ${v}` },
  ammonia: { high: (v) => `Ammonia is standing at ${v}` },
  ph: { low: (v) => `pH has fallen to ${v}`, high: (v) => `pH has climbed to ${v}` },
  nitrate: { high: (v) => `Nitrate has gathered to ${v}` },
  level: { low: (v) => `The water is down to ${v} of the tank` },
  weakestFish: { low: (v) => `The weakest fish is down to ${v} of its condition` },
  crawlerCondition: { low: (v) => `Snails and shrimp are down to ${v} of their condition` },
  weakestPlant: { low: (v) => `The weakest plant is down to ${v} of its condition` },
  fishFed: { low: (v) => `The fish are down to ${v} of their reserve` },
  kh: { low: (v) => `The carbonate is down to ${v}`, high: (v) => `The carbonate is up at ${v}` },
  gh: { low: (v) => `Hardness is down to ${v}`, high: (v) => `Hardness is up at ${v}` },
  phosphate: { high: (v) => `Phosphate has gathered to ${v}` },
  waste: { high: (v) => `There are ${v} of waste loose in the water` },
  mulm: { high: (v) => `There are ${v} of mulm in the bed` },
  greenWater: { high: (v) => `Green water has reached ${v}` },
  film: { high: (v) => `Film covers ${v} of the glass` },
} as const satisfies Record<Judged, Says>;

export interface Finding {
  /** The lens it belongs to; none for a tank with nothing to say of one. */
  lens: LensId | null;
  /** The figure it is about, and the side it is out on. */
  at: { gauge: GaugeId; side: Side } | null;
  severity: Severity;
  chip: string;
  sentence: string;
  /** Its band, then what feeds it and what drains it, a sentence each. */
  lines: string[];
}

const capital = (text: string): string => text[0]!.toUpperCase() + text.slice(1);
const listed = (parts: string[]): string => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : (parts[0] ?? ''));

function bandOf({ gauge, side, edge: { watch, alert, who } }: Pick<Out, 'gauge' | 'side' | 'edge'>): string {
  const [low, at] = [side === 'low', sayWithUnit(gauge, watch)];
  if (who) return `${capital(kin(who))} ${low ? 'need at least' : 'can take up to'} ${at}.`;
  if (say(gauge, watch) === say(gauge, alert)) return `It alerts ${low ? 'under' : 'past'} ${at}.`;
  return `Its band ${low ? 'starts' : 'ends'} at ${at}. It alerts ${low ? 'under' : 'past'} ${say(gauge, alert)}.`;
}

/** The largest feed and the largest drain of its last hour. The side that pushes it out comes first. pH has no stock of its own, and moves the other way from CO₂. */
function balanceOf({ gauge, side }: Out, hour: LastHour | null): string[] {
  const stock = gauge === 'ph' ? 'co2' : stockOf(gauge);
  if (!stock || !hour) return [];
  const { feeds: [feed], drains: [drain] } = hour.ledgers[stock];
  const of = gauge === 'ph' ? ' of CO₂, which it moves against,' : '';
  const fed = feed ? `Largest feed${of} in the last hour: ${sayCause(feed)}, ${sayAmountWithUnit(stock, feed.amount)}.` : 'Nothing fed it in the last hour.';
  const drained = drain ? `Largest drain${of} in the last hour: ${sayCause(drain)}, ${sayAmountWithUnit(stock, drain.amount)}.` : 'Nothing drained it in the last hour.';
  const isFedOut = (side === 'high') !== (gauge === 'ph');
  return isFedOut ? [fed, drained] : [drained, fed];
}

const manyOf = (species: Species[]): string => listed(species.map((one) => drawingOf(one).many));

const DAY = 24;
const day = (tick: number): string => `day ${dayOf(tick)}`;

/** What a tank calm now went through in the day behind it. */
function swung(tank: LabTank, swing: Swing): Finding {
  const { gauge, side, value, tick } = swing;
  const { name } = GAUGES[gauge];
  const [low, habit, hour] = [side === 'low', habitOf(tank, swing), hourName(tick % DAY)];
  return {
    lens: lensFor(gauge),
    at: { gauge, side },
    severity: 'safe',
    chip: 'In band now',
    sentence: habit ? `${name} ${low ? 'drops under' : 'climbs over'} its band every ${habit}` : `${name} was ${low ? 'under' : 'over'} its band at ${hour}`,
    lines: [`${low ? 'Down to' : 'Up to'} ${sayWithUnit(gauge, value)}${habit ? ` at ${hour}` : ' then'}, ${sayWithUnit(gauge, standingOf(tank).reads[gauge])} now.`, bandOf(swing)],
  };
}

const counted = (n: number, one: string, many: string): string[] => (n === 0 ? [] : [`${n} ${n === 1 ? one : many}`]);

const NOBODY: Omit<Finding, 'sentence' | 'lines'> = { lens: null, at: null, severity: 'safe', chip: 'Nothing to judge' };

function calm(tank: LabTank, lens: LensId | null): Finding {
  const { state: { fish, plants, colonies }, history } = tank;
  const { reads, isEmpty, lost: gone } = standingOf(tank);
  if (isEmpty) {
    const isNew = (history.ticks[0] ?? 0) <= DAY && Object.keys(history.alive).length === 0;
    return { ...NOBODY, sentence: `Nobody lives here${isNew ? ' yet' : gone.length > 0 ? ' any more' : ''}`, lines: ['Add fish or plants, and every reading is held to what they need.'] };
  }
  const living = [...counted(fish.length, 'fish', 'fish'), ...counted(plants.length, 'plant', 'plants'), ...(colonies.length > 0 ? ['a crew of snails and shrimp'] : [])];
  const standsAt = (lens ? lensOf(lens).vessels : []).flatMap(({ id, name = GAUGES[id].name }) => (reads[id] === null ? [] : [`${name} at ${sayWithUnit(id, reads[id])}`]));
  return {
    lens,
    at: null,
    severity: 'safe',
    chip: 'In band',
    sentence: lens ? `${lensOf(lens).name}: nothing is out of its band` : 'Nothing is out of its band',
    lines: standsAt.length > 0 ? [`${listed(standsAt)}.`] : [`${capital(listed(living))}, with every reading where they need it.`],
  };
}

function lost(tank: LabTank): Finding {
  const { lost: all, isEmpty } = standingOf(tank);
  const { tick: now } = tank.state;
  const [first] = [...all].sort((a, b) => b.tick - a.tick);
  const [worst] = swingsIn(tank, first!.tick - DAY, first!.tick).filter(({ gauge }) => !all.some(({ gauges }) => gauges.includes(gauge)));
  return {
    lens: 'life',
    at: { gauge: first!.gauges[0]!, side: 'low' },
    severity: 'alert',
    chip: 'Died out',
    sentence: isEmpty ? 'Everything here has died' : `${capital(listed(all.map(({ species }) => `the ${manyOf(species)}`)))} have died`,
    lines: [
      ...all.map(({ species, tick }) => `The last of the ${manyOf(species)} died on ${day(tick)}, ${ago(now - tick)}.`),
      ...(worst ? [`${GAUGES[worst.gauge].name} stood at ${sayWithUnit(worst.gauge, worst.value)} in the day before.`] : []),
    ],
  };
}

/** The weakest of some, and what the rest of them stand at. */
function weakest({ fish, plants }: SimulationState, { gauge }: Wrong): { species: Species; rest: string[] } | null {
  const all: { species: Species; condition: number }[] = gauge === 'weakestFish' ? fish.map(({ species, health }) => ({ species, condition: health })) : gauge === 'weakestPlant' ? plants : [];
  if (all.length === 0) return null;
  const { species } = all.reduce((a, b) => (b.condition < a.condition ? b : a));
  const mean = all.reduce((sum, { condition }) => sum + condition, 0) / all.length;
  return { species, rest: all.length > 1 ? [`All ${all.length} ${gauge === 'weakestFish' ? 'fish' : 'plants'} average ${mean.toFixed(0)}%.`] : [] };
}

function wrong(tank: LabTank, out: Wrong): Finding {
  const { gauge, side, severity, value, edge, falling } = out;
  if (out.lost) return lost(tank);
  const about = { lens: lensFor(gauge), at: { gauge, side }, severity };
  const least = weakest(tank.state, out);
  if (falling) {
    return { ...about, chip: 'Watch, falling', sentence: `${capital(falling.every(isAnimal) ? theKin(falling) : `the ${manyOf(falling)}`)} are losing condition`, lines: [`The weakest stands at ${sayWithUnit(gauge, value)}. ${bandOf(out)}`] };
  }
  const says = (SENTENCES[gauge] as Says)[side]!;
  return {
    ...about,
    chip: `${severity === 'alert' ? 'Alert' : 'Watch'}, ${side === 'low' ? 'under' : 'over'} ${say(gauge, edge[severity])}`,
    sentence: least ? `The weakest ${drawingOf(least.species).one} is down to ${sayWithUnit(gauge, value)} of its condition` : says(sayWithUnit(gauge, value)),
    lines: [bandOf(out), ...(least?.rest ?? []), ...balanceOf(out, tank.hour)],
  };
}

const isIn =
  (lens: LensId | undefined) =>
  ({ gauge }: { gauge: GaugeId }): boolean =>
    lens === undefined || lensFor(gauge) === lens;

/** What is most wrong with a tank, or with what one lens reads of it; where nothing is, what the day behind it went through. */
export function findingOf(tank: LabTank, lens?: LensId): Finding {
  const [first] = wrongsOf(tank).filter(isIn(lens));
  if (first) return wrong(tank, first);
  const [swing] = swingsOf(tank).filter(isIn(lens));
  return swing ? swung(tank, swing) : calm(tank, lens ?? null);
}
