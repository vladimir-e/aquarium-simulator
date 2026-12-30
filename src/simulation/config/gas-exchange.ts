/**
 * Gas exchange tunable configuration.
 */

import type { Film } from '../core/film.js';
import { OUTDOOR_CO2_PPM } from '../core/gases.js';

export interface GasExchangeConfig extends Film {
  /** CO2 in the room's air, ppm */
  airCo2: number;
  /** Litres of water a litre of pumped air brings to equilibrium, before the bubble fills */
  bubbleTransfer: number;
}

export const gasExchangeDefaults: GasExchangeConfig = {
  airCo2: OUTDOOR_CO2_PPM,
  // Film theory, k = D/δ, in half the film glass carries: a free surface moves
  // with the water under it. 1.4 cm/h of still water is what windless lakes and
  // unstirred tanks show, 14 cm/h well inside a rippling stream's 5–30.
  stillFilm: 0.05,
  briskFilm: 0.005,
  briskTurnover: 10,
  // A litre of air carries the oxygen 31 L of water holds in balance with it,
  // and a stone gives up some 2 % of it on the way up a tank and in breaking at
  // the top, the 3–6 % per metre of depth aeration works measure.
  bubbleTransfer: 0.6,
};

export interface GasExchangeConfigMeta {
  key: keyof GasExchangeConfig;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
}

export const gasExchangeConfigMeta: GasExchangeConfigMeta[] = [
  { key: 'airCo2', label: 'Room Air CO2', unit: 'ppm', min: 200, max: 5000, step: 20 },
  { key: 'stillFilm', label: 'Still Surface Film', unit: 'cm', min: 0.01, max: 0.5, step: 0.01 },
  { key: 'briskFilm', label: 'Brisk Surface Film', unit: 'cm', min: 0.001, max: 0.01, step: 0.001 },
  { key: 'briskTurnover', label: 'Brisk Turnover', unit: 'x/hr', min: 2, max: 20, step: 1 },
  { key: 'bubbleTransfer', label: 'Bubble Transfer', unit: 'L water/L air', min: 0, max: 3, step: 0.1 },
];
