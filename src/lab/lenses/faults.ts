import { STOCKS, toFahrenheit, type SimulationState, type StockKey } from '../../index.js';
import { dayOf } from '../../keeper/index.js';
import type { ReadingId } from '../../readings/index.js';
import { billions } from '../bands/gauges.js';
import { DAY, capital, hourName } from '../figures.js';
import type { SeenFault } from '../run/faults.js';
import { HAND, TOLD_STOCKS, type Stock } from '../run/hour.js';
import { AMOUNTS, sayFigure } from './amounts.js';
import { sayCause } from './causes.js';

/** What a stock is called where a fault tells of it, and the reading it is met at. */
const MET_AT: Record<StockKey, { name: string; at: ReadingId }> = {
  water: { name: 'water', at: 'level' },
  temperature: { name: 'the temperature', at: 'temp' },
  oxygen: { name: 'oxygen', at: 'o2' },
  co2: { name: 'CO₂', at: 'co2' },
  ammonia: { name: 'ammonia', at: 'tan' },
  nitrite: { name: 'nitrite', at: 'no2' },
  nitrate: { name: 'nitrate', at: 'no3' },
  phosphate: { name: 'phosphate', at: 'po4' },
  potassium: { name: 'potassium', at: 'k' },
  iron: { name: 'iron', at: 'fe' },
  kh: { name: 'KH', at: 'kh' },
  gh: { name: 'GH', at: 'gh' },
  food: { name: 'food', at: 'food' },
  waste: { name: 'waste', at: 'waste' },
  carrion: { name: 'dead bodies', at: 'bodies' },
  mulm: { name: 'mulm', at: 'mulm' },
  debris: { name: 'dirt in the filter', at: 'debris' },
  septic: { name: 'airless rot in the filter', at: 'debris' },
  oxygenOwed: { name: 'the oxygen airless rot has yet to take', at: 'o2' },
  bedNitrate: { name: 'nitrate in the bed', at: 'no3' },
  bedPhosphate: { name: 'phosphate in the bed', at: 'po4' },
  bedPotassium: { name: 'potassium in the bed', at: 'k' },
  bedIron: { name: 'iron in the bed', at: 'fe' },
  bedHardness: { name: 'hardness in the bed', at: 'gh' },
  tannins: { name: 'tannins in the wood', at: 'kh' },
  surfaceNitrosomonas: { name: 'quick ammonia bacteria on the glass', at: 'nitrosomonas' },
  surfaceComammox: { name: 'slow ammonia bacteria on the glass', at: 'comammox' },
  surfaceNob: { name: 'nitrite bacteria on the glass', at: 'nob' },
  bedNitrosomonas: { name: 'quick ammonia bacteria in the bed', at: 'nitrosomonas' },
  bedComammox: { name: 'slow ammonia bacteria in the bed', at: 'comammox' },
  bedNob: { name: 'nitrite bacteria in the bed', at: 'nob' },
  mediaNitrosomonas: { name: 'quick ammonia bacteria in the filter', at: 'media_aob' },
  mediaComammox: { name: 'slow ammonia bacteria in the filter', at: 'media_aob' },
  mediaNob: { name: 'nitrite bacteria in the filter', at: 'media_nob' },
};

export const metAt = ({ stock }: SeenFault): ReadingId => MET_AT[stock].at;

const isTold = (stock: StockKey): stock is Stock => (TOLD_STOCKS as readonly StockKey[]).includes(stock);

/** The least a figure of a fault is told at: one is never nothing, however little it is. */
const LEAST = 0.001;
const figure = (value: number): string => (value < LEAST ? `under ${LEAST}` : sayFigure(value));

/** So much of a stock in the lab's own unit, as its flows are told. */
function sayPast({ stock, past }: SeenFault, liters: number): string {
  const { name } = MET_AT[stock];
  if (isTold(stock)) {
    const { unit, inWords = unit, as, per, by } = AMOUNTS[stock];
    const told = figure((past * per(liters)) / (by === 'day' ? DAY : 1));
    if (stock === 'temperature') return `${told}\u00a0${inWords}`;
    return as ? `${told}\u00a0${inWords} of nitrogen as ${name}` : ['kh', 'gh'].includes(stock) ? `${told}\u00a0${inWords}` : `${told}\u00a0${inWords} of ${name}`;
  }
  const { unit } = STOCKS[stock];
  if (unit === 'units') return `${figure(billions(past))} billion ${name}`;
  return `${figure(unit === 'g' ? past * 1000 : past)}\u00a0mg of ${name}`;
}

const sayWhen = (tick: number): string => `${hourName(tick % DAY)} on day ${dayOf(tick)}`;

/** What is told of a fault, done already or about to be by the act it is told at. */
type When = 'done' | 'ahead';

/** What the simulation was asked for and could not do. */
export function sayFault(fault: SeenFault, { tick, tank }: SimulationState, when: When = 'done'): string {
  const { stock, bound, past, told, last } = fault;
  const isDone = when === 'done';
  const at = last === tick ? 'in the last hour' : `at ${sayWhen(last)}`;
  const who = isDone ? (told.cause === HAND ? sayCause(told) : `${at} ${sayCause(told)}`) : 'this';
  const much = sayPast(fault, tank.capacity);
  const does = (now: string, then: string): string => `${capital(who)} ${isDone ? then : now}`;
  const { name } = MET_AT[stock];
  if (bound === null) return `${does('moves', 'moved')} ${name} by an amount that is not a number.`;
  if (stock === 'temperature') {
    const edge = `${toFahrenheit(STOCKS.temperature.bounds[bound]).toFixed(0)}\u00a0°F, the ${bound === 'max' ? 'most' : 'least'} the simulation can hold`;
    return `${bound === 'max' ? does('warms', 'warmed') : does('cools', 'cooled')} the water ${much} past ${edge}.`;
  }
  if (past === 0) return `${does('takes', 'took')} more of what is in ${name} than ${isDone ? 'was' : 'is'} there.`;
  return bound === 'max' ? `${does('puts', 'put')} in ${much} that the tank has no room for.` : `${does('takes', 'took')} ${much} that ${isDone ? 'was' : 'is'} not there.`;
}

/** Since when it has come, and for how many hours, or that it has stopped; and in how many the tank was run ahead through, where that is not the same. */
export function saySince({ told, since, last, ahead }: SeenFault, { tick }: SimulationState): string {
  if (told.cause === HAND) return `That was at ${sayWhen(last)}.`;
  const hours = last - since + 1;
  const whileAhead = `While the tank ran ahead it came in ${ahead} ${ahead === 1 ? 'hour' : 'hours'}`;
  if (last < tick && ahead > 0) return `${whileAhead}, and it has not come since.`;
  if (last < tick) return hours === 1 ? 'It has not come since.' : `It had come every hour since ${sayWhen(since)}, for ${hours} hours, and has not since.`;
  const now = hours === 1 ? `It first came at ${sayWhen(since)}.` : `It has come every hour since ${sayWhen(since)}, for ${hours} hours now.`;
  return ahead > hours ? `${now} ${whileAhead} in all.` : now;
}

/** The latest first. Of those what a hand did comes before the rest, and then what has gone on longest. */
export const gravestFirst = (faults: readonly SeenFault[]): SeenFault[] =>
  [...faults].sort((a, b) => b.last - a.last || Number(b.told.cause === HAND) - Number(a.told.cause === HAND) || a.since - b.since);

/** The fault read next after a place, where the last leads back to the first. */
export function nextFault(faults: readonly SeenFault[], at: string | null): SeenFault | undefined {
  const all = gravestFirst(faults);
  const places = [...new Set(all.map(metAt))];
  const next = places[(places.findIndex((place) => place === at) + 1) % places.length];
  return all.find((fault) => metAt(fault) === next);
}
