/**
 * The colonies' hour — each species' pooled stock through the fish's: its
 * loads follow the water, its budget runs, it eats, and its condition moves.
 * Low condition thins it at the rate a plant sheds at and old age at a steady
 * one, and condition 0 is the whole colony dead; the bodies are waste. The fish
 * that outweigh its mean animal hunt it, and what they catch is theirs to eat.
 * Animals die whole, by the tank's draw.
 */

import { produce } from 'immer';
import type { Colony, Resources, SimulationState } from '../../state.js';
import type { TunableConfig } from '../../config/index.js';
import type { LivestockConfig, ToxinVector } from '../../config/livestock.js';
import { organicPool, type Effect } from '../../core/effects.js';
import { createLog } from '../../core/logging.js';
import { addOrganics, NO_ORGANICS, portion, scaleOrganics, type Organics } from '../../core/organics.js';
import { hourlyDraws } from '../../core/kinetics.js';
import { sum } from '../../core/sum.js';
import { bloomParams } from '../../flora/params.js';
import { mapPools } from '../../resources/index.js';
import { animalBenefits, animalStressors, type AnimalExposure } from '../../systems/animal-health.js';
import type { Pace } from '../../systems/digestion.js';
import { fishMass } from '../../systems/fish-body.js';
import { openShare, predationStress, predatorWeight, preyVulnerability } from '../../systems/fish-health.js';
import { shedShare } from '../../systems/flora.js';
import { remains, scaleFlora } from '../../systems/flora-budget.js';
import { forageShares, serve, type Ask } from '../../systems/foraging.js';
import { loadStress } from '../../systems/metabolism.js';
import { pointsHealed, starvation, wellFed } from '../../systems/reserve.js';
import { stepLoads } from '../../systems/toxicokinetics.js';
import { computeVitality, type VitalityResult } from '../../systems/vitality.js';
import { burnEffects, excretionEffects, poolEffect } from '../release.js';
import {
  colonyHabitat,
  colonyOrganics,
  habitatFill,
  headCount,
  meanAnimal,
  meanLength,
  meanMass,
  scaleColony,
  wholeLoss,
} from './body.js';
import { liveColonyHour, type ColonyBudgetHour } from './hour.js';
import { ageingRate, COLONY_SPECIES_DATA, colonyParams, colonyThermalPace, type ColonyFood } from './species.js';

/** A colony's hour, for whatever reads what it did. */
export interface ColonyHour extends ColonyBudgetHour {
  vitality: VitalityResult;
  /** What it ate of each food. */
  eaten: Record<ColonyFood, Organics>;
  /** What the hour costs it on average. */
  losses: ColonyLosses;
  /** What low condition and old age leave of it as waste, on average. */
  shedding: Organics;
  /** The colony the hour leaves, null where it died. */
  next: Colony | null;
}

/** Shares of a colony an hour takes, by what takes them. */
export interface ColonyLosses {
  /** By low condition. */
  shed: number;
  /** By old age. */
  aged: number;
  /** By the fish. */
  caught: number;
}

export interface ColoniesResult {
  state: SimulationState;
  /** The bodies the hour left. */
  effects: Effect[];
  /** In `state.colonies` order, the dead included. */
  hours: ColonyHour[];
  catches: Catch[];
}

/** What the fish caught of one colony over the hour, theirs to eat. */
export interface Catch {
  /** Grams one of its animals weighs. */
  preyMass: number;
  bodies: Organics;
}

/** The colonies' hour on one level of oxygen. */
export interface ColoniesBreath {
  /** What each asks of the food in the water, which they share with the fish. */
  foodAsks: Ask[];
  /** What they pass, excrete and burn, and the mulm and waste they eat. */
  effects: Effect[];
  /** The hour lived out in the tank as the flora left it and in the water it `breathed`, each colony having eaten its share of `food`. */
  settle: (planted: SimulationState, breathed: Resources, food: readonly Organics[]) => ColoniesResult;
}

type LivingTank = Pick<SimulationState, 'fish' | 'colonies' | 'resources' | 'equipment' | 'plants' | 'algae'>;

const filmOrganics = ({ algae }: Pick<SimulationState, 'algae'>, config: TunableConfig): Organics =>
  remains(algae.film.budget, bloomParams('film', config.plants));

const exposure = (colony: Colony, hour: ColonyBudgetHour): AnimalExposure => ({
  traits: COLONY_SPECIES_DATA[colony.species],
  hardiness: COLONY_SPECIES_DATA[colony.species].hardiness,
  load: hour.colony.load,
  starvation: starvation(hour),
  wellFed: wellFed(colony.budget, colonyParams(colony.species)),
});

/**
 * The rate an hour the fish take a colony's animals at, had they no size at
 * all: what a fish of no size is harmed at, by the grams its hunters outweigh
 * the colony's mean animal, as a share. Its habitat, `fill` full, is its cover.
 */
export function huntingRate(
  colony: Pick<Colony, 'species' | 'budget'>,
  fishMasses: readonly number[],
  waterVolume: number,
  fill: number,
  config: LivestockConfig
): number {
  const prey = meanMass(colony);
  const predatorMass = sum(fishMasses.map((mass) => predatorWeight(mass, prey)));
  const traits = COLONY_SPECIES_DATA[colony.species];
  const open = openShare(fill / 100, config.colonyHiding);
  return predationStress({ traits, hardiness: traits.hardiness, size: 0, open }, predatorMass, waterVolume, config) / 100;
}

/** A colony's condition over the hour its budget ran, as the hour found it. */
function computeColonyVitality(
  colony: Colony,
  hour: ColonyBudgetHour,
  { resources, plants, tank }: Pick<SimulationState, 'resources' | 'plants' | 'tank'>,
  config: LivestockConfig
): VitalityResult {
  const surroundings = { resources, plants, waterVolume: resources.water, tankCapacity: tank.capacity };
  return computeVitality({
    stressors: animalStressors(exposure(colony, hour), surroundings, config),
    benefits: animalBenefits(exposure(colony, hour), surroundings, config),
    condition: colony.condition,
    healed: pointsHealed(hour.fluxes.burned.healing, meanAnimal(colony), colonyParams(colony.species), config),
  });
}

/**
 * The colonies' hour up to where it breathes: their loads stepped, `levels`
 * what the water holds of each toxin, and how full each one's habitat is.
 */
export function openColonies(
  tank: LivingTank,
  levels: ToxinVector,
  config: TunableConfig
): (omega: number) => ColoniesBreath {
  const { livestock } = config;
  const { temperature, water } = tank.resources;
  const habitat = colonyHabitat(tank);
  const pools: Record<ColonyFood, Organics> = {
    ...mapPools((pool) => organicPool(tank, pool)),
    film: filmOrganics(tank, config),
  };
  const density = (food: ColonyFood): number => (habitat > 0 ? pools[food].grams / habitat : 0);
  const densities = { ...mapPools(density), film: density('film') };

  const fishMasses = tank.colonies.length > 0 ? tank.fish.map(fishMass) : [];

  const opened = tank.colonies.map((found) => {
    const { hardiness, diet, toxinEdges } = COLONY_SPECIES_DATA[found.species];
    const { tau, supply } = colonyThermalPace(found.species, temperature);
    const load = stepLoads(found.load, levels, tau, meanLength(found.species), livestock.loadRate);
    const fill = habitatFill(found, habitat);
    return {
      colony: { ...found, load },
      pace: { tau, supply, stress: loadStress(load, hardiness, livestock, toxinEdges) } satisfies Omit<Pace, 'omega'>,
      nursery: { fill, hunting: huntingRate(found, fishMasses, water, fill, livestock) },
      shares: forageShares(densities, diet),
    };
  });

  return (omega) => {
    const hours = opened.map(({ colony, pace, nursery }) =>
      liveColonyHour(colony, { ...pace, omega }, nursery, livestock)
    );
    const asks = (food: ColonyFood): Ask[] => hours.map(({ room }, i) => ({ room, share: opened[i].shares[food] }));
    const waste = serve(asks('waste'), pools.waste);
    const mulm = serve(asks('mulm'), pools.mulm);
    const film = serve(asks('film'), pools.film);

    const effects = [
      ...poolEffect('waste', scaleOrganics(addOrganics(...waste), -1), 'grazing'),
      ...poolEffect('mulm', scaleOrganics(addOrganics(...mulm), -1), 'grazing'),
      ...hours.flatMap(({ feces, lost, excreted, burned }) => [
        ...poolEffect('waste', addOrganics(feces, lost), 'colony-metabolism'),
        ...excretionEffects(excreted, water, 'colony-digestion'),
        ...burnEffects(burned, water, 'colony-respiration'),
      ]),
    ];

    const settle = (planted: SimulationState, breathed: Resources, food: readonly Organics[]): ColoniesResult => {
      if (tank.colonies.length === 0) return { state: planted, effects: [], hours: [], catches: [] };
      // The film grew over the hour the colonies asked in, so each takes its share of what stands now.
      const standing = filmOrganics(planted, config);
      const grazed = film.map(({ grams }) => (pools.film.grams > 0 ? grams / pools.film.grams : 0));
      const rng = { ...planted.rng };
      const settled = hours.map((hour, i): ColonyHour & Catch & { remains: Organics } => {
        const eaten = { food: food[i], waste: waste[i], mulm: mulm[i], film: scaleOrganics(standing, grazed[i]) };
        const fed = { ...hour.colony, gut: addOrganics(hour.colony.gut, ...Object.values(eaten)) };
        const vitality = computeColonyVitality(tank.colonies[i], hour, { ...planted, resources: breathed }, livestock);
        const condition = vitality.newCondition;
        const { species } = fed;
        const [shed, aged, caught] = hourlyDraws([
          shedShare(condition, livestock),
          ageingRate(species, hour.pace.tau),
          opened[i].nursery.hunting * preyVulnerability(COLONY_SPECIES_DATA[species].meanSize, livestock),
        ]);
        const due = shed + aged + caught;
        const lost = wholeLoss(headCount(fed), due, rng);
        const taken = due > 0 ? (lost * caught) / due : 0;
        const kept = condition > 0 && headCount(fed) > 0 ? 1 - lost : 0;
        const held = colonyOrganics(fed);
        return {
          ...hour,
          vitality,
          eaten,
          losses: { shed, aged, caught },
          shedding: portion(held, (shed + aged) * held.grams),
          next: kept > 0 ? { ...scaleColony(fed, kept), condition } : null,
          remains: portion(held, (1 - kept - taken) * held.grams),
          preyMass: meanMass(fed),
          bodies: addOrganics(hour.taken, portion(held, taken * held.grams)),
        };
      });
      return {
        state: produce(planted, (draft) => {
          draft.rng = rng;
          draft.algae.film.budget = scaleFlora(planted.algae.film.budget, 1 - sum(grazed));
          draft.colonies = settled.flatMap(({ next }) => next ?? []);
          for (const { next, colony } of settled) {
            if (next !== null) continue;
            const { name } = COLONY_SPECIES_DATA[colony.species];
            draft.logs.push(createLog(draft.tick, 'simulation', 'warning', `${name} colony died out`, 'colony-died'));
          }
        }),
        effects: poolEffect('waste', addOrganics(NO_ORGANICS, ...settled.map(({ remains }) => remains)), 'colony-death'),
        hours: settled,
        catches: settled.map(({ preyMass, bodies }) => ({ preyMass, bodies })),
      };
    };

    return { foodAsks: asks('food'), effects, settle };
  };
}

