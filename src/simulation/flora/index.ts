/**
 * The flora pass — every plant and every kind of bloom through one hour of its
 * budget, on one law, so they fix carbon from one stock and fill their
 * stores from the pools in one call, none served before another.
 *
 * Plants read the blooms and the blooms read the planting as the hour starts,
 * so none sees another's hour until the next.
 */

import { produce } from 'immer';
import type { Plant, Resources, SimulationState } from '../state.js';
import type { Levels, Opened } from '../system.js';
import { moved, type Effect } from '../core/effects.js';
import type { LogEntry } from '../core/logging.js';
import { sum } from '../core/sum.js';
import { ALGAE, sunkShare } from '../algae/index.js';
import { getPpm } from '../resources/index.js';
import { stepFlora } from '../systems/flora-budget.js';
import { floraWater, type PlantHarm } from '../systems/flora-vitality.js';
import { netSource } from '../systems/gas-exchange.js';
import { tankPools } from '../systems/nutrients.js';
import { carbonGases } from '../systems/photosynthesis.js';
import { oxygenPace, totalBurned } from '../systems/reserve.js';
import type { DeathCause } from '../core/deaths.js';
import type { VitalityResult } from '../systems/vitality.js';
import { openBloom, openPlant, serveAll, sporingEffects, uptakeEffects, type OpenBloom, type OpenPlant } from './feeding.js';
import { judgeBloom, judgePlant, lossEffects, replant, resow, type Lived } from './turnover.js';
import { bloomUnits, plantUnits } from './units.js';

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

/** The flora's hour up to the oxygen it breathes: lit, fed, and offered its carbon. */
export interface OpenFlora {
  /** The water it opens on. */
  resources: Resources;
  /** mg/L of O₂ that water holds in balance with the air. */
  saturation: number;
  /** What it takes up of the water's nutrients, hardness with them, and of the bed's. */
  uptake: Effect[];
  /** What the spores it lands fix, whatever it breathes. */
  sporing: Effect[];
  plants: OpenPlant[];
  blooms: OpenBloom[];
}

/** The flora's hour on one level of oxygen. */
export interface FloraResponse {
  /** What its budgets and its spores fix, and what they burn. */
  effects: Effect[];
  plants: Lived<OpenPlant>[];
  blooms: Lived<OpenBloom>[];
}

/** A plant's hour, for whatever reads what it did. */
export interface PlantHour {
  /** As the hour found it. */
  found: Plant;
  vitality: VitalityResult<PlantHarm>;
  /** Null where it lives. */
  diedOf: DeathCause | null;
}

export interface FloraProcessingResult {
  state: SimulationState;
  /** What the hour left: tissue shed and the dead, as waste, and what sank. */
  effects: Effect[];
  /** The dead, the offshoots and the die-backs, as the log tells them. */
  logs: LogEntry[];
  /** In `state.plants` order, the dead included. */
  plants: PlantHour[];
}

export function open({ tank: { state, held }, conditions, air }: Opened): OpenFlora {
  const { resources } = state;
  const { light, saturation } = conditions;
  const pools = tankPools(state);
  const carbon = { ...air.co2, source: netSource(held).co2 };
  const plantsAsking = plantUnits(state, light.plants, pools);
  const bloomsAsking = bloomUnits(state, light.blooms, pools);
  const servedTo = serveAll(
    [...plantsAsking, ...bloomsAsking, ...bloomsAsking.map(({ sporing }) => sporing)],
    carbon,
    pools,
    resources.water
  );
  const plants = plantsAsking.map((unit) => openPlant(unit, servedTo(unit)));
  const blooms = bloomsAsking.map((unit) =>
    openBloom(unit, servedTo(unit), servedTo(unit.sporing), sunkShare(ALGAE[unit.kind], state, conditions))
  );
  return {
    resources,
    saturation: saturation.oxygen,
    uptake: uptakeEffects(plants, blooms, resources),
    sporing: sporingEffects(blooms, resources.water),
    plants,
    blooms,
  };
}

/** Each budget's hour on what it is offered, and the spores landed beside them. */
export function respond(ready: OpenFlora, { oxygen }: Levels): FloraResponse {
  const omega = oxygenPace(oxygen, ready.saturation, FLORA_OXYGEN_HALF_SATURATION);
  const live = <Unit extends OpenPlant | OpenBloom>(unit: Unit): Lived<Unit> => ({
    ...unit,
    step: stepFlora(unit.budget, unit.p, { ...unit.hour, omega }),
  });
  const plants = ready.plants.map(live);
  const blooms = ready.blooms.map(live);

  const { water } = ready.resources;
  const fluxes = [...plants, ...blooms].map(({ step }) => step.fluxes);
  const fixed = carbonGases(sum(fluxes.map(({ assimilated }) => assimilated)));
  const respired = carbonGases(sum(fluxes.map(totalBurned)));
  return {
    effects: [
      ...moved('co2', -getPpm(fixed.co2, water), { cause: 'photosynthesis' }),
      ...moved('oxygen', getPpm(fixed.oxygen, water), { cause: 'photosynthesis' }),
      ...ready.sporing,
      ...moved('co2', getPpm(respired.co2, water), { cause: 'respiration' }),
      ...moved('oxygen', -getPpm(respired.oxygen, water), { cause: 'respiration' }),
    ],
    plants,
    blooms,
  };
}

/** Condition moves, tissue is shed, the dead go, offshoots are cut loose and spores land. */
export function close(tank: SimulationState, { resources }: OpenFlora, response: FloraResponse): FloraProcessingResult {
  const water = floraWater(resources);
  const plants = response.plants.map((unit) => judgePlant(unit, water));
  const blooms = response.blooms.map((unit) => judgeBloom(unit, water));
  const logs: LogEntry[] = [];
  return {
    state: produce(tank, (draft) => void logs.push(...replant(draft, plants), ...resow(draft, blooms))),
    effects: lossEffects(plants, blooms, tank.equipment.substrate.type === 'none'),
    logs,
    plants: plants.map(({ found, vitality, diedOf }) => ({ found, vitality, diedOf })),
  };
}
