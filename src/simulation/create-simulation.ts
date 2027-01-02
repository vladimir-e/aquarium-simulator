/** The builder of a new tank: fitted out, filled from the tap and empty. */

import { celsius, createLog, liters, measured } from './core/logging.js';
import { DEFAULT_LOG_LIMIT } from './core/tank-log.js';
import { createRng } from './core/rng.js';
import { noDeaths } from './core/deaths.js';
import { calculateCo2Saturation, calculateO2Saturation } from './core/gases.js';
import { POWERED_DEVICES } from './equipment/power.js';
import { DEFAULT_FILTER, type Filter } from './equipment/filter.js';
import { DEFAULT_POWERHEAD, type Powerhead } from './equipment/powerhead.js';
import { DEFAULT_SUBSTRATE, freshSubstrate, type Substrate } from './equipment/substrate.js';
import { calculateHardscapeSlots, createHardscapeItem, DEFAULT_HARDSCAPE, type Hardscape, type HardscapeItemSpec } from './equipment/hardscape.js';
import { HEATER_TARGETS } from './equipment/heater.js';
import { DEFAULT_LIGHT, MAX_LIGHT_PAR, type Light } from './equipment/light.js';
import { DEFAULT_AIR_PUMP, type AirPump } from './equipment/air-pump.js';
import { DEFAULT_AUTO_DOSER, type AutoDoser } from './equipment/auto-doser.js';
import { DEFAULT_AUTO_FEEDER, type AutoFeeder } from './equipment/auto-feeder.js';
import { scheduledLightHistory } from './conditions.js';
import { ROOM_DAILY_SWING } from './systems/temperature-drift.js';
import { emptyBlooms, mapKinds } from './algae/blooms.js';
import { emptyOf, getGhMass, getKhMass, STOCKS } from './resources/index.js';
import type { AlertState, AutoTopOff, Co2Generator, Environment, Equipment, Heater, Lid, SimulationState, Tank } from './state.js';

const { min: COLDEST, max: HOTTEST } = STOCKS.temperature.bounds;

/** What a room and a tap can be: no warmer and no colder than water can be held at, a room at any hour of its day. */
export const ENVIRONMENT_BOUNDS: Record<keyof Environment, readonly [min: number, max: number]> = {
  roomTemperature: [COLDEST + ROOM_DAILY_SWING, HOTTEST - ROOM_DAILY_SWING],
  roomCo2: [0, 1e6],
  roomHumidity: [0, 100],
  tapWaterTemperature: [COLDEST, HOTTEST],
  tapKh: [0, Infinity],
  tapGh: [0, Infinity],
};

export interface SimulationConfig {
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
  /** Initial heater configuration */
  heater?: Partial<Heater>;
  /** Initial lid configuration */
  lid?: Partial<Lid>;
  /** Initial ATO configuration */
  ato?: Partial<AutoTopOff>;
  /** Initial filter configuration */
  filter?: Partial<Pick<Filter, 'enabled' | 'type'>>;
  /** Initial powerhead configuration */
  powerhead?: Partial<Powerhead>;
  /** Initial substrate configuration */
  substrate?: Pick<Substrate, 'type'>;
  /** Initial hardscape — each piece goes in fresh */
  hardscape?: { items: HardscapeItemSpec[] };
  /** Initial light configuration */
  light?: Partial<Light>;
  /** Initial CO2 generator configuration */
  co2Generator?: Partial<Co2Generator>;
  /** Initial air pump configuration */
  airPump?: Partial<AirPump>;
  /** Initial auto doser configuration */
  autoDoser?: Partial<AutoDoser>;
  /** Initial auto feeder configuration */
  autoFeeder?: Partial<AutoFeeder>;
}

const DEFAULT_TEMPERATURE = 25;
const DEFAULT_ROOM_TEMPERATURE = 22;
/** Twice the outdoor air's: people breathing with the windows shut. */
const DEFAULT_ROOM_CO2 = 800;
const DEFAULT_ROOM_HUMIDITY = 50;
const DEFAULT_TAP_WATER_TEMPERATURE = 20;
const DEFAULT_TAP_KH = 4;
const DEFAULT_TAP_GH = 6;

export const DEFAULT_HEATER: Heater = {
  enabled: true,
  isOn: false,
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
  isOn: false,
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

function refuseOutside(path: string, value: number | undefined, [min, max]: readonly [number, number]): void {
  if (value !== undefined && (value < min || value > max)) throw new Error(`createSimulation: ${path} must be within ${min}–${max}, got ${value}`);
}

/**
 * Creates a new tank: fitted out, filled from the tap and empty. Whatever lives
 * in it arrives by action. `rngSeed` opens the tank's draw stream — name one
 * and the tank runs the same life every time, organisms, ids and all; leave it
 * out and it takes a time-derived one.
 *
 * Throws on a number the tank could not survive: anything non-finite anywhere
 * in the config, a capacity that isn't positive, a fixture rated past
 * {@link MAX_LIGHT_PAR}, water no tank can hold or a heater set to it, or a room or a tap outside
 * {@link ENVIRONMENT_BOUNDS}.
 */
export function createSimulation(config: SimulationConfig, rngSeed?: number): SimulationState {
  refuseNonFinite(config, 'config');
  if (config.tankCapacity <= 0) {
    throw new Error(`createSimulation: tankCapacity must be positive, got ${config.tankCapacity}`);
  }
  refuseOutside('light.par', config.light?.par, [0, MAX_LIGHT_PAR]);
  refuseOutside('heater.targetTemperature', config.heater?.targetTemperature, HEATER_TARGETS);
  refuseOutside('initialTemperature', config.initialTemperature, [COLDEST, HOTTEST]);
  for (const setting of Object.keys(ENVIRONMENT_BOUNDS) as (keyof Environment)[]) refuseOutside(setting, config[setting], ENVIRONMENT_BOUNDS[setting]);

  const {
    tankCapacity,
    initialTemperature: startingTemperature = DEFAULT_TEMPERATURE,
    roomTemperature,
    roomCo2 = DEFAULT_ROOM_CO2,
    roomHumidity = DEFAULT_ROOM_HUMIDITY,
    tapWaterTemperature,
    tapKh,
    tapGh,
    heater,
    lid,
    ato,
    filter,
    powerhead,
    substrate,
    hardscape,
    light,
    co2Generator,
    airPump,
    autoDoser,
    autoFeeder,
  } = config;

  const heaterConfig: Heater = {
    ...DEFAULT_HEATER,
    ...heater,
  };

  const lidConfig: Lid = {
    ...DEFAULT_LID,
    ...lid,
  };

  const atoConfig: AutoTopOff = {
    ...DEFAULT_ATO,
    ...ato,
  };

  const filterConfig: Filter = {
    ...DEFAULT_FILTER,
    ...filter,
  };

  const powerheadConfig: Powerhead = {
    ...DEFAULT_POWERHEAD,
    ...powerhead,
  };

  const substrateConfig = freshSubstrate(substrate?.type ?? DEFAULT_SUBSTRATE.type, tankCapacity);

  const hardscapeConfig: Hardscape = {
    items: (hardscape?.items ?? DEFAULT_HARDSCAPE.items).map((item) =>
      createHardscapeItem(item.id, item.type)
    ),
  };

  const lightConfig: Light = {
    ...DEFAULT_LIGHT,
    ...light,
    schedule: {
      ...DEFAULT_LIGHT.schedule,
      ...light?.schedule,
    },
  };

  const co2GeneratorConfig: Co2Generator = {
    ...DEFAULT_CO2_GENERATOR,
    ...co2Generator,
    schedule: {
      ...DEFAULT_CO2_GENERATOR.schedule,
      ...co2Generator?.schedule,
    },
  };

  const airPumpConfig: AirPump = {
    ...DEFAULT_AIR_PUMP,
    ...airPump,
  };

  const autoDoserConfig: AutoDoser = { ...DEFAULT_AUTO_DOSER, ...autoDoser };

  const autoFeederConfig: AutoFeeder = { ...DEFAULT_AUTO_FEEDER, ...autoFeeder };

  const effectiveRoomTemp = roomTemperature ?? DEFAULT_ROOM_TEMPERATURE;
  const effectiveTapWaterTemp = tapWaterTemperature ?? DEFAULT_TAP_WATER_TEMPERATURE;
  const effectiveTapKh = tapKh ?? DEFAULT_TAP_KH;
  const effectiveTapGh = tapGh ?? DEFAULT_TAP_GH;
  const heaterStatus = heaterConfig.enabled ? 'enabled' : 'disabled';

  const initialLog = createLog(
    0,
    'simulation',
    'info',
    measured`Simulation created: ${liters(tankCapacity)} tank, ${celsius(effectiveRoomTemp)} room, heater ${heaterStatus}`
  );

  const tank: Tank = { capacity: tankCapacity, hardscapeSlots: calculateHardscapeSlots(tankCapacity) };
  const equipment: Equipment = {
    heater: heaterConfig,
    lid: lidConfig,
    ato: atoConfig,
    filter: filterConfig,
    powerhead: powerheadConfig,
    substrate: substrateConfig,
    hardscape: hardscapeConfig,
    light: lightConfig,
    co2Generator: co2GeneratorConfig,
    airPump: airPumpConfig,
    autoDoser: autoDoserConfig,
    autoFeeder: autoFeederConfig,
  };
  // An outage is timed by the clock of the tank it befell, and this one's starts anew.
  for (const device of POWERED_DEVICES) delete equipment[device].outUntil;

  const algae = emptyBlooms();
  return {
    tick: 0,
    tank,
    resources: {
      ...emptyOf('water'),
      water: tankCapacity,
      temperature: startingTemperature,
      // In balance with the air
      oxygen: calculateO2Saturation(startingTemperature),
      co2: calculateCo2Saturation(startingTemperature, roomCo2),
      // The tank is filled from the tap
      kh: getKhMass(effectiveTapKh, tankCapacity),
      gh: getGhMass(effectiveTapGh, tankCapacity),
    },
    lightByHour: scheduledLightHistory({ tank, equipment, algae }),
    environment: {
      roomTemperature: effectiveRoomTemp,
      roomCo2,
      roomHumidity,
      tapWaterTemperature: effectiveTapWaterTemp,
      tapKh: effectiveTapKh,
      tapGh: effectiveTapGh,
    },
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
  };
}
