import type { FishSpecies } from '../../simulation/index.js';
import type { Schedule } from '../../keeper/index.js';
import {
  NANO_SHRIMP,
  change,
  colony,
  dose,
  fish,
  fishlessCycle,
  heated,
  injected,
  lit,
  over,
  plant,
  ration,
  rootTabs,
  scape,
  scrub,
  topOff,
  trim,
  weekly,
  type Recipe,
} from '../../presets/authoring.js';

const RNG_SEED = 1234;

const kept: Schedule = [weekly(change(0.25)), scrub, topOff, ration()];

const cycled = (days: number): Schedule => [...over(1, days, [topOff, scrub]), ...fishlessCycle(days)];

/** A tank grown to test a mechanic: named and described by the setup that runs it. */
const testTank = (id: string, recipe: Omit<Recipe, 'id' | 'name' | 'blurb' | 'rngSeed'>): Recipe => ({
  id,
  name: id,
  blurb: '',
  rngSeed: RNG_SEED,
  ...recipe,
});

const bettaKeeper: Schedule = [...kept, dose(1), ...trim];

export const BETTA_NANO = testTank('betta-nano', {
  tank: {
    tankCapacity: 19,
    tapKh: 5,
    tapGh: 7,
    heater: heated(25.5, 25),
    filter: { enabled: true, type: 'sponge' },
    light: lit(40, 8),
    substrate: { type: 'gravel' },
  },
  life: [
    ...plant(1, 'anubias', 2),
    ...plant(1, 'java_fern', 2),
    ...cycled(42),
    ...fish(43, 'betta', 1, { sex: 'male' }),
    ...over(43, undefined, bettaKeeper),
  ],
  age: 90,
  keeper: { schedule: bettaKeeper },
});

const swordKeeper: Schedule = [...kept, dose(2), ...trim, rootTabs(4)];

export const SWORD_GRAVEL = testTank('sword-gravel', {
  tank: {
    tankCapacity: 75,
    tapKh: 5,
    tapGh: 7,
    heater: heated(25, 100),
    filter: { enabled: true, type: 'hob' },
    light: lit(60, 8),
    substrate: { type: 'gravel' },
  },
  life: [
    ...plant(1, 'amazon_sword', 2),
    ...cycled(42),
    ...fish(43, 'neon_tetra', 8),
    colony(50, 'nerite', 4),
    ...over(43, undefined, [...kept, dose(2), ...trim]),
  ],
  age: 60,
  keeper: { schedule: swordKeeper },
});

export const LOW_FLOW = testTank('low-flow', {
  tank: {
    tankCapacity: 114,
    tapKh: 5,
    tapGh: 7,
    heater: heated(25.5, 150),
    filter: { enabled: true, type: 'sponge' },
    light: lit(40, 8),
    substrate: { type: 'gravel' },
  },
  life: [
    ...cycled(42),
    ...fish(43, 'corydoras', 5),
    ...fish(50, 'guppy', 10, { sex: 'male' }),
    ...fish(64, 'neon_tetra', 10),
    ...over(43, undefined, kept),
  ],
  age: 90,
  keeper: { schedule: kept },
});

const coldKeeper: Schedule = [...kept, dose(2), ...trim];

export const COLD = testTank('cold', {
  tank: {
    tankCapacity: 75,
    initialTemperature: 20,
    roomTemperature: 20,
    tapKh: 5,
    tapGh: 7,
    heater: { enabled: false },
    filter: { enabled: true, type: 'hob' },
    light: lit(40, 8),
    substrate: { type: 'gravel' },
  },
  life: [
    ...plant(1, 'java_fern', 2),
    ...plant(1, 'anubias', 2),
    ...cycled(63),
    ...fish(64, 'guppy', 8, { sex: 'male' }),
    ...over(64, undefined, coldKeeper),
  ],
  age: 90,
  keeper: { schedule: coldKeeper },
});

const hotKeeper: Schedule = [...kept, dose(4), ...trim, rootTabs(4)];

export const HOT = testTank('hot', {
  tank: {
    tankCapacity: 75,
    initialTemperature: 32,
    roomTemperature: 32,
    tapKh: 5,
    tapGh: 7,
    heater: { enabled: false },
    filter: { enabled: true, type: 'hob' },
    light: lit(70, 8),
    co2Generator: injected(0.7, 8),
    ato: { enabled: true },
    substrate: { type: 'sand' },
  },
  life: [
    ...plant(1, 'java_fern', 3),
    ...cycled(42),
    ...plant(55, 'monte_carlo', 5),
    ...fish(56, 'neon_tetra', 8),
    ...fish(56, 'corydoras', 4),
    ...fish(56, 'guppy', 6, { sex: 'male' }),
    ...over(43, undefined, hotKeeper),
  ],
  age: 56,
  keeper: { schedule: hotKeeper },
});

const neglect: Schedule = [{ every: 28, action: change(0.1) }, scrub, topOff, ration(), ...trim];

export const OLD_TANK = testTank('old-tank', {
  tank: {
    tankCapacity: 150,
    tapKh: 1,
    tapGh: 5,
    heater: heated(25, 200),
    filter: { enabled: true, type: 'hob' },
    light: lit(40, 8),
    substrate: { type: 'gravel' },
    hardscape: scape('driftwood'),
  },
  life: [
    ...plant(1, 'java_fern', 2),
    ...plant(1, 'anubias', 2),
    ...cycled(42),
    ...fish(43, 'corydoras', 6),
    ...fish(57, 'neon_tetra', 16),
    ...fish(71, 'angelfish', 2),
    ...over(43, undefined, [...kept, ...trim]),
  ],
  age: 90,
  keeper: { schedule: neglect },
});

const pairKeeper: Schedule = [...kept, dose(2), ...trim];

const breedingPair = (id: string, species: FishSpecies): Recipe =>
  testTank(id, {
    tank: {
      tankCapacity: 114,
      tapKh: 5,
      tapGh: 7,
      heater: heated(25.5, 150),
      filter: { enabled: true, type: 'hob' },
      light: lit(50, 8),
      substrate: { type: 'gravel' },
    },
    life: [
      ...plant(1, 'java_fern', 2),
      ...plant(1, 'anubias', 2),
      ...cycled(42),
      ...fish(42, species, 1, { sex: 'female' }),
      ...fish(42, species, 1, { sex: 'male' }),
    ],
    age: 42,
    keeper: { schedule: pairKeeper },
  });

export const GUPPY_PAIR = breedingPair('guppy-pair', 'guppy');
export const NEON_PAIR = breedingPair('neon-pair', 'neon_tetra');

const smallFishKeeper: Schedule = [weekly(change(0.4)), scrub, topOff, ration(), dose(2), ...trim];

export const SNAIL_BOOM = testTank('snail-boom', {
  tank: {
    tankCapacity: 75,
    tapKh: 4,
    tapGh: 8,
    heater: heated(25.5, 100),
    filter: { enabled: true, type: 'hob' },
    light: lit(40, 8),
    co2Generator: injected(0.8, 8),
    substrate: { type: 'gravel' },
  },
  life: [
    ...plant(1, 'monte_carlo', 6),
    ...plant(1, 'java_fern', 2),
    ...plant(1, 'anubias', 2),
    ...cycled(42),
    ...fish(43, 'neon_tetra', 8, { sex: 'female' }),
    ...fish(50, 'guppy', 4, { sex: 'male' }),
    ...fish(57, 'corydoras', 4, { sex: 'female' }),
    ...over(43, undefined, smallFishKeeper),
    colony(70, 'pest_snail', 10),
  ],
  age: 70,
  keeper: { schedule: smallFishKeeper },
});

export const SHRIMP_FISH = testTank('shrimp-fish', {
  tank: NANO_SHRIMP.tank,
  life: [...NANO_SHRIMP.life, ...fish(NANO_SHRIMP.age, 'neon_tetra', 6, { sex: 'female' })],
  age: NANO_SHRIMP.age,
  keeper: NANO_SHRIMP.keeper,
});

export const SCENARIO_RECIPES: readonly Recipe[] = [
  BETTA_NANO,
  SWORD_GRAVEL,
  LOW_FLOW,
  COLD,
  HOT,
  OLD_TANK,
  GUPPY_PAIR,
  NEON_PAIR,
  SNAIL_BOOM,
  SHRIMP_FISH,
];
