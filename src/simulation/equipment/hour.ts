/** What every device, the bed and the scape do in an hour. */

import { applyEffects, type Effect } from '../core/effects.js';
import { boundCarbon } from '../core/carbonate.js';
import { sum } from '../core/sum.js';
import { getDkh } from '../resources/helpers.js';
import type { SimulationState } from '../state.js';
import { heaterUpdate, applyHeaterStateChange } from './heater.js';
import { atoUpdate } from './ato.js';
import { substrateUpdate } from './substrate.js';
import { hardscapeUpdate } from './hardscape.js';
import { co2GeneratorUpdate, applyCo2GeneratorStateChange } from './co2-generator.js';
import { autoDoserUpdate } from './auto-doser.js';
import { autoFeederUpdate } from './auto-feeder.js';

/**
 * The CO₂ the bicarbonate gives up to the acid of the bed and the wood, less
 * what it takes to dissolve the rock: the KH these moved is protons', so the
 * carbon it stood for stays in the water.
 */
function bicarbonateFreed({ resources: { co2, kh, water } }: SimulationState, effects: readonly Effect[]): Effect[] {
  const moved = sum(effects.flatMap((effect) => (effect.resource === 'kh' ? [effect.delta] : [])));
  if (moved === 0) return [];
  const delta = boundCarbon(co2, getDkh(kh, water)) - boundCarbon(co2, getDkh(kh + moved, water));
  return [{ resource: 'co2', delta, cause: 'bicarbonate' }];
}

/**
 * Collects effects from all equipment and applies equipment state changes.
 * Returns the updated state and collected effects.
 */
export function processEquipment(state: SimulationState): {
  state: SimulationState;
  effects: Effect[];
  /** The top-off's, already in the state. */
  toppedOff: Effect[];
} {
  const effects: Effect[] = [];
  // The top-off is in the water before anything meters into it.
  const toppedOff = atoUpdate(state);
  let updatedState = applyEffects(state, toppedOff);

  effects.push(...substrateUpdate(updatedState));

  effects.push(...hardscapeUpdate(updatedState));
  effects.push(...bicarbonateFreed(updatedState, effects));

  // Process heater
  const heaterResult = heaterUpdate(updatedState);
  effects.push(...heaterResult.effects);
  updatedState = applyHeaterStateChange(updatedState, heaterResult.isOn);

  // Process CO2 generator
  const co2Result = co2GeneratorUpdate(updatedState);
  effects.push(...co2Result.effects);
  updatedState = applyCo2GeneratorStateChange(updatedState, co2Result.isOn);

  // Process auto doser
  const autoDoserResult = autoDoserUpdate(updatedState);
  effects.push(...autoDoserResult.effects);
  updatedState = autoDoserResult.state;

  effects.push(...autoFeederUpdate(updatedState));

  return { state: updatedState, effects, toppedOff };
}
