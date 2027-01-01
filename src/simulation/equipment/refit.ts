/** Opening a tank up: the bed relaid or stirred, the filter and its media changed, the scape moved, and what goes out with each. */

import { produce } from 'immer';
import { andThen, book, moveBy, moveTo, unmoved, type Acted, type Amounts, type MovingAct } from '../core/acts.js';
import { calculateFloorArea } from '../core/geometry.js';
import { NO_ORGANICS, scaleOrganics } from '../core/organics.js';
import { sum } from '../core/sum.js';
import { clearPlace } from '../algae/index.js';
import { COLONY_KEYS, STOCK_KEYS, stockHeld, STOCKS, type Habitat } from '../resources/index.js';
import type { SimulationState } from '../state.js';
import type { FilterType } from './filter.js';
import { calculateHardscapeTotalSurface, checkHardscapeCapacity, createHardscapeItem, getHardscapeSurface, type HardscapeItem } from './hardscape.js';
import { calculateAirFlow, calculateCirculation, calculateSurface } from './passive.js';
import { DEFAULT_SUBSTRATE, replaceSubstrate, type Substrate, type SubstrateType } from './substrate.js';

/** This share of every colony in a habitat. */
const thinned = ({ resources }: SimulationState, habitat: Habitat, kept: number): Amounts =>
  Object.fromEntries(Object.values(COLONY_KEYS[habitat]).map((colony) => [colony, resources[colony] * kept]));

/** What is left of the bed's biofilm with a share of it taken, 0–1: of what lives among its grains and what coats its top. A bare floor gives up none. */
function scrapedBed(state: SimulationState, share: number): Amounts {
  if (state.equipment.substrate.type === 'none') return {};
  const topKept = 1 - (share * calculateFloorArea(state.tank.capacity)) / calculateSurface(state);
  return { ...thinned(state, 'surface', topKept), ...thinned(state, 'bed', 1 - share) };
}

const BED_STOCKS = STOCK_KEYS.filter((stock) => STOCKS[stock].at === 'bed' || STOCKS[stock].at === 'bedNutrients');

/** What a bed holds of every stock kept in it. */
const heldInBed = (state: SimulationState, substrate: Substrate): Amounts =>
  Object.fromEntries(BED_STOCKS.map((stock) => [stock, stockHeld({ ...state, equipment: { ...state.equipment, substrate } }, stock)]));

/**
 * Pull the bed out and lay a different one in its place: all it held, the
 * biofilm that lived on it and the film on the floor go out with it, and the
 * new bed arrives sterile and bare, with what is in the bag. Both are booked,
 * the one out and the other in.
 *
 * Returns the same state when the bed is already of that type.
 */
export function rescape(state: SimulationState, type: SubstrateType): Acted {
  const bed = state.equipment.substrate;
  const laid = replaceSubstrate(bed, type, state.tank.capacity);
  if (laid === bed) return unmoved(state);

  const swapped = produce(state, (draft) => {
    draft.equipment.substrate.type = type;
    draft.algae = clearPlace(state, 'floor');
  });
  const cleared = moveTo('layBed', swapped, { ...scrapedBed(state, 1), ...heldInBed(state, DEFAULT_SUBSTRATE) });
  return andThen(cleared, (bare) => moveTo('layBed', bare, heldInBed(state, laid)));
}

/** Take a share of the media's biofilm and one of the debris in them, 0–1 each. Whoever opens a filter pours its water out, and what has rotted in it with that. */
export function openMedia(state: SimulationState, act: MovingAct, taken: { biofilm: number; debris: number }): Acted {
  const { debris } = state.equipment.filter;
  return moveTo(act, state, { ...thinned(state, 'media', 1 - taken.biofilm), debris: scaleOrganics(debris, 1 - taken.debris), septic: NO_ORGANICS });
}

/**
 * Take the filter off and fit another: the media leave with everything living
 * on them and trapped in them, the new one's arrive sterile, and the water moves as it drives it.
 *
 * Returns the same state when the filter is already of that type.
 */
export function swapFilter(state: SimulationState, type: FilterType): Acted {
  if (state.equipment.filter.type === type) return unmoved(state);
  const { state: opened, transfers } = openMedia(state, 'setDevice', { biofilm: 1, debris: 1 });
  const fitted = produce(opened, (draft) => {
    draft.equipment.filter.type = type;
    draft.resources.flow = calculateCirculation(draft);
    draft.resources.airFlow = calculateAirFlow(draft);
  });
  return { state: fitted, transfers };
}

/**
 * Stir up a share of the bed, 0–1: the organics that share still holds come
 * loose into the water as waste, and the biofilm on it is scraped off.
 */
export function disturbBed(state: SimulationState, act: MovingAct, share: number): Acted {
  const stirred = Math.max(0, Math.min(1, share));
  const released = scaleOrganics(state.equipment.substrate.organicReserve, stirred);
  const scraped = moveTo(act, state, scrapedBed(state, stirred));
  return andThen(scraped, (bed) => moveBy(act, bed, { mulm: scaleOrganics(released, -1), waste: released }));
}

/** A piece carries its own tannins in and out of the tank, so they move with it, and are only put on the books here. */
const tanninsIn = (items: readonly HardscapeItem[]): number => sum(items.map(({ tannins }) => tannins));

/**
 * Set a piece on the bed. It arrives sterile and bare, so a bloom on the
 * surfaces spreads its tissue over more of them, and a tank with no slot left
 * refuses it.
 */
export function placeHardscape(state: SimulationState, item: HardscapeItem): Acted {
  if (!checkHardscapeCapacity(state.equipment.hardscape.items, state.tank.hardscapeSlots).ok) {
    return unmoved(state);
  }
  const placed = produce(state, (draft) => {
    draft.equipment.hardscape.items.push(item);
    draft.resources.surface = calculateSurface(draft);
  });
  return { state: placed, transfers: book('placeHardscape', 'tannins', tanninsIn([item])) };
}

/**
 * Lift pieces out: the biofilm and the film on them leave with them, and the
 * patches of bed they sat on — one slot's share each — are disturbed together.
 *
 * Returns the same state when no piece has any of those ids.
 */
export function liftHardscape(state: SimulationState, ids: readonly string[], act: 'liftHardscape' | 'resetHardscape' = 'liftHardscape'): Acted {
  const lifted = state.equipment.hardscape.items.filter((i) => ids.includes(i.id));
  if (lifted.length === 0) return unmoved(state);

  const surface = calculateSurface(state);
  const liftedSurface = lifted.reduce((sum, i) => sum + getHardscapeSurface(i.type), 0);
  const kept = surface > 0 ? 1 - liftedSurface / surface : 1;
  const hardscape = calculateHardscapeTotalSurface(state.equipment.hardscape.items);

  const bared = produce(state, (draft) => {
    draft.algae = clearPlace(state, 'hardscape', hardscape > 0 ? liftedSurface / hardscape : 0);
    draft.equipment.hardscape.items = draft.equipment.hardscape.items.filter(
      (i) => !ids.includes(i.id)
    );
    draft.resources.surface = calculateSurface(draft);
  });
  const out = { state: bared, transfers: book(act, 'tannins', -tanninsIn(lifted)) };
  const scraped = andThen(out, () => moveTo(act, bared, thinned(state, 'surface', kept)));
  const { hardscapeSlots } = state.tank;
  return hardscapeSlots > 0 ? andThen(scraped, (left) => disturbBed(left, act, lifted.length / hardscapeSlots)) : scraped;
}

/**
 * Lift every piece at once and set each back fresh and sterile. A swap, so no
 * slot is asked for: a tank carrying more pieces than slots keeps them all.
 */
export function resetHardscape(state: SimulationState): Acted {
  const { items } = state.equipment.hardscape;
  if (items.length === 0) return unmoved(state);
  const fresh = items.map((i) => createHardscapeItem(i.id, i.type));
  return andThen(liftHardscape(state, items.map((i) => i.id), 'resetHardscape'), (lifted) => ({
    state: produce(lifted, (draft) => {
      draft.equipment.hardscape.items = fresh;
      draft.resources.surface = calculateSurface(draft);
    }),
    transfers: book('resetHardscape', 'tannins', tanninsIn(fresh)),
  }));
}
