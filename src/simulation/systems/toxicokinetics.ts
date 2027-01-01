/**
 * Toxicokinetics in GUTS-RED form: a fish's load of a toxin is its scaled
 * internal concentration, in the water's own ppm, and it follows the water's
 * level first order. The rate is the toxin's dominant one, the slower of
 * uptake and repair, at 1 cm of structural length, paced by τ and divided by
 * the fish's length — exchange runs through its surface and dilutes in its
 * volume, so a small fish loads and clears faster.
 * A spike barely loads a big fish; a held level saturates any.
 */

import type { Fish, Resources } from '../state.js';
import { mapToxins, type ToxinVector } from '../livestock/toxins.js';
import { getPpm } from '../resources/index.js';
import { freeAmmoniaPpm } from './nitrogen-cycle.js';
import { structuralLength } from './deb.js';

/** Dominant rate constant, per hour at 20 °C, a fish of 1 cm structural length loads and clears each toxin at. */
export const LOAD_RATE: Readonly<ToxinVector> = {
  ammonia: 0.015, // half-time ~2 d at 1 cm: NH₃ crosses the gill in hours, repair sets it; 96 h LC50 well under the 24 h one
  nitrite: 0.03, // half-time ~1 d at 1 cm: methaemoglobin's turnover sets it; 96 h LC50 under 24 h
  nitrate: 0.004, // half-time ~1 wk at 1 cm: the gill barely passes it; acute LC50 thousands of ppm, chronic tens over weeks
  co2: 0.25, // half-time ~3 h at 1 cm: the gas crosses the gill freely, and the blood's acid follows it within hours
};

/** What the water holds of each toxin, ppm: the unionized share of its ammonia, its nitrite, its nitrate and its CO₂. */
export function waterToxins(
  resources: Pick<Resources, 'ammonia' | 'nitrite' | 'nitrate' | 'water' | 'temperature' | 'co2' | 'kh'>
): ToxinVector {
  return {
    ammonia: freeAmmoniaPpm(resources),
    nitrite: getPpm(resources.nitrite, resources.water),
    nitrate: getPpm(resources.nitrate, resources.water),
    co2: resources.co2,
  };
}

/** Per hour, the rate an animal `length` cm long at pace τ follows the water at, `rateAt1cm` the toxin's at 1 cm, τ 1. */
export function loadRate(rateAt1cm: number, tau: number, length: number): number {
  return (rateAt1cm * tau) / length;
}

/** A load an hour on: its gap to the level shrinks to `e^−rate` of itself, so it never passes the level either way. */
export function stepLoad(load: number, level: number, rate: number): number {
  return level + (load - level) * Math.exp(-rate);
}

/** The loads of an animal `length` cm long an hour on in water holding `levels`, at pace τ, `rates` each toxin's at 1 cm. */
export function stepLoads(load: ToxinVector, levels: ToxinVector, tau: number, length: number, rates: ToxinVector): ToxinVector {
  return mapToxins((t) => stepLoad(load[t], levels[t], loadRate(rates[t], tau, length)));
}

/** A fish an hour on in water holding `levels`: every load stepped. */
export function loadFish(fish: Fish, levels: ToxinVector, tau: number, rates: ToxinVector): Fish {
  return { ...fish, load: stepLoads(fish.load, levels, tau, structuralLength(fish.budget), rates) };
}
