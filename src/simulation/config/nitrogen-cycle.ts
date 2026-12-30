/**
 * Nitrogen cycle system tunable configuration.
 *
 * **A bacteria unit is 10⁶ cells.** Populations, the surface ceiling, the
 * seeding rate and the throughput rate are all quoted in those units, which is
 * what makes `bacteriaPerCm2` a biofilm density you can look up rather than
 * an arbitrary score. See `bacteriaPerCm2` below for the pin.
 *
 * Four of the rates below, the throughput and each kind's growth, are Monod
 * maxima read at {@link AIR_SATURATED_O2} rather than figures a culture would hand
 * you. The docs portal, Water & gases § The tick's carbon–oxygen budget
 * carries the rule and which constants in the engine follow it.
 */

import { bandThermal, monodFactor, type ThermalParams } from '../core/kinetics.js';
import { MW_HNO2, MW_N, MW_NH3, MW_NO2, NH3_TO_NO2_MASS_RATIO } from '../core/chemistry.js';
import type { Film } from '../core/film.js';
import { calculateO2Saturation } from '../core/gases.js';

/**
 * Dissolved O2 in air-saturated freshwater at 25 °C, 8.26 mg/L — the water the
 * cultures below were measured in, and close to what a healthy tank holds.
 */
export const AIR_SATURATED_O2 = calculateO2Saturation(25);

const NITROSOMONAS_OXYGEN_HALF_SATURATION = 0.3;
const COMAMMOX_OXYGEN_HALF_SATURATION = 0.1;
const NOB_OXYGEN_HALF_SATURATION = 0.54;

/** Maintenance decay, per hour at 20 °C: see `bacteriaDeathRate`. */
const AEROBIC_DECAY = 0.08 / 24;

/**
 * The most a nitrifier grows an hour at 20 °C off the hours it doubles in there.
 * A culture doubles on its growth less its decay, in water that already costs it
 * a little oxygen, so the decay goes back on and the oxygen term comes out.
 */
const growthDoublingIn = (hours: number, oxygenHalfSaturation: number): number =>
  (Math.LN2 / hours + AEROBIC_DECAY) / monodFactor(AIR_SATURATED_O2, oxygenHalfSaturation);

const NITROSOMONAS_GROWTH = growthDoublingIn(22, NITROSOMONAS_OXYGEN_HALF_SATURATION);
const COMAMMOX_GROWTH = growthDoublingIn(63, COMAMMOX_OXYGEN_HALF_SATURATION);

/**
 * An atom of nitrogen for an atom with a comammox cell, in the air-saturated water
 * both are quoted in: the mass NH₃ gains on its way to NO₂⁻, their own oxygen terms out.
 */
const NOB_THROUGHPUT =
  (NH3_TO_NO2_MASS_RATIO * monodFactor(AIR_SATURATED_O2, COMAMMOX_OXYGEN_HALF_SATURATION)) /
  monodFactor(AIR_SATURATED_O2, NOB_OXYGEN_HALF_SATURATION);

/**
 * Every nitrifier's curve. T_A is a rate 2.5 times as fast at 30 °C as at 20, the
 * middle of the 2–3 measured for Nitrosomonas and Nitrospira; the optimum falls
 * just under 32 °C and nearly nothing is left by 38.
 */
export const NITRIFIER_THERMAL: ThermalParams = bandThermal(8140, [10, 32]);

/** What sets one kind of nitrifier apart from another. */
export interface NitrifierTraits {
  /** Growth per tick at full utilization and 20 °C */
  growthRate: number;
  /** Its substrate, ppm, at which it oxidises and grows at half rate: free NH₃, or NO₂⁻ for the nitrite oxidisers */
  halfSaturation: number;
  /** Dissolved O2 (mg/L) at which it does both at half rate */
  oxygenHalfSaturation: number;
  /** pH at which it keeps half its pace */
  acidHalfPh: number;
  /** HNO₂, ppm, that halves what it oxidises */
  nitrousAcidInhibition: number;
  /** HNO₂, ppm, that halves its growth; the same where absent */
  nitrousAcidGrowthInhibition?: number;
  /** Free NH₃, ppm, that does; none where absent */
  ammoniaInhibition?: number;
  /** mg of its substrate one of its cells puts through at full pace, on `bacteriaProcessingRate` */
  throughput: number;
  /** What it carries on to nitrate itself, as a share of the nitrogen it oxidises at full pace; none where absent */
  nitriteShare?: number;
  /** Nitrite, ppm as NO₂⁻, at which it carries that on at half rate */
  nitriteHalfSaturation?: number;
}

type Having<K extends keyof NitrifierTraits> = NitrifierTraits & Required<Pick<NitrifierTraits, K>>;

/** The film is the boundary layer over the glass and hardscape. */
export interface NitrogenCycleConfig extends Film {
  /** mg NH₃ processed per bacteria unit per tick at 20 °C */
  bacteriaProcessingRate: number;
  /** Bacteria units reaching the tank per litre of water per tick, each kind */
  seedingRate: number;
  /** Max bacteria units per cm² surface, each guild */
  bacteriaPerCm2: number;
  /** Fraction of bacteria that die per tick at 20 °C, with oxygen to breathe */
  bacteriaDeathRate: number;
  /** Fraction of bacteria that die per tick at 20 °C with none */
  anoxicDeathRate: number;
  /** Fraction of bacteria a tick sheds into the water under the hardest shear, to settle where there is room */
  detachmentRate: number;
  /** Dissolved O2 (mg/L) at which death stands halfway between the two */
  survivalOxygenHalfSaturation: number;
  /** mg of O2 that burning one bacteria unit's biomass takes */
  bacteriaOxygenDemand: number;
  /** Water the bed trades with the tank through its top, cm/h of floor */
  porewaterExchange: number;
  /** How steeply a nitrifier loses its pace under its half-pace pH: powers of ten a pH unit */
  acidSlope: number;
  /** The ammonia oxidisers that hand every milligram of nitrite on */
  nitrosomonas: Having<'nitrousAcidGrowthInhibition'>;
  /** The ammonia oxidisers that finish most of their own */
  comammox: Having<'nitrousAcidGrowthInhibition' | 'nitriteShare' | 'nitriteHalfSaturation'>;
  /** The nitrite oxidisers */
  nob: Having<'ammoniaInhibition'>;
}

export const nitrogenCycleDefaults: NitrogenCycleConfig = {
  // mg NH₃ one bacteria unit (10⁶ cells) oxidises per tick at a `throughput` of 1,
  // a comammox cell's: 1.25×10⁻¹³ g/cell/h in air-saturated water at 20 °C. No
  // comammox figure stands behind it. Nitrosomonas are the kind measured per cell,
  // at 10⁻¹⁴–10⁻¹³, and theirs here works at 3×10⁻¹³, three times the top of that.
  bacteriaProcessingRate: 0.000125 / monodFactor(AIR_SATURATED_O2, COMAMMOX_OXYGEN_HALF_SATURATION),
  // Nitrifiers settling out of the fill water and the air: 100 cells per litre
  // an hour. See `calculateSeeding` for why it is counted in litres.
  //
  // Everything after the first cells is doublings, so this is the clock, and
  // the one constant here read off the cycling timeline rather than pinned to a
  // measurement.
  seedingRate: 0.0001,
  // Carrying capacity in 10⁶ cells per cm² of biofilm — 10⁷ cells/cm², mid-range
  // for mature nitrifying media. The kinds of one guild share it.
  //
  // This constant is the units convention rather than a fitted value. The three
  // constants above and here — throughput R, ceiling density K, seeding rate s —
  // carry an exact gauge symmetry with the biomass demand D: (R → αR, K → K/α,
  // s → s/α, D → αD) produces identical trajectories, because a population only
  // ever enters the model multiplied by R or D or divided by K. Four numbers,
  // three physical degrees of freedom. Pinning K to a real biofilm density spends the spare
  // one on meaning, and gives the literature cross-check on R something to
  // check against.
  bacteriaPerCm2: 10,
  // Maintenance loss, charged fed or not: 0.08 a day, what Salem et al. (2006)
  // measured in an enriched nitrifying culture. Every kind takes it; we have no
  // measurement of the ammonia oxidisers' own. Mixed activated sludge loses
  // 0.15–0.28, part of it to grazers, and grows faster to match, so a rate from
  // there belongs with a growth rate from there.
  bacteriaDeathRate: AEROBIC_DECAY,
  // 0.06 a day, from the same culture without oxygen. Every measurement has
  // nitrifiers decaying more slowly there than in air: sludge at half the pace or
  // less, and Manser et al. (2006) too little to detect.
  anoxicDeathRate: 0.06 / 24,
  // Hand-set at 3 % a day, the middle of the 0.01–0.1 /day biofilms are seen to
  // detach at, where the water passes fastest. The current shears cells off, so
  // it slackens with the flow, to none in still media, and warmth does not pace it.
  detachmentRate: 0.03 / 24,
  // Staying alive takes far less oxygen than growing does: 0.3 µM, the order of
  // a terminal oxidase's affinity, ten times under the lowest growth constant below.
  // A tank short of air slows its colony long before it kills any of it.
  survivalOxygenHalfSaturation: 0.01,
  // Maintenance decay in oxygen is the cells burning themselves, so it breathes
  // what their biomass takes to oxidise. Hand-set at 0.7 pg of O₂ a cell, half a
  // picogram of dry mass at 1.42 mg/mg; the 0.39 g of protein comammox make per mol
  // of N (Kits et al., 2017) and the 0.06 g COD per g wastewater models give NOB,
  // over the units each guild makes per mg of N here, come to 0.57 and 0.40.
  bacteriaOxygenDemand: 0.0007,
  // Film theory, k = D/δ: a millimetre of still water over a surface and a tenth
  // of it in a brisk current pass 0.7 to 7 cm/h.
  stillFilm: 0.1,
  briskFilm: 0.01,
  briskTurnover: 10,
  // Hand-set, the middle of 0.1–0.3 cm/h for a shallow bed.
  porewaterExchange: 0.2,
  // Hand-set: a tenth of the pace left half a unit under the half-pace pH, about how
  // fast the growth of two comammox enrichments falls between pH 7 and 6.
  acidSlope: 2,
  // The portal's kinds table names each trait's source; what is said here is how
  // far it stands from one. Growth is per capita at full utilization, off a
  // saturated doubling time.
  nitrosomonas: {
    growthRate: NITROSOMONAS_GROWTH,
    // Our fit to points read off a replotted figure of G5-7's growth. Oxidation in
    // the lineage half-saturates between 0.5 µM and 4.4; growth decides a contest.
    halfSaturation: (0.34 * MW_NH3) / 1000,
    // As many cells to a milligram of nitrogen as comammox make, so a cell that
    // grows faster oxidises as much faster.
    throughput: NITROSOMONAS_GROWTH / COMAMMOX_GROWTH,
    // One N. oligotropha isolate took 1.2 (Park & Noguera, 2007).
    oxygenHalfSaturation: NITROSOMONAS_OXYGEN_HALF_SATURATION,
    // Hand-set between two cultures. G5-7 keeps two thirds of its best at pH 6,
    // no more lost than its thinner NH₃ accounts for, which puts this under 5.8;
    // N. eutropha stops at 5.4 with NH₃ in plenty (Fumasoli et al., 2015), near 5.9.
    acidHalfPh: 5.7,
    // Vadivelu et al. (2006), in mg/L of HNO₂-N: oxidation runs at half pace at 0.5,
    // while growth slows from 0.1 and has stopped by 0.4. The curve has no stop in
    // it, so growth's half pace is hand-set midway between the two.
    nitrousAcidInhibition: (0.5 * MW_HNO2) / MW_N,
    nitrousAcidGrowthInhibition: (0.25 * MW_HNO2) / MW_N,
  },
  comammox: {
    growthRate: COMAMMOX_GROWTH,
    halfSaturation: (0.05 * MW_NH3) / 1000,
    throughput: 1,
    oxygenHalfSaturation: COMAMMOX_OXYGEN_HALF_SATURATION,
    // The four cultures the portal names put it between 6.2 and 7.1. It sets how
    // high an old acid tank's ammonium stands.
    acidHalfPh: 6.5,
    // Nobody has measured either for comammox: Nitrosomonas's own.
    nitrousAcidInhibition: (0.5 * MW_HNO2) / MW_N,
    nitrousAcidGrowthInhibition: (0.25 * MW_HNO2) / MW_N,
    nitriteHalfSaturation: 0.0125 * MW_NO2,
    // Per atom of N the cell puts 59 µmol of nitrite through where it puts 83 of
    // ammonium, one paper's pair of maxima (Sakoula et al., 2021).
    nitriteShare: 59 / 83,
  },
  // Two organisms in one entry: the affinity of N. moscoviensis, which itself grows
  // at pH 7.6–8.0, and the acid curve of a pond strain. No aquarium strain is measured.
  nob: {
    growthRate: growthDoublingIn(57, NOB_OXYGEN_HALF_SATURATION),
    // Nitrospira run from 9 µM to 27, Nitrobacter from 49 to 544.
    halfSaturation: 0.009 * MW_NO2,
    throughput: NOB_THROUGHPUT,
    // Mixed activated sludge gives 1.1.
    oxygenHalfSaturation: NOB_OXYGEN_HALF_SATURATION,
    // Hand-set, and what rests on it is a bound: no more acid-sensitive than
    // Nitrosomonas. With no acid response at all the old-tank story runs the same,
    // and at 5.7 it still stands ammonium; by 5.9 nitrite kills every fish within
    // weeks, where keepers' old tanks hold theirs for months. N. acidotolerans, two
    // points on its curve, is inside that. Open: N. defluvii, out of sludge, is not,
    // at three quarters by 6.5 (Wegen et al., 2019), a midpoint near 6.26.
    acidHalfPh: 5.2,
    // A threshold in the source, 0.03 mg/L of HNO₂-N, taken as half pace.
    nitrousAcidInhibition: (0.03 * MW_HNO2) / MW_N,
    // 0.1 mg/L NH₃-N, the low end of the 0.1–1 Anthonisen et al. (1976) saw
    // nitrite oxidation inhibited from: Nitrospira are the more sensitive.
    ammoniaInhibition: (0.1 * MW_NH3) / MW_N,
  },
};

interface TraitMeta<K extends string> {
  key: K;
  label: string;
  unit: string;
  step: number;
  /** Absent on the rates below that are derived rather than bounded. */
  min?: number;
  max?: number;
}

export type NitrogenCycleConfigMeta = TraitMeta<Exclude<keyof NitrogenCycleConfig, 'nitrosomonas' | 'comammox' | 'nob'>>;
export type NitrifierMeta = TraitMeta<keyof NitrifierTraits>;

// `step` is the tunables drawer's spinner increment. The rates above are derived
// from doubling times, so no decimal grid contains them: each step is fine
// enough that a click nudges its value instead of snapping it to a round one.
export const nitrogenCycleConfigMeta: NitrogenCycleConfigMeta[] = [
  { key: 'bacteriaProcessingRate', label: 'Bacteria Processing Rate', unit: 'mg/unit/tick at 20 °C', step: 0.00005 },
  { key: 'seedingRate', label: 'Seeding Rate', unit: 'units/L/tick', step: 0.00001 },
  { key: 'bacteriaPerCm2', label: 'Max Bacteria per cm²', unit: 'units/cm²', step: 0.5 },
  { key: 'bacteriaDeathRate', label: 'Bacteria Death Rate', unit: '/tick at 20 °C', step: 0.00001 },
  { key: 'anoxicDeathRate', label: 'Anoxic Death Rate', unit: '/tick at 20 °C', step: 0.001 },
  { key: 'detachmentRate', label: 'Detachment Rate', unit: '/tick at full shear', min: 0.0004, max: 0.0042, step: 0.0001 },
  { key: 'survivalOxygenHalfSaturation', label: 'Survival O2 Half-Saturation', unit: 'mg/L', min: 0.001, max: 0.1, step: 0.001 },
  { key: 'bacteriaOxygenDemand', label: 'Biomass O2 Demand', unit: 'mg O₂/unit', min: 0.0001, max: 0.003, step: 0.0001 },
  { key: 'stillFilm', label: 'Still Boundary Layer', unit: 'cm', min: 0.02, max: 0.5, step: 0.01 },
  { key: 'briskFilm', label: 'Brisk Boundary Layer', unit: 'cm', min: 0.002, max: 0.02, step: 0.001 },
  { key: 'briskTurnover', label: 'Brisk Turnover', unit: 'x/hr', min: 2, max: 20, step: 1 },
  { key: 'porewaterExchange', label: 'Bed Porewater Exchange', unit: 'cm/h', min: 0.01, max: 1, step: 0.01 },
  { key: 'acidSlope', label: 'Acid Slope', unit: 'decades/pH', min: 0.5, max: 5, step: 0.1 },
];

const GROWTH: NitrifierMeta = { key: 'growthRate', label: 'Growth Rate', unit: '/tick at 20 °C', step: 0.0001 };
const OXYGEN: NitrifierMeta = { key: 'oxygenHalfSaturation', label: 'O2 Half-Saturation', unit: 'mg/L', min: 0.05, max: 3, step: 0.05 };
const FREE_AMMONIA: NitrifierMeta = { key: 'halfSaturation', label: 'Free NH₃ Half-Saturation', unit: 'ppm', min: 0.0001, max: 0.2, step: 0.0001 };
const ACID: NitrifierMeta = { key: 'acidHalfPh', label: 'Half-Pace pH', unit: 'pH', min: 3, max: 7.5, step: 0.1 };
const NITROUS_ACID: NitrifierMeta = { key: 'nitrousAcidInhibition', label: 'HNO₂ Inhibition', unit: 'ppm', min: 0.01, max: 10, step: 0.01 };
const NITROUS_ACID_GROWTH: NitrifierMeta = { key: 'nitrousAcidGrowthInhibition', label: 'HNO₂ Growth Inhibition', unit: 'ppm', min: 0.01, max: 10, step: 0.01 };
const THROUGHPUT: NitrifierMeta = { key: 'throughput', label: 'Cell Throughput', unit: '× processing rate', min: 0.2, max: 10, step: 0.1 };

export const nitrosomonasMeta: NitrifierMeta[] = [
  GROWTH,
  FREE_AMMONIA,
  OXYGEN,
  ACID,
  NITROUS_ACID,
  NITROUS_ACID_GROWTH,
  THROUGHPUT,
];

export const comammoxMeta: NitrifierMeta[] = [
  GROWTH,
  FREE_AMMONIA,
  OXYGEN,
  ACID,
  NITROUS_ACID,
  NITROUS_ACID_GROWTH,
  THROUGHPUT,
  { key: 'nitriteHalfSaturation', label: 'NO₂ Half-Saturation', unit: 'ppm', min: 0.05, max: 25, step: 0.05 },
  { key: 'nitriteShare', label: 'NO₂ Carried On', unit: 'of its N', min: 0, max: 1, step: 0.05 },
];

export const nobMeta: NitrifierMeta[] = [
  GROWTH,
  { key: 'halfSaturation', label: 'NO₂ Half-Saturation', unit: 'ppm', min: 0.05, max: 6, step: 0.05 },
  OXYGEN,
  ACID,
  NITROUS_ACID,
  THROUGHPUT,
  { key: 'ammoniaInhibition', label: 'Free NH₃ Inhibition', unit: 'ppm', min: 0.01, max: 3, step: 0.01 },
];
