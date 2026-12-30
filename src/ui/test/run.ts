import { DEFAULT_CONFIG } from '../../simulation/config/index.js';
import { applyAction, createSimulation, type SimulationState } from '../../simulation/index.js';
import type { Run } from '../../keeper/index.js';
import { carryRun, changeRun, openRun } from '../run/index.js';

export function bare(state: SimulationState = createSimulation({ tankCapacity: 200 })): Run {
  return openRun(state, DEFAULT_CONFIG);
}

/** A tank carried `hours` on, fed by hand each day. */
export function fed(state: SimulationState, hours: number): Run {
  let run = bare(state);
  for (let hour = 0; hour < hours; hour += 24) {
    run = changeRun(run, applyAction(run.state, { type: 'feed', amount: 0.5 }).state, DEFAULT_CONFIG);
    run = carryRun(run, state.tick + Math.min(hour + 24, hours), { schedule: [] }, DEFAULT_CONFIG);
  }
  return run;
}

/**
 * Ten days of a stocked, planted, fed tank — every surface has real figures.
 * Soft tap keeps the uncycled ammonia mostly ionised, so every fish lives.
 */
export function stocked(): Run {
  let state = createSimulation({ tankCapacity: 200, tapKh: 1 });
  for (let i = 0; i < 6; i++) {
    state = applyAction(state, { type: 'addFish', species: 'neon_tetra' }).state;
  }
  for (let i = 0; i < 2; i++) {
    state = applyAction(state, { type: 'addPlant', species: 'anubias' }).state;
  }
  return fed(state, 24 * 10);
}
