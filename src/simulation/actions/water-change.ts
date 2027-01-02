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
import { DISSOLVED_STOCKS, type KeptIn } from '../tank/resources/index.js';
import type { SimulationState } from '../tank/state.js';
import { clearPlace } from '../flora/algae/index.js';
import { moveTo } from '../tank/acts.js';
import { liters, logText, measured, type LogText } from '../tank/logging.js';
import { addTapWater } from '../tank/blending.js';
import { isNoFlow, scaleOrganics } from '../base/organics.js';
import { done, refused, userLine } from './result.js';
import type { Handled, WaterChangeAction } from './types.js';

/** Share of the tank's water replaced, in (0, 1]. */
export type WaterChangeAmount = number;

type Dissolved = (typeof DISSOLVED_STOCKS)[number];

export function waterChange(
  state: SimulationState,
  action: WaterChangeAction
): Handled {
  const { amount, vacuum = 0, tapKh } = action;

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

  if (currentWater <= 0) {
    return refused(state, 'No water to change');
  }

  const waterRemoved = currentWater * amount;
  const remainingWater = currentWater - waterRemoved;
  const waterAdded = capacity - remainingWater;
  const percent = `${Math.round(amount * 100)}%`;
  const vacuumed = vacuum > 0 && !isNoFlow(state.equipment.substrate.organicReserve);
  const mulm = vacuumed ? `, vacuumed ${Math.round(vacuum * 100)}% of the bed's mulm` : '';
  const brought = tapKh === undefined ? '' : `, with water of ${tapKh} dKH`;
  const line = (lead: string): LogText =>
    measured`${lead} (removed ${liters(waterRemoved)}, added ${liters(waterAdded)})${brought}${mulm}`;

  const source = tapKh === undefined ? state.environment : { ...state.environment, tapKh };

  // The old water takes its share of all that is dissolved in it, the tap fills the tank back up, and the gravel vac pulls mulm out with the water.
  const left = Object.fromEntries(DISSOLVED_STOCKS.map((stock) => [stock, state.resources[stock] * (1 - amount)])) as Pick<KeptIn<'water'>, Dissolved>;
  const filled = { ...left, ...addTapWater({ ...state.resources, ...left, water: remainingWater }, source, waterAdded), water: capacity };
  const levels = { ...filled, ...(vacuumed && { mulm: scaleOrganics(state.equipment.substrate.organicReserve, 1 - vacuum) }) };

  const drained = produce(state, (draft) => {
    draft.algae = clearPlace(state, 'column', amount);
  });

  return done(moveTo('waterChange', drained, levels), logText(line(`Changed ${percent} water`)), [
    userLine(state, line(`Water change: ${percent}`), { event: 'water-changed', tapKh: source.tapKh }),
  ]);
}
