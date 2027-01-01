import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, applyAction, atRecipe, createSimulation, organicPool, runHour, scaleOrganics, type SimulationState } from '../simulation/index.js';
import { ledger, passHour, replay, type Ledger, type LedgerRow, type LedgerStock, type PassedHour } from '../readings/index.js';
import { openKeeper, runForward } from '../keeper/index.js';
import { openPreset } from './index.js';

const config = DEFAULT_CONFIG;
const HOURS = 48;
const WATER_STOCKS = [
  'water', 'temperature', 'ammonia', 'nitrite', 'nitrate', 'phosphate', 'potassium', 'iron', 'oxygen', 'oxygenOwed', 'co2', 'kh', 'gh',
  'food', 'waste', 'debris',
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
        hour.opened.resources.food.grams - hour.before.resources.food.grams,
        12
      );
    }
  });
});

describe('a ledger of what rots, is trapped and is eaten', () => {
  const POOLS = ['food', 'waste', 'carrion', 'mulm'] as const;
  const stocked = applyAction(start, { type: 'addColony', species: 'cherry_shrimp', count: 20 }, config).state;
  const littered: SimulationState = {
    ...stocked,
    resources: { ...stocked.resources, food: atRecipe(1, config), carrion: scaleOrganics(stocked.resources.waste, 0.5) },
  };
  const filterSet = (state: SimulationState, enabled: boolean): SimulationState => ({
    ...state,
    equipment: { ...state.equipment, filter: { ...state.equipment.filter, enabled } },
  });
  const amount = (rows: readonly LedgerRow[], cause: string, part?: string): number =>
    rows.find((row) => row.cause === cause && row.part === part)?.amount ?? 0;
  const hour = passHour(littered, config);

  it('closes on every pool as the filter runs, stands and is started again', () => {
    let state = littered;
    const septic: number[] = [];
    for (let h = 0; h < 36; h++) {
      const passed = passHour(filterSet(state, h < 12 || h >= 24), config);
      for (const stock of ['food', 'waste', 'carrion', 'mulm', 'debris', 'septic', 'oxygenOwed'] as const) {
        expect(gap(ledger(stock, passed))).toBeLessThan(1e-12);
      }
      septic.push(net(ledger('septic', passed)));
      state = passed.after;
    }
    expect(septic[12]).toBeGreaterThan(0);
    expect(septic[24]).toBeLessThan(0);
  });

  it('gives the filter’s debris what it took from the food and the waste, in the same proportion to what settled of each', () => {
    const { feeds } = ledger('debris', hour);
    expect(parts(feeds, 'filter')).toEqual(['food', 'waste']);
    const againstSettled = (['food', 'waste'] as const).map((pool) => {
      const { drains } = ledger(pool, hour);
      expect(amount(feeds, 'filter', pool)).toBe(amount(drains, 'filter', pool));
      expect(amount(ledger('mulm', hour).feeds, 'settling', pool)).toBe(amount(drains, 'settling', pool));
      return amount(drains, 'filter', pool) / amount(drains, 'settling', pool);
    });
    expect(againstSettled[0]! / againstSettled[1]!).toBeCloseTo(1, 12);
  });

  it('mints from each pool the ammonia its own nitrogen comes to', () => {
    const { living } = runHour(littered, config);
    const { feeds } = ledger('ammonia', hour);
    const perNitrogen = POOLS.map((pool) => {
      const { grams, nutrients } = organicPool(living, pool);
      return amount(feeds, 'decomposition', pool) / ((amount(ledger(pool, hour).drains, 'decomposition', pool) * nutrients.nitrate) / grams);
    });
    for (const ratio of perNitrogen) expect(ratio / perNitrogen[0]!).toBeCloseTo(1, 10);
  });

  it('owes for each pool in step with what it breathed, more in the filter, and pays out of the oxygen', () => {
    const owed = ledger('oxygenOwed', hour);
    const oxygen = ledger('oxygen', hour);
    const airless = (pool: string): number => amount(owed.feeds, 'airless-rot', pool) / amount(oxygen.drains, 'decomposition', pool);
    for (const pool of POOLS) expect(airless(pool) / airless('food')).toBeCloseTo(1, 10);
    expect(airless('debris')).toBeGreaterThan(airless('food'));
    const { water } = runHour(littered, config).living.resources;
    expect(amount(owed.drains, 'airless-rot') / (amount(oxygen.drains, 'airless-rot') * water)).toBeCloseTo(1, 12);
  });

  it.each([
    ['food', 'feeding'],
    ['carrion', 'scavenging'],
  ] as const)('tells what the fish ate of the %s from what the colonies did', (pool, cause) => {
    const { livestock } = runHour(littered, config);
    const { drains } = ledger(pool, hour);
    const [colony] = livestock.colonies;
    const ate = livestock.eaten.reduce((sum, eaten) => sum + eaten[pool].grams, 0);
    // The fish may take nothing of a pool in an hour their guts are already
    // full, so read the grams against each other rather than as a ratio.
    expect(amount(drains, cause, 'fish')).toBeCloseTo(ate, 12);
    expect(amount(drains, cause, 'colonies')).toBeCloseTo(colony!.eaten[pool].grams, 12);
    expect(ate + colony!.eaten[pool].grams).toBeGreaterThan(0);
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

  it('has no roots in an unplanted one, and closes on what it trades with the water', () => {
    const hour = passHour(bare, config);
    for (const [stock, nutrient] of entries) {
      const bed = ledger(stock, hour);
      const trade = nutrient === 'phosphate' || nutrient === 'iron' ? 'substrate-binding' : 'substrate-leak';
      expect(bed.feeds).toEqual([]);
      expect(bed.drains.map(({ cause }) => cause)).toEqual([trade]);
      expect(Math.abs(bed.unaccounted)).toBeLessThan(1e-12);
    }
  });

  it('takes in the phosphate and the iron it binds from the water', () => {
    const dosed = { ...bare, resources: { ...bare.resources, phosphate: 500, iron: 50 } };
    const hour = passHour(dosed, config);
    for (const [stock, nutrient] of [['bedPhosphate', 'phosphate'], ['bedIron', 'iron']] as const) {
      const bed = ledger(stock, hour);
      expect(bed.feeds.map(({ cause }) => cause)).toEqual(['substrate-binding']);
      expect(bed.feeds[0]!.amount).toBe(amount(ledger(nutrient, hour).drains, 'substrate-binding'));
      expect(gap(bed)).toBeLessThan(1e-12);
    }
  });

  it('leaves in the open what nothing names', () => {
    const hour = passHour(bare, config);
    const bed = ledger('bedPhosphate', { ...hour, transfers: hour.transfers.filter(({ source }) => source !== 'substrate-binding') });
    expect(bed.drains).toEqual([]);
    expect(bed.unaccounted).toBe(bed.after - bed.before);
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
