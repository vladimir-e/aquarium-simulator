import type { SimulationState } from '../state.js';
import type { ActionResult } from './types.js';

export const done = (state: SimulationState, message: string): ActionResult => ({ state, message, outcome: 'done' });
export const idle = (state: SimulationState, message: string): ActionResult => ({ state, message, outcome: 'idle' });
export const refused = (state: SimulationState, message: string): ActionResult => ({ state, message, outcome: 'refused' });
