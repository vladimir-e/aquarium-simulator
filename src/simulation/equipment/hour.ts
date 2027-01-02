/** What every device, the bed and the scape do in an hour. */

import { moved, type Effect } from '../tank/effects.js';
import { boundCarbon } from '../base/carbonate.js';
import { sum } from '../base/sum.js';
import { getDkh } from '../base/concentration.js';
import type { SimulationState } from '../tank/state.js';
import { heaterUpdate } from './heater.js';
import { substrateUpdate } from './substrate.js';
import { hardscapeUpdate } from './hardscape.js';
import { co2GeneratorUpdate } from './co2-generator.js';
import { autoDoserUpdate } from './auto-doser.js';
import { autoFeederUpdate } from './auto-feeder.js';

/**
 * The CO₂ the bicarbonate gives up to the acid of the bed and the wood, less
 * what it takes to dissolve the rock: the KH these moved is protons', so the
 * carbon it stood for stays in the water. It answers for the `effects` handed
 * to it and no others, so whatever moves KH here has to be among them; what
 * moves it later in the hour is answered by `surfaceExchange`.
 */
function bicarbonateFreed({ resources: { co2, kh, water } }: SimulationState, effects: readonly Effect[]): Effect[] {
  const neutralised = sum(effects.flatMap((effect) => (effect.resource === 'kh' ? [effect.delta] : [])));
  if (neutralised === 0) return [];
  const delta = boundCarbon(co2, getDkh(kh, water)) - boundCarbon(co2, getDkh(kh + neutralised, water));
  return moved('co2', delta, { cause: 'bicarbonate' });
}

/**
 * Every transfer the devices, the bed and the scape ask for in the hour, off
 * the tank as it opened. None reads another's, and none keeps anything of the
 * hour: what one did is told by the transfers it caused. The top-off is asked
 * before them, for it is in the water before anything meters into it.
 */
export function processEquipment(state: SimulationState): Effect[] {
  const ground = [...substrateUpdate(state), ...hardscapeUpdate(state)];
  return [
    ...ground,
    ...bicarbonateFreed(state, ground),
    ...heaterUpdate(state),
    ...co2GeneratorUpdate(state),
    ...autoDoserUpdate(state),
    ...autoFeederUpdate(state),
  ];
}
