/**
 * The flora fed: one solve of the carbon and one draw on the pools for all of
 * them, spores included, so none is served before another; what each then opens
 * its budget on, and what all of them took.
 */

import type { AlgaeState, FloraState, Plant, Resources } from '../tank/state.js';
import { answersTo } from '../base/answers.js';
import type { PartOf } from '../tank/causes.js';
import { moved, type Effect } from '../tank/effects.js';
import { mapForms, NUTRIENT_FORMS, type FormVector, type NutrientVector } from '../base/nutrients.js';
import { sum } from '../base/sum.js';
import { sporesBuilt, sporesUptake } from './algae/index.js';
import type { AlgaeKind } from '../tank/species.js';
import type { PlantLight } from '../tank/conditions.js';
import { getPpm } from '../base/concentration.js';
import { BED_NUTRIENT_KEYS, STOCKS } from '../tank/resources/index.js';
import { floraRepair } from './flora.js';
import { takeUp, type FloraBudgetHour, type FloraParams } from './flora-budget.js';
import type { CarbonHour } from '../water/gas-exchange.js';
import { drawNutrients, ghDrawn, nutrientsIn, uptakeAlkalinity, type PerPool, type TankPools } from './nutrients.js';
import { carbonGases, offerCarbon, photosynthateOf } from './photosynthesis.js';
import { repairAsked } from '../organism/reserve.js';
import type { Asking, BloomUnit, PlantUnit } from './units.js';

/** mg of each form from the water, and from the bed. */
type Uptake = PerPool<TankPools, FormVector>;

/** What the carbon and the pools serve one of them. */
interface Served {
  /** Grams of photosynthate. */
  offered: number;
  delivered: NutrientVector;
  uptake: Uptake;
}

/** One of the flora ready for its budget's hour: fed, and offered its carbon. */
interface Fed {
  p: FloraParams;
  budget: FloraState;
  hour: Omit<FloraBudgetHour, 'omega'>;
  uptake: Uptake;
}

export interface OpenPlant extends Fed {
  /** As the hour found it. */
  found: Plant;
  light: PlantLight;
}

export interface OpenBloom extends Fed {
  kind: AlgaeKind;
  /** As the hour found it. */
  found: AlgaeState;
  /** cm² or litres it has to fill. */
  habitat: number;
  /** Share of it that sinks out of the water over the hour. */
  sinking: number;
  spores: FloraState;
  sporesUptake: Uptake;
}

/** What the tank serves each of these, all of them asking at once. */
export const serveAll = (asking: readonly Asking[], carbon: CarbonHour, pools: TankPools, litres: number): ((unit: Asking) => Served) =>
  answersTo(asking, (units) => {
    const offered = offerCarbon(units.map(({ fixer }) => fixer), carbon, litres);
    const { delivered, uptake } = drawNutrients(units.map(({ request }) => request), pools);
    return units.map((_, i) => ({ offered: photosynthateOf(offered[i]), delivered: delivered[i], uptake: uptake[i] }));
  });

function feed({ found, traits, p, pace, room }: PlantUnit | BloomUnit, { offered, delivered, uptake }: Served): Fed {
  const budget = takeUp(found.budget, delivered);
  const healing = repairAsked(budget, p, found.condition, pace.supply, floraRepair(traits));
  return { p, budget, hour: { offered, tau: pace.tau, room, healing }, uptake };
}

export const openPlant = (unit: PlantUnit, served: Served): OpenPlant => ({ ...feed(unit, served), found: unit.found, light: unit.light });

/** `sown` is what its spores are served. */
export function openBloom(unit: BloomUnit, served: Served, sown: Served, sinking: number): OpenBloom {
  const { kind, found, habitat, p } = unit;
  const spores = sporesBuilt(sown.offered, sown.delivered, p);
  const [fromWater, fromBed] = sown.uptake.map((forms) => sporesUptake(forms, sown.delivered, spores, p));
  return { ...feed(unit, served), kind, found, habitat, sinking, spores, sporesUptake: [fromWater, fromBed] };
}

const sumForms = (vectors: readonly FormVector[]): FormVector =>
  mapForms((f) => sum(vectors.map((vector) => vector[f])));

/** What they take up of the water's nutrients, hardness with them, and of the bed's. */
export function uptakeEffects(plants: readonly OpenPlant[], blooms: readonly OpenBloom[], water: Resources): Effect[] {
  const taken = [...plants, ...blooms].map(({ uptake }) => uptake).concat(blooms.map(({ sporesUptake }) => sporesUptake));
  const byPlants = sumForms(plants.map(({ uptake: [fromWater] }) => fromWater));
  const byBlooms = sumForms(blooms.map(({ uptake, sporesUptake }) => sumForms([uptake[0], sporesUptake[0]])));
  const fromBed = sumForms(taken.map(([, bed]) => bed));
  const nitrogen = nutrientsIn(sumForms([...taken.map(([fromWater]) => fromWater), fromBed])).nitrate;
  const ghPerNitrogen = nitrogen > 0 ? ghDrawn(nitrogen, water) / nitrogen : 0;
  const by = (part: PartOf<'uptake'>, drawn: FormVector, uptake: FormVector): Effect[] => {
    const cause = { cause: 'uptake', part } as const;
    return [
      ...NUTRIENT_FORMS.flatMap((f) => moved(f, -drawn[f], cause)),
      ...moved('gh', -ghPerNitrogen * nutrientsIn(uptake).nitrate, cause),
      ...moved('kh', uptakeAlkalinity(uptake), cause),
    ];
  };
  return [
    ...by('plants', byPlants, sumForms([byPlants, fromBed])),
    ...by('algae', byBlooms, byBlooms),
    ...BED_NUTRIENT_KEYS.flatMap((stock) => moved(stock, -fromBed[STOCKS[stock].nutrient.of], { cause: 'root-uptake' })),
  ];
}

/** What the spores these land fix, whatever they breathe. */
export function sporingEffects(blooms: readonly OpenBloom[], water: number): Effect[] {
  const landed = carbonGases(sum(blooms.map(({ spores }) => spores.structure)));
  return [
    ...moved('co2', -getPpm(landed.co2, water), { cause: 'spores' }),
    ...moved('oxygen', getPpm(landed.oxygen, water), { cause: 'spores' }),
  ];
}
