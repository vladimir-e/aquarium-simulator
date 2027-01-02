/**
 * The tank's conditions: what its slow stocks and its equipment make of it at
 * its hour — the light, the current, the surface there is to live on, what the
 * water holds of the air. They are read off the tank as the hour opens and
 * stand for the whole of it. Nothing writes one and no tank stores one.
 *
 * What turns on a stock that turns over within the hour is none of these: pH,
 * and the share of ammonia that stands free at it, follow the CO₂.
 */

import type { SimulationState } from './state.js';
import { getHourOfDay } from './core/clock.js';
import { calculateTankHeight } from './core/geometry.js';
import { ALGAE, bloomLight, habitatMean, lightLoss, mapKinds, placeGains, type BloomLight, type LightLoss } from './algae/index.js';
import type { AlgaeKind } from './tank/species.js';
import { getAirPumpFlow, getAirPumpOutput } from './equipment/air-pump.js';
import { filterFlow, isFilterAirDriven } from './equipment/filter.js';
import { dailyLightIntegral, getLightOutput, lampOutput, parAtFloor, scheduledLightByHour } from './equipment/light.js';
import { isPowered } from './equipment/power.js';
import { getPowerheadFlow } from './equipment/powerhead.js';
import { calculateSurface } from './equipment/surface.js';
import { readPlantLight, type FloorLight, type PlantLight } from './plants/canopy.js';
import { gasSaturation, type Gas } from './systems/gas-exchange.js';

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

type Lit = Pick<SimulationState, 'tick' | 'tank' | 'equipment' | 'algae'>;

/** What the lamp gives at the tank's hour. */
export interface LampLight {
  /** At the floor, under no leaf. */
  par: number;
  loss: LightLoss;
}

export function lampLight(state: Lit): LampLight {
  const loss = lightLoss(state);
  return { par: parAtFloor(getLightOutput(state.equipment.light, getHourOfDay(state)), state.tank.capacity, loss.extinction), loss };
}

/** PAR at the floor under no leaf, at the tank's hour: none with the lamp off. */
export const floorPar = (state: Lit): number => lampLight(state).par;

/** The light history of a tank that has run its fixture's schedule all along, through its water as it stands. */
export const scheduledLightHistory = (state: Omit<Lit, 'tick'>): number[] =>
  scheduledLightByHour(state.equipment.light, calculateTankHeight(state.tank.capacity), lightLoss(state).extinction);

function tankLight(state: SimulationState, { par, loss }: LampLight): TankLight {
  const floor = { par, dailyLight: dailyLightIntegral(state.lightByHour) };
  const gains = placeGains(state, loss);
  return {
    floor,
    lamp: parAtFloor(lampOutput(state.equipment.light), state.tank.capacity, loss.extinction),
    loss,
    plants: readPlantLight(state, floor, loss),
    blooms: mapKinds((kind) => bloomLight(floor, habitatMean(ALGAE[kind].habitat, state, gains), ALGAE[kind])),
  };
}

function circulation({ tank, equipment: { filter, powerhead, airPump } }: SimulationState): number {
  return (
    filterFlow(filter, tank.capacity) +
    (isPowered(powerhead) ? getPowerheadFlow(powerhead.flowRateGPH) : 0) +
    (isPowered(airPump) ? getAirPumpFlow(tank.capacity) : 0)
  );
}

function bubbling({ tank, equipment: { airPump, filter } }: SimulationState): number {
  const pumps = [isPowered(airPump), isPowered(filter) && isFilterAirDriven(filter.type)].filter(Boolean).length;
  return pumps * getAirPumpOutput(tank.capacity);
}

/** A tank's conditions under this light from its lamp. */
export function conditionsUnder(lamp: LampLight, state: SimulationState): Conditions {
  return {
    surface: calculateSurface(state),
    flow: circulation(state),
    airFlow: bubbling(state),
    saturation: gasSaturation(state.resources.temperature, state.environment.roomCo2),
    light: tankLight(state, lamp),
  };
}

/** A tank's conditions as it stands. */
export const tankConditions = (state: SimulationState): Conditions => conditionsUnder(lampLight(state), state);
