/**
 * The colonies' hour — each species' pooled stock through the fish's: its
 * loads follow the water, its budget runs, it eats, and its condition moves.
 * Low condition thins it at the rate a plant sheds at and old age at a steady
 * one, and condition 0 is the whole colony dead; the bodies are left lying. The fish
 * hunt it as they do fry, its habitat its cover, and it outgrows their mouths but
 * never their speed; what they catch is theirs to eat.
 * Animals die whole, by the tank's draw.
 */

import { produce } from 'immer';
import type { Conditions } from '../../conditions.js';
import type { Colony, Resources, SimulationState } from '../../state.js';
import type { ToxinVector } from '../toxins.js';
import type { Effect } from '../../core/effects.js';
import { countDeath } from '../../core/deaths.js';
import { createLog } from '../../core/logging.js';
import { addOrganics, NO_ORGANICS, portion, scaleOrganics, type Organics } from '../../core/organics.js';
import { hourlyDraws } from '../../core/kinetics.js';
import { sum } from '../../core/sum.js';
import { bloomParams } from '../../flora/params.js';
import { exposedDebris } from '../../equipment/filter.js';
import { mapPools, stockHeld } from '../../resources/index.js';
import { animalBenefits, animalStressors, ANIMAL_REPAIR, type AnimalExposure } from '../../systems/animal-health.js';
import { filling, type OpenPace } from '../../systems/digestion.js';
import { hunterOf, openShare, type Carcass } from '../../systems/predation.js';
import { shedShare } from '../../systems/flora.js';
import { remains, scaleFlora } from '../../systems/flora-budget.js';
import { forageShares, serve, type Ask } from '../../systems/foraging.js';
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
  scaleColony,
  wholeLoss,
} from './body.js';
import { colonyPace, openColonyHour, type ColonyBudgetHour } from './hour.js';
import { ageingRate, colonyClearance, COLONY_SPECIES_DATA, colonyParams, colonyThermalPace, huntedColony, type ColonyFood } from './species.js';

/** Animals of a colony its habitat hides, for each it holds full. */
// Hand-set. Half of a full habitat's animals are out, and next to none of a sparse one's.
export const COLONY_HIDING = 1;

/** Share of itself a colony loses per hour at condition 0, falling with the cube of the condition deficit to nothing at 100. */
// The plants' and blooms' own rate: an e-fold every two days as condition
// runs out, 0.25 %/h at 50.
export const COLONY_MAX_SHEDDING_RATE = 0.02;

/** A colony's hour, for whatever reads what it did. */
export interface ColonyHour extends ColonyBudgetHour {
  vitality: VitalityResult;
  /** What it ate of each food. */
  eaten: Record<ColonyFood, Organics>;
  /** What the hour costs it on average. */
  losses: ColonyLosses;
  /** What low condition and old age leave of it as bodies, on average. */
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
  /** What the hour left of them: waste, and bodies. */
  effects: Effect[];
  /** In `state.colonies` order, the dead included. */
  hours: ColonyHour[];
  /** What the fish caught of each colony, its young and its grown apart, weighted by what each fish of the tank cleared of them. */
  catches: Carcass[];
}

/** The colonies' hour on one level of oxygen. */
export interface ColoniesBreath {
  /** What each asks of the food in the water, which they share with the fish. */
  foodAsks: Ask[];
  /** And of the bodies. */
  carrionAsks: Ask[];
  /** What they excrete and burn, and the mulm, waste and filter debris they eat. */
  effects: Effect[];
  /** The hour lived out in the tank the microbes' work has landed in and the flora have closed on, and in the water it `breathed`, each colony having eaten its share of the `food` and the `carrion`. */
  close: (afterFlora: SimulationState, breathed: Resources, food: readonly Organics[], carrion: readonly Organics[]) => ColoniesResult;
}

/** How colonies come by each food: grazed here, by them alone, or shared with the fish and served to both in one call. */
const COMES_BY = {
  food: 'shared',
  carrion: 'shared',
  waste: 'grazed',
  mulm: 'grazed',
  debris: 'grazed',
  film: 'grazed',
} as const satisfies Record<ColonyFood, 'shared' | 'grazed'>;
type Grazed = { [F in ColonyFood]: (typeof COMES_BY)[F] extends 'grazed' ? F : never }[ColonyFood];
const GRAZED = (Object.keys(COMES_BY) as ColonyFood[]).filter((food): food is Grazed => COMES_BY[food] === 'grazed');

type LivingTank = Pick<SimulationState, 'fish' | 'colonies' | 'resources' | 'equipment' | 'plants' | 'algae'>;

const filmOrganics = ({ algae }: Pick<SimulationState, 'algae'>): Organics =>
  remains(algae.film.budget, bloomParams('film'));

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
  { flow }: Pick<Conditions, 'flow'>
): VitalityResult {
  const surroundings = { resources, flow, plants, waterVolume: resources.water, tankCapacity: tank.capacity };
  return computeVitality({
    stressors: animalStressors(exposure(colony, hour), surroundings),
    benefits: animalBenefits(exposure(colony, hour), surroundings),
    condition: colony.condition,
    healed: pointsHealed(hour.fluxes.burned.healing, meanAnimal(colony), colonyParams(colony.species), ANIMAL_REPAIR),
  });
}

/**
 * The colonies' hour up to where it breathes: their loads stepped, `levels`
 * what the water holds of each toxin, how full each one's habitat is and what
 * the fish, at their `paces`, hunt of it with all the oxygen they can use.
 */
export function openColonies(
  tank: LivingTank,
  conditions: Pick<Conditions, 'surface' | 'flow'>,
  paces: readonly OpenPace[],
  levels: ToxinVector
): (omega: number) => ColoniesBreath {
  const { temperature, water } = tank.resources;
  const habitat = colonyHabitat(conditions, tank.plants);
  const pools: Record<ColonyFood, Organics> = {
    ...mapPools((pool) => stockHeld(tank, pool)),
    debris: exposedDebris(tank.equipment.filter),
    film: filmOrganics(tank),
  };
  const density = (food: ColonyFood): number => (habitat > 0 ? pools[food].grams / habitat : 0);
  const densities = { ...mapPools(density), film: density('film') };

  const hunters = tank.colonies.length > 0 ? tank.fish.map((fish, i) => hunterOf(fish, { ...paces[i], omega: 1 })) : [];

  const opened = tank.colonies.map((found) => {
    const load = stepLoads(found.load, levels, colonyThermalPace(found.species, temperature).tau, meanLength(found.species));
    const colony = { ...found, load };
    const fill = habitatFill(found, habitat);
    const cleared = hunters.map((hunter) => colonyClearance(found.species, hunter));
    const hunted = huntedColony(found.species, cleared, openShare(fill / 100, COLONY_HIDING), water);
    return {
      live: openColonyHour(colony, colonyPace(colony, temperature), { fill, hunted }),
      cleared,
      hunted,
      shares: forageShares(densities, COLONY_SPECIES_DATA[found.species].diet),
    };
  });

  return (omega) => {
    const hours = opened.map(({ live }) => live(omega));
    const asks = (food: ColonyFood): Ask[] => hours.map(({ room }, i) => ({ room: filling(room, pools[food]), share: opened[i].shares[food] }));
    const grazed = Object.fromEntries(GRAZED.map((food) => [food, serve(asks(food), pools[food])])) as Record<Grazed, Organics[]>;

    const effects = [
      ...GRAZED.flatMap((food) => (food === 'film' ? [] : poolEffect(food, scaleOrganics(addOrganics(...grazed[food]), -1), { cause: 'grazing' }))),
      ...hours.flatMap(({ excreted, burned }) => [
        ...excretionEffects(excreted, water, 'colony-digestion', 'colonies'),
        ...burnEffects(burned, water, 'colony-respiration', 'colonies'),
      ]),
    ];

    const close = (afterFlora: SimulationState, breathed: Resources, food: readonly Organics[], carrion: readonly Organics[]): ColoniesResult => {
      if (tank.colonies.length === 0) return { state: afterFlora, effects: [], hours: [], catches: [] };
      // The film grew over the hour the colonies asked in, so each takes its share of what stands now.
      const standing = filmOrganics(afterFlora);
      const filmShares = grazed.film.map(({ grams }) => (pools.film.grams > 0 ? grams / pools.film.grams : 0));
      const rng = { ...afterFlora.rng };
      const closed = hours.map((hour, i): ColonyHour & { remains: Organics; catches: Carcass[] } => {
        const eaten = {
          food: food[i],
          carrion: carrion[i],
          ...(Object.fromEntries(GRAZED.map((each) => [each, grazed[each][i]])) as Record<Grazed, Organics>),
          film: scaleOrganics(standing, filmShares[i]),
        };
        const fed = { ...hour.colony, gut: addOrganics(hour.colony.gut, ...Object.values(eaten)) };
        const vitality = computeColonyVitality(tank.colonies[i], hour, { ...afterFlora, resources: breathed }, conditions);
        const condition = vitality.newCondition;
        const { species } = fed;
        const [shed, aged, caught] = hourlyDraws([
          shedShare(condition, COLONY_MAX_SHEDDING_RATE),
          ageingRate(species, hour.pace.tau),
          omega * opened[i].hunted.grown,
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
          catches: [
            { bodies: hour.taken, weights: opened[i].cleared.map(({ young }) => young) },
            { bodies: portion(held, taken * held.grams), weights: opened[i].cleared.map(({ grown }) => grown) },
          ],
        };
      });
      return {
        state: produce(afterFlora, (draft) => {
          draft.rng = rng;
          draft.algae.film.budget = scaleFlora(afterFlora.algae.film.budget, 1 - sum(filmShares));
          draft.colonies = closed.flatMap(({ next }) => next ?? []);
          for (const { next, colony } of closed) {
            if (next !== null) continue;
            const { name } = COLONY_SPECIES_DATA[colony.species];
            countDeath(draft, 'colonies');
            draft.logs.push(createLog(draft.tick, 'simulation', 'warning', `${name} colony died out`, 'colony-died'));
          }
        }),
        effects: [
          ...hours.flatMap(({ feces, lost }) => poolEffect('waste', addOrganics(feces, lost), { cause: 'colony-metabolism' })),
          ...poolEffect('carrion', addOrganics(NO_ORGANICS, ...closed.map(({ remains }) => remains)), { cause: 'colony-death' }),
        ],
        hours: closed,
        catches: closed.flatMap(({ catches }) => catches),
      };
    };

    return { foodAsks: asks('food'), carrionAsks: asks('carrion'), effects, close };
  };
}

