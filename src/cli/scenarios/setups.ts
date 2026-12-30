import { createSimulation, type SimulationConfig, type SimulationState } from '../../simulation/state.js';
import type { TunableConfig } from '../../simulation/config/index.js';
import type { PresetSeed, SeedColonyGroup, SeedFishGroup, SeedPlantGroup } from '../../simulation/seed.js';
import type { SubstrateType } from '../../simulation/equipment/substrate.js';
import type { FilterType } from '../../simulation/equipment/filter.js';
import type { HardscapeType } from '../../simulation/equipment/hardscape.js';
import { FISH_SPECIES_DATA, type FishSpecies } from '../../simulation/livestock/species.js';
import {
  type Chore,
  type Keeper,
  type Schedule,
  type ScheduleEntry,
} from '../../keeper/index.js';
import type { Band, BandOverrides } from './readings.js';
import { CO2_EDGE } from '../../simulation/livestock/tolerance.js';
import { LITERS_PER_GALLON, toCelsius } from '../units.js';

export interface Setup {
  name: string;
  about: string;
  gallons: number;
  substrate: SubstrateType;
  hardscape: HardscapeType[];
  /** Tap water carbonate hardness, dKH. */
  tapKh: number;
  /** Tap water general hardness, dGH. */
  tapGh: number;
  heaterF: number | null;
  roomF: number;
  /** CO₂ in the room's air, ppm, the engine's own when left out. */
  roomCo2?: number;
  /** Relative humidity of the room's air, %, the engine's own when left out. */
  roomHumidity?: number;
  filter: FilterType | null;
  /** Fixture PAR at the surface and hours a day. */
  light: { par: number; hours: number } | null;
  /** CO₂ bubbles per second, on an hour before the lights. */
  co2: number | null;
  /** An air stone running all day. */
  airPump?: boolean;
  /** Auto-doser ml a day. */
  doser: number | null;
  ato: boolean;
  plants: SeedPlantGroup[];
  fish: SeedFishGroup[];
  /** Snails and shrimp kept by the crowd, none when left out. */
  colonies?: SeedColonyGroup[];
  cycled: boolean;
  schedule: Schedule;
  /** Share of the bed's mulm the gravel vac pulls out at every water change. */
  vacuum?: number;
  /** Day the keeper rearranges the scape, once. */
  rescapeOn?: number;
  /** Day the heater fails, for good. */
  heaterFailsOn?: number;
  /** The filter left off once, for some hours. */
  filterOff?: { day: number; hours: number };
  /** The light left off once, for some days. */
  blackout?: { day: number; days: number };
  /** One big water change with harder or softer water than the tap's, once: its share, and its dKH. */
  rescue?: { day: number; share: number; tapKh: number };
  bands?: BandOverrides;
}

export const DAILY = 1;
export const WEEKLY = 7;
export const MONTHLY = 30;

export const TRIM_TARGET = 85;
export const VACUUM_SHARE = 0.15;

const LIGHTS_ON = 10;
const HEATER_WATTS_PER_GALLON = 5;

export function toConfig(setup: Setup): SimulationConfig {
  const { light } = setup;
  return {
    tankCapacity: setup.gallons * LITERS_PER_GALLON,
    initialTemperature: toCelsius(setup.heaterF ?? setup.roomF),
    roomTemperature: toCelsius(setup.roomF),
    roomCo2: setup.roomCo2,
    roomHumidity: setup.roomHumidity,
    tapKh: setup.tapKh,
    tapGh: setup.tapGh,
    heater:
      setup.heaterF === null
        ? { enabled: false }
        : {
            enabled: true,
            targetTemperature: toCelsius(setup.heaterF),
            wattage: setup.gallons * HEATER_WATTS_PER_GALLON,
          },
    filter: setup.filter === null ? { enabled: false } : { enabled: true, type: setup.filter },
    light:
      light === null
        ? { enabled: false }
        : { enabled: true, par: light.par, schedule: { startHour: LIGHTS_ON, duration: light.hours } },
    substrate: { type: setup.substrate },
    hardscape: { items: setup.hardscape.map((type, i) => ({ id: `${type}-${i}`, type })) },
    ato: { enabled: setup.ato },
    co2Generator:
      setup.co2 === null || light === null
        ? { enabled: false }
        : {
            enabled: true,
            bubbleRate: setup.co2,
            schedule: { startHour: LIGHTS_ON - 1, duration: light.hours },
          },
    autoDoser:
      setup.doser === null
        ? { enabled: false }
        : { enabled: true, doseAmountMl: setup.doser, startHour: LIGHTS_ON },
    powerhead: { enabled: false },
    airPump: { enabled: setup.airPump ?? false },
  };
}

export function toSeed(setup: Setup): PresetSeed {
  return {
    bacteria: setup.cycled ? 'cycled' : undefined,
    plants: setup.plants,
    fish: setup.fish,
    colonies: setup.colonies,
  };
}

const RNG_SEED = 1234;

export function openTank(setup: Setup, config: TunableConfig): SimulationState {
  return createSimulation({ ...toConfig(setup), optics: config.optics, plants: config.plants }, toSeed(setup), RNG_SEED);
}

/** The setup's one-off events ahead of its chores, those that need a device it lacks left out. */
export function toKeeper(setup: Setup): Keeper {
  const { rescapeOn, heaterFailsOn, heaterF, filterOff, filter, blackout, light, rescue, vacuum = VACUUM_SHARE } = setup;
  const events: Schedule = [];
  if (rescapeOn !== undefined) events.push({ on: rescapeOn, action: { type: 'rescape' } });
  if (heaterFailsOn !== undefined && heaterF !== null) {
    events.push({ on: heaterFailsOn, action: { type: 'switchOff', device: 'heater' } });
  }
  if (filterOff !== undefined && filter !== null) {
    events.push({ on: filterOff.day, action: { type: 'switchOff', device: 'filter', hours: filterOff.hours } });
  }
  if (blackout !== undefined && light !== null) {
    events.push({ on: blackout.day, action: { type: 'switchOff', device: 'light', hours: blackout.days * 24 } });
  }
  if (rescue !== undefined) {
    events.push({ on: rescue.day, action: { type: 'waterChange', amount: rescue.share, tapKh: rescue.tapKh } });
  }
  const chores = setup.schedule.map((entry) =>
    entry.action.type === 'waterChange' ? { ...entry, action: { ...entry.action, vacuum } } : entry
  );
  return { schedule: [...events, ...chores] };
}

const FEED_SHARE_OF_STOCK = 0.01;

const daily = (action: Chore): ScheduleEntry => ({ every: DAILY, action });
const weekly = (action: Chore): ScheduleEntry => ({ every: WEEKLY, action });

const dose = (amountMl: number): ScheduleEntry => weekly({ type: 'dose', amountMl });
const rootTab = (count: number): ScheduleEntry => ({ every: MONTHLY, action: { type: 'rootTab', count } });
const trim: Schedule = [weekly({ type: 'trimPlants', targetSize: TRIM_TARGET }), weekly({ type: 'thinPlanting' })];

const maintained: Schedule = [
  weekly({ type: 'waterChange', amount: 0.25 }),
  weekly({ type: 'scrubAlgae' }),
  daily({ type: 'topOff' }),
  daily({ type: 'feed', shareOfStock: FEED_SHARE_OF_STOCK }),
];

export const PLANTING_SIZE = 50;

function breedingPair(name: string, species: FishSpecies, heads: Band): Setup {
  return {
    name,
    about: `30 gal, a ${FISH_SPECIES_DATA[species].name.toLowerCase()} pair left to breed`,
    gallons: 30,
    substrate: 'gravel',
    hardscape: [],
    tapKh: 5,
    tapGh: 7,
    heaterF: 78,
    roomF: 72,
    filter: 'hob',
    light: { par: 50, hours: 8 },
    co2: null,
    doser: null,
    ato: false,
    plants: [
      { species: 'java_fern', count: 2, size: PLANTING_SIZE },
      { species: 'anubias', count: 2, size: PLANTING_SIZE },
    ],
    fish: [
      { species, count: 1, sex: 'female' },
      { species, count: 1, sex: 'male' },
    ],
    cycled: true,
    schedule: [...maintained, dose(2), ...trim],
    bands: { fish: heads },
  };
}

function shrimpTank(name: string, about: string, fish: SeedFishGroup[], mass: Band): Setup {
  return {
    name,
    about,
    gallons: 10,
    substrate: 'gravel',
    hardscape: [],
    tapKh: 3,
    tapGh: 8,
    heaterF: 76,
    roomF: 72,
    filter: 'sponge',
    light: { par: 40, hours: 8 },
    co2: 0.4,
    doser: null,
    ato: false,
    plants: [
      { species: 'monte_carlo', count: 4, size: PLANTING_SIZE },
      { species: 'java_fern', count: 2, size: PLANTING_SIZE },
      { species: 'anubias', count: 2, size: PLANTING_SIZE },
    ],
    fish,
    colonies: [{ species: 'cherry_shrimp', count: 20 }],
    cycled: true,
    schedule: [
      weekly({ type: 'waterChange', amount: 0.25 }),
      weekly({ type: 'scrubAlgae' }),
      daily({ type: 'topOff' }),
      daily({ type: 'feed', amount: 0.03 }),
      dose(1),
      ...trim,
    ],
    bands: { cherry_shrimp_mass: mass },
  };
}

export const SETUPS: Setup[] = [
  {
    name: 'nano',
    about: '5 gal nano, one betta over a few epiphytes',
    gallons: 5,
    substrate: 'gravel',
    hardscape: [],
    tapKh: 5,
    tapGh: 7,
    heaterF: 78,
    roomF: 72,
    filter: 'sponge',
    light: { par: 40, hours: 8 },
    co2: null,
    doser: null,
    ato: false,
    plants: [
      { species: 'anubias', count: 2, size: PLANTING_SIZE },
      { species: 'java_fern', count: 2, size: PLANTING_SIZE },
    ],
    fish: [{ species: 'betta', count: 1, sex: 'male' }],
    cycled: true,
    schedule: [...maintained, dose(1), ...trim],
  },
  {
    name: 'low-tech',
    about: '20 gal low-tech planted, tetras and cories',
    gallons: 20,
    substrate: 'aqua_soil',
    hardscape: [],
    tapKh: 4,
    tapGh: 6,
    heaterF: 77,
    roomF: 72,
    filter: 'hob',
    light: { par: 50, hours: 8 },
    co2: null,
    doser: null,
    ato: false,
    plants: [
      { species: 'java_fern', count: 2, size: PLANTING_SIZE },
      { species: 'anubias', count: 2, size: PLANTING_SIZE },
      { species: 'amazon_sword', count: 2, size: PLANTING_SIZE },
    ],
    fish: [
      { species: 'neon_tetra', count: 10, sex: 'female' },
      { species: 'corydoras', count: 4, sex: 'female' },
    ],
    cycled: true,
    schedule: [...maintained, dose(4), ...trim],
  },
  {
    name: 'high-tech',
    about: '40 gal high-tech planted, CO₂ and daily dosing',
    gallons: 40,
    substrate: 'aqua_soil',
    hardscape: [],
    tapKh: 4,
    tapGh: 6,
    heaterF: 76,
    roomF: 72,
    filter: 'canister',
    light: { par: 120, hours: 8 },
    co2: 2,
    doser: 6,
    ato: true,
    plants: [
      { species: 'monte_carlo', count: 6, size: PLANTING_SIZE },
      { species: 'dwarf_hairgrass', count: 6, size: PLANTING_SIZE },
      { species: 'amazon_sword', count: 2, size: PLANTING_SIZE },
      { species: 'java_fern', count: 3, size: PLANTING_SIZE },
    ],
    fish: [
      { species: 'neon_tetra', count: 15, sex: 'female' },
      { species: 'corydoras', count: 6, sex: 'female' },
    ],
    cycled: true,
    schedule: [...maintained, ...trim],
    bands: {
      co2: {
        green: [15, CO2_EDGE],
        amber: [8, CO2_EDGE],
        why: 'injected tanks aim 20–30 mg/L while the lights are on',
      },
    },
  },
  {
    name: 'community',
    about: '75 gal community, angelfish over schooling fish, a few easy plants',
    gallons: 75,
    substrate: 'sand',
    hardscape: [],
    tapKh: 5,
    tapGh: 7,
    heaterF: 78,
    roomF: 72,
    filter: 'canister',
    light: { par: 60, hours: 9 },
    co2: null,
    doser: null,
    ato: false,
    plants: [
      { species: 'java_fern', count: 4, size: PLANTING_SIZE },
      { species: 'anubias', count: 4, size: PLANTING_SIZE },
      { species: 'amazon_sword', count: 2, size: PLANTING_SIZE },
    ],
    fish: [
      { species: 'angelfish', count: 4, sex: 'female' },
      { species: 'neon_tetra', count: 20, sex: 'female' },
      { species: 'corydoras', count: 8, sex: 'female' },
      { species: 'guppy', count: 6, sex: 'male' },
    ],
    cycled: true,
    schedule: [...maintained, dose(8), ...trim, rootTab(4)],
  },
  {
    name: 'sword-gravel',
    about: '20 gal gravel, swords that go untabbed a month and are tabbed monthly from then on, nerites on the glass',
    gallons: 20,
    substrate: 'gravel',
    hardscape: [],
    tapKh: 5,
    tapGh: 7,
    heaterF: 77,
    roomF: 72,
    filter: 'hob',
    light: { par: 60, hours: 8 },
    co2: null,
    doser: null,
    ato: false,
    plants: [{ species: 'amazon_sword', count: 2, size: PLANTING_SIZE }],
    fish: [{ species: 'neon_tetra', count: 8, sex: 'female' }],
    colonies: [{ species: 'nerite', count: 4 }],
    cycled: true,
    schedule: [...maintained, dose(2), ...trim, rootTab(4)],
  },
  {
    name: 'low-flow',
    about: '30 gal fish-only on a single sponge filter',
    gallons: 30,
    substrate: 'gravel',
    hardscape: [],
    tapKh: 5,
    tapGh: 7,
    heaterF: 78,
    roomF: 72,
    filter: 'sponge',
    light: { par: 40, hours: 8 },
    co2: null,
    doser: null,
    ato: false,
    plants: [],
    fish: [
      { species: 'guppy', count: 10, sex: 'male' },
      { species: 'neon_tetra', count: 10, sex: 'female' },
      { species: 'corydoras', count: 5, sex: 'female' },
    ],
    cycled: true,
    schedule: maintained,
  },
  {
    name: 'cold',
    about: '20 gal unheated in a 68 °F room, guppies and easy plants',
    gallons: 20,
    substrate: 'gravel',
    hardscape: [],
    tapKh: 5,
    tapGh: 7,
    heaterF: null,
    roomF: 68,
    filter: 'hob',
    light: { par: 40, hours: 8 },
    co2: null,
    doser: null,
    ato: false,
    plants: [
      { species: 'java_fern', count: 2, size: PLANTING_SIZE },
      { species: 'anubias', count: 2, size: PLANTING_SIZE },
    ],
    fish: [{ species: 'guppy', count: 8, sex: 'male' }],
    cycled: true,
    schedule: [...maintained, dose(2), ...trim],
    bands: {
      temp: { green: [62, 76], amber: [56, 80], why: 'unheated: room temperature is the point' },
    },
  },
  {
    name: 'hot',
    about: '20 gal planted community in a 90 °F room, no chiller',
    gallons: 20,
    substrate: 'sand',
    hardscape: [],
    tapKh: 5,
    tapGh: 7,
    heaterF: null,
    roomF: 90,
    filter: 'hob',
    light: { par: 70, hours: 8 },
    co2: 0.7,
    doser: null,
    ato: true,
    plants: [
      { species: 'monte_carlo', count: 5, size: PLANTING_SIZE },
      { species: 'java_fern', count: 3, size: PLANTING_SIZE },
    ],
    fish: [
      { species: 'neon_tetra', count: 8, sex: 'female' },
      { species: 'corydoras', count: 4, sex: 'female' },
      { species: 'guppy', count: 6, sex: 'male' },
    ],
    cycled: true,
    schedule: [...maintained, dose(4), ...trim, rootTab(4)],
    bands: {
      temp: { green: [86, 94], amber: [82, 98], why: 'a hot room and no chiller: the heat is the point' },
      fish: { green: [0.2, 1], amber: [0, 1], why: 'weeks at 90 °F take the cool-water fish and leave the hardiest' },
      fish_health: { green: [40, 100], amber: [0, 100], why: 'cooked fish starve on full rations' },
      fish_reserve: { green: [15, 100], amber: [0, 100], why: 'upkeep outruns what a cooked fish can eat' },
      plants: { green: [0.3, Infinity], amber: [0.1, Infinity], why: 'a carpet melts in hot water; a fern hangs on' },
      plant_size: { green: [0.3, Infinity], amber: [0.1, Infinity], why: 'the same, by tissue' },
      plant_cond: { green: [30, 100], amber: [0, 100], why: 'a melting carpet drags the mean down until it is gone' },
    },
  },
  {
    name: 'old-tank',
    about: '40 gal on soft tap water, topped off daily and changed 10 % a month: the buffer runs out inside a year — run --days=300',
    gallons: 40,
    substrate: 'gravel',
    hardscape: ['driftwood'],
    tapKh: 1,
    tapGh: 5,
    heaterF: 77,
    roomF: 72,
    filter: 'hob',
    light: { par: 40, hours: 8 },
    co2: null,
    doser: null,
    ato: false,
    plants: [
      { species: 'java_fern', count: 2, size: PLANTING_SIZE },
      { species: 'anubias', count: 2, size: PLANTING_SIZE },
    ],
    fish: [
      { species: 'angelfish', count: 2, sex: 'female' },
      { species: 'neon_tetra', count: 16, sex: 'female' },
      { species: 'corydoras', count: 6, sex: 'female' },
    ],
    cycled: true,
    schedule: [
      { every: 4 * WEEKLY, action: { type: 'waterChange', amount: 0.1 } },
      weekly({ type: 'scrubAlgae' }),
      daily({ type: 'topOff' }),
      daily({ type: 'feed', shareOfStock: FEED_SHARE_OF_STOCK }),
      ...trim,
    ],
    bands: {
      ph: { green: [4.8, 8], amber: [4.3, 8.5], why: 'with its KH spent the tank ends acid: the collapse is the point' },
      kh: { green: [-0.3, 12], amber: [-1, 18], why: 'the buffer runs out inside the year, the acid past it all but nothing' },
      tan: { green: [0, 10], amber: [0, 20], why: 'acid water starves the cycle, and what it leaves stands as harmless ammonium' },
      no3: { green: [0, 150], amber: [0, 250], why: 'a tenth changed a month lets a year of nitrate stand' },
      fish: { green: [0.6, 1], amber: [0.3, 1], why: 'an old tank loses the fish that cannot take acid and keeps the ones that can' },
      fish_health: { green: [50, 100], amber: [30, 100], why: 'acid past their range wears on the fish that hold on' },
    },
  },
  breedingPair('guppy-pair', 'guppy', {
    green: [5, 75],
    amber: [1, 150],
    why: 'a guppy pair left to breed fills a 30 gal with tens of fish within months, the adults eating most fry',
  }),
  breedingPair('neon-pair', 'neon_tetra', {
    green: [1, 20],
    amber: [0.5, 50],
    why: 'a neon pair left to breed scatters eggs the adults mostly eat, adding a few fry at most',
  }),
  {
    name: 'snail-boom',
    about: '20 gal of small fish fed three times their ration, ten bladder snails in with the plants — --feed=1% is the ration',
    gallons: 20,
    substrate: 'gravel',
    hardscape: [],
    tapKh: 4,
    tapGh: 8,
    heaterF: 78,
    roomF: 72,
    filter: 'hob',
    light: { par: 40, hours: 8 },
    co2: 0.8,
    doser: null,
    ato: false,
    plants: [
      { species: 'monte_carlo', count: 6, size: PLANTING_SIZE },
      { species: 'java_fern', count: 2, size: PLANTING_SIZE },
      { species: 'anubias', count: 2, size: PLANTING_SIZE },
    ],
    fish: [
      { species: 'neon_tetra', count: 8, sex: 'female' },
      { species: 'guppy', count: 4, sex: 'male' },
      { species: 'corydoras', count: 4, sex: 'female' },
    ],
    colonies: [{ species: 'pest_snail', count: 10 }],
    cycled: true,
    schedule: [
      weekly({ type: 'waterChange', amount: 0.4 }),
      weekly({ type: 'scrubAlgae' }),
      daily({ type: 'topOff' }),
      daily({ type: 'feed', shareOfStock: 3 * FEED_SHARE_OF_STOCK }),
      dose(2),
      ...trim,
    ],
    bands: {
      pest_snail_mass: { green: [0.2, 20], amber: [0.05, 50], why: 'overfeeding is what a snail boom is made of: tens within months, and hundreds past them' },
    },
  },
  shrimpTank('shrimp-tank', '10 gal planted nano, twenty cherry shrimp and no fish', [], {
    green: [0.15, 5],
    amber: [0.05, 10],
    why: 'cherry shrimp with nothing to eat them breed until the tank is full of them',
  }),
  shrimpTank('shrimp-fish', 'the shrimp tank with six neon tetras in it', [{ species: 'neon_tetra', count: 6, sex: 'female' }], {
    green: [0.02, 0.5],
    amber: [0.01, 1],
    why: 'neons pick off most shrimplets, so the colony stays small',
  }),
];

export function findSetup(name: string): Setup {
  const setup = SETUPS.find((s) => s.name === name);
  if (setup === undefined) {
    throw new Error(`Unknown setup "${name}". Known: ${SETUPS.map((s) => s.name).join(', ')}`);
  }
  return setup;
}
