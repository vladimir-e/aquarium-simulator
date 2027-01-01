import type { PresetId } from '../../presets/index.js';
import { freshState } from '../grow/fresh.js';
import type { DeviceId, LabTank } from '../terms.js';
import { DEVICE_IDS, lacksPower, isRunning } from './devices.js';

/**
 * The devices a tank has, running or not. The engine keeps only whether each
 * runs, so one that is off is told from one never fitted by its having run here:
 * when the tank was opened, or since by hand.
 */
export const fittedTo = (id: PresetId, { state, done }: Pick<LabTank, 'state' | 'done'>): DeviceId[] =>
  DEVICE_IDS.filter((device) => isRunning(state, device) || lacksPower(state, device) || isRunning(freshState(id), device) || done.some(({ hand }) => hand === device));
