import type { SimulationState } from '../state.js';
import { unmoved, type Landed } from '../core/effects.js';
import type { Handled } from './types.js';

export const done = (acted: Landed, message: string): Handled => ({ ...acted, message, outcome: 'done' });
export const idle = (state: SimulationState, message: string): Handled => ({ ...unmoved(state), message, outcome: 'idle' });
export const refused = (state: SimulationState, message: string): Handled => ({ ...unmoved(state), message, outcome: 'refused' });
