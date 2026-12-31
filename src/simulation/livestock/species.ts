import type { DebParams } from '../systems/deb.js';
import { livestockDefaults, type Toxin, type ToxinVector } from '../config/livestock.js';
import { coldEdge, heatEdge, toxinEdgeFromLC50, type ThermalFigure } from './lethal.js';
import { HOURS_PER_DAY } from '../core/clock.js';
import { bandThermal, thermalPace, type ThermalPace, type ThermalParams } from '../core/kinetics.js';
import {
  fromAmP,
  impliedFigures,
  incubationDays,
  proxyEntry,
  readEntry,
  readShaped,
  type AmpEntry,
  type AmpReading,
  type HobbyFigures,
  type LifeHistory,
} from './amp.js';
import { Betta_splendens } from './amp/entries/Betta_splendens.js';
import { Corydoras_aeneus } from './amp/entries/Corydoras_aeneus.js';
import { Danio_rerio } from './amp/entries/Danio_rerio.js';
import { Poecilia_reticulata } from './amp/entries/Poecilia_reticulata.js';
import { Pterophyllum_scalare } from './amp/entries/Pterophyllum_scalare.js';

/**
 * Fish species types.
 */
export type FishSpecies =
  | 'neon_tetra'
  | 'betta'
  | 'guppy'
  | 'angelfish'
  | 'corydoras';

/**
 * Fish sex for reproduction.
 */
export const FISH_SEXES = ['male', 'female'] as const;
export type FishSex = (typeof FISH_SEXES)[number];

/** How far a fish has grown, as the keeper words it: fry while small, juvenile until puberty, adult from it. */
export type FishLifeStage = 'fry' | 'juvenile' | 'adult';

/** How a species reproduces: a livebearer carries its clutch, every other mode lays it. */
export type BreedingMode =
  | 'livebearer'
  | 'egg-scatterer'
  | 'egg-depositor'
  | 'substrate-spawner'
  | 'bubble-nester';

/** How a species breeds; what an egg costs and how long it takes come from its energy budget. */
export type FishBreedingData = {
  /** Share of the tank's egg predation that reaches its clutch: 1 scattered in the open, less out of reach or behind a guard, 0 carried. */
  clutchExposure: number;
  /** Which parents stay to guard a laid clutch; absent where they leave it, and eat it with the rest. */
  guards?: readonly FishSex[];
  /** The male's share of an egg's cost, paid from his own brood buffer for every egg he fathers. */
  maleShare: number;
  /** Rate, per hour at 20 °C, a female resorbs the eggs she has not laid at; `femaleBufferTurnover` where left out. */
  roeTurnover?: number;
} & (
  | { mode: 'livebearer' }
  | {
      mode: Exclude<BreedingMode, 'livebearer'>;
      /** The least her buffer holds before she spawns: the hobby figure. */
      clutchSize: number;
    }
);

/**
 * Where a species' energy budget comes from: its Add-my-Pet entry used as it stands, a hobby adult length setting its
 * shape where the entry was fitted without length data; or, where no entry fits measured fish of its kind, a base entry
 * rescaled to figures known for them, their ages read at the species' mid-range temperature.
 */
export type SpeciesBudget =
  | { kind: 'entry'; entry: AmpEntry; shape?: Pick<HobbyFigures, 'adultLengthCm'> }
  | { kind: 'proxy'; base: AmpEntry; figures: Omit<HobbyFigures, 'temperatureC'> };

/** What an animal is, a fish or a colony: the water it is kept in and the budget it runs on. */
export interface AnimalTraits {
  /** Display name */
  name: string;
  /** Hardiness factor 0-1 (higher = more tolerant of stressors) */
  hardiness: number;
  /** Preferred temperature range [min, max] in °C: what its thermal performance curve is drawn on */
  temperatureRange: [number, number];
  /** Where cold and heat themselves start to injure it, °C, each at or outside its preferred range */
  thermalEdges: readonly [cold: number, heat: number];
  /** pH range [min, max] tank-bred stock is kept in without harm; set by hand from what the hobby keeps them at */
  phRange: [number, number];
  /** Preferred general hardness range [min, max] in dGH */
  ghRange: [number, number];
  /** Maximum tolerable circulation in tank volumes per hour */
  maxTurnover: number;
  /** Calcite saturation under which its shell wears; absent where it has none. */
  shellEdge?: number;
  /** Where a toxin starts to harm it, ppm before hardiness, for each it stands less of than fish do. */
  toxinEdges?: Partial<ToxinVector>;
  /** How many times as hard as a fish it takes water softer than its GH range; 1 where left out. */
  softWaterSensitivity?: number;
  budget: SpeciesBudget;
}

/**
 * Fish species characteristics.
 */
export interface FishSpeciesData extends AnimalTraits {
  /** The longest prey its mouth has room for, as a share of its own length. */
  gape: number;
  /** Reproduction parameters */
  breeding: FishBreedingData;
}

/**
 * A species' own edges, read from the 96-hour LC50s published for it or for
 * its nearest kin: free NH₃ and nitrite as the water carries them, ppm. Left
 * out, a species stands on the table's edge and so on the cardinal tetra's.
 */
const fromLC50 = (hardiness: number, lc50: Partial<ToxinVector>): Partial<ToxinVector> =>
  Object.fromEntries(
    Object.entries(lc50).map(([toxin, level]) => [
      toxin,
      toxinEdgeFromLC50(level, hardiness, livestockDefaults[`${toxin as Toxin}StressSeverity`]),
    ])
  );

/** A species' own thermal edges, read from the lethal temperatures published for it or for its nearest kin. */
export const fromLethal = ({ cold, heat }: { cold: ThermalFigure; heat: ThermalFigure }): readonly [number, number] => [
  coldEdge(cold, livestockDefaults.coldStressSeverity),
  heatEdge(heat, livestockDefaults.heatStressSeverity),
];

/** °C past a neon's hand-set band that the cardinal tetra's LT50s, as read below, stand: how far past its own a species without a figure is given. */
export const LETHAL_PAST_BAND = { cold: 1.4, heat: 6.7 } as const;

/**
 * Species catalog with characteristics for each fish type.
 *
 * Piscivores swallow prey up to 32–46 % of their length. At 45 % a 30 mm guppy
 * takes a 7 mm fry some twenty times as easily as a 12 mm one, near the halving
 * for every millimetre Barlow (1992) read guppies by, and what no better figure
 * is known for stands there. An angelfish's mouth is small for its tall body and
 * a corydoras's for its long one: both are set by hand, the first where a grown
 * one takes a small neon and leaves a grown guppy. A neon's stands at the low end
 * of the range, where a grown cherry shrimp is left alone, as keepers find.
 */
export const FISH_SPECIES_DATA: Record<FishSpecies, FishSpeciesData> = {
  neon_tetra: {
    name: 'Neon Tetra',
    hardiness: 0.5,
    temperatureRange: [21, 27],
    // Its congener the cardinal tetra's, held 96 h from 25 °C (Oliveira et al.,
    // Acta Amazonica 38:773, 2008). The heat is the 33.7 of its results and Table
    // 3, the fitted LT50 beside the 19.6; the abstract says 33.3, and the deaths in
    // Table 2, 25 % at 31 and 63 % at 33, put half nearer 32.3. LETHAL_PAST_BAND
    // is measured to it, so the heat of the betta and both snails rides on it.
    thermalEdges: fromLethal({ cold: { held: 19.6 }, heat: { held: 33.7 } }),
    phRange: [5.0, 8.0],
    ghRange: [1, 12],
    maxTurnover: 10, // Slow tributaries, but fine on a community canister
    gape: 0.32,
    // Egg-scatterer: sheds adhesive eggs over plants and leaves them to be eaten.
    breeding: {
      mode: 'egg-scatterer',
      clutchExposure: 1,
      maleShare: 0.2,
      // Leaves one with no mate the 15 % of her weight in roe a zebrafish
      // carries (Forbes et al., 2010, in its entry), on the eggs its budget makes.
      roeTurnover: 0.006,
      clutchSize: 80,
    },
    // Its own entry is guesses about a fish of 0.2 g; the zebrafish, the nearest
    // small schooling fish grown and weighed for its entry, stands in. Neons of
    // 0.27 g fed flake for 12 weeks at 25 °C came to 0.34–0.38, the largest
    // near 0.5 (Kasprzak et al., Animals 11:3520, 2021), which FishBase's
    // length–weight makes 3.4 cm. Maturity is the early end of the 5–6 months of
    // Chapman et al. (1998), as others quote them: at it these grow as the trial's
    // did and breathe within a zebrafish's range, and at the hobby's 12 weeks past it.
    budget: {
      kind: 'proxy',
      base: Danio_rerio,
      figures: { adultLengthCm: 3.4, adultMassGrams: 0.5, maturityAgeDays: 150, lifespanDays: 2190 },
    },
  },
  betta: {
    name: 'Betta',
    hardiness: 0.6,
    temperatureRange: [24, 30],
    // Its own in the cold: down a degree a day from 20.5 °C it loses its balance
    // at 10.0 (Leggatt et al., Can. J. Zool. 103:1, 2025). No anabantoid figure
    // for heat could be opened.
    thermalEdges: fromLethal({ cold: { ramped: 10 }, heat: { held: 30 + LETHAL_PAST_BAND.heat } }),
    phRange: [6.0, 8.0],
    ghRange: [3, 15],
    maxTurnover: 5, // Still blackwater, long fins - a sponge filter and no more
    gape: 0.45,
    // Bubble-nester: the male builds the nest and guards the eggs, so he
    // pays most of the brood and few are eaten.
    breeding: {
      mode: 'bubble-nester',
      // Hand-set, for every fish but him: eggs in foam at the surface, behind a guard, are found less often.
      clutchExposure: 0.3,
      guards: ['male'],
      maleShare: 0.6,
      clutchSize: 150,
    },
    // The entry predicts a 147 g adult against the 4.7 g it was given, so
    // its rates carry a body sized by the keeper.
    budget: {
      kind: 'proxy',
      base: Betta_splendens,
      figures: { adultLengthCm: 5.5, adultMassGrams: 3, maturityAgeDays: 120, lifespanDays: 1095 },
    },
  },
  guppy: {
    name: 'Guppy',
    hardiness: 0.8,
    temperatureRange: [18, 30],
    // Its own. The heat is a 50 % limit: an upper incipient lethal temperature
    // "slightly above 32 °C" (Gibson, Can. J. Zool. 32:393, 1954, of which only
    // the abstract could be read), taken as 32.5. The cold is a summary's
    // sentence, no trial's: the US Fish and Wildlife Service's 2026 risk summary
    // quotes Jordan (2018) that it cannot tolerate water under 15.
    thermalEdges: fromLethal({ cold: { lives: 15 }, heat: { lives: 32.5 } }),
    phRange: [6.8, 8.5],
    ghRange: [6, 25],
    maxTurnover: 13, // Hardy, tolerates a lot
    // Its own: 1.17 ppm free NH₃ (42.45 total) in Forneck et al., Acta Biol.
    // Colomb. 28:57, 2023; 30.2 ppm NO₂⁻ at 19 ppm chloride in Doleželová et
    // al., Acta Vet. Brno 80:309, 2011. The shared anchor's 1.1 ppm is a
    // chloride-poor figure and the engine carries no chloride, so part of the
    // gap between a guppy and a neon in one tank may be water, not species.
    toxinEdges: fromLC50(0.8, { ammonia: 1.17, nitrite: 30.2 }),
    gape: 0.45,
    // Livebearer: the female carries the clutch through its gestation, out
    // of reach, and drops free-swimming fry.
    breeding: {
      mode: 'livebearer',
      clutchExposure: 0,
      maleShare: 0.2,
    },
    budget: { kind: 'entry', entry: Poecilia_reticulata },
  },
  angelfish: {
    name: 'Angelfish',
    hardiness: 0.4,
    temperatureRange: [24, 30],
    // Its own: moved a degree a day from 27 °C, juveniles died from 14 down to
    // 12, and from 38 up to 40 (Ikeda et al., Arq. Bras. Med. Vet. Zootec. 63:670,
    // 2011).
    thermalEdges: fromLethal({ cold: { ramped: 13 }, heat: { ramped: 39 } }),
    phRange: [6.0, 8.0],
    ghRange: [3, 15],
    maxTurnover: 10, // Tall body catches current, but its canonical home is a big canister tank
    // Nearest kin: the two cichlids of Souza-Bastos et al. (Hydrobiologia
    // 789:143, 2017) run 0.050 mM NH₃ (Apistogramma agassizii) and 0.103
    // (Astronotus ocellatus); their geometric mean, 0.0718 mM, is 1.22 ppm.
    // The same study reads the cardinal tetra at 0.019 mM, 0.32 ppm, close to
    // the anchor's own 0.36.
    toxinEdges: fromLC50(0.4, { ammonia: 1.22 }),
    gape: 0.25,
    // Substrate-spawner: a pair cleans a leaf and fans and guards the eggs together.
    breeding: {
      mode: 'substrate-spawner',
      clutchExposure: 0.5,
      guards: ['male', 'female'],
      maleShare: 0.5,
      clutchSize: 300,
    },
    // The entry was fitted without length data; its own shape makes a 35 cm fish.
    budget: { kind: 'entry', entry: Pterophyllum_scalare, shape: { adultLengthCm: 15 } },
  },
  corydoras: {
    name: 'Corydoras',
    hardiness: 0.7,
    temperatureRange: [22, 26],
    // C. aeneus loses its balance at 12.7 °C, down a degree a day (Leggatt et
    // al., Can. J. Zool. 103:1, 2025). The heat is its congener C. paleatus's
    // chronic lethal maximum (Conte et al., J. Therm. Biol. 115:103616, 2023):
    // the description of its data names no pace, and a degree a day is assumed.
    thermalEdges: fromLethal({ cold: { ramped: 12.7 }, heat: { ramped: 34.9 } }),
    phRange: [6.0, 8.0],
    ghRange: [2, 15],
    maxTurnover: 15, // Bottom dweller, appreciates current
    // Its own genus: Corydoras schwartzi was the most ammonia-tolerant of the
    // eleven in Souza-Bastos et al. (Hydrobiologia 789:143, 2017) at 0.146 mM
    // NH₃, 2.49 ppm, with the air it gulps left to it — shut off from the
    // surface it stands half that.
    toxinEdges: fromLC50(0.7, { ammonia: 2.49 }),
    gape: 0.2,
    // Egg-depositor: presses eggs high onto the glass, and leaves them.
    breeding: {
      mode: 'egg-depositor',
      // Hand-set: eggs stuck on glass and leaves are found less often by any fish.
      clutchExposure: 0.3,
      maleShare: 0.2,
      clutchSize: 20,
    },
    budget: { kind: 'entry', entry: Corydoras_aeneus },
  },
};

function readBudget(budget: SpeciesBudget, temperatureC: number): AmpReading {
  if (budget.kind === 'entry') {
    return budget.shape ? readShaped(budget.entry, budget.shape) : readEntry(budget.entry.parameters);
  }
  return readEntry(proxyEntry(budget.base.parameters, { ...budget.figures, temperatureC }));
}

/** A species' budget and thermal curve as the engine runs them, and what they imply. */
export interface AnimalReading {
  deb: DebParams;
  thermal: ThermalParams;
  female: LifeHistory;
  incubationDays: number;
}

/** °C at the middle of the species' preferred range: where its hobby figures are read and its shop raises it. */
export const midRangeTemperature = (species: FishSpecies): number => bandMiddle(FISH_SPECIES_DATA[species]);

export const bandMiddle = ({ temperatureRange: [low, high] }: Pick<AnimalTraits, 'temperatureRange'>): number => (low + high) / 2;

export function readAnimal(traits: Pick<AnimalTraits, 'temperatureRange' | 'budget'>): AnimalReading {
  const midRange = bandMiddle(traits);
  const reading = readBudget(traits.budget, midRange);
  return {
    deb: fromAmP(reading),
    thermal: bandThermal(reading.T_A, traits.temperatureRange),
    female: impliedFigures(reading, midRange),
    incubationDays: incubationDays(reading),
  };
}

const readings: Partial<Record<FishSpecies, AnimalReading>> = {};

const readingOf = (species: FishSpecies): AnimalReading => (readings[species] ??= readAnimal(FISH_SPECIES_DATA[species]));

export const debParams = (species: FishSpecies): Readonly<DebParams> => readingOf(species).deb;

/** The paces water at `temperatureC` sets the species, on its entry's T_A and its preferred range. */
export const speciesPace = (species: FishSpecies, temperatureC: number): ThermalPace =>
  thermalPace(temperatureC, readingOf(species).thermal);

/** Grams a female weighs grown on unlimited food. */
export const grownMass = (species: FishSpecies): number => readingOf(species).female.adultMassGrams;

/** Physical length, cm, a female reaches grown on unlimited food. */
export const grownLength = (species: FishSpecies): number => readingOf(species).female.adultLengthCm;

/** Ticks from hatching until a female fed without limit in mid-range water first breeds. */
export const maturityAge = (species: FishSpecies): number => HOURS_PER_DAY * readingOf(species).female.maturityAgeDays;

/** Ticks from hatching by which half a cohort fed without limit in mid-range water has died of wear. */
export const lifespan = (species: FishSpecies): number => HOURS_PER_DAY * readingOf(species).female.lifespanDays;

/** Ticks from laying to hatching at a supply pace of 1. */
export const incubation = (species: FishSpecies): number => HOURS_PER_DAY * readingOf(species).incubationDays;
