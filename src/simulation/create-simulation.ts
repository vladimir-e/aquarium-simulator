/** The builder of a new tank: fitted out, filled from the tap and empty. */

import { celsius, createLog, liters, measured } from './tank/logging.js';
import { DEFAULT_LOG_LIMIT } from './tank/tank-log.js';
import { createRng } from './base/rng.js';
import { noDeaths } from './tank/deaths.js';
import { calculateCo2Saturation, calculateO2Saturation } from './base/gases.js';
import { DEFAULT_FILTER } from './equipment/filter.js';
import { DEFAULT_POWERHEAD } from './equipment/powerhead.js';
import { DEFAULT_SUBSTRATE, freshSubstrate } from './equipment/substrate.js';
import type { AutoTopOff, Co2Generator, DeviceId, DeviceSettings, Equipment, HardscapeItemSpec, Heater, Lid, Substrate } from './tank/fittings.js';
import { calculateHardscapeSlots, createHardscapeItem, DEFAULT_HARDSCAPE } from './equipment/hardscape.js';
import { DEFAULT_LIGHT } from './equipment/light.js';
import { DEFAULT_AIR_PUMP } from './equipment/air-pump.js';
import { DEFAULT_AUTO_DOSER } from './equipment/auto-doser.js';
import { DEFAULT_AUTO_FEEDER } from './equipment/auto-feeder.js';
import { DEVICES, isKeptByEngine, ROOM, TAP, WATER_TEMPERATURE, type Dial, type Dials } from './actions/dials.js';
import { scheduledLightHistory } from './hour/conditions.js';
import { emptyBlooms, mapKinds } from './flora/algae/blooms.js';
import { getGhMass, getKhMass } from './base/concentration.js';
import { emptyOf } from './tank/resources/index.js';
import type { AlertState, Environment, SimulationState, Tank } from './tank/state.js';

/** The settings each device starts on, those left out at its defaults. */
type Fittings = { [D in DeviceId]?: Partial<DeviceSettings[D]> };

export interface SimulationConfig extends Fittings {
  /** Tank capacity in liters */
  tankCapacity: number;
  /** Initial temperature in °C (defaults to 25) */
  initialTemperature?: number;
  /** Room temperature in °C (defaults to 22) */
  roomTemperature?: number;
  /** CO₂ in the room's air, ppm (defaults to 800, a lived-in room's) */
  roomCo2?: number;
  /** Relative humidity of the room's air, % (defaults to 50) */
  roomHumidity?: number;
  /** Tap water temperature in °C (defaults to 20) */
  tapWaterTemperature?: number;
  /** Tap water carbonate hardness in dKH (defaults to 4) */
  tapKh?: number;
  /** Tap water general hardness in dGH (defaults to 6) */
  tapGh?: number;
  /** Initial substrate configuration */
  substrate?: Pick<Substrate, 'type'>;
  /** Initial hardscape — each piece goes in fresh */
  hardscape?: { items: HardscapeItemSpec[] };
}

const DEFAULT_TEMPERATURE = 25;

const DEFAULT_ENVIRONMENT: Environment = {
  roomTemperature: 22,
  // Twice the outdoor air's: people breathing with the windows shut.
  roomCo2: 800,
  roomHumidity: 50,
  tapWaterTemperature: 20,
  tapKh: 4,
  tapGh: 6,
};

export const DEFAULT_HEATER: Heater = {
  enabled: true,
  targetTemperature: 25,
  wattage: 100,
};

const DEFAULT_LID: Lid = {
  type: 'none',
};

const DEFAULT_ATO: AutoTopOff = {
  enabled: false,
};

const DEFAULT_CO2_GENERATOR: Co2Generator = {
  enabled: false,
  bubbleRate: 1.0, // 1 bps default
  schedule: {
    startHour: 7, // 7am (1 hour before lights default)
    duration: 10, // 10 hours (7am-5pm, ends 1 hour before lights off)
  },
};

/** Every alert clear: what a new tank starts on. */
function quietAlerts(): AlertState {
  return {
    waterLevelCritical: false,
    ...mapKinds(() => false),
    highAmmonia: false,
    highNitrite: false,
    highNitrate: false,
    lowOxygen: false,
    highCo2: false,
    deadBody: false,
  };
}

/**
 * Every threshold in the engine is a comparison, and `NaN` fails all of them —
 * so one that reaches a resource is never noticed and never leaves: the tank is
 * poisoned for the rest of its life. Construction is the last place it can be
 * refused, and it is refused wherever it sits in the input.
 */
function refuseNonFinite(value: unknown, path: string): void {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`createSimulation: ${path} is ${value}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => refuseNonFinite(item, `${path}[${index}]`));
    return;
  }
  if (typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) refuseNonFinite(item, `${path}.${key}`);
  }
}

function refuseUntaken<T>(path: string, { takes, needs }: Dial<T>, value: T): void {
  if (!takes(value)) throw new Error(`createSimulation: ${path} must be ${needs}, got ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`);
}

/** What is `given` of these settings over the `standing` ones, each as its dial takes and keeps it. */
function dialled<S extends object>(dials: Dials<S>, standing: S, given: Partial<S>, path = ''): S {
  const set = (Object.keys(dials) as (keyof S & string)[]).flatMap((setting) => {
    const value = given[setting];
    if (value === undefined) return [];
    const dial: Dial<S[typeof setting]> = dials[setting];
    refuseUntaken(`${path}${setting}`, dial, value);
    return [[setting, dial.keeps?.(value) ?? value]];
  });
  return { ...standing, ...Object.fromEntries(set) };
}

function refuseUnknown(device: DeviceId, given: object): void {
  for (const [key, value] of Object.entries(given)) {
    if (value === undefined || Object.hasOwn(DEVICES[device], key) || isKeptByEngine(key)) continue;
    throw new Error(`createSimulation: ${device} has no ${key} to set`);
  }
}

/**
 * Creates a new tank: fitted out, filled from the tap and empty. Whatever lives
 * in it arrives by action. `rngSeed` opens the tank's draw stream — name one
 * and the tank runs the same life every time, organisms, ids and all; leave it
 * out and it takes a time-derived one.
 *
 * Throws on a number the tank could not survive: anything non-finite anywhere
 * in the config, a capacity that isn't positive, water no tank can hold, or a
 * device, a room or a tap set to what the acts would refuse, a setting the
 * device does not have among them.
 *
 * A device may come off another tank as it stood. What the engine kept on it
 * there stays behind: an outage ends by that tank's clock, and the debris in a
 * filter is that tank's matter.
 */
export function createSimulation(config: SimulationConfig, rngSeed?: number): SimulationState {
  refuseNonFinite(config, 'config');
  const { tankCapacity, initialTemperature = DEFAULT_TEMPERATURE, substrate, hardscape } = config;
  if (tankCapacity <= 0) {
    throw new Error(`createSimulation: tankCapacity must be positive, got ${tankCapacity}`);
  }
  refuseUntaken('initialTemperature', WATER_TEMPERATURE, initialTemperature);
  const environment = dialled({ ...ROOM, ...TAP }, DEFAULT_ENVIRONMENT, config);
  const fitted = <D extends DeviceId>(device: D, standing: Equipment[D]): Equipment[D] => {
    const given = config[device] ?? {};
    refuseUnknown(device, given);
    return dialled<DeviceSettings[D]>(DEVICES[device], standing, given, `${device}.`) as Equipment[D];
  };

  const tank: Tank = { capacity: tankCapacity, hardscapeSlots: calculateHardscapeSlots(tankCapacity) };
  const equipment: Equipment = {
    heater: fitted('heater', DEFAULT_HEATER),
    lid: fitted('lid', DEFAULT_LID),
    ato: fitted('ato', DEFAULT_ATO),
    filter: fitted('filter', DEFAULT_FILTER),
    powerhead: fitted('powerhead', DEFAULT_POWERHEAD),
    substrate: freshSubstrate(substrate?.type ?? DEFAULT_SUBSTRATE.type, tankCapacity),
    hardscape: { items: (hardscape?.items ?? DEFAULT_HARDSCAPE.items).map(({ id, type }) => createHardscapeItem(id, type)) },
    light: fitted('light', DEFAULT_LIGHT),
    co2Generator: fitted('co2Generator', DEFAULT_CO2_GENERATOR),
    airPump: fitted('airPump', DEFAULT_AIR_PUMP),
    autoDoser: fitted('autoDoser', DEFAULT_AUTO_DOSER),
    autoFeeder: fitted('autoFeeder', DEFAULT_AUTO_FEEDER),
  };
  const { roomTemperature, roomCo2, tapKh, tapGh } = environment;

  const initialLog = createLog(
    0,
    'simulation',
    'info',
    measured`Simulation created: ${liters(tankCapacity)} tank, ${celsius(roomTemperature)} room, heater ${equipment.heater.enabled ? 'enabled' : 'disabled'}`
  );

  const algae = emptyBlooms();
  return {
    tick: 0,
    tank,
    resources: {
      ...emptyOf('water'),
      water: tankCapacity,
      temperature: initialTemperature,
      // In balance with the air
      oxygen: calculateO2Saturation(initialTemperature),
      co2: calculateCo2Saturation(initialTemperature, roomCo2),
      // The tank is filled from the tap
      kh: getKhMass(tapKh, tankCapacity),
      gh: getGhMass(tapGh, tankCapacity),
    },
    lightByHour: scheduledLightHistory({ tank, equipment, algae }),
    environment,
    equipment,
    plants: [],
    fish: [],
    colonies: [],
    clutches: [],
    algae,
    rng: createRng(rngSeed),
    deaths: noDeaths(),
    logs: [initialLog],
    logLimit: DEFAULT_LOG_LIMIT,
    alertState: quietAlerts(),
    standingFaults: [],
  };
}
