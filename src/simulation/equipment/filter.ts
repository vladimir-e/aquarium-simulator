/**
 * Filter equipment for biological filtration, water flow and the debris the
 * media strain out of it.
 *
 * Flow rates scale with tank size to achieve target turnover rates.
 * Each filter type has a maximum tank capacity it can realistically handle.
 */

import { NO_ORGANICS, scaleOrganics, type Organics } from '../core/organics.js';
import { isPowered, type Powered } from './power.js';

export type FilterType = 'sponge' | 'hob' | 'canister' | 'sump';

export interface Filter extends Powered {
  /** Filter type determines flow and surface area */
  type: FilterType;
  /** What the media have trapped, rotting where it sits */
  debris: Organics;
  /** What has rotted airless in there and no flow has carried out yet: all its carbon owes its oxygen */
  septic: Organics;
}

export const DEFAULT_FILTER: Filter = {
  enabled: true,
  type: 'sponge',
  debris: NO_ORGANICS,
  septic: NO_ORGANICS,
};

/** Filter types in the order a picker offers them, smallest first. */
export const FILTER_TYPES: readonly FilterType[] = ['sponge', 'hob', 'canister', 'sump'];

/** Filter bacteria surface area by type (cm²) */
export const FILTER_SURFACE: Record<FilterType, number> = {
  sponge: 8000,
  hob: 15000,
  canister: 25000,
  sump: 40000,
};

/**
 * Filter specifications for flow rate scaling.
 * - targetTurnover: desired tank turnovers per hour
 * - maxCapacityLiters: largest tank the class is sold for
 * - maxFlowLph: the class's own flow ceiling
 *
 * The two limits are independent numbers and do not reconcile. At
 * `targetTurnover`, `maxFlowLph` runs out at 75 L for a sponge, 208.33 L for a
 * HOB and 562.5 L for a canister — the last of these short of the 568 L the
 * class is rated to, so a canister on the tank it is sold for is already
 * delivering under its own target turnover.
 */
export interface FilterSpec {
  targetTurnover: number;
  maxCapacityLiters: number;
  maxFlowLph: number;
}

export const FILTER_SPECS: Record<FilterType, FilterSpec> = {
  sponge: {
    targetTurnover: 4,
    maxCapacityLiters: 75, // ~20 gallons
    maxFlowLph: 300,
  },
  hob: {
    targetTurnover: 6,
    maxCapacityLiters: 208, // ~55 gallons
    maxFlowLph: 1250,
  },
  canister: {
    targetTurnover: 8,
    maxCapacityLiters: 568, // ~150 gallons
    maxFlowLph: 4500,
  },
  sump: {
    targetTurnover: 10,
    maxCapacityLiters: Infinity, // no realistic cap
    maxFlowLph: Infinity,
  },
};

/**
 * Whether a filter type is air-driven (provides aeration).
 * Sponge filters use air lift mechanism for flow, inherently aerating the water.
 */
export const FILTER_AIR_DRIVEN: Record<FilterType, boolean> = {
  sponge: true,
  hob: false,
  canister: false,
  sump: false,
};

/**
 * Checks if a filter type is air-driven (provides aeration).
 */
export function isFilterAirDriven(type: FilterType): boolean {
  return FILTER_AIR_DRIVEN[type];
}

/**
 * Gets the bacteria surface area for a filter type (cm²).
 */
export function getFilterSurface(type: FilterType): number {
  return FILTER_SURFACE[type];
}

/**
 * Gets the flow rate for a filter type scaled to tank capacity (L/h), its media clean.
 * Flow = tankCapacity * targetTurnover, capped at maxFlowLph.
 */
export function getFilterFlow(type: FilterType, tankCapacityLiters: number): number {
  const spec = FILTER_SPECS[type];
  const calculatedFlow = tankCapacityLiters * spec.targetTurnover;
  return Math.min(calculatedFlow, spec.maxFlowLph);
}

/** cm² of media a litre of it offers: 500 m²/m³, inside the 300–1,000 the surfaces above were set on. */
const MEDIA_SURFACE_PER_LITER = 5000;

/** Litres the media fill. */
export const mediaVolume = (type: FilterType): number => FILTER_SURFACE[type] / MEDIA_SURFACE_PER_LITER;

/**
 * Grams of trapped debris a litre of media holds with half its flow gone. Set
 * by hand: at some 3 % solids it is a fifteenth of the media's room, and leaves
 * an ordinary canister nobody opens slower within months, never stopped.
 */
const CLOGGING_LOAD = 2;

/**
 * Share of the trapped debris an animal in the tank can get at. Set by hand: a
 * sponge hangs in the water and holds most of its load on its face, a small
 * animal finds its way into a hang-on box or down a sump's overflow now and
 * then, and a canister is shut.
 */
const EXPOSED_DEBRIS: Record<FilterType, number> = { sponge: 0.8, hob: 0.1, canister: 0, sump: 0.1 };

/** What of its debris lies within the reach of what grazes in the tank. */
export const exposedDebris = ({ type, debris }: Pick<Filter, 'type' | 'debris'>): Organics => scaleOrganics(debris, EXPOSED_DEBRIS[type]);

/** L/h a filter moves as it stands: none without power, and less than its rating the more debris its media hold. */
export function filterFlow(filter: Omit<Filter, 'septic'>, tankCapacityLiters: number): number {
  if (!isPowered(filter)) return 0;
  const { type, debris } = filter;
  return getFilterFlow(type, tankCapacityLiters) / (1 + debris.grams / (CLOGGING_LOAD * mediaVolume(type)));
}
