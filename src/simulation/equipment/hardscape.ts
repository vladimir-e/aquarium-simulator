/**
 * Hardscape equipment: surface for the biofilm, and what each piece does to
 * the water's hardness. Calcite dissolves into Ca²⁺ and carbonate, adding GH
 * and KH alike until the water is saturated with it, and past that comes back
 * out as scale, rock in the tank or not. Driftwood leaches tannic acid, a weak
 * one, that spends KH until its tannins run out or the water is as acid as
 * they are.
 */

import { produce } from 'immer';
import type { Effect } from '../core/effects.js';
import type { Resources, SimulationState } from '../state.js';
import { type WaterChemistryConfig, waterChemistryDefaults } from '../config/water-chemistry.js';
import { carbonAt, carbonateKh, saturationOf, totalCarbon } from '../core/carbonate.js';
import { CACO3_PER_DEGREE, MW_CACO3, MW_CO2 } from '../core/chemistry.js';
import { risingRoot } from '../core/kinetics.js';
import { getDkh, getPpm } from '../resources/helpers.js';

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

/**
 * Get human-readable name for hardscape type.
 */
export function getHardscapeName(type: HardscapeType): string {
  const names: Record<HardscapeType, string> = {
    neutral_rock: 'Neutral Rock',
    calcite_rock: 'Calcite Rock',
    driftwood: 'Driftwood',
    plastic_decoration: 'Plastic Decoration',
  };
  return names[type];
}

/**
 * What a piece does to the water's hardness, in words.
 */
export function getHardscapeHardnessEffect(type: HardscapeType): string | null {
  const effects: Record<HardscapeType, string | null> = {
    neutral_rock: null,
    calcite_rock: 'Adds KH and GH to soft water, takes a little from hard',
    driftwood: 'Spends KH',
    plastic_decoration: null,
  };
  return effects[type];
}

type ScapeWater = Pick<Resources, 'co2' | 'kh' | 'gh' | 'water'>;

/** Share of the tannic acid that gives up its proton at this pH. */
export function tanninDissociation(ph: number, config: WaterChemistryConfig = waterChemistryDefaults): number {
  return 1 / (1 + Math.pow(10, config.tanninPka - ph));
}

export interface ScapeHour {
  /** mg of CaCO3 dissolved, net of what precipitates: each lands twice, as GH from the calcium and KH from the carbonate. */
  dissolved: number;
  /** mg of CaCO3 the tannins given up neutralise. */
  acid: number;
  /** Share of every piece's tannins given up. */
  leached: number;
}

const CO2_PER_CALCITE = MW_CO2 / MW_CACO3;

const PH_RANGE = [0, 14] as const;

/** Plummer et al.'s (1978) forward rate constants at 25 °C, for the protons and for the water alone: cm/s, and mmol/cm²/s. */
const PROTON_ATTACK = 0.0513;
const WATER_ATTACK = 1.19e-7;

const calciteAttack = (ph: number): number => PROTON_ATTACK * 10 ** -ph + WATER_ATTACK;

/**
 * mg of CaCO3 the hour dissolves at this pH and saturation Ω, falling through
 * nothing at Ω = 1. A rock trades with the water in proportion to 1 − √Ω
 * (Sjöberg 1976, Geochim. Cosmochim. Acta 40:441): short of saturation faster
 * in acid, though all but flat above pH 6; past it at its growth share. The
 * water also drops its own, on what crystals it has started: at the square of
 * Ω − 1, so it creeps where water stands a few times past and runs where a
 * bloom has lifted it far.
 */
export function calciteDissolved(
  rocks: number,
  water: number,
  ph: number,
  saturation: number,
  config: WaterChemistryConfig = waterChemistryDefaults
): number {
  const rock = rocks * config.calciteDissolutionRate * (1 - Math.sqrt(saturation));
  if (saturation <= 1) return (rock * calciteAttack(ph)) / calciteAttack(7);
  return config.calciteGrowthShare * (rock - water * config.calcitePrecipitationRate * (saturation - 1) ** 2);
}

/**
 * What calcite and the scape do to the water over an hour. Calcite dissolves or
 * precipitates and wood gives up its tannins as far as they dissociate, all
 * read at the water the hour ends on, so none runs past where it would come to
 * rest. The carbon stays in the water: calcite brings a carbonate for the two
 * equivalents of KH it moves, and acid brings none.
 *
 * So each pH the hour could end at takes one amount of calcite to get there.
 * The more calcite the water has taken the higher its saturation, its calcium
 * and carbonate both up, and the less dissolves: the two meet once.
 */
export function scapeHour(
  { co2, kh, gh, water }: ScapeWater,
  items: readonly HardscapeItem[],
  config: WaterChemistryConfig = waterChemistryDefaults
): ScapeHour {
  if (water <= 0) return { dissolved: 0, acid: 0, leached: 0 };
  const rocks = items.filter((item) => item.type === 'calcite_rock').length;
  const tannins = items.reduce((total, item) => total + item.tannins, 0);
  const carbon = totalCarbon(co2, getDkh(kh, water));
  const degree = water * CACO3_PER_DEGREE;

  const endingAt = (ph: number): ScapeHour & { taken: number } => {
    const leached = config.tanninLeachRate * tanninDissociation(ph, config);
    const acid = tannins * leached;
    const uncarbonated = carbonateKh(0, ph);
    const perCarbon = carbonateKh(carbonAt(1, ph).co2, ph) - uncarbonated;
    const taken =
      (degree * (uncarbonated + perCarbon * carbon) - kh + acid) / (1 - CACO3_PER_DEGREE * perCarbon * CO2_PER_CALCITE);
    const { carbonate } = carbonAt(Math.max(0, carbon + getPpm(taken * CO2_PER_CALCITE, water)), ph);
    const hardness = Math.max(0, getPpm(gh + taken, water));
    const saturation = saturationOf(carbonate, hardness, getPpm(kh + taken - acid, water));
    return { dissolved: calciteDissolved(rocks, water, ph, saturation, config), acid, leached, taken };
  };

  const end = risingRoot((ph) => {
    const { taken, dissolved } = endingAt(ph);
    return taken - dissolved;
  }, ...PH_RANGE);
  const { dissolved, acid, leached } = endingAt(end);
  return { dissolved, acid, leached };
}

export interface HardscapeUpdateResult {
  state: SimulationState;
  effects: Effect[];
}

export function hardscapeUpdate(
  state: SimulationState,
  config: WaterChemistryConfig = waterChemistryDefaults
): HardscapeUpdateResult {
  const { dissolved, acid, leached } = scapeHour(state.resources, state.equipment.hardscape.items, config);

  const effects: Effect[] = [];
  if (dissolved !== 0) {
    effects.push(
      { tier: 'immediate', resource: 'kh', delta: dissolved, source: 'calcite' },
      { tier: 'immediate', resource: 'gh', delta: dissolved, source: 'calcite' },
      {
        tier: 'active',
        resource: 'co2',
        delta: getPpm(dissolved * CO2_PER_CALCITE, state.resources.water),
        source: 'calcite',
      }
    );
  }
  if (acid > 0) {
    effects.push({ tier: 'immediate', resource: 'kh', delta: -acid, source: 'driftwood-acid' });
  }

  return {
    state:
      acid > 0
        ? produce(state, (draft) => {
            for (const item of draft.equipment.hardscape.items) item.tannins *= 1 - leached;
          })
        : state,
    effects,
  };
}
