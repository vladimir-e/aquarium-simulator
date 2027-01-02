/** Reads a tank's conditions off it, at its hour. */

import type { SimulationState } from '../tank/state.js';
import { getHourOfDay } from '../base/clock.js';
import { calculateTankHeight } from '../base/geometry.js';
import { ALGAE, bloomLight, habitatMean, lightLoss, mapKinds, placeGains } from '../flora/algae/index.js';
import type { Conditions, LightLoss, TankLight } from '../tank/conditions.js';
import { getAirPumpFlow, getAirPumpOutput } from '../equipment/air-pump.js';
import { filterFlow, isFilterAirDriven } from '../equipment/filter.js';
import { dailyLightIntegral, getLightOutput, lampOutput, parAtFloor, scheduledLightByHour } from '../equipment/light.js';
import { isPowered } from '../equipment/power.js';
import { getPowerheadFlow } from '../equipment/powerhead.js';
import { calculateSurface } from '../equipment/surface.js';
import { readPlantLight } from '../flora/plants/canopy.js';
import { gasSaturation } from '../water/gas-exchange.js';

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
