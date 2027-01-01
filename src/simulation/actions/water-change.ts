/**
 * Water Change action - removes old water and replaces with fresh tap water.
 *
 * Water change affects:
 * - Whatever is dissolved in the water: leaves by the same share
 * - Blooms in the water column: leave with the water, by the same share
 * - Temperature: blends toward tap water temperature
 * - Dissolved gases: O2 and CO2 blend with the tap's, in balance with the room's air
 * - Hardness: removed with the old water, brought back at tap KH and GH
 * - Water volume: always restores to 100% capacity after change
 * - Bed: optionally vacuumed, taking a share of its organic reserve out with the water
 */

import { produce } from 'immer';
import { DISSOLVED_STOCKS } from '../resources/index.js';
import type { Resources, SimulationState } from '../state.js';
import { clearPlace } from '../algae/index.js';
import { createLog, liters, logText, measured, type LogText } from '../core/logging.js';
import { addTapWater } from '../core/blending.js';
import { scaleOrganics } from '../core/organics.js';
import { done, refused } from './result.js';
import type { ActionResult, WaterChangeAction } from './types.js';

/**
 * Water change amount — fraction of tank water to replace, in (0, 1].
 * Runtime bounds are enforced in `waterChange` below.
 */
export type WaterChangeAmount = number;

/**
 * Perform a water change: remove old water (with dissolved compounds)
 * and replace with fresh tap water at tap temperature.
 *
 * Physics:
 * - Removed water carries proportional nitrogen compound mass
 * - Temperature blends via heat capacity: (oldTemp * remaining + tapTemp * added) / total
 */
export function waterChange(
  state: SimulationState,
  action: WaterChangeAction
): ActionResult {
  const { amount, vacuum = 0, tapKh } = action;

  // Validate amount
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1) {
    return refused(state, 'Invalid water change amount');
  }
  if (!Number.isFinite(vacuum) || vacuum < 0 || vacuum > 1) {
    return refused(state, 'Invalid gravel vac share');
  }
  if (tapKh !== undefined && (!Number.isFinite(tapKh) || tapKh < 0)) {
    return refused(state, 'Water comes at a hardness of 0 dKH or more');
  }

  const currentWater = state.resources.water;
  const capacity = state.tank.capacity;

  // Nothing to change if tank is empty
  if (currentWater <= 0) {
    return refused(state, 'No water to change');
  }

  // Calculate water dynamics:
  // 1. Remove X% of current water
  // 2. Fill back to 100% capacity
  const waterRemoved = currentWater * amount;
  const remainingWater = currentWater - waterRemoved;
  const waterAdded = capacity - remainingWater; // Fill to 100%
  const percent = `${Math.round(amount * 100)}%`;
  const vacuumed = vacuum > 0 && state.equipment.substrate.organicReserve.grams > 0;
  const mulm = vacuumed ? `, vacuumed ${Math.round(vacuum * 100)}% of the bed's mulm` : '';
  const brought = tapKh === undefined ? '' : `, with water of ${tapKh} dKH`;
  const line = (lead: string): LogText =>
    measured`${lead} (removed ${liters(waterRemoved)}, added ${liters(waterAdded)})${brought}${mulm}`;

  const source = tapKh === undefined ? state.environment : { ...state.environment, tapKh };

  const newState = produce(state, (draft) => {
    // 1. The old water takes its share of all that is dissolved in it, and the tap fills the tank back up
    const left = Object.fromEntries(DISSOLVED_STOCKS.map((stock) => [stock, state.resources[stock] * (1 - amount)])) as Pick<Resources, (typeof DISSOLVED_STOCKS)[number]>;
    const topped = addTapWater({ ...state.resources, ...left, water: remainingWater }, source, waterAdded);
    Object.assign(draft.resources, left, topped, { water: capacity });
    draft.algae = clearPlace(state, 'column', amount);

    // 2. The gravel vac pulls mulm out with the water
    draft.equipment.substrate.organicReserve = scaleOrganics(draft.equipment.substrate.organicReserve, 1 - vacuum);

    // 3. Log the action
    draft.logs.push(createLog(draft.tick, 'user', 'info', line(`Water change: ${percent}`), { event: 'water-changed', tapKh: source.tapKh }));
  });

  return done(newState, logText(line(`Changed ${percent} water`)));
}
