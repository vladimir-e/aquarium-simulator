import { HOURS_PER_DAY, unmoved, type Acted, type Fault, type SimulationState } from '../../simulation/index.js';
import { doChore, type DatedFault, type Keeper, type Schedule } from '../../keeper/index.js';
import {
  COMMUNITY,
  HIGH_TECH,
  LOW_TECH_PLANTED,
  NANO_SHRIMP,
  PRESETS,
  emptyTank,
  feed,
  type Grown,
  type Recipe,
} from '../../presets/authoring.js';
import { openGrown } from '../presets/cache.js';
import { PRESET_BANDS } from './preset-bands.js';
import type { BandOverrides } from './readings.js';
import {
  BETTA_NANO,
  COLD,
  GUPPY_PAIR,
  HOT,
  LOW_FLOW,
  NEON_PAIR,
  OLD_TANK,
  SHRIMP_FISH,
  SNAIL_BOOM,
  SWORD_GRAVEL,
} from './recipes.js';

/** A grown tank, who looks after it through the run, and what its readings are held to. */
export interface Setup {
  name: string;
  about: string;
  recipe: Recipe;
  /** Its days are the run's: day 1 is the first after the tank is opened, and a routine kept up from before then starts on one gone by. */
  keeper: Keeper;
  /** Opened on day 1 of its life instead of its age, everything ever put in it there at once. */
  uncycled?: boolean;
  /** What befalls the tank as it is opened, that no keeper does. */
  befalls?: (opened: SimulationState) => Acted;
  bands?: BandOverrides;
}

const STOCKING = new Set(['addPlant', 'addFish', 'addColony']);

/** The entries of a life that put something living in the tank. */
export const stockingOf = ({ life }: Recipe): Recipe['life'] => life.filter(({ action }) => STOCKING.has(action.type));

/** What was asked past a bound of a tank standing at this tick, as of the hour it goes into. */
const datedIn = ({ tick }: SimulationState, faults: readonly Fault[]): DatedFault[] => faults.map((fault) => ({ ...fault, tick: tick + 1 }));

/** The tank new, with everything its life ever puts in it there at once. */
const stockedAtOnce = (recipe: Recipe): Grown =>
  stockingOf(recipe).reduce<Grown>(
    ({ state, refusals, faults }, { action }) => {
      const done = doChore(state, action);
      return {
        state: done.state,
        refusals: done.outcome === 'refused' ? [...refusals, { tick: 0, type: action.type, message: done.message }] : refusals,
        faults: [...faults, ...datedIn(state, done.faults)],
      };
    },
    { state: emptyTank(recipe), refusals: [], faults: [] }
  );

export function openTank({ recipe, uncycled, befalls = unmoved }: Setup): Grown {
  const grown = uncycled ? stockedAtOnce(recipe) : openGrown(recipe);
  const { state, faults } = befalls(grown.state);
  return { ...grown, state, faults: [...grown.faults, ...datedIn(grown.state, faults)] };
}

const shifted = (schedule: Schedule, days: number): Schedule =>
  schedule.map((entry) => {
    if ('on' in entry) return { ...entry, on: entry.on + days };
    const { from = 1, until } = entry;
    return { ...entry, from: from + days, ...(until !== undefined && { until: until + days }) };
  });

/** The setup's keeper with the days of the run counted on the clock of the tank it opens. */
export const keeperOf = ({ keeper }: Setup, { tick }: SimulationState): Keeper => ({
  ...keeper,
  schedule: shifted(keeper.schedule, tick / HOURS_PER_DAY),
});

/** A recipe's tank, kept on by the keeper its recipe hands it over with. */
export const setup = (name: string, about: string, recipe: Recipe, bands?: BandOverrides): Setup => ({
  name,
  about,
  recipe,
  keeper: { ...recipe.keeper, schedule: shifted(recipe.keeper.schedule, -recipe.age) },
  bands,
});

/** The setup fed so many times what its keeper feeds it. */
export const overfed = (times: number, { keeper, ...rest }: Setup): Setup => ({
  ...rest,
  keeper: {
    ...keeper,
    schedule: keeper.schedule.map((entry) => ('pinches' in entry.action ? feed(times * entry.action.pinches) : entry)),
  },
});

export const SETUPS: Setup[] = [
  setup('nano', '5 gal nano, one betta over a few epiphytes', BETTA_NANO),
  setup('low-tech', '20 gal low-tech planted, tetras and cories', LOW_TECH_PLANTED, PRESET_BANDS['low-tech-planted']),
  setup('high-tech', '40 gal high-tech planted, CO₂ and daily dosing', HIGH_TECH, PRESET_BANDS['high-tech']),
  setup('community', '75 gal community, angelfish over schooling fish, a few easy plants', COMMUNITY, PRESET_BANDS.community),
  setup(
    'sword-gravel',
    '20 gal gravel, swords that go untabbed for their first months and are tabbed monthly from here, nerites on the glass',
    SWORD_GRAVEL,
    {
      nerite_mass: {
        green: [1, 8],
        amber: [0.4, 12],
        why: 'four nerites live a year or two and none hatches in fresh water: they thin out one by one, and are not gone in months',
      },
    }
  ),
  setup('low-flow', '30 gal fish-only on a single sponge filter', LOW_FLOW),
  setup('cold', '20 gal unheated in a 68 °F room, guppies and easy plants', COLD, {
    temp: { green: [62, 76], amber: [56, 80], why: 'unheated: room temperature is the point' },
  }),
  setup('hot', '20 gal planted community in a 90 °F room, no chiller', HOT, {
    temp: { green: [86, 94], amber: [82, 98], why: 'a hot room and no chiller: the heat is the point' },
    fish: { green: [0.2, 1], amber: [0.1, 1], why: 'weeks at 90 °F take the cool-water fish and leave the hardiest' },
    fish_health: { green: [40, Infinity], amber: [20, Infinity], why: 'past their heat edge fish are injured, and short of it they starve with food before them' },
    fish_reserve: { green: [15, Infinity], amber: [5, Infinity], why: 'upkeep outruns what a cooked fish can eat' },
    plants_died: { green: [0.3, Infinity], amber: [0.1, Infinity], why: 'a carpet melts in hot water; a fern hangs on' },
    plant_size: { green: [0.3, Infinity], amber: [0.1, Infinity], why: 'the same, by tissue' },
    plant_cond: { green: [30, Infinity], amber: [15, Infinity], why: 'a melting carpet drags the mean down until it is gone' },
  }),
  setup(
    'old-tank',
    '40 gal on soft tap water, topped off daily and changed 10 % a month from here: the buffer runs out inside a year — run --days=300',
    OLD_TANK,
    {
      ph: { green: [4.8, 8], amber: [4.3, 8.5], why: 'with its KH spent the tank ends acid: the collapse is the point' },
      kh: { green: [-0.3, 12], amber: [-1, 18], why: 'the buffer runs out inside the year, the acid past it all but nothing' },
      tan: { green: [0, 10], amber: [0, 20], why: 'acid water starves the cycle, and what it leaves stands as harmless ammonium' },
      no3: { green: [0, 150], amber: [0, 250], why: 'a tenth changed a month lets a year of nitrate stand' },
      po4: { green: [0, 15], amber: [0, 25], why: 'and the tenth of it in phosphate that the same food brings' },
      fish: { green: [0.6, 1], amber: [0.3, 1], why: 'an old tank loses the fish that cannot take acid and keeps the ones that can' },
      fish_health: { green: [50, Infinity], amber: [30, Infinity], why: 'acid past their range wears on the fish that hold on' },
    }
  ),
  setup('guppy-pair', '30 gal, a guppy pair left to breed', GUPPY_PAIR, {
    fish: [
      { until: 30, green: [1, 75], amber: [0.5, 150], why: 'she carries her first brood for a month' },
      {
        green: [5, 75],
        amber: [2, 150],
        why: 'a guppy pair left to breed fills a 30 gal with tens of fish within months, the adults eating most fry; one that has not doubled is not breeding',
      },
    ],
  }),
  setup('neon-pair', '30 gal, a neon tetra pair left to breed', NEON_PAIR, {
    fish: {
      green: [1, 20],
      amber: [0.5, 50],
      why: 'a neon pair left to breed scatters eggs the adults mostly eat, adding a few fry at most',
    },
  }),
  overfed(
    3,
    setup(
      'snail-boom',
      '20 gal of small fish fed three pinches a day, ten bladder snails just in — --feed=1x is one',
      SNAIL_BOOM,
      {
        pest_snail_mass: {
          green: [0.2, 20],
          amber: [0.05, 50],
          why: 'overfeeding is what a snail boom is made of: tens within months, and hundreds past them',
        },
      }
    )
  ),
  setup('shrimp-tank', '10 gal nano on wood and epiphytes, cherry shrimp and no fish', NANO_SHRIMP, PRESET_BANDS['nano-shrimp']),
  setup('shrimp-fish', 'the shrimp tank with six neon tetras just in', SHRIMP_FISH, {
    cherry_shrimp_mass: [
      { until: 30, green: [0.02, 1.5], amber: [0.01, 2], why: 'the neons have only just gone in with a colony bred without fish' },
      {
        green: [0.02, 0.5],
        amber: [0.01, 1],
        why: 'neons eat the young and never the grown, and hold the colony well under what it reaches without fish',
      },
    ],
  }),
];

/** Every preset under the keeper it is handed over with: what `npm run validate` holds to its bands. */
export const PRESET_SETUPS: Setup[] = PRESETS.map((preset) => setup(preset.id, preset.blurb, preset, PRESET_BANDS[preset.id]));

/** The table's setups that open no preset. */
export const SCENARIO_SETUPS: Setup[] = SETUPS.filter(({ recipe }) => !PRESETS.some((preset) => preset === recipe));

/** A setup of the table's own, or a preset by its id. */
export function findSetup(name: string): Setup {
  const known = [...SETUPS, ...PRESET_SETUPS];
  const setup = known.find((s) => s.name === name);
  if (setup === undefined) {
    throw new Error(`Unknown setup "${name}". Known: ${[...new Set(known.map((s) => s.name))].join(', ')}`);
  }
  return setup;
}
