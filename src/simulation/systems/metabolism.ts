/**
 * Metabolism: each hour every gut digests and every energy budget runs on
 * what it digested at its species' pace. Of what the budget takes, feces leave
 * at the meal's composition, reserve builds at the fish's, and the rest is the
 * meal's excess; the excess and every gram burned leave through the gills and
 * the breath (`excrete`, `burn`).
 */

import type { Conditions } from '../conditions.js';
import type { Fish, SimulationState } from '../state.js';
import type { ToxinVector } from '../livestock/toxins.js';
import { WASTE_NUTRIENTS, type MineralVector } from '../core/nutrients.js';
import { C_TO_CO2_MASS_RATIO, C_TO_O2_MASS_RATIO, MG_PER_G, O2_PER_RESERVE_BURNED } from '../core/chemistry.js';
import { hourlyDraw } from '../core/kinetics.js';
import { addOrganics, portion, scaleOrganics, sumOrganics, type Organics } from '../core/organics.js';
import { sum } from '../core/sum.js';
import { FISH_SPECIES_DATA, speciesPace } from '../livestock/species.js';
import type { FishSex } from '../tank/species.js';
import { fishHardiness, toxinEFolds } from '../livestock/tolerance.js';
import { drawBroodBuffer, stepDeb, type DebFluxes, type DebHour, type DebParams, type DebState } from './deb.js';
import { NO_STRESS, oxygenPace, totalBurned, type DebStress } from './reserve.js';
import { FISH_COMPOSITION, fishParams } from './fish-body.js';
import { digest, energyYield, reserveYield, type OpenPace, type Pace } from './digestion.js';
import { ammoniaIn } from './ammonia.js';

/** Dissolved O2 (mg/L) at which an animal's oxygen pace ω, the share of its metabolism it runs, is half what saturated water gives. */
// A fish regulates its uptake until the water falls past its critical oxygen
// tension, which for warm-water teleosts sits around 1–2 mg/L; half its
// saturated pace at 1.0 puts the taper across that band.
export const ANIMAL_OXYGEN_HALF_SATURATION = 1.0;

/** How hard an animal's load, in e-folds past its own edges summed, lowers its assimilation ceiling. */
// Tune's: at one e-fold past its edge a fish eats a third less.
export const LOAD_ASSIMILATION_SEVERITY = 0.5;

/** First-order rate, per hour at 20 °C, a fish burns the brood buffer it has not spent at: a male on courtship and gametes, a female on the eggs she resorbs. */
export const BUFFER_TURNOVER: Record<FishSex, number> = {
  // A male holds about a week of the buffer he fills: enough to father a
  // livebearer's month-long brood at a fifth of its cost.
  male: 0.006,
  // Hand-set. Ripe eggs keep for months where milt keeps for days: at a male's
  // rate no egg-layer ever gathers a clutch, at this one an unmated neon holds
  // about three.
  female: 0.0003,
};

type Loaded = Pick<Fish, 'species' | 'hardinessOffset' | 'load'>;

/**
 * DEBtox's assimilation mode for an animal carrying `load`: every toxin's
 * e-folds past its own edge, summed, lower its assimilation ceiling by
 * hyperbolic inhibition at `LOAD_ASSIMILATION_SEVERITY`.
 */
export function loadStress(load: ToxinVector, hardiness: number, ownEdges?: Partial<ToxinVector>): DebStress {
  const folds = sum(Object.values(toxinEFolds(load, hardiness, ownEdges)));
  return { ...NO_STRESS, assimilation: 1 / (1 + LOAD_ASSIMILATION_SEVERITY * folds) };
}

/** ω, the pace every animal runs at on `oxygen` mg/L, in water that holds `saturation` of it. */
export const animalOxygenPace = (oxygen: number, saturation: number): number =>
  oxygenPace(oxygen, saturation, ANIMAL_OXYGEN_HALF_SATURATION);

/** The pace a fish runs at in water this warm, before its oxygen. */
export function fishPace(fish: Loaded, temperature: number): OpenPace {
  return {
    ...speciesPace(fish.species, temperature),
    stress: loadStress(fish.load, fishHardiness(fish), FISH_SPECIES_DATA[fish.species].toxinEdges),
  };
}

/** The pace it runs at in a tank as it stands. */
export const fishPaceIn = (
  fish: Loaded,
  { resources: { temperature, oxygen } }: Pick<SimulationState, 'resources'>,
  { saturation }: Pick<Conditions, 'saturation'>
): Pace => ({ ...fishPace(fish, temperature), omega: animalOxygenPace(oxygen, saturation.oxygen) });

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
  feces: Organics;
  excreted: Organics;
  fluxes: DebFluxes;
}

/** An animal's hour of budget, fish or colony, up to the ω it runs on: its gut digested. */
export interface OpenBudget {
  gut: Organics;
  budget: DebState;
  p: DebParams;
  pace: OpenPace;
  digested: Organics;
  /** What its gut and its repair put to the budget. */
  offer: Pick<DebHour, 'fromGut' | 'reserveYield' | 'energyYield' | 'healing'>;
}

/** `healing` the grams of repair it asks of its reserve. */
export function openBudget(gut: Organics, budget: DebState, p: DebParams, pace: OpenPace, healing: number): OpenBudget {
  const digested = digest(gut, pace.supply);
  return {
    gut,
    budget,
    p,
    pace,
    digested,
    offer: {
      fromGut: digested.grams,
      reserveYield: reserveYield(digested, p),
      energyYield: energyYield(digested, p),
      healing,
    },
  };
}

/** An opened budget's hour on this ω. */
export function liveBudget({ gut, budget, p, pace, digested, offer }: OpenBudget, omega: number): BudgetHour {
  const { state, fluxes } = stepDeb(budget, p, { ...offer, ...pace, omega });
  const taken = portion(digested, digested.grams - fluxes.returned);
  const feces = portion(digested, fluxes.feces);
  return {
    gut: addOrganics(gut, scaleOrganics(taken, -1)),
    budget: state,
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
export interface FishHour extends Pick<BudgetHour, 'feces' | 'excreted' | 'fluxes'> {
  /** Its gut digested and handed back what the budget left, its budget stepped, its age moved on. */
  fish: Fish;
  pace: Pace;
  /** Grams burned: its budget's, and what its brood buffer turned over. */
  burned: number;
}

/** Rate, per hour at 20 °C, a fish burns the brood buffer it has not spent at. */
export const bufferTurnover = ({ species, sex }: Pick<Fish, 'species' | 'sex'>): number =>
  (sex === 'female' ? FISH_SPECIES_DATA[species].breeding.roeTurnover : undefined) ?? BUFFER_TURNOVER[sex];

/** One fish's hour of budget, up to the ω it runs on. */
export interface OpenFishHour {
  /** The fish an hour older. */
  aged: Fish;
  /** The rate it burns the brood buffer it has not spent at, at the hour's pace. */
  turnover: number;
  budget: OpenBudget;
}

/** `healing` the grams of repair it asks of its reserve. */
export const openFishHour = (fish: Fish, pace: OpenPace, healing: number): OpenFishHour => ({
  aged: { ...fish, age: fish.age + 1 },
  turnover: bufferTurnover(fish) * pace.tau,
  budget: openBudget(fish.gut, fish.budget, fishParams(fish), pace, healing),
});

/** An opened fish's hour on this ω. */
export function liveFishHour({ aged, turnover, budget: opened }: OpenFishHour, omega: number): FishHour {
  const { gut, budget, ...hour } = liveBudget(opened, omega);
  const turned = budget.broodBuffer * hourlyDraw(turnover * omega);
  return {
    ...hour,
    fish: { ...aged, gut, budget: drawBroodBuffer(budget, turned).state },
    pace: { ...opened.pace, omega },
    burned: totalBurned(hour.fluxes) + turned,
  };
}
