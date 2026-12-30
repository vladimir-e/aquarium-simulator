import { MG_PER_G, MW_CO2, MW_O2 } from './chemistry.js';
import { KELVIN } from './kinetics.js';

/** CO₂ outdoors, ppm of an atmosphere. */
export const OUTDOOR_CO2_PPM = 420;

/** CO₂'s Henry constant at 25 °C, mol/L per atmosphere, and the van 't Hoff temperature it falls with warmth on, K (Sander 2015). */
const CO2_HENRY = 0.034;
const CO2_HENRY_TEMPERATURE = 2400;
const HENRY_REFERENCE = 25 + KELVIN;

/** L·atm/(mol·K) */
const GAS_CONSTANT = 0.082057;

/** Share of dry air that is O₂. */
const AIR_OXYGEN = 0.2095;

/** Litres a mole of gas fills at one atmosphere. */
const molarVolume = (temperature: number): number => GAS_CONSTANT * (temperature + KELVIN);

const co2Henry = (temperature: number): number =>
  CO2_HENRY * Math.exp(CO2_HENRY_TEMPERATURE * (1 / (temperature + KELVIN) - 1 / HENRY_REFERENCE));

/** mg/L of O₂ fresh water holds under moist air at one atmosphere: Benson & Krause (1984), the fit Standard Methods tabulates. */
export function calculateO2Saturation(temperature: number): number {
  const t = temperature + KELVIN;
  return Math.exp(-139.34411 + 1.575701e5 / t - 6.642308e7 / t ** 2 + 1.2438e10 / t ** 3 - 8.621949e11 / t ** 4);
}

/** mg/L of CO₂ water holds under air carrying `ppm` of it, by Henry's law. */
export function calculateCo2Saturation(temperature: number, ppm = OUTDOOR_CO2_PPM): number {
  return co2Henry(temperature) * ppm * 1e-6 * MW_CO2 * MG_PER_G;
}

/** Litres of water whose O₂ a litre of air holds in balance with it. */
export function o2PerLitreOfAir(temperature: number): number {
  return (AIR_OXYGEN * MW_O2 * MG_PER_G) / molarVolume(temperature) / calculateO2Saturation(temperature);
}

/** The same for CO₂, whatever the air carries of it: far less, for how much more of it water holds. */
export function co2PerLitreOfAir(temperature: number): number {
  return 1 / (co2Henry(temperature) * molarVolume(temperature));
}
