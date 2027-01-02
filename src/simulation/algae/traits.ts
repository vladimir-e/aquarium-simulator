import type { NutrientVector } from '../core/nutrients.js';
import { floraThermal } from '../flora/thermal.js';
import type { NutrientDemand } from '../plants/species.js';
import type { FloraTraits } from '../systems/flora.js';
import type { AlgaeKind } from '../tank/species.js';

/** Where a kind of bloom lives: suspended in the water column, or coating the tank's lit surfaces. */
export type AlgaeHabitat = 'column' | 'surfaces';

/**
 * What a bloom is, in the terms a plant species is written in — without the
 * growth form, since a bloom has no height or footprint — and what a kind of
 * bloom has in their place: the habitat it fills.
 */
export interface AlgaeTraits extends FloraTraits {
  name: string;
  habitat: AlgaeHabitat;
  /** The pace its tissue owes its upkeep at, against a leaf at 1. */
  upkeepRate: number;
  hardiness: number;
  nutrientDemand: NutrientDemand;
  /** Dissolved CO₂ (mg/L) it photosynthesises at half rate on. */
  co2HalfSaturation: number;
  /** Total ammonia (ppm, as NH₃) it meets half its nitrogen need on. */
  ammoniaHalfSaturation: number;
  /** Nitrate (ppm) it meets half its nitrogen need on. */
  nitrateHalfSaturation: number;
  /** Phosphate (ppm) it meets half its phosphorus need on. */
  phosphateHalfSaturation: number;
  /** Organic matter a full habitat holds, g per unit of it: a litre of column, a cm² of surface. */
  tissueDensity: number;
  /** How fast its cells sink through still water, m/day: a coat, being attached, sinks at none. */
  sinkingSpeed: number;
  /** Coverage that lands every hour through the crowding taper, whatever the bloom is doing, 0–100 scale. */
  sporeRate: number;
  /** Q_min: mg of each nutrient's element — N, P, K, Fe — in a gram of its structure. */
  quotaMin: NutrientVector;
  /** Q_max: the same, with every store full. */
  quotaMax: NutrientVector;
  /** Days an empty store takes to fill at saturating concentration, at its opening rate and 20 °C. */
  storeFillDays: number;
}

const bloom = (traits: Omit<AlgaeTraits, 'thermal'>): AlgaeTraits => ({
  ...traits,
  thermal: floraThermal(traits.tolerableTemp),
});

/**
 * The kinds of bloom a tank holds, on one model. Green water and film share
 * the flora law and differ by habitat and by traits, so the tank's conditions
 * pick the winner.
 *
 * Both live in any water a plant does: green microalgae grow from about pH 4 to
 * past 9. In culture, microalgae half-saturate on 0.05–2 ppm of nitrate: green
 * water sits at the top of that range and film in the middle.
 *
 * Green water is a plant of bright light. Chlorella vulgaris photosynthesises at
 * half rate on 48 PAR, and on 2.5 µM of CO₂ or 40 of bicarbonate at nearly the
 * pace (Ji et al. 2017, J. Exp. Bot. 68:3815), so a bicarbonate is worth 0.044
 * of a CO₂ to it. None of these is measured: that study fitted them to the time
 * courses of its own cultures, at 50 PAR and 20 °C, and gives other greens 30 and
 * 50 PAR and Microcystis 11. The 48 is the half-point of a Monod curve, and our
 * `tanh` is matched to it there, at 0.55 of an `Ik` of 87 PAR, twice its
 * `lowLight`: at 150 PAR it runs at 94 % of full rate where Monod runs at 76, so
 * a bright tank is flattered. Film saturates by 12, set by hand for a shade-grown
 * coat, takes half its rate on a CO₂ its own thickness holds back, and has no
 * figure for bicarbonate: green water's.
 *
 * Green water is the sprinter, but a tank is not a culture: lit and on full
 * stores it grows 0.65 a day at 25 °C, short of a doubling and under half
 * Chlorella's culture maximum of 1.56 (Idris et al. 2014, Malays. J. Fundam.
 * Appl. Sci. 10:2), between the 0.34–0.43 Chlorella reaches on settled and nitrified
 * effluent and the 0.95 on rich centrate (Wang et al. 2010, Appl. Biochem.
 * Biotechnol. 162:1174). It needs richer water than film. A cycled tank's
 * trace of ammonia meets 6 % of its nitrogen need, a 2 ppm spike 80 %, and
 * 10 ppm of nitrate 83 %. Phosphate at 0.1 ppm meets a third of its need, a
 * fed tank's 2 ppm 91 %.
 *
 * Film is the stayer: a third of a doubling a day, so it takes a week or two
 * to show on the glass, but efficient on lean water — a cycled tank's trace of
 * ammonia meets 60 % of its nitrogen need, and 5 ppm of nitrate 83 %.
 *
 * A full habitat is as thick as a bloom gets to the eye: heavy green water's
 * 30 mg of dry cells a litre, about 450 µg of chlorophyll at 1.5 %, and a green
 * film's 0.75 mg a cm² of glass, set by hand to 110 mg of chlorophyll a m²:
 * stream algae turn a nuisance at 100–200 (Dodds & Welch 2000, J. N. Am.
 * Benthol. Soc. 19:186). Those grams are the bloom's whole measure: what it
 * fixes and burns, holds of the nutrients and takes from the light all read them.
 *
 * Green water sinks at what Chlorella vulgaris does in still water, 0.16 m a day
 * (Dicks 2011, MSc, Univ. Cape Town), in the 0.13–0.26 that thesis quotes for
 * freshwater greens. It decides whether a sunny window goes green: overfed and
 * fertilised, one is 54 % covered inside eight weeks at 0.128, 39 at 0.16 and 1
 * at 0.262, where it never blooms.
 *
 * Spores are a source term, read in coverage like the bloom they land in:
 * 0.005 % of the column a day for green water, 0.05 % of the surfaces for
 * film, which films a lit glass over in a week or two. Nothing a reader sees,
 * but an empty tank is never closed to either.
 *
 * Green water's quotas are planktonic chlorophytes'. N: PCLake greens 2–10 %
 * (Janse 2005); Bougaran 2010 S. minutum q₀ 3.5 %, q_max 12 %; Healey &
 * Hendzel 1980 severe deficiency under 4 %. P: PCLake 0.15–1.5 %; Bougaran 2010
 * q₀ 0.23 %, q_max 1.9 %. K: Gerloff & Fishbeck 1969 Chlorella critical 0.4 %;
 * Ho 2003 replete 2.2 %. Fe: Glaesener 2013 C. reinhardtii limited 30–90 ppm,
 * replete 140–400 ppm; Sunda & Huntsman 1995 70 ppm at maximum growth.
 *
 * Film's are periphyton's, per ash-free dry mass. N: Schmidt 2019 Droop Q_min
 * 3.4 %; Kahlert 1998 deficient under 4.8–5.3 %; Hillebrand & Sommer 1999
 * optimum 7.5–8.3 %. P: Schmidt 2019 Q_min 0.17 %; H&S 1999 optimum
 * 0.98–1.08 %; Fanta 2010 lab plateau 1.07 %. K and Fe have no periphyton
 * figures: green water's, on the same photosynthetic machinery.
 *
 * Nothing publishes a store's fill time; those are Tune's.
 */
export const ALGAE: Readonly<Record<AlgaeKind, AlgaeTraits>> = {
  greenWater: bloom({
    name: 'Green water',
    habitat: 'column',
    growthRate: 10,
    upkeepRate: 10,
    hardiness: 0.4,
    lowLight: 43.7,
    nutrientDemand: 'low',
    tolerableTemp: [12, 34],
    tolerablePH: [4.5, 9.5],
    co2HalfSaturation: 0.11,
    bicarbonateAffinity: 0.044,
    ammoniaHalfSaturation: 0.5,
    nitrateHalfSaturation: 2,
    phosphateHalfSaturation: 0.2,
    tissueDensity: 0.03,
    sinkingSpeed: 0.16,
    sporeRate: 0.0002,
    quotaMin: { nitrate: 25, phosphate: 1.5, potassium: 4, iron: 0.03 },
    quotaMax: { nitrate: 100, phosphate: 15, potassium: 22, iron: 0.2 },
    storeFillDays: 1.4,
  }),
  film: bloom({
    name: 'Film',
    habitat: 'surfaces',
    growthRate: 4,
    upkeepRate: 4,
    hardiness: 0.4,
    lowLight: 6,
    nutrientDemand: 'low',
    tolerableTemp: [12, 34],
    tolerablePH: [4.5, 9.5],
    co2HalfSaturation: 0.3,
    bicarbonateAffinity: 0.044,
    ammoniaHalfSaturation: 0.02,
    nitrateHalfSaturation: 1,
    phosphateHalfSaturation: 0.02,
    tissueDensity: 0.00075,
    sinkingSpeed: 0,
    sporeRate: 0.002,
    quotaMin: { nitrate: 34, phosphate: 1.7, potassium: 4, iron: 0.03 },
    quotaMax: { nitrate: 80, phosphate: 10, potassium: 22, iron: 0.2 },
    storeFillDays: 2.8,
  }),
};

export const ALGAE_KINDS = Object.keys(ALGAE) as readonly AlgaeKind[];
