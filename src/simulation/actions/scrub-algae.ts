/**
 * Scrub Algae action — the keeper scrubs the glass clean.
 *
 * Every bloom loses what coats the glass walls: the walls' share of its
 * tissue. What the rest of its habitat holds stays, and spreads back over the
 * glass at once. What comes off is dead and loose in the water: its tissue,
 * reserve and stores as waste, which rots there and which a gravel vac takes
 * once it has settled into the bed.
 */

import { produce } from 'immer';
import type { SimulationState } from '../tank/state.js';
import {
  ALGAE,
  ALGAE_KINDS,
  bloomCoverage,
  clearPlace,
  coverageAt,
  namePlaces,
  placeShare,
  placesKept,
} from '../flora/algae/index.js';
import type { AlgaeKind } from '../tank/species.js';
import { bloomParams } from '../flora/params.js';
import { remains, scaleFlora } from '../flora/flora-budget.js';
import { moveBy } from '../tank/acts.js';
import { createLog } from '../tank/logging.js';
import { addOrganics } from '../base/organics.js';
import { done, idle } from './result.js';
import type { Handled } from './types.js';

/** Each kind's coverage times the walls' share of its habitat — what a scrub takes off. */
export function onTheGlass(state: SimulationState): Record<AlgaeKind, number> {
  return coverageAt(state, 'walls');
}

export function scrubAlgae(state: SimulationState): Handled {
  const glass = onTheGlass(state);
  const scraped = ALGAE_KINDS.filter((kind) => glass[kind] > 0);
  if (scraped.length === 0) return idle(state, 'Nothing on the glass to scrub');

  const scrubbed = ALGAE_KINDS.map((kind) =>
    remains(
      scaleFlora(state.algae[kind].budget, placeShare(ALGAE[kind].habitat, 'walls', state)),
      bloomParams(kind)
    )
  );
  const newState = produce(state, (draft) => {
    draft.algae = clearPlace(state, 'walls');
  });
  const logs = scraped.map((kind) => {
    const { name, habitat } = ALGAE[kind];
    const left = `${bloomCoverage(newState, kind).toFixed(1)} left on ${namePlaces(placesKept(habitat, 'walls', state))}`;
    return createLog(state.tick, 'scrub', 'info', `Scrubbed the glass: removed ${glass[kind].toFixed(1)} ${name.toLowerCase()}, ${left}`);
  });

  const removed = scraped.map((kind) => `${glass[kind].toFixed(1)} ${ALGAE[kind].name.toLowerCase()}`);
  return done(moveBy('scrubAlgae', newState, { waste: addOrganics(...scrubbed) }), `Scrubbed the glass: removed ${removed.join(', ')}`, logs);
}
