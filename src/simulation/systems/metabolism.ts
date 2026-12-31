/**
 * Metabolism: each hour every gut digests and every energy budget runs on
 * what it digested at its species' pace. Of what the budget takes, feces leave
 * at the meal's composition, reserve builds at the fish's, and the rest is the
 * meal's excess; the excess and every gram burned leave through the gills and
 * the breath (`excrete`, `burn`).
 */

import type { Fish, Resources } from '../state.js';
import type { LivestockConfig, ToxinVector } from '../config/livestock.js';
import { C_TO_CO2_MASS_RATIO, C_TO_O2_MASS_RATIO, MG_PER_G, O2_PER_RESERVE_BURNED } from '../core/chemistry.js';
import { WASTE_NUTRIENTS, type MineralVector } from '../config/nutrients.js';
import { hourlyDraw } from '../core/kinetics.js';
import { addOrganics, portion, scaleOrganics, sumOrganics, type Organics } from '../core/organics.js';
import { sum } from '../core/sum.js';
import { FISH_SPECIES_DATA, speciesPace } from '../livestock/species.js';
import { fishHardiness, toxinEFolds } from '../livestock/tolerance.js';
import { drawBroodBuffer, stepDeb, type DebFluxes, type DebParams, type DebState } from './deb.js';
import { NO_STRESS, oxygenPace, totalBurned, type DebStress } from './reserve.js';
import { FISH_COMPOSITION, fishParams } from './fish-body.js';
import { digest, energyYield, reserveYield, type Pace } from './digestion.js';
import { ammoniaIn } from './ammonia.js';

type Loaded = Pick<Fish, 'species' | 'hardinessOffset' | 'load'>;

/**
 * DEBtox's assimilation mode for an animal carrying `load`: every toxin's
 * e-folds past its own edge, summed, lower its assimilation ceiling by
 * hyperbolic inhibition at `loadAssimilationSeverity`.
 */
export function loadStress(
  load: ToxinVector,
  hardiness: number,
  config: LivestockConfig,
  ownEdges?: Partial<ToxinVector>
): DebStress {
  const folds = sum(Object.values(toxinEFolds(load, hardiness, ownEdges)));
  return { ...NO_STRESS, assimilation: 1 / (1 + config.loadAssimilationSeverity * folds) };
}

/** The pace a fish runs at in this water, `saturation` the O2 it holds saturated. */
export function fishPace(
  fish: Loaded,
  water: Pick<Resources, 'temperature' | 'oxygen'>,
  saturation: number,
  config: LivestockConfig
): Pace {
  return {
    ...speciesPace(fish.species, water.temperature),
    omega: oxygenPace(water.oxygen, saturation, config.oxygenHalfSaturation),
    stress: loadStress(fish.load, fishHardiness(fish), config, FISH_SPECIES_DATA[fish.species].toxinEdges),
  };
}

/** What an animal's burn or excretion leaves in and takes from the water, all in mg. */
export interface Release {
  ammonia: number;
  minerals: MineralVector;
  oxygen: number;
  co2: number;
}

function release(released: Organics, oxygen: number): Release {
  return {
    ammonia: ammoniaIn(released),
    minerals: Object.fromEntries(WASTE_NUTRIENTS.map((n) => [n, released.nutrients[n]])) as MineralVector,
    oxygen,
    co2: released.carbon * MG_PER_G * C_TO_CO2_MASS_RATIO,
  };
}

export function burn(grams: number, body: Organics): Release {
  return release(portion(body, grams), grams * MG_PER_G * O2_PER_RESERVE_BURNED);
}

/** What a meal's excess releases as it is assimilated, its carbon respired as carbohydrate's. */
export function excrete(excess: Organics): Release {
  return release(excess, excess.carbon * MG_PER_G * C_TO_O2_MASS_RATIO);
}

/** One animal's hour of budget on what its gut digests, before it eats. */
export interface BudgetHour {
  /** Its gut digested and handed back what the budget left. */
  gut: Organics;
  budget: DebState;
  digested: Organics;
  feces: Organics;
  excreted: Organics;
  fluxes: DebFluxes;
}

/** An hour of an animal's budget, fish or colony, `healing` the grams of repair it asks of its reserve. */
export function budgetHour(
  gut: Organics,
  budget: DebState,
  p: DebParams,
  pace: Pace,
  healing: number,
  config: LivestockConfig
): BudgetHour {
  const digested = digest(gut, pace.supply, config);
  const { state, fluxes } = stepDeb(budget, p, {
    fromGut: digested.grams,
    reserveYield: reserveYield(digested, p),
    energyYield: energyYield(digested, p),
    ...pace,
    healing,
  });
  const taken = portion(digested, digested.grams - fluxes.returned);
  const feces = portion(digested, fluxes.feces);
  return {
    gut: addOrganics(gut, scaleOrganics(taken, -1)),
    budget: state,
    digested,
    feces,
    excreted: sumOrganics(
      taken,
      scaleOrganics(feces, -1),
      scaleOrganics(portion(FISH_COMPOSITION, fluxes.assimilated), -1)
    ),
    fluxes,
  };
}

/** One fish's hour of budget, before it eats and before its health moves. */
export interface FishHour extends Pick<BudgetHour, 'digested' | 'feces' | 'excreted' | 'fluxes'> {
  /** Its gut digested and handed back what the budget left, its budget stepped, its age and survival moved on. */
  fish: Fish;
  pace: Pace;
  /** Grams burned: its budget's, and what its brood buffer turned over. */
  burned: number;
}

/** Rate, per hour at 20 °C, a fish burns the brood buffer it has not spent at. */
export const bufferTurnover = ({ species, sex }: Pick<Fish, 'species' | 'sex'>, config: LivestockConfig): number =>
  (sex === 'female' ? FISH_SPECIES_DATA[species].breeding.roeTurnover : undefined) ?? config[`${sex}BufferTurnover`];

/** An hour of one fish's budget on what its gut digests, `healing` the grams of repair it asks of its reserve. */
export function liveHour(fish: Fish, pace: Pace, healing: number, config: LivestockConfig): FishHour {
  const { gut, budget, ...hour } = budgetHour(fish.gut, fish.budget, fishParams(fish), pace, healing, config);
  const turned = budget.broodBuffer * hourlyDraw(bufferTurnover(fish, config) * pace.tau * pace.omega);
  return {
    ...hour,
    fish: {
      ...fish,
      gut,
      budget: drawBroodBuffer(budget, turned).state,
      age: fish.age + 1,
      survival: fish.survival * Math.exp(-fish.budget.hazard),
    },
    pace,
    burned: totalBurned(hour.fluxes) + turned,
  };
}

export interface MetabolismResult {
  hours: FishHour[];
  feces: Organics;
  excreted: Organics;
  /** Grams of organics burned. */
  burned: number;
}

/** One hour of every fish's budget, each on what its gut held coming into the hour. */
export function processMetabolism(
  fish: readonly Fish[],
  paces: readonly Pace[],
  healing: readonly number[],
  config: LivestockConfig
): MetabolismResult {
  const hours = fish.map((f, i) => liveHour(f, paces[i], healing[i], config));
  return {
    hours,
    feces: sumOrganics(...hours.map((hour) => hour.feces)),
    excreted: sumOrganics(...hours.map((hour) => hour.excreted)),
    burned: sum(hours.map((hour) => hour.burned)),
  };
}
