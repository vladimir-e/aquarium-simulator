import { bandThermal, type ThermalParams } from '../base/kinetics.js';

/** T_A of every flora, in kelvin: a doubling from 20 to 30 °C. */
const FLORA_ARRHENIUS_TEMP = 6160;

/** The thermal performance curve of a flora that lives in `band` °C. */
export const floraThermal = (band: readonly [number, number]): ThermalParams => bandThermal(FLORA_ARRHENIUS_TEMP, band);
