import { createLog } from '../core/logging.js';
import type { Equipment, SimulationState } from '../state.js';

/** What every device that runs on power keeps of it. */
export interface Powered {
  /** Whether its keeper has it switched on */
  enabled: boolean;
  /** The tick its power comes back at, there only while it is cut */
  outUntil?: number;
}

/** Every device whose power can be cut. */
export type PoweredDevice = {
  [K in keyof Equipment]: Equipment[K] extends Powered ? K : never;
}[keyof Equipment];

/** What the log calls each. */
export const POWERED_NAMES: Record<PoweredDevice, string> = {
  heater: 'heater',
  ato: 'auto top-off',
  filter: 'filter',
  powerhead: 'powerhead',
  light: 'light',
  co2Generator: 'CO2 generator',
  airPump: 'air pump',
  autoDoser: 'auto doser',
  autoFeeder: 'auto feeder',
};

export const POWERED_DEVICES = Object.keys(POWERED_NAMES) as PoweredDevice[];

/** Whether a device can run this hour: switched on, and its power not cut. */
export const isPowered = ({ enabled, outUntil }: Powered): boolean => enabled && outUntil === undefined;

/** Gives a device its power back, and logs it. */
export function restorePower(draft: SimulationState, device: PoweredDevice, source: string): void {
  delete draft.equipment[device].outUntil;
  draft.logs.push(createLog(draft.tick, source, 'info', `The ${POWERED_NAMES[device]} has power again`, { event: 'power-restored', device }));
}

/** Ends every outage whose hours are up, as the hour that starts at the tank's tick opens. */
export function endOutages(draft: SimulationState): void {
  for (const device of POWERED_DEVICES) {
    if ((draft.equipment[device].outUntil ?? Infinity) <= draft.tick) restorePower(draft, device, 'power');
  }
}
