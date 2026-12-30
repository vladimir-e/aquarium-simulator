/**
 * Nitrogen cycle system tunable configuration.
 *
 * **A bacteria unit is 10⁶ cells.** Populations, the surface ceiling, the
 * seeding rate and the throughput rate are all quoted in those units, which is
 * what makes `bacteriaPerCm2` a biofilm density you can look up rather than
 * an arbitrary score. See `bacteriaPerCm2` below for the pin.
 *
 * Three of the rates below are Monod maxima read at {@link AIR_SATURATED_O2}
 * rather than figures a culture would hand you, and each says so where it is
 * defined. The docs portal, Water & gases § The tick's carbon–oxygen budget
 * carries the rule and which constants in the engine follow it.
 */

import { bandThermal, monodFactor, type ThermalParams } from '../core/kinetics.js';
import { MW_HNO2, MW_N, MW_NH3, MW_NO2 } from '../core/chemistry.js';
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
  /** HNO₂, ppm, that halves what it oxidises and grows */
  nitrousAcidInhibition: number;
  /** Free NH₃, ppm, that does; none where absent */
  ammoniaInhibition?: number;
  /** What one of its cells oxidises at full pace, against `bacteriaProcessingRate`; the same where absent */
  throughput?: number;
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
  /** The ammonia oxidisers that hand every milligram of nitrite on */
  nitrosomonas: Having<'throughput'>;
  /** The ammonia oxidisers that finish most of their own */
  comammox: Having<'nitriteShare' | 'nitriteHalfSaturation'>;
  /** The nitrite oxidisers */
  nob: Having<'ammoniaInhibition'>;
}

export const nitrogenCycleDefaults: NitrogenCycleConfig = {
  // mg NH₃ one bacteria unit (10⁶ cells) oxidises per tick, and a tick is an
  // hour: 1.25×10⁻¹³ g/cell/h in air-saturated water at 20 °C and 2×10⁻¹³ at
  // 25, just above the 10⁻¹⁴–10⁻¹³ g/cell/h measured for Nitrosomonas, and
  // it is a comammox cell's; theirs is `throughput` times it. That is the
  // independent check on the gauge pinned at `bacteriaPerCm2` — the pair lands on
  // real biology, not only on the anchors.
  //
  // NOB take the same per-cell throughput scaled by the N mass ratio, re-quoted
  // through their own oxygen term instead of inheriting comammox's — so the two
  // guilds balance per N atom in the water both figures were measured in, and
  // part company in every thinner one. That parting is what makes nitrite the
  // species that stands: the gap between the two half-saturation constants runs
  // from 1.000 at saturation to 0.187 at 0.10 mg/L.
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
  // measured in an enriched nitrifying culture, the same for ammonia oxidisers and
  // nitrite oxidisers. Mixed activated sludge loses 0.15–0.28, part of it to
  // grazers, and grows faster to match, so a rate from there belongs with a growth
  // rate from there. A colony settles where g·a·u·(1 − p/K) = d plus what it sheds, so utilization rests at
  // the loss over the growth the water allows, divided by the room 1 − p/K.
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
  // Growth is per-capita at *full* utilization, so each kind's is read straight
  // off a saturated doubling time. A kind saturates on its own substrate, so a
  // mature colony works in proportion to what is in the water. The ammonia
  // oxidisers feed on free NH₃, the ammonium around it no food to them. Who holds
  // the filter follows from those two alone: the fast kind while ammonia is
  // plentiful, the one that lives on less once it stands at a trace.
  //
  // The acid limb is the cells' own answer, beside what acid does to their
  // substrate and to the nitrous acid around them: half the pace at this pH, a
  // tenth of it a unit below. No alkaline limb.
  nitrosomonas: {
    // The N. oligotropha lineage, the one named from a new aquarium's filter
    // (McKnight et al., 2025), on the growth curve of the freshwater culture G5-7
    // (French et al., 2012; replotted in Ghimire, 2023): 0.061 /h at 27 °C, 22 h
    // at 20, and half of it at 0.34 µM of NH₃. Oxidation in the lineage
    // half-saturates between 0.5 µM and 4.4; growth is what decides a contest,
    // and this is the curve it was measured on.
    growthRate: NITROSOMONAS_GROWTH,
    halfSaturation: (0.34 * MW_NH3) / 1000,
    // As many cells to a milligram of nitrogen as comammox make, so a cell that
    // grows faster oxidises as much faster.
    throughput: NITROSOMONAS_GROWTH / COMAMMOX_GROWTH,
    // N. europaea 0.25 mg/L, N. mobilis 0.28, activated sludge 0.30; one
    // N. oligotropha isolate took 1.2 (Park & Noguera, 2007).
    oxygenHalfSaturation: NITROSOMONAS_OXYGEN_HALF_SATURATION,
    // Hand-set between two cultures. G5-7 keeps two thirds of its best at pH 6,
    // no more lost than its thinner NH₃ accounts for, which puts this under 5.8;
    // N. eutropha stops at 5.4 with NH₃ in plenty (Fumasoli et al., 2015), near 5.9.
    acidHalfPh: 5.7,
    // 0.5 mg/L of HNO₂-N halves what they oxidise (Vadivelu et al., 2006).
    nitrousAcidInhibition: (0.5 * MW_HNO2) / MW_N,
  },
  comammox: {
    // The Nitrospira found in all 38 freshwater aquarium filters McKnight &
    // Neufeld (2024) sampled and leading in 30: slow growers, 0.014–0.018 /h at
    // 24 °C in three freshwater enrichments (Coon, 2024), so 63 h at 20 °C, 39 h
    // at 25.
    growthRate: COMAMMOX_GROWTH,
    // 50 nM of NH₃, between the 40 measured for N. kreftii at 25 °C (Sakoula et
    // al., 2021) and the 63 for N. inopinata at 37 (Kits et al., 2017).
    halfSaturation: (0.05 * MW_NH3) / 1000,
    // The 2.6–4 µM two enrichments measured.
    oxygenHalfSaturation: COMAMMOX_OXYGEN_HALF_SATURATION,
    // Two lake enrichments grow at two thirds and a quarter of their best at pH 7
    // and not at all at 6 (Coon, 2024); Nitrospira sp. BO4 holds five sixths of
    // its best at 6.3 (Ghimire, 2023) and N. inopinata oxidises at 6.5 nearly as
    // fast as at 7.5 while growing at 0.12 a day against 0.20 (Liu et al., 2026).
    // Those put the half-pace pH between 6.2 and 7.1.
    acidHalfPh: 6.5,
    // Nobody has measured it for comammox: Nitrosomonas' own.
    nitrousAcidInhibition: (0.5 * MW_HNO2) / MW_N,
    // They finish what they start: the same cell oxidises the nitrite it makes,
    // on its own curve. N. kreftii takes 12.5 µM of it (Sakoula et al., 2021), a
    // thirtieth of what N. inopinata needs, and the reason that enrichment never
    // stood any. Per atom of N the cell puts 59 µmol of nitrite through where it
    // puts 83 of ammonium, the same paper's pair of maxima.
    nitriteHalfSaturation: 0.0125 * MW_NO2,
    nitriteShare: 59 / 83,
  },
  nob: {
    // They double in 24–48 h at 25 °C, and 57 h at 20 is 36 h there.
    growthRate: growthDoublingIn(57, NOB_OXYGEN_HALF_SATURATION),
    // 9 µM of nitrite, measured for Nitrospira moscoviensis (Nowka et al., 2015):
    // the nitrite oxidisers of freshwater aquaria are its close kin (Hovanec et
    // al., 1998). Nitrospira run from 9 to 27, Nitrobacter from 49 to 544.
    halfSaturation: 0.009 * MW_NO2,
    // An enriched Nitrospira culture's (Blackburne et al., 2007), in place of the
    // 1.1 mixed activated sludge gives. The gap to the ammonia oxidisers is why a
    // tank short of air goes on oxidising its ammonia long after it has stopped
    // clearing the nitrite that becomes.
    oxygenHalfSaturation: NOB_OXYGEN_HALF_SATURATION,
    // Set by the keepers' observation that an old acid tank stands ammonia and
    // next to no nitrite, among strains that leave it open. Nitrospira acidotolerans,
    // out of a freshwater pond, is at its best at pH 6 and oxidises at a quarter
    // of that at 5, this curve; N. defluvii, out of sludge, is down to three
    // quarters by 6.5 (Wegen et al., 2019). No aquarium strain has been measured.
    acidHalfPh: 5.2,
    // Half their pace gone at 0.03 mg/L of HNO₂-N (Blackburne et al., 2007).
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
];

const GROWTH: NitrifierMeta = { key: 'growthRate', label: 'Growth Rate', unit: '/tick at 20 °C', step: 0.0001 };
const OXYGEN: NitrifierMeta = { key: 'oxygenHalfSaturation', label: 'O2 Half-Saturation', unit: 'mg/L', min: 0.05, max: 3, step: 0.05 };
const FREE_AMMONIA: NitrifierMeta = { key: 'halfSaturation', label: 'Free NH₃ Half-Saturation', unit: 'ppm', min: 0.0001, max: 0.2, step: 0.0001 };
const ACID: NitrifierMeta = { key: 'acidHalfPh', label: 'Half-Pace pH', unit: 'pH', min: 3, max: 7.5, step: 0.1 };
const NITROUS_ACID: NitrifierMeta = { key: 'nitrousAcidInhibition', label: 'HNO₂ Inhibition', unit: 'ppm', min: 0.01, max: 10, step: 0.01 };

export const nitrosomonasMeta: NitrifierMeta[] = [
  GROWTH,
  FREE_AMMONIA,
  OXYGEN,
  ACID,
  NITROUS_ACID,
  { key: 'throughput', label: 'Cell Throughput', unit: '× comammox', min: 0.2, max: 10, step: 0.1 },
];

export const comammoxMeta: NitrifierMeta[] = [
  GROWTH,
  FREE_AMMONIA,
  OXYGEN,
  ACID,
  NITROUS_ACID,
  { key: 'nitriteHalfSaturation', label: 'NO₂ Half-Saturation', unit: 'ppm', min: 0.05, max: 25, step: 0.05 },
  { key: 'nitriteShare', label: 'NO₂ Carried On', unit: 'of its N', min: 0, max: 1, step: 0.05 },
];

export const nobMeta: NitrifierMeta[] = [
  GROWTH,
  { key: 'halfSaturation', label: 'NO₂ Half-Saturation', unit: 'ppm', min: 0.05, max: 6, step: 0.05 },
  OXYGEN,
  ACID,
  NITROUS_ACID,
  { key: 'ammoniaInhibition', label: 'Free NH₃ Inhibition', unit: 'ppm', min: 0.01, max: 3, step: 0.01 },
];
