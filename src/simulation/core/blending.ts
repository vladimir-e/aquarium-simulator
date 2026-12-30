import type { Environment, Resources } from '../state.js';
import { getDkh, getGhMass, getKhMass } from '../resources/helpers.js';
import { boundCarbon, freeCo2 } from './carbonate.js';
import { calculateCo2Saturation, calculateO2Saturation } from './gases.js';

/**
 * The volume-weighted mean of a temperature or a concentration two waters
 * bring together, so the blend holds the heat or the mass both held.
 */
export function blend(existing: number, existingVolume: number, added: number, addedVolume: number): number {
  const total = existingVolume + addedVolume;
  return total > 0 ? (existing * existingVolume + added * addedVolume) / total : existing;
}

/** What tap water changes in the water it is poured into. */
export const BLENDED = ['water', 'temperature', 'oxygen', 'co2', 'kh', 'gh'] as const satisfies readonly (keyof Resources)[];

type Blended = Pick<Resources, (typeof BLENDED)[number]>;

/**
 * The tank's water with `litres` from the tap in it: at the tap's temperature
 * and hardness, its gases in balance with the room's air there. Bicarbonate
 * comes with the tap's KH, so the CO₂ is what the carbon of both leaves free.
 */
export function addTapWater(held: Readonly<Blended>, environment: Readonly<Environment>, litres: number): Blended {
  const { tapWaterTemperature, roomCo2, tapKh, tapGh } = environment;
  const mix = (existing: number, added: number): number => blend(existing, held.water, added, litres);
  const carbon = (co2: number, dkh: number): number => co2 + boundCarbon(co2, dkh);

  const water = held.water + litres;
  const kh = held.kh + getKhMass(tapKh, litres);
  return {
    water,
    temperature: mix(held.temperature, tapWaterTemperature),
    oxygen: mix(held.oxygen, calculateO2Saturation(tapWaterTemperature)),
    co2: freeCo2(
      mix(carbon(held.co2, getDkh(held.kh, held.water)), carbon(calculateCo2Saturation(tapWaterTemperature, roomCo2), tapKh)),
      getDkh(kh, water)
    ),
    kh,
    gh: held.gh + getGhMass(tapGh, litres),
  };
}
