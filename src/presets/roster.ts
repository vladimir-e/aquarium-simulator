import type { Schedule } from '../keeper/index.js';
import { heated, injected, lit, scape } from './kit.js';
import type { Recipe } from './recipe.js';
import {
  change,
  colony,
  daily,
  dose,
  fish,
  fishlessCycle,
  over,
  plant,
  ration,
  rootTabs,
  scrub,
  topOff,
  trim,
  weekly,
} from './routine.js';

export type PresetId =
  | 'bare'
  | 'starter-kit'
  | 'aquascape-start'
  | 'community'
  | 'low-tech-planted'
  | 'nano-shrimp'
  | 'high-tech'
  | 'overcrowded'
  | 'daily-changes';

export type Preset = Recipe & { id: PresetId };

const RNG_SEED = 1234;

export const BARE: Preset = {
  id: 'bare',
  name: 'Bare Tank',
  blurb: 'Forty litres of tap water and nothing else. Yours to build.',
  tank: {
    tankCapacity: 40,
    heater: { enabled: false },
    filter: { enabled: false },
    light: { enabled: false },
    substrate: { type: 'none' },
  },
  life: [],
  age: 0,
  keeper: { schedule: [] },
  rngSeed: RNG_SEED,
};

const starterRoutine: Schedule = [{ every: 2, action: change(0.3) }, scrub, topOff, ration(0.02)];

export const STARTER_KIT: Preset = {
  id: 'starter-kit',
  name: 'Starter Kit',
  blurb: 'The cheapest kit in the shop, with fish in it from the second day. Water changes are all that keeps them alive.',
  tank: {
    tankCapacity: 20,
    tapKh: 6,
    tapGh: 9,
    initialTemperature: 22,
    heater: { enabled: false },
    filter: { enabled: true, type: 'sponge' },
    light: lit(25, 8),
    substrate: { type: 'gravel' },
    lid: { type: 'full' },
  },
  life: [...fish(2, 'guppy', 6, { sex: 'male', size: 50 }), ...over(1, undefined, starterRoutine)],
  age: 35,
  keeper: { schedule: starterRoutine },
  rngSeed: RNG_SEED,
};

const scapeRoutine: Schedule = [{ every: 2, action: change(0.5, 0) }, scrub, ...trim];

export const AQUASCAPE_START: Preset = {
  id: 'aquascape-start',
  name: 'New Aquascape',
  blurb: 'A carpet and stone three weeks after planting, under bright light and CO₂. The soil is still leaching and there are no fish yet.',
  tank: {
    tankCapacity: 60,
    heater: heated(24, 100),
    filter: { enabled: true, type: 'canister' },
    light: lit(120, 7),
    co2Generator: injected(1, 7),
    autoDoser: { enabled: true, doseAmountMl: 1, startHour: 10 },
    ato: { enabled: true },
    substrate: { type: 'aqua_soil' },
    hardscape: scape('neutral_rock', 'neutral_rock', 'driftwood'),
  },
  life: [
    ...plant(1, 'monte_carlo', 6, 30),
    ...plant(1, 'dwarf_hairgrass', 4, 30),
    ...plant(1, 'java_fern', 2, 40),
    ...over(1, undefined, scapeRoutine),
  ],
  age: 21,
  keeper: { schedule: scapeRoutine },
  rngSeed: RNG_SEED,
};

const communityRoutine: Schedule = [weekly(change(0.3)), scrub, ...trim, topOff, ration(), dose(8), rootTabs(4)];

export const COMMUNITY: Preset = {
  id: 'community',
  name: 'Community Tank',
  blurb: 'Seven months old: angelfish over neons, guppies and corydoras, with easy plants. Settled, and forgiving of a missed week.',
  tank: {
    tankCapacity: 285,
    tapKh: 5,
    tapGh: 7,
    heater: heated(25.5, 375),
    filter: { enabled: true, type: 'canister' },
    light: lit(60, 9),
    substrate: { type: 'sand' },
    hardscape: scape('driftwood', 'driftwood', 'neutral_rock'),
  },
  life: [
    ...plant(1, 'java_fern', 4),
    ...plant(1, 'anubias', 4),
    ...plant(1, 'amazon_sword', 2),
    ...over(1, 42, [topOff, dose(4), scrub]),
    ...fishlessCycle(42),
    ...fish(43, 'corydoras', 8),
    ...fish(57, 'neon_tetra', 20),
    ...fish(71, 'guppy', 6, { sex: 'male', size: 60 }),
    ...fish(92, 'angelfish', 4),
    ...over(43, undefined, communityRoutine),
  ],
  age: 210,
  keeper: { schedule: communityRoutine },
  rngSeed: RNG_SEED,
};

const lowTechRoutine: Schedule = [weekly(change(0.25)), scrub, ...trim, topOff, ration(), dose(4)];

export const LOW_TECH_PLANTED: Preset = {
  id: 'low-tech-planted',
  name: 'Low-Tech Planted',
  blurb: 'Swords, ferns and anubias on soil under a modest light, no CO₂, with neons and corydoras. Six months in and slow to change.',
  tank: {
    tankCapacity: 75,
    heater: heated(25, 100),
    filter: { enabled: true, type: 'hob' },
    light: lit(50, 8),
    substrate: { type: 'aqua_soil' },
    hardscape: scape('driftwood'),
  },
  life: [
    ...plant(1, 'java_fern', 2),
    ...plant(1, 'anubias', 2),
    ...plant(1, 'amazon_sword', 2),
    ...over(1, 42, [topOff, scrub, dose(1)]),
    ...fishlessCycle(42),
    ...fish(43, 'neon_tetra', 10),
    ...fish(64, 'corydoras', 4),
    ...over(43, undefined, lowTechRoutine),
  ],
  age: 180,
  keeper: { schedule: lowTechRoutine },
  rngSeed: RNG_SEED,
};

const shrimpRoutine: Schedule = [
  weekly(change(0.2)),
  scrub,
  ...trim,
  topOff,
  daily({ type: 'feed', amount: 0.03 }),
  dose(1),
];

export const NANO_SHRIMP: Preset = {
  id: 'nano-shrimp',
  name: 'Shrimp Nano',
  blurb: 'A colony of cherry shrimp breeding among ferns and anubias on driftwood. Small water, and nothing in it to eat them.',
  tank: {
    tankCapacity: 38,
    tapKh: 4,
    tapGh: 8,
    heater: heated(24, 50),
    filter: { enabled: true, type: 'sponge' },
    light: lit(40, 8),
    substrate: { type: 'gravel' },
    hardscape: scape('driftwood', 'driftwood'),
  },
  life: [
    ...plant(1, 'java_fern', 3),
    ...plant(1, 'anubias', 3),
    ...over(1, 49, [topOff, scrub, dose(0.5)]),
    ...fishlessCycle(49),
    colony(50, 'cherry_shrimp', 20),
    ...over(50, undefined, shrimpRoutine),
  ],
  age: 150,
  keeper: { schedule: shrimpRoutine },
  rngSeed: RNG_SEED,
};

const highTechRoutine: Schedule = [weekly(change(0.5)), scrub, ...trim, ration()];

export const HIGH_TECH: Preset = {
  id: 'high-tech',
  name: 'High-Tech Planted',
  blurb: 'Six months of bright light, CO₂ and daily dosing: a full carpet that takes every trace of ammonia before the filter can.',
  tank: {
    tankCapacity: 150,
    heater: heated(24.5, 200),
    filter: { enabled: true, type: 'canister' },
    light: lit(120, 8),
    co2Generator: injected(2, 8),
    autoDoser: { enabled: true, doseAmountMl: 4, startHour: 10 },
    ato: { enabled: true },
    substrate: { type: 'aqua_soil' },
    hardscape: scape('neutral_rock', 'driftwood'),
  },
  life: [
    ...plant(1, 'monte_carlo', 6),
    ...plant(1, 'dwarf_hairgrass', 6),
    ...plant(1, 'amazon_sword', 2),
    ...plant(1, 'java_fern', 3),
    ...over(1, 41, [{ every: 3, action: change(0.5, 0) }, scrub, ...trim]),
    ...fish(42, 'neon_tetra', 15),
    ...fish(56, 'corydoras', 6),
    ...over(42, undefined, highTechRoutine),
  ],
  age: 180,
  keeper: { schedule: highTechRoutine },
  rngSeed: RNG_SEED,
};

const crowdRoutine: Schedule = [{ every: 3, action: change(0.4) }, scrub, topOff, ration()];

export const OVERCROWDED: Preset = {
  id: 'overcrowded',
  name: 'Overcrowded',
  blurb: 'Three tanks of fish in one, held up by a big filter and a water change every third day. Miss a few weeks and it goes.',
  tank: {
    tankCapacity: 110,
    heater: heated(25.5, 150),
    filter: { enabled: true, type: 'canister' },
    light: lit(40, 8),
    substrate: { type: 'gravel' },
    hardscape: scape('neutral_rock'),
  },
  life: [
    ...over(1, 42, [topOff, scrub]),
    ...fishlessCycle(42),
    ...fish(43, 'corydoras', 10),
    ...fish(50, 'guppy', 12, { sex: 'male', size: 60 }),
    ...fish(64, 'neon_tetra', 25),
    ...fish(85, 'angelfish', 6),
    ...over(43, undefined, crowdRoutine),
  ],
  age: 180,
  keeper: { schedule: crowdRoutine },
  rngSeed: RNG_SEED,
};

const spotlessRoutine: Schedule = [
  daily(change(0.5, 0.5)),
  weekly({ type: 'filterClean', water: 'tap' }),
  scrub,
  ration(),
];

export const DAILY_CHANGES: Preset = {
  id: 'daily-changes',
  name: 'Too Clean',
  blurb: 'Half the water changed every day for six months and the filter rinsed under the tap each week. Spotless, and it has never settled.',
  tank: {
    tankCapacity: 110,
    tapKh: 5,
    tapGh: 7,
    heater: heated(25, 150),
    filter: { enabled: true, type: 'hob' },
    light: lit(40, 8),
    substrate: { type: 'gravel' },
  },
  life: [
    ...plant(1, 'java_fern', 2),
    ...plant(1, 'anubias', 2),
    ...fish(2, 'neon_tetra', 10),
    ...fish(16, 'corydoras', 4),
    ...over(1, undefined, spotlessRoutine),
  ],
  age: 180,
  keeper: { schedule: spotlessRoutine },
  rngSeed: RNG_SEED,
};

/** Every preset, in the order a picker offers them. */
export const PRESETS: readonly Preset[] = [
  BARE,
  STARTER_KIT,
  AQUASCAPE_START,
  COMMUNITY,
  LOW_TECH_PLANTED,
  NANO_SHRIMP,
  HIGH_TECH,
  OVERCROWDED,
  DAILY_CHANGES,
];

export function presetOf(id: string): Preset {
  const preset = PRESETS.find((known) => known.id === id);
  if (preset === undefined) throw new Error(`Unknown preset "${id}". Known: ${PRESETS.map((known) => known.id).join(', ')}`);
  return preset;
}
