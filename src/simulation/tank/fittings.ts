/** What a tank is fitted with, and what it keeps of each: the devices, the bed and the scape. */

import type { DailySchedule } from '../core/schedule.js';
import type { KeptIn } from '../resources/index.js';

/** What every device that runs on power keeps of it. */
export interface Powered {
  /** Whether its keeper has it switched on */
  enabled: boolean;
  /** The tick its power comes back at, there only while it is cut: gone from the tank that tick opens on */
  outUntil?: number;
}

export interface Heater extends Powered {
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

export type FilterType = 'sponge' | 'hob' | 'canister' | 'sump';

export interface Filter extends Powered, KeptIn<'filter'> {
  /** Filter type determines flow and surface area */
  type: FilterType;
}

export type PowerheadFlowRate = 240 | 400 | 600 | 850;

export interface Powerhead extends Powered {
  /** Flow rate preset in GPH (gallons per hour) */
  flowRateGPH: PowerheadFlowRate;
}

export type SubstrateType = 'none' | 'sand' | 'gravel' | 'aqua_soil';

export interface Substrate extends KeptIn<'bed'> {
  /** Substrate type affects surface area and plant rooting */
  type: SubstrateType;
  nutrients: KeptIn<'bedNutrients'>;
}

export type HardscapeType = 'neutral_rock' | 'calcite_rock' | 'driftwood' | 'plastic_decoration';

export interface HardscapeItem {
  /** Unique ID for this item (for add/remove operations) */
  id: string;
  /** Type determines surface area and what the piece does to KH */
  type: HardscapeType;
  /** KH the piece's tannic acid can still neutralise, mg of CaCO3 — leaches out and never refills */
  tannins: number;
}

/** A piece as a keeper names it: what it is, not what is left in it. */
export type HardscapeItemSpec = Pick<HardscapeItem, 'id' | 'type'>;

export interface Hardscape {
  items: HardscapeItem[];
}

export interface Light extends Powered {
  /**
   * Rated PAR at the water surface directly beneath the fixture
   * (µmol/m²/s, 400–700 nm) — the figure manufacturers publish.
   */
  par: number;
  /** Photoperiod schedule (start hour + duration) */
  schedule: DailySchedule;
}

export interface Co2Generator extends Powered {
  /** Bubble rate in bubbles per second */
  bubbleRate: number;
  /** CO2 injection schedule (start hour + duration) */
  schedule: DailySchedule;
}

export type AirPump = Powered;

export interface AutoDoser extends Powered {
  /** Dose amount in milliliters */
  doseAmountMl: number;
  /** Hour of the day it doses at, 0–23. */
  startHour: number;
}

export interface AutoFeeder extends Powered {
  /** Grams of food each feeding drops. */
  amount: number;
  /** Hour of the day it feeds at, 0–23. */
  startHour: number;
}

/** All of it is always fitted: what runs on power is switched by its `enabled`. */
export interface Equipment {
  heater: Heater;
  lid: Lid;
  ato: AutoTopOff;
  filter: Filter;
  powerhead: Powerhead;
  substrate: Substrate;
  hardscape: Hardscape;
  light: Light;
  co2Generator: Co2Generator;
  airPump: AirPump;
  autoDoser: AutoDoser;
  autoFeeder: AutoFeeder;
}

/** Every device whose power can be cut. */
export type PoweredDevice = {
  [K in keyof Equipment]: Equipment[K] extends Powered ? K : never;
}[keyof Equipment];

/** Everything fitted to a tank that has settings of its own. The bed and the hardscape are built instead. */
export type DeviceId = Exclude<keyof Equipment, 'substrate' | 'hardscape'>;

/** What the engine keeps on a device as it runs, and no keeper sets. */
export type KeptByEngine = 'outUntil' | keyof KeptIn<'filter'>;

/** What a keeper can set on each device. */
export type DeviceSettings = { [D in DeviceId]: Omit<Equipment[D], KeptByEngine> };
