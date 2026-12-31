import type { SimulationState } from '../state.js';
import type { PlantSpecies } from '../plants/species.js';
import type { FishSex, FishSpecies } from '../livestock/species.js';
import type { ColonySpecies } from '../livestock/colonies/species.js';
import type { WaterChangeAmount } from './water-change.js';

/** Target size for trimming, % of a full unit, from `MIN_PLANTABLE_SIZE` to 100. */
export type TrimTargetSize = number;

export type ActionType =
  | 'topOff'
  | 'feed'
  | 'scrubAlgae'
  | 'waterChange'
  | 'trimPlants'
  | 'addPlant'
  | 'removePlant'
  | 'dose'
  | 'doseAmmonia'
  | 'rootTab'
  | 'filterClean'
  | 'mediaSwap'
  | 'addFish'
  | 'removeFish'
  | 'removeBodies'
  | 'sellFry'
  | 'addColony'
  | 'removeColony';

export interface BaseAction {
  type: ActionType;
}

export interface TopOffAction extends BaseAction {
  type: 'topOff';
  // No parameters - always fills to capacity
}

export interface FeedAction extends BaseAction {
  type: 'feed';
  /** Amount of food to add in grams */
  amount: number;
}

export interface ScrubAlgaeAction extends BaseAction {
  type: 'scrubAlgae';
}

export interface WaterChangeAction extends BaseAction {
  type: 'waterChange';
  /** Fraction of water to change, in (0, 1]. */
  amount: WaterChangeAmount;
  /** Share of the bed's organic reserve the gravel vac pulls out, in [0, 1]. Off when absent. */
  vacuum?: number;
}

export interface TrimPlantsAction extends BaseAction {
  type: 'trimPlants';
  /** Target size to trim plants down to (%), from `MIN_PLANTABLE_SIZE` to 100 */
  targetSize: TrimTargetSize;
  /** If set, trim only the plant with this id; otherwise bulk-trim all plants above targetSize. */
  plantId?: string;
  /** Without a `plantId`, bulk-trim only this family — the founder and every offshoot of its line. */
  familyId?: string;
}

export interface AddPlantAction extends BaseAction {
  type: 'addPlant';
  /** Species of plant to add */
  species: PlantSpecies;
  /** Initial size, % of a full unit, from `MIN_PLANTABLE_SIZE` to 100 (default 50%) */
  initialSize?: number;
}

export interface RemovePlantAction extends BaseAction {
  type: 'removePlant';
  /** ID of the plant to remove */
  plantId: string;
}

export interface DoseAction extends BaseAction {
  type: 'dose';
  /** Amount of fertilizer to add in ml */
  amountMl: number;
}

export interface DoseAmmoniaAction extends BaseAction {
  type: 'doseAmmonia';
  /** Rise in total ammonia, ppm */
  ppm: number;
}

export interface RootTabAction extends BaseAction {
  type: 'rootTab';
  /** Tabs pushed into the bed, a whole number from 1 to `MAX_ROOT_TABS` */
  count: number;
}

/** What the media are rinsed in: water out of the tank, or chlorinated tap. */
export type RinseWater = 'tank' | 'tap';

export interface FilterCleanAction extends BaseAction {
  type: 'filterClean';
  water: RinseWater;
}

export interface MediaSwapAction extends BaseAction {
  type: 'mediaSwap';
  /** Share of the media replaced, in (0, 1] (default 1) */
  share?: number;
}

export interface AddFishAction extends BaseAction {
  type: 'addFish';
  /** Species of fish to add */
  species: FishSpecies;
  /** Size, % of grown length, from a hatchling's up to `MAX_STOCKED_SIZE` (default its species' `shopSize`) */
  size?: number;
  /** Drawn evenly when left out */
  sex?: FishSex;
}

export interface RemoveFishAction extends BaseAction {
  type: 'removeFish';
  /** ID of the fish to remove */
  fishId: string;
}

export interface RemoveBodiesAction extends BaseAction {
  type: 'removeBodies';
  // No parameters - nets out every dead animal in the tank
}

export interface SellFryAction extends BaseAction {
  type: 'sellFry';
  // No parameters - removes every fry in the tank
}

export interface AddColonyAction extends BaseAction {
  type: 'addColony';
  species: ColonySpecies;
  /** How many animals go in, a whole number: joining those already there */
  count: number;
}

export interface RemoveColonyAction extends BaseAction {
  type: 'removeColony';
  species: ColonySpecies;
  /** Share of the colony picked out, in (0, 1] (default 1) */
  share?: number;
}

export type Action =
  | TopOffAction
  | FeedAction
  | ScrubAlgaeAction
  | WaterChangeAction
  | TrimPlantsAction
  | AddPlantAction
  | RemovePlantAction
  | DoseAction
  | DoseAmmoniaAction
  | RootTabAction
  | FilterCleanAction
  | MediaSwapAction
  | AddFishAction
  | RemoveFishAction
  | RemoveBodiesAction
  | SellFryAction
  | AddColonyAction
  | RemoveColonyAction;

/**
 * Result of applying an action to simulation state.
 */
export interface ActionResult {
  /** Updated simulation state */
  state: SimulationState;
  /** Human-readable message describing what happened */
  message: string;
}
