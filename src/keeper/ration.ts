import { dayOfFood, foodRecipe, totalFishMass, type SimulationState, type TunableConfig } from '../simulation/index.js';
import type { Chore } from './schedule.js';

type Tank = Pick<SimulationState, 'fish' | 'resources' | 'equipment'>;

/** °C the water stands at, or its heater is bringing it back to after a change. */
const heldAt = ({ resources: { temperature }, equipment: { heater } }: Tank): number =>
  heater.enabled ? Math.max(temperature, heater.targetTemperature) : temperature;

/** Grams of food a day's appetite of these fish comes to: what a careful keeper finds eaten, and no more. */
export function dayRation(tank: Tank, config: TunableConfig): number {
  const [food, temperature] = [foodRecipe(config), heldAt(tank)];
  return tank.fish.reduce((grams, fish) => grams + dayOfFood(fish, temperature, food), 0);
}

/**
 * Day's rations in the pinch a keeper feeds by eye. Told to feed what is gone in a
 * few minutes they judge by appetite, and overshoot it: neons of 0.27 g in a trial
 * meant to keep them well got 3–4 % of their weight in flake a day (Kasprzak et al.,
 * Animals 11:3520, 2021) and take up 1.3 here; a grown zebrafish is given 5
 * (Licitra et al., Biology 13:209, 2024), where its budget takes up some 3. The
 * presets are healthy on this number: at 3 the overcrowded one is short of oxygen.
 */
export const RATIONS_PER_PINCH = 2;

type Weighed = Exclude<Extract<Chore, { type: 'feed' }>, { amount: number }>;

/** How much a feed weighed off the fish asks for, in its own measure: pinches, rations or a share of their weight. */
export const askedOf = (chore: Weighed): number =>
  'pinches' in chore ? chore.pinches : 'rations' in chore ? chore.rations : chore.shareOfStock;

/** Grams of food a feeding puts in a tank of these fish. */
export function foodIn(chore: Extract<Chore, { type: 'feed' }>, tank: Tank, config: TunableConfig): number {
  if ('amount' in chore) return chore.amount;
  if ('shareOfStock' in chore) return chore.shareOfStock * totalFishMass(tank.fish);
  return ('pinches' in chore ? RATIONS_PER_PINCH * chore.pinches : chore.rations) * dayRation(tank, config);
}
