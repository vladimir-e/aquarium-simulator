import { FISH_SPECIES_DATA, type FishSpecies } from '../../simulation/livestock/species.js';
import { COLONY_SPECIES_DATA } from '../../simulation/livestock/colonies/species.js';
import { isStockableSize, unstockableSizeMessage } from '../../simulation/livestock/create-fish.js';
import { PLANT_SPECIES_DATA } from '../../simulation/plants/species.js';
import { HARDSCAPE_SURFACE } from '../../simulation/equipment/hardscape.js';
import type { TunableConfig } from '../../simulation/config/index.js';
import { applyConfigSet } from '../config-set.js';
import { parseScheduleFlag, SCHEDULE_FLAG_NAMES, withOverride } from './schedule-flags.js';
import { PLANTING_SIZE, type Setup } from './setups.js';

export interface Tank {
  setup: Setup;
  config: TunableConfig;
}

export interface Tweak {
  text: string;
  apply: (tank: Tank) => Tank;
}

export const TWEAK_FLAGS = [
  'plant',
  'fish',
  'colony',
  'rock',
  'tap-kh',
  'tap-gh',
  'light',
  'co2',
  'air-pump',
  'gal',
  'room',
  'room-co2',
  'room-humidity',
  'heater',
  'set',
  'uncycled',
  'rescape',
  'heater-off',
  'filter-off',
  'blackout',
  'rescue',
  'vac',
  ...SCHEDULE_FLAG_NAMES,
];

function positive(raw: string | undefined, what: string): number {
  const value = Number(raw);
  if (raw === undefined || raw.trim() === '' || !Number.isFinite(value) || value <= 0) {
    throw new Error(`${what} must be a positive number, got "${raw ?? ''}".`);
  }
  return value;
}

function stockable(species: FishSpecies, raw: string): number {
  const size = Number(raw);
  if (!isStockableSize(species, size)) {
    throw new Error(`${unstockableSizeMessage(species)}, got "${raw}".`);
  }
  return size;
}

function count(raw: string | undefined, what: string): number {
  const value = positive(raw ?? '1', what);
  if (!Number.isInteger(value)) throw new Error(`${what} must be a whole number, got "${raw}".`);
  return value;
}

function share(raw: string | undefined, what: string): number {
  const match = /^(\d+(?:\.\d+)?)%$/.exec(raw ?? '');
  const percent = Number(match?.[1]);
  if (match === null || percent > 100) throw new Error(`${what} takes a share from 0% to 100% or off, got "${raw ?? ''}".`);
  return percent / 100;
}

function hardness(raw: string | undefined, what: string, unit: string): number {
  const value = Number(raw);
  if (raw === undefined || raw.trim() === '' || !Number.isFinite(value) || value < 0) {
    throw new Error(`${what} must be a ${unit} of 0 or more, got "${raw ?? ''}".`);
  }
  return value;
}

function oneOf<T extends string>(raw: string, known: Record<T, unknown>, what: string): T {
  if (!Object.hasOwn(known, raw)) {
    throw new Error(`Unknown ${what} "${raw}". Known: ${Object.keys(known).join(', ')}`);
  }
  return raw as T;
}

export const warn = (text: string): void => {
  process.stderr.write(`warning: ${text}\n`);
};

const onSetup =
  (change: (setup: Setup) => Setup) =>
  ({ setup, config }: Tank): Tank => ({ setup: change(setup), config });

function tweakApply(flag: string, value: string | undefined): Tweak['apply'] {
  switch (flag) {
    case 'plant': {
      const [name = '', n, size] = (value ?? '').split(':');
      const group = {
        species: oneOf(name, PLANT_SPECIES_DATA, 'plant species'),
        count: count(n, 'plant count'),
        size: size === undefined ? PLANTING_SIZE : positive(size, 'plant size'),
      };
      return onSetup((setup) => ({ ...setup, plants: [...setup.plants, group] }));
    }
    case 'fish': {
      if (value === 'off') return onSetup((setup) => ({ ...setup, fish: [] }));
      const [name = '', n, size] = (value ?? '').split(':');
      const species = oneOf(name, FISH_SPECIES_DATA, 'fish species');
      const group = {
        species,
        count: count(n, 'fish count'),
        sex: 'female' as const,
        ...(size === undefined ? {} : { size: stockable(species, size) }),
      };
      return onSetup((setup) => ({ ...setup, fish: [...setup.fish, group] }));
    }
    case 'colony': {
      if (value === 'off') return onSetup((setup) => ({ ...setup, colonies: [] }));
      const [name = '', n, ...extra] = (value ?? '').split(':');
      if (extra.length > 0) throw new Error(`--colony takes <species>:<count>, got "${value}".`);
      const species = oneOf(name, COLONY_SPECIES_DATA, 'colony species');
      const group = { species, count: count(n, 'colony count') };
      return onSetup((setup) => ({
        ...setup,
        colonies: [...(setup.colonies ?? []).filter((held) => held.species !== species), group],
      }));
    }
    case 'rock': {
      const [name = '', n] = (value ?? '').split(':');
      const type = oneOf(name, HARDSCAPE_SURFACE, 'hardscape type');
      const pieces = Array.from({ length: count(n, 'rock count') }, () => type);
      return onSetup((setup) => ({ ...setup, hardscape: [...setup.hardscape, ...pieces] }));
    }
    case 'tap-kh': {
      const tapKh = hardness(value, 'tap-kh', 'dKH');
      return onSetup((setup) => ({ ...setup, tapKh }));
    }
    case 'tap-gh': {
      const tapGh = hardness(value, 'tap-gh', 'dGH');
      return onSetup((setup) => ({ ...setup, tapGh }));
    }
    case 'light': {
      const [scale, photoperiod, ...extra] = (value ?? '').split(':');
      const factor = positive(scale, 'light factor');
      const hours = photoperiod === undefined ? undefined : positive(photoperiod, 'light hours');
      if (extra.length > 0 || (hours ?? 0) > 24) throw new Error(`--light takes <factor>[:<hours>], up to 24, got "${value}".`);
      return onSetup((setup) => {
        if (setup.light === null) {
          warn(`--light has no light to scale on ${setup.name}.`);
          return setup;
        }
        return { ...setup, light: { par: setup.light.par * factor, hours: hours ?? setup.light.hours } };
      });
    }
    case 'co2': {
      const co2 = value === 'off' ? null : positive(value, 'co2 bubbles a second');
      return onSetup((setup) => {
        if (co2 !== null && setup.light === null) warn(`--co2 runs on the light's hours, and ${setup.name} has no light.`);
        return { ...setup, co2 };
      });
    }
    case 'air-pump': {
      if (value !== undefined) throw new Error(`--air-pump takes no value, got "${value}".`);
      return onSetup((setup) => ({ ...setup, airPump: true }));
    }
    case 'gal': {
      const gallons = positive(value, 'gal');
      return onSetup((setup) => ({ ...setup, gallons }));
    }
    case 'room': {
      const roomF = positive(value, 'room °F');
      return onSetup((setup) => ({ ...setup, roomF }));
    }
    case 'room-co2': {
      const roomCo2 = positive(value, 'room CO₂ ppm');
      return onSetup((setup) => ({ ...setup, roomCo2 }));
    }
    case 'room-humidity': {
      const roomHumidity = positive(value, 'room humidity %');
      if (roomHumidity > 100) throw new Error(`room humidity is a percentage, got "${value}".`);
      return onSetup((setup) => ({ ...setup, roomHumidity }));
    }
    case 'heater': {
      const heaterF = value === 'off' ? null : positive(value, 'heater °F');
      return onSetup((setup) => ({ ...setup, heaterF }));
    }
    case 'set': {
      const eq = (value ?? '').indexOf('=');
      if (eq <= 0) throw new Error(`set takes <dotted.path>=<value>, got "${value ?? ''}".`);
      const path = value!.slice(0, eq);
      const raw = value!.slice(eq + 1);
      return ({ setup, config }) => ({ setup, config: applyConfigSet(config, path, raw) });
    }
    case 'uncycled':
      return onSetup((setup) => ({ ...setup, cycled: false }));
    case 'rescape': {
      if (value === undefined) throw new Error('--rescape takes the day to rescape on, e.g. --rescape=30.');
      const rescapeOn = count(value, 'rescape day');
      return onSetup((setup) => ({ ...setup, rescapeOn }));
    }
    case 'heater-off': {
      if (value === undefined) throw new Error('--heater-off takes the day the heater fails, e.g. --heater-off=30.');
      const heaterFailsOn = count(value, 'heater-off day');
      return onSetup((setup) => ({ ...setup, heaterFailsOn }));
    }
    case 'filter-off': {
      const [day, hours, ...extra] = (value ?? '').split(':');
      if (hours === undefined || extra.length > 0) throw new Error('--filter-off takes <day>:<hours>, e.g. --filter-off=30:12.');
      const filterOff = { day: count(day, 'filter-off day'), hours: count(hours, 'filter-off hours') };
      return onSetup((setup) => ({ ...setup, filterOff }));
    }
    case 'blackout': {
      const [day, days, ...extra] = (value ?? '').split(':');
      if (days === undefined || extra.length > 0) throw new Error('--blackout takes <day>:<days>, e.g. --blackout=30:5.');
      const blackout = { day: count(day, 'blackout day'), days: count(days, 'blackout days') };
      return onSetup((setup) => ({ ...setup, blackout }));
    }
    case 'rescue': {
      const [day, amount, tapKh, ...extra] = (value ?? '').split(':');
      const changed = share(amount, 'rescue');
      if (tapKh === undefined || changed <= 0 || extra.length > 0) throw new Error('--rescue takes <day>:<share>:<dKH>, e.g. --rescue=300:50%:5.');
      const rescue = {
        day: count(day, 'rescue day'),
        share: changed,
        tapKh: hardness(tapKh, 'rescue water', 'dKH'),
      };
      return onSetup((setup) => ({ ...setup, rescue }));
    }
    case 'vac': {
      const vacuum = value === 'off' ? 0 : share(value, 'vac');
      return onSetup((setup) => ({ ...setup, vacuum }));
    }
    default: {
      const override = parseScheduleFlag(flag, value);
      if (override === null) {
        throw new Error(`Unknown tweak --${flag}. Tweaks: ${TWEAK_FLAGS.map((f) => `--${f}`).join(', ')}`);
      }
      return onSetup((setup) => {
        const schedule = withOverride(setup.schedule, override);
        if (override.entry === null && schedule.length === setup.schedule.length) {
          warn(`--${flag}=off: ${setup.name} has no ${override.type} to drop.`);
        }
        return { ...setup, schedule };
      });
    }
  }
}

export function parseTweak(flag: string, value: string | undefined): Tweak {
  return { text: value === undefined ? `--${flag}` : `--${flag}=${value}`, apply: tweakApply(flag, value) };
}

/** The tank every tweak leaves, warned about once they have all landed, whatever order they came in. */
export function applyTweaks(tank: Tank, tweaks: readonly Tweak[]): Tank {
  const tweaked = tweaks.reduce((t, tweak) => tweak.apply(t), tank);
  const { name, hardscape, plants, rescapeOn, heaterF, heaterFailsOn, filter, filterOff, light, blackout, schedule } = tweaked.setup;
  if (rescapeOn !== undefined && hardscape.length === 0 && plants.length === 0) {
    warn(`--rescape: ${name} has no hardscape or plants to rescape.`);
  }
  if (heaterFailsOn !== undefined && heaterF === null) warn(`--heater-off: ${name} has no heater to fail.`);
  if (filterOff !== undefined && filter === null) warn(`--filter-off: ${name} has no filter to stop.`);
  if (blackout !== undefined && light === null) warn(`--blackout: ${name} has no light to leave off.`);
  if (filter === null && schedule.some(({ action }) => action.type === 'filterClean' || action.type === 'mediaSwap')) {
    warn(`--filter-clean, --media-swap: ${name} has no filter media.`);
  }
  return tweaked;
}
