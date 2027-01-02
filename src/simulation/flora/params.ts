/**
 * Each kind of flora's budget: carbon off the plants' photosynthesis and
 * respiration rates, so a gram of tissue fixes and burns what its rate
 * units do, and Droop quotas off `PLANT_QUOTAS` or a bloom kind's traits.
 */

import type { Plant } from '../state.js';
import { mapNutrients, type NutrientVector } from '../core/nutrients.js';
import { CO2_TO_CH2O_MASS_RATIO, MG_PER_G, N_TO_NO3_MASS_RATIO, P_TO_PO4_MASS_RATIO } from '../core/chemistry.js';
import { HOURS_PER_DAY } from '../core/clock.js';
import { TISSUE_PER_RATE_UNIT } from '../systems/flora.js';
import type { FloraParams } from '../systems/flora-budget.js';
import { plantTraits } from '../plants/species.js';
import type { AlgaeKind, PlantSpecies } from '../tank/species.js';
import { ALGAE, type AlgaeTraits } from '../algae/traits.js';

/** Photosynthesis rate per rate unit of leaf at growth rate 1, per hour. */
// Quoted at 20 °C from 25 °C readings, 1.42× higher on the Arrhenius rise.
export const BASE_PHOTOSYNTHESIS_RATE = 0.7;

/**
 * mg of CO2 carried by one rate unit — an hour of 500 cm² of leaf at growth
 * rate 1 under saturating light and carbon at 25 °C. Photosynthesis fixes it into
 * photosynthate and burning that releases it: one reaction run both ways, so
 * one yield. The oxygen partner derives at `CO2_TO_O2_MASS_RATIO`.
 */
// Pinned against a grown-in planted 150 L — three
// swords, four monte carlo patches, two java ferns and an anubias, all full:
// 13.4 rate units of leaf, 13.3 at their growth rates — which makes 0.5–1
// mg/L/h of gross oxygen through the photoperiod. A rate unit is an hour of
// 500 cm² of leaf at growth rate 1, at 25 °C, full carbon *and* saturating
// light.
// Under the planted preset's 90 PAR and 0.5 bps that tank admits 14–32.
export const CO2_PER_RATE_UNIT = 30.0;

/** Respiration rate per rate unit of leaf at upkeep rate 1, per hour. */
// Maintenance, owed 24/7 — 3 % of the rate at saturating light and carbon
// for a leaf at growth rate 1, from 2 % of a monte carlo's to 6 % of an
// anubias's by the pace each owes at (`UPKEEP_EXPONENT`), the low end of the
// 5–15 % the macrophyte literature reports. On the 1.2 mg/L a room's air
// alone holds it is 10–13 % of what each actually fixes.
export const BASE_RESPIRATION_RATE = 0.021;

/** Power of its growth rate a plant's upkeep rate runs at: 1 owes in step with what it fixes, 0 the same whatever its pace. */
// From the slow isoetids to the fast elodeids of lakes, submerged leaves
// differ 25-fold in the most they photosynthesise and only fourfold in what
// they respire in the dark (Nielsen & Sand-Jensen 1989, in Pedersen, Colmer &
// Sand-Jensen 2013, Front. Plant Sci. 4:140): log 4 / log 25. Both spans are
// per dry mass, where the same leaves span only some eightfold in
// photosynthesis per surface area, and the engine rates a leaf by its area at
// one mass per area for every species. So this is a scaling borrowed from
// across lake plants, not a figure measured on the roster.
export const UPKEEP_EXPONENT = 0.43;

/** κ: share of what a plant's reserve mobilises that goes to its soma; the rest fills its offshoot buffer. */
// DEB's usual 0.8, the generalised animal's (Kooijman 2010, Table 8.1).
export const SOMA_SHARE = 0.8;

// κ_G, the full reserve and the stores' fill time are Tune's: nothing checked
// against its source fixes them for a submerged plant.

/** κ_G: share of what a gram of new structure costs that ends up in it; the rest is burned building it. */
export const GROWTH_EFFICIENCY = 0.8;

/** [E_m]: grams of reserve a gram of structure holds when full. */
export const RESERVE_CAPACITY = 0.2;

type Quotas = Pick<AlgaeTraits, 'quotaMin' | 'quotaMax' | 'storeFillDays'>;

/**
 * Every plant's: mg of each nutrient's element — N, P, K, Fe — in a gram of its
 * structure at the least, Q_min, and with every store full, Q_max; and the days
 * an empty store takes to fill at saturating concentration, at its opening rate
 * and 20 °C.
 */
// Plants share one composition, macrophyte dry-weight figures × 1.25 for ash.
// N: PCLake submerged vegetation 1.0–3.5 % (Janse 2005); Gerloff 1975 culture
// floors 0.4–1.1 %, maxima 3.3–4.3 %; critical 1.3 % (Gerloff & Krombholz
// 1966). P: PCLake 0.08–0.35 %; Gerloff 1975 floors 0.03–0.06 %, maxima
// 0.35–0.73 %; critical 0.13 % (G&K 1966). K: Gerloff 1975 floors 0.25–0.3 %,
// maxima 1.1–5.1 %; Linn 1973 survey mean 1.54 %. Fe: Gerloff 1975 Elodea
// floor 40 ppm, culture maximum 219 ppm.
export const PLANT_QUOTAS: Quotas = {
  quotaMin: { nitrate: 12, phosphate: 0.8, potassium: 4, iron: 0.05 },
  quotaMax: { nitrate: 45, phosphate: 6, potassium: 25, iron: 0.25 },
  storeFillDays: 4.25,
};

const NUTRIENT_PER_ELEMENT: Readonly<NutrientVector> = {
  nitrate: N_TO_NO3_MASS_RATIO,
  phosphate: P_TO_PO4_MASS_RATIO,
  potassium: 1,
  iron: 1,
};

const inEngineUnits = (quota: Readonly<NutrientVector>): NutrientVector =>
  mapNutrients((n) => quota[n] * NUTRIENT_PER_ELEMENT[n]);

function floraParams(
  { growthRate, upkeepRate }: Pick<AlgaeTraits, 'growthRate' | 'upkeepRate'>,
  kappa: number,
  { quotaMin, quotaMax, storeFillDays }: Quotas,
  vigour = 0
): FloraParams {
  const photosynthatePerGram = (CO2_PER_RATE_UNIT * CO2_TO_CH2O_MASS_RATIO) / (MG_PER_G * TISSUE_PER_RATE_UNIT);
  const pAm = (1 + vigour) * growthRate * BASE_PHOTOSYNTHESIS_RATE * photosynthatePerGram;
  return {
    pAm,
    v: pAm / RESERVE_CAPACITY,
    kappa,
    pM: upkeepRate * BASE_RESPIRATION_RATE * photosynthatePerGram,
    EG: 1 / GROWTH_EFFICIENCY,
    kappaG: GROWTH_EFFICIENCY,
    qMin: inEngineUnits(quotaMin),
    qMax: inEngineUnits(quotaMax),
    storeFillRate: mapNutrients(() => 1 / (storeFillDays * HOURS_PER_DAY)),
  };
}

/** A unit's params: its species', its assimilation ceiling lifted by `1 + vigour`. */
export const unitParams = ({ species, vigour }: Pick<Plant, 'species' | 'vigour'>): FloraParams => {
  const { growthRate } = plantTraits(species);
  const upkeepRate = growthRate ** UPKEEP_EXPONENT;
  return floraParams({ growthRate, upkeepRate }, SOMA_SHARE, PLANT_QUOTAS, vigour);
};

export const plantParams = (species: PlantSpecies): FloraParams => unitParams({ species, vigour: 0 });

/** A bloom's growth is its reproduction: it keeps no offshoot buffer, so its whole mobilisation goes to the soma. */
export const bloomParams = (kind: AlgaeKind): FloraParams => floraParams(ALGAE[kind], 1, ALGAE[kind]);
