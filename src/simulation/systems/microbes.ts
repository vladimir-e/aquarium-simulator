/**
 * What the microbes do in an hour: the nitrifiers, and the rot. The two share
 * the oxygen the filter's flow brings its media, so one balance finds the level
 * inside for both.
 */

import type { Effect } from '../core/effects.js';
import type { Conditions } from '../conditions.js';
import type { SimulationState } from '../state.js';
import type { Booked, Levels } from '../system.js';
import { decomposition, openRot, rotIn, type OpenRot } from './decomposition.js';
import { turnover } from './nitrifier-colonies.js';
import { colonyQuarters } from './nitrifier-quarters.js';
import { nitrifyPools, onFilterFlow, openNitrifiers, oxidation, type Nitrified, type OpenNitrifiers } from './nitrogen-cycle.js';

export interface OpenMicrobes {
  nitrifiers: OpenNitrifiers;
  rot: OpenRot;
}

export interface MicrobesResponse {
  /** What rots, settles and is trapped, and what the nitrifiers oxidise. */
  effects: Effect[];
  /** On the flow the filter ran at. */
  nitrifiers: OpenNitrifiers;
  nitrified: Nitrified;
}

export interface MicrobesProcessingResult {
  state: SimulationState;
  /** What the nitrifiers' colonies gained and lost. */
  effects: Effect[];
}

export const open = ({ state }: Pick<Booked, 'state'>, conditions: Conditions): OpenMicrobes => ({
  nitrifiers: openNitrifiers(state.resources, state.resources, colonyQuarters(state, conditions)),
  rot: openRot(state, conditions),
});

export function respond(opened: OpenMicrobes, { oxygen, pools }: Levels): MicrobesResponse {
  const rot = rotIn(opened.rot, pools);
  const nitrifiers = onFilterFlow(opened.nitrifiers, rot.filterFlow);
  const nitrified = nitrifyPools(nitrifiers, rot, pools, oxygen);
  return {
    effects: [...decomposition(rot, pools, oxygen, nitrified.oxygen.media), ...oxidation(nitrified, nitrifiers.water)],
    nitrifiers,
    nitrified,
  };
}

export const close = (state: SimulationState, _opened: OpenMicrobes, { nitrifiers, nitrified }: MicrobesResponse): MicrobesProcessingResult => ({
  state,
  effects: turnover(nitrifiers, nitrified),
});
