import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../../index.js';
import { READING_IDS } from '../../readings/index.js';
import { openKeeper } from '../../keeper/index.js';
import { PRESETS } from '../../presets/index.js';
import { ledger, passHour } from '../../readings/index.js';
import { GAUGES } from '../bands/gauges.js';
import { STOCKS, type LastHour } from '../run/hour.js';
import { freshTank } from '../grow/fresh.js';
import type { LabTank } from '../terms.js';
import { BUSY, hourFrom } from '../testing.js';
import { AMOUNTS } from './amounts.js';
import { CAUSES, causeOf } from './causes.js';
import { flowsOf, widthsOf } from './flows.js';
import { JUDGED } from './judging.js';
import { LENSES, LENS_IDS, lensFor, lensOf } from './lenses.js';

const TANKS: LabTank[] = [BUSY, ...PRESETS.map(({ id }) => freshTank(id))];

/** An hour of every tank by day and one its keeper comes in, with the ledgers read straight off the engine beside it. */
const HOURS: { tank: LabTank; hour: LastHour; ledgerOf: (stock: (typeof STOCKS)[number]) => ReturnType<typeof ledger> }[] = TANKS.flatMap((tank) =>
  [tank.state, { ...tank.state, tick: tank.state.tick - (tank.state.tick % 24) + (tank.keeper.hour ?? 19) }].map((state) => {
    const passed = passHour(state, DEFAULT_CONFIG, openKeeper(state, tank.keeper, DEFAULT_CONFIG));
    return { tank, hour: hourFrom(state, tank.keeper), ledgerOf: (stock) => ledger(stock, passed) };
  })
);

const sum = (amounts: number[]): number => amounts.reduce((total, amount) => total + amount, 0);

it('every reading the engine records belongs to one lens', () => {
  const claimed = LENS_IDS.flatMap((id) => [...lensOf(id).readings]);
  const homeless = READING_IDS.filter((id) => !claimed.includes(id));
  const lines = homeless.map((id) => `The reading '${id}' belongs to no lens: add '${id}' to the \`readings\` of the lens it is read in, in src/lab/lenses/lenses.ts.`);
  expect(homeless, lines.join('\n')).toEqual([]);
  const twice = claimed.filter((id, i) => claimed.indexOf(id) !== i);
  expect(twice, `In more than one lens of src/lab/lenses/lenses.ts: leave each in one of them.`).toEqual([]);
});

it('every figure that can be wrong is wrong in one lens', () => {
  expect(JUDGED.map((gauge) => [gauge, LENS_IDS.includes(lensFor(gauge))])).toEqual(JUDGED.map((gauge) => [gauge, true]));
});

it('nitrogen is told by its own weight: what leaves one of its forms is what the next takes in', () => {
  const amount = (hour: LastHour, stock: 'ammonia' | 'nitrite' | 'nitrate', side: 'feeds' | 'drains', guild: string): number =>
    sum(hour.ledgers[stock][side].filter(({ cause }) => cause === `nitrogen-cycle-${guild}`).map((row) => row.amount)) * AMOUNTS[stock].per(1);
  const burning = HOURS.filter(({ hour }) => amount(hour, 'nitrite', 'drains', 'nob') > 0);
  expect(burning.length).toBeGreaterThan(0);
  for (const { hour } of burning) {
    expect(amount(hour, 'nitrate', 'feeds', 'nob') / amount(hour, 'nitrite', 'drains', 'nob')).toBeCloseTo(1, 6);
    const made = amount(hour, 'nitrite', 'feeds', 'aob') + amount(hour, 'nitrate', 'feeds', 'aob');
    expect(made / amount(hour, 'ammonia', 'drains', 'aob')).toBeCloseTo(1, 6);
  }
});

it('every cause has its words', () => {
  const unknown = HOURS.flatMap(({ hour }) => STOCKS.flatMap((stock) => [...hour.ledgers[stock].feeds, ...hour.ledgers[stock].drains])).filter((row) => !(causeOf(row) in CAUSES));
  expect([...new Set(unknown.map(causeOf))]).toEqual([]);
});

describe.each(LENS_IDS)('the %s lens', (id) => {
  const lens = lensOf(id);

  it('carries on every flow the ledger’s own figure for the hour, and leaves out nothing', () => {
    for (const { hour, ledgerOf } of HOURS) {
      const { flows, rest } = flowsOf(lens, hour);
      for (const { spec, amount } of flows) {
        const rows = ledgerOf(spec.stock)[spec.side].filter((row) => spec.of.includes(row.cause) || spec.of.includes(causeOf(row)));
        expect(amount).toBe(sum(rows.map((row) => row.amount)));
        expect(amount).toBeGreaterThan(0);
      }
      for (const { id: vessel, stock } of lens.vessels) {
        if (!stock) continue;
        const { feeds, drains, before, after, unaccounted } = ledgerOf(stock);
        const drawn = (side: 'feeds' | 'drains'): number =>
          sum([
            ...flows.filter(({ spec }) => spec.stock === stock && spec.side === side).map(({ amount }) => amount),
            ...flows.flatMap(({ spec }) => (spec.also?.stock === stock && spec.also.side === side ? (side === 'feeds' ? feeds : drains).filter(({ cause }) => spec.of.includes(cause)).map(({ amount }) => amount) : [])),
            ...rest.filter((left) => left.vessel === vessel && left.side === side).map(({ amount }) => amount),
          ]);
        expect(drawn('feeds') - drawn('drains') + unaccounted).toBeCloseTo(after - before, 9);
      }
    }
  });

  it('gathers no cause twice', () => {
    for (const { stock, side } of lens.flows) {
      const causes = lens.flows.filter((spec) => (spec.stock === stock && spec.side === side) || (spec.also?.stock === stock && spec.also.side === side)).flatMap(({ of }) => [...of]);
      expect(new Set(causes).size).toBe(causes.length);
    }
  });

  it('follows gauges, and flows between vessels it has', () => {
    const vessels = lens.vessels.map((vessel) => vessel.id);
    for (const vessel of vessels) expect(GAUGES).toHaveProperty(vessel);
    for (const { from, to } of lens.flows) for (const end of [from, to]) if ('vessel' in end) expect(vessels).toContain(end.vessel);
    expect(lens.trace.length).toBeGreaterThan(0);
  });
});

it('a ribbon twice as wide moves four times as much', () => {
  const [{ hour }] = HOURS as [(typeof HOURS)[0]];
  const [flow] = flowsOf(LENSES.cycle, hour).flows as [ReturnType<typeof flowsOf>['flows'][0]];
  const [narrow, wide] = widthsOf([flow, { ...flow, amount: flow.amount * 4 }], 1) as [number, number];
  expect(wide / narrow).toBeCloseTo(2, 9);
});
