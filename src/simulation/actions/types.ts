import type { Acted, Landed } from '../core/effects.js';
import type { Environment, Equipment, SimulationState } from '../state.js';
import type { HardscapeItemSpec } from '../equipment/hardscape.js';
import type { PoweredDevice } from '../equipment/power.js';
import type { SubstrateType } from '../equipment/substrate.js';
import type { KeptIn } from '../resources/index.js';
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
  | 'removeColony'
  | 'setDevice'
  | 'cutPower'
  | 'setRoom'
  | 'setTap'
  | 'placeHardscape'
  | 'liftHardscape'
  | 'resetHardscape'
  | 'layBed'
  | 'setLogLimit';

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
  /** Carbonate hardness of water brought for this change alone, dKH. The tap's when absent. */
  tapKh?: number;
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

/** Everything fitted to a tank that has settings of its own. The bed and the hardscape are built instead. */
export type DeviceId = Exclude<keyof Equipment, 'substrate' | 'hardscape'>;

/** What the engine keeps on a device as it runs. */
type KeptByEngine = 'isOn' | 'dosedToday' | 'outUntil' | keyof KeptIn<'filter'>;

/** What a keeper can set on each device. */
export type DeviceSettings = { [D in DeviceId]: Omit<Equipment[D], KeptByEngine> };

/** Settings left out stay as they are, on a device, the room and the tap alike. */
export type SetDeviceAction = {
  [D in DeviceId]: BaseAction & { type: 'setDevice'; device: D; settings: Partial<DeviceSettings[D]> };
}[DeviceId];

/** A power cut, or a device left off for a while: it comes back by itself, set as it was. */
export interface CutPowerAction extends BaseAction {
  type: 'cutPower';
  device: PoweredDevice;
  /** Whole hours from now; 0 ends an outage early */
  hours: number;
}

export type RoomSettings = Pick<Environment, 'roomTemperature' | 'roomCo2' | 'roomHumidity'>;

export interface SetRoomAction extends BaseAction {
  type: 'setRoom';
  settings: Partial<RoomSettings>;
}

export type TapSettings = Pick<Environment, 'tapWaterTemperature' | 'tapKh' | 'tapGh'>;

export interface SetTapAction extends BaseAction {
  type: 'setTap';
  settings: Partial<TapSettings>;
}

/** What a setting went from and to. */
type Turned<S> = { [K in keyof S]-?: { setting: K; from: S[K]; to: S[K] } }[keyof S];

/** A device set by a keeper, as its log entry tells it: a switch is its `enabled` going over. */
export type DeviceSet = {
  [D in DeviceId]: { event: 'device-set'; device: D; changes: Turned<DeviceSettings[D]>[] };
}[DeviceId];

/** A device's power cut until a tick, or back, as the log entry tells it. */
export type PowerChange = { event: 'power-cut'; device: PoweredDevice; until: number } | { event: 'power-restored'; device: PoweredDevice };

/** What a keeper set, built or poured in, and the power they cut, as its log entry tells it: the event and what goes with it. */
export type Alteration =
  | DeviceSet
  | PowerChange
  | { event: 'room-set'; changes: Turned<RoomSettings>[] }
  | { event: 'tap-set'; changes: Turned<TapSettings>[] }
  | { event: 'hardscape-placed' | 'hardscape-lifted' | 'hardscape-reset'; pieces: HardscapeItemSpec[] }
  | { event: 'bed-laid'; from: SubstrateType; to: SubstrateType }
  | { event: 'log-limit-set'; from: number | null; to: number | null }
  /** At the KH of the water brought, dKH. The volume taken out is the line's first quantity. */
  | { event: 'water-changed'; tapKh: number };

export interface PlaceHardscapeAction extends BaseAction {
  type: 'placeHardscape';
  item: HardscapeItemSpec;
}

export interface LiftHardscapeAction extends BaseAction {
  type: 'liftHardscape';
  id: string;
}

export interface ResetHardscapeAction extends BaseAction {
  type: 'resetHardscape';
  // No parameters - lifts every piece and sets it back fresh
}

export interface LayBedAction extends BaseAction {
  type: 'layBed';
  /** The bed laid in place of the one there; `none` leaves bare glass */
  bed: SubstrateType;
}

export interface SetLogLimitAction extends BaseAction {
  type: 'setLogLimit';
  /** Lines the tank keeps of its log, a whole number; `null` keeps every one */
  limit: number | null;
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
  | RemoveColonyAction
  | SetDeviceAction
  | CutPowerAction
  | SetRoomAction
  | SetTapAction
  | PlaceHardscapeAction
  | LiftHardscapeAction
  | ResetHardscapeAction
  | LayBedAction
  | SetLogLimitAction;

/** What came of an action: the tank changed, it stood as asked already, or it would not take it. */
export type ActionOutcome = 'done' | 'idle' | 'refused';

/** An act as its own module leaves it, what it wrote still to be told from the log it was written on. */
export interface Handled extends Landed {
  outcome: ActionOutcome;
  /** The tank after it; the very state handed in unless the outcome is `done` */
  state: SimulationState;
  /** Human-readable message describing what happened */
  message: string;
}

/**
 * Result of applying an action to simulation state.
 */
export type ActionResult = Handled & Acted;
