/**
 * The flora pass — every plant and every kind of bloom through one hour of its
 * budget, on one law, so they fix carbon from one stock and fill their
 * stores from the pools in one call, none served before another.
 *
 * Plants read the blooms and the blooms read the planting as the hour starts,
 * so none sees another's hour until the next.
 */

import { produce } from 'immer';
import type { SimulationState, Plant } from '../state.js';
import type { Caused, LoneCause, PartOf } from '../core/causes.js';
import type { Effect } from '../core/effects.js';
import { countDeath } from '../core/deaths.js';
import { coverage, createLog, measured, type Happening, type LogSeverity, type LogText } from '../core/logging.js';
import { mapForms, mapNutrients, NUTRIENT_FORMS, type FormVector, type NutrientForm } from '../core/nutrients.js';
import { BED_NUTRIENT_KEYS, getPpm, STOCKS, type BedNutrientKey } from '../resources/index.js';
import { PLANT_SPECIES_DATA, growthFormOf, plantTraits, type PlantSpecies } from '../plants/species.js';
import type { PlantLight } from '../plants/canopy.js';
import { sizeOf } from '../plants/canopy.js';
import { readPlantLight } from '../plants/index.js';
import { createOffshoot, offshootStructure } from '../plants/create-plant.js';
import {
  ALGAE,
  ALGAE_KINDS,
  allelopathy,
  bloomFeeder,
  bloomFixer,
  bloomLight,
  bloomTissue,
  habitatGain,
  habitatSize,
  landSpores,
  mapKinds,
  coverageOf,
  sporeFixer,
  sporesBuilt,
  sporesUptake,
  sunkShare,
  type AlgaeKind,
  type BloomLight,
} from '../algae/index.js';
import { bloomShows } from '../alerts/bloom.js';
import { computeAlgaeVitality } from '../systems/algae-vitality.js';
import { carbonGases, offerCarbon, photosynthateOf, plantFixer } from '../systems/photosynthesis.js';
import {
  drawNutrients,
  ghDrawn,
  nutrientsIn,
  plantFeeder,
  poolDraws,
  tankPools,
  uptakeAlkalinity,
} from '../systems/nutrients.js';
import { computePlantVitality } from '../systems/plant-vitality.js';
import { buyOffshoot, stepFlora, storeRequest, takeUp, type FloraFluxes, type FloraStep } from '../systems/flora-budget.js';
import { floraPace, floraRepair, growthTaper, loseFlora } from '../systems/flora.js';
import { NO_STRESS, oxygenPace, repairAsked, totalBurned } from '../systems/reserve.js';
import { calculateO2Saturation } from '../core/gases.js';
import type { VitalityResult } from '../systems/vitality.js';
import { sum } from '../core/sum.js';
import { addOrganics, isNoFlow, type Organics } from '../core/organics.js';
import type { CarbonHour } from '../systems/gas-exchange.js';
import { bloomParams, unitParams } from './params.js';

/**
 * Dissolved O2 (mg/L) half-saturating the oxygen pace ω, read against
 * saturated water: it scales what a flora mobilises and burns, never the
 * upkeep it owes nor what it fixes.
 */
// Submerged tissue takes its oxygen out of the water across a boundary layer
// rather than out of air, so the limit a plant meets is diffusion into the
// leaf and not the mitochondrion's own affinity — macrophyte tissue starts
// losing respiratory rate below roughly 1–2 mg/L. Half rate at 0.5 leaves a
// healthy tank untouched and only bites where the tank is already in
// trouble.
export const FLORA_OXYGEN_HALF_SATURATION = 0.5;

/** A bloom's hour in the pass. */
export interface BloomHour {
  vitality: VitalityResult;
  light: BloomLight;
  /** What its budget did over the hour. */
  fluxes: FloraFluxes;
  /** Waste shed, apart from a die-back's one-off lump. */
  shedding: Organics;
  /** What sank out of the water, into the bed's mulm or, over a bare floor, the waste. */
  settled: Organics;
  /** mg of each form its stores and its spores took up from the water. */
  waterUptake: FormVector;
  /** g of structure its spores landed. */
  spores: number;
  /** Share of its assimilation ceiling the planting's exudates left it, 0–1. */
  allelopathy: number;
}

export interface FloraProcessingResult {
  state: SimulationState;
  /** Resource changes: O2, CO2, the water's nutrients and the bed's, GH, KH, waste. */
  effects: Effect[];
  /** Each plant's vitality this tick, in the handed `state.plants` order. */
  vitalities: VitalityResult[];
  /** The light each plant stood in this tick, in the same order. */
  light: PlantLight[];
  /** What each plant's budget did over the hour, in the same order. */
  fluxes: FloraFluxes[];
  /** Waste the plants shed this tick, apart from a death's one-off lump. */
  shedding: Organics;
  /** mg of each form the plants' stores took up from the water. */
  waterUptake: FormVector;
  algae: Record<AlgaeKind, BloomHour>;
}

const sumForms = (vectors: readonly FormVector[]): FormVector =>
  mapForms((f) => sum(vectors.map((vector) => vector[f])));

const moved = (resource: NutrientForm | BedNutrientKey | 'oxygen' | 'co2' | 'gh' | 'kh', delta: number, by: Caused): Effect[] =>
  delta !== 0 ? [{ tier: 'active', resource, delta, ...by }] : [];

const wasted = (waste: Organics, cause: LoneCause, resource: 'waste' | 'mulm' = 'waste'): Effect[] =>
  isNoFlow(waste) ? [] : [{ tier: 'active', resource, delta: waste, cause }];

/** The gases the flora's hour runs on. */
export interface FloraGases {
  /** Dissolved O₂ it breathes on, mg/L. */
  oxygen: number;
  /** The CO₂'s hour, which its carbon comes out of. */
  co2: CarbonHour;
}

/** The flora's hour on one level of oxygen. */
export interface FloraBreath {
  /** What its budgets fix and burn. */
  gases: Effect[];
  /** The hour lived out: condition moved, tissue shed, the dead gone, offshoots cut loose and spores landed. */
  settle: () => FloraProcessingResult;
}

/** The flora's hour up to where it breathes: lit, fed, and offered its carbon. */
export interface FloraHour {
  /** What it takes up of the water's nutrients, hardness with them, and of the bed's. */
  uptake: Effect[];
  /** Its budgets on `oxygen` mg/L. */
  breathe: (oxygen: number) => FloraBreath;
}

export function processFlora(state: SimulationState, { oxygen, co2 }: FloraGases): FloraProcessingResult {
  return openFlora(state, co2).breathe(oxygen).settle();
}

/** What every unit of a species shares this hour, worked out once for the species. */
function perSpecies<T>(read: (species: PlantSpecies) => T): (species: PlantSpecies) => T {
  const known = new Map<PlantSpecies, T>();
  return (species) => {
    if (!known.has(species)) known.set(species, read(species));
    return known.get(species)!;
  };
}

export function openFlora(state: SimulationState, carbon: CarbonHour): FloraHour {
  const { resources } = state;
  const waterVolume = resources.water;

  // 1. Light, the hour's pace, and where each one feeds.
  const light = readPlantLight(state);
  const saturation = calculateO2Saturation(resources.temperature);
  const pools = tankPools(state);
  const bloomStress = allelopathy(state.plants, waterVolume);
  const speciesHour = perSpecies((species) => ({
    traits: plantTraits(species),
    pace: floraPace(plantTraits(species), resources.temperature),
    draws: poolDraws(pools, plantFeeder(species)),
  }));
  const plants = state.plants.map((plant, i) => {
    const { traits, pace, draws } = speciesHour(plant.species);
    return {
      traits,
      budget: plant.budget,
      condition: plant.condition,
      p: unitParams(plant),
      draws,
      room: growthTaper(sizeOf(plant)),
      pace,
      fixer: plantFixer(plant, light[i].par, pace),
      stress: NO_STRESS,
    };
  });
  const blooms = ALGAE_KINDS.map((kind) => {
    const traits = ALGAE[kind];
    const { budget, condition } = state.algae[kind];
    const habitat = habitatSize(traits.habitat, state);
    const lit = bloomLight(resources, habitatGain(traits.habitat, state), traits);
    const room = growthTaper(coverageOf(budget.structure, habitat, traits));
    const pace = floraPace(traits, resources.temperature);
    return {
      kind,
      traits,
      budget,
      condition,
      habitat,
      light: lit,
      p: bloomParams(kind),
      draws: poolDraws(pools, bloomFeeder(traits)),
      room,
      spores: bloomTissue(traits.sporeRate * room, habitat, traits),
      pace,
      fixer: bloomFixer(state.algae[kind], lit, pace, bloomStress, traits),
      stress: bloomStress,
    };
  });
  const flora = [...plants, ...blooms];
  const plantCount = plants.length;
  const kinds = blooms.length;

  // 2. What light and carbon offer every fixer, and every kind's spores, all
  // drawn on the one stock of carbon.
  const offered = offerCarbon(
    [...flora.map(({ fixer }) => fixer), ...blooms.map(({ spores, traits }) => sporeFixer(spores, traits))],
    carbon,
    waterVolume
  ).map(photosynthateOf);

  // 3. The water and the bed fill every store, and build the spores, at once.
  const delivery = drawNutrients(
    [
      ...flora.map(({ budget, p, draws, pace }) => ({ asked: storeRequest(budget, p, pace.supply), draws })),
      ...blooms.map(({ p, draws, spores }) => ({ asked: mapNutrients((n) => p.qMin[n] * spores), draws })),
    ],
    pools
  );
  const sporesFrom = plantCount + kinds;
  const spores = blooms.map(({ p }, k) => sporesBuilt(offered[sporesFrom + k], delivery.delivered[sporesFrom + k], p));
  const taken = delivery.uptake.map((byPool, i) => {
    if (i < sporesFrom) return byPool;
    const k = i - sporesFrom;
    return byPool.map((forms) => sporesUptake(forms, delivery.delivered[i], spores[k], blooms[k].p));
  });
  const fromWater = taken.map(([water]) => water);
  const plantUptake = sumForms(fromWater.slice(0, plantCount));
  const bloomUptakes = blooms.map((_, k) => sumForms([fromWater[plantCount + k], fromWater[sporesFrom + k]]));
  const algaeUptake = sumForms(bloomUptakes);
  const fromBed = sumForms(taken.map(([, bed]) => bed));
  const nitrogen = nutrientsIn(sumForms([...fromWater, fromBed])).nitrate;
  const ghPerNitrogen = nitrogen > 0 ? ghDrawn(nitrogen, resources) / nitrogen : 0;
  const uptakeBy = (part: PartOf<'uptake'>, drawn: FormVector, uptake: FormVector): Effect[] => {
    const by = { cause: 'uptake', part } as const;
    return [
      ...NUTRIENT_FORMS.flatMap((f) => moved(f, -drawn[f], by)),
      ...moved('gh', -ghPerNitrogen * nutrientsIn(uptake).nitrate, by),
      ...moved('kh', uptakeAlkalinity(uptake), by),
    ];
  };
  const uptakeEffects = [
    ...uptakeBy('plants', plantUptake, sumForms([plantUptake, fromBed])),
    ...uptakeBy('algae', algaeUptake, algaeUptake),
    ...BED_NUTRIENT_KEYS.flatMap((stock) => moved(stock, -fromBed[STOCKS[stock].nutrient.of], { cause: 'root-uptake' })),
  ];

  const budgets = flora.map(({ budget, condition, p, pace, room, stress, traits }, i) => {
    const fed = takeUp(budget, delivery.delivered[i]);
    return {
      fed,
      hour: {
        offered: offered[i],
        tau: pace.tau,
        room,
        stress,
        healing: repairAsked(fed, p, condition, pace.supply, floraRepair(traits)),
      },
    };
  });
  const landed = carbonGases(sum(spores.map(({ structure }) => structure)));

  // 4. Each budget's hour on what it is offered.
  const breathe = (oxygen: number): FloraBreath => {
    const omega = oxygenPace(oxygen, saturation, FLORA_OXYGEN_HALF_SATURATION);
    const steps = budgets.map(({ fed, hour }, i) => stepFlora(fed, flora[i].p, { ...hour, omega }));
    const fixed = carbonGases(sum(steps.map(({ fluxes }) => fluxes.assimilated)));
    const respired = carbonGases(sum(steps.map(({ fluxes }) => totalBurned(fluxes))));
    const gases = [
      ...moved('co2', -getPpm(fixed.co2, waterVolume), { cause: 'photosynthesis' }),
      ...moved('oxygen', getPpm(fixed.oxygen, waterVolume), { cause: 'photosynthesis' }),
      ...moved('co2', -getPpm(landed.co2, waterVolume), { cause: 'spores' }),
      ...moved('oxygen', getPpm(landed.oxygen, waterVolume), { cause: 'spores' }),
      ...moved('co2', getPpm(respired.co2, waterVolume), { cause: 'respiration' }),
      ...moved('oxygen', -getPpm(respired.oxygen, waterVolume), { cause: 'respiration' }),
    ];
    return { gases, settle: () => settle(steps, gases) };
  };

  const settle = (steps: readonly FloraStep[], gases: readonly Effect[]): FloraProcessingResult => {
    // 5. Condition.
    const vitalities = state.plants.map((plant, i) =>
      computePlantVitality({
        plant,
        params: plants[i].p,
        fluxes: steps[i].fluxes,
        resources,
        waterVolume,
        light: light[i],
      })
    );
    const bloomVitalities = blooms.map((b, k) =>
      computeAlgaeVitality({
        bloom: state.algae[b.kind],
        fluxes: steps[plantCount + k].fluxes,
        traits: b.traits,
        params: b.p,
        resources,
      })
    );
    const conditions = [...vitalities, ...bloomVitalities].map((vitality) => vitality.newCondition);

    // 6. Losses: low condition sheds, suspended cells sink, condition 0 kills.
    const plantLosses = plants.map(({ p }, i) => loseFlora(steps[i].state, p, conditions[i]));
    const bloomLosses = blooms.map(({ p, traits }, k) =>
      loseFlora(steps[plantCount + k].state, p, conditions[plantCount + k], sunkShare(traits, state))
    );
    const plantShedding = addOrganics(...plantLosses.map((loss) => loss.shed));
    const effects = [
      ...uptakeEffects,
      ...gases,
      ...wasted(plantShedding, 'plant-shedding'),
      ...wasted(addOrganics(...plantLosses.map((loss) => loss.died)), 'plant-death'),
      ...wasted(addOrganics(...bloomLosses.map((loss) => loss.shed)), 'algae-shedding'),
      ...wasted(addOrganics(...bloomLosses.map((loss) => loss.died)), 'algae-death'),
      ...wasted(
        addOrganics(...bloomLosses.map((loss) => loss.settled)),
        'algae-settling',
        state.equipment.substrate.type === 'none' ? 'waste' : 'mulm'
      ),
    ];

    // 7. A buffer that holds a unit cuts it loose.
    const offshoots = state.plants.map((plant, i) => {
      const survivor = plantLosses[i].survivor;
      if (survivor === null) return null;
      return buyOffshoot(survivor, plants[i].p, offshootStructure(plant.species));
    });

    // 8. Offshoots and spores join, the survivors age a tick. An offshoot's id and vigour come off the tank's stream.
    const newState = produce(state, (draft) => {
      const log = (severity: LogSeverity, text: string | LogText, event: Happening): void => {
        draft.logs.push(createLog(draft.tick, 'simulation', severity, text, event));
      };

      const survivors: Plant[] = [];
      const born: Plant[] = [];
      state.plants.forEach((plant, i) => {
        const species = PLANT_SPECIES_DATA[plant.species];
        const { survivor } = plantLosses[i];
        if (survivor === null) {
          countDeath(draft, 'plants');
          log('warning', `${species.name} died from poor conditions`, 'plant-died');
          return;
        }
        const bought = offshoots[i];
        const parent: Plant = {
          ...plant,
          budget: bought?.parent ?? survivor,
          condition: conditions[i],
          age: plant.age + 1,
        };
        survivors.push(parent);
        if (bought) {
          born.push(createOffshoot(parent, bought.offshoot, draft.rng));
          log('info', `${species.name} ${growthFormOf(plant.species).offshootVerb}`, 'plant-propagated');
        }
      });
      draft.plants = [...survivors, ...born];

      blooms.forEach(({ kind, traits, habitat }, k) => {
        const { survivor } = bloomLosses[k];
        const condition = conditions[plantCount + k];
        const lost = coverageOf(steps[plantCount + k].state.structure, habitat, traits);
        if (survivor === null && bloomShows(lost)) {
          countDeath(draft, 'blooms');
          log('warning', measured`${traits.name} died back from ${coverage(lost)} coverage`, 'algae-died');
        }
        draft.algae[kind] = landSpores(survivor === null ? null : { budget: survivor, condition }, spores[k]);
      });
    });

    return {
      state: newState,
      effects,
      vitalities,
      light,
      fluxes: steps.slice(0, plantCount).map(({ fluxes }) => fluxes),
      shedding: plantShedding,
      waterUptake: plantUptake,
      algae: mapKinds((_, k) => ({
        vitality: bloomVitalities[k],
        light: blooms[k].light,
        fluxes: steps[plantCount + k].fluxes,
        shedding: bloomLosses[k].shed,
        settled: bloomLosses[k].settled,
        waterUptake: bloomUptakes[k],
        spores: spores[k].structure,
        allelopathy: bloomStress.assimilation,
      })),
    };
  };

  return { uptake: uptakeEffects, breathe };
}
