/**
 * Livestock processing — every fish's hour: its loads follow the water, its
 * budget runs on what its gut digests, it eats, and its health moves; the
 * dead leave the tank. Every clutch develops an hour, laid or carried. The
 * colonies live theirs beside them, all of them eating from the food at once and
 * picking at the bodies of the dead, and the fish eat what they catch of them.
 */

import { produce } from 'immer';
import type { Conditions } from '../conditions.js';
import type { Clutch, Fish, Resources, SimulationState } from '../state.js';
import type { Booked, Levels } from '../system.js';
import { answersTo } from '../core/answers.js';
import type { Effect } from '../core/effects.js';
import { ANIMAL_REPAIR } from '../systems/animal-health.js';
import { animalOxygenPace, fishPace, liveFishHour, openFishHour, type FishHour, type OpenFishHour } from '../systems/metabolism.js';
import { processHealth } from '../systems/fish-health.js';
import { coverSurface, devour, survivorsCatch } from '../systems/predation.js';
import { repairAsked } from '../systems/reserve.js';
import { fishParams, worthInFish } from '../systems/fish-body.js';
import type { VitalityResult } from '../systems/vitality.js';
import { filling, gutRoom, type Pace } from '../systems/digestion.js';
import { serve } from '../systems/foraging.js';
import { countDeath } from '../core/deaths.js';
import { createLog } from '../core/logging.js';
import { calculateO2Saturation } from '../core/gases.js';
import { monodFactor } from '../core/kinetics.js';
import { sum } from '../core/sum.js';
import { addOrganics, NO_ORGANICS, scaleOrganics, sumOrganics, type Organics } from '../core/organics.js';
import { clutchOrganics, clutchesWithMothers, developClutch } from '../systems/clutch.js';
import { loadFish, waterToxins } from '../systems/toxicokinetics.js';
import { speciesPace } from './species.js';
import { closeColonies, openColonies, respondColonies, type ColonyHour, type FedColony, type OpenColonies } from './colonies/index.js';
import { burnEffects, excretionEffects, poolEffect } from './release.js';

/** Grams of dead bodies a litre of water at which fish picking at them would half-fill the room in their guts in an hour. */
// Fitted by hand to what keepers find: a dead neon in a community tank is
// picked clean in a day or two.
export const CARRION_HALF_SATURATION = 0.002;

export interface FishMeal {
  food: Organics;
  carrion: Organics;
}

export interface LivestockProcessingResult {
  state: SimulationState;
  /** What the hour left: waste, and bodies. */
  effects: Effect[];
  /** Each fish's budget hour, in `state.fish` order, the dead included */
  hours: FishHour[];
  /** What each fish ate of the food and of the bodies, in the same order. */
  eaten: FishMeal[];
  /** Each fish's vitality this tick, in `state.fish` order, the dead included */
  vitalities: VitalityResult[];
  /** The rate an hour the larger fish take each fish at, in the same order. */
  hunted: number[];
  /** Each colony's hour, in `state.colonies` order, the dead included */
  colonies: ColonyHour[];
  /** What the fish passed. */
  feces: Organics;
  excreted: Organics;
  /** Grams of organics the fish and their embryos burned. */
  burned: number;
}

/** The pace every fish in the tank runs at on the oxygen in its water, in `fish` order. */
export function tankPaces({ fish, resources }: Pick<SimulationState, 'fish' | 'resources'>): Pace[] {
  const omega = animalOxygenPace(resources.oxygen, calculateO2Saturation(resources.temperature));
  return fish.map((f) => ({ ...fishPace(f, resources.temperature), omega }));
}

/** Share of its room a fish finds in the bodies lying in the tank. */
export const peckedShare = ({ carrion, water }: Pick<Resources, 'carrion' | 'water'>): number =>
  water > 0 ? monodFactor(carrion.grams / water, CARRION_HALF_SATURATION) : 0;

/** The livestock's hour up to the oxygen it breathes. */
export interface OpenLivestock {
  /** The water it opens on. */
  resources: Resources;
  conditions: Conditions;
  fish: { found: Fish; hour: OpenFishHour }[];
  clutches: Clutch[];
  colonies: OpenColonies;
}

/** A fish's hour on one level of oxygen, and what it ate in it. */
export interface FishResponse extends FishMeal {
  /** The fish as the hour found it. */
  found: Fish;
  hour: FishHour;
}

/** The livestock's hour on one level of oxygen. */
export interface LivestockResponse {
  /** What the livestock eat, excrete and burn, and what the embryos burn. */
  effects: Effect[];
  /** mg/L it breathed on. */
  oxygen: number;
  fish: FishResponse[];
  /** Every clutch an hour on, in `clutches` order. */
  clutches: Clutch[];
  colonies: FedColony[];
  feces: Organics;
  excreted: Organics;
  burned: number;
}

/** The livestock opened on the water the flora have fed from: their loads stepped, their guts digested. */
export function open({ state }: Pick<Booked, 'state'>, conditions: Conditions): OpenLivestock {
  const { resources, clutches } = state;
  const levels = waterToxins(resources);
  const fish = state.fish.map((found) => {
    const loaded = loadFish(found, levels, speciesPace(found.species, resources.temperature).tau);
    const pace = fishPace(loaded, resources.temperature);
    const healing = repairAsked(loaded.budget, fishParams(loaded), loaded.health, pace.supply, ANIMAL_REPAIR);
    return { found, hour: openFishHour(loaded, pace, healing) };
  });
  const colonies = openColonies(state, conditions, fish.map(({ hour }) => hour.budget.pace), levels);
  return { resources, conditions, fish, clutches, colonies };
}

/** What they eat is served to the fish and the colonies at once, each finding it on its own curve. */
export function respond(opened: OpenLivestock, { oxygen }: Pick<Levels, 'oxygen'>): LivestockResponse {
  const { water, temperature, food, carrion } = opened.resources;
  const omega = animalOxygenPace(oxygen, opened.conditions.saturation.oxygen);
  const pecked = peckedShare(opened.resources);
  const crowd = respondColonies(opened.colonies, omega);

  const hungry = opened.fish.map(({ found, hour: open }) => {
    const hour = liveFishHour(open, omega);
    const room = gutRoom(hour.fish, hour.pace);
    return { found, hour, room, ask: { room: filling(room, food), share: 1 } };
  });
  const mealOf = answersTo([...hungry.map(({ ask }) => ask), ...crowd.colonies.map(({ asks }) => asks.food)], (asks) => serve(asks, food));
  const pecking = hungry.map(({ found, hour, room, ask }) => {
    const meal = mealOf(ask);
    return { found, hour, food: meal, ask: { room: filling(Math.max(0, room - worthInFish(meal)), carrion), share: pecked } };
  });
  const pickOf = answersTo([...pecking.map(({ ask }) => ask), ...crowd.colonies.map(({ asks }) => asks.carrion)], (asks) => serve(asks, carrion));
  const fish = pecking.map(({ ask, ...fed }): FishResponse => ({ ...fed, carrion: pickOf(ask) }));
  const colonies = crowd.colonies.map((colony): FedColony => ({ ...colony, food: mealOf(colony.asks.food), carrion: pickOf(colony.asks.carrion) }));

  const embryos = opened.clutches.map((clutch) => developClutch(clutch, temperature, omega));
  const developed = sum(embryos.map(({ burned }) => burned));
  const excreted = sumOrganics(...fish.map(({ hour }) => hour.excreted));
  const burned = sum(fish.map(({ hour }) => hour.burned));
  const eaten = (pool: keyof FishMeal, cause: 'feeding' | 'scavenging', part: 'fish' | 'colonies', eaters: readonly FishMeal[]): Effect[] =>
    poolEffect(pool, scaleOrganics(addOrganics(NO_ORGANICS, ...eaters.map((eater) => eater[pool])), -1), { cause, part });

  return {
    effects: [
      ...eaten('food', 'feeding', 'fish', fish),
      ...eaten('food', 'feeding', 'colonies', colonies),
      ...eaten('carrion', 'scavenging', 'fish', fish),
      ...eaten('carrion', 'scavenging', 'colonies', colonies),
      ...excretionEffects(excreted, water, 'fish-digestion', 'fish'),
      ...burnEffects(burned, water, 'fish-respiration', 'fish'),
      ...burnEffects(developed, water, 'fish-broods', 'fish'),
      ...crowd.effects,
    ],
    oxygen,
    fish,
    clutches: embryos.map(({ clutch }) => clutch),
    colonies,
    feces: sumOrganics(...fish.map(({ hour }) => hour.feces)),
    excreted,
    burned: burned + developed,
  };
}

/** Health moves on the water the hour opened on and the oxygen it breathed; the dead leave, and the fish eat their catch. */
export function close(afterFlora: SimulationState, opened: OpenLivestock, response: LivestockResponse): LivestockProcessingResult {
  const { conditions } = opened;
  const { fish, clutches, feces, excreted, burned } = response;
  const carried = new Map<string, number>();
  for (const clutch of clutches) {
    const mother = clutch.motherId;
    if (mother !== undefined) carried.set(mother, (carried.get(mother) ?? 0) + clutchOrganics(clutch));
  }
  const breathed = { ...opened.resources, oxygen: response.oxygen };
  const health = processHealth({
    fish: fish.map(({ found, hour, food, carrion }) => ({
      found,
      hour,
      fed: { ...hour.fish, gut: addOrganics(hour.fish.gut, food, carrion) },
      carried: carried.get(found.id) ?? 0,
    })),
    resources: breathed,
    flow: conditions.flow,
    plants: afterFlora.plants,
    tankCapacity: afterFlora.tank.capacity,
    cover: coverSurface(afterFlora),
  });
  const crowded = closeColonies(afterFlora, opened.colonies, response.colonies, breathed);
  const catches = crowded.catches.map((carcass) => survivorsCatch(carcass, health.living));
  const { hunters: fedHunters, leftOf } = devour(
    health.survivingFish,
    health.living.map((i) => fish[i].hour.pace),
    [...health.kills, ...catches.map(({ caught }) => caught)]
  );
  return {
    state: produce(crowded.state, (draft) => {
      draft.fish = fedHunters;
      draft.clutches = clutchesWithMothers(clutches, draft.fish);
      for (const fishName of health.deadFishNames) {
        countDeath(draft, 'fish');
        draft.logs.push(createLog(draft.tick, 'simulation', 'warning', `${fishName} died`, 'fish-died'));
      }
    }),
    effects: [
      ...poolEffect('waste', feces, { cause: 'fish-metabolism' }),
      ...poolEffect('carrion', addOrganics(health.remains, ...health.kills.map(leftOf)), { cause: 'fish-death' }),
      ...crowded.effects,
      ...poolEffect(
        'carrion',
        addOrganics(NO_ORGANICS, ...catches.map(({ caught }) => leftOf(caught)), ...catches.map(({ forfeited }) => forfeited)),
        { cause: 'colony-death' }
      ),
    ],
    hours: fish.map(({ hour }) => hour),
    eaten: fish.map(({ food, carrion }) => ({ food, carrion })),
    vitalities: health.vitalities,
    hunted: health.hunted,
    colonies: crowded.hours,
    feces,
    excreted,
    burned,
  };
}
