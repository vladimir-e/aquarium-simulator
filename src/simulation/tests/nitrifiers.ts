import { REFERENCE_TEMPERATURE } from '../core/kinetics.js';
import type { Colonies, Habitat } from '../resources/index.js';
import type { Quarters } from '../systems/nitrifier-quarters.js';
import { BACTERIA_PER_CM2 } from '../systems/nitrifiers.js';
import { nitrifyAt, openNitrifiers, type Nitrified, type NitrifierWater } from '../systems/nitrogen-cycle.js';

/** Oxygen no kind runs short of, mg/L. */
export const AMPLE_O2 = 8;

/** 100 L at the reference temperature with nothing in it to oxidise. */
export const WATER: NitrifierWater = { ammonia: 0, nitrite: 0, water: 100, temperature: REFERENCE_TEMPERATURE, ph: 7.6 };

export const NO_COLONIES: Colonies = { surfaceNitrosomonas: 0, surfaceComammox: 0, surfaceNob: 0, bedNitrosomonas: 0, bedComammox: 0, bedNob: 0, mediaNitrosomonas: 0, mediaComammox: 0, mediaNob: 0 };

/** Room for `ceiling` units of each guild, traded `flow` L/h of the tank's water. */
export const quartersOf = (ceiling: number, flow: number): Quarters => ({ surface: ceiling / BACTERIA_PER_CM2, ceiling, flow });

/** Surfaces the tank's water reaches freely, and nowhere else to live. */
export const OPEN: Record<Habitat, Quarters> = { surface: quartersOf(1e12, 1e12), bed: quartersOf(0, 0), media: quartersOf(0, 0) };

/** The hour of these colonies in this water, which it leaves at `oxygen` mg/L. */
export const nitrify = (
  water: NitrifierWater,
  colonies: Colonies,
  quarters: Record<Habitat, Quarters>,
  oxygen: number,
  rotting?: (inside: number) => number
): Nitrified => nitrifyAt(openNitrifiers(water, colonies, quarters), water, oxygen, rotting);
