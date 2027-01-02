/**
 * What the microbes do in an hour: the nitrifiers, and the rot. The two share
 * the oxygen the filter's flow brings its media, so one balance finds the level
 * inside for both.
 */

import type { Conditions } from '../tank/conditions.js';
import { getPh } from '../base/carbonate.js';
import type { Effect } from '../tank/effects.js';
import { consistentHour } from '../base/kinetics.js';
import type { LogEntry } from '../tank/logging.js';
import type { SimulationState } from '../tank/state.js';
import type { Levels, Opened } from '../tank/system.js';
import { debrisBreath, decomposition, openRot, rotIn, type MicrobeTank, type OpenRot, type Rot } from './decomposition.js';
import { turnover } from './nitrifier-colonies.js';
import { colonyQuarters } from './nitrifier-quarters.js';
import { nitrifyAt, onFilterFlow, openNitrifiers, oxidation, type Nitrified, type OpenNitrifiers } from './nitrogen-cycle.js';

/** The nitrifiers in this tank, sharing the media's oxygen with the rot there. */
const nitrifyIn = (opened: OpenNitrifiers, rot: Rot, { resources, equipment }: MicrobeTank, oxygen: number): Nitrified =>
  nitrifyAt(
    onFilterFlow(opened, rot.filterFlow),
    { ammonia: resources.ammonia, nitrite: resources.nitrite, ph: getPh(resources) },
    oxygen,
    debrisBreath(rot, equipment.filter.debris)
  );

/** The nitrifiers, and the rot they share the media's oxygen with, ready for the hour. */
export interface OpenMicrobes {
  nitrifiers: OpenNitrifiers;
  rot: OpenRot;
}

const openMicrobes = (state: SimulationState, conditions: Pick<Conditions, 'surface' | 'flow'>): OpenMicrobes => ({
  nitrifiers: openNitrifiers(state.resources, state.resources, colonyQuarters(state, conditions)),
  rot: openRot(state, conditions),
});

/** The nitrifiers' hour on a whole tank as it stands. */
export function nitrifyTank(state: SimulationState, conditions: Pick<Conditions, 'surface' | 'flow'>, oxygen: number): Nitrified {
  const { nitrifiers, rot } = openMicrobes(state, conditions);
  return nitrifyIn(nitrifiers, rotIn(rot, state), state, oxygen);
}

/**
 * The hour of the tank's nitrifiers once its ammonia has come to rest: `load` mg
 * of it arriving each hour, and standing at the level where they take just that.
 * They have to be able to, or it never does.
 */
export function nitrifyAtRest(
  state: SimulationState,
  conditions: Pick<Conditions, 'surface' | 'flow'>,
  load: number,
  oxygen: number
): Nitrified {
  const { resources, equipment } = state;
  const ready = openMicrobes(state, conditions);
  const rot = rotIn(ready.rot, state);
  return consistentHour(
    0,
    (standing) => ({
      standing,
      ...nitrifyIn(ready.nitrifiers, rot, { resources: { ...resources, ammonia: standing + load }, equipment }, oxygen),
    }),
    ({ standing, ammoniaConsumed }) => standing + load - ammoniaConsumed,
    () => load
  );
}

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
  /** Nothing they do is told. */
  logs: LogEntry[];
}

export const open = ({ tank: { state }, conditions }: Opened): OpenMicrobes => openMicrobes(state, conditions);

export function respond(ready: OpenMicrobes, { oxygen, afterBreath }: MicrobeLevels): MicrobesResponse {
  const rot = rotIn(ready.rot, afterBreath);
  const nitrified = nitrifyIn(ready.nitrifiers, rot, afterBreath, oxygen);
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
  logs: [],
});
