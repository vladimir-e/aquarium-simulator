import type { SimulationState } from '../../index.js';
import type { Keeper } from '../../keeper/index.js';
import type { HandId, Reach, VerbId } from '../terms.js';
import { BUILDING } from './building.js';
import { CARE } from './care.js';
import { DEVICES } from './devices.js';
import type { Hand } from './hand.js';

export const HANDS: Record<HandId, Hand> = { ...CARE, ...BUILDING, ...DEVICES };

/** The verbs always in sight. */
export const DAILY_VERBS = ['feed', 'topOff', 'dose', 'scrubAlgae', 'trimPlants'] as const satisfies readonly VerbId[];

export const MORE_VERBS: readonly { of: string; verbs: readonly VerbId[] }[] = [
  { of: 'Water and filter', verbs: ['waterChange', 'filterClean', 'mediaSwap', 'doseAmmonia'] },
  { of: 'Fish', verbs: ['addFish', 'removeFish', 'sellFry', 'removeBodies'] },
  { of: 'Snails and shrimp', verbs: ['addColony', 'removeColony'] },
  { of: 'Plants', verbs: ['addPlant', 'removePlant', 'rootTab'] },
  { of: 'The tank', verbs: ['placeHardscape', 'liftHardscape', 'bed', 'size'] },
];

/** The tank a reach leaves: the same one where the tank does not take it. */
export const reached = (state: SimulationState, { hand, settings }: Reach): SimulationState => HANDS[hand].do(state, settings);

export const titleOf = ({ hand, settings }: Reach, state: SimulationState): string => HANDS[hand].title(settings, state);

/** A hand as a figure wants it laid on: as it opens, or with some of its settings its own. */
export type Act = HandId | Reach;

/** An act on a tank as it stands; null where there is nothing for its hand to do. */
export function opened({ state, keeper }: { state: SimulationState; keeper: Keeper }, act: Act): Reach | null {
  const { hand, settings: own } = typeof act === 'string' ? { hand: act, settings: {} } : act;
  const settings = HANDS[hand].start(state, keeper);
  return typeof settings === 'string' ? null : { hand, settings: { ...settings, ...own } };
}

export const LIMESTONE: Act = { hand: 'placeHardscape', settings: { piece: 'calcite_rock' } };
export const DRIFTWOOD: Act = { hand: 'placeHardscape', settings: { piece: 'driftwood' } };
/** A water change that takes half the mulm with it. */
export const GRAVEL_VAC: Act = { hand: 'waterChange', settings: { vacuum: 0.5 } };
/** The rinse that leaves the bacteria on the media. */
export const RINSE: Act = { hand: 'filterClean', settings: { water: 'tank' } };
