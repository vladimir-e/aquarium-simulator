import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, applyAction, createSimulation, runHour, type SimulationState } from '../simulation/index.js';
import { ledger, passHour, replay, type Ledger, type LedgerRow, type LedgerStock, type PassedHour } from '../readings/index.js';
import { openKeeper, runForward } from '../keeper/index.js';
import { openPreset } from './index.js';

const config = DEFAULT_CONFIG;
const HOURS = 48;
const WATER_STOCKS = [
  'water', 'temperature', 'ammonia', 'nitrite', 'nitrate', 'phosphate', 'potassium', 'iron', 'oxygen', 'co2', 'kh', 'gh', 'food', 'waste',
] as const satisfies readonly LedgerStock[];
const COLONIES = (['surface', 'bed', 'media'] as const).flatMap((habitat) =>
  (['Nitrosomonas', 'Comammox', 'Nob'] as const).map((kind) => `${habitat}${kind}` as const)
);
const BED_STOCKS = { bedNitrate: 'nitrate', bedPhosphate: 'phosphate', bedPotassium: 'potassium', bedIron: 'iron' } as const;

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
  hours = [...replay([start], { from: start.tick, until: start.tick + HOURS, config, beforeHour: openKeeper(start, keeper, config) })];
});

describe('a ledger, over two days of the community tank', () => {
  it.each(WATER_STOCKS)('closes on %s every hour', (stock) => {
    expect(hours).toHaveLength(HOURS);
    for (const hour of hours) expect(gap(ledger(stock, hour))).toBeLessThan(1e-12);
    expect(hours.some((hour) => ledger(stock, hour).feeds.length + ledger(stock, hour).drains.length > 0)).toBe(true);
  });

  it('closes on the mulm and on every colony of nitrifiers', () => {
    for (const stock of ['mulm', ...COLONIES] as const) {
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

  it('gives the media no row where no colony lives on them', () => {
    const resources = { ...start.resources, mediaNitrosomonas: 0, mediaComammox: 0, mediaNob: 0 };
    const nitrite = ledger('nitrite', passHour({ ...start, resources }, config));
    expect(parts(nitrite.feeds, 'nitrogen-cycle-aob')).toEqual(['bed', 'surface']);
    expect(parts(nitrite.drains, 'nitrogen-cycle-nob')).toEqual(['bed', 'surface']);
  });

  it('gives plants what they took from the water, and algae what every bloom did', () => {
    const { flora } = runHour(start, config);
    const hour = passHour(start, config);
    const blooms = Object.values(flora.algae);
    for (const form of ['ammonia', 'nitrate', 'phosphate', 'potassium', 'iron'] as const) {
      const taken = (part: string): number | undefined =>
        ledger(form, hour).drains.find((row) => row.cause === 'uptake' && row.part === part)?.amount;
      expect(taken('plants')! / flora.waterUptake[form]).toBeCloseTo(1, 12);
      expect(taken('algae')! / blooms.reduce((sum, { waterUptake }) => sum + waterUptake[form], 0)).toBeCloseTo(1, 12);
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
  const entries = Object.entries(BED_STOCKS) as [keyof typeof BED_STOCKS, (typeof BED_STOCKS)[keyof typeof BED_STOCKS]][];
  const amount = (rows: readonly LedgerRow[], cause: string): number => rows.find((row) => row.cause === cause)?.amount ?? 0;

  it('draws what the plants’ roots took, beside what leaked', () => {
    const { state } = openPreset('low-tech-planted');
    const tabbed = applyAction(state, { type: 'rootTab', count: 1 }, config).state;
    const hour = passHour(tabbed, config);
    const { settled, planted } = runHour(tabbed, config);
    for (const [stock, nutrient] of entries) {
      const bed = ledger(stock, hour);
      const drawn = settled.equipment.substrate.nutrients[nutrient] - planted.equipment.substrate.nutrients[nutrient];
      expect(drawn).toBeGreaterThan(0);
      expect(amount(bed.drains, 'root-uptake')).toBe(drawn);
      expect(amount(bed.drains, 'substrate-leak')).toBe(amount(ledger(nutrient, hour).feeds, 'substrate-leak'));
      expect(gap(bed)).toBeLessThan(1e-12);
    }
  });

  const bare = createSimulation({ tankCapacity: 60, substrate: { type: 'aqua_soil' } }, 1);

  it('has no roots in an unplanted one, and closes on the leak', () => {
    const hour = passHour(bare, config);
    for (const [stock] of entries) {
      const bed = ledger(stock, hour);
      expect(bed.feeds).toEqual([]);
      expect(bed.drains.map(({ cause }) => cause)).toEqual(['substrate-leak']);
      expect(Math.abs(bed.unaccounted)).toBeLessThan(1e-12);
    }
  });

  it('takes in whatever the bed binds from the water, and leaves in the open what nothing names', () => {
    const hour = passHour(bare, config);
    const bound = { tier: 'immediate', resource: 'phosphate', delta: -2, source: 'substrate-binding' } as const;
    const bed = ledger('bedPhosphate', { ...hour, transfers: [...hour.transfers, bound] });
    expect(bed.feeds).toEqual([{ cause: 'substrate-binding', amount: 2 }]);
    expect(bed.unaccounted).toBeCloseTo(-2, 12);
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
    const again = [...replay(stored, { from, until: end.tick, config, beforeHour: openKeeper(stored[1]!, keeper, config) })];
    expect(again.map(({ before }) => before.tick)).toEqual(Array.from({ length: 18 }, (_, i) => from + i));
    expect(again[17]!.after).toEqual(end);
  });
});
