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

const AOB_OXYGEN_HALF_SATURATION = 0.1;
const NOB_OXYGEN_HALF_SATURATION = 0.54;

/** Maintenance decay, per hour at 20 °C: see `bacteriaDeathRate`. */
const AEROBIC_DECAY = 0.08 / 24;

/** What the oxygen term leaves of each guild's maximum in that water. */
const AOB_AT_AIR_SATURATION = monodFactor(AIR_SATURATED_O2, AOB_OXYGEN_HALF_SATURATION);
const NOB_AT_AIR_SATURATION = monodFactor(AIR_SATURATED_O2, NOB_OXYGEN_HALF_SATURATION);

/**
 * Both guilds' curve. T_A is a rate 2.5 times as fast at 30 °C as at 20, the
 * middle of the 2–3 measured for Nitrosomonas and Nitrospira; the optimum falls
 * just under 32 °C and nearly nothing is left by 38.
 */
export const NITRIFIER_THERMAL: ThermalParams = bandThermal(8140, [10, 32]);

/** The film is the boundary layer over the glass and hardscape. */
export interface NitrogenCycleConfig extends Film {
  /** mg NH₃ processed per bacteria unit per tick at 20 °C */
  bacteriaProcessingRate: number;
  /** Bacteria units reaching the tank per litre of water per tick, each guild */
  seedingRate: number;
  /** AOB growth rate per tick at full utilization and 20 °C */
  aobGrowthRate: number;
  /** NOB growth rate per tick at full utilization and 20 °C */
  nobGrowthRate: number;
  /** Max bacteria units per cm² surface */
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
  /** Dissolved O2 (mg/L) at which AOB oxidise and grow at half rate */
  aobOxygenHalfSaturation: number;
  /** Dissolved O2 (mg/L) at which NOB oxidise and grow at half rate */
  nobOxygenHalfSaturation: number;
  /** Free NH₃, ppm, at which AOB oxidise at half rate */
  aobAmmoniaHalfSaturation: number;
  /** Nitrite, ppm as NO₂⁻, at which NOB oxidise at half rate */
  nobNitriteHalfSaturation: number;
  /** Nitrite, ppm as NO₂⁻, at which AOB carry on their own at half rate */
  aobNitriteHalfSaturation: number;
  /** What AOB carry on to nitrate themselves, as a share of the nitrogen they oxidise at full pace */
  aobNitriteShare: number;
  /** pH at which AOB keep half their pace */
  aobAcidHalfPh: number;
  /** pH at which NOB keep half their pace */
  nobAcidHalfPh: number;
  /** Free NH₃, ppm, that halves what NOB oxidise and grow */
  nobAmmoniaInhibition: number;
  /** HNO₂, ppm, that halves what AOB oxidise and grow */
  aobNitrousAcidInhibition: number;
  /** HNO₂, ppm, that halves what NOB oxidise and grow */
  nobNitrousAcidInhibition: number;
}

export const nitrogenCycleDefaults: NitrogenCycleConfig = {
  // mg NH₃ one bacteria unit (10⁶ cells) oxidises per tick, and a tick is an
  // hour: 1.25×10⁻¹³ g/cell/h in air-saturated water at 20 °C and 2×10⁻¹³ at
  // 25, just above the 10⁻¹⁴–10⁻¹³ g/cell/h measured for Nitrosomonas. That
  // is the independent check on the gauge pinned at `bacteriaPerCm2` — the pair
  // lands on real biology, not only on the anchors.
  //
  // NOB take the same per-cell throughput scaled by the N mass ratio, re-quoted
  // through their own oxygen term instead of inheriting AOB's — so the two
  // guilds balance per N atom in the water both figures were measured in, and
  // part company in every thinner one. That parting is what makes nitrite the
  // species that stands: the gap between the two half-saturation constants runs
  // from 1.000 at saturation to 0.187 at 0.10 mg/L.
  bacteriaProcessingRate: 0.000125 / AOB_AT_AIR_SATURATION,
  // Nitrifiers settling out of the fill water and the air: 100 cells per litre
  // an hour. See `calculateSeeding` for why it is counted in litres.
  //
  // Everything after the first cells is doublings, so this is the clock, and
  // the one constant here read off the cycling timeline rather than pinned to a
  // measurement.
  seedingRate: 0.0001,
  // Growth is per-capita at *full* utilization, so each rate is read straight
  // off a saturated doubling time: rate = ln2 / hours. AOB here are the comammox
  // Nitrospira found in all 38 freshwater aquarium filters McKnight & Neufeld
  // (2024) sampled and leading in 30: slow growers, 0.014–0.018 /h at 24 °C in
  // three freshwater enrichments (Coon, 2024), so 63 h at 20 °C, 39 h at 25.
  // Freshwater Nitrosomonas grow three times as fast. NOB double in 24–48 h at
  // 25 °C, and the 57 h below is 36 h there.
  //
  // Those hours are what a culture in air-saturated water does, so each is the
  // doubling time the tank reproduces rather than the one the constant states:
  // dividing by the oxygen term there puts them back in the water and stretches
  // them as the water thins. A culture doubles on its growth less its decay, so
  // the decay goes back on.
  aobGrowthRate: (Math.LN2 / 63 + AEROBIC_DECAY) / AOB_AT_AIR_SATURATION,
  nobGrowthRate: (Math.LN2 / 57 + AEROBIC_DECAY) / NOB_AT_AIR_SATURATION,
  // Carrying capacity in 10⁶ cells per cm² of biofilm — 10⁷ cells/cm², mid-range
  // for mature nitrifying media.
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
  // measured in an enriched nitrifying culture, the same for both guilds. Mixed
  // activated sludge loses 0.15–0.28, part of it to grazers, and grows faster to
  // match, so a rate from there belongs with a growth rate from there. A colony
  // settles where g·a·u·(1 − p/K) = d plus what it sheds, so utilization rests at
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
  // a terminal oxidase's affinity, ten times under the AOB growth constant. A tank
  // short of air slows its colony long before it kills any of it.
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
  // AOB at the 2.6–4 µM two comammox enrichments measured, NOB at the 0.54 mg/L
  // Blackburne et al. (2007) measured on an enriched Nitrospira culture — the
  // guild's own kind, in place of the 1.1 mixed activated sludge gives. The gap
  // between them is still the point: a tank short of air oxidises its ammonia
  // long after it has stopped clearing the nitrite that ammonia becomes.
  // Standing nitrite in a poorly aerated tank is a thing keepers see, and this
  // is where it comes from.
  aobOxygenHalfSaturation: AOB_OXYGEN_HALF_SATURATION,
  nobOxygenHalfSaturation: NOB_OXYGEN_HALF_SATURATION,
  // Each guild also saturates on its own substrate, so a mature colony works in
  // proportion to what is in the water rather than at a fixed pace up to its
  // capacity. AOB feed on free NH₃ — the ammonium around it is no food to them —
  // and take 50 nM of it, between the 40 measured for the comammox N. kreftii at
  // 25 °C (Sakoula et al., 2021) and the 63 for N. inopinata at 37 (Kits et al.,
  // 2017). No Nitrosomonas comes near it: theirs start at 300. NOB take 9 µM of
  // nitrite, measured for Nitrospira moscoviensis (Nowka et al., 2015): the
  // nitrite oxidisers of freshwater aquaria are its close kin (Hovanec et al.,
  // 1998). Nitrospira run from 9 to 27, Nitrobacter from 49 to 544. A colony at rest reads utilization straight off this curve, so these
  // set the hundredths of a ppm a cycled tank holds and how tall a pulse stands
  // before it clears.
  aobAmmoniaHalfSaturation: (0.05 * MW_NH3) / 1000,
  nobNitriteHalfSaturation: 0.009 * MW_NO2,
  // Comammox finish what they start: the same cell oxidises the nitrite it
  // makes, on its own curve. "Ca. N. kreftii" takes 12.5 µM of it (Sakoula et
  // al., 2021) — thirty times the affinity N. inopinata has for nitrite, and
  // the reason that enrichment never stood any. Per atom of N the cell puts
  // 59 µmol of nitrite through where it puts 83 of ammonium (the same paper's
  // pair of maxima), so its second step runs at 0.71 of its first.
  aobNitriteHalfSaturation: 0.0125 * MW_NO2,
  aobNitriteShare: 59 / 83,
  // The cells' own answer to acid, beside what it does to their substrate and
  // to the nitrous acid around them: a one-sided limb, half the pace at this pH
  // and a tenth of it a unit below. The two comammox enrichments from aquarium
  // filters grow at two thirds and a quarter of their best at pH 7 and not at
  // all at 6 (Coon, 2024); Nitrospira sp. BO4 holds five sixths of its best at
  // 6.3 (Ghimire, 2023) and N. inopinata oxidises at 6.5 nearly as fast as at
  // 7.5 while growing at 0.12 a day against 0.20 (Liu et al., 2026). Those put
  // the half-pace pH between 6.2 and 7.1; 6.5 is the tolerant end of the
  // aquarium strains. NOB sit lower: Nitrospira defluvii oxidises at 6.5 at
  // three quarters of its pace at 7.3 (Wegen et al., 2019), which this curve
  // reproduces, and Blackburne et al. (2007) put the genus's optimum at 8.0–8.3.
  //
  // No alkaline limb: both guilds hold their pace to 8.5 and past it, over
  // anything a tank's water reaches.
  aobAcidHalfPh: 6.5,
  nobAcidHalfPh: 6,
  // 0.1 mg/L NH₃-N, the low end of the 0.1–1 Anthonisen et al. (1976) saw nitrite
  // oxidation inhibited from: Nitrospira are the more sensitive of the NOB.
  nobAmmoniaInhibition: (0.1 * MW_NH3) / MW_N,
  // In mg/L of HNO₂-N: 0.5 halves what Nitrosomonas oxidise (Vadivelu et al.,
  // 2006), and nobody has measured it for comammox. Nitrospira oxidising nitrite
  // lose about half at 0.03 (Blackburne et al., 2007).
  aobNitrousAcidInhibition: (0.5 * MW_HNO2) / MW_N,
  nobNitrousAcidInhibition: (0.03 * MW_HNO2) / MW_N,
};

export interface NitrogenCycleConfigMeta {
  key: keyof NitrogenCycleConfig;
  label: string;
  unit: string;
  step: number;
  /** Absent on the rates below that are derived rather than bounded. */
  min?: number;
  max?: number;
}

// `step` is the tunables drawer's spinner increment. The rates above are derived
// from doubling times, so no decimal grid contains them: each step is fine
// enough that a click nudges its value instead of snapping it to a round one.
export const nitrogenCycleConfigMeta: NitrogenCycleConfigMeta[] = [
  { key: 'bacteriaProcessingRate', label: 'Bacteria Processing Rate', unit: 'mg/unit/tick at 20 °C', step: 0.00005 },
  { key: 'seedingRate', label: 'Seeding Rate', unit: 'units/L/tick', step: 0.00001 },
  { key: 'aobGrowthRate', label: 'AOB Growth Rate', unit: '/tick at 20 °C', step: 0.0001 },
  { key: 'nobGrowthRate', label: 'NOB Growth Rate', unit: '/tick at 20 °C', step: 0.0001 },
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
  { key: 'aobOxygenHalfSaturation', label: 'AOB O2 Half-Saturation', unit: 'mg/L', min: 0.05, max: 3, step: 0.05 },
  { key: 'nobOxygenHalfSaturation', label: 'NOB O2 Half-Saturation', unit: 'mg/L', min: 0.05, max: 3, step: 0.05 },
  { key: 'aobAmmoniaHalfSaturation', label: 'AOB Free NH₃ Half-Saturation', unit: 'ppm', min: 0.0001, max: 0.2, step: 0.0001 },
  { key: 'nobNitriteHalfSaturation', label: 'NOB NO₂ Half-Saturation', unit: 'ppm', min: 0.05, max: 6, step: 0.05 },
  { key: 'aobNitriteHalfSaturation', label: 'AOB NO₂ Half-Saturation', unit: 'ppm', min: 0.05, max: 25, step: 0.05 },
  { key: 'aobNitriteShare', label: 'AOB NO₂ Carried On', unit: 'of its N', min: 0, max: 1, step: 0.05 },
  { key: 'aobAcidHalfPh', label: 'AOB Half-Pace pH', unit: 'pH', min: 3, max: 7.5, step: 0.1 },
  { key: 'nobAcidHalfPh', label: 'NOB Half-Pace pH', unit: 'pH', min: 3, max: 7.5, step: 0.1 },
  { key: 'nobAmmoniaInhibition', label: 'NOB Free NH₃ Inhibition', unit: 'ppm', min: 0.01, max: 3, step: 0.01 },
  { key: 'aobNitrousAcidInhibition', label: 'AOB HNO₂ Inhibition', unit: 'ppm', min: 0.1, max: 10, step: 0.1 },
  { key: 'nobNitrousAcidInhibition', label: 'NOB HNO₂ Inhibition', unit: 'ppm', min: 0.01, max: 3, step: 0.01 },
];
