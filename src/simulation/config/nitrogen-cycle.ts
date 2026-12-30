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
import { MW_N, MW_NH3, MW_NO2 } from '../core/chemistry.js';

/**
 * Dissolved O2 in air-saturated freshwater at 25 °C, mg/L — the water the
 * cultures below were measured in, and close to what a healthy tank holds.
 *
 * A literal rather than `calculateO2Saturation(25)`: that function
 * lives in `systems/`, and no other constant in `config/` reaches across that
 * boundary. `config/index.test.ts` holds the two together to a part in a
 * million, which buys the same protection without the dependency.
 */
export const AIR_SATURATED_O2 = 8.38;

const AOB_OXYGEN_HALF_SATURATION = 0.3;
const NOB_OXYGEN_HALF_SATURATION = 1.1;

/** What the oxygen term leaves of each guild's maximum in that water. */
const AOB_AT_AIR_SATURATION = monodFactor(AIR_SATURATED_O2, AOB_OXYGEN_HALF_SATURATION);
const NOB_AT_AIR_SATURATION = monodFactor(AIR_SATURATED_O2, NOB_OXYGEN_HALF_SATURATION);

/**
 * Both guilds' curve. T_A is a rate 2.5 times as fast at 30 °C as at 20, the
 * middle of the 2–3 measured for Nitrosomonas and Nitrospira; the optimum falls
 * just under 32 °C and nearly nothing is left by 38.
 */
export const NITRIFIER_THERMAL: ThermalParams = bandThermal(8140, [10, 32]);

/** Diffusivity of ammonia, nitrite and oxygen alike in water, cm²/h: 2×10⁻⁵ cm²/s. */
export const SOLUTE_DIFFUSIVITY = 2e-5 * 3600;

export interface NitrogenCycleConfig {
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
  /** Boundary layer over an open surface in still water, cm */
  stillFilm: number;
  /** The same at `briskTurnover`, cm */
  briskFilm: number;
  /** Tank turnovers an hour that thin the boundary layer to `briskFilm` */
  briskTurnover: number;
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
  /** Free NH₃, ppm, that halves what NOB oxidise and grow */
  nobAmmoniaInhibition: number;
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
  // from 1.000 at saturation to 0.364 at 0.10 mg/L.
  bacteriaProcessingRate: 0.000125 / AOB_AT_AIR_SATURATION,
  // Nitrifiers settling out of the fill water and the air: 100 cells per litre
  // an hour. See `calculateSeeding` for why it is counted in litres.
  //
  // Everything after the first cells is doublings, so this is the clock, and
  // the one constant here read off the cycling timeline rather than pinned to a
  // measurement.
  seedingRate: 0.0001,
  // Growth is per-capita at *full* utilization, so each rate is read straight
  // off a saturated doubling time: rate = ln2 / hours. At 25 °C AOB double in
  // 15–24 h under non-limiting ammonia, NOB in 24–48 h; the 32 h and 57 h below
  // are 20 h and 36 h there, midpoints that keep the AOB-before-NOB succession
  // (Hovanec & DeLong, 1996) that makes nitrite peak after ammonia rather than
  // alongside it.
  //
  // Those hours are what a culture in air-saturated water does, so each is the
  // doubling time the tank reproduces rather than the one the constant states:
  // dividing by the oxygen term there puts them back in the water and stretches
  // them as the water thins.
  aobGrowthRate: Math.LN2 / 32 / AOB_AT_AIR_SATURATION,
  nobGrowthRate: Math.LN2 / 57 / NOB_AT_AIR_SATURATION,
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
  // Maintenance loss, not starvation: a colony cut off from ammonia fades over
  // weeks, which is why a tank survives a holiday. A 33.5-day half-life, three
  // weeks at 25 °C, before the sliver of the anoxic pace that even aerated water
  // adds. A colony settles where g·a·u·(1 − p/K) = d, so utilization
  // rests at the death rate over the growth rate the water allows, divided by
  // the headroom 1 − p/K — 4 % AOB and 7.5 % NOB in air-saturated water inside
  // the band, further up as the water thins or leaves the band. With the
  // ceiling above, an ordinary load leaves that headroom near 1 and maintenance
  // decay is what the colony balances against.
  bacteriaDeathRate: Math.LN2 / (33.5 * 24),
  // Hand-set: a 16 h half-life, 10 h at 25 °C, inside the 4 to 24 hours keepers
  // give media in a stopped filter. It is not the nitrifiers' own anoxic decay —
  // activated-sludge cultures lose 0.03–0.16 a day without oxygen, slower than
  // with it — but stands for the foul, closed box they are shut in.
  anoxicDeathRate: Math.LN2 / 16,
  // Hand-set at 3 % a day, the middle of the 0.01–0.1 /day biofilms are seen to
  // detach at, where the water passes fastest. The current shears cells off, so
  // it slackens with the flow, to none in still media, and warmth does not pace it.
  detachmentRate: 0.03 / 24,
  // Staying alive takes far less oxygen than growing does: 0.3 µM, the order of
  // a terminal oxidase's affinity, thirty times under the AOB growth constant. A tank
  // short of air slows its colony long before it kills any of it.
  survivalOxygenHalfSaturation: 0.01,
  // Maintenance decay in oxygen is the cells burning themselves, so it breathes
  // what their biomass takes to oxidise. Hand-set at 0.7 pg of O₂ a cell, half a
  // picogram of dry mass at 1.42 mg/mg; the growth yields of wastewater models,
  // 0.18 g COD per g of N for AOB and 0.06 for NOB, over the units each guild
  // makes per mg of N here come to 0.85 and 0.51.
  bacteriaOxygenDemand: 0.0007,
  // Film theory, k = D/δ: a millimetre of still water over a surface and a tenth
  // of it in a brisk current pass 0.7 to 7 cm/h.
  stillFilm: 0.1,
  briskFilm: 0.01,
  briskTurnover: 10,
  // Hand-set, the middle of 0.1–0.3 cm/h for a shallow bed.
  porewaterExchange: 0.2,
  // Wiesmann's measured pair for the two guilds, and the gap between them is
  // the point: NOB are the fussier about oxygen by a factor of nearly four, so
  // a tank short of air oxidises its ammonia long after it has stopped clearing
  // the nitrite that ammonia becomes. Standing nitrite in a poorly aerated tank
  // is a thing keepers see, and this is where it comes from.
  aobOxygenHalfSaturation: AOB_OXYGEN_HALF_SATURATION,
  nobOxygenHalfSaturation: NOB_OXYGEN_HALF_SATURATION,
  // Each guild also saturates on its own substrate, so a mature colony works in
  // proportion to what is in the water rather than at a fixed pace up to its
  // capacity. AOB feed on free NH₃ — the ammonium around it is no food to them —
  // and take 0.019 ppm of it: the 0.5 mg/L TAN-N at the low end of what
  // wastewater models carry for Nitrosomonas, at the pH 7.75 and 25 °C between
  // those cultures and an aquarium. That is 1.1 µM, just under the 2–4 µM
  // measured for the oligotropha lineage fresh water carries. NOB take 0.2 mg/L
  // NO₂-N, the Nitrospira figure (0.1–0.3) rather than Nitrobacter's 0.5–1.5,
  // because Nitrospira are the nitrite oxidisers aquarium biofilters actually
  // carry. A colony at rest reads utilization straight off this curve, so these
  // set the hundredths of a ppm a cycled tank holds and how tall a pulse stands
  // before it clears.
  aobAmmoniaHalfSaturation: 0.019,
  nobNitriteHalfSaturation: (0.2 * MW_NO2) / MW_N,
  // 0.1 mg/L NH₃-N, the low end of the 0.1–1 Anthonisen et al. (1976) saw nitrite
  // oxidation inhibited from: Nitrospira are the more sensitive of the NOB.
  nobAmmoniaInhibition: (0.1 * MW_NH3) / MW_N,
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
  { key: 'aobAmmoniaHalfSaturation', label: 'AOB Free NH₃ Half-Saturation', unit: 'ppm', min: 0.001, max: 0.2, step: 0.001 },
  { key: 'nobNitriteHalfSaturation', label: 'NOB NO₂ Half-Saturation', unit: 'ppm', min: 0.05, max: 6, step: 0.05 },
  { key: 'nobAmmoniaInhibition', label: 'NOB Free NH₃ Inhibition', unit: 'ppm', min: 0.01, max: 3, step: 0.01 },
];
