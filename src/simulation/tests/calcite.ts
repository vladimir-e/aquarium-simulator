import type { CalciteHour } from '../base/calcite.js';
import { freeCo2, totalCarbon, type CalciteWater } from '../base/carbonate.js';
import { MW_CACO3, MW_CO2 } from '../base/chemistry.js';
import { getDkh, getGhMass, getKhMass, getPpm } from '../tank/resources/index.js';

/** L of the water these tests work in. */
export const WATER = 100;

export const waterOf = (dkh: number, dgh = Math.max(0, dkh), co2 = 4): CalciteWater => ({
  co2,
  kh: getKhMass(dkh, WATER),
  gh: getGhMass(dgh, WATER),
  water: WATER,
});

/** The water the hour leaves, its carbon all still in it. */
export function after(water: CalciteWater, { dissolved, acid }: CalciteHour): CalciteWater {
  const kh = water.kh + dissolved - acid;
  const carbon = totalCarbon(water.co2, getDkh(water.kh, WATER)) + getPpm((dissolved * MW_CO2) / MW_CACO3, WATER);
  return { ...water, kh, gh: water.gh + dissolved, co2: freeCo2(carbon, getDkh(kh, WATER)) };
}

/** So many of those hours under air that holds the CO₂ where it stands. */
export function left(water: CalciteWater, hourOf: (water: CalciteWater) => CalciteHour, hours: number): CalciteWater {
  let now = water;
  for (let hour = 0; hour < hours; hour++) now = { ...after(now, hourOf(now)), co2: water.co2 };
  return now;
}
