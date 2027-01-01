/**
 * The colonies' hour — each species' pooled stock through the fish's: its
 * loads follow the water, its budget runs, it eats, and its condition moves.
 * Low condition thins it at the rate a plant sheds at and old age at a steady
 * one, and condition 0 is the whole colony dead; the bodies are left lying. The fish
 * hunt it as they do fry, its habitat its cover, and it outgrows their mouths but
 * never their speed; what they catch is theirs to eat.
 * Animals die whole, by the tank's draw.
 */

import { produce } from 'immer';
import type { Conditions } from '../../conditions.js';
import type { Colony, Resources, SimulationState } from '../../state.js';
import type { ToxinVector } from '../toxins.js';
import type { Effect } from '../../core/effects.js';
import { answersTo } from '../../core/answers.js';
import { countDeath } from '../../core/deaths.js';
import { createLog } from '../../core/logging.js';
import { addOrganics, portion, scaleOrganics, type Organics } from '../../core/organics.js';
import { hourlyDraws } from '../../core/kinetics.js';
import type { RngState } from '../../core/rng.js';
import { sum } from '../../core/sum.js';
import { bloomParams } from '../../flora/params.js';
import { exposedDebris } from '../../equipment/filter.js';
import { mapPools, stockHeld } from '../../resources/index.js';
import { animalBenefits, animalStressors, ANIMAL_REPAIR, type AnimalExposure } from '../../systems/animal-health.js';
import { filling } from '../../systems/digestion.js';
import { openShare } from '../../systems/predation.js';
import { shedShare } from '../../systems/flora.js';
import { remains, scaleFlora } from '../../systems/flora-budget.js';
import { forageShares, serve, type Ask } from '../../systems/foraging.js';
import { pointsHealed, starvation, wellFed } from '../../systems/reserve.js';
import { stepLoads } from '../../systems/toxicokinetics.js';
import { computeVitality, type VitalityResult } from '../../systems/vitality.js';
import type { FishHunter, Kill } from '../hunt.js';
import { burnEffects, excretionEffects, poolEffect } from '../release.js';
import {
  colonyHabitat,
  colonyOrganics,
  habitatFill,
  headCount,
  meanAnimal,
  meanLength,
  scaleColony,
  wholeLoss,
} from './body.js';
import { colonyPace, liveColonyHour, openColonyHour, type ColonyBudgetHour, type OpenColonyHour } from './hour.js';
import { ageingRate, colonyClearance, COLONY_SPECIES_DATA, colonyParams, colonyThermalPace, huntedColony, type ColonyFood, type Hunted } from './species.js';

/** Animals of a colony its habitat hides, for each it holds full. */
// Hand-set. Half of a full habitat's animals are out, and next to none of a sparse one's.
export const COLONY_HIDING = 1;

/** Share of itself a colony loses per hour at condition 0, falling with the cube of the condition deficit to nothing at 100. */
// The plants' and blooms' own rate: an e-fold every two days as condition
// runs out, 0.25 %/h at 50.
export const COLONY_MAX_SHEDDING_RATE = 0.02;

/** A colony's hour, for whatever reads what it did. */
export interface ColonyHour extends ColonyBudgetHour {
  /** As the hour found it. */
  found: Colony;
  vitality: VitalityResult;
  /** What it ate of each food. */
  eaten: Record<ColonyFood, Organics>;
  /** What the hour costs it on average. */
  losses: ColonyLosses;
  /** What low condition and old age leave of it as bodies, on average. */
  shedding: Organics;
  /** The colony the hour leaves, null where it died. */
  next: Colony | null;
}

/** Shares of a colony an hour takes, by what takes them. */
export interface ColonyLosses {
  /** By low condition. */
  shed: number;
  /** By old age. */
  aged: number;
  /** By the fish. */
  caught: number;
}

export interface ColoniesResult {
  state: SimulationState;
  /** What the hour left of them: waste, and bodies. */
  effects: Effect[];
  /** In `state.colonies` order, the dead included. */
  hours: ColonyHour[];
  /** What the fish caught of each colony, its young and its grown apart. */
  catches: Kill[];
}

/** How colonies come by each food: grazed here, by them alone, or shared with the fish and served to both in one call. */
const COMES_BY = {
  food: 'shared',
  carrion: 'shared',
  waste: 'grazed',
  mulm: 'grazed',
  debris: 'grazed',
  film: 'grazed',
} as const satisfies Record<ColonyFood, 'shared' | 'grazed'>;
type Grazed = { [F in ColonyFood]: (typeof COMES_BY)[F] extends 'grazed' ? F : never }[ColonyFood];
const GRAZED = (Object.keys(COMES_BY) as ColonyFood[]).filter((food): food is Grazed => COMES_BY[food] === 'grazed');

type LivingTank = Pick<SimulationState, 'fish' | 'colonies' | 'resources' | 'equipment' | 'plants' | 'algae'>;

const filmOrganics = ({ algae }: Pick<SimulationState, 'algae'>): Organics =>
  remains(algae.film.budget, bloomParams('film'));

const exposure = (colony: Colony, hour: ColonyBudgetHour): AnimalExposure => ({
  traits: COLONY_SPECIES_DATA[colony.species],
  hardiness: COLONY_SPECIES_DATA[colony.species].hardiness,
  load: hour.colony.load,
  starvation: starvation(hour),
  wellFed: wellFed(colony.budget, colonyParams(colony.species)),
});

/** A colony's condition over the hour its budget ran, as the hour found it. */
function computeColonyVitality(
  colony: Colony,
  hour: ColonyBudgetHour,
  { resources, plants, tank }: Pick<SimulationState, 'resources' | 'plants' | 'tank'>,
  { flow }: Pick<Conditions, 'flow'>
): VitalityResult {
  const surroundings = { resources, flow, plants, waterVolume: resources.water, tankCapacity: tank.capacity };
  return computeVitality({
    stressors: animalStressors(exposure(colony, hour), surroundings),
    benefits: animalBenefits(exposure(colony, hour), surroundings),
    condition: colony.condition,
    healed: pointsHealed(hour.fluxes.burned.healing, meanAnimal(colony), colonyParams(colony.species), ANIMAL_REPAIR),
  });
}

/** A colony ready for its hour. */
export interface OpenColony {
  /** As the hour found it. */
  found: Colony;
  hour: OpenColonyHour;
  /** What each hunter of the tank clears of it, with all the oxygen it can use. */
  cleared: ({ hunter: FishHunter['id'] } & Hunted)[];
  hunted: Hunted;
  /** Share of its room it fills from each food. */
  shares: Record<ColonyFood, number>;
}

/** The colonies' hour up to the ω it runs on. */
export interface OpenColonies {
  colonies: OpenColony[];
  /** What the hour opens with of each food. */
  pools: Record<ColonyFood, Organics>;
  /** L */
  water: number;
  flow: number;
}

/** A colony's hour on one ω. */
export interface ColonyResponse extends Omit<OpenColony, 'hour' | 'shares'> {
  hour: ColonyBudgetHour;
  /** What it asks of each food. */
  asks: Record<ColonyFood, Ask>;
  /** What it grazes of the foods it shares with no fish. */
  grazed: Record<Grazed, Organics>;
}

/** A colony's hour with its share of what the fish eat from too. */
export interface FedColony extends ColonyResponse {
  food: Organics;
  carrion: Organics;
}

const graze = (of: (food: Grazed) => Organics): Record<Grazed, Organics> =>
  Object.fromEntries(GRAZED.map((food) => [food, of(food)])) as Record<Grazed, Organics>;

/** What the tank holds of each food. */
const larder = (tank: LivingTank): Record<ColonyFood, Organics> => ({
  ...mapPools((pool) => stockHeld(tank, pool)),
  debris: exposedDebris(tank.equipment.filter),
  film: filmOrganics(tank),
});

/**
 * The colonies' hour opened: their loads stepped, `levels` what the water
 * holds of each toxin, how full each one's habitat is and what the `hunters`,
 * on all the oxygen they can use, take of it.
 */
export function openColonies(
  tank: LivingTank,
  conditions: Pick<Conditions, 'surface' | 'flow'>,
  hunters: readonly FishHunter[],
  levels: ToxinVector
): OpenColonies {
  const { temperature, water } = tank.resources;
  const habitat = colonyHabitat(conditions, tank.plants);
  const pools = larder(tank);
  const density = (food: ColonyFood): number => (habitat > 0 ? pools[food].grams / habitat : 0);
  const densities = { ...mapPools(density), film: density('film') };

  const colonies = tank.colonies.map((found): OpenColony => {
    const { species } = found;
    const load = stepLoads(found.load, levels, colonyThermalPace(species, temperature).tau, meanLength(species));
    const colony = { ...found, load };
    const fill = habitatFill(found, habitat);
    const cleared = hunters.map((hunter) => ({ hunter: hunter.id, ...colonyClearance(species, hunter) }));
    const hunted = huntedColony(species, cleared, openShare(fill / 100, COLONY_HIDING), water);
    return {
      found,
      hour: openColonyHour(colony, colonyPace(colony, temperature), { fill, hunted }),
      cleared,
      hunted,
      shares: forageShares(densities, COLONY_SPECIES_DATA[species].diet),
    };
  });
  return { colonies, pools, water, flow: conditions.flow };
}

/** The colonies' hour on this ω, with what they excrete and burn, and the mulm, waste and filter debris they eat. */
export function respondColonies(
  { colonies: opened, pools, water }: OpenColonies,
  omega: number
): { colonies: ColonyResponse[]; effects: Effect[] } {
  const asking = opened.map(({ hour: open, shares, ...colony }) => {
    const hour = liveColonyHour(open, omega);
    const ask = (food: ColonyFood): Ask => ({ room: filling(hour.room, pools[food]), share: shares[food] });
    return { ...colony, hour, asks: { ...mapPools(ask), film: ask('film') } };
  });
  const served = Object.fromEntries(
    GRAZED.map((food) => [food, answersTo(asking.map(({ asks }) => asks[food]), (asks) => serve(asks, pools[food]))])
  ) as Record<Grazed, (ask: Ask) => Organics>;
  const colonies = asking.map((colony) => ({ ...colony, grazed: graze((food) => served[food](colony.asks[food])) }));
  return {
    colonies,
    effects: [
      ...GRAZED.flatMap((food) =>
        food === 'film' ? [] : poolEffect(food, scaleOrganics(addOrganics(...colonies.map(({ grazed }) => grazed[food])), -1), { cause: 'grazing' })
      ),
      ...colonies.flatMap(({ hour: { excreted, burned } }) => [
        ...excretionEffects(excreted, water, 'colony-digestion', 'colonies'),
        ...burnEffects(burned, water, 'colony-respiration', 'colonies'),
      ]),
    ],
  };
}

/** A colony's hour lived out, with the bodies it leaves lying and those the fish caught. */
interface ClosedColony {
  hour: ColonyHour;
  remains: Organics;
  catches: Kill[];
}

/** One colony closed: fed, its condition moved, and thinned by whole animals, `film` its share of the film. */
function closeColony(
  { found, hour, cleared, hunted, grazed, food, carrion }: FedColony,
  film: Organics,
  tank: Pick<SimulationState, 'resources' | 'plants' | 'tank'>,
  conditions: Pick<Conditions, 'flow'>,
  rng: RngState
): ClosedColony {
  const eaten = { food, carrion, ...grazed, film };
  const fed = { ...hour.colony, gut: addOrganics(hour.colony.gut, ...Object.values(eaten)) };
  const vitality = computeColonyVitality(found, hour, tank, conditions);
  const condition = vitality.newCondition;
  const [shed, aged, caught] = hourlyDraws([
    shedShare(condition, COLONY_MAX_SHEDDING_RATE),
    ageingRate(fed.species, hour.pace.tau),
    hour.pace.omega * hunted.grown,
  ]);
  const due = shed + aged + caught;
  const lost = wholeLoss(headCount(fed), due, rng);
  const taken = due > 0 ? (lost * caught) / due : 0;
  const kept = condition > 0 && headCount(fed) > 0 ? 1 - lost : 0;
  const held = colonyOrganics(fed);
  const catchOf = (stage: keyof Hunted, bodies: Organics): Kill => ({
    bodies,
    bites: cleared.map((clears) => ({ hunter: clears.hunter, litres: clears[stage] })),
  });
  return {
    hour: {
      ...hour,
      found,
      vitality,
      eaten,
      losses: { shed, aged, caught },
      shedding: portion(held, (shed + aged) * held.grams),
      next: kept > 0 ? { ...scaleColony(fed, kept), condition } : null,
    },
    remains: portion(held, (1 - kept - taken) * held.grams),
    catches: [catchOf('young', hour.taken), catchOf('grown', portion(held, taken * held.grams))],
  };
}

/** The colonies' hour lived out in the tank the microbes' work has landed in and the flora have closed on, and in the water it `breathed`. */
export function closeColonies(
  afterFlora: SimulationState,
  { pools, flow }: OpenColonies,
  colonies: readonly FedColony[],
  breathed: Resources
): ColoniesResult {
  if (colonies.length === 0) return { state: afterFlora, effects: [], hours: [], catches: [] };
  // The film grew over the hour the colonies asked in, so each takes its share of what stands now.
  const standing = filmOrganics(afterFlora);
  const filmShare = ({ grazed }: ColonyResponse): number => (pools.film.grams > 0 ? grazed.film.grams / pools.film.grams : 0);
  const rng = { ...afterFlora.rng };
  const tank = { ...afterFlora, resources: breathed };
  const closed = colonies.map((colony) => closeColony(colony, scaleOrganics(standing, filmShare(colony)), tank, { flow }, rng));
  const hours = closed.map(({ hour }) => hour);
  return {
    state: produce(afterFlora, (draft) => {
      draft.rng = rng;
      draft.algae.film.budget = scaleFlora(afterFlora.algae.film.budget, 1 - sum(colonies.map(filmShare)));
      draft.colonies = hours.flatMap(({ next }) => next ?? []);
      for (const { next, found } of hours) {
        if (next !== null) continue;
        const { name } = COLONY_SPECIES_DATA[found.species];
        countDeath(draft, 'colonies');
        draft.logs.push(createLog(draft.tick, 'simulation', 'warning', `${name} colony died out`, 'colony-died'));
      }
    }),
    effects: [
      ...hours.flatMap(({ feces, lost }) => poolEffect('waste', addOrganics(feces, lost), { cause: 'colony-metabolism' })),
      ...poolEffect('carrion', addOrganics(...closed.map(({ remains }) => remains)), { cause: 'colony-death' }),
    ],
    hours,
    catches: closed.flatMap(({ catches }) => catches),
  };
}
