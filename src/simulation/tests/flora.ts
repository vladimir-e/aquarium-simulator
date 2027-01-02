import { produce } from 'immer';
import { createSimulation } from '../create-simulation.js';
import type { Plant, Resources, SimulationState } from '../state.js';
import { NUTRIENT_HALF_SATURATION } from '../systems/nutrients.js';
import { NUTRIENTS } from '../core/nutrients.js';
import { close, open, respond, type FloraProcessingResult, type FloraResponse } from '../flora/index.js';
import { HOURS_PER_DAY } from '../core/clock.js';
import { calculateTankHeight } from '../core/geometry.js';
import { calculateParAtDepth } from '../equipment/light.js';
import { ALGAE_KINDS } from '../algae/index.js';
import type { AlgaeKind } from '../tank/species.js';
import { waterExtinction } from '../algae/light-loss.js';
import { CARE_SHEET_PHOTOPERIOD } from '../systems/flora.js';
import {
  buyOffshoot,
  stepFlora,
  storeGap,
  takeUp,
  type FloraFluxes,
  type FloraParams,
  type FloraState,
} from '../systems/flora-budget.js';
import type { GasHours } from '../systems/gas-exchange.js';
import { bloomAt } from './blooms.js';
import { openedOn } from './open.js';

export const lampsOn = (hour: number, photoperiod = CARE_SHEET_PHOTOPERIOD): boolean => hour % 24 < photoperiod;

export interface Growth {
  states: FloraState[];
  fluxes: FloraFluxes[];
  /** Hours its buffer cut a unit loose. */
  buds: number[];
}

export interface GrowthTerms {
  room?: (state: FloraState) => number;
  /** Grams of structure its buffer cuts loose. */
  offshoot?: number;
  /** False on lean water: nothing tops the stores up. */
  fed?: boolean;
  until?: (growth: Growth) => boolean;
}

/**
 * A unit's hours under saturating light and carbon for the care-sheet
 * photoperiod, at the reference temperature in full oxygen, every store topped
 * up each hour unless the water is lean, for `hours` or until it passes.
 */
export function grow(p: FloraParams, start: FloraState, hours: number, terms: GrowthTerms = {}): Growth {
  const { room = (): number => 1, offshoot = Infinity, fed = true, until = (): boolean => false } = terms;
  const growth: Growth = { states: [], fluxes: [], buds: [] };
  let state = start;
  for (let hour = 0; hour < hours; hour++) {
    const stocked = fed ? takeUp(state, storeGap(state, p)) : state;
    const offered = lampsOn(hour) ? p.pAm * stocked.structure : 0;
    const step = stepFlora(stocked, p, { offered, tau: 1, omega: 1, room: room(stocked) });
    const bud = buyOffshoot(step.state, p, offshoot);
    if (bud) growth.buds.push(hour);
    state = bud?.parent ?? step.state;
    growth.states.push(state);
    growth.fluxes.push(step.fluxes);
    if (until(growth)) break;
  }
  return growth;
}

/** Grams of tissue it holds, all told. */
export const floraOrganics = ({ reserve, offshootBuffer, structure }: FloraState): number => reserve + offshootBuffer + structure;

/** Hours until the first value that passes, Infinity where none does. */
export function hoursUntil<T>(series: readonly T[], passes: (value: T) => boolean): number {
  const hour = series.findIndex(passes);
  return hour < 0 ? Infinity : hour + 1;
}

/** The lamp set to land this much PAR at the floor round the clock, through the tank's water as it stands. */
function lightFloor(draft: SimulationState, par: number): void {
  const passed = calculateParAtDepth(1, calculateTankHeight(draft.tank.capacity), waterExtinction(draft));
  draft.equipment.light = { enabled: par > 0, par: par / passed, schedule: { startHour: 0, duration: HOURS_PER_DAY } };
}

const RICH = 1000;

export type TankTerms = {
  plants?: Plant[];
  algae?: Partial<Record<AlgaeKind, number>>;
  /** PAR at the floor. */
  light?: number;
  /** The day at the floor, by the hour. */
  lightByHour?: number[];
} & Partial<Pick<Resources, 'co2' | 'nitrate' | 'phosphate' | 'oxygen' | 'water'>>;

/**
 * A mid-band 100 L tank on water rich in carbon and every nutrient, with this
 * planting, blooms at these coverages, this light, and any resource it names.
 */
export function floraTank({ plants = [], algae = {}, light, lightByHour, ...resources }: TankTerms = {}): SimulationState {
  return produce(createSimulation({ tankCapacity: 100 }, 1), (draft) => {
    const water = resources.water ?? draft.resources.water;
    for (const n of NUTRIENTS) draft.resources[n] = NUTRIENT_HALF_SATURATION[n] * RICH * water;
    draft.resources.nitrate = 20 * water;
    draft.resources.co2 = 30;
    Object.assign(draft.resources, resources);
    for (const kind of ALGAE_KINDS) draft.algae[kind] = bloomAt(draft, kind, algae[kind] ?? 0);
    draft.plants = plants;
    if (light !== undefined) lightFloor(draft, light);
    if (lightByHour !== undefined) draft.lightByHour = lightByHour;
  });
}

export interface Lighting {
  /** PAR at the substrate this hour. */
  par: (hour: number) => number;
  day: number[];
}

export const DARK: Lighting = { par: () => 0, day: new Array(24).fill(0) };

/** A care-sheet photoperiod at this PAR. */
export function litDay(par: number): Lighting {
  const day = Array.from({ length: 24 }, (_, hour) => (lampsOn(hour) ? par : 0));
  return { par: (hour) => day[hour % 24], day };
}

/** The pass's hour, with the response it closed on. */
export interface PassHour extends FloraProcessingResult {
  response: FloraResponse;
}

export interface FloraRun {
  state: SimulationState;
  hours: PassHour[];
}

export interface RunTerms {
  keep?: (state: SimulationState, hour: number) => SimulationState;
  until?: (run: FloraRun) => boolean;
}

/** The flora pass, with every effect of it, breathing on the oxygen its water holds, under its own air but for the gases `air` names. */
export function floraHour(state: SimulationState, air: Partial<GasHours> = {}): PassHour {
  const ready = open(openedOn(state, air));
  const response = respond(ready, state.resources);
  const closed = close(state, ready, response);
  return { ...closed, response, effects: [...ready.uptake, ...response.effects, ...closed.effects] };
}

/**
 * The flora pass hour by hour on water and a bed held as they stand, each hour's state
 * handed to `keep` before the next, for `hours` or until it passes.
 */
export function runFlora(start: SimulationState, hours: number, lighting: Lighting, terms: RunTerms = {}): FloraRun {
  const { keep = (state): SimulationState => state, until = (): boolean => false } = terms;
  const run: FloraRun = { state: start, hours: [] };
  for (let hour = 0; hour < hours; hour++) {
    const lit = produce(run.state, (draft) => {
      lightFloor(draft, lighting.par(hour));
      draft.lightByHour = lighting.day;
    });
    const result = floraHour(lit);
    run.hours.push(result);
    run.state = keep(result.state, hour);
    if (until(run)) break;
  }
  return run;
}
