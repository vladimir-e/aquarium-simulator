/**
 * Livestock system tunable configuration. A fish's energy budget comes from
 * its species' Add-my-Pet entry; these are what the tank does with it.
 *
 * Calibration targets:
 * - Feeding: a full gut clears in about a day at 25 °C, slower cold
 * - Health: per-factor benefits sum to ≈ 0.7 %/h of the deficit well fed in
 *   ideal conditions, ≈ 0.9 with a saturating planting; reserve density scales
 *   them all, so a fed fish in good water settles near 100 and a harmed one
 *   settles where its damage meets what its deficit earns
 * - Death: health reaching 0, or old age when a fish's survival falls under
 *   the threshold it drew at creation.
 */

import { N_TO_NO3_MASS_RATIO } from '../core/chemistry.js';
import type { VectorMeta } from './nutrients.js';

/** What a fish loads from the water: free NH₃, nitrite as NO₂⁻, nitrate as NO₃⁻ and dissolved CO₂. */
export const TOXINS = ['ammonia', 'nitrite', 'nitrate', 'co2'] as const;

export type Toxin = (typeof TOXINS)[number];

export const TOXIN_LABEL: Record<Toxin, string> = {
  ammonia: 'Free NH₃',
  nitrite: 'Nitrite',
  nitrate: 'Nitrate',
  co2: 'CO₂',
};

export type ToxinVector = Record<Toxin, number>;

export function mapToxins(value: (t: Toxin) => number): ToxinVector {
  return { ammonia: value('ammonia'), nitrite: value('nitrite'), nitrate: value('nitrate'), co2: value('co2') };
}

export const ZERO_TOXINS: Readonly<ToxinVector> = Object.freeze(mapToxins(() => 0));

export interface LivestockConfig {
  // Stocking
  /** Days from hatching the shop sells a fish at. */
  shopAgeDays: number;

  // Feeding
  /** First-order rate, per hour, a gut digests at 20 °C; the species' supply pace scales it. */
  digestionRate: number;

  // Metabolism
  /** Dissolved O2 (mg/L) at which a fish's oxygen pace ω, the share of its metabolism it runs, is half what saturated water gives. */
  oxygenHalfSaturation: number;
  /** Grams of nitrogen in a gram of food (g N / g food). */
  foodNitrogenFraction: number;
  /** Grams of carbon in a gram of food (g C / g food). */
  foodCarbonFraction: number;

  // Stressor severities (damage per hour per unit deviation)
  /** Health damage per pH unit outside safe range */
  phStressSeverity: number;
  /** Health damage per dGH outside safe range */
  ghStressSeverity: number;
  /** Damage per °C the water stands colder than the animal's own edge. */
  coldStressSeverity: number;
  /** Damage per °C it stands warmer. */
  heatStressSeverity: number;
  /** Damage per e-fold the water's calcite saturation stands under the edge a species' shell holds at. */
  shellStressSeverity: number;
  /** Damage per e-fold of free (unionized) NH₃ past the fish's own edge. */
  ammoniaStressSeverity: number;
  /** Damage per e-fold of nitrite past the fish's own edge. */
  nitriteStressSeverity: number;
  /** Damage per e-fold of nitrate past the fish's own edge. */
  nitrateStressSeverity: number;
  /** Damage per e-fold of dissolved CO₂ past the fish's own edge. */
  co2StressSeverity: number;
  /** Damage per e-fold of dissolved oxygen under the fish's own edge, both read `OXYGEN_LOG_OFFSET` higher. */
  oxygenStressSeverity: number;
  /** Health damage per % water below 50% capacity */
  waterLevelStressSeverity: number;
  /** Health damage per turnover (tank volumes/h) above species tolerance */
  flowStressSeverity: number;

  /** Water below this % of capacity activates the stressor. */
  waterLevelStressThreshold: number;
  /** Damage, %/h before hardiness, at a maintenance left wholly unpaid. */
  starvationSeverity: number;
  /** Damage, %/h, per unit of DEB hazard (per hour): what age does to health. */
  hazardSeverity: number;

  // Toxins
  /** Dominant rate constant, per hour at 20 °C, a fish of 1 cm structural length loads and clears each toxin at. */
  loadRate: ToxinVector;
  /** How hard a fish's load, in e-folds past its own edges summed, lowers its assimilation ceiling. */
  loadAssimilationSeverity: number;

  // Vitality benefit peaks (%/h) — each earned in full only on a full
  // reserve. Sum at all-good (no plants) ≈ 0.7 %/h; with saturated
  // planting it rises to ≈ 0.9 %/h.
  /** pH at the centre of the species range, falling to 0 at its edges. */
  phBenefitPeak: number;
  /** Oxygen, rising on log scale from `OXYGEN_EDGE` to full at `OXYGEN_COMFORT`. */
  oxygenBenefitPeak: number;
  /** Plant-presence benefit at saturation — see `plantBenefitSaturationPoint`. */
  plantBenefitPeak: number;
  /**
   * Plant-presence saturation point — plant power (`getPlantPower`: rate
   * units × condition/100, summed) at which the benefit hits its peak. Three
   * full thriving fern clumps saturate it, and a sword alone comes close;
   * beyond that adding more plants doesn't keep boosting fish vitality.
   */
  plantBenefitSaturationPoint: number;

  // Repair
  /** First-order rate, per hour at 20 °C, a fish repairs its health deficit at, paid from reserve. */
  healingRate: number;
  /** Hours of somatic maintenance one point of repair costs. */
  healingCost: number;

  // Broods
  /** First-order rate, per hour at 20 °C, a male burns the brood buffer he has not spent fathering, on courtship and gametes. */
  maleBufferTurnover: number;
  /** The same rate for a female: the eggs she has not laid, resorbed and burned. */
  femaleBufferTurnover: number;

  // Clutches
  /**
   * How many times harder the water harms a laid egg than a fish loaded to
   * that water; an egg's harm is the share of the clutch lost an hour.
   */
  eggSensitivity: number;
  /** How many times as easily a hunter finds a laid egg as a fry its length in the open. */
  eggFinding: number;

  // Predation
  /** Litres an hour a hunter searches at 20 °C for each cm² of its structural length squared: DEB's {F_m}. */
  searchRate: number;
  /** Grams of dead bodies a litre of water at which fish picking at them would half-fill the room in their guts in an hour. */
  carrionHalfSaturation: number;
  /** How steeply prey grows too quick to catch: vulnerability is `(1 − size / 100)` to this power. */
  preyVulnerabilityExponent: number;
  /** Newborn fry a cm² of hardscape and leaf hides; a bigger fish finds fewer places. */
  fryHiding: number;
  /** Animals of a colony its habitat hides, for each it holds full. */
  colonyHiding: number;

  // Colonies
  /** Share of itself a colony loses per hour at condition 0, falling with the cube of the condition deficit to nothing at 100. */
  maxSheddingRate: number;
}

export const livestockDefaults: LivestockConfig = {
  // Farms begin to harvest livebearers at four to six months and egg-layers at
  // three to four (Leingang, "An introduction to ornamental aquaculture: part
  // II", The Fish Site). The rest is hand-set, one age for every species.
  shopAgeDays: 210,

  // Half a gut digests in about 7 h at 25 °C and 95 % in 30 h; ten degrees
  // colder roughly halves the pace.
  digestionRate: 0.07,

  // A fish regulates its uptake until the water falls past its critical oxygen
  // tension, which for warm-water teleosts sits around 1–2 mg/L; half its
  // saturated pace at 1.0 puts the taper across that band.
  oxygenHalfSaturation: 1.0,
  // A flake labelled 45–48 % crude protein as fed is about half protein dry,
  // and protein is 16 % N.
  foodNitrogenFraction: 0.08,
  // A flake on a dry basis: about half protein, a tenth fat, a quarter
  // carbohydrate and a tenth ash comes to 0.45–0.47 g C/g.
  foodCarbonFraction: 0.45,

  // Stressor severities
  // Hand-set. No figure reconciles the two things the channel is asked for:
  // the cardinal tetra lives 96 h anywhere from pH 4.0 to 8.5, which would put
  // this near 0.95, while the hobby's belief that alkaline water wears on
  // neons over two months needs it far higher.
  phStressSeverity: 3.0,
  // Hardness out of range is a chronic harm, not an acute one: a guppy
  // (factor 0.2) five degrees under its range pays 0.1 %/h, which settles it
  // at 92 in a fed, oxygenated tank rather than taking it anywhere.
  ghStressSeverity: 0.1,
  // Each species' lethal temperatures set where its edges stand (`species.ts`);
  // these set how fast it dies past one.
  // The cold's is hand-set: it leaves a neon whole at 21 °C, the end of its
  // hand-set band, 1.4 above its lethal 19.6. The trial behind that figure does
  // not: 17 % of its cardinals died at 21, and none only at 25 (Oliveira et al.,
  // below). An edge at 25 would give 0.30; Corydoras paleatus, kept two weeks at
  // 7.2 °C with a chronic lethal minimum of 3.8, gives 0.93 or more, on the pace
  // assumed below.
  // The heat's is that species': kept two weeks at 32.2 °C, chronic lethal
  // maximum 34.9 (Conte et al., J. Therm. Biol. 115:103616, 2023), this empties a
  // whole condition between the two if the water warmed a degree a day. That pace
  // is assumed: only the data's description could be opened, and it names none.
  // 32.2 is the warmest they were kept in, not a limit found, so on that reading
  // 1.4 is a lower bound; the cardinal's 33.7, its edge at 29–31, implies 0.34–0.60.
  coldStressSeverity: 1.16,
  heatStressSeverity: 1.4,
  // Hand-set: tap at KH 1 and GH 2 stands an e-fold and a half under a bladder
  // snail's edge and costs it 0.3 %/h, settling it near 75 in a tank that
  // earns back 1.2 %/h of a deficit; it goes under as the KH does. Hard water
  // costs it nothing.
  shellStressSeverity: 0.7,
  // Each is rated so that the 96-hour LC50 below is the level whose e-folds
  // past the edge empty a whole condition over those 96 hours, against the
  // 1 %/h of its deficit a clean, fed tank earns back (`lethal.ts`). The
  // engine gives no two fish of a kind different tolerances, so what the
  // literature calls the level half of them die at is here the level all of
  // them die at: fish held there last four to seven days, and the channel
  // errs sensitive by that much. Most come from Oliveira et al.'s lethal
  // limits for the cardinal tetra (Acta Amazonica 38:773, 2008), the neon's
  // congener, in the ion-poor soft water this genus is tested in; where no
  // characin figure exists the nearest kin's stands, labelled. A species with
  // literature of its own carries its own edges instead (`species.ts`).
  ammoniaStressSeverity: 0.64, // LC50 0.36 ppm free NH₃ (23.7 ppm total at pH 7.6)
  nitriteStressSeverity: 3.67, // LC50 1.1 ppm NO₂ at ion-poor chloride — a single doubling past the alert line
  // No characin figure. The most sensitive goodeines of Villa-Villaseñor et al.
  // (Front. Ecol. Evol. 10:1014814, 2022) run 474–520 ppm NaNO₃, which is
  // 346–379 as NO₃.
  nitrateStressSeverity: 1.4, // LC50 ≈ 360 ppm NO₃
  // Tune's, read down from the 12-hour 91–140 mg/L of bluegill (Cupp et al.,
  // Environ. Toxicol. Chem. 39:2015, 2020); no 96-hour figure was found.
  co2StressSeverity: 2.15, // LC50 ≈ 90 mg/L CO₂
  // Hand-set on the same rating, from the middle of the 1–2 mg/L critical
  // oxygen tension of warm-water teleosts that `oxygenHalfSaturation` is read
  // off. No tank is ever found holding it: the hour's solve lifts water pinned
  // at 1.5 back to about 2.95 before the fish are charged, so the anchor is a
  // rating, not a reading.
  oxygenStressSeverity: 2.68, // LC50 ≈ 1.5 mg/L O₂
  waterLevelStressSeverity: 0.2, // 0.2% per % below threshold
  // 0.3 %/h per turnover above species tolerance. A 150 L on a canister
  // plus a 240 GPH powerhead runs 14×, so a neon is 4 over and pays
  // 0.61 %/h after hardiness, which against the 1.4 %/h its deficit earns
  // settles it at 56 — worn and never still, but alive while the powerhead
  // runs. The same powerhead alone in a 20 L is 45×, 5.3 %/h, past everything
  // the tank gives back and dead inside a day.
  flowStressSeverity: 0.3,

  waterLevelStressThreshold: 50, // % capacity — below this water level damages fish
  // A mid-hardiness fish whose upkeep goes wholly unpaid loses 0.25 %/h,
  // seventeen days from full health.
  starvationSeverity: 0.5,
  // Hazard at the species lifespan runs 2–9 × 10⁻⁵ /h, so 0.1–0.5 %/h there.
  hazardSeverity: 5000,

  loadRate: {
    ammonia: 0.015, // half-time ~2 d at 1 cm: NH₃ crosses the gill in hours, repair sets it; 96 h LC50 well under the 24 h one
    nitrite: 0.03, // half-time ~1 d at 1 cm: methaemoglobin's turnover sets it; 96 h LC50 under 24 h
    nitrate: 0.004, // half-time ~1 wk at 1 cm: the gill barely passes it; acute LC50 thousands of ppm, chronic tens over weeks
    co2: 0.25, // half-time ~3 h at 1 cm: the gas crosses the gill freely, and the blood's acid follows it within hours
  },
  // Tune's: at one e-fold past its edge a fish eats a third less.
  loadAssimilationSeverity: 0.5,

  // Benefit peaks (%/h of the health deficit), each scaled by reserve density.
  // Sum at all-good in a bare tank, pH at its band centre: pH 0.4 + O2 0.3 =
  // 0.7 %/h. With a saturating planting (see `plantBenefitSaturationPoint`):
  // +0.2 → 0.9 %/h. With the repair its reserve pays for beside them, half a
  // deficit mends in two to two and a half days.
  phBenefitPeak: 0.4,
  oxygenBenefitPeak: 0.3,
  plantBenefitPeak: 0.2,
  plantBenefitSaturationPoint: 3.0,

  // A fish closes half a percent of its deficit an hour at 20 °C: beside the
  // 0.7–0.9 %/h its surroundings earn on the same deficit, a clean fed tank
  // mends it at about 1.2 %/h of what is open. A full 100-point repair costs it
  // two days of upkeep.
  healingRate: 0.005,
  healingCost: 0.5,

  // A male holds about a week of the buffer he fills: enough to father a
  // livebearer's month-long brood at a fifth of its cost.
  maleBufferTurnover: 0.006,
  // Hand-set. Ripe eggs keep for months where milt keeps for days: at a male's
  // rate no egg-layer ever gathers a clutch, at this one an unmated neon holds
  // about three.
  femaleBufferTurnover: 0.0003,

  // Water at a fish's 96-hour LC50 costs a clutch about 5 %/h — most of a
  // neon clutch before it hatches — while the adults ride it out.
  eggSensitivity: 3,
  // Hand-set: an egg lies still where its parents left it. A grown neon pair
  // in 30 gal leaves about one in twenty-five of an open clutch to hatch over
  // its week, and every other fish in the tank leaves fewer.
  eggFinding: 16,
  // {F_m} is 6.5 L/d·cm², Add-my-Pet's default and the value of every entry on
  // the roster.
  searchRate: 6.5 / 24,
  // Fitted by hand to what keepers find: a dead neon in a community tank is
  // picked clean in a day or two.
  carrionHalfSaturation: 0.002,
  // Hand-set.
  preyVulnerabilityExponent: 4,
  // Both hand-set. A place for one newborn in every 100 cm² of rock and leaf: a
  // well-planted 30 gal hides tens, a bare one none.
  fryHiding: 0.01,
  // Half of a full habitat's animals are out, and next to none of a sparse one's.
  colonyHiding: 1,

  // The plants' and blooms' own rate: an e-fold every two days as condition
  // runs out, 0.25 %/h at 50.
  maxSheddingRate: 0.02,
};

/** mg of NO₃ a gram of food's nitrogen makes once it is nitrate. */
export function nitratePerGramOfFood(config: LivestockConfig): number {
  return config.foodNitrogenFraction * N_TO_NO3_MASS_RATIO * 1000;
}

export interface LivestockConfigMeta {
  key: keyof LivestockConfig;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
}

export const loadRateMeta: VectorMeta<Toxin>[] = [
  { key: 'ammonia', label: 'Free NH3 load rate', unit: '/hr at 1 cm, 20 °C', min: 0.0001, max: 1, step: 0.0001 },
  { key: 'nitrite', label: 'Nitrite load rate', unit: '/hr at 1 cm, 20 °C', min: 0.0001, max: 1, step: 0.0001 },
  { key: 'nitrate', label: 'Nitrate load rate', unit: '/hr at 1 cm, 20 °C', min: 0.0001, max: 1, step: 0.0001 },
  { key: 'co2', label: 'CO2 load rate', unit: '/hr at 1 cm, 20 °C', min: 0.01, max: 10, step: 0.01 },
];

export const livestockConfigMeta: LivestockConfigMeta[] = [
  // Stocking
  { key: 'shopAgeDays', label: 'Shop Age', unit: 'days', min: 120, max: 240, step: 10 },
  // Feeding
  { key: 'digestionRate', label: 'Digestion Rate', unit: '/hr at 20 °C', min: 0.01, max: 1, step: 0.01 },
  // Metabolism
  { key: 'oxygenHalfSaturation', label: 'O2 Pace Half-Saturation', unit: 'mg/L', min: 0.1, max: 4, step: 0.1 },
  {
    key: 'foodNitrogenFraction',
    label: 'Food N Fraction',
    unit: 'g N/g food',
    min: 0.03,
    max: 0.12,
    step: 0.005,
  },
  {
    key: 'foodCarbonFraction',
    label: 'Food C Fraction',
    unit: 'g C/g food',
    min: 0.4,
    max: 0.52,
    step: 0.01,
  },
  // Stressor severities
  { key: 'phStressSeverity', label: 'pH Stress Severity', unit: '%/pH/hr', min: 1, max: 10, step: 0.5 },
  { key: 'ghStressSeverity', label: 'GH Stress Severity', unit: '%/dGH/hr', min: 0, max: 2, step: 0.05 },
  { key: 'coldStressSeverity', label: 'Cold Stress Severity', unit: '%/°C/hr', min: 0, max: 10, step: 0.02 },
  { key: 'heatStressSeverity', label: 'Heat Stress Severity', unit: '%/°C/hr', min: 0, max: 10, step: 0.02 },
  { key: 'shellStressSeverity', label: 'Shell Wear Severity', unit: '%/e-fold under/hr', min: 0, max: 5, step: 0.05 },
  { key: 'ammoniaStressSeverity', label: 'Free NH3 Stress Severity', unit: '%/e-fold/hr', min: 0.1, max: 10, step: 0.1 },
  { key: 'nitriteStressSeverity', label: 'Nitrite Stress Severity', unit: '%/e-fold/hr', min: 0.1, max: 10, step: 0.1 },
  { key: 'nitrateStressSeverity', label: 'Nitrate Stress Severity', unit: '%/e-fold/hr', min: 0.1, max: 10, step: 0.1 },
  { key: 'co2StressSeverity', label: 'CO2 Stress Severity', unit: '%/e-fold/hr', min: 0.1, max: 10, step: 0.1 },
  { key: 'oxygenStressSeverity', label: 'O2 Stress Severity', unit: '%/e-fold under/hr', min: 0.1, max: 10, step: 0.1 },
  {
    key: 'waterLevelStressSeverity',
    label: 'Water Level Stress',
    unit: '%/%/hr',
    min: 0.05,
    max: 1,
    step: 0.05,
  },
  {
    key: 'flowStressSeverity',
    label: 'Flow Stress Severity',
    unit: '%/turnover/hr',
    min: 0.05,
    max: 1.5,
    step: 0.05,
  },
  { key: 'waterLevelStressThreshold', label: 'Water Level Stress Threshold', unit: '%', min: 20, max: 80, step: 5 },
  { key: 'starvationSeverity', label: 'Starvation Severity', unit: '%/hr unpaid', min: 0, max: 5, step: 0.05 },
  { key: 'hazardSeverity', label: 'Hazard Severity', unit: '%/hr per hazard', min: 0, max: 50000, step: 500 },
  // Toxins
  { key: 'loadAssimilationSeverity', label: 'Load Assimilation Severity', unit: '/e-fold', min: 0, max: 5, step: 0.05 },
  // Vitality benefit peaks
  { key: 'phBenefitPeak', label: 'pH Benefit Peak', unit: '%/hr', min: 0, max: 1, step: 0.05 },
  { key: 'oxygenBenefitPeak', label: 'O2 Benefit Peak', unit: '%/hr', min: 0, max: 1, step: 0.05 },
  { key: 'plantBenefitPeak', label: 'Plant Benefit Peak', unit: '%/hr', min: 0, max: 1, step: 0.05 },
  { key: 'plantBenefitSaturationPoint', label: 'Plant Benefit Saturation', unit: 'power', min: 1, max: 10, step: 0.5 },
  // Repair
  { key: 'healingRate', label: 'Healing Rate', unit: '/hr at 20 °C', min: 0, max: 0.5, step: 0.005 },
  { key: 'healingCost', label: 'Healing Cost', unit: 'h upkeep/pt', min: 0.05, max: 5, step: 0.05 },
  // Broods
  { key: 'maleBufferTurnover', label: 'Male Buffer Turnover', unit: '/hr at 20 °C', min: 0, max: 0.1, step: 0.001 },
  { key: 'femaleBufferTurnover', label: 'Female Buffer Turnover', unit: '/hr at 20 °C', min: 0, max: 0.01, step: 0.0001 },
  // Clutches
  { key: 'eggSensitivity', label: 'Egg Sensitivity', unit: '× fish', min: 0, max: 10, step: 0.5 },
  { key: 'eggFinding', label: 'Egg Finding', unit: '×', min: 0, max: 100, step: 1 },
  // Predation
  { key: 'searchRate', label: 'Search Rate', unit: 'L/cm²/hr at 20 °C', min: 0, max: 5, step: 0.01 },
  { key: 'carrionHalfSaturation', label: 'Carrion Half-Saturation', unit: 'g/L', min: 0.0005, max: 0.1, step: 0.0005 },
  { key: 'preyVulnerabilityExponent', label: 'Prey Vulnerability Exponent', unit: '', min: 1, max: 10, step: 0.5 },
  { key: 'fryHiding', label: 'Fry Hiding Places', unit: '/cm² of cover', min: 0, max: 0.2, step: 0.005 },
  { key: 'colonyHiding', label: 'Colony Hiding Places', unit: 'per animal it holds', min: 0, max: 10, step: 0.1 },
  // Colonies
  { key: 'maxSheddingRate', label: 'Colony Die-Back Rate', unit: '/hr', min: 0.005, max: 0.1, step: 0.005 },
];
