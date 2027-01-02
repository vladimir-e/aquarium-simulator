/**
 * Fish construction — the factory for every fish that enters the tank:
 * stocked by the player (`addFish`) or hatched. Every path shares the
 * same individual variation (50/50 sex, a per-fish hardiness offset, small
 * health jitter, a survival threshold), so a hatchling and a bought fish
 * differ only in the body they arrive with.
 *
 * A stocked fish was grown in the shop: its budget is the one its species
 * reaches at the named size on unlimited food at its mid-range temperature,
 * its broods spent along the way, and its age, wear and survival are that
 * upbringing's, whatever tank buys it.
 */

import type { Fish } from '../state.js';
import { HOURS_PER_DAY } from '../core/clock.js';
import { draw, drawId, type RngState } from '../core/rng.js';
import { NO_ORGANICS } from '../core/organics.js';
import type { FishSex, FishSpecies } from '../tank/species.js';
import { debParams, FISH_SPECIES_DATA, midRangeTemperature, speciesPace } from './species.js';
import { hatchling, size, stepDeb, type DebState } from '../systems/deb.js';
import { appetite } from '../systems/digestion.js';
import { NO_STRESS } from '../systems/reserve.js';
import { frySize } from '../systems/fish-body.js';
import { ZERO_TOXINS, type ToxinVector } from './toxins.js';

/** Days from hatching the shop sells a fish at. */
// Farms begin to harvest livebearers at four to six months and egg-layers at
// three to four (Leingang, "An introduction to ornamental aquaculture: part
// II", The Fish Site). The rest is hand-set, one age for every species.
export const SHOP_AGE_DAYS = 210;

/** Per-fish hardiness offset span as a fraction of species baseline. */
export const HARDINESS_OFFSET_SPAN = 0.15;
/** Initial health jitter span (± points around 100). */
export const HEALTH_JITTER = 5;
/** The largest a shop sells: grown length is an asymptote no fish reaches. */
export const MAX_STOCKED_SIZE = 90;

/** Whether a fish can be stocked at this size: from a hatchling's up to {@link MAX_STOCKED_SIZE}. */
export function isStockableSize(species: FishSpecies, size: number): boolean {
  return Number.isFinite(size) && size >= frySize(species) && size <= MAX_STOCKED_SIZE;
}

export function unstockableSizeMessage(species: FishSpecies): string {
  const from = Number(frySize(species).toPrecision(2));
  return `A ${FISH_SPECIES_DATA[species].name} is stocked from ${from}% to ${MAX_STOCKED_SIZE}% of its grown length`;
}

export interface Upbringing {
  budget: DebState;
  survival: number;
  hours: number;
}

/**
 * A fish fed without limit on a food that builds all a meal can, at `temperatureC` from hatching until it is `ready`,
 * its buffer spent every hour. Its supply keeps up with τ, as Add-my-Pet reads the ages it is raised to.
 */
function rear(species: FishSpecies, temperatureC: number, ready: (budget: DebState, hours: number) => boolean): Upbringing {
  const p = debParams(species);
  const { tau } = speciesPace(species, temperatureC);
  const pace = { tau, supply: tau, omega: 1, stress: NO_STRESS };
  let [budget, survival, hours] = [hatchling(p), 1, 0];
  while (!ready(budget, hours)) {
    const fromGut = appetite({ species, budget }, pace);
    survival *= Math.exp(-budget.hazard);
    budget = { ...stepDeb(budget, p, { fromGut, reserveYield: p.kappaX, ...pace }).state, broodBuffer: 0 };
    hours++;
  }
  return { budget, survival, hours };
}

/** A fish reared at `temperatureC` to `target` size. */
export function raise(species: FishSpecies, target: number, temperatureC: number): Upbringing {
  if (!isStockableSize(species, target)) throw new RangeError(unstockableSizeMessage(species));
  const p = debParams(species);
  return rear(species, temperatureC, (budget) => size(budget, p) >= target);
}

const shopSizes = new Map<FishSpecies, number>();

/** The size a species is stocked at when none is named, in whole % of its grown length: what it reaches by `SHOP_AGE_DAYS`. */
export function shopSize(species: FishSpecies): number {
  let reached = shopSizes.get(species);
  if (reached === undefined) {
    const { budget } = rear(species, midRangeTemperature(species), (_, hours) => hours >= SHOP_AGE_DAYS * HOURS_PER_DAY);
    reached = Math.round(size(budget, debParams(species)));
    shopSizes.set(species, reached);
  }
  return reached;
}

const shop = new Map<string, Upbringing>();

/**
 * The body a stocked fish arrives with, raised at its species' mid-range temperature to `target` % of its grown
 * length, before any individual variation.
 */
export function stockedBody(species: FishSpecies, target: number): Pick<Fish, 'budget' | 'survival' | 'age'> {
  const key = `${species}:${target}`;
  let raised = shop.get(key);
  if (raised === undefined) {
    raised = raise(species, target, midRangeTemperature(species));
    shop.set(key, raised);
  }
  return { budget: raised.budget, survival: raised.survival, age: raised.hours };
}

interface Individual {
  species: FishSpecies;
  /** Sampled 50/50 when absent. */
  sex?: FishSex;
  /** The tank's draw stream — both the variation and the id come off it. */
  rng: RngState;
}

function individual(
  { species, sex, rng }: Individual,
  body: Pick<Fish, 'budget' | 'survival' | 'age' | 'load'>
): Fish {
  // Drawn even when the caller named a sex: one stocked by name and one
  // left to the draw must otherwise hand every later organism a different stream.
  const sampledSex = draw(rng) < 0.5 ? 'male' : 'female';
  const hardinessOffset = (draw(rng) - 0.5) * 2 * HARDINESS_OFFSET_SPAN * FISH_SPECIES_DATA[species].hardiness;
  const health = Math.max(0, Math.min(100, 100 + (draw(rng) - 0.5) * 2 * HEALTH_JITTER));
  const survivalDraw = draw(rng) * body.survival;
  return {
    id: drawId(rng, 'fish'),
    species,
    health,
    age: body.age,
    gut: NO_ORGANICS,
    sex: sex ?? sampledSex,
    hardinessOffset,
    budget: body.budget,
    survival: body.survival,
    survivalDraw,
    load: body.load,
  };
}

/** A fish from the shop at `size` % of its grown length, unloaded. */
export function stockFish(params: Individual & { size: number }): Fish {
  return individual(params, { ...stockedBody(params.species, params.size), load: ZERO_TOXINS });
}

/** A fry out of its egg, carrying the `load` its clutch read. */
export function hatchFish(params: Individual & { load: ToxinVector }): Fish {
  return individual(params, { budget: hatchling(debParams(params.species)), survival: 1, age: 0, load: params.load });
}
