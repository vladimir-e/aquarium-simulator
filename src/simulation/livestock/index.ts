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
import type { Levels, Opened } from '../system.js';
import { answersTo } from '../core/answers.js';
import { countDeath } from '../core/deaths.js';
import { movedOrganics, type Effect } from '../core/effects.js';
import { monodFactor } from '../core/kinetics.js';
import { createLog } from '../core/logging.js';
import { addOrganics, NO_ORGANICS, scaleOrganics, sumOrganics } from '../core/organics.js';
import { sum } from '../core/sum.js';
import { ANIMAL_REPAIR, type AnimalTank } from '../systems/animal-health.js';
import { clutchesWithMothers, developClutch } from '../systems/clutch.js';
import { filling, gutRoom } from '../systems/digestion.js';
import { fishParams, worthInFish } from '../systems/fish-body.js';
import { serve } from '../systems/foraging.js';
import { animalOxygenPace, fishPace, liveFishHour, openFishHour, type OpenFishHour } from '../systems/metabolism.js';
import { coverSurface } from '../systems/predation.js';
import { repairAsked } from '../systems/reserve.js';
import { loadFish, waterToxins } from '../systems/toxicokinetics.js';
import { closeColonies, openColonies, respondColonies, type ColonyHour, type FedColony, type OpenColonies } from './colonies/index.js';
import { broodsCarried, judgeFish, remainsOf, sayDead, type FishMeal, type FishResponse, type JudgedFish } from './fate.js';
import { devour, fishHunter, stalk, survivorsCatch } from './hunt.js';
import { burnEffects, excretionEffects } from './release.js';
import { speciesPace } from './species.js';

/** Grams of dead bodies a litre of water at which fish picking at them would half-fill the room in their guts in an hour. */
// Fitted by hand to what keepers find: a dead neon in a community tank is
// picked clean in a day or two.
export const CARRION_HALF_SATURATION = 0.002;

/** A fish's hour, for whatever reads what it did. */
export type FishLived = Pick<JudgedFish, 'found' | 'hour' | 'food' | 'carrion' | 'vitality' | 'hunted'>;

export interface LivestockProcessingResult {
  state: SimulationState;
  /** What the hour left: waste, and bodies. */
  effects: Effect[];
  /** In `state.fish` order, the dead included. */
  fish: FishLived[];
  /** In `state.colonies` order, the dead included. */
  colonies: ColonyHour[];
}

/** Share of its room a fish finds in the bodies lying in the tank. */
const peckedShare = ({ carrion, water }: Pick<Resources, 'carrion' | 'water'>): number =>
  water > 0 ? monodFactor(carrion.grams / water, CARRION_HALF_SATURATION) : 0;

/** The livestock's hour up to the oxygen it breathes. */
export interface OpenLivestock {
  /** The water it opens on. */
  resources: Resources;
  conditions: Conditions;
  /** `peckedShare` of it. */
  pecked: number;
  fish: { found: Fish; hour: OpenFishHour }[];
  clutches: Clutch[];
  colonies: OpenColonies;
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
}

/** The livestock opened on the water the flora have fed from: their loads stepped, their guts digested. */
export function open({ tank: { state }, conditions }: Opened): OpenLivestock {
  const { resources, clutches } = state;
  const toxins = waterToxins(resources);
  const fish = state.fish.map((found) => {
    const loaded = loadFish(found, toxins, speciesPace(found.species, resources.temperature).tau);
    const pace = fishPace(loaded, resources.temperature);
    const healing = repairAsked(loaded.budget, fishParams(loaded), loaded.health, pace.supply, ANIMAL_REPAIR);
    return { found, hour: openFishHour(loaded, pace, healing) };
  });
  const hunters = fish.map(({ found, hour }) => fishHunter(found, { ...hour.budget.pace, omega: 1 }));
  const colonies = openColonies(state, conditions, hunters, toxins);
  return { resources, conditions, pecked: peckedShare(resources), fish, clutches, colonies };
}

/** What they eat is served to the fish and the colonies at once, each finding it on its own curve. */
export function respond(ready: OpenLivestock, { oxygen }: Levels): LivestockResponse {
  const { water, temperature, food, carrion } = ready.resources;
  const omega = animalOxygenPace(oxygen, ready.conditions.saturation.oxygen);
  const crowd = respondColonies(ready.colonies, omega);

  const hungry = ready.fish.map(({ found, hour: opening }) => {
    const hour = liveFishHour(opening, omega);
    const room = gutRoom(hour.fish, hour.pace);
    return { found, hour, room, ask: { room: filling(room, food), share: 1 } };
  });
  const mealOf = answersTo([...hungry.map(({ ask }) => ask), ...crowd.colonies.map(({ asks }) => asks.food)], (asks) => serve(asks, food));
  const pecking = hungry.map(({ found, hour, room, ask }) => {
    const meal = mealOf(ask);
    return { found, hour, food: meal, ask: { room: filling(Math.max(0, room - worthInFish(meal)), carrion), share: ready.pecked } };
  });
  const pickOf = answersTo([...pecking.map(({ ask }) => ask), ...crowd.colonies.map(({ asks }) => asks.carrion)], (asks) => serve(asks, carrion));
  const fish = pecking.map(({ ask, ...fed }): FishResponse => ({ ...fed, carrion: pickOf(ask) }));
  const colonies = crowd.colonies.map((colony): FedColony => ({ ...colony, food: mealOf(colony.asks.food), carrion: pickOf(colony.asks.carrion) }));

  const embryos = ready.clutches.map((clutch) => developClutch(clutch, temperature, omega));
  const eaten = (pool: keyof FishMeal, cause: 'feeding' | 'scavenging', part: 'fish' | 'colonies', eaters: readonly FishMeal[]): Effect[] =>
    movedOrganics(pool, scaleOrganics(addOrganics(NO_ORGANICS, ...eaters.map((eater) => eater[pool])), -1), { cause, part });

  return {
    effects: [
      ...eaten('food', 'feeding', 'fish', fish),
      ...eaten('food', 'feeding', 'colonies', colonies),
      ...eaten('carrion', 'scavenging', 'fish', fish),
      ...eaten('carrion', 'scavenging', 'colonies', colonies),
      ...excretionEffects(sumOrganics(...fish.map(({ hour }) => hour.excreted)), water, 'fish-digestion', 'fish'),
      ...burnEffects(sum(fish.map(({ hour }) => hour.burned)), water, 'fish-respiration', 'fish'),
      ...burnEffects(sum(embryos.map(({ burned }) => burned)), water, 'fish-broods', 'fish'),
      ...crowd.effects,
    ],
    oxygen,
    fish,
    clutches: embryos.map(({ clutch }) => clutch),
    colonies,
  };
}

/**
 * Health moves on the water the hour opened on and the oxygen it breathed, and
 * the larger fish hunt the small; the dead leave, and the hunters that live eat
 * what they caught of the fish and of the colonies.
 */
export function close(afterFlora: SimulationState, ready: OpenLivestock, response: LivestockResponse): LivestockProcessingResult {
  const { conditions } = ready;
  const breathed = { ...ready.resources, oxygen: response.oxygen };
  const { water } = breathed;
  const surroundings: AnimalTank = {
    resources: breathed,
    flow: conditions.flow,
    plants: afterFlora.plants,
    waterVolume: water,
    tankCapacity: afterFlora.tank.capacity,
  };

  const hunters = response.fish.map(({ found, hour }) => fishHunter(found, hour.pace));
  const fish = stalk(response.fish, hunters, coverSurface(afterFlora), water).map((one) => judgeFish(one, surroundings));
  const [alive, dead] = [fish.filter(({ isDead }) => !isDead), fish.filter(({ isDead }) => isDead)];
  const crowded = closeColonies(afterFlora, ready.colonies, response.colonies, breathed);

  const living = new Set(alive.map(({ found }) => found.id));
  const broods = broodsCarried(response.clutches);
  const bodies = dead.map((one) => remainsOf(one, broods.get(one.found.id) ?? 0, hunters, living));
  const catches = crowded.catches.map((caught) => survivorsCatch(caught, living));
  const { fed, leftOf } = devour(
    alive.map(({ after, hour }) => ({ fish: after, pace: hour.pace })),
    [...bodies, ...catches].map(({ kill }) => kill)
  );

  return {
    state: produce(crowded.state, (draft) => {
      draft.fish = fed;
      draft.clutches = clutchesWithMothers(response.clutches, draft.fish);
      for (const one of dead) {
        countDeath(draft, 'fish');
        draft.logs.push(createLog(draft.tick, 'simulation', 'warning', `${sayDead(one)} died`, 'fish-died'));
      }
    }),
    effects: [
      ...movedOrganics('waste', sumOrganics(...fish.map(({ hour }) => hour.feces)), { cause: 'fish-metabolism' }),
      ...movedOrganics('carrion', addOrganics(...bodies.map(({ rest }) => rest), ...bodies.map(({ kill }) => leftOf(kill))), { cause: 'fish-death' }),
      ...crowded.effects,
      ...movedOrganics('carrion', addOrganics(...catches.map(({ kill }) => leftOf(kill)), ...catches.map(({ forfeited }) => forfeited)), {
        cause: 'colony-death',
      }),
    ],
    fish: fish.map(({ found, hour, food, carrion, vitality, hunted }) => ({ found, hour, food, carrion, vitality, hunted })),
    colonies: crowded.hours,
  };
}
