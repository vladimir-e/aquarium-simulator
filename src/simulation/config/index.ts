/**
 * Centralized tunable configuration system.
 *
 * Provides type-safe defaults and metadata for all simulation constants.
 * Used by ConfigContext to provide runtime-mutable configuration.
 */

export {
  type DecompositionConfig,
  decompositionDefaults,
  decompositionConfigMeta,
  rotRateMeta,
} from './decomposition.js';
export {
  type NitrogenCycleConfig,
  nitrogenCycleDefaults,
  nitrogenCycleConfigMeta,
  nitrosomonasMeta,
  comammoxMeta,
  nobMeta,
} from './nitrogen-cycle.js';
export {
  type GasExchangeConfig,
  gasExchangeDefaults,
  gasExchangeConfigMeta,
} from './gas-exchange.js';
export {
  type TemperatureConfig,
  temperatureDefaults,
  temperatureConfigMeta,
} from './temperature.js';
export {
  type EvaporationConfig,
  evaporationDefaults,
  evaporationConfigMeta,
} from './evaporation.js';
export { type AlgaeConfig, algaeDefaults, algaeConfigMeta } from './algae.js';
export {
  type OpticsConfig,
  opticsDefaults,
  opticsConfigMeta,
  MAX_WATER_ATTENUATION_PER_CM,
  MAX_LEAF_ATTENUATION_PER_LAI,
  MAX_ALGAE_ABSORPTION,
} from './optics.js';
export {
  type WaterChemistryConfig,
  waterChemistryDefaults,
  waterChemistryConfigMeta,
} from './water-chemistry.js';
export {
  type PlantsConfig,
  plantsDefaults,
  plantsConfigMeta,
  quotaMinMeta,
  quotaMaxMeta,
} from './plants.js';
export {
  NUTRIENTS,
  type Nutrient,
  WASTE_NUTRIENTS,
  type NutrientVector,
  mapNutrients,
  ZERO_NUTRIENTS,
  NUTRIENT_FORMS,
  type NutrientForm,
  type FormVector,
  FORMS_OF,
  mapForms,
  type WasteNutrient,
  type MineralVector,
  type NutrientsConfig,
  type FertilizerFormula,
  nutrientsDefaults,
  nutrientsConfigMeta,
  fertilizerFormulaMeta,
  rootTabMeta,
  halfSaturationMeta,
  demandMeta,
  foodMineralContentMeta,
} from './nutrients.js';
export {
  type LivestockConfig,
  livestockDefaults,
  livestockConfigMeta,
  loadRateMeta,
  TOXINS,
  TOXIN_LABEL,
  type Toxin,
  type ToxinVector,
  mapToxins,
  ZERO_TOXINS,
} from './livestock.js';

import {
  type DecompositionConfig,
  decompositionDefaults,
  decompositionConfigMeta,
  rotRateMeta,
} from './decomposition.js';
import {
  type NitrogenCycleConfig,
  nitrogenCycleDefaults,
  nitrogenCycleConfigMeta,
  nitrosomonasMeta,
  comammoxMeta,
  nobMeta,
} from './nitrogen-cycle.js';
import {
  type GasExchangeConfig,
  gasExchangeDefaults,
  gasExchangeConfigMeta,
} from './gas-exchange.js';
import {
  type TemperatureConfig,
  temperatureDefaults,
  temperatureConfigMeta,
} from './temperature.js';
import {
  type EvaporationConfig,
  evaporationDefaults,
  evaporationConfigMeta,
} from './evaporation.js';
import { type AlgaeConfig, algaeDefaults, algaeConfigMeta } from './algae.js';
import { type OpticsConfig, opticsDefaults, opticsConfigMeta } from './optics.js';
import {
  type WaterChemistryConfig,
  waterChemistryDefaults,
  waterChemistryConfigMeta,
} from './water-chemistry.js';
import { type PlantsConfig, plantsDefaults, plantsConfigMeta, quotaMinMeta, quotaMaxMeta } from './plants.js';
import {
  type NutrientsConfig,
  nutrientsDefaults,
  nutrientsConfigMeta,
  fertilizerFormulaMeta,
  rootTabMeta,
  halfSaturationMeta,
  demandMeta,
  foodMineralContentMeta,
} from './nutrients.js';
import { type LivestockConfig, livestockDefaults, livestockConfigMeta, loadRateMeta } from './livestock.js';

/**
 * Complete tunable configuration for all simulation systems.
 */
export interface TunableConfig {
  decomposition: DecompositionConfig;
  nitrogenCycle: NitrogenCycleConfig;
  gasExchange: GasExchangeConfig;
  temperature: TemperatureConfig;
  evaporation: EvaporationConfig;
  algae: AlgaeConfig;
  optics: OpticsConfig;
  waterChemistry: WaterChemistryConfig;
  plants: PlantsConfig;
  nutrients: NutrientsConfig;
  livestock: LivestockConfig;
}

/**
 * Default values for all tunable configuration.
 */
export const DEFAULT_CONFIG: TunableConfig = {
  decomposition: decompositionDefaults,
  nitrogenCycle: nitrogenCycleDefaults,
  gasExchange: gasExchangeDefaults,
  temperature: temperatureDefaults,
  evaporation: evaporationDefaults,
  algae: algaeDefaults,
  optics: opticsDefaults,
  waterChemistry: waterChemistryDefaults,
  plants: plantsDefaults,
  nutrients: nutrientsDefaults,
  livestock: livestockDefaults,
};

interface RangedMeta {
  key: string;
  min?: number;
  max?: number;
}

type NestedPath =
  | 'decomposition.rate'
  | 'nitrogenCycle.nitrosomonas'
  | 'nitrogenCycle.comammox'
  | 'nitrogenCycle.nob'
  | 'plants.quotaMin'
  | 'plants.quotaMax'
  | 'nutrients.fertilizerFormula'
  | 'nutrients.rootTab'
  | 'nutrients.halfSaturation'
  | 'nutrients.foodMineralContent'
  | `nutrients.demand.${keyof NutrientsConfig['demand']}`
  | 'livestock.loadRate';

const CONFIG_META: ReadonlyMap<string, readonly RangedMeta[]> = new Map(
  Object.entries({
    decomposition: decompositionConfigMeta,
    'decomposition.rate': rotRateMeta,
    nitrogenCycle: nitrogenCycleConfigMeta,
    'nitrogenCycle.nitrosomonas': nitrosomonasMeta,
    'nitrogenCycle.comammox': comammoxMeta,
    'nitrogenCycle.nob': nobMeta,
    gasExchange: gasExchangeConfigMeta,
    temperature: temperatureConfigMeta,
    evaporation: evaporationConfigMeta,
    algae: algaeConfigMeta,
    optics: opticsConfigMeta,
    waterChemistry: waterChemistryConfigMeta,
    plants: plantsConfigMeta,
    'plants.quotaMin': quotaMinMeta,
    'plants.quotaMax': quotaMaxMeta,
    nutrients: nutrientsConfigMeta,
    'nutrients.fertilizerFormula': fertilizerFormulaMeta,
    'nutrients.rootTab': rootTabMeta,
    'nutrients.halfSaturation': halfSaturationMeta,
    'nutrients.demand.low': demandMeta,
    'nutrients.demand.medium': demandMeta,
    'nutrients.demand.high': demandMeta,
    'nutrients.foodMineralContent': foodMineralContentMeta,
    livestock: livestockConfigMeta,
    'livestock.loadRate': loadRateMeta,
  } satisfies Record<keyof TunableConfig | NestedPath, readonly RangedMeta[]>)
);

export interface ConfigRange {
  min: number;
  max: number;
}

/**
 * The range a tunable declares for itself, addressed the way `config set`
 * addresses it. Every section's meta bounds every one of its leaves except
 * the nitrogen cycle's, whose rates are derived from doubling times and were
 * never given bounds: those answer `undefined`, and a writer that asks has
 * nothing to hold them to.
 */
export function configRange(path: string): ConfigRange | undefined {
  const keys = path.split('.');
  const leaf = keys.pop();
  const meta = CONFIG_META.get(keys.join('.'))?.find((entry) => entry.key === leaf);
  if (!meta || meta.min === undefined || meta.max === undefined) return undefined;
  return { min: meta.min, max: meta.max };
}

/**
 * Deep clone a config object.
 */
export function cloneConfig(config: TunableConfig): TunableConfig {
  return JSON.parse(JSON.stringify(config));
}

function own(node: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(node, key) ? node[key] : undefined;
}

function leafOwner(
  config: TunableConfig,
  path: string
): [owner: Record<string, unknown>, leaf: string] | null {
  const keys = path.split('.');
  const leaf = keys.pop();
  if (leaf === undefined) return null;
  let node = config as unknown as Record<string, unknown>;
  for (const key of keys) {
    const nested = own(node, key);
    if (nested === null || typeof nested !== 'object') return null;
    node = nested as Record<string, unknown>;
  }
  return typeof own(node, leaf) === 'number' ? [node, leaf] : null;
}

/**
 * The number a path names, the way `config set` and the tunables drawer
 * address one, or `undefined` where the path names nothing numeric.
 */
export function tunableAt(config: TunableConfig, path: string): number | undefined {
  const found = leafOwner(config, path);
  return found === null ? undefined : (found[0][found[1]] as number);
}

/** A copy of the config with the leaf at `path` set; the path must name one. */
export function withTunable(config: TunableConfig, path: string, value: number): TunableConfig {
  const next = cloneConfig(config);
  const found = leafOwner(next, path);
  if (found === null) throw new Error(`Unknown config path "${path}".`);
  found[0][found[1]] = value;
  return next;
}

/**
 * Check if a config value differs from default.
 */
export function isModified<K extends keyof TunableConfig>(
  config: TunableConfig,
  section: K,
  key: keyof TunableConfig[K]
): boolean {
  return config[section][key] !== DEFAULT_CONFIG[section][key];
}

/**
 * Deep equality check for config values (handles nested objects).
 */
function isValueEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (typeof a === 'object' && a !== null && b !== null) {
    const aObj = a as Record<string, unknown>;
    const bObj = b as Record<string, unknown>;
    const aKeys = Object.keys(aObj);
    const bKeys = Object.keys(bObj);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every((key) => isValueEqual(aObj[key], bObj[key]));
  }
  return false;
}

/**
 * Check if any value in a section differs from default.
 */
export function isSectionModified<K extends keyof TunableConfig>(
  config: TunableConfig,
  section: K
): boolean {
  const current = config[section];
  const defaults = DEFAULT_CONFIG[section];
  for (const key of Object.keys(defaults) as (keyof TunableConfig[K])[]) {
    if (!isValueEqual(current[key], defaults[key])) {
      return true;
    }
  }
  return false;
}

function countModifiedLeaves(current: unknown, defaults: unknown): number {
  if (typeof defaults !== 'object' || defaults === null) return current === defaults ? 0 : 1;
  const values = current as Record<string, unknown>;
  return Object.entries(defaults as Record<string, unknown>).reduce(
    (count, [key, value]) => count + countModifiedLeaves(values?.[key], value),
    0
  );
}

/**
 * How many values differ from default, nested formulae counted leaf by leaf —
 * the figure the tunables badge carries.
 */
export function countModified(config: TunableConfig): number {
  return countModifiedLeaves(config, DEFAULT_CONFIG);
}

/**
 * Check if any value in the config differs from default.
 */
export function isConfigModified(config: TunableConfig): boolean {
  for (const section of Object.keys(DEFAULT_CONFIG) as (keyof TunableConfig)[]) {
    if (isSectionModified(config, section)) {
      return true;
    }
  }
  return false;
}
