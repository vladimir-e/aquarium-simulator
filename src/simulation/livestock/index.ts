/**
 * Livestock processing — every fish's hour: its loads follow the water, its
 * budget runs on what its gut digests, it eats, and its health moves; the
 * dead leave the tank. Every clutch develops an hour, laid or carried.
 *
 * Called during ACTIVE tier processing in tick.ts (after plants). Returns the
 * updated state, the effects of what the fish ate, passed, burned and left,
 * and each fish's hour for readouts.
 */

import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import type { Effect } from '../core/effects.js';
import type { TunableConfig } from '../config/index.js';
import { WASTE_NUTRIENTS } from '../config/nutrients.js';
import { burn, excrete, fishPace, processMetabolism, type FishHour, type Release } from '../systems/metabolism.js';
import { processHealth } from '../systems/fish-health.js';
import { oxygenPace, repairAsked } from '../systems/reserve.js';
import { FISH_COMPOSITION, fishParams } from '../systems/fish-body.js';
import type { VitalityResult } from '../systems/vitality.js';
import type { Pace } from '../systems/digestion.js';
import { calculateO2Saturation } from '../core/gases.js';
import { mintAmmonia } from '../systems/nitrogen-cycle.js';
import { createLog } from '../core/logging.js';
import { sum } from '../core/sum.js';
import { scaleOrganics, type Organics } from '../core/organics.js';
import { clutchOrganics, clutchesWithMothers, developClutch } from '../systems/clutch.js';
import { loadFish, waterToxins } from '../systems/toxicokinetics.js';
import { getPpm } from '../resources/index.js';
import { speciesPace } from './species.js';

export interface LivestockProcessingResult {
  state: SimulationState;
  /** Effects for resource changes (food, waste, O2, CO2, ammonia, minerals) */
  effects: Effect[];
  /** Each fish's budget hour, in `state.fish` order, the dead included */
  hours: FishHour[];
  /** Each fish's vitality this tick, in `state.fish` order, the dead included */
  vitalities: VitalityResult[];
  feces: Organics;
  excreted: Organics;
  /** Grams of organics the fish and their embryos burned. */
  burned: number;
}

/** The pace every fish in the tank runs at on this `oxygen`, mg/L, in `fish` order. */
export function tankPaces(
  state: Pick<SimulationState, 'fish' | 'resources'>,
  config: TunableConfig,
  oxygen = state.resources.oxygen
): Pace[] {
  const saturation = calculateO2Saturation(state.resources.temperature);
  const water = { temperature: state.resources.temperature, oxygen };
  return state.fish.map((fish) => fishPace(fish, water, saturation, config.livestock));
}

/** What a fish's burn or excretion does to the water: gill NH3 and minerals in, O2 out, CO2 in. */
function releaseEffects(released: Release, water: number, source: string): Effect[] {
  const effects: Effect[] = [
    ...mintAmmonia(released.ammonia, 'active', 'fish-gill-excretion'),
    ...WASTE_NUTRIENTS.map(
      (nutrient): Effect => ({ tier: 'active', resource: nutrient, delta: released.minerals[nutrient], source: 'fish-gill-excretion' })
    ),
    { tier: 'active', resource: 'oxygen', delta: -getPpm(released.oxygen, water), source },
    { tier: 'active', resource: 'co2', delta: getPpm(released.co2, water), source },
  ];
  return effects.filter(({ delta }) => delta !== 0);
}

export function burnEffects(grams: number, water: number, source: string): Effect[] {
  return releaseEffects(burn(grams, FISH_COMPOSITION), water, source);
}

export function excretionEffects(excess: Organics, water: number, source: string): Effect[] {
  return releaseEffects(excrete(excess), water, source);
}

const organic = (resource: 'food' | 'waste', organics: Organics, source: string): Effect[] =>
  organics.grams !== 0 ? [{ tier: 'active', resource, delta: organics, source }] : [];

/** The livestock's hour on one level of oxygen. */
export interface LivestockBreath {
  /** What the fish eat, pass, excrete and burn, and what their embryos burn. */
  effects: Effect[];
  /** The hour lived out in the tank as the flora left it: health moved, the dead gone. */
  settle: (planted: SimulationState) => LivestockProcessingResult;
}

/** The livestock's hour, breathing on `oxygen` mg/L. */
export function processLivestock(
  state: SimulationState,
  config: TunableConfig,
  oxygen = state.resources.oxygen
): LivestockProcessingResult {
  return openLivestock(state, config)(oxygen).settle(state);
}

/** The livestock's hour up to where it breathes, on the water the flora fed from: its loads stepped. */
export function openLivestock(
  state: Pick<SimulationState, 'fish' | 'clutches' | 'resources'>,
  config: TunableConfig
): (oxygen: number) => LivestockBreath {
  const livestock = config.livestock;
  const { water, temperature } = state.resources;
  const levels = waterToxins(state.resources);
  const saturation = calculateO2Saturation(temperature);
  const fish = state.fish.map((f) =>
    loadFish(f, levels, speciesPace(f.species, temperature).tau, livestock.loadRate)
  );
  const opening = tankPaces({ ...state, fish }, config);
  const healing = fish.map((f, i) => repairAsked(f.budget, fishParams(f), f.health, opening[i].supply, livestock));

  return (oxygen) => {
    const omega = oxygenPace(oxygen, saturation, livestock.oxygenHalfSaturation);
    const paces = opening.map((pace) => ({ ...pace, omega }));
    const metabolism = processMetabolism(fish, paces, healing, state.resources, livestock);
    const embryos = state.clutches.map((clutch) => developClutch(clutch, temperature, omega));
    const developed = sum(embryos.map(({ burned }) => burned));
    const effects: Effect[] = [
      ...organic('food', scaleOrganics(metabolism.foodConsumed, -1), 'fish-metabolism'),
      ...organic('waste', metabolism.feces, 'fish-metabolism'),
      ...excretionEffects(metabolism.excreted, water, 'fish-digestion'),
      ...burnEffects(metabolism.burned, water, 'fish-respiration'),
      ...burnEffects(developed, water, 'fish-broods'),
    ];

    const settle = (planted: SimulationState): LivestockProcessingResult => {
      const clutches = embryos.map(({ clutch }) => clutch);
      const carried = new Map<string, number>();
      for (const clutch of clutches) {
        const mother = clutch.motherId;
        if (mother !== undefined) carried.set(mother, (carried.get(mother) ?? 0) + clutchOrganics(clutch));
      }
      const health = processHealth({
        fish: state.fish,
        hours: metabolism.hours,
        fed: metabolism.updatedFish,
        resources: { ...planted.resources, oxygen },
        plants: planted.plants,
        tankCapacity: planted.tank.capacity,
        config: livestock,
        carried: state.fish.map((f) => carried.get(f.id) ?? 0),
      });
      return {
        state: produce(planted, (draft) => {
          draft.fish = health.survivingFish;
          draft.clutches = clutchesWithMothers(clutches, draft.fish);
          for (const fishName of health.deadFishNames) {
            draft.logs.push(createLog(draft.tick, 'simulation', 'warning', `${fishName} died`, 'fish-died'));
          }
        }),
        effects: [...effects, ...organic('waste', health.deathWaste, 'fish-death')],
        hours: metabolism.hours,
        vitalities: health.vitalities,
        feces: metabolism.feces,
        excreted: metabolism.excreted,
        burned: metabolism.burned + developed,
      };
    };
    return { effects, settle };
  };
}
