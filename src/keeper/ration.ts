import { dayOfFood, foodRecipe, totalFishMass, type SimulationState, type TunableConfig } from '../simulation/index.js';
import type { Chore } from './schedule.js';

type Tank = Pick<SimulationState, 'fish' | 'resources' | 'equipment'>;

/** °C the water stands at, or its heater is bringing it back to after a change. */
const heldAt = ({ resources: { temperature }, equipment: { heater } }: Tank): number =>
  heater.enabled ? Math.max(temperature, heater.targetTemperature) : temperature;

/** Grams of food a day's appetite of these fish comes to: what a keeper finds eaten, and no more. */
export function dayRation(tank: Tank, config: TunableConfig): number {
  const [food, temperature] = [foodRecipe(config), heldAt(tank)];
  return tank.fish.reduce((grams, fish) => grams + dayOfFood(fish, temperature, food), 0);
}

/** Grams of food a feeding puts in a tank of these fish. */
export function foodIn(chore: Extract<Chore, { type: 'feed' }>, tank: Tank, config: TunableConfig): number {
  if ('amount' in chore) return chore.amount;
  return 'rations' in chore ? chore.rations * dayRation(tank, config) : chore.shareOfStock * totalFishMass(tank.fish);
}
