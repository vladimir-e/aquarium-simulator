/**
 * Hardscape equipment: surface for the biofilm, and what each piece does to
 * the water's hardness. Calcite dissolves into Ca²⁺ and carbonate, adding GH
 * and KH alike until the water is saturated with it. Driftwood leaches tannic
 * acid, a weak one, that spends KH until its tannins run out or the water is
 * as acid as they are.
 */

import { produce } from 'immer';
import type { Effect } from '../core/effects.js';
import type { Resources, SimulationState } from '../state.js';
import { type WaterChemistryConfig, waterChemistryDefaults } from '../config/water-chemistry.js';
import { getPh } from '../core/carbonate.js';
import { CACO3_PER_EQUIVALENT, MG_PER_G, MW_CACO3, MW_CO2 } from '../core/chemistry.js';
import { risingRoot } from '../core/kinetics.js';
import { getPpm } from '../resources/helpers.js';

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

/** Tannins a fresh piece carries, as the mg of CaCO3 its acid can neutralise. */
export const HARDSCAPE_TANNINS: Record<HardscapeType, number> = {
  neutral_rock: 0,
  calcite_rock: 0,
  driftwood: 3000,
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
    calcite_rock: 'Adds KH and GH',
    driftwood: 'Spends KH',
    plastic_decoration: null,
  };
  return effects[type];
}

type ScapeWater = Pick<Resources, 'co2' | 'kh' | 'gh' | 'water'>;

/** HCO₃⁻ ⇌ CO₃²⁻ + H⁺ and CaCO₃ ⇌ Ca²⁺ + CO₃²⁻ at 25 °C. */
const PK_BICARBONATE = 10.33;
const PK_CALCITE = 8.48;

/** [H⁺] in units of pH 7's. */
const acidity = (ph: number): number => Math.pow(10, 7 - ph);

/**
 * How far the water's bicarbonate holds calcite back: the acidity, in units of
 * pH 7's, that a mg of its calcium cancels. All GH is read as calcium.
 */
function calciteBackPressure(kh: number, ph: number, water: number): number {
  const protons = Math.pow(10, -ph);
  const bicarbonate = kh / (water * CACO3_PER_EQUIVALENT * MG_PER_G) + protons;
  const perCalcium = (Math.pow(10, PK_CALCITE - PK_BICARBONATE) * bicarbonate) / 1e-7;
  return perCalcium / (water * MW_CACO3 * MG_PER_G);
}

/** The water's calcite saturation Ω, [Ca²⁺][CO₃²⁻] over the solubility product: a rock dissolves below 1. */
export function calciteSaturation({ co2, kh, gh, water }: ScapeWater): number {
  const ph = getPh({ co2, kh, water });
  return (calciteBackPressure(kh, ph, water) * gh) / acidity(ph);
}

/** Share of the tannic acid that gives up its proton at this pH. */
export function tanninDissociation(ph: number, config: WaterChemistryConfig = waterChemistryDefaults): number {
  return 1 / (1 + Math.pow(10, config.tanninPka - ph));
}

export interface ScapeHour {
  /** mg of CaCO3 the calcite rocks dissolve: each lands twice, as GH from the calcium and KH from the carbonate. */
  dissolved: number;
  /** mg of CaCO3 the tannins given up neutralise. */
  acid: number;
  /** Share of every piece's tannins given up. */
  leached: number;
}

/**
 * What the scape does to the water over an hour. Calcite dissolves in
 * proportion to [H⁺] and to how far the water is from saturation, 1 − Ω, and
 * wood gives up its tannins as far as they dissociate. Both are read at the
 * water the hour ends on, so neither runs past where it would come to rest.
 *
 * KH gained lowers [H⁺] and frees more acid, so the hour's gain is the one root
 * of a rising function.
 */
export function scapeHour(
  { co2, kh, gh, water }: ScapeWater,
  items: readonly HardscapeItem[],
  config: WaterChemistryConfig = waterChemistryDefaults
): ScapeHour {
  const rocks = items.filter((item) => item.type === 'calcite_rock').length * config.calciteDissolutionRate;
  const tannins = items.reduce((total, item) => total + item.tannins, 0);
  if (water <= 0 || (rocks <= 0 && tannins <= 0)) return { dissolved: 0, acid: 0, leached: 0 };

  const endingAt = (gained: number): ScapeHour => {
    const ph = getPh({ co2, kh: kh + gained, water });
    const back = calciteBackPressure(kh + gained, ph, water);
    const leached = config.tanninLeachRate * tanninDissociation(ph, config);
    return {
      dissolved: (rocks * Math.max(0, acidity(ph) - back * gh)) / (1 + rocks * back),
      acid: tannins * leached,
      leached,
    };
  };

  const least = -tannins * config.tanninLeachRate;
  const gained = risingRoot(
    (gain) => gain - endingAt(gain).dissolved + endingAt(gain).acid,
    least,
    endingAt(least).dissolved
  );
  return endingAt(gained);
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
  if (dissolved > 0) {
    effects.push(
      { tier: 'immediate', resource: 'kh', delta: dissolved, source: 'calcite-dissolution' },
      { tier: 'immediate', resource: 'gh', delta: dissolved, source: 'calcite-dissolution' },
      {
        tier: 'active',
        resource: 'co2',
        delta: getPpm((dissolved * MW_CO2) / MW_CACO3, state.resources.water),
        source: 'calcite-dissolution',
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
