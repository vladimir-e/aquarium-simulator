import { produce } from 'immer';
import { andThen, unmoved, type Acted } from '../tank/effects.js';
import { createLog } from '../tank/logging.js';
import type { SimulationState } from '../tank/state.js';
import type { Powered, PoweredDevice } from '../tank/fittings.js';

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
