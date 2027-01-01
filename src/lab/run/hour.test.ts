import { expect, it } from 'vitest';
import { flowsOf } from '../lenses/flows.js';
import { LENSES, LENS_IDS, lensOf } from '../lenses/lenses.js';
import { BUSY } from '../testing.js';
import { HAND, TOLD_STOCKS, type LastHour } from './hour.js';
import { handled } from '../tank/tank.js';
import type { Reach } from '../terms.js';

const change: Reach = { hand: 'waterChange', settings: { share: 0.5, vacuum: 0 } };
const feed: Reach = { hand: 'feed', settings: { type: 'feed', amount: 0.3 } };
/** The tank whose last hour ends on it as it stands. */
const TANK = ((): typeof BUSY => {
  const { hour } = BUSY;
  const held = handled({ ...BUSY, hour }, change).hour!;
  const ledgers = Object.fromEntries(TOLD_STOCKS.map((stock) => [stock, { ...hour!.ledgers[stock], after: held.ledgers[stock].after }])) as LastHour['ledgers'];
  return { ...handled(BUSY, change), hour: { ...hour!, ledgers }, done: [] };
})();

const total = (rows: { amount: number }[]): number => rows.reduce((sum, { amount }) => sum + amount, 0);
const handIn = (hour: LastHour, stock: (typeof TOLD_STOCKS)[number]): number => {
  const of = (side: 'feeds' | 'drains'): number => total(hour.ledgers[stock][side].filter(({ cause }) => cause === HAND));
  return of('feeds') - of('drains');
};

it('the hour behind a tank ends on it as a hand left it, and names the hand', () => {
  const once = handled(TANK, change);
  const twice = handled(once, feed);
  expect(twice.hour!.tick).toBe(TANK.state.tick);
  for (const stock of ['nitrate', 'ammonia', 'food', 'temperature', 'water'] as const) {
    const [was, is] = [TANK.hour!.ledgers[stock], twice.hour!.ledgers[stock]];
    expect(is.before).toBe(was.before);
    expect(is.after - was.after).toBeCloseTo(handIn(twice.hour!, stock), 6);
    expect(total(is.feeds) - total(is.drains) - (total(was.feeds) - total(was.drains))).toBeCloseTo(is.after - was.after, 6);
  }
  expect(twice.hour!.ledgers.nitrate.after).toBe(twice.state.resources.nitrate);
  expect(handIn(twice.hour!, 'nitrate')).toBeCloseTo(-TANK.state.resources.nitrate / 2, 0);
  expect(handIn(twice.hour!, 'food')).toBeCloseTo(0.3, 9);
});

it('two hands on one stock are one row', () => {
  const both = handled(handled(TANK, change), change).hour!;
  expect(both.ledgers.nitrate.drains.filter(({ cause }) => cause === HAND)).toHaveLength(1);
});

it('what a hand moved has a ribbon of its own', () => {
  const { hour } = handled(TANK, change);
  expect(flowsOf(LENSES.cycle, hour!).flows.map(({ spec }) => spec.id)).toContain('nitrate-taken');
  for (const id of LENS_IDS) for (const { stock } of lensOf(id).vessels) if (stock) expect(lensOf(id).flows.some((flow) => flow.stock === stock && flow.of.includes(HAND))).toBe(true);
});
