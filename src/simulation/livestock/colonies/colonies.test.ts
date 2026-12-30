import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { createSimulation, type Colony, type SimulationState } from '../../state.js';
import { DEFAULT_CONFIG } from '../../config/index.js';
import { ZERO_TOXINS } from '../../config/livestock.js';
import { NO_ORGANICS, portion, type Organics } from '../../core/organics.js';
import { calciteSaturation } from '../../core/carbonate.js';
import { getGhMass, getKhMass } from '../../resources/helpers.js';
import { runHour, tick } from '../../tick.js';
import { bloomCoverage } from '../../algae/index.js';
import { bloomAt } from '../../tests/blooms.js';
import { nonFinitePaths } from '../../tests/leaves.js';
import { LEAN, ofFood } from '../../tests/organics.js';
import { fishRecord } from '../../tests/fish.js';
import { stepDeb } from '../../systems/deb.js';
import { NO_STRESS } from '../../systems/reserve.js';
import { waterStressors } from '../../systems/animal-health.js';
import { applyAction } from '../../actions/index.js';
import { colonyHabitat, colonyMass, colonyOrganics, habitatFill, headCount, joinColonies, meanAnimal, stockColony } from './body.js';
import { FISH_SPECIES_DATA } from '../species.js';
import { toxinEdges } from '../tolerance.js';
import { liveColonyHour } from './hour.js';
import { ageingRate, COLONY_SPECIES, COLONY_SPECIES_DATA, colonyParams, colonyThermalPace, type ColonySpecies } from './species.js';

const { livestock } = DEFAULT_CONFIG;
const PACE = { tau: 1, supply: 1, omega: 1, stress: NO_STRESS };

function tank(colonies: Colony[], recipe: (draft: SimulationState) => void = () => {}): SimulationState {
  return produce(createSimulation({ tankCapacity: 80, substrate: { type: 'gravel' } }, { bacteria: 'cycled' }, 1), (draft) => {
    draft.colonies = colonies;
    recipe(draft);
  });
}

function run(state: SimulationState, hours: number): SimulationState {
  let running = state;
  for (let hour = 0; hour < hours; hour++) running = tick(running);
  return running;
}

const heads = (state: SimulationState): number => headCount(state.colonies[0]);
const fed = (species: ColonySpecies, count: number): Colony => ({ ...stockColony(species, count), gut: ofFood(1e-4 * count) });

describe('a colony’s budget hour', () => {
  it('is its mean animal’s, counted once a head: twice the animals take, burn and leave twice as much', () => {
    const one = liveColonyHour(fed('pest_snail', 10), PACE, 0, livestock);
    const two = liveColonyHour(fed('pest_snail', 20), PACE, 0, livestock);
    expect(two.burned / one.burned).toBeCloseTo(2, 10);
    expect(two.room / one.room).toBeCloseTo(2, 10);
    expect(two.colony.budget.structure / one.colony.budget.structure).toBeCloseTo(2, 10);
    expect(two.feces.grams / one.feces.grams).toBeCloseTo(2, 10);
  });

  it('runs the fish’s kernel on that animal', () => {
    const colony = { ...stockColony('pest_snail', 7), gut: NO_ORGANICS };
    const p = colonyParams('pest_snail');
    const { fluxes } = liveColonyHour(colony, PACE, 0, livestock);
    expect(fluxes).toEqual(stepDeb(meanAnimal(colony), p, { fromGut: 0, reserveYield: 0, ...PACE, healing: 0 }).fluxes);
  });

  it('raises fewer young the fuller its habitat, and none in a full one, what they would have been left as waste', () => {
    const colony = fed('pest_snail', 50);
    const grown = [0, 50, 90, 100, 150].map((fill) => {
      const hour = liveColonyHour(colony, PACE, fill, livestock);
      return { heads: headCount(hour.colony) - 50, lost: hour.lost.grams };
    });
    expect(grown[0].heads).toBeGreaterThan(0);
    expect(grown[1].heads / grown[0].heads).toBeCloseTo(0.5, 9);
    expect(grown[2].heads / grown[0].heads).toBeCloseTo(0.1, 9);
    expect(grown[3].heads).toBeCloseTo(0, 12);
    expect(grown[4].heads).toBeCloseTo(0, 12);
    expect(grown[0].lost).toBe(0);
    expect(grown[3].lost).toBeGreaterThan(0);
  });

  it('never adds a nerite, whose young are all lost in fresh water', () => {
    const hour = liveColonyHour(fed('nerite', 10), PACE, 0, livestock);
    expect(headCount(hour.colony)).toBeCloseTo(10, 12);
    expect(hour.lost.grams).toBeGreaterThan(0);
  });
});

describe('a colony in the tank', () => {
  it('grows on food left lying, and takes nothing from the fish’s meal the tank does not lose', () => {
    const start = tank([stockColony('pest_snail', 20)], (draft) => {
      draft.fish = [fishRecord({ id: 'neon' })];
      draft.resources.food = ofFood(0.005);
    });
    const { end, livestock: hour } = runHour(start);
    const eaten = hour.colonies[0].eaten.food.grams;
    expect(eaten).toBeGreaterThan(0);
    expect(end.fish[0].gut.grams).toBeGreaterThan(eaten);
    expect(eaten + end.fish[0].gut.grams).toBeLessThanOrEqual(0.005);

    const glut = (count: number): SimulationState => tank([stockColony('pest_snail', count)], (draft) => void (draft.resources.food = ofFood(1)));
    expect(heads(run(glut(20), 48))).toBeGreaterThan(20);
  });

  it('eats every food it finds, each out of its own pool', () => {
    const start = tank([stockColony('pest_snail', 200)], (draft) => {
      draft.algae.film = bloomAt(draft, 'film', 30);
      draft.resources.food = ofFood(0.5);
      draft.resources.waste = portion(LEAN, 0.5);
      draft.equipment.substrate.organicReserve = portion(LEAN, 5);
    });
    const [{ eaten }] = runHour(start).livestock.colonies;
    for (const food of Object.values(eaten)) expect(food.grams).toBeGreaterThan(0);
  });

  it('grazes the film down against the same tank without it', () => {
    const filmy = (colonies: Colony[]): SimulationState =>
      tank(colonies, (draft) => void (draft.algae.film = bloomAt(draft, 'film', 20)));
    const bare = run(filmy([]), 72);
    const grazed = run(filmy([stockColony('nerite', 20)]), 72);
    expect(bloomCoverage(grazed, 'film')).toBeLessThan(bloomCoverage(bare, 'film'));
  });

  it('starves down with nothing to eat, its flesh coming back as ammonia, and dies out', () => {
    const start = tank([stockColony('pest_snail', 300)], (draft) => void (draft.equipment.light.enabled = false));
    const empty = produce(start, (draft) => void (draft.colonies = []));
    const total = ({ resources: r }: SimulationState): number => r.ammonia + r.nitrite + r.nitrate;
    const later = run(start, 5 * 24);
    expect(heads(later)).toBeLessThan(300);
    expect(total(later)).toBeGreaterThan(total(run(empty, 5 * 24)));

    let state = later;
    for (let day = 0; day < 120 && state.colonies.length > 0; day++) state = run(state, 24);
    expect(state.colonies).toHaveLength(0);
    expect(state.logs.filter((log) => log.event === 'colony-died')).toHaveLength(1);
  });

  it('thins by low condition alone, the bodies waste, and is gone at 0', () => {
    const at = (condition: number): SimulationState =>
      tank([{ ...stockColony('pest_snail', 100), condition }], (draft) => void (draft.resources.kh = -100 * draft.resources.water));
    const thinned = runHour(at(30));
    const waste = thinned.livestock.effects.find((effect) => effect.source === 'colony-death');
    expect(heads(thinned.end)).toBeLessThan(100);
    expect(waste).toMatchObject({ resource: 'waste' });

    const dead = runHour(at(0.001));
    expect(dead.end.colonies).toHaveLength(0);
    expect(dead.livestock.colonies[0].next).toBeNull();
    expect(dead.end.resources.waste.grams).toBeGreaterThan(0.99 * colonyOrganics(dead.livestock.colonies[0].colony).grams);
  });

  it('is charged for the oxygen its hour breathes, not the hour’s opening', () => {
    const start = tank([stockColony('pest_snail', 2e5)], (draft) => void (draft.equipment.light.enabled = false));
    const { oxygen, planted, livestock: hour } = runHour(start);
    expect(oxygen).toBeLessThan(start.resources.oxygen / 2);
    const charged = hour.colonies[0].vitality.breakdown.stressors.find(({ key }) => key === 'oxygen')!.amount;
    const { hardiness } = COLONY_SPECIES_DATA.pest_snail;
    const inWater = waterStressors(COLONY_SPECIES_DATA.pest_snail, hardiness, ZERO_TOXINS, { ...planted.resources, oxygen }, 80, livestock);
    expect(charged).toBeGreaterThan(0);
    expect(charged).toBeCloseTo(inWater.find(({ key }) => key === 'oxygen')!.amount, 12);
  });

  it('lives the same life off the same seed, and never reads NaN, in any amount and any water', () => {
    for (const count of [1e-6, 1, 1e5]) {
      for (const oxygen of [0, 8]) {
        const start = tank(COLONY_SPECIES.map((species) => stockColony(species, count)), (draft) => void (draft.resources.oxygen = oxygen));
        const end = run(start, 24);
        expect(nonFinitePaths(end)).toEqual([]);
        expect(run(start, 24)).toEqual(end);
      }
    }
  });
});

describe('a shell', () => {
  const water = (kh: number, gh: number, co2 = 1.2): SimulationState['resources'] => ({
    ...tank([]).resources,
    co2,
    kh: getKhMass(kh, 80),
    gh: getGhMass(gh, 80),
  });
  const wear = (resources: SimulationState['resources'], species: ColonySpecies): number =>
    waterStressors(COLONY_SPECIES_DATA[species], 0.5, ZERO_TOXINS, resources, 80, livestock).find(({ key }) => key === 'shell')!.amount;

  it('holds in hard buffered water and wears faster the softer, the less buffered and the more acid the water', () => {
    expect(calciteSaturation(water(5, 7))).toBeGreaterThan(1);
    for (const species of COLONY_SPECIES.filter((s) => COLONY_SPECIES_DATA[s].shellEdge !== undefined)) {
      expect(wear(water(5, 7), species)).toBe(0);
      const worn = wear(water(1, 2), species);
      expect(worn).toBeGreaterThan(0);
      expect(wear(water(1, 1), species)).toBeGreaterThan(worn);
      expect(wear(water(0.5, 2), species)).toBeGreaterThan(worn);
      expect(wear(water(1, 2, 20), species)).toBeGreaterThan(worn);
      expect(wear(water(-0.1, 2), species)).toBeLessThan(Infinity);
      expect(wear({ ...water(1, 2), water: 0 }, species)).toBe(0);
    }
  });
});

describe('old age', () => {
  it('has taken half a colony that raises no young by its species’ lifespan at mid-range, sooner in warmer water', () => {
    const { tau } = colonyThermalPace('nerite', 24);
    expect(1095 * 24 * ageingRate('nerite', tau)).toBeCloseTo(Math.LN2, 4);
    expect(ageingRate('nerite', 2 * tau)).toBeCloseTo(2 * ageingRate('nerite', tau), 15);
  });

  it('takes the same share of a colony of any size, the bodies waste', () => {
    for (const count of [10, 1000]) {
      const start = tank([stockColony('amano_shrimp', count)]);
      const { livestock: hour, end } = runHour(start);
      const share = 1 - Math.exp(-ageingRate('amano_shrimp', hour.colonies[0].pace.tau));
      expect(1 - heads(end) / count).toBeCloseTo(share, 10);
      const bodies = hour.effects.find(({ source }) => source === 'colony-death')!.delta as Organics;
      expect(bodies.grams / colonyOrganics(hour.colonies[0].colony).grams).toBeCloseTo(share, 3);
    }
  });
});

describe('a shrimp in the water', () => {
  const charge = (species: ColonySpecies, key: string, resources: SimulationState['resources'], load = ZERO_TOXINS): number => {
    const traits = COLONY_SPECIES_DATA[species];
    return waterStressors(traits, traits.hardiness, load, resources, 80, livestock).find((f) => f.key === key)!.amount;
  };
  const atGh = (gh: number): SimulationState['resources'] => ({ ...tank([]).resources, gh: getGhMass(gh, 80) });

  it('is harmed by soft water harder than a snail, and harder than by water as far too hard', () => {
    const past = (species: ColonySpecies, dgh: number): number => {
      const [low, high] = COLONY_SPECIES_DATA[species].ghRange;
      return charge(species, 'gh', atGh(dgh < 0 ? low + dgh : high + dgh));
    };
    for (const shrimp of ['cherry_shrimp', 'amano_shrimp'] as const) {
      expect(past(shrimp, -3)).toBeGreaterThan(past('pest_snail', -3));
      expect(past(shrimp, -3)).toBeGreaterThan(past(shrimp, 3));
      expect(past(shrimp, 3)).toBeGreaterThan(0);
      expect(past(shrimp, 0)).toBeCloseTo(0, 10);
    }
  });

  it('is harmed by loads of ammonia, nitrite and nitrate a hardy fish and a snail carry unhurt', () => {
    const { hardiness } = FISH_SPECIES_DATA.guppy;
    const guppy = toxinEdges(hardiness);
    for (const toxin of ['ammonia', 'nitrite', 'nitrate'] as const) {
      const load = { ...ZERO_TOXINS, [toxin]: 0.9 * guppy[toxin] };
      expect(charge('cherry_shrimp', toxin, tank([]).resources, load)).toBeGreaterThan(0);
      expect(charge('pest_snail', toxin, tank([]).resources, load)).toBe(0);
    }
  });
});

describe('adding and removing a colony', () => {
  it('joins newcomers to the colony standing, its condition and loads their mean', () => {
    const worn = { ...stockColony('pest_snail', 10), condition: 40, load: { ...ZERO_TOXINS, nitrite: 1 } };
    const joined = joinColonies(worn, stockColony('pest_snail', 30));
    expect(headCount(joined)).toBeCloseTo(40, 10);
    expect(joined.condition).toBeCloseTo(85, 10);
    expect(joined.load.nitrite).toBeCloseTo(0.25, 12);

    const { state } = applyAction(tank([worn]), { type: 'addColony', species: 'pest_snail', count: 30 });
    expect(state.colonies).toEqual([joined]);
  });

  it('picks out a share, or all of it', () => {
    const start = tank([fed('pest_snail', 40), stockColony('nerite', 4)]);
    const thinned = applyAction(start, { type: 'removeColony', species: 'pest_snail', share: 0.25 }).state;
    expect(heads(thinned)).toBeCloseTo(30, 10);
    expect(colonyOrganics(thinned.colonies[0]).grams).toBeCloseTo(0.75 * colonyOrganics(start.colonies[0]).grams, 12);
    expect(applyAction(start, { type: 'removeColony', species: 'pest_snail' }).state.colonies).toEqual([start.colonies[1]]);
  });

  it('refuses a count or a share that is none, a colony not there, and more snail than the tank holds', () => {
    const start = tank([]);
    for (const count of [0, -1, 1.5, NaN, 1e7]) {
      expect(applyAction(start, { type: 'addColony', species: 'nerite', count }).state).toBe(start);
    }
    expect(applyAction(start, { type: 'removeColony', species: 'nerite' }).state).toBe(start);
    const stocked = tank([stockColony('nerite', 4)]);
    for (const share of [0, 1.1, NaN]) {
      expect(applyAction(stocked, { type: 'removeColony', species: 'nerite', share }).state).toBe(stocked);
    }
  });

  it('reads its weight and how full its habitat is off its budget', () => {
    const state = tank([stockColony('pest_snail', 12)]);
    const [colony] = state.colonies;
    const full = COLONY_SPECIES_DATA.pest_snail.habitatDensity * colonyHabitat(state);
    expect(habitatFill(colony, colonyHabitat(state))).toBeCloseTo((100 * 12) / full, 10);
    expect(colonyMass(stockColony('pest_snail', 24)) / colonyMass(colony)).toBeCloseTo(2, 12);
  });
});
