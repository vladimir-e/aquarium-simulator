/** The shape of a tank: plain data, every stock, device and organism in it. */

import type { LogEntry } from './core/logging.js';
import type { RngState } from './core/rng.js';
import type { Deaths, Mortal } from './core/deaths.js';
import type { Organics } from './core/organics.js';
import type { DailySchedule } from './core/schedule.js';
import type { Powered } from './equipment/power.js';
import type { Filter } from './equipment/filter.js';
import type { Powerhead } from './equipment/powerhead.js';
import type { Substrate } from './equipment/substrate.js';
import type { Hardscape } from './equipment/hardscape.js';
import type { Light } from './equipment/light.js';
import type { AirPump } from './equipment/air-pump.js';
import type { AutoDoser } from './equipment/auto-doser.js';
import type { AutoFeeder } from './equipment/auto-feeder.js';
import type { ToxinVector } from './livestock/toxins.js';
import type { AlgaeKind } from './algae/traits.js';
import type { KeptIn } from './resources/index.js';
import type { PlantSpecies } from './plants/species.js';
import type { FishSpecies, FishSex } from './livestock/species.js';
import type { ColonySpecies } from './livestock/colonies/species.js';
import type { DebState } from './systems/deb.js';
import type { ReserveState } from './systems/reserve.js';
import type { FloraState } from './systems/flora-budget.js';

/**
 * Individual fish in the tank. Its body is its energy budget: mass, size and
 * whether it is grown are read off `budget` against its species' parameters.
 */
export interface Fish {
  id: string;
  species: FishSpecies;
  /** 0–100; the fish dies at 0. */
  health: number;
  /** Ticks since it hatched. */
  age: number;
  /** What it has eaten and not yet digested, up to a day of its appetite. */
  gut: Organics;
  sex: FishSex;
  /**
   * Per-individual hardiness offset applied on top of species hardiness.
   * Sampled once at creation (never re-rolled) so weaker fish fail
   * first when conditions degrade, producing staggered deaths instead of
   * synchronized mass die-offs. Range: ±15 % of species baseline.
   */
  hardinessOffset: number;
  budget: DebState;
  /** exp(−∫h dt): the share of its cohort its ageing and its hunters so far would leave alive. */
  survival: number;
  /** 0–1, drawn once at creation: the fish dies, of old age or eaten, when its survival falls below it. */
  survivalDraw: number;
  /** ppm of each toxin it carries, in the water's units: what its health and appetite read for each. */
  load: ToxinVector;
}

/**
 * A species kept by the crowd, snails or shrimp: a population run on the fish's
 * model, without its individuals. Its budget is the colony's as a whole, and
 * how many it is — its head count — is its structure over one animal's
 * (`headCount`).
 */
export interface Colony {
  species: ColonySpecies;
  /** Structure in cm³, reserve in grams. */
  budget: ReserveState;
  /** What it has eaten and not yet digested. */
  gut: Organics;
  /** 0–100; it thins under 100 and the colony dies out at 0. */
  condition: number;
  /** ppm of each toxin its animals carry. */
  load: ToxinVector;
}

/**
 * One kind of bloom: a population run on the plants' model, without a
 * position. Its budget is the bloom's as a whole, and how full its habitat is
 * — its coverage, 0–100 — is its structure over what a full habitat holds
 * (`bloomCoverage`), so a habitat that changes size moves its coverage, not its
 * tissue.
 */
export interface AlgaeState {
  budget: FloraState;
  /** 0–100; the bloom dies back at 0. */
  condition: number;
}

/** Every kind's bloom, by kind: the kinds are a fixed set every tank holds, so each is read by name and none goes missing. */
export type Blooms = Record<AlgaeKind, AlgaeState>;

/**
 * A clutch: a stock of eggs, not individuals. Water harm, unmet upkeep and
 * predators thin `eggs`, a whole count; `development` fills toward 1 at its
 * species' pace, and the eggs left then hatch as fry. A livebearer's clutch is the brood its
 * mother carries, and dies with her.
 */
export interface Clutch {
  id: string;
  species: FishSpecies;
  eggs: number;
  development: number;
  motherId?: string;
  /** The parents that guard a laid clutch, who eat none of it; absent where its species leaves its eggs. */
  guardIds?: string[];
}

/**
 * Individual plant specimen in the tank.
 */
export interface Plant {
  /** Unique identifier */
  id: string;
  /** Plant species type */
  species: PlantSpecies;
  /**
   * Its energy budget. How full its unit is — its size, % of one grown unit of
   * its growth form: a patch, a specimen, a clump — is its structure over a
   * grown unit's (`sizeOf`), and growth tapers to nothing at 100.
   */
  budget: FloraState;
  /** Condition/health percentage (0-100, plant dies at 0) */
  condition: number;
  /** The plant whose offshoot this is; null for anything planted. */
  parentId: string | null;
  /** The founder's id, inherited by every offshoot, so a family outlives its founder. */
  familyId: string;
  /** Age in ticks (hours) in this tank. */
  age: number;
  /** Its offset on its species' assimilation ceiling, drawn once at birth within ±`VIGOUR_SPAN`. */
  vigour: number;
}

export interface Tank {
  /** Maximum water capacity in liters */
  capacity: number;
  /** Maximum hardscape items allowed (one per 1.89 L, max 8) */
  hardscapeSlots: number;
}

/** The stocks kept with the water, and the readings the equipment sets afresh each hour, which no transfer moves. */
export interface Resources extends KeptIn<'water'> {
  /** Colonisable area of the open surfaces (cm²): the glass, the floor or the bed's top, and the hardscape; the bed's grains and the filter media stand apart */
  surface: number;
  /** Total water flow from all equipment (L/h) */
  flow: number;
  /** PAR reaching the substrate in µmol/m²/s (0 when lights off) */
  light: number;
  /**
   * PAR at the substrate for each hour of the day, slot `tick % 24` rewritten
   * as each hour settles: the last 24 hours the tank was lit by.
   */
  lightByHour: number[];
  /** Air bubbled through the water, L/h: the air pump's, and what lifts an air-driven filter */
  airFlow: number;
}

export interface Environment {
  /** Room/ambient temperature in °C */
  roomTemperature: number;
  /** CO₂ in the room's air, ppm */
  roomCo2: number;
  /** Relative humidity of the room's air, % */
  roomHumidity: number;
  /** Tap water temperature in °C (for water changes and ATO) */
  tapWaterTemperature: number;
  /** Tap water carbonate hardness in dKH, for fills, water changes and top-offs */
  tapKh: number;
  /** Tap water general hardness in dGH, arriving wherever tap KH does */
  tapGh: number;
}

export interface Heater extends Powered {
  /** Currently heating (system-controlled each tick) */
  isOn: boolean;
  /** Target temperature in °C */
  targetTemperature: number;
  /** Heater power in watts (affects heating rate) */
  wattage: number;
}

export type LidType = 'none' | 'mesh' | 'full' | 'sealed';

export interface Lid {
  /** How much of the water's vapour it lets past */
  type: LidType;
}

export type AutoTopOff = Powered;

export interface Co2Generator extends Powered {
  /** Bubble rate in bubbles per second (0.5-5.0) */
  bubbleRate: number;
  /** Currently injecting CO2 (based on schedule when powered) */
  isOn: boolean;
  /** CO2 injection schedule (start hour + duration) */
  schedule: DailySchedule;
}

export interface Equipment {
  /** Heater is always present, `enabled` property controls if active */
  heater: Heater;
  /** Lid is always present, type selectable */
  lid: Lid;
  /** ATO is always present, disabled by default */
  ato: AutoTopOff;
  /** Filter for biological filtration and flow */
  filter: Filter;
  /** Powerhead for additional water circulation */
  powerhead: Powerhead;
  /** Substrate for bacteria colonization */
  substrate: Substrate;
  /** Hardscape items (rocks, driftwood, decorations) */
  hardscape: Hardscape;
  /** Light fixture with photoperiod schedule */
  light: Light;
  /** CO2 generator for planted tanks */
  co2Generator: Co2Generator;
  /** Air pump for aeration (air stones) */
  airPump: AirPump;
  /** Auto doser for scheduled fertilizer dosing */
  autoDoser: AutoDoser;
  /** Auto feeder for a scheduled daily ration */
  autoFeeder: AutoFeeder;
}

/**
 * Tracks which alert conditions are currently active.
 * Used to only fire alerts once when crossing thresholds. Each kind of bloom
 * has its own, set while its `bloomLevel` is past 1.
 */
export interface AlertState extends Record<AlgaeKind, boolean> {
  /** Water is below `WATER_LEVEL_STRESS_THRESHOLD` % of capacity */
  waterLevelCritical: boolean;
  /** Free NH₃ is above the tank's `alertLines` */
  highAmmonia: boolean;
  /** Nitrite is above the tank's `alertLines` */
  highNitrite: boolean;
  /** Nitrate is above the tank's `alertLines` */
  highNitrate: boolean;
  /** Oxygen is below `OXYGEN_EDGE` */
  lowOxygen: boolean;
  /** CO₂ is above the tank's `alertLines` */
  highCo2: boolean;
  /** A body lies in the tank, past `BODY_LINE` */
  deadBody: boolean;
}

/**
 * The version of what a tank is saved as. Bump it whenever the shape of
 * `SimulationState`, or what a number stored in it means, changes: a state saved
 * under another is refused, not migrated.
 */
export const STATE_VERSION = 43;

export interface SimulationState {
  /** Current simulation tick (1 tick = 1 hour) */
  tick: number;
  /** Tank physical properties (capacity and slots only) */
  tank: Tank;
  /** All resource values */
  resources: Resources;
  /** External environment conditions */
  environment: Environment;
  /** Tank equipment */
  equipment: Equipment;
  /** Plants in the tank */
  plants: Plant[];
  /** Fish in the tank */
  fish: Fish[];
  /** Colonies in the tank, one a species at most */
  colonies: Colony[];
  /** Clutches developing: eggs laid in the tank and broods their mothers carry */
  clutches: Clutch[];
  /** The tank's blooms, one of each kind */
  algae: Blooms;
  /** Seed and stream position every draw in this tank comes off. */
  rng: RngState;
  /** What has died here since its first day */
  deaths: Record<Mortal, Deaths>;
  /** In-memory log storage */
  logs: LogEntry[];
  /** Tracks active alert conditions for threshold-crossing detection */
  alertState: AlertState;
}
