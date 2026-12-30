/**
 * The colonies' hour — each species' pooled stock through the fish's: its
 * loads follow the water, its budget runs, it eats, and its condition moves.
 * Low condition thins it at the rate a plant sheds at and old age at a steady
 * one, and condition 0 is the whole colony dead; the bodies are waste.
 */

import { produce } from 'immer';
import type { Colony, Resources, SimulationState } from '../../state.js';
import type { TunableConfig } from '../../config/index.js';
import type { LivestockConfig, ToxinVector } from '../../config/livestock.js';
import { organicPool, type Effect } from '../../core/effects.js';
import { createLog } from '../../core/logging.js';
import { addOrganics, NO_ORGANICS, portion, scaleOrganics, type Organics } from '../../core/organics.js';
import { hourlyDraw } from '../../core/kinetics.js';
import { sum } from '../../core/sum.js';
import { bloomParams } from '../../flora/params.js';
import { mapPools } from '../../resources/index.js';
import { animalBenefits, animalStressors, type AnimalExposure } from '../../systems/animal-health.js';
import type { Pace } from '../../systems/digestion.js';
import { shedShare } from '../../systems/flora.js';
import { remains, scaleFlora } from '../../systems/flora-budget.js';
import { forageShares, serve, type Ask } from '../../systems/foraging.js';
import { loadStress } from '../../systems/metabolism.js';
import { pointsHealed, starvation, wellFed } from '../../systems/reserve.js';
import { stepLoads } from '../../systems/toxicokinetics.js';
import { computeVitality, type VitalityResult } from '../../systems/vitality.js';
import { burnEffects, excretionEffects, poolEffect } from '../release.js';
import { colonyHabitat, colonyOrganics, habitatFill, headCount, meanAnimal, meanLength, scaleColony } from './body.js';
import { liveColonyHour, type ColonyBudgetHour } from './hour.js';
import { ageingRate, COLONY_SPECIES_DATA, colonyParams, colonyThermalPace, type ColonyFood } from './species.js';

/** A colony's hour, for whatever reads what it did. */
export interface ColonyHour extends ColonyBudgetHour {
  vitality: VitalityResult;
  /** What it ate of each food. */
  eaten: Record<ColonyFood, Organics>;
  /** The colony the hour leaves, null where it died. */
  next: Colony | null;
}

export interface ColoniesResult {
  state: SimulationState;
  /** The bodies the hour left. */
  effects: Effect[];
  /** In `state.colonies` order, the dead included. */
  hours: ColonyHour[];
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

type LivingTank = Pick<SimulationState, 'colonies' | 'resources' | 'equipment' | 'plants' | 'algae'>;

const filmOrganics = ({ algae }: Pick<SimulationState, 'algae'>, config: TunableConfig): Organics =>
  remains(algae.film.budget, bloomParams('film', config.plants));

const exposure = (colony: Colony, hour: ColonyBudgetHour): AnimalExposure => ({
  traits: COLONY_SPECIES_DATA[colony.species],
  hardiness: COLONY_SPECIES_DATA[colony.species].hardiness,
  load: hour.colony.load,
  starvation: starvation(hour),
  wellFed: wellFed(colony.budget, colonyParams(colony.species)),
});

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

  const opened = tank.colonies.map((found) => {
    const { hardiness, diet, toxinEdges } = COLONY_SPECIES_DATA[found.species];
    const { tau, supply } = colonyThermalPace(found.species, temperature);
    const load = stepLoads(found.load, levels, tau, meanLength(found.species), livestock.loadRate);
    return {
      colony: { ...found, load },
      pace: { tau, supply, stress: loadStress(load, hardiness, livestock, toxinEdges) } satisfies Omit<Pace, 'omega'>,
      fill: habitatFill(found, habitat),
      shares: forageShares(densities, diet),
    };
  });

  return (omega) => {
    const hours = opened.map(({ colony, pace, fill }) => liveColonyHour(colony, { ...pace, omega }, fill, livestock));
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
      if (tank.colonies.length === 0) return { state: planted, effects: [], hours: [] };
      // The film grew over the hour the colonies asked in, so each takes its share of what stands now.
      const standing = filmOrganics(planted, config);
      const grazed = film.map(({ grams }) => (pools.film.grams > 0 ? grams / pools.film.grams : 0));
      const settled = hours.map((hour, i): ColonyHour & { bodies: Organics } => {
        const eaten = { food: food[i], waste: waste[i], mulm: mulm[i], film: scaleOrganics(standing, grazed[i]) };
        const fed = { ...hour.colony, gut: addOrganics(hour.colony.gut, ...Object.values(eaten)) };
        const vitality = computeColonyVitality(tank.colonies[i], hour, { ...planted, resources: breathed }, livestock);
        const condition = vitality.newCondition;
        const lost = shedShare(condition, livestock) + ageingRate(fed.species, hour.pace.tau);
        const kept = condition > 0 && headCount(fed) > 0 ? 1 - hourlyDraw(lost) : 0;
        const held = colonyOrganics(fed);
        return {
          ...hour,
          vitality,
          eaten,
          next: kept > 0 ? { ...scaleColony(fed, kept), condition } : null,
          bodies: portion(held, (1 - kept) * held.grams),
        };
      });
      return {
        state: produce(planted, (draft) => {
          draft.algae.film.budget = scaleFlora(planted.algae.film.budget, 1 - sum(grazed));
          draft.colonies = settled.flatMap(({ next }) => next ?? []);
          for (const { next, colony } of settled) {
            if (next !== null) continue;
            const { name } = COLONY_SPECIES_DATA[colony.species];
            draft.logs.push(createLog(draft.tick, 'simulation', 'warning', `${name} colony died out`, 'colony-died'));
          }
        }),
        effects: poolEffect('waste', addOrganics(NO_ORGANICS, ...settled.map(({ bodies }) => bodies)), 'colony-death'),
        hours: settled,
      };
    };

    return { foodAsks: asks('food'), effects, settle };
  };
}

