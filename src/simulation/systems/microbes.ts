/**
 * What the microbes do in an hour: the nitrifiers, and the rot. The two share
 * the oxygen the filter's flow brings its media, so one balance finds the level
 * inside for both.
 */

import type { Effect } from '../core/effects.js';
import type { SimulationState } from '../state.js';
import type { Levels, Opened } from '../system.js';
import { decomposition, openRot, rotIn, type OpenRot, type Pools } from './decomposition.js';
import { turnover } from './nitrifier-colonies.js';
import { colonyQuarters } from './nitrifier-quarters.js';
import { nitrifyPools, onFilterFlow, openNitrifiers, oxidation, type Nitrified, type OpenNitrifiers } from './nitrogen-cycle.js';

/** What the microbes meet at one trial of the hour's balance. */
export interface MicrobeLevels extends Levels {
  /** As the living have eaten from them and excreted into them at that oxygen. */
  pools: Pools;
}

export interface OpenMicrobes {
  nitrifiers: OpenNitrifiers;
  rot: OpenRot;
}

export interface MicrobesResponse {
  /** What rots, settles and is trapped, and what the nitrifiers oxidise. */
  effects: Effect[];
  /** L/h the filter ran at. */
  filterFlow: number;
  nitrified: Nitrified;
}

export interface MicrobesProcessingResult {
  state: SimulationState;
  /** What the nitrifiers' colonies gained and lost. */
  effects: Effect[];
}

export const open = ({ tank: { state }, conditions }: Opened): OpenMicrobes => ({
  nitrifiers: openNitrifiers(state.resources, state.resources, colonyQuarters(state, conditions)),
  rot: openRot(state, conditions),
});

export function respond(opened: OpenMicrobes, { oxygen, pools }: MicrobeLevels): MicrobesResponse {
  const rot = rotIn(opened.rot, pools);
  const nitrified = nitrifyPools(opened.nitrifiers, rot, pools, oxygen);
  return {
    effects: [...decomposition(rot, pools, oxygen, nitrified.oxygen.media), ...oxidation(nitrified, opened.nitrifiers.water)],
    filterFlow: rot.filterFlow,
    nitrified,
  };
}

export const close = (
  state: SimulationState,
  { nitrifiers }: OpenMicrobes,
  { filterFlow, nitrified }: MicrobesResponse
): MicrobesProcessingResult => ({
  state,
  effects: turnover(onFilterFlow(nitrifiers, filterFlow), nitrified),
});
