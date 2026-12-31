import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, fishLifeStage, fishSize, frySize, growthFormOf, isColonySpecies, runHour, tick, type ColonyFood, type ColonySpecies, type FishSpecies, type SimulationState } from '../../index.js';
import { freshTank } from '../grow/fresh.js';
import { DAY } from '../figures.js';
import { carryOn, lifeOf } from '../hands/keeping.js';
import { readingBehind } from '../lenses/harms.js';
import { speciesHeld } from '../lenses/species.js';
import { carried } from '../tank/tank.js';
import type { LabTank } from '../terms.js';
import { BUSY, fishOf, labTankOf, tankOf } from '../testing.js';
import { EATS, aboutSpecies } from './about.js';
import { SETS } from './sets.js';

const on = (tank: LabTank, hours: number): LabTank => carried(tank, carryOn(lifeOf(tank), tank.state.tick + hours));
const unkept = (tank: LabTank): LabTank => ({ ...tank, keeper: { schedule: [] } });
const without = (state: SimulationState): LabTank => labTankOf(state);

describe('what the fish here eat', () => {
  const HOME = { tankCapacity: 100, filter: { enabled: true }, initialTemperature: 25, roomTemperature: 25 };
  const fry = Array.from({ length: 12 }, () => ({ type: 'addFish' as const, species: 'guppy' as const, size: frySize('guppy') + 1 }));
  const shrimp = { type: 'addColony' as const, species: 'cherry_shrimp' as const, count: 30 };
  const [hunted, safe] = [fishOf(3, 'angelfish'), []].map((hunters) => on(labTankOf(tankOf(HOME, ...hunters, ...fry, shrimp)), 6)) as [LabTank, LabTank];

  it('is a loss of whole animals by the engine’s own pace, told of who is eaten and in no harm', () => {
    const { livestock } = runHour(hunted.state, DEFAULT_CONFIG);
    expect(Math.max(...livestock.hunted, ...livestock.colonies.map(({ losses }) => losses.caught))).toBeGreaterThan(0);
    expect(aboutSpecies('guppy', hunted)).toMatch(/Larger fish here eat about .* whole/);
    expect(aboutSpecies('cherry_shrimp', hunted)).toMatch(/The fish here eat about .* whole/);
    for (const reading of ['fry', 'fish'] as const) expect(SETS[reading]!(hunted).join()).toContain('larger fish eat about');
    expect(SETS.cherry_shrimp_mass!(hunted).join()).toContain('fish eat about');
    expect(aboutSpecies('angelfish', hunted)).not.toContain('here eat about');
  });

  it('is nothing where nobody has the mouth for it', () => {
    for (const species of ['guppy', 'cherry_shrimp'] as const) expect(aboutSpecies(species, safe)).not.toContain('here eat about');
  });
});

it('the floor its plants stand on more than once is told as more than whole', () => {
  const one = tankOf({ substrate: { type: 'gravel' } }, { type: 'addPlant', species: 'amazon_sword', initialSize: 60 });
  const stacked = labTankOf({ ...one, plants: Array.from({ length: 40 }, (_, i) => ({ ...one.plants[0]!, id: `${i}` })) });
  for (const reading of ['shade', 'fry'] as const) {
    expect(SETS[reading]!(stacked).join()).toContain('the whole floor and more');
    expect(SETS[reading]!(labTankOf(one)).join()).toMatch(/\d+% of the floor/);
  }
});

describe('what is said of a fish', () => {
  const fed = freshTank('community');
  const TANKS = [on(fed, 1), on(freshTank('overcrowded'), DAY), on(unkept(freshTank('overcrowded')), 20 * DAY), on(unkept(freshTank('overcrowded')), 30 * DAY), on(unkept(fed), 45 * DAY)];

  it('has it growing only where the engine grew it over the day, and wasting only where it burned itself', () => {
    const told = new Set<string>();
    for (const before of TANKS) {
      const after = on(before, DAY);
      for (const species of new Set(after.state.fish.map((one) => one.species))) {
        const says = aboutSpecies(species, after);
        const moved = after.state.fish
          .filter((one) => one.species === species)
          .flatMap((one) => {
            const was = before.state.fish.find(({ id }) => id === one.id);
            return was ? [one.budget.structure / was.budget.structure - 1] : [];
          });
        if (says.includes('growing') && !says.includes('no longer growing')) expect([says, moved.some((share) => share > 0)]).toEqual([says, true]);
        if (says.includes('no longer growing')) expect([says, Math.max(...moved) < 1e-4]).toEqual([says, true]);
        if (says.includes('wasting')) expect([says, moved.some((share) => share < 0)]).toEqual([says, true]);
        if (moved.every((share) => share < -1e-4)) expect(says).toContain('and wasting');
        for (const word of ['still growing', 'wasting']) if (says.includes(word)) told.add(word);
      }
    }
    expect([...told].sort()).toEqual(['still growing', 'wasting']);
  });

  it('says nothing of its growth before an hour has passed over it', () => {
    expect(aboutSpecies('neon_tetra', labTankOf(tankOf({}, ...fishOf(3, 'neon_tetra'))))).not.toMatch(/growing|wast/);
  });

  const HUNTED = without(tankOf({ tankCapacity: 100 }, ...fishOf(1, 'angelfish'), ...fishOf(4, 'guppy')));
  const big = (state: SimulationState, species: FishSpecies): SimulationState => ({ ...state, fish: state.fish.map((one) => (one.species === species ? { ...one, budget: { ...one.budget, structure: one.budget.structure * (99 / fishSize(one)) ** 3 } } : one)) });

  it('has fry in its reach only where some swim here and the engine has them hunted', () => {
    expect(aboutSpecies('angelfish', HUNTED)).not.toContain('fry');
    const withFry = without(tankOf({ tankCapacity: 100 }, ...fishOf(1, 'angelfish'), { type: 'addFish', species: 'guppy', size: frySize('guppy') + 1 }));
    expect(aboutSpecies('angelfish', withFry)).toContain('here that is the fry');
    const hunted = runHour(withFry.state, DEFAULT_CONFIG).livestock.hunted;
    expect(hunted[withFry.state.fish.findIndex((one) => fishLifeStage(one) === 'fry')]).toBeGreaterThan(0);
  });

  it('tells what fits its mouth from what the engine lets it catch', () => {
    const tank = big(big(tankOf({ tankCapacity: 100 }, ...fishOf(1, 'angelfish'), ...fishOf(2, 'neon_tetra')), 'angelfish'), 'neon_tetra');
    const hourly = (state: SimulationState): number => Math.max(...runHour(state, DEFAULT_CONFIG).livestock.hunted);
    expect(aboutSpecies('angelfish', without(tank))).toContain('the neon tetras would fit but are too quick for it');
    const small = { ...tank, fish: tank.fish.map((one) => (one.species === 'neon_tetra' ? { ...one, budget: { ...one.budget, structure: one.budget.structure * 0.1 } } : one)) };
    expect(aboutSpecies('angelfish', without(small))).toMatch(/here that is the (neon tetras|fry)/);
    expect(hourly(small)).toBeGreaterThan(100 * hourly(tank));
  });

  it('tells the grown and the fry apart', () => {
    const { state } = BUSY;
    const guppies = state.fish.filter((one) => one.species === 'guppy');
    const mean = (stage: 'fry' | 'older'): number => {
      const sizes = guppies.filter((one) => (fishLifeStage(one) === 'fry') === (stage === 'fry')).map(fishSize);
      return Math.round(sizes.reduce((sum, size) => sum + size, 0) / sizes.length);
    };
    const says = aboutSpecies('guppy', BUSY);
    expect(says).toMatch(new RegExp(`The older ones are at ${mean('older')}% of full length on average.*; the one fry is at ${mean('fry')}% of full length`));
  });
});

describe('what is said of a colony', () => {
  it('has it eating what the engine fed it over the day, the most of it first', () => {
    for (const [start, species] of [[freshTank('nano-shrimp'), 'cherry_shrimp'], [labTankOf(tankOf({ substrate: { type: 'gravel' }, light: { enabled: true } }, { type: 'feed', amount: 0.5 }, { type: 'addColony', species: 'pest_snail', count: 30 })), 'pest_snail']] as [LabTank, ColonySpecies][]) {
      const tank = unkept(start);
      let { state } = tank;
      const ate = new Map<ColonyFood, number>();
      for (let hour = 0; hour < DAY; hour++) {
        const { colonies } = runHour(state, DEFAULT_CONFIG).livestock;
        for (const [food, { grams }] of Object.entries(colonies[0]!.eaten) as [ColonyFood, { grams: number }][]) ate.set(food, (ate.get(food) ?? 0) + grams);
        state = tick(state, DEFAULT_CONFIG);
      }
      const [most] = [...ate].sort((a, b) => b[1] - a[1])[0]!;
      const least = [...ate].filter(([, grams]) => grams < 0.01 * [...ate.values()].reduce((a, b) => a + b, 0));
      const says = aboutSpecies(species, on(tank, DAY));
      expect(says).toMatch(new RegExp(`In the last day they ate (mostly )?${EATS[most]}`));
      for (const [food] of least) expect(says).not.toContain(EATS[food]);
    }
  });

  it('claims no meal for one no hour has passed over', () => {
    expect(aboutSpecies('nerite', labTankOf(tankOf({}, { type: 'addColony', species: 'nerite', count: 4 })))).not.toMatch(/\bate\b/);
  });
});

describe('what is said of a plant', () => {
  const planted = (type: 'none' | 'aqua_soil'): LabTank => labTankOf(tankOf({ substrate: { type }, light: { enabled: true } }, { type: 'addPlant', species: 'java_fern', initialSize: 40 }, ...(type === 'none' ? [] : [{ type: 'addPlant' as const, species: 'amazon_sword' as const, initialSize: 40 }])));

  it('has the share it feeds through its roots, and a bed that holds nothing for them', () => {
    const soil = planted('aqua_soil');
    expect(aboutSpecies('amazon_sword', soil)).toContain(`It feeds ${100 * growthFormOf('amazon_sword').rootShare}% through its roots, from what lies in the bed, and the rest from the water`);
    expect(aboutSpecies('java_fern', soil)).toContain('from the water alone');
    const { state } = soil;
    const { substrate } = state.equipment;
    const bare = { ...state, equipment: { ...state.equipment, substrate: { ...substrate, nutrients: { nitrate: 0, phosphate: 0, potassium: 0, iron: 0 } } } };
    expect(aboutSpecies('amazon_sword', labTankOf(bare))).toContain('this bed has nothing for them');
  });
});

describe('the reading behind what harms a plant', () => {
  const lit = tankOf({ tankCapacity: 100, light: { enabled: true }, tapKh: 0.5, initialTemperature: 25, roomTemperature: 25, heater: { enabled: false } }, { type: 'addPlant', species: 'amazon_sword', initialSize: 60 });
  type Fix = (state: SimulationState) => SimulationState;
  const wet = (own: Partial<SimulationState['resources']>): Fix => (state) => ({ ...state, resources: { ...state.resources, ...own } });
  const warm = (to: number): Fix => (state) => ({ ...wet({ temperature: to })(state), environment: { ...state.environment, roomTemperature: to } });
  const lamp = (enabled: boolean): Fix => (state) => ({ ...state, equipment: { ...state.equipment, light: { ...state.equipment.light, enabled } } });
  /** What the plant's reserve gains over a day in which these hold. */
  const gains = (state: SimulationState, holds: readonly Fix[]): number => {
    const hold = (now: SimulationState): SimulationState => holds.reduce((held, fix) => fix(held), now);
    let now = hold(state);
    for (let hour = 0; hour < DAY; hour++) now = hold(tick(now, DEFAULT_CONFIG));
    const mass = ({ plants }: SimulationState): number => plants[0]!.budget.reserve + plants[0]!.budget.structure;
    return mass(now) - mass(state);
  };
  const FIXES = { light: lamp(true), co2: wet({ co2: 25 }), temp: warm(25) };

  it.each([
    ['light', lamp(false)],
    ['co2', wet({ co2: 0.02 })],
    ['temp', warm(37)],
  ] as const)('is %s for one that is hungry for want of it, and putting that right feeds it best', (want, lack) => {
    let state = lack(lit);
    for (let hour = 0; hour < DAY; hour++) state = lack(tick(state, DEFAULT_CONFIG));
    expect(readingBehind('starvation', 'amazon_sword', labTankOf(state))).toBe(want);
    const gained = Object.entries(FIXES).map(([of, fix]) => [of, gains(state, [lack, fix])] as const);
    expect(gained.reduce((a, b) => (b[1] > a[1] ? b : a))[0]).toBe(want);
  });

  it('is the plant food the engine has it short of', () => {
    const [plant] = lit.plants;
    for (const [store, reading] of [['nitrate', 'no3'], ['phosphate', 'po4'], ['potassium', 'k'], ['iron', 'fe']] as const) {
      const stored = (left: number): SimulationState => ({ ...lit, plants: [{ ...plant!, budget: { ...plant!.budget, stores: { ...plant!.budget.stores, [store]: plant!.budget.stores[store] * left } } }] });
      const charged = (state: SimulationState): number => runHour(state, DEFAULT_CONFIG).flora.vitalities[0]!.breakdown.stressors.find(({ key }) => key === 'nutrients')!.amount;
      expect([charged(stored(1)), charged(stored(0.02)) > 0]).toEqual([0, true]);
      expect(readingBehind('nutrients', 'amazon_sword', labTankOf(stored(0.02)))).toBe(reading);
    }
  });

  it('is the food in the water for a hungry animal', () => {
    for (const { species } of speciesHeld(BUSY)) if (isColonySpecies(species)) expect(readingBehind('starvation', species, BUSY)).toBe('food');
  });
});
