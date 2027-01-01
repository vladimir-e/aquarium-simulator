/**
 * Gas exchange tunable configuration.
 */

import type { Film } from '../core/film.js';

export interface GasExchangeConfig extends Film {
  /** Litres of water a litre of pumped air brings to equilibrium, before the bubble fills */
  bubbleTransfer: number;
}

export const gasExchangeDefaults: GasExchangeConfig = {
  // Film theory, k = D/δ. Downing & Truesdale (1956, Zoologica 41:129) reckon an
  // aquarium nothing stirs at 1 cm/h, over the 0.2–0.5 of stagnant water for the
  // fish and the draughts, and measure 1–10 in water stirred slowly, its surface
  // slightly disturbed; at regular vortices, 10–50, no outlet leaves it.
  stillFilm: 0.072,
  briskFilm: 0.0072,
  // Set by hand: the turnover that stands for the top of that. What
  // overfeeding does turns on it: at 8 an overfed community lasts 31 days before
  // its first fish suffocates, at 10 it lasts 22 and at 15 it lasts 14; and the
  // full tank on its usual food falls to 4.2, 3.9 and 3.4 mg/L of oxygen, where
  // the first of its fish is harmed under 3.2.
  briskTurnover: 10,
  // A litre of air carries the oxygen 31 L of water holds in balance with it,
  // and a stone gives up some 2 % of it on the way up a tank and in breaking at
  // the top. Set by hand between the 0.3 of coarse bubbles in aeration works and
  // the 1.6 Downing & Truesdale reckon for a tank's stone at bubbles 2 mm across.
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
  { key: 'stillFilm', label: 'Still Surface Film', unit: 'cm', min: 0.01, max: 0.5, step: 0.01 },
  { key: 'briskFilm', label: 'Brisk Surface Film', unit: 'cm', min: 0.001, max: 0.01, step: 0.001 },
  { key: 'briskTurnover', label: 'Brisk Turnover', unit: 'x/hr', min: 2, max: 20, step: 1 },
  { key: 'bubbleTransfer', label: 'Bubble Transfer', unit: 'L water/L air', min: 0, max: 3, step: 0.1 },
];
