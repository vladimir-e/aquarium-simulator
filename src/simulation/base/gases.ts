import { MG_PER_G, MW_CO2, MW_H2O, MW_O2 } from './chemistry.js';
import { KELVIN } from './kinetics.js';
import { SOLUTE_DIFFUSIVITY } from './film.js';

export const GASES = ['oxygen', 'co2'] as const;
export type Gas = (typeof GASES)[number];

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
export function calculateCo2Saturation(temperature: number, ppm: number): number {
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

const PASCALS_PER_ATMOSPHERE = 101325;
const LITRES_PER_M3 = 1000;

/** Pa of water vapour in balance with water this warm: Magnus's form, on Alduchov & Eskridge's (1996) fit. */
export function saturationVapourPressure(temperature: number): number {
  return 610.94 * Math.exp((17.625 * temperature) / (temperature + 243.04));
}

/** Grams of water a cubic metre of air carries at `pressure` Pa of vapour. */
export function vapourDensity(pressure: number, temperature: number): number {
  return ((pressure / PASCALS_PER_ATMOSPHERE) * MW_H2O * LITRES_PER_M3) / molarVolume(temperature);
}

const SECONDS_PER_HOUR = 3600;

/** CO₂ + H₂O → HCO₃⁻ + H⁺, /s, and CO₂ + OH⁻ → HCO₃⁻, L/(mol·s), at 25 °C (Johnson 1982). */
const CO2_HYDRATION = 0.037;
const CO2_HYDROXYLATION = 8500;

/** H₂O ⇌ H⁺ + OH⁻, and carbonic acid's two dissociations. */
const WATER_ION_PRODUCT = 1e-14;
const K_CARBONIC = 10 ** -6.35;
const K_BICARBONATE = 10 ** -10.33;

/**
 * How many times faster CO₂ crosses the surface film, moving at `velocity`
 * cm/h, for reacting on its way over: Hoover & Berkshire (1969), J. Geophys.
 * Res. 74:456. The hydroxide of water past pH 9 takes it inside the film,
 * which holds the gradient steep. In water a fish lives in it is a few percent
 * under a filter's flow, a fifth where the water barely stirs, and doubles the
 * crossing where it stands still.
 */
export function co2Enhancement(ph: number, velocity: number): number {
  const protons = 10 ** -ph;
  const reaction = SECONDS_PER_HOUR * (CO2_HYDRATION + (CO2_HYDROXYLATION * WATER_ION_PRODUCT) / protons);
  const tau = 1 + protons ** 2 / (K_CARBONIC * (K_BICARBONATE + protons));
  const film = SOLUTE_DIFFUSIVITY / velocity;
  const reach = film * Math.sqrt((reaction * tau) / SOLUTE_DIFFUSIVITY);
  return tau / (tau - 1 + Math.tanh(reach) / reach);
}
