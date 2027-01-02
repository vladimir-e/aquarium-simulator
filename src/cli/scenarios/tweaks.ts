import {
  COLONY_SPECIES_DATA,
  DEVICES,
  FISH_SPECIES_DATA,
  HARDSCAPE_SURFACE,
  HOURS_PER_DAY,
  isPlantableSize,
  isStockableSize,
  LITERS_PER_GALLON,
  MIN_PLANTABLE_SIZE,
  PLANT_SPECIES_DATA,
  ROOM,
  TAP,
  toCelsius,
  toFahrenheit,
  unstockableSizeMessage,
  type Dial,
  type FishSpecies,
} from '../../simulation/index.js';
import type { Chore, Schedule } from '../../keeper/index.js';
import { PLANTING_SIZE, emptyTank, injected, lit, colony, fish, plant, type Recipe } from '../../presets/authoring.js';
import { parseScheduleFlag, SCHEDULE_FLAG_NAMES, withEvent, withOverride, withVacuum } from './schedule-flags.js';
import { stockingOf, type Setup } from './setups.js';

export interface Tweak {
  text: string;
  apply: (setup: Setup) => Setup;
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

function plantable(raw: string): number {
  const size = Number(raw);
  if (!isPlantableSize(size)) throw new Error(`--plant size must be ${MIN_PLANTABLE_SIZE} to 100 %, got "${raw}".`);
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

function dialled(raw: string | undefined, what: string, { takes, needs }: Pick<Dial<number>, 'takes' | 'needs'>): number {
  const value = raw === undefined || raw.trim() === '' ? NaN : Number(raw);
  if (!takes(value)) throw new Error(`${what} must be ${needs}, got "${raw ?? ''}".`);
  return value;
}

/** A temperature given in °F for a dial of °C. */
function degrees(raw: string | undefined, what: string, { takes, needs, ends }: Dial<number>): number {
  const range = ends?.map((end) => Number(toFahrenheit(end).toFixed(2))).join(' to ');
  return toCelsius(dialled(raw, what, { takes: (value) => takes(toCelsius(value)), needs: range ? `${range} °F` : needs }));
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

/** A tweak to how the tank came to be: it is grown again, under the change. */
const onRecipe = (change: (recipe: Recipe, name: string) => Recipe): Tweak['apply'] =>
  (setup) => ({ ...setup, recipe: change(setup.recipe, setup.name) });

const onKit = (kit: (tank: Recipe['tank'], name: string) => Partial<Recipe['tank']>): Tweak['apply'] =>
  onRecipe((recipe, name) => ({ ...recipe, tank: { ...recipe.tank, ...kit(recipe.tank, name) } }));

/** A tweak to who looks after it: the tank opened is the same one. */
const onSchedule = (change: (schedule: Schedule, name: string) => Schedule): Tweak['apply'] =>
  (setup) => ({ ...setup, keeper: { ...setup.keeper, schedule: change(setup.keeper.schedule, setup.name) } });

const onDay = (on: number, action: Chore): Tweak['apply'] => onSchedule((schedule) => withEvent(schedule, { on, action }));

/** The day the last of a tank's animals went in, or the day it is opened where it has none. */
function lastStocked(recipe: Recipe): number {
  const days = stockingOf(recipe).flatMap((entry) => ('on' in entry && entry.action.type !== 'addPlant' ? [entry.on] : []));
  return days.length === 0 ? Math.max(1, recipe.age) : Math.max(...days);
}

const without = ({ life }: Recipe, type: Chore['type'], species?: string): Schedule =>
  life.filter(({ action }) => action.type !== type || (species !== undefined && 'species' in action && action.species !== species));

const HEATER_WATTS_PER_LITER = 1.3;

function tweakApply(flag: string, value: string | undefined): Tweak['apply'] {
  switch (flag) {
    case 'plant': {
      const [name = '', n, size] = (value ?? '').split(':');
      const species = oneOf(name, PLANT_SPECIES_DATA, 'plant species');
      const planted = plant(1, species, count(n, '--plant count'), size === undefined ? PLANTING_SIZE : plantable(size));
      return onRecipe((recipe) => ({ ...recipe, life: [...planted, ...recipe.life] }));
    }
    case 'fish': {
      if (value === 'off') return onRecipe((recipe) => ({ ...recipe, life: without(recipe, 'addFish') }));
      const [name = '', n, size] = (value ?? '').split(':');
      const species = oneOf(name, FISH_SPECIES_DATA, 'fish species');
      const heads = count(n, '--fish count');
      const bought = { sex: 'female' as const, ...(size === undefined ? {} : { size: stockable(species, size) }) };
      return onRecipe((recipe) => ({ ...recipe, life: [...recipe.life, ...fish(lastStocked(recipe), species, heads, bought)] }));
    }
    case 'colony': {
      if (value === 'off') return onRecipe((recipe) => ({ ...recipe, life: without(recipe, 'addColony') }));
      const [name = '', n, ...extra] = (value ?? '').split(':');
      if (extra.length > 0) throw new Error(`--colony takes <species>:<count>, got "${value}".`);
      const species = oneOf(name, COLONY_SPECIES_DATA, 'colony species');
      const heads = count(n, '--colony count');
      return onRecipe((recipe) => ({
        ...recipe,
        life: [...without(recipe, 'addColony', species), colony(lastStocked(recipe), species, heads)],
      }));
    }
    case 'rock': {
      const [name = '', n] = (value ?? '').split(':');
      const type = oneOf(name, HARDSCAPE_SURFACE, 'hardscape type');
      const pieces = count(n, '--rock count');
      return onKit(({ hardscape }) => {
        const items = hardscape?.items ?? [];
        const added = Array.from({ length: pieces }, (_, i) => ({ id: `${type}-${items.length + i}`, type }));
        return { hardscape: { items: [...items, ...added] } };
      });
    }
    case 'tap-kh': {
      const tapKh = dialled(value, '--tap-kh', TAP.tapKh);
      return onKit(() => ({ tapKh }));
    }
    case 'tap-gh': {
      const tapGh = dialled(value, '--tap-gh', TAP.tapGh);
      return onKit(() => ({ tapGh }));
    }
    case 'light': {
      const [scale, photoperiod, ...extra] = (value ?? '').split(':');
      const factor = positive(scale, '--light factor');
      const hours = photoperiod === undefined ? undefined : positive(photoperiod, '--light hours');
      if (extra.length > 0 || (hours ?? 0) > 24) throw new Error(`--light takes <factor>[:<hours>], up to 24, got "${value}".`);
      return onRecipe((recipe, name) => {
        const { light, co2Generator } = emptyTank(recipe).equipment;
        if (!light.enabled) {
          warn(`--light has no light to scale on ${name}.`);
          return recipe;
        }
        const par = light.par * factor;
        const { takes, needs } = DEVICES.light.par;
        if (!takes(par)) throw new Error(`--light must leave ${name} at ${needs}, got ${par} of "${value}".`);
        const burns = hours ?? light.schedule.duration;
        return {
          ...recipe,
          tank: {
            ...recipe.tank,
            light: lit(par, burns),
            ...(co2Generator.enabled && { co2Generator: injected(co2Generator.bubbleRate, burns) }),
          },
        };
      });
    }
    case 'co2': {
      const rate = value === 'off' ? null : dialled(value, '--co2', DEVICES.co2Generator.bubbleRate);
      return onRecipe((recipe, name) => {
        const { light } = emptyTank(recipe).equipment;
        if (rate !== null && !light.enabled) warn(`--co2 runs on the light's hours, and ${name} has no light.`);
        const co2Generator = rate === null || !light.enabled ? { enabled: false } : injected(rate, light.schedule.duration);
        return { ...recipe, tank: { ...recipe.tank, co2Generator } };
      });
    }
    case 'air-pump': {
      if (value !== undefined) throw new Error(`--air-pump takes no value, got "${value}".`);
      return onKit(() => ({ airPump: { enabled: true } }));
    }
    case 'gal': {
      const tankCapacity = positive(value, '--gal') * LITERS_PER_GALLON;
      return onKit(({ tankCapacity: before, heater }) => ({
        tankCapacity,
        ...(heater?.wattage !== undefined && { heater: { ...heater, wattage: (heater.wattage * tankCapacity) / before } }),
      }));
    }
    case 'room': {
      const roomTemperature = degrees(value, '--room', ROOM.roomTemperature);
      return onKit(() => ({ roomTemperature }));
    }
    case 'room-co2': {
      const roomCo2 = dialled(value, '--room-co2', ROOM.roomCo2);
      return onKit(() => ({ roomCo2 }));
    }
    case 'room-humidity': {
      const roomHumidity = dialled(value, '--room-humidity', ROOM.roomHumidity);
      return onKit(() => ({ roomHumidity }));
    }
    case 'heater': {
      if (value === 'off') return onKit(() => ({ heater: { enabled: false } }));
      const targetTemperature = degrees(value, '--heater', DEVICES.heater.targetTemperature);
      return onKit(({ heater, tankCapacity }) => ({
        heater: { enabled: true, targetTemperature, wattage: heater?.wattage ?? tankCapacity * HEATER_WATTS_PER_LITER },
      }));
    }
    case 'uncycled':
      return (setup) => ({ ...setup, uncycled: true });
    case 'rescape': {
      if (value === undefined) throw new Error('--rescape takes the day to rescape on, e.g. --rescape=30.');
      return onDay(count(value, '--rescape day'), { type: 'rescape' });
    }
    case 'heater-off': {
      if (value === undefined) throw new Error('--heater-off takes the day the heater fails, e.g. --heater-off=30.');
      return onDay(count(value, '--heater-off day'), { type: 'setDevice', device: 'heater', settings: { enabled: false } });
    }
    case 'filter-off': {
      const [day, hours, ...extra] = (value ?? '').split(':');
      if (hours === undefined || extra.length > 0) throw new Error('--filter-off takes <day>:<hours>, e.g. --filter-off=30:12.');
      return onDay(count(day, '--filter-off day'), {
        type: 'cutPower',
        device: 'filter',
        hours: count(hours, '--filter-off hours'),
      });
    }
    case 'blackout': {
      const [day, days, ...extra] = (value ?? '').split(':');
      if (days === undefined || extra.length > 0) throw new Error('--blackout takes <day>:<days>, e.g. --blackout=30:5.');
      return onDay(count(day, '--blackout day'), {
        type: 'cutPower',
        device: 'light',
        hours: count(days, '--blackout days') * HOURS_PER_DAY,
      });
    }
    case 'rescue': {
      const [day, amount, tapKh, ...extra] = (value ?? '').split(':');
      const changed = share(amount, '--rescue');
      if (tapKh === undefined || changed <= 0 || extra.length > 0) throw new Error('--rescue takes <day>:<share>:<dKH>, e.g. --rescue=300:50%:5.');
      return onDay(count(day, '--rescue day'), {
        type: 'waterChange',
        amount: changed,
        tapKh: dialled(tapKh, '--rescue water', TAP.tapKh),
      });
    }
    case 'vac': {
      const vacuum = value === 'off' ? 0 : share(value, '--vac');
      return onSchedule((schedule) => withVacuum(schedule, vacuum));
    }
    default: {
      const override = parseScheduleFlag(flag, value);
      if (override === null) {
        throw new Error(`Unknown tweak --${flag}. Tweaks: ${TWEAK_FLAGS.map((f) => `--${f}`).join(', ')}`);
      }
      return onSchedule((schedule, name) => {
        const overridden = withOverride(schedule, override);
        if (override.entry === null && overridden.length === schedule.length) {
          warn(`--${flag}=off: ${name} has no ${override.type} to drop.`);
        }
        return overridden;
      });
    }
  }
}

export function parseTweak(flag: string, value: string | undefined): Tweak {
  return { text: value === undefined ? `--${flag}` : `--${flag}=${value}`, apply: tweakApply(flag, value) };
}

/** The setup every tweak leaves, warned about once they have all landed, whatever order they came in. */
export function applyTweaks(setup: Setup, tweaks: readonly Tweak[]): Setup {
  const tweaked = tweaks.reduce((s, tweak) => tweak.apply(s), setup);
  const { name, recipe, keeper } = tweaked;
  const does = (...types: Chore['type'][]): boolean => keeper.schedule.some(({ action }) => types.includes(action.type));
  const { hardscape, filter } = emptyTank(recipe).equipment;
  const planted = recipe.life.some(({ action }) => action.type === 'addPlant');
  if (does('rescape') && hardscape.items.length === 0 && !planted) {
    warn(`--rescape: ${name} has no hardscape or plants to rescape.`);
  }
  if (does('filterClean', 'mediaSwap') && !filter.enabled) warn(`--filter-clean, --media-swap: ${name} has no filter media.`);
  return tweaked;
}
