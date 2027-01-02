/**
 * Hardscape equipment: surface for the biofilm, and what each piece does to
 * the water's hardness. A calcite rock dissolves as far as the water has room
 * for calcite, and grows past that. Driftwood leaches tannic acid, a weak one, that spends KH
 * until its tannins run out or the water is as acid as they are.
 */

import type { Effect } from '../core/effects.js';
import type { SimulationState } from '../state.js';
import { calciteHour, CO2_PER_CALCITE, type CalciteHour, type CalciteWater } from '../core/calcite.js';
import { getPpm } from '../resources/index.js';

/** Fraction of a driftwood piece's remaining tannins leached per hour where they dissociate fully. */
// No measurement of a whole piece's pace was found; set by hand, half in three
// months. Chips give up what they will in days, and keepers see wood tint the
// water for weeks to months.
export const TANNIN_LEACH_RATE = 0.0003;

/** pKa of a driftwood's tannins: the pH at which half their acid holds on to its protons. */
export const TANNIN_PKA = 4.5;

export type HardscapeType = 'neutral_rock' | 'calcite_rock' | 'driftwood' | 'plastic_decoration';

export interface HardscapeItem {
  /** Unique ID for this item (for add/remove operations) */
  id: string;
  /** Type determines surface area and what the piece does to KH */
  type: HardscapeType;
  /** KH the piece's tannic acid can still neutralise, mg of CaCO3 — leaches out and never refills */
  tannins: number;
}

export interface Hardscape {
  /** Array of hardscape items in the tank */
  items: HardscapeItem[];
}

export const DEFAULT_HARDSCAPE: Hardscape = {
  items: [],
};

/** Hardscape bacteria surface area by type (cm²) */
export const HARDSCAPE_SURFACE: Record<HardscapeType, number> = {
  neutral_rock: 400,
  calcite_rock: 400,
  driftwood: 650,
  plastic_decoration: 100,
};

/**
 * Tannins a fresh piece carries, as the mg of CaCO3 its acid can neutralise.
 * Chips of heartwood gave up 3.4 mg of organic carbon a gram on average, 1.5 to 5
 * across species, in 48 hours' shaking (Dawe & Swalec 2016, a WPI project report), and coloured waters'
 * carries 10 µeq of acid a mg (Oliver et al. 1983): 1,700 mg off a piece of
 * a kg, the weight set by hand for its surface.
 */
export const HARDSCAPE_TANNINS: Record<HardscapeType, number> = {
  neutral_rock: 0,
  calcite_rock: 0,
  driftwood: 1700,
  plastic_decoration: 0,
};

/** A piece as a keeper names it: what it is, not what is left in it. */
export type HardscapeItemSpec = Pick<HardscapeItem, 'id' | 'type'>;

/** A piece of this type straight out of the shop. */
export function createHardscapeItem(id: string, type: HardscapeType): HardscapeItem {
  return { id, type, tannins: HARDSCAPE_TANNINS[type] };
}

/**
 * Get bacteria surface area for a hardscape type (cm²).
 */
export function getHardscapeSurface(type: HardscapeType): number {
  return HARDSCAPE_SURFACE[type];
}

/**
 * Calculate total bacteria surface from all hardscape items.
 */
export function calculateHardscapeTotalSurface(items: HardscapeItem[]): number {
  return items.reduce((total, item) => {
    return total + getHardscapeSurface(item.type);
  }, 0);
}

export interface HardscapeCapacityResult {
  /** True if one more piece fits in the tank's slots. */
  ok: boolean;
  /** Rejection message when `!ok`; empty string when it fits. */
  message: string;
}

/**
 * Single source of truth for the hardscape slot ceiling — the comparison and
 * its rejection message, so an "add" the tank has no room for is refused in
 * one set of words wherever it is attempted.
 */
export function checkHardscapeCapacity(
  items: HardscapeItem[],
  slots: number
): HardscapeCapacityResult {
  const ok = items.length < slots;
  return { ok, message: ok ? '' : `Tank at hardscape capacity (${slots} slots max)` };
}

/** Share of the tannic acid that gives up its proton at this pH. */
export function tanninDissociation(ph: number): number {
  return 1 / (1 + Math.pow(10, TANNIN_PKA - ph));
}

/** What the water's calcite and the acid of these pieces' tannins do to it over an hour. */
export function scapeHour(water: CalciteWater, items: readonly HardscapeItem[]): CalciteHour {
  const rocks = items.filter((item) => item.type === 'calcite_rock').length;
  const tannins = items.reduce((total, item) => total + item.tannins, 0);
  return calciteHour(water, rocks, (ph) => tannins * TANNIN_LEACH_RATE * tanninDissociation(ph));
}

/** The transfers of that hour: the rock's and the wood's, and the scale the water drops in a tank with neither. */
export function hardscapeUpdate(state: SimulationState): Effect[] {
  const { dissolved, acid } = scapeHour(state.resources, state.equipment.hardscape.items);

  const effects: Effect[] = [];
  if (dissolved !== 0) {
    effects.push(
      { resource: 'kh', delta: dissolved, cause: 'calcite' },
      { resource: 'gh', delta: dissolved, cause: 'calcite' },
      {
        resource: 'co2',
        delta: getPpm(dissolved * CO2_PER_CALCITE, state.resources.water),
        cause: 'calcite',
      }
    );
  }
  if (acid > 0) {
    effects.push(
      { resource: 'kh', delta: -acid, cause: 'driftwood-acid' },
      { resource: 'tannins', delta: -acid, cause: 'driftwood-acid' }
    );
  }
  return effects;
}

/** Litres of tank to a slot: half a US gallon, rounded down so a size given in gallons or in rounded litres fills its last one. */
const LITERS_PER_SLOT = 1.89;

/** Pieces of hardscape a tank this size takes: one per 1.89 L, 8 at most. */
export function calculateHardscapeSlots(capacityLiters: number): number {
  return Math.min(8, Math.floor(capacityLiters / LITERS_PER_SLOT));
}
