/**
 * What the microbes do in an hour: the nitrifiers, and the rot. The two share
 * the oxygen the filter's flow brings its media, so one balance finds the level
 * inside for both.
 */

import type { Effect } from '../core/effects.js';
import type { SimulationState } from '../state.js';
import type { Levels, Opened } from '../system.js';
import { decomposition, rotIn, type MicrobeTank } from './decomposition.js';
import { turnover } from './nitrifier-colonies.js';
import { nitrifyBeside, onFilterFlow, openMicrobes, oxidation, type Nitrified, type OpenMicrobes } from './nitrogen-cycle.js';

/** What the microbes meet at one trial of the hour's balance. */
export interface MicrobeLevels extends Levels {
  /** The tank the living have eaten, excreted and breathed in at that oxygen. */
  afterBreath: MicrobeTank;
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

export const open = ({ tank: { state }, conditions }: Opened): OpenMicrobes => openMicrobes(state, conditions);

export function respond(ready: OpenMicrobes, { oxygen, afterBreath }: MicrobeLevels): MicrobesResponse {
  const rot = rotIn(ready.rot, afterBreath);
  const nitrified = nitrifyBeside(ready.nitrifiers, rot, afterBreath, oxygen);
  return {
    effects: [...decomposition(rot, afterBreath, oxygen, nitrified.inside.media), ...oxidation(nitrified, ready.nitrifiers.water)],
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
