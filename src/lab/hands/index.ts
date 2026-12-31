import type { SimulationState } from '../../index.js';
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
