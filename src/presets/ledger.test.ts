import { beforeAll, describe, expect, it } from 'vitest';
import {
  type Cause,
  applyAction,
  createSimulation,
  STOCKS,
  STOCK_KEYS,
  runHour,
  stockHeld,
  type SimulationState,
} from '../simulation/index.js';
import { ledger, passHour, type Ledger, type LedgerRow, type PassedHour } from '../readings/index.js';
import { openKeeper, runForward } from '../keeper/index.js';
import { openPreset } from './index.js';

const HOURS = 48;

const total = (rows: readonly LedgerRow[]): number => rows.reduce((sum, { amount }) => sum + amount, 0);
const net = ({ feeds, drains }: Ledger): number => total(feeds) - total(drains);
/** How far a ledger is from closing, against the largest figure in it. */
const gap = (read: Ledger): number =>
  Math.abs(net(read) - (read.after - read.before)) / Math.max(1, read.before, read.after, total(read.feeds), total(read.drains));
const parts = (rows: readonly LedgerRow[], cause: Cause): (string | undefined)[] =>
  rows.filter((row) => row.cause === cause).map(({ part }) => part).sort();

const { state: start, keeper } = openPreset('community');
let hours: PassedHour[];

/** A kind's cells, wherever in the tank they live. */
const cellsOf = (resources: SimulationState['resources'], kind: 'Comammox' | 'Nitrosomonas'): number =>
  resources[`surface${kind}`] + resources[`bed${kind}`] + resources[`media${kind}`];

/** The hours a tank goes through under the community tank's keeper, to a tick. */
function kept(from: SimulationState, until: number): PassedHour[] {
  const tend = openKeeper(keeper);
  const passed: PassedHour[] = [];
  for (let state = from; state.tick < until; state = passed.at(-1)!.after) passed.push(passHour(state, tend));
  return passed;
}

beforeAll(() => {
  hours = kept(start, start.tick + HOURS);
});

describe('a ledger, over two days of the community tank', () => {
  it('closes on every stock every hour', () => {
    expect(hours).toHaveLength(HOURS);
    const still = STOCK_KEYS.filter((stock) => {
      const ledgers = hours.map((hour) => ledger(stock, hour));
      for (const read of ledgers) expect(gap(read), stock).toBeLessThan(1e-12);
      return ledgers.every(({ feeds, drains }) => feeds.length + drains.length === 0);
    });
    expect(still, 'sand holds no hardness, and nothing rots airless in a filter that runs').toEqual(['bedHardness', 'septic']);
  });

  it('names the glass, the bed and the filter apart on nitrite, coming and going', () => {
    for (const hour of hours) {
      const nitrite = ledger('nitrite', hour);
      expect(parts(nitrite.feeds, 'nitrogen-cycle-aob')).toEqual(['bed', 'media', 'surface']);
      expect(parts(nitrite.drains, 'nitrogen-cycle-nob')).toEqual(['bed', 'media', 'surface']);
    }
  });

  it('books the nitrite the comammox clear to them, and the nitrogen closes', () => {
    const { state, keeper: tended } = openPreset('high-tech');
    expect(cellsOf(state.resources, 'Comammox')).toBeGreaterThan(cellsOf(state.resources, 'Nitrosomonas'));
    const without = (kind: 'Comammox' | 'Nob'): SimulationState => ({
      ...state,
      resources: { ...state.resources, [`surface${kind}`]: 0, [`bed${kind}`]: 0, [`media${kind}`]: 0 },
    });
    const cleared = (from: SimulationState, by: 'comammox' | 'nob'): { nitrite: number; nitrate: number } => {
      const hour = passHour(from, openKeeper(tended));
      for (const stock of ['ammonia', 'nitrite', 'nitrate'] as const) expect(gap(ledger(stock, hour)), stock).toBeLessThan(1e-12);
      const of = (rows: readonly LedgerRow[]): number => total(rows.filter(({ cause }) => cause === `nitrogen-cycle-${by}`));
      return { nitrite: of(ledger('nitrite', hour).drains), nitrate: of(ledger('nitrate', hour).feeds) };
    };

    const [theirs, nobs] = [cleared(state, 'comammox'), cleared(state, 'nob')];
    expect(theirs.nitrite).toBeGreaterThan(0);
    expect(theirs.nitrate / theirs.nitrite).toBeCloseTo(nobs.nitrate / nobs.nitrite, 10);
    expect(cleared(without('Nob'), 'comammox').nitrite).toBeGreaterThan(0);
    expect(cleared(without('Nob'), 'nob').nitrite).toBe(0);
    expect(cleared(without('Comammox'), 'comammox').nitrite).toBe(0);
  });

  it('gives the media no row where no colony lives on them', () => {
    const resources = { ...start.resources, mediaNitrosomonas: 0, mediaComammox: 0, mediaNob: 0 };
    const nitrite = ledger('nitrite', passHour({ ...start, resources }));
    expect(parts(nitrite.feeds, 'nitrogen-cycle-aob')).toEqual(['bed', 'surface']);
    expect(parts(nitrite.drains, 'nitrogen-cycle-nob')).toEqual(['bed', 'surface']);
  });

  it('gives plants what they took from the water, and algae what every bloom did', () => {
    const { transfers } = runHour(start);
    const hour = passHour(start);
    for (const form of ['ammonia', 'nitrate', 'phosphate', 'potassium', 'iron'] as const) {
      const taken = (part: string): number | undefined =>
        ledger(form, hour).drains.find((row) => row.cause === 'uptake' && row.part === part)?.amount;
      for (const part of ['plants', 'algae']) {
        const [moved] = transfers.filter((effect) => effect.cause === 'uptake' && effect.part === part && effect.resource === form);
        expect(taken(part)! / -(moved!.delta as number)).toBeCloseTo(1, 12);
      }
    }
  });

  it('tells plants from algae in what is taken up, and one pool from another in what rots', () => {
    const [hour] = hours as [PassedHour];
    expect(parts(ledger('ammonia', hour).drains, 'uptake')).toEqual(['algae', 'plants']);
    expect(parts(ledger('ammonia', hour).feeds, 'gill-excretion')).toContain('fish');
    expect(parts(ledger('ammonia', hour).feeds, 'decomposition')).toEqual(expect.arrayContaining(['mulm', 'waste']));
  });

  it('puts what the keeper did on a row of its own, by the act', () => {
    const fed = hours.filter(({ before, opened }) => opened !== before);
    expect(fed.length).toBeGreaterThan(0);
    for (const hour of fed) {
      const { feeds } = ledger('food', hour);
      expect(feeds.find(({ cause, part }) => cause === 'keeper' && part === 'feed')?.amount).toBeCloseTo(
        hour.opened.resources.food.grams - hour.before.resources.food.grams,
        12
      );
    }
  });
});

describe('a ledger of what rots, is trapped and is eaten', () => {
  const POOLS = ['food', 'waste', 'carrion', 'mulm'] as const;
  const stocked = applyAction(start, { type: 'addColony', species: 'cherry_shrimp', count: 20 }).state;
  const fed = applyAction(stocked, { type: 'feed', amount: 1 }).state;
  const littered: SimulationState = { ...fed, resources: { ...fed.resources, carrion: fed.resources.waste } };
  const filterSet = (state: SimulationState, enabled: boolean): SimulationState => ({
    ...state,
    equipment: { ...state.equipment, filter: { ...state.equipment.filter, enabled } },
  });
  const amount = (rows: readonly LedgerRow[], cause: Cause, part?: string): number =>
    rows.find((row) => row.cause === cause && row.part === part)?.amount ?? 0;
  const hour = passHour(littered);

  it('closes on every stock as the filter runs, stands and is started again', () => {
    let state = littered;
    const septic: number[] = [];
    for (let h = 0; h < 36; h++) {
      const passed = passHour(filterSet(state, h < 12 || h >= 24));
      for (const stock of STOCK_KEYS) expect(gap(ledger(stock, passed)), stock).toBeLessThan(1e-12);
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
    const { afterBreath } = runHour(littered);
    const { feeds } = ledger('ammonia', hour);
    const perNitrogen = POOLS.map((pool) => {
      const { grams, nutrients } = stockHeld(afterBreath, pool);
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
    const { water } = runHour(littered).afterBreath.resources;
    expect(amount(owed.drains, 'airless-rot') / (amount(oxygen.drains, 'airless-rot') * water)).toBeCloseTo(1, 12);
  });

  it.each([
    ['food', 'feeding'],
    ['carrion', 'scavenging'],
  ] as const)('tells what the fish ate of the %s from what the colonies did', (pool, cause) => {
    const { livestock } = runHour(littered);
    const { drains } = ledger(pool, hour);
    const [colony] = livestock.colonies;
    const ate = livestock.fish.reduce((sum, fish) => sum + fish[pool].grams, 0);
    // The fish may take nothing of a pool in an hour their guts are already
    // full, so read the grams against each other rather than as a ratio.
    expect(amount(drains, cause, 'fish')).toBeCloseTo(ate, 12);
    expect(amount(drains, cause, 'colonies')).toBeCloseTo(colony!.eaten[pool].grams, 12);
    expect(ate + colony!.eaten[pool].grams).toBeGreaterThan(0);
  });
});

describe('a ledger of the bed', () => {
  const entries = STOCK_KEYS.flatMap((stock) => {
    const record = STOCKS[stock];
    return record.at === 'bedNutrients' ? [[stock, record.nutrient.of] as const] : [];
  });
  const amount = (rows: readonly LedgerRow[], cause: Cause): number => rows.find((row) => row.cause === cause)?.amount ?? 0;

  it('draws what the plants’ roots took, beside what leaked', () => {
    const { state } = openPreset('low-tech-planted');
    const tabbed = applyAction(state, { type: 'rootTab', count: 1 }).state;
    const hour = passHour(tabbed);
    const { opened, afterUptake } = runHour(tabbed);
    for (const [stock, nutrient] of entries) {
      const bed = ledger(stock, hour);
      const drawn = opened.equipment.substrate.nutrients[nutrient] - afterUptake.equipment.substrate.nutrients[nutrient];
      expect(drawn).toBeGreaterThan(0);
      expect(amount(bed.drains, 'root-uptake')).toBeCloseTo(drawn, 10);
      expect(amount(bed.drains, 'substrate-leak')).toBe(amount(ledger(nutrient, hour).feeds, 'substrate-leak'));
      expect(gap(bed)).toBeLessThan(1e-12);
    }
  });

  it.each(['low-tech-planted', 'aquascape-start', 'community'] as const)('closes on every stock of the bed over a month of %s, tabs pushed in on the way', (id) => {
    const { state, keeper } = openPreset(id);
    const inBed = STOCK_KEYS.filter((stock) => ['bed', 'bedNutrients'].includes(STOCKS[stock].at));
    runForward(state, {
      keeper: { ...keeper, schedule: [...keeper.schedule, { every: 10, action: { type: 'rootTab', count: 2 } }] },
      days: 30,
      observe: (hour) => {
        for (const stock of inBed) expect(gap(ledger(stock, hour)), stock).toBeLessThan(1e-12);
      },
    });
  });

  it('feeds the soil the hardness it takes out of the water’s KH and its GH', () => {
    const hour = passHour(bare);
    const bed = ledger('bedHardness', hour);
    expect(bed).toMatchObject({ unit: 'mg', before: 0, feeds: [{ cause: 'substrate-buffer' }], drains: [] });
    for (const stock of ['kh', 'gh'] as const) expect(amount(ledger(stock, hour).drains, 'substrate-buffer')).toBe(bed.feeds[0]!.amount);
  });

  const bare = createSimulation({ tankCapacity: 60, substrate: { type: 'aqua_soil' } }, 1);

  it('has no roots in an unplanted one, and closes on what it trades with the water', () => {
    const hour = passHour(bare);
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
    const hour = passHour(dosed);
    for (const [stock, nutrient] of [['bedPhosphate', 'phosphate'], ['bedIron', 'iron']] as const) {
      const bed = ledger(stock, hour);
      expect(bed.feeds.map(({ cause }) => cause)).toEqual(['substrate-binding']);
      expect(bed.feeds[0]!.amount).toBe(amount(ledger(nutrient, hour).drains, 'substrate-binding'));
      expect(gap(bed)).toBeLessThan(1e-12);
    }
  });

  it('leaves in the open what nothing names', () => {
    const hour = passHour(bare);
    const bed = ledger('bedPhosphate', { ...hour, transfers: hour.transfers.filter(({ cause }) => cause !== 'substrate-binding') });
    expect(bed.drains).toEqual([]);
    expect(bed.unaccounted).toBe(bed.after - bed.before);
  });
});

describe('the community tank’s hours run again', () => {
  it('come back to the tank a kept run left, off a state stored on the way', () => {
    let stored = start;
    const { state: end } = runForward(start, {
      keeper,
      days: 2,
      observe: ({ after }) => {
        if (after.tick === start.tick + 20) stored = after;
      },
    });
    expect(kept(stored, end.tick).at(-1)!.after).toEqual(end);
  });
});
