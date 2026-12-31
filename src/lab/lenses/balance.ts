import type { SimulationState } from '../../index.js';
import type { Side as BandSide } from '../bands/bands.js';
import { drawingOf } from '../draw/catalogue.js';
import type { LastHour, Stock } from '../tank/hour.js';
import { sayAmountInWords, sayPeriod } from './amounts.js';
import { sayCause } from './causes.js';
import { flowIn, touches } from './flows.js';
import { LENS_IDS, lensOf, type FlowSpec, type Side } from './lenses.js';

/** A sentence starts on a capital, but for one that starts on pH. */
export const capital = (text: string): string => (text.startsWith('pH') ? text : text[0]!.toUpperCase() + text.slice(1));
export const listed = (parts: readonly string[]): string => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : (parts[0] ?? ''));

/** The words a flow leaves to the tank: who breathes in it, and what is green. */
export function inTank(text: string, { fish, colonies, plants }: Pick<SimulationState, 'fish' | 'colonies' | 'plants'>): string {
  const kinds = colonies.map(({ species }) => drawingOf(species).role);
  const animals = [...(fish.length > 0 || kinds.length === 0 ? ['fish'] : []), ...new Set(kinds)];
  return text.replace('{animals}', listed(animals)).replace('{greens}', plants.length > 0 ? 'plants' : 'algae');
}

/** Something that moved a stock over the last hour, and how it is said. */
export interface Mover {
  /** The flow it is drawn as; none for what no lens follows. */
  id: string | null;
  who: string;
  did: string;
  how: string;
  stock: Stock;
  amount: number;
  isOnce: boolean;
}

const DID: Record<Side, string> = { feeds: 'added', drains: 'took' };

const moverOf = (spec: FlowSpec, stock: Stock, hour: LastHour, state: SimulationState): Mover => ({
  id: spec.id,
  who: inTank(spec.who, state),
  did: spec.also?.stock === stock ? spec.also.did : spec.did,
  how: spec.how ? ` ${spec.how}` : '',
  stock: spec.stock,
  amount: flowIn(spec, hour).amount,
  isOnce: spec.isOnce === true,
});

/** Who moved a stock on one side in the last hour, largest first, gathered as the ribbons gather them and to the same figures. */
export function moversOf(stock: Stock, side: Side, hour: LastHour, state: SimulationState): Mover[] {
  const lens = LENS_IDS.map(lensOf).find(({ vessels }) => vessels.some((vessel) => vessel.stock === stock));
  const movers = lens
    ? lens.flows.filter((spec) => touches(spec, stock, side)).map((spec) => moverOf(spec, stock, hour, state))
    : hour.ledgers[stock][side].map((row): Mover => ({ id: null, who: sayCause(row), did: DID[side], how: '', stock, amount: row.amount, isOnce: false }));
  return movers.filter(({ amount }) => amount > 0).sort((a, b) => b.amount - a.amount);
}

export const sayMover = ({ who, did, how, stock, amount, isOnce }: Mover, liters: number): string => `${who} ${did} ${sayAmountInWords(stock, amount, liters, { isOnce })}${how}`;

/** Your hands are the last thing that happened to a tank. */
const isByHand = ({ who }: Mover): boolean => who === 'your hands';

const when = (mover: Mover, stock: Stock): string => (isByHand(mover) ? 'just now' : mover.isOnce ? 'in the last hour' : sayPeriod(stock));

/** Share of itself a stock has to move by in an hour to be going anywhere: a slow one still gets there. */
const HOLDS = 0.0001;

/** Where a stock went over the hour: 1 up, −1 down, 0 for hardly anywhere. */
export function trendOf(stock: Stock, { ledgers }: LastHour, holds = HOLDS): -1 | 0 | 1 {
  const { before, after } = ledgers[stock];
  const moved = after - before;
  return Math.abs(moved) <= holds * Math.max(Math.abs(before), Math.abs(after)) ? 0 : moved > 0 ? 1 : -1;
}

const GOES: Record<BandSide, Record<-1 | 0 | 1, string>> = {
  high: { [-1]: 'it is coming down', 0: 'it is staying put', 1: 'it is still climbing' },
  low: { [-1]: 'it is still dropping', 0: 'it is staying put', 1: 'it is coming back' },
};

/** Why a stock out on a side stands there: who pushes it out, who works against that, and which of them is winning. */
export function pushed(stock: Stock, side: BandSide, hour: LastHour, state: SimulationState): string {
  const { capacity } = state.tank;
  const [feeds, drains] = (['feeds', 'drains'] as const).map((each) => moversOf(stock, each, hour, state)) as [Mover[], Mover[]];
  const isHigh = side === 'high';
  const [[pusher], [puller]] = isHigh ? [feeds, drains] : [drains, feeds];
  if (pusher && isByHand(pusher)) return `${capital(sayMover(pusher, capacity))} just now.`;
  if (!pusher && !puller) return 'Nothing moved it in the last hour.';
  const goesOn = (says: string, follows: boolean): string => `${says}${follows ? `, ${trend === 0 ? 'and' : 'so'} ${goes}.` : `. All told, ${goes}.`}`;
  const trend = trendOf(stock, hour);
  const goes = GOES[side][trend];
  if (!pusher) return goesOn(`${capital(sayMover(puller!, capacity))} ${when(puller!, stock)}`, true);
  const push = `${capital(sayMover(pusher, capacity))} ${when(pusher, stock)}.`;
  const said = [pusher, puller].map((mover) => (mover ? sayAmountInWords(stock, mover.amount, capacity) : ''));
  const wins = said[0] === said[1] ? 0 : pusher.amount - (puller?.amount ?? 0);
  const pull = puller ? capital(sayMover(puller, capacity)) : `Nothing ${isHigh ? 'took any out' : 'put any back'}`;
  return `${push} ${goesOn(pull, trend === 0 || Math.sign(wins) === (isHigh ? trend : -trend))}`;
}

/** The most that came into a stock and went out of it, in one sentence; null where neither has a figure. */
export function bothWays(stock: Stock, hour: LastHour, state: SimulationState): string | null {
  const { capacity } = state.tank;
  const [feed, drain] = (['feeds', 'drains'] as const).map((side) => moversOf(stock, side, hour, state)[0]) as [Mover | undefined, Mover | undefined];
  const has = (mover: Mover | undefined): mover is Mover => mover !== undefined && sayAmountInWords(stock, mover.amount, capacity) !== 'almost none';
  if (!has(feed) && !has(drain)) return null;
  const [first, second] = has(feed) ? [feed, drain] : [drain!, feed];
  return `${capital(sayMover(first, capacity))} ${when(first, stock)}${has(second) ? `, and ${sayMover(second, capacity)}` : ''}.`;
}

