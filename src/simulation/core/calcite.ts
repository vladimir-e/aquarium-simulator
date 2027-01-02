/**
 * Calcite in the water: it dissolves into Ca²⁺ and carbonate, adding GH and KH
 * alike until the water is saturated with it, and past that comes back out as
 * scale, rock in the tank or not.
 */

import type { Resources } from '../state.js';
import { getDkh, getPpm } from '../resources/helpers.js';
import { carbonAt, carbonateKh, saturationOf, totalCarbon } from './carbonate.js';
import { CACO3_PER_DEGREE, MW_CACO3, MW_CO2 } from './chemistry.js';
import { risingRoot } from './kinetics.js';

/** mg of CaCO3 one calcite rock dissolves per hour at pH 7 in water holding none, and grows by at Ω 4 were it clean. */
// Bare calcite at pH 7 dissolves some 0.045 mg/cm² an hour far from saturation
// (Plummer et al. 1978, Am. J. Sci. 278:179), 18 mg off a rock's 400 cm².
export const CALCITE_DISSOLUTION_RATE = 20;

/** mg of CaCO3 a litre of water precipitates per hour at a saturation of 2 were its crystals clean, rising with the square of how far past 1 it stands. */
// Clean calcite grows in proportion to Ω − 1, some 0.14 g/m² an hour per unit
// (Inskeep & Bloom 1985, Geochim. Cosmochim. Acta 49:2165). A tank has 0.02 m² a
// litre of glass and leaves to start it on, and starts it on more the further past
// saturation it stands, so the square is a smooth shape chosen for both. It meets
// that law at Ω 10, on 1 % of the surface, set by hand.
export const CALCITE_PRECIPITATION_RATE = 0.003;

/** Share of a clean crystal's growth that calcite reaches in tank water, 0–1. */
// Dissolved organics, phosphate and magnesium sit on a crystal's growth sites. At
// Ω 4.5 half its growth is left on 0.5 mg/L of the strongest natural organics and
// almost none on 5 (Hoch et al. 2000, Geochim. Cosmochim. Acta 64:61), 6–70 % over
// three kinds at Ω 5.3 (Lin et al. 2005, Environ. Sci. Technol. 39:6420). Chosen by
// hand under that, for the few mg/L and the ppm of phosphate a tank holds, rock and
// scale alike.
export const CALCITE_GROWTH_SHARE = 0.03;

export type CalciteWater = Pick<Resources, 'co2' | 'kh' | 'gh' | 'water'>;

export interface CalciteHour {
  /** mg of CaCO3 dissolved, net of what precipitates: each lands twice, as GH from the calcium and KH from the carbonate. */
  dissolved: number;
  /** mg of CaCO3 the acid given up beside it neutralises. */
  acid: number;
}

/** mg of CO₂ in the carbonate of a mg of calcite. */
export const CO2_PER_CALCITE = MW_CO2 / MW_CACO3;

const PH_RANGE = [0, 14] as const;

/** Plummer et al.'s (1978) forward rate constants at 25 °C, for the protons and for the water alone: cm/s, and mmol/cm²/s. */
const PROTON_ATTACK = 0.0513;
const WATER_ATTACK = 1.19e-7;

const calciteAttack = (ph: number): number => PROTON_ATTACK * 10 ** -ph + WATER_ATTACK;

/**
 * mg of CaCO3 the hour dissolves at this pH and saturation Ω, falling through
 * nothing at Ω = 1. A rock trades with the water in proportion to 1 − √Ω
 * (Sjöberg 1976, Geochim. Cosmochim. Acta 40:441): short of saturation faster
 * in acid, though all but flat above pH 6; past it at its growth share. The
 * water also drops its own, on what crystals it has started: at the square of
 * Ω − 1, so it creeps where water stands a few times past and runs where a
 * bloom has lifted it far.
 */
export function calciteDissolved(rocks: number, water: number, ph: number, saturation: number): number {
  const rock = rocks * CALCITE_DISSOLUTION_RATE * (1 - Math.sqrt(saturation));
  if (saturation <= 1) return (rock * calciteAttack(ph)) / calciteAttack(7);
  return CALCITE_GROWTH_SHARE * (rock - water * CALCITE_PRECIPITATION_RATE * (saturation - 1) ** 2);
}

/**
 * What the water's calcite does to it over an hour, over this many rocks and
 * beside an acid that gives up `acidAt` mg of CaCO3 of its protons at the pH the
 * hour ends on. Both are read at the water the hour ends on, so neither runs past
 * where it would come to rest. The carbon stays in the water: calcite brings a
 * carbonate for the two equivalents of KH it moves, and acid brings none.
 * `acidAt` may not fall as the pH rises, or the two could meet more than once.
 *
 * So each pH the hour could end at takes one amount of calcite to get there.
 * The more calcite the water has taken the higher its saturation, its calcium
 * and carbonate both up, and the less dissolves: the two meet once.
 */
export function calciteHour({ co2, kh, gh, water }: CalciteWater, rocks: number, acidAt: (ph: number) => number): CalciteHour {
  if (water <= 0) return { dissolved: 0, acid: 0 };
  const carbon = totalCarbon(co2, getDkh(kh, water));
  const degree = water * CACO3_PER_DEGREE;

  const endingAt = (ph: number): CalciteHour & { taken: number } => {
    const acid = acidAt(ph);
    const uncarbonated = carbonateKh(0, ph);
    const perCarbon = carbonateKh(carbonAt(1, ph).co2, ph) - uncarbonated;
    const taken =
      (degree * (uncarbonated + perCarbon * carbon) - kh + acid) / (1 - CACO3_PER_DEGREE * perCarbon * CO2_PER_CALCITE);
    const { carbonate } = carbonAt(Math.max(0, carbon + getPpm(taken * CO2_PER_CALCITE, water)), ph);
    const hardness = Math.max(0, getPpm(gh + taken, water));
    const saturation = saturationOf(carbonate, hardness, getPpm(kh + taken - acid, water));
    return { dissolved: calciteDissolved(rocks, water, ph, saturation), acid, taken };
  };

  const end = risingRoot((ph) => {
    const { taken, dissolved } = endingAt(ph);
    return taken - dissolved;
  }, ...PH_RANGE);
  const { dissolved, acid } = endingAt(end);
  return { dissolved, acid };
}
