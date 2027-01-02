/**
 * The tank's conditions: what its slow stocks and its equipment make of it at
 * its hour — the light, the current, the surface there is to live on, what the
 * water holds of the air. They are read off the tank as the hour opens and
 * stand for the whole of it. Nothing writes one and no tank stores one.
 *
 * What turns on a stock that turns over within the hour is none of these: pH,
 * and the share of ammonia that stands free at it, follow the CO₂.
 */

import type { Gas } from '../core/gases.js';
import type { AlgaeKind } from './species.js';

/** The light at the floor, under no leaf. */
export interface FloorLight {
  /** PAR, µmol/m²/s: 0 with the lamp off. */
  par: number;
  /** The last 24 hours of it, mol/m²/d. */
  dailyLight: number;
}

export interface BloomLightLoss {
  /** What it adds to the water's extinction, per cm. */
  extinction: number;
  /** The share of a lit surface's light its coat takes, 0–1. */
  coat: number;
}

/** What the tank's water and its blooms take from the light, as they stand. */
export interface LightLoss {
  /** The water's extinction, per cm: its own, and what the blooms suspended in it add. */
  extinction: number;
  /** The share of a leaf's light the blooms coating it let through. */
  leafPass: number;
  blooms: Record<AlgaeKind, BloomLightLoss>;
}

/**
 * The share of the lamp's light each taker lets through to a plant's mean leaf;
 * their product is the leaf's share of the lamp.
 */
export interface LightPath {
  water: number;
  /** Past 1 where its own crown, sparser than a full unit's, shades its leaf less than the care sheet assumes. */
  canopy: number;
  blooms: Record<AlgaeKind, number>;
}

/** Light at a plant's height over the PAR at the substrate. */
export interface CanopyLight {
  /** At its mean leaf: what it fixes carbon on. */
  leaf: number;
  /** At the top of its crown: what burns it. */
  top: number;
  path: LightPath;
}

/** The light one plant stands in, at its own height. */
export interface PlantLight extends CanopyLight {
  /** PAR at its mean leaf, µmol/m²/s. */
  par: number;
  /** PAR at the top of its crown, what the light-high stressor reads. */
  crownPar: number;
  /** The day's light at its mean leaf, mol/m²/d. */
  dailyLight: number;
  /** That day's light over the day its species is rated to live on. */
  needShare: number;
  /** The day's light at the substrate that leaves its leaf on the species edge. */
  substrateEdge: number;
  heightCm: number;
}

/** The light a bloom lives in: the mean over its habitat. */
export interface BloomLight {
  /** µmol/m²/s. */
  par: number;
  /** mol/m²/d. */
  dailyLight: number;
  /** That day's light over the day its kind is rated to live on. */
  needShare: number;
}

/** The light in the tank, from the lamp down to every leaf. */
export interface TankLight {
  /** At the floor, under no leaf. */
  floor: FloorLight;
  /** PAR there while the lamp burns, whatever the hour. */
  lamp: number;
  /** What the water and the blooms take from it on the way down. */
  loss: LightLoss;
  /** At each plant's height, by the plant's id. */
  plants: Record<string, PlantLight>;
  /** Over each bloom's habitat. */
  blooms: Record<AlgaeKind, BloomLight>;
}

export interface Conditions {
  /** Colonisable cm² of the open surfaces: the glass, the floor or the bed's top, and the hardscape; the bed's grains and the filter media stand apart. */
  surface: number;
  /**
   * L/h moving through the tank: the filter, the powerhead and the uplift of the air pump's bubbles, whichever run.
   * The filter's part is at the debris the hour opens on; what its media pass is read off the tank mid-hour.
   */
  flow: number;
  /** L/h of air bubbling through the water: a pump for the stone and another to lift an air-driven filter, whichever run. */
  airFlow: number;
  /** mg/L of each gas the water holds in balance with the room's air. */
  saturation: Record<Gas, number>;
  light: TankLight;
}
