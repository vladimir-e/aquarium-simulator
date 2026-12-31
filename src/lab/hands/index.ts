import type { ActionType, SimulationState } from '../../index.js';
import { BUILDING, type BuildId } from './building.js';
import { CARE } from './care.js';
import { DEVICES, type DeviceId } from './devices.js';
import type { Hand } from './hand.js';

export type VerbId = ActionType | BuildId;
export type HandId = VerbId | DeviceId;

export const HANDS: Record<HandId, Hand> = { ...CARE, ...BUILDING, ...DEVICES };

/** A hand held over the tank: what it is about to do, and how. Plain data. */
export interface Reach {
  hand: HandId;
  settings: object;
}

/** The verbs always in sight, a water change among them as the lead one. */
export const DAILY_VERBS = ['feed', 'topOff', 'dose', 'scrubAlgae', 'trimPlants'] as const satisfies readonly VerbId[];

/** Every other verb, by what it is done to. */
export const MORE_VERBS: readonly { of: string; verbs: readonly VerbId[] }[] = [
  { of: 'Fish', verbs: ['addFish', 'removeFish', 'sellFry', 'removeBodies'] },
  { of: 'Snails and shrimp', verbs: ['addColony', 'removeColony'] },
  { of: 'Plants', verbs: ['addPlant', 'removePlant', 'rootTab'] },
  { of: 'Filter', verbs: ['filterClean', 'mediaSwap', 'doseAmmonia'] },
  { of: 'The tank', verbs: ['placeHardscape', 'liftHardscape', 'bed', 'size'] },
];

/** The tank a reach leaves: the same one where the tank does not take it. */
export const reached = (state: SimulationState, { hand, settings }: Reach): SimulationState => HANDS[hand].do(state, settings);

export const titleOf = ({ hand, settings }: Reach, state: SimulationState): string => HANDS[hand].title(settings, state);
