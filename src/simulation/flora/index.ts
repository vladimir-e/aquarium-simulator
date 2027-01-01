/**
 * The flora pass — every plant and every kind of bloom through one hour of its
 * budget, on one law, so they fix carbon from one stock and fill their
 * stores from the pools in one call, none served before another.
 *
 * Plants read the blooms and the blooms read the planting as the hour starts,
 * so none sees another's hour until the next.
 */

import { produce } from 'immer';
import type { Conditions } from '../conditions.js';
import type { AlgaeState, Plant, Resources, SimulationState } from '../state.js';
import type { Booked, Levels } from '../system.js';
import { answersTo } from '../core/answers.js';
import type { Caused, LoneCause, PartOf } from '../core/causes.js';
import type { Effect } from '../core/effects.js';
import { countDeath } from '../core/deaths.js';
import { coverage, createLog, measured, type Happening, type LogSeverity, type LogText } from '../core/logging.js';
import { mapForms, mapNutrients, NUTRIENT_FORMS, type FormVector, type NutrientForm, type NutrientVector } from '../core/nutrients.js';
import { BED_NUTRIENT_KEYS, getPpm, STOCKS, type BedNutrientKey } from '../resources/index.js';
import { PLANT_SPECIES_DATA, growthFormOf, plantTraits, type PlantSpecies } from '../plants/species.js';
import { sizeOf } from '../plants/canopy.js';
import type { PlantLight } from '../plants/canopy.js';
import { createOffshoot, offshootStructure } from '../plants/create-plant.js';
import {
  ALGAE,
  ALGAE_KINDS,
  allelopathy,
  bloomFeeder,
  bloomFixer,
  bloomTissue,
  habitatSize,
  landSpores,
  coverageOf,
  sporeFixer,
  sporesBuilt,
  sporesUptake,
  sunkShare,
  type AlgaeKind,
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
  type PerPool,
  type TankPools,
} from '../systems/nutrients.js';
import { computePlantVitality } from '../systems/plant-vitality.js';
import {
  buyOffshoot,
  stepFlora,
  storeRequest,
  takeUp,
  type FloraBudgetHour,
  type FloraFluxes,
  type FloraParams,
  type FloraState,
  type FloraStep,
} from '../systems/flora-budget.js';
import { floraPace, floraRepair, growthTaper, loseFlora } from '../systems/flora.js';
import { NO_STRESS, oxygenPace, repairAsked, totalBurned, type DebStress } from '../systems/reserve.js';
import type { VitalityResult } from '../systems/vitality.js';
import { sum } from '../core/sum.js';
import { addOrganics, isNoFlow, type Organics } from '../core/organics.js';
import { gasHours, netSource, type CarbonHour } from '../systems/gas-exchange.js';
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
  /** What the hour left: tissue shed and the dead, as waste, and what sank. */
  effects: Effect[];
  /** Each plant's vitality this tick, in the handed `state.plants` order. */
  vitalities: VitalityResult[];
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
  delta !== 0 ? [{ resource, delta, ...by }] : [];

const wasted = (waste: Organics, cause: LoneCause, resource: 'waste' | 'mulm' = 'waste'): Effect[] =>
  isNoFlow(waste) ? [] : [{ resource, delta: waste, cause }];

/** One of the flora ready for its budget's hour: fed, and offered its carbon. */
interface OpenUnit {
  p: FloraParams;
  fed: FloraState;
  hour: Omit<FloraBudgetHour, 'omega' | 'stress'> & { stress: Readonly<DebStress> };
}

export interface OpenPlant extends OpenUnit {
  /** As the hour found it. */
  plant: Plant;
  light: PlantLight;
}

export interface OpenBloom extends OpenUnit {
  kind: AlgaeKind;
  /** As the hour found it. */
  bloom: AlgaeState;
  /** cm² or litres it has to fill. */
  habitat: number;
  /** Share of it that sinks out of the water over the hour. */
  sinking: number;
  spores: FloraState;
  /** mg of each form it and its spores take up from the water. */
  waterUptake: FormVector;
}

/** The flora's hour up to the oxygen it breathes: lit, fed, and offered its carbon. */
export interface OpenFlora {
  /** The water it opens on. */
  resources: Resources;
  /** mg/L of O₂ that water holds in balance with the air. */
  saturation: number;
  /** What it takes up of the water's nutrients, hardness with them, and of the bed's. */
  uptake: Effect[];
  /** mg of each form the plants take up from the water. */
  plantUptake: FormVector;
  /** What the spores it lands fix, whatever it breathes. */
  sporing: Effect[];
  plants: OpenPlant[];
  blooms: OpenBloom[];
}

type Lived<Unit extends OpenUnit> = Unit & { step: FloraStep };

/** The flora's hour on one level of oxygen. */
export interface FloraResponse {
  /** What its budgets and its spores fix, and what they burn. */
  effects: Effect[];
  plants: Lived<OpenPlant>[];
  blooms: Lived<OpenBloom>[];
}

/** What every unit of a species shares this hour, worked out once for the species. */
function perSpecies<T>(read: (species: PlantSpecies) => T): (species: PlantSpecies) => T {
  const known = new Map<PlantSpecies, T>();
  return (species) => {
    if (!known.has(species)) known.set(species, read(species));
    return known.get(species)!;
  };
}

/** What the pools serve one request. */
interface Meal {
  delivered: NutrientVector;
  /** mg of each form from the water, and from the bed. */
  uptake: PerPool<TankPools, FormVector>;
}

export function open({ state, held }: Pick<Booked, 'state' | 'held'>, conditions: Conditions): OpenFlora {
  const { resources } = state;
  const waterVolume = resources.water;
  const carbon: CarbonHour = { ...gasHours(state, conditions).co2, source: netSource(held).co2 };

  // 1. The hour's pace, and where each one feeds.
  const { light, saturation } = conditions;
  const pools = tankPools(state);
  const bloomStress = allelopathy(state.plants, waterVolume);
  const speciesHour = perSpecies((species) => ({
    traits: plantTraits(species),
    pace: floraPace(plantTraits(species), resources.temperature),
    draws: poolDraws(pools, plantFeeder(species)),
  }));
  const plants = state.plants.map((plant, i) => {
    const { traits, pace, draws } = speciesHour(plant.species);
    const p = unitParams(plant);
    return {
      plant,
      light: light.plants[i],
      traits,
      budget: plant.budget,
      condition: plant.condition,
      p,
      room: growthTaper(sizeOf(plant)),
      pace,
      stress: NO_STRESS,
      fixer: plantFixer(plant, light.plants[i].par, pace),
      request: { asked: storeRequest(plant.budget, p, pace.supply), draws },
    };
  });
  const blooms = ALGAE_KINDS.map((kind) => {
    const traits = ALGAE[kind];
    const bloom = state.algae[kind];
    const { budget, condition } = bloom;
    const habitat = habitatSize(traits.habitat, state);
    const room = growthTaper(coverageOf(budget.structure, habitat, traits));
    const pace = floraPace(traits, resources.temperature);
    const p = bloomParams(kind);
    const draws = poolDraws(pools, bloomFeeder(traits));
    const spores = bloomTissue(traits.sporeRate * room, habitat, traits);
    return {
      kind,
      bloom,
      habitat,
      traits,
      budget,
      condition,
      p,
      room,
      pace,
      stress: bloomStress,
      fixer: bloomFixer(bloom, light.blooms[kind], pace, bloomStress, traits),
      request: { asked: storeRequest(budget, p, pace.supply), draws },
      spores: {
        fixer: sporeFixer(spores, traits),
        request: { asked: mapNutrients((n) => p.qMin[n] * spores), draws },
      },
    };
  });
  const all = [...plants, ...blooms, ...blooms.map(({ spores }) => spores)];

  // 2. What light and carbon offer every fixer, and every kind's spores, all
  // drawn on the one stock of carbon.
  const offeredTo = answersTo(
    all.map(({ fixer }) => fixer),
    (fixers) => offerCarbon(fixers, carbon, waterVolume).map(photosynthateOf)
  );

  // 3. The water and the bed fill every store, and build the spores, at once.
  const servedTo = answersTo(
    all.map(({ request }) => request),
    (requests): Meal[] => {
      const { delivered, uptake } = drawNutrients(requests, pools);
      return requests.map((_, i) => ({ delivered: delivered[i], uptake: uptake[i] }));
    }
  );
  const ready = ({ budget, condition, p, pace, room, stress, traits, fixer, request }: (typeof plants)[number] | (typeof blooms)[number]): OpenUnit => {
    const fed = takeUp(budget, servedTo(request).delivered);
    return {
      p,
      fed,
      hour: {
        offered: offeredTo(fixer),
        tau: pace.tau,
        room,
        stress,
        healing: repairAsked(fed, p, condition, pace.supply, floraRepair(traits)),
      },
    };
  };
  const ownUptake = ({ request }: Pick<(typeof all)[number], 'request'>): Meal['uptake'] => servedTo(request).uptake;
  const spored = blooms.map((unit) => {
    const { delivered, uptake } = servedTo(unit.spores.request);
    const spores = sporesBuilt(offeredTo(unit.spores.fixer), delivered, unit.p);
    const [fromWater, fromBed] = uptake.map((forms) => sporesUptake(forms, delivered, spores, unit.p));
    return { unit, spores, uptake: [fromWater, fromBed] as const };
  });
  const openBlooms = spored.map(({ unit, spores, uptake }): OpenBloom => ({
    ...ready(unit),
    kind: unit.kind,
    bloom: unit.bloom,
    habitat: unit.habitat,
    sinking: sunkShare(unit.traits, state, conditions),
    spores,
    waterUptake: sumForms([ownUptake(unit)[0], uptake[0]]),
  }));
  const landed = carbonGases(sum(spored.map(({ spores }) => spores.structure)));

  const taken = [...plants.map(ownUptake), ...blooms.map(ownUptake), ...spored.map(({ uptake }) => uptake)];
  const plantUptake = sumForms(plants.map((unit) => ownUptake(unit)[0]));
  const algaeUptake = sumForms(openBlooms.map(({ waterUptake }) => waterUptake));
  const fromBed = sumForms(taken.map(([, bed]) => bed));
  const nitrogen = nutrientsIn(sumForms([...taken.map(([water]) => water), fromBed])).nitrate;
  const ghPerNitrogen = nitrogen > 0 ? ghDrawn(nitrogen, resources) / nitrogen : 0;
  const uptakeBy = (part: PartOf<'uptake'>, drawn: FormVector, uptake: FormVector): Effect[] => {
    const by = { cause: 'uptake', part } as const;
    return [
      ...NUTRIENT_FORMS.flatMap((f) => moved(f, -drawn[f], by)),
      ...moved('gh', -ghPerNitrogen * nutrientsIn(uptake).nitrate, by),
      ...moved('kh', uptakeAlkalinity(uptake), by),
    ];
  };

  return {
    resources,
    saturation: saturation.oxygen,
    uptake: [
      ...uptakeBy('plants', plantUptake, sumForms([plantUptake, fromBed])),
      ...uptakeBy('algae', algaeUptake, algaeUptake),
      ...BED_NUTRIENT_KEYS.flatMap((stock) => moved(stock, -fromBed[STOCKS[stock].nutrient.of], { cause: 'root-uptake' })),
    ],
    plantUptake,
    sporing: [
      ...moved('co2', -getPpm(landed.co2, waterVolume), { cause: 'spores' }),
      ...moved('oxygen', getPpm(landed.oxygen, waterVolume), { cause: 'spores' }),
    ],
    plants: plants.map((unit) => ({ ...ready(unit), plant: unit.plant, light: unit.light })),
    blooms: openBlooms,
  };
}

/** Each budget's hour on what it is offered, and the spores landed beside them. */
export function respond(opened: OpenFlora, { oxygen }: Pick<Levels, 'oxygen'>): FloraResponse {
  const omega = oxygenPace(oxygen, opened.saturation, FLORA_OXYGEN_HALF_SATURATION);
  const live = <Unit extends OpenUnit>(unit: Unit): Lived<Unit> => ({ ...unit, step: stepFlora(unit.fed, unit.p, { ...unit.hour, omega }) });
  const plants = opened.plants.map(live);
  const blooms = opened.blooms.map(live);

  const { water } = opened.resources;
  const fluxes = [...plants, ...blooms].map(({ step }) => step.fluxes);
  const fixed = carbonGases(sum(fluxes.map(({ assimilated }) => assimilated)));
  const respired = carbonGases(sum(fluxes.map(totalBurned)));
  return {
    effects: [
      ...moved('co2', -getPpm(fixed.co2, water), { cause: 'photosynthesis' }),
      ...moved('oxygen', getPpm(fixed.oxygen, water), { cause: 'photosynthesis' }),
      ...opened.sporing,
      ...moved('co2', getPpm(respired.co2, water), { cause: 'respiration' }),
      ...moved('oxygen', -getPpm(respired.oxygen, water), { cause: 'respiration' }),
    ],
    plants,
    blooms,
  };
}

/** Condition moves, tissue is shed, the dead go, offshoots are cut loose and spores land. */
export function close(tank: SimulationState, { resources, plantUptake }: OpenFlora, response: FloraResponse): FloraProcessingResult {
  // 1. Condition; what it sheds, what sinks and what dies of it; and the unit a buffer that holds one cuts loose.
  const plants = response.plants.map((unit) => {
    const { plant, light, p, step } = unit;
    const vitality = computePlantVitality({ plant, params: p, fluxes: step.fluxes, resources, waterVolume: resources.water, light });
    const loss = loseFlora(step.state, p, vitality.newCondition);
    const bought = loss.survivor && buyOffshoot(loss.survivor, p, offshootStructure(plant.species));
    return { ...unit, vitality, loss, bought };
  });
  const blooms = response.blooms.map((unit) => {
    const { kind, bloom, p, step, sinking } = unit;
    const vitality = computeAlgaeVitality({ bloom, fluxes: step.fluxes, traits: ALGAE[kind], params: p, resources });
    return { ...unit, vitality, loss: loseFlora(step.state, p, vitality.newCondition, sinking) };
  });
  const plantShedding = addOrganics(...plants.map(({ loss }) => loss.shed));
  const effects = [
    ...wasted(plantShedding, 'plant-shedding'),
    ...wasted(addOrganics(...plants.map(({ loss }) => loss.died)), 'plant-death'),
    ...wasted(addOrganics(...blooms.map(({ loss }) => loss.shed)), 'algae-shedding'),
    ...wasted(addOrganics(...blooms.map(({ loss }) => loss.died)), 'algae-death'),
    ...wasted(
      addOrganics(...blooms.map(({ loss }) => loss.settled)),
      'algae-settling',
      tank.equipment.substrate.type === 'none' ? 'waste' : 'mulm'
    ),
  ];

  // 2. Offshoots and spores join, the survivors age a tick. An offshoot's id and vigour come off the tank's stream.
  const state = produce(tank, (draft) => {
    const log = (severity: LogSeverity, text: string | LogText, event: Happening): void => {
      draft.logs.push(createLog(draft.tick, 'simulation', severity, text, event));
    };

    const survivors: Plant[] = [];
    const born: Plant[] = [];
    for (const { plant, vitality, loss, bought } of plants) {
      const species = PLANT_SPECIES_DATA[plant.species];
      if (loss.survivor === null) {
        countDeath(draft, 'plants');
        log('warning', `${species.name} died from poor conditions`, 'plant-died');
        continue;
      }
      const parent: Plant = {
        ...plant,
        budget: bought?.parent ?? loss.survivor,
        condition: vitality.newCondition,
        age: plant.age + 1,
      };
      survivors.push(parent);
      if (bought) {
        born.push(createOffshoot(parent, bought.offshoot, draft.rng));
        log('info', `${species.name} ${growthFormOf(plant.species).offshootVerb}`, 'plant-propagated');
      }
    }
    draft.plants = [...survivors, ...born];

    for (const { kind, habitat, step, spores, vitality, loss: { survivor } } of blooms) {
      const traits = ALGAE[kind];
      const lost = coverageOf(step.state.structure, habitat, traits);
      if (survivor === null && bloomShows(lost)) {
        countDeath(draft, 'blooms');
        log('warning', measured`${traits.name} died back from ${coverage(lost)} coverage`, 'algae-died');
      }
      draft.algae[kind] = landSpores(survivor === null ? null : { budget: survivor, condition: vitality.newCondition }, spores);
    }
  });

  const bloomHours = blooms.map(({ kind, vitality, step, loss, waterUptake, spores, hour }): [AlgaeKind, BloomHour] => [
    kind,
    {
      vitality,
      fluxes: step.fluxes,
      shedding: loss.shed,
      settled: loss.settled,
      waterUptake,
      spores: spores.structure,
      allelopathy: hour.stress.assimilation,
    },
  ]);
  return {
    state,
    effects,
    vitalities: plants.map(({ vitality }) => vitality),
    fluxes: plants.map(({ step }) => step.fluxes),
    shedding: plantShedding,
    waterUptake: plantUptake,
    algae: Object.fromEntries(bloomHours) as Record<AlgaeKind, BloomHour>,
  };
}
