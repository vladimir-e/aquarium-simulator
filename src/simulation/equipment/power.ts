import { produce } from 'immer';
import { andThen, unmoved, type Acted } from '../core/effects.js';
import { createLog } from '../core/logging.js';
import type { Equipment, SimulationState } from '../state.js';

/** What every device that runs on power keeps of it. */
export interface Powered {
  /** Whether its keeper has it switched on */
  enabled: boolean;
  /** The tick its power comes back at, there only while it is cut: gone from the tank that tick opens on */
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

/** What a device getting its power back comes to. */
export const saysRestored = ({ equipment }: SimulationState, device: PoweredDevice): string =>
  `The ${POWERED_NAMES[device]} has power again${equipment[device].enabled ? '' : ', and is switched off'}`;

/** The tank with a device's power back, told under `source`. */
export const restorePower = (state: SimulationState, device: PoweredDevice, source: string): Acted => ({
  ...unmoved(produce(state, (draft) => void delete draft.equipment[device].outUntil)),
  logs: [createLog(state.tick, source, 'info', saysRestored(state, device), { event: 'power-restored', device })],
});

/** The tank with every outage ended whose hours are up, as an hour leaves it: whoever comes to it next finds the device running. */
export const endOutages = (state: SimulationState): Acted =>
  POWERED_DEVICES.filter((device) => (state.equipment[device].outUntil ?? Infinity) <= state.tick).reduce(
    (tank, device) => andThen(tank, (left) => restorePower(left, device, 'power')),
    unmoved(state)
  );
