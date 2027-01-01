/**
 * Livestock processing — every fish's hour: its loads follow the water, its
 * budget runs on what its gut digests, it eats, and its health moves; the
 * dead leave the tank. Every clutch develops an hour, laid or carried. The
 * colonies live theirs beside them, all of them eating from the food at once and
 * picking at the bodies of the dead, and the fish eat what they catch of them.
 *
 * Runs after the flora. Returns the
 * updated state, the effects of what the fish ate, passed, burned and left,
 * and each fish's hour for readouts.
 */

import { produce } from 'immer';
import type { Conditions } from '../conditions.js';
import type { Resources, SimulationState } from '../state.js';
import type { Effect } from '../core/effects.js';
import { ANIMAL_REPAIR } from '../systems/animal-health.js';
import { animalOxygenPace, fishPace, openFish, processMetabolism, type FishHour } from '../systems/metabolism.js';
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
import { addOrganics, NO_ORGANICS, scaleOrganics, type Organics } from '../core/organics.js';
import { clutchOrganics, clutchesWithMothers, developClutch } from '../systems/clutch.js';
import { loadFish, waterToxins } from '../systems/toxicokinetics.js';
import { speciesPace } from './species.js';
import { openColonies, type ColonyHour } from './colonies/index.js';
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

/** The pace every fish in the tank runs at on the oxygen in its water, or on this ω, in `fish` order. */
export function tankPaces(
  { fish, resources }: Pick<SimulationState, 'fish' | 'resources'>,
  omega = animalOxygenPace(resources.oxygen, calculateO2Saturation(resources.temperature))
): Pace[] {
  return fish.map((f) => ({ ...fishPace(f, resources.temperature), omega }));
}

/** Share of its room a fish finds in the bodies lying in the tank. */
export const peckedShare = ({ carrion, water }: Pick<Resources, 'carrion' | 'water'>): number =>
  water > 0 ? monodFactor(carrion.grams / water, CARRION_HALF_SATURATION) : 0;

/** The livestock's hour on one level of oxygen. */
export interface LivestockBreath {
  /** What the livestock eat, excrete and burn, and what the embryos burn. */
  effects: Effect[];
  /** The hour lived out in the tank as the flora left it: health moved on the water it opened on and the oxygen it breathed, the dead gone. */
  close: (planted: SimulationState) => LivestockProcessingResult;
}

/** The livestock's hour up to where it breathes, on the water the flora fed from: its loads stepped. */
export function openLivestock(state: SimulationState, conditions: Conditions): (oxygen: number) => LivestockBreath {
  const { water, temperature, food, carrion } = state.resources;
  const pecked = peckedShare(state.resources);
  const levels = waterToxins(state.resources);
  const fish = state.fish.map((f) =>
    loadFish(f, levels, speciesPace(f.species, temperature).tau)
  );
  const opening = fish.map((f) => fishPace(f, temperature));
  const opened = fish.map((f, i) =>
    openFish(f, opening[i], repairAsked(f.budget, fishParams(f), f.health, opening[i].supply, ANIMAL_REPAIR))
  );
  const colonies = openColonies(state, conditions, opening, levels);

  return (oxygen) => {
    const omega = animalOxygenPace(oxygen, conditions.saturation.oxygen);
    const metabolism = processMetabolism(opened, omega);
    const crowd = colonies(omega);
    const rooms = metabolism.hours.map((hour) => gutRoom(hour.fish, hour.pace));
    const meals = serve([...rooms.map((room) => ({ room: filling(room, food), share: 1 })), ...crowd.foodAsks], food);
    const picks = serve(
      [...rooms.map((room, i) => ({ room: filling(Math.max(0, room - worthInFish(meals[i])), carrion), share: pecked })), ...crowd.carrionAsks],
      carrion
    );
    const embryos = state.clutches.map((clutch) => developClutch(clutch, temperature, omega));
    const developed = sum(embryos.map(({ burned }) => burned));
    const effects: Effect[] = [
      ...poolEffect('food', scaleOrganics(addOrganics(NO_ORGANICS, ...meals.slice(0, rooms.length)), -1), { cause: 'feeding', part: 'fish' }),
      ...poolEffect('food', scaleOrganics(addOrganics(NO_ORGANICS, ...meals.slice(rooms.length)), -1), { cause: 'feeding', part: 'colonies' }),
      ...poolEffect('carrion', scaleOrganics(addOrganics(NO_ORGANICS, ...picks.slice(0, rooms.length)), -1), { cause: 'scavenging', part: 'fish' }),
      ...poolEffect('carrion', scaleOrganics(addOrganics(NO_ORGANICS, ...picks.slice(rooms.length)), -1), { cause: 'scavenging', part: 'colonies' }),
      ...excretionEffects(metabolism.excreted, water, 'fish-digestion', 'fish'),
      ...burnEffects(metabolism.burned, water, 'fish-respiration', 'fish'),
      ...burnEffects(developed, water, 'fish-broods', 'fish'),
      ...crowd.effects,
    ];

    const close = (planted: SimulationState): LivestockProcessingResult => {
      const clutches = embryos.map(({ clutch }) => clutch);
      const carried = new Map<string, number>();
      for (const clutch of clutches) {
        const mother = clutch.motherId;
        if (mother !== undefined) carried.set(mother, (carried.get(mother) ?? 0) + clutchOrganics(clutch));
      }
      const breathed = { ...state.resources, oxygen };
      const health = processHealth({
        fish: state.fish,
        hours: metabolism.hours,
        fed: metabolism.hours.map((hour, i) => ({ ...hour.fish, gut: addOrganics(hour.fish.gut, meals[i], picks[i]) })),
        resources: breathed,
        flow: conditions.flow,
        plants: planted.plants,
        tankCapacity: planted.tank.capacity,
        cover: coverSurface(planted),
        carried: state.fish.map((f) => carried.get(f.id) ?? 0),
      });
      const crowded = crowd.close(planted, breathed, meals.slice(state.fish.length), picks.slice(state.fish.length));
      const catches = crowded.catches.map((carcass) => survivorsCatch(carcass, health.living));
      const { hunters: fedHunters, left } = devour(
        health.survivingFish,
        health.living.map((i) => metabolism.hours[i].pace),
        [...health.kills, ...catches.map(({ caught }) => caught)]
      );
      const killsLeft = left.slice(0, health.kills.length);
      const catchesLeft = left.slice(health.kills.length);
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
          ...poolEffect('waste', metabolism.feces, { cause: 'fish-metabolism' }),
          ...poolEffect('carrion', addOrganics(health.remains, ...killsLeft), { cause: 'fish-death' }),
          ...crowded.effects,
          ...poolEffect('carrion', addOrganics(NO_ORGANICS, ...catchesLeft, ...catches.map(({ forfeited }) => forfeited)), { cause: 'colony-death' }),
        ],
        hours: metabolism.hours,
        eaten: state.fish.map((_, i) => ({ food: meals[i], carrion: picks[i] })),
        vitalities: health.vitalities,
        hunted: health.hunted,
        colonies: crowded.hours,
        feces: metabolism.feces,
        excreted: metabolism.excreted,
        burned: metabolism.burned + developed,
      };
    };
    return { effects, close };
  };
}
