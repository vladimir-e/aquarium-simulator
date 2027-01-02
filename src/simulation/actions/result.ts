import type { SimulationState } from '../state.js';
import { unmoved, type Acted } from '../core/effects.js';
import type { ActionResult } from './types.js';

export const done = (acted: Acted, message: string): ActionResult => ({ ...acted, message, outcome: 'done' });
export const idle = (state: SimulationState, message: string): ActionResult => ({ ...unmoved(state), message, outcome: 'idle' });
export const refused = (state: SimulationState, message: string): ActionResult => ({ ...unmoved(state), message, outcome: 'refused' });
