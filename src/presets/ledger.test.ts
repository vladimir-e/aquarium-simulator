import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, applyAction, type SimulationState } from '../simulation/index.js';
import { ledger, passHour, replay, type Ledger, type LedgerRow, type PassedHour, type Stock } from '../readings/index.js';
import { openKeeper, runForward } from '../keeper/index.js';
import { openPreset } from './index.js';

const config = DEFAULT_CONFIG;
const HOURS = 48;
const WATER_STOCKS = [
  'water', 'temperature', 'ammonia', 'nitrite', 'nitrate', 'phosphate', 'potassium', 'iron', 'oxygen', 'co2', 'kh', 'gh', 'food', 'waste',
] as const satisfies readonly Stock[];

const total = (rows: readonly LedgerRow[]): number => rows.reduce((sum, { amount }) => sum + amount, 0);
const net = ({ feeds, drains }: Ledger): number => total(feeds) - total(drains);
/** How far a ledger is from closing, against the largest figure in it. */
const gap = (read: Ledger): number =>
  Math.abs(net(read) - (read.after - read.before)) / Math.max(1, read.before, read.after, total(read.feeds), total(read.drains));
const parts = (rows: readonly LedgerRow[], cause: string): (string | undefined)[] =>
  rows.filter((row) => row.cause === cause).map(({ part }) => part).sort();

const { state: start, keeper } = openPreset('community');
let hours: PassedHour[];

beforeAll(() => {
  hours = [...replay([start], { from: start.tick, until: start.tick + HOURS, config, act: openKeeper(start, keeper, config) })];
});

describe('a ledger, over two days of the community tank', () => {
  it.each(WATER_STOCKS)('closes on %s every hour', (stock) => {
    expect(hours).toHaveLength(HOURS);
    for (const hour of hours) expect(gap(ledger(stock, hour))).toBeLessThan(1e-12);
    expect(hours.some((hour) => ledger(stock, hour).feeds.length + ledger(stock, hour).drains.length > 0)).toBe(true);
  });

  it('closes on the mulm and on every colony of nitrifiers', () => {
    for (const stock of ['mulm', 'surfaceComammox', 'bedNob', 'mediaNitrosomonas'] as const) {
      for (const hour of hours) expect(gap(ledger(stock, hour))).toBeLessThan(1e-12);
    }
  });

  it('names the glass, the bed and the filter apart on nitrite, coming and going', () => {
    for (const hour of hours) {
      const nitrite = ledger('nitrite', hour);
      expect(parts(nitrite.feeds, 'nitrogen-cycle-aob')).toEqual(['bed', 'media', 'surface']);
      expect(parts(nitrite.drains, 'nitrogen-cycle-nob')).toEqual(['bed', 'media', 'surface']);
    }
  });

  it('tells plants from algae in what is taken up, and one pool from another in what rots', () => {
    const [hour] = hours as [PassedHour];
    expect(parts(ledger('ammonia', hour).drains, 'uptake')).toEqual(['algae', 'plants']);
    expect(parts(ledger('ammonia', hour).feeds, 'gill-excretion')).toContain('fish');
    expect(parts(ledger('ammonia', hour).feeds, 'decomposition')).toEqual(expect.arrayContaining(['mulm', 'waste']));
  });

  it('puts what the keeper did on a row of its own', () => {
    const fed = hours.filter(({ before, opened }) => opened !== before);
    expect(fed.length).toBeGreaterThan(0);
    for (const hour of fed) {
      const { feeds } = ledger('food', hour);
      expect(feeds.find(({ cause }) => cause === 'keeper')?.amount).toBeCloseTo(
        hour.opened!.resources.food.grams - hour.before.resources.food.grams,
        12
      );
    }
  });
});

describe('a ledger of the bed', () => {
  it('reads what roots took of the bed as what its leak leaves unexplained', () => {
    const { state } = openPreset('low-tech-planted');
    const hour = passHour(applyAction(state, { type: 'rootTab', count: 1 }, config).state, config);
    const bed = ledger('bedPotassium', hour);
    const leaked = ledger('potassium', hour).feeds.find(({ cause }) => cause === 'substrate-leak')!;
    expect(bed.drains.find(({ cause }) => cause === 'substrate-leak')?.amount).toBeCloseTo(leaked.amount, 12);
    expect(bed.drains.map(({ cause }) => cause)).toContain('root-uptake');
    expect(bed.feeds).toEqual([]);
    expect(gap(bed)).toBeLessThan(1e-12);
  });
});

describe('a replay of the community tank', () => {
  it('comes back through the tank a kept run left, off a state stored on the way', () => {
    const stored: SimulationState[] = [start];
    const { state: end } = runForward(start, {
      keeper,
      config,
      days: 2,
      observe: (state) => {
        if (state.tick === start.tick + 20) stored.push(state);
      },
    });
    const from = start.tick + 30;
    const again = [...replay(stored, { from, until: end.tick, config, act: openKeeper(stored[1]!, keeper, config) })];
    expect(again.map(({ before }) => before.tick)).toEqual(Array.from({ length: 18 }, (_, i) => from + i));
    expect(again[17]!.after).toEqual(end);
  });
});
